import { ZodError } from 'zod';
import { PgCodes, isDbError, isDbUnavailableError, pgCode, safeDbError } from '../db/errors.js';
import { AppError, ErrorCodes, sendError } from '../utils/errors.js';
import { zodIssuesToDetails } from '../validation/details.js';

const REJECTED_BY_DATABASE = new Set([PgCodes.CHECK_VIOLATION, PgCodes.NOT_NULL_VIOLATION, PgCodes.STRING_TOO_LONG]);

/**
 * Translate any error into the standard error envelope.
 * Only known errors reveal a specific message. Everything else becomes a
 * generic INTERNAL_ERROR; the full error goes to the log, never the response.
 */
export function classifyError(err) {
  if (err instanceof AppError) {
    return { status: err.status, code: err.code, message: err.message, details: err.details, headers: err.headers };
  }
  if (err instanceof ZodError) {
    return {
      status: 400,
      code: ErrorCodes.VALIDATION_ERROR,
      message: 'Request validation failed',
      details: zodIssuesToDetails(err.issues),
    };
  }
  // body-parser errors carry a `type`.
  switch (err?.type) {
    case 'entity.parse.failed':
      return { status: 400, code: ErrorCodes.INVALID_JSON, message: 'Request body is not valid JSON' };
    case 'entity.too.large':
      return { status: 413, code: ErrorCodes.PAYLOAD_TOO_LARGE, message: 'Request body is too large' };
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return {
        status: 415,
        code: ErrorCodes.UNSUPPORTED_MEDIA_TYPE,
        message: 'Unsupported content encoding or charset',
      };
    default:
      break;
  }
  if (REJECTED_BY_DATABASE.has(pgCode(err))) {
    // A CHECK, NOT NULL or length constraint refused the row. Unreachable while zod runs first.
    return { status: 400, code: ErrorCodes.VALIDATION_ERROR, message: 'Request validation failed' };
  }
  if (isDbUnavailableError(err)) {
    return {
      status: 503,
      code: ErrorCodes.SERVICE_UNAVAILABLE,
      message: 'The service is temporarily unavailable. Please try again shortly.',
      headers: { 'Retry-After': '5' },
    };
  }
  return { status: 500, code: ErrorCodes.INTERNAL_ERROR, message: 'An unexpected error occurred' };
}

// Express recognises error handlers by arity, so all four parameters are required.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const { status, code, message, details, headers } = classifyError(err);
  const log = req.log ?? { error() {}, info() {} };
  if (status >= 500) {
    // Database errors carry query values and row data; log only their safe fields.
    log.error({ err: isDbError(err) ? safeDbError(err) : err, code }, 'request failed');
  } else {
    // Client errors: log the code only, never the payload.
    log.info({ code, status }, 'request rejected');
  }
  if (res.headersSent) {
    res.end();
    return;
  }
  if (headers) res.set(headers);
  sendError(req, res, status, code, message, details);
}
