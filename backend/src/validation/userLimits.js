import { EMAIL_PATTERN, SUBMISSION_LIMITS } from './submissionLimits.js';

/**
 * Single source of truth for end user account field limits in the backend.
 * Used by zod request schemas and the table CHECK constraints (src/models/user.js).
 * Keep in sync with docs/API.md and frontend/src/validation/limits.js.
 */
export const USER_LIMITS = Object.freeze({
  email: SUBMISSION_LIMITS.email,
  displayName: Object.freeze({ min: 2, max: 100 }),
  password: Object.freeze({ min: 12, max: 128 }),
  userAgentLabel: Object.freeze({ min: 1, max: 64 }),
});

export { EMAIL_PATTERN };
