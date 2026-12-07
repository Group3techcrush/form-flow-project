/**
 * Database error helpers for PostgreSQL (pg driver, wrapped by Drizzle).
 *
 * Drizzle wraps driver errors in DrizzleQueryError, whose message and
 * `params` contain the query values (names, emails, messages). PostgreSQL's
 * own `detail` field can repeat the failing row. Neither may reach a
 * response or a log line: use rootDbError() to unwrap and safeDbError() to log.
 */

/** SQLSTATE codes the app reacts to. */
export const PgCodes = Object.freeze({
  UNIQUE_VIOLATION: '23505',
  CHECK_VIOLATION: '23514',
  NOT_NULL_VIOLATION: '23502',
  FOREIGN_KEY_VIOLATION: '23503',
  STRING_TOO_LONG: '22001',
  INVALID_TEXT_REPRESENTATION: '22P02',
  INVALID_PARAMETER_VALUE: '22023',
  UNDEFINED_TABLE: '42P01',
});

// Node socket errors and pg driver messages that mean "the server is not reachable right now".
const NETWORK_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE']);
const NETWORK_MESSAGES = [
  /connection terminated/i,
  /timeout exceeded when trying to connect/i,
  /client has encountered a connection error/i,
  /cannot use a pool after calling end/i,
];
// SQLSTATE: admin_shutdown, crash_shutdown, cannot_connect_now (starting up), too_many_connections, query_canceled (statement timeout).
const UNAVAILABLE_SQLSTATES = new Set(['57P01', '57P02', '57P03', '53300', '57014']);

export class DatabaseUnavailableError extends Error {
  constructor(message = 'Database is not connected') {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

const isSqlState = (code) => typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code);

/** The driver error inside any Drizzle wrapper (or the error itself). */
export function rootDbError(err) {
  let current = err;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    const wrapped = current.name === 'DrizzleQueryError' || 'params' in current || current.name === 'TransactionRollbackError';
    if (!wrapped || !current.cause) break;
    current = current.cause;
  }
  return current;
}

/** SQLSTATE of a PostgreSQL error, or undefined. */
export function pgCode(err) {
  const code = rootDbError(err)?.code;
  return isSqlState(code) ? code : undefined;
}

export function isDbUnavailableError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.name === 'DatabaseUnavailableError') return true;
  const root = rootDbError(err);
  if (!root || typeof root !== 'object') return false;
  if (root.name === 'DatabaseUnavailableError') return true;
  if (NETWORK_CODES.has(root.code)) return true;
  // Connecting to "localhost" tries IPv6 and IPv4; Node reports both failures in an AggregateError.
  if (Array.isArray(root.errors) && root.errors.some((e) => NETWORK_CODES.has(e?.code))) return true;
  if (isSqlState(root.code) && (root.code.startsWith('08') || UNAVAILABLE_SQLSTATES.has(root.code))) return true;
  return typeof root.message === 'string' && !isSqlState(root.code) && NETWORK_MESSAGES.some((re) => re.test(root.message));
}

/** True for errors raised by the database or the driver (as opposed to application errors). */
export function isDbError(err) {
  if (!err || typeof err !== 'object') return false;
  const root = rootDbError(err);
  return root !== err || isSqlState(root?.code) || isDbUnavailableError(err);
}

/**
 * Loggable form of a database error: SQLSTATE, the constraint, table and
 * column names, and the server message. Never the query values, the failing
 * row (`detail`) or a stack whose first line repeats the values. Messages of
 * class 22 (data exceptions) can quote the input, so they are left out.
 */
export function safeDbError(err) {
  const root = rootDbError(err) ?? {};
  const code = root.code ?? (Array.isArray(root.errors) ? root.errors.find((e) => e?.code)?.code : undefined);
  const out = { type: root.name ?? 'Error', code };
  if (!(isSqlState(code) && code.startsWith('22')) && typeof root.message === 'string') out.message = root.message;
  for (const key of ['severity', 'constraint', 'table', 'column', 'routine']) {
    if (typeof root[key] === 'string') out[key] = root[key];
  }
  return out;
}
