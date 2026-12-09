import { apiRequest } from '../api/client.js'

/**
 * Admin console API. Same origin, session cookie sent automatically (credentials: same-origin).
 * Staff sign in on the shared /login page (POST /api/auth/login, DECISIONS D-71).
 */

export const getSession = (options) => apiRequest('/api/admin/session', options)
export const signOut = () => apiRequest('/api/admin/session', { method: 'DELETE' })

export const getStats = (timeZone, options) => apiRequest(`/api/admin/stats?${new URLSearchParams({ tz: timeZone })}`, options)

export const SUBMISSION_DEFAULTS = Object.freeze({
  q: '',
  status: 'all',
  sender: 'all',
  userId: '',
  from: '',
  to: '',
  sort: 'newest',
  page: 1,
  pageSize: 25,
})
export const PAGE_SIZES = Object.freeze([10, 25, 50, 100])

/** Query string for list and export: only filters that are set. Dates are local days. */
export function filterParams({ q, status, sender, userId, from, to, sort, page, pageSize }, { paging = true } = {}) {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (status && status !== 'all') params.set('status', status)
  if (sender && sender !== 'all') params.set('sender', sender)
  if (userId) params.set('userId', userId)
  if (from) params.set('from', new Date(`${from}T00:00:00`).toISOString()) // start of the local day
  if (to) params.set('to', new Date(`${to}T23:59:59.999`).toISOString()) // end of the local day
  if (sort && sort !== 'newest') params.set('sort', sort)
  if (paging) {
    params.set('page', String(page ?? 1))
    params.set('pageSize', String(pageSize ?? 25))
  }
  return params
}

export const listSubmissions = (filters, options) => apiRequest(`/api/admin/submissions?${filterParams(filters)}`, options)

export function exportUrl(filters) {
  const query = filterParams(filters, { paging: false }).toString()
  return `/api/admin/submissions/export${query ? `?${query}` : ''}`
}

export const markRead = (id, options) =>
  apiRequest(`/api/admin/submissions/${encodeURIComponent(id)}/read`, { method: 'POST', body: {}, ...options })
export const markManyRead = (ids, options) => apiRequest('/api/admin/submissions/read', { method: 'POST', body: { ids }, ...options })

export function listUsers({ q, status, cursor, limit = 25 } = {}, options) {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (status && status !== 'all') params.set('status', status)
  if (cursor) params.set('cursor', cursor)
  params.set('limit', String(limit))
  return apiRequest(`/api/admin/users?${params}`, options)
}
export const getUser = (id, options) => apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, options)
export const createUser = (body, options) => apiRequest('/api/admin/users', { method: 'POST', body, ...options })
export const updateUser = (id, body, options) =>
  apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body, ...options })
export const setUserPassword = (id, password, options) =>
  apiRequest(`/api/admin/users/${encodeURIComponent(id)}/password`, { method: 'POST', body: { password }, ...options })
export const deleteUser = (id, options) => apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE', ...options })
export const setUserActive = (id, active, options) =>
  apiRequest(`/api/admin/users/${encodeURIComponent(id)}/${active ? 'reactivate' : 'deactivate'}`, { method: 'POST', body: {}, ...options })

/** Plain language text for admin console failures. */
export function adminErrorMessage(error) {
  switch (error?.code) {
    case 'RATE_LIMITED':
      return 'Too many attempts. Please wait a few minutes and try again.'
    case 'SERVICE_UNAVAILABLE':
      return 'The service is temporarily unavailable. Please try again in a moment.'
    case 'NETWORK_ERROR':
      return 'Could not reach the server. Check your connection and try again.'
    case 'TIMEOUT':
      return 'The server took too long to answer. Please try again.'
    case 'VALIDATION_ERROR':
      return 'Some values are not valid. Please check them and try again.'
    case 'NOT_FOUND':
      return 'This item no longer exists.'
    case 'CONFLICT':
      return 'An account with this email already exists.'
    default:
      return 'Something went wrong. Please try again.'
  }
}

/** Every account's activity, newest first, keyset paged (D-72). */
export function listActivity({ userId, type, cursor, limit = 25 } = {}, options) {
  const params = new URLSearchParams()
  if (userId) params.set('userId', userId)
  if (type) params.set('type', type)
  if (cursor) params.set('cursor', cursor)
  params.set('limit', String(limit))
  return apiRequest(`/api/admin/activity?${params}`, options)
}
