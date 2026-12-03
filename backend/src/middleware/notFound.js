import { ErrorCodes, sendError } from '../utils/errors.js';

export function notFound(req, res) {
  sendError(req, res, 404, ErrorCodes.NOT_FOUND, 'The requested resource was not found');
}

/** Terminal handler for a known path hit with an unsupported method. */
export function methodNotAllowed(allowed) {
  const allow = allowed.join(', ');
  return function methodNotAllowedHandler(req, res) {
    res.set('Allow', allow);
    sendError(req, res, 405, ErrorCodes.METHOD_NOT_ALLOWED, `Method ${req.method} is not allowed on this resource`);
  };
}
