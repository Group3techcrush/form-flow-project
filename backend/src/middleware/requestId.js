import { randomUUID } from 'node:crypto';

// Accept an upstream id (Nginx $request_id is 32 hex chars) only if it is short and safe to log.
const SAFE_ID = /^[A-Za-z0-9._-]{8,128}$/;

export function requestId() {
  return function requestIdMiddleware(req, res, next) {
    const incoming = req.get('x-request-id');
    req.id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
    res.set('X-Request-Id', req.id);
    next();
  };
}
