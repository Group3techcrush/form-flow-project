import pino from 'pino';
import { isDbError, safeDbError } from '../db/errors.js';

/**
 * Paths removed from every log line. Request bodies are never logged by
 * pino-http's default serializers; they are listed here as a second guard.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'req.body',
  'req.query',
  'body',
  'password',
  '*.password',
  'currentPassword',
  '*.currentPassword',
  'newPassword',
  '*.newPassword',
  'token',
  '*.token',
  'email',
  '*.email',
  'displayName',
  '*.displayName',
  'uri',
  '*.uri',
  'connectionString',
  '*.connectionString',
  // Drizzle and pg error fields that hold query values or row data (see src/db/errors.js).
  'params',
  '*.params',
  'detail',
  '*.detail',
];

/** Error serializer: database errors are reduced to their safe fields, everything else is logged as usual. */
function serializeError(err) {
  return isDbError(err) ? safeDbError(err) : pino.stdSerializers.err(err);
}

export function createLogger({ level = 'info', pretty = false, destination } = {}) {
  const options = {
    level,
    base: { service: 'formflow-backend' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, remove: true },
    serializers: { err: serializeError },
    // pino-pretty is a dev dependency, only used in development.
    transport: pretty && !destination ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
  };
  return destination ? pino(options, destination) : pino(options);
}

/**
 * Mask an email for logs, for example "jo***@example.com".
 * Only used where logging an address is unavoidable.
 */
export function maskEmail(email) {
  if (typeof email !== 'string') return undefined;
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`;
}
