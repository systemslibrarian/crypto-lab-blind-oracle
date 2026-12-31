// Live check of the deployed Oracle: the browser suite mocks /compute/add, so it
// cannot see the deployed service reject the page's real payload (as it did after
// the page moved to tfhe 1.9 while the Oracle stayed on TFHE-rs 1.8). This runs
// what the page runs -- key generation, encryption, the add on the real Oracle,
// local decryption -- with node-tfhe at the same version as the page's tfhe.
//
//   node scripts/live-oracle-smoke.mjs            full check against the Oracle
//   node scripts/live-oracle-smoke.mjs --offline  keys and a local round trip only
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const { TfheConfigBuilder, TfheClientKey, TfheCompressedServerKey, FheUint8 } = require('node-tfhe')

const ORACLE = (
  process.env.ORACLE_URL ??
  readFileSync(new URL('../.env.production', import.meta.url), 'utf8').match(
    /VITE_API_URL=(\S+)/
  )?.[1] ??
  ''
).replace(/\/$/, '')
const SERVER_KEY_LIMIT = 96n * 1024n * 1024n // as in src/clientFhe.ts
const CIPHERTEXT_LIMIT = 16n * 1024n * 1024n
const A = 17
const B = 25

const b64 = (bytes) => Buffer.from(bytes).toString('base64')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const clientKey = TfheClientKey.generate(TfheConfigBuilder.default().build())
const serverKey = TfheCompressedServerKey.new(clientKey).safe_serialize(SERVER_KEY_LIMIT)
const encrypt = (v) =>
  b64(FheUint8.encrypt_with_client_key(v, clientKey).safe_serialize(CIPHERTEXT_LIMIT))
const decrypt = (base64) =>
  FheUint8.safe_deserialize(Buffer.from(base64, 'base64'), CIPHERTEXT_LIMIT).decrypt(clientKey)
const ctA = encrypt(A)
const ctB = encrypt(B)

if (process.argv.includes('--offline')) {
  if (decrypt(ctA) !== A || decrypt(ctB) !== B) throw new Error('local round trip failed')
  console.log(`offline: keys generated (server key ${serverKey.length} bytes), local round trip OK`)
  process.exit(0)
}
if (!ORACLE.startsWith('https://')) throw new Error(`no Oracle URL (got "${ORACLE}")`)

// The free-tier service sleeps; wake it before timing anything.
let healthy = false
for (let i = 0; i < 18 && !healthy; i++) {
  try {
    const r = await fetch(`${ORACLE}/health`, { signal: AbortSignal.timeout(10_000) })
    healthy = r.ok
  } catch {}
  if (!healthy) await sleep(10_000)
}
if (!healthy) throw new Error(`${ORACLE}/health did not answer within 3 minutes`)

const response = await fetch(`${ORACLE}/compute/add`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ serverKey: b64(serverKey), ctA, ctB, tfheVersion: '1.8' }),
  signal: AbortSignal.timeout(180_000)
})
const body = await response.json().catch(() => ({}))
if (!response.ok)
  throw new Error(`Oracle answered HTTP ${response.status}: ${body.error ?? 'no error text'}`)
if (body.tfheVersion !== '1.8' || !body.ctResult)
  throw new Error(`malformed Oracle response: ${JSON.stringify(Object.keys(body))}`)
const sum = decrypt(body.ctResult)
if (sum !== (A + B) % 256)
  throw new Error(`Oracle result decrypted to ${sum}, expected ${(A + B) % 256}`)
console.log(`live: ${A} + ${B} -> Oracle (${ORACLE}) -> decrypted locally to ${sum}`)
