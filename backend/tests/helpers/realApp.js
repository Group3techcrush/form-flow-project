import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createLogger } from '../../src/utils/logger.js';
import { buildTestConfig } from './testApp.js';

/** Start a real mongod (in-memory storage engine) for one test file. */
export async function startMongo(opts) {
  return MongoMemoryServer.create(opts);
}

/**
 * Build the real app wired to a real database.
 * @param {object} p
 * @param {string} p.uri          mongodb URI (database name included)
 * @param {object} [p.env]        extra env overrides
 * @param {boolean} [p.migrate]   run migrations after connecting (default true)
 */
export async function buildRealApp({ uri, env = {}, migrate = true, connect = true, logDestination }) {
  const config = buildTestConfig({ MONGODB_URI: uri, MONGO_SERVER_SELECTION_TIMEOUT_MS: '1000', ...env });
  const logger = logDestination
    ? createLogger({ level: 'trace', destination: logDestination })
    : createLogger({ level: 'silent' });
  const db = createDatabase({ config, logger, retry: { baseMs: 50, maxMs: 200 } });
  if (connect) {
    await db.connectWithRetry();
    if (migrate) await runMigrations(db.connection.db, { logger });
  }
  const app = createApp({ config, logger, db });
  return { app, db, config };
}

export const VALID = Object.freeze({
  name: 'John Doe',
  email: 'john@example.com',
  message: 'I would like to know more about FormFlow.',
});
