/**
 * Minimal API client. Relative URLs only: in production Nginx serves the app
 * and proxies /api on the same origin; in development the Vite proxy does.
 */

export const DEFAULT_TIMEOUT_MS = 10000

export class ApiError extends Error {
  /**
   * @param {object} p
   * @param {string} p.code       backend error code, or NETWORK_ERROR / TIMEOUT / BAD_RESPONSE
   * @param {number} [p.status]   HTTP status, if a response arrived
   * @param {string} [p.message]  server message (not shown to users verbatim except validation)
   * @param {Record<string,string>} [p.fieldErrors]
   * @param {string} [p.requestId]
   */
  constructor({ code, status, message, fieldErrors = {}, requestId }) {
    super(message || code)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.fieldErrors = fieldErrors
    this.requestId = requestId
  }
}

const STATUS_FALLBACK_CODES = {
  400: 'VALIDATION_ERROR',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'RATE_LIMITED',
  502: 'SERVICE_UNAVAILABLE',
  503: 'SERVICE_UNAVAILABLE',
  504: 'SERVICE_UNAVAILABLE',
}

async function readJson(response) {
  const type = response.headers.get('content-type') || ''
  if (!type.includes('application/json')) return undefined
  try {
    return await response.json()
  } catch {
    return undefined // tolerate truncated or invalid JSON
  }
}

function toApiError(response, body) {
  const envelope = body && typeof body === 'object' && body.error && typeof body.error === 'object' ? body.error : undefined
  const fieldErrors = {}
  if (Array.isArray(envelope?.details)) {
    for (const d of envelope.details) {
      if (d && typeof d.field === 'string' && typeof d.message === 'string' && !(d.field in fieldErrors)) {
        fieldErrors[d.field] = d.message
      }
    }
  }
  return new ApiError({
    code:
      typeof envelope?.code === 'string'
        ? envelope.code
        : STATUS_FALLBACK_CODES[response.status] || (response.status >= 500 ? 'INTERNAL_ERROR' : 'BAD_RESPONSE'),
    status: response.status,
    message: typeof envelope?.message === 'string' ? envelope.message : undefined,
    fieldErrors,
    requestId: envelope?.requestId || response.headers.get('x-request-id') || undefined,
  })
}

/**
 * fetch wrapper with a timeout, JSON handling and error envelope mapping.
 * Resolves with the parsed JSON body on 2xx (null for 204), otherwise throws ApiError.
 */
export async function apiRequest(path, { method = 'GET', body, timeoutMs = DEFAULT_TIMEOUT_MS, signal } = {}) {
  if (!path.startsWith('/api/')) throw new Error('apiRequest only accepts relative /api/ paths')

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })

  let response
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      credentials: 'same-origin',
    })
  } catch (err) {
    if (timedOut) throw new ApiError({ code: 'TIMEOUT' })
    if (signal?.aborted) throw err // caller cancelled (for example on unmount)
    throw new ApiError({ code: 'NETWORK_ERROR' })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }

  // 204 No Content: success with nothing to read (sign out, revoke a session, delete the account).
  if (response.status === 204) return null

  const data = await readJson(response)
  if (!response.ok) throw toApiError(response, data)
  if (data === undefined) throw new ApiError({ code: 'BAD_RESPONSE', status: response.status })
  return data
}

export function submitContact(values, options) {
  return apiRequest('/api/submissions', { method: 'POST', body: values, ...options })
}

export function getVersion(options) {
  return apiRequest('/api/version', options)
}
