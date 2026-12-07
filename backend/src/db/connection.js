import { setTimeout as delay } from 'node:timers/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { safeDbError } from './errors.js';
import * as schema from './schema.js';

export function backoffDelay(attempt, { baseMs = 500, maxMs = 30_000, random = Math.random } = {}) {
  const exp = Math.min(maxMs, baseMs * 2 ** attempt);
  // Full jitter between 50% and 100% of the exponential delay.
  return Math.round(exp / 2 + random() * (exp / 2));
}

/**
 * PostgreSQL adapter: owns one connection pool and the Drizzle instance on
 * top of it. Connections are opened on demand, so a request made while the
 * database is down fails fast (503) and the next one after it returns simply
 * works. connectWithRetry() waits for the first successful round trip and
 * logs the outcome; ping() is the real check used by /api/health. Nothing
 * here ever logs connection settings or passwords.
 */
export function createDatabase({ config, logger, retry = {} }) {
  const log = logger.child({ component: 'postgres' });
  const { statementTimeoutMs, ...connection } = config.database;
  const pool = new pg.Pool({
    ...connection,
    application_name: 'formflow-backend',
    statement_timeout: statementTimeoutMs, // the server cancels any statement running longer
    idleTimeoutMillis: 30_000,
    keepAlive: true,
  });
  const db = drizzle({ client: pool, schema });

  let stopped = false;
  let state = 'unknown'; // unknown, up or down: only used to log transitions once
  const markUp = () => {
    if (state !== 'up') log.info(state === 'down' ? 'reconnected' : 'connected');
    state = 'up';
  };
  const markDown = (err) => {
    if (state === 'up' && !stopped) log.warn({ err: safeDbError(err) }, 'database unreachable');
    state = 'down';
  };

  // An idle pooled connection can break (server restart, network). pg emits that here; without a
  // listener it would crash the process. The pool drops the broken connection and opens a new one later.
  pool.on('error', (err) => {
    if (!stopped) log.warn({ err: safeDbError(err) }, 'idle database connection closed');
  });

  async function connectWithRetry() {
    const maxAttempts = retry.maxAttempts ?? Infinity;
    for (let attempt = 0; !stopped && attempt < maxAttempts; attempt += 1) {
      try {
        await pool.query('SELECT 1');
        markUp();
        return true;
      } catch (err) {
        if (stopped) break;
        state = 'down';
        const wait = backoffDelay(attempt, retry);
        log.warn({ attempt: attempt + 1, retryInMs: wait, err: safeDbError(err) }, 'database connection failed, retrying');
        await delay(wait);
      }
    }
    return false;
  }

  /** Real round trip to the server, bounded by timeoutMs. Never throws. */
  async function ping(timeoutMs = 1000) {
    if (stopped) return false;
    let timer;
    const query = pool.query('SELECT 1').then(
      () => {
        markUp();
        return true;
      },
      (err) => {
        markDown(err);
        return false;
      },
    );
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    try {
      return await Promise.race([query, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function disconnect() {
    if (stopped) return;
    stopped = true;
    await pool.end();
    log.info('connection pool closed');
  }

  return { db, pool, connectWithRetry, ping, disconnect };
}
