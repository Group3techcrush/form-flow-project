import { LIMITS } from './limits.js'
import { countChars } from './text.js'

// Same pattern as the backend's zod z.email() (zod v4 core regexes), so both
// tiers accept exactly the same addresses. No lookbehind: older iOS Safari
// cannot parse it.
export const EMAIL_RE = /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/

/** Normalise exactly as the backend does, so the counts users see match. */
export function normalize(values) {
  return {
    name: values.name.trim().replace(/\s+/g, ' '),
    email: values.email.trim().toLowerCase(),
    message: values.message.trim(),
  }
}

export function validateField(field, rawValue) {
  const value = normalize({ name: '', email: '', message: '', [field]: rawValue })[field]
  switch (field) {
    case 'name':
      if (!value) return 'Name is required'
      if (countChars(value) < LIMITS.name.min) return `Name must be at least ${LIMITS.name.min} characters`
      if (countChars(value) > LIMITS.name.max) return `Name must be at most ${LIMITS.name.max} characters`
      return undefined
    case 'email':
      if (!value) return 'Email is required'
      if (countChars(value) > LIMITS.email.max) return `Email must be at most ${LIMITS.email.max} characters`
      if (!EMAIL_RE.test(value)) return 'Must be a valid email address'
      return undefined
    case 'message':
      if (!value) return 'Message is required'
      if (countChars(value) < LIMITS.message.min) return `Message must be at least ${LIMITS.message.min} characters`
      if (countChars(value) > LIMITS.message.max) return `Message must be at most ${LIMITS.message.max} characters`
      return undefined
    default:
      return undefined
  }
}

/** Returns an object of field errors; empty when valid. */
export function validate(values) {
  const errors = {}
  for (const field of ['name', 'email', 'message']) {
    const error = validateField(field, values[field] ?? '')
    if (error) errors[field] = error
  }
  return errors
}
