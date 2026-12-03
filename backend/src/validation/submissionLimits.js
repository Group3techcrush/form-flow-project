/**
 * Single source of truth for submission field limits in the backend.
 * Used by the zod request schema and the Mongoose model. Migration 001 keeps
 * its own frozen copy (migrations are history) and a test asserts they match.
 * Keep in sync with docs/API.md and frontend/src/validation/limits.js.
 */
export const SUBMISSION_LIMITS = Object.freeze({
  name: Object.freeze({ min: 2, max: 100 }),
  email: Object.freeze({ max: 254 }),
  message: Object.freeze({ min: 10, max: 2000 }),
});

export const SUBMISSION_SCHEMA_VERSION = 1;

// Deliberately simple shape check for the database layers. The API layer uses zod's stricter email check.
export const EMAIL_PATTERN = '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$';
