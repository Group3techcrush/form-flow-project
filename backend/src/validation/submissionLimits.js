/**
 * Single source of truth for submission field limits in the backend.
 * Used by the zod request schema and the table's CHECK constraints
 * (src/models/submission.js). The SQL migrations hold a frozen copy
 * (migrations are history); a test asserts the applied constraints match.
 * Keep in sync with docs/API.md and frontend/src/validation/limits.js.
 */
export const SUBMISSION_LIMITS = Object.freeze({
  name: Object.freeze({ min: 2, max: 100 }),
  email: Object.freeze({ max: 254 }),
  message: Object.freeze({ min: 10, max: 2000 }),
});

export const SUBMISSION_SCHEMA_VERSION = 1;

// Deliberately simple shape check for the database CHECK constraint. The API layer uses zod's stricter email check.
export const EMAIL_PATTERN = '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$';
