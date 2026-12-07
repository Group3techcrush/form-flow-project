import { apiRequest } from '../api/client.js'

/** Admin console API. Same origin, session cookie sent automatically (credentials: same-origin). */

export function getSession(options) {
  return apiRequest('/api/admin/session', options)
}

export function signIn(username, password, options) {
  return apiRequest('/api/admin/session', { method: 'POST', body: { username, password }, ...options })
}

export async function signOut() {
  // 204 has no body, which apiRequest reports as BAD_RESPONSE: that still means success here.
  try {
    await apiRequest('/api/admin/session', { method: 'DELETE' })
  } catch (err) {
    if (err?.code !== 'BAD_RESPONSE') throw err
  }
}

export function getStats(timeZone, options) {
  return apiRequest(`/api/admin/stats?${new URLSearchParams({ tz: timeZone })}`, options)
}

/** Query string for list and export: only filters that are set. */
export function filterParams({ q, status, from, to, sort, page, pageSize }, { paging = true } = {}) {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (status && status !== 'all') params.set('status', status)
  if (from) params.set('from', new Date(`${from}T00:00:00`).toISOString()) // start of the local day
  if (to) params.set('to', new Date(`${to}T23:59:59.999`).toISOString()) // end of the local day
  if (sort && sort !== 'newest') params.set('sort', sort)
  if (paging) {
    params.set('page', String(page ?? 1))
    params.set('pageSize', String(pageSize ?? 25))
  }
  return params
}

export function listSubmissions(filters, options) {
  return apiRequest(`/api/admin/submissions?${filterParams(filters)}`, options)
}

export function exportUrl(filters) {
  const params = filterParams(filters, { paging: false })
  const query = params.toString()
  return `/api/admin/submissions/export${query ? `?${query}` : ''}`
}

export function markRead(id, options) {
  return apiRequest(`/api/admin/submissions/${encodeURIComponent(id)}/read`, { method: 'POST', body: {}, ...options })
}

/** Plain language text for admin console failures. */
export function adminErrorMessage(error) {
  switch (error?.code) {
    case 'INVALID_CREDENTIALS':
      return 'Incorrect username or password.'
    case 'RATE_LIMITED':
      return 'Too many sign in attempts. Please wait a few minutes and try again.'
    case 'SERVICE_UNAVAILABLE':
      return 'The service is temporarily unavailable. Please try again in a moment.'
    case 'NETWORK_ERROR':
      return 'Could not reach the server. Check your connection and try again.'
    case 'TIMEOUT':
      return 'The server took too long to answer. Please try again.'
    case 'VALIDATION_ERROR':
      return 'Some filter values are not valid. Please check them and try again.'
    default:
      return 'Something went wrong. Please try again.'
  }
}
