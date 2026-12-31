// The Oracle (systemslibrarian/blind-oracle-api) pins TFHE-rs =1.8.0 and this
// page labels its payloads tfheVersion "1.8". A server key safely serialized by
// a newer TFHE (1.9 adds a new versioned variant) cannot be read by 1.8: the
// Oracle answers HTTP 400 "Invalid server key" and the live add fails, as it
// did after the tfhe 1.9.0 bump. Move this package only together with the
// Oracle's pin and the wire label. `npm run build` runs this check.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the bundled tfhe package is the 1.8 line the Oracle reads', () => {
  const { version } = JSON.parse(read('../node_modules/tfhe/package.json'))
  assert.equal(version.split('.').slice(0, 2).join('.'), '1.8', `tfhe ${version} is installed`)
})

test('package.json pins tfhe exactly, so no range can float past 1.8', () => {
  const { dependencies } = JSON.parse(read('../package.json'))
  assert.match(dependencies.tfhe, /^1\.8\.\d+$/)
})

test('the client sends and expects the same 1.8 wire label', () => {
  const source = read('../src/apiClient.ts')
  assert.ok(source.includes("tfheVersion: '1.8'"))
  assert.ok(source.includes("json.tfheVersion !== '1.8'"))
})
