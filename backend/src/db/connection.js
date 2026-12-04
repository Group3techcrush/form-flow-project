import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import { registerSubmissionModel } from '../models/submission.js';

// Query hardening (global): strip $-operators from filters built from objects,
// and throw on filter paths that are not in the schema.
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', 'throw');

const READY = 1; // mongoose.ConnectionStates.connected

export function backoffDelay(attempt, { baseMs = 500, maxMs = 30_000, random = Math.random } = {}) {
  const exp = Math.min(maxMs, baseMs * 2 ** attempt);
  // Full jitter between 50% and 100% of the exponential delay.
  return Math.round(exp / 2 + random() * (exp / 2));
}

/**
 * MongoDB adapter: owns one Mongoose connection, connects with retry and
 * exponential backoff, logs lifecycle events (never the URI), and exposes a
 * real ping for health checks.
 */
export function createDatabase({ config, logger, retry = {} }) {
  const log = logger.child({ component: 'mongo' });
  const connection = mongoose.createConnection();
  const models = { Submission: registerSubmissionModel(connection) };
  let stopped = false;
  let everConnected = false;

  const options = {
    dbName: config.mongo.dbName,
    appName: 'formflow-backend',
    bufferCommands: false, // fail fast instead of queueing while disconnected
    autoIndex: false, // indexes come from migrations only, in every environment (DECISIONS D-19)
    autoCreate: false, // the collection (with its validator) is created by migration 001
    serverSelectionTimeoutMS: config.mongo.serverSelectionTimeoutMS,
    connectTimeoutMS: 5000,
    maxPoolSize: 10,
  };

  connection.on('connected', () => {
    everConnected = true;
    log.info('connected');
  });
  connection.on('disconnected', () => {
    if (!stopped) log.warn('disconnected');
  });
  connection.on('reconnected', () => log.info('reconnected'));
  connection.on('error', (err) => log.error({ err: { name: err?.name, message: err?.message } }, 'connection error'));

  async function connectWithRetry() {
    const maxAttempts = retry.maxAttempts ?? Infinity;
    for (let attempt = 0; !stopped && attempt < maxAttempts; attempt += 1) {
      try {
        await connection.openUri(config.mongo.uri, options);
        return true;
      } catch (err) {
        if (stopped) break;
        const wait = backoffDelay(attempt, retry);
        log.warn({ attempt: attempt + 1, retryInMs: wait, errName: err?.name }, 'database connection failed, retrying');
        await delay(wait);
      }
    }
    return false;
  }

  function isConnected() {
    return connection.readyState === READY;
  }

  /** Real round trip to the server, bounded by timeoutMs. Never throws. */
  async function ping(timeoutMs = 1000) {
    if (!isConnected() || !connection.db) return false;
    let timer;
    try {
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      });
      const result = await Promise.race([
        connection.db.admin().ping().then((r) => r?.ok === 1),
        timeout,
      ]);
      return result === true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async function disconnect() {
    stopped = true;
    if (everConnected || connection.readyState !== 0) {
      await connection.close();
      log.info('connection closed');
    }
  }

  return { connection, models, connectWithRetry, isConnected, ping, disconnect };
}
