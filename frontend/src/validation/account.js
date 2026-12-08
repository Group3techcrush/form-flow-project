import { USER_LIMITS as L } from './limits.js'
import { countChars } from './text.js'
import { EMAIL_RE } from './validate.js'

/**
 * Client checks for the account forms, the same rules the API applies
 * (backend/src/validation/userAuthSchemas.js). The server stays the authority:
 * for example only it knows the list of common passwords.
 */

const collapse = (s) => String(s ?? '').trim().replace(/\s+/g, ' ')

export function checkDisplayName(raw) {
  const value = collapse(raw)
  if (!value) return 'Display name is required'
  if (countChars(value) < L.displayName.min) return `Display name must be at least ${L.displayName.min} characters`
  if (countChars(value) > L.displayName.max) return `Display name must be at most ${L.displayName.max} characters`
  return undefined
}

export function checkEmail(raw) {
  const value = String(raw ?? '').trim()
  if (!value) return 'Email is required'
  if (countChars(value) > L.email.max) return `Email must be at most ${L.email.max} characters`
  if (!EMAIL_RE.test(value)) return 'Must be a valid email address'
  return undefined
}

/** A new password: length counted in characters, no spaces at either end. */
export function checkNewPassword(value, label = 'Password') {
  if (!value) return `${label} is required`
  const n = countChars(value)
  if (n < L.password.min) return `${label} must be at least ${L.password.min} characters`
  if (n > L.password.max) return `${label} must be at most ${L.password.max} characters`
  if (value.trim() !== value) return `${label} must not start or end with spaces`
  return undefined
}

export const checkRequired = (value, label) => (value ? undefined : `${label} is required`)

export function checkConfirmation(password, confirmation) {
  if (!confirmation) return 'Please type the password again'
  return password === confirmation ? undefined : 'The two passwords do not match'
}

/** Keep only the failing checks: { field: message }. */
export function collectErrors(checks) {
  return Object.fromEntries(Object.entries(checks).filter(([, message]) => message))
}

/**
 * Field errors from an ApiError, for the fields this form shows. `rename`
 * maps API field names to form field ids where they differ.
 */
export function serverFieldErrors(error, fields, rename = {}) {
  const out = {}
  for (const [apiField, message] of Object.entries(error?.fieldErrors ?? {})) {
    const field = rename[apiField] ?? apiField
    if (fields.includes(field)) out[field] = message
  }
  return out
}

export const normalizeEmail = (raw) => String(raw ?? '').trim().toLowerCase()
export const normalizeDisplayName = collapse
