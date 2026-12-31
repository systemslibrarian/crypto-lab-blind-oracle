import { API_URL } from './config'

export interface ComputeResult {
  ctResultBase64: string
  operation: string
  plaintextAccessed: boolean
  scheme: string
  bootstrapping: string
  tfheVersion: string
  responseTimeMs: number
}

export class OracleOfflineError extends Error {}

/** What an HTTP 400 from the Oracle was about, from its bounded `error` text. */
export type OracleRejection = 'server-key' | 'ciphertext' | 'version' | 'request'

export function rejectionCategory(errorText: string | undefined): OracleRejection {
  if (!errorText) return 'request'
  if (/server ?key/i.test(errorText)) return 'server-key'
  if (/ciphertext|\bct[AB]\b/i.test(errorText)) return 'ciphertext'
  if (/version/i.test(errorText)) return 'version'
  return 'request'
}

/** The Oracle refused the request (HTTP 400); `category` keeps the reason it gave. */
export class OracleRejectedError extends Error {
  constructor(
    readonly category: OracleRejection,
    message: string
  ) {
    super(message)
  }
}
/** A 400 whose reason was the ciphertexts themselves. */
export class InvalidCiphertextError extends OracleRejectedError {
  constructor(message: string) {
    super('ciphertext', message)
  }
}
export class OracleInitializingError extends Error {}
export class OracleTimeoutError extends Error {}

/** How long one /compute/add may take before it is aborted. */
export const COMPUTE_TIMEOUT_MS = 120000 // Increased for FHE computation

/**
 * Fetch with a hard timeout that actually aborts the underlying request
 * (rather than leaving it running in the background) and maps the abort to a
 * typed OracleTimeoutError.
 */
async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new OracleTimeoutError('Oracle request timed out')
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export async function checkHealth(): Promise<boolean> {
  try {
    const response = await fetchWithTimeout(`${API_URL}/health`, {}, 8000)
    if (!response.ok) {
      return false
    }
    const json = (await response.json()) as { fhe?: boolean; status?: string }
    return json.fhe === true || json.status === 'ok'
  } catch {
    return false
  }
}

export async function computeAdd(
  serverKeyB64: string,
  ctABase64: string,
  ctBBase64: string,
  onWake?: () => void
): Promise<ComputeResult> {
  const started = performance.now()

  const wakeTimer = setTimeout(() => {
    onWake?.()
  }, 5000)

  try {
    const response = await fetchWithTimeout(
      `${API_URL}/compute/add`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverKey: serverKeyB64,
          ctA: ctABase64,
          ctB: ctBBase64,
          tfheVersion: '1.8'
        })
      },
      COMPUTE_TIMEOUT_MS
    )

    const elapsed = Math.round(performance.now() - started)

    if (!response.ok) {
      let errorMsg: string | undefined
      try {
        const errBody = (await response.json()) as { error?: string }
        errorMsg = errBody.error
      } catch {
        // Response body is not JSON (e.g. Render proxy HTML error page)
      }
      if (response.status === 503) {
        throw new OracleInitializingError(errorMsg ?? 'Oracle initializing')
      }
      if (response.status === 400) {
        const category = rejectionCategory(errorMsg)
        const message = errorMsg ?? 'Oracle rejected the request'
        throw category === 'ciphertext'
          ? new InvalidCiphertextError(message)
          : new OracleRejectedError(category, message)
      }
      throw new OracleOfflineError(errorMsg ?? `Oracle unavailable (HTTP ${response.status})`)
    }

    const json = (await response.json()) as {
      ctResult?: string
      operation?: string
      plaintextAccessed?: boolean
      scheme?: string
      bootstrapping?: string
      tfheVersion?: string
    }

    if (!json.ctResult || !json.operation || json.tfheVersion !== '1.8') {
      throw new OracleOfflineError('Malformed compute response')
    }

    return {
      ctResultBase64: json.ctResult,
      operation: json.operation,
      plaintextAccessed: Boolean(json.plaintextAccessed),
      scheme: json.scheme ?? 'TFHE-rs',
      bootstrapping: json.bootstrapping ?? 'programmable_bootstrapping_per_operation',
      tfheVersion: json.tfheVersion,
      responseTimeMs: elapsed
    }
  } catch (error) {
    if (error instanceof OracleTimeoutError) {
      throw error
    }

    if (error instanceof OracleRejectedError || error instanceof OracleInitializingError) {
      throw error
    }

    if (error instanceof TypeError) {
      throw new OracleOfflineError('Network error while contacting Oracle')
    }

    throw error
  } finally {
    clearTimeout(wakeTimer)
  }
}
