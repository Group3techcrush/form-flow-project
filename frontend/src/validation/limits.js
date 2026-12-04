/**
 * Field limits for the contact form. Mirrors backend/src/validation/submissionLimits.js
 * and docs/API.md. Change all three together.
 */
export const LIMITS = Object.freeze({
  name: Object.freeze({ min: 2, max: 100 }),
  email: Object.freeze({ max: 254 }),
  message: Object.freeze({ min: 10, max: 2000 }),
})

export const FIELDS = Object.freeze(['name', 'email', 'message'])
