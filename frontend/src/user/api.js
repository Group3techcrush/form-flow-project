import { apiRequest } from '../api/client.js'

/**
 * End user API: accounts (/api/auth) and the personal dashboard (/api/me).
 * Same origin; the session cookie (ff_user_session) is sent automatically.
 */

export const register = (body, options) => apiRequest('/api/auth/register', { method: 'POST', body, ...options })
export const signIn = (email, password, options) => apiRequest('/api/auth/login', { method: 'POST', body: { email, password }, ...options })
export const signOut = (options) => apiRequest('/api/auth/logout', { method: 'POST', ...options })
export const getAccount = (options) => apiRequest('/api/auth/me', options)
export const updateProfile = (changes, options) => apiRequest('/api/auth/me', { method: 'PATCH', body: changes, ...options })
export const changePassword = (currentPassword, newPassword, options) =>
  apiRequest('/api/auth/password', { method: 'POST', body: { currentPassword, newPassword }, ...options })
export const listSessions = (options) => apiRequest('/api/auth/sessions', options)
export const revokeSession = (id, options) => apiRequest(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', ...options })
export const signOutEverywhere = (options) => apiRequest('/api/auth/sessions', { method: 'DELETE', ...options })
export const deleteAccount = (password, options) => apiRequest('/api/auth/account', { method: 'DELETE', body: { password }, ...options })

/** Query string from the set values only. */
function query(params) {
  const p = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') p.set(key, String(value))
  }
  const s = p.toString()
  return s ? `?${s}` : ''
}

/** filters: { q, status: all|unread|read, from, to (YYYY-MM-DD, local days), limit, cursor } */
export function listMySubmissions({ q, status, from, to, limit = 20, cursor } = {}, options) {
  return apiRequest(
    `/api/me/submissions${query({
      q,
      status,
      from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
      to: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
      limit,
      cursor,
    })}`,
    options,
  )
}

export const getMySubmission = (id, options) => apiRequest(`/api/me/submissions/${encodeURIComponent(id)}`, options)
export const getMyStats = ({ tz, weeks = 12 } = {}, options) => apiRequest(`/api/me/stats${query({ tz, weeks })}`, options)
export const getMyActivity = ({ limit = 30 } = {}, options) => apiRequest(`/api/me/activity${query({ limit })}`, options)
