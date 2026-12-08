import { rateLimit } from 'express-rate-limit';
import { ErrorCodes, sendError } from '../utils/errors.js';

/**
 * Per client IP limit for POST /api/submissions. Client IP comes from
 * X-Forwarded-For via `trust proxy` = 1 (Nginx). In memory store: fine for a
 * single backend instance (see DECISIONS D-11). express-rate-limit sets the
 * Retry-After header before calling the handler.
 */
export function createSubmissionLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(req, res) {
      req.log?.warn({ code: ErrorCodes.RATE_LIMITED }, 'rate limit exceeded');
      sendError(req, res, 429, ErrorCodes.RATE_LIMITED, 'Too many submissions. Please wait a moment and try again.');
    },
  });
}

/**
 * Sign in attempts per client IP. Only failed attempts count
 * (skipSuccessfulRequests), so a correct password is never locked out by
 * earlier successes.
 */
export function createLoginLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler(req, res) {
      req.log?.warn({ code: ErrorCodes.RATE_LIMITED }, 'admin sign in rate limit exceeded');
      sendError(req, res, 429, ErrorCodes.RATE_LIMITED, 'Too many sign in attempts. Please wait a few minutes and try again.');
    },
  });
}

export function createUserLoginLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler(req, res) {
      req.log?.warn({ code: ErrorCodes.RATE_LIMITED }, 'user sign in rate limit exceeded');
      sendError(req, res, 429, ErrorCodes.RATE_LIMITED, 'Too many sign in attempts. Please wait a few minutes and try again.');
    },
  });
}

export function createRegisterLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(req, res) {
      req.log?.warn({ code: ErrorCodes.RATE_LIMITED }, 'registration rate limit exceeded');
      sendError(req, res, 429, ErrorCodes.RATE_LIMITED, 'Too many registration attempts. Please wait a few minutes and try again.');
    },
  });
}

export function createPasswordChangeLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(req, res) {
      req.log?.warn({ code: ErrorCodes.RATE_LIMITED }, 'password change rate limit exceeded');
      sendError(req, res, 429, ErrorCodes.RATE_LIMITED, 'Too many password change attempts. Please wait a few minutes and try again.');
    },
  });
}
