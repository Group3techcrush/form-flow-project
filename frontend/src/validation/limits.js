/**
 * Field limits for the contact form and user accounts.
 * Mirrors backend/src/validation/submissionLimits.js, userLimits.js and docs/API.md.
 */
export const LIMITS = Object.freeze({
  name: Object.freeze({ min: 2, max: 100 }),
  email: Object.freeze({ max: 254 }),
  message: Object.freeze({ min: 10, max: 2000 }),
})

export const USER_LIMITS = Object.freeze({
  displayName: Object.freeze({ min: 2, max: 100 }),
  email: LIMITS.email,
  password: Object.freeze({ min: 12, max: 128 }),
})

export const FIELDS = Object.freeze(['name', 'email', 'message'])
