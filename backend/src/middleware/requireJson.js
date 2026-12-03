import { AppError, ErrorCodes } from '../utils/errors.js';

/** Reject requests whose Content-Type is not application/json with 415. */
export function requireJson(req, res, next) {
  if (!req.is('application/json')) {
    next(
      new AppError(415, ErrorCodes.UNSUPPORTED_MEDIA_TYPE, 'Content-Type must be application/json', {
        headers: { 'Accept-Post': 'application/json' },
      }),
    );
    return;
  }
  next();
}
