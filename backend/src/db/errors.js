/**
 * Errors meaning "the database is not reachable right now". These map to
 * 503 SERVICE_UNAVAILABLE rather than 500, because they are transient.
 */
const UNAVAILABLE_NAMES = new Set([
  'MongoServerSelectionError',
  'MongooseServerSelectionError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoNotConnectedError',
  'MongoTopologyClosedError',
  'MongoPoolClearedError',
  'MongoExpiredSessionError',
  'DatabaseUnavailableError',
]);

export class DatabaseUnavailableError extends Error {
  constructor(message = 'Database is not connected') {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

export function isDbUnavailableError(err) {
  if (!err || typeof err !== 'object') return false;
  if (UNAVAILABLE_NAMES.has(err.name)) return true;
  // MongoServerError with a retryable "not primary / shutting down" style label.
  if (typeof err.hasErrorLabel === 'function' && err.hasErrorLabel('RetryableWriteError')) return true;
  return false;
}
