import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createLogger } from '../../src/utils/logger.js';
import { buildTestConfig } from './testApp.js';

export { startPostgres } from './postgres.js';

/**
 * Build the real app wired to a real database.
 * @param {object} p
 * @param {string} p.url          postgres:// URL (database name included)
 * @param {object} [p.env]        extra env overrides
 * @param {boolean} [p.migrate]   run migrations after connecting (default true)
 */
export async function buildRealApp({ url, env = {}, migrate = true, connect = true, logDestination }) {
  const config = buildTestConfig({ DATABASE_URL: url, DB_CONNECT_TIMEOUT_MS: '1000', ...env });
  const logger = logDestination
    ? createLogger({ level: 'trace', destination: logDestination })
    : createLogger({ level: 'silent' });
  const db = createDatabase({ config, logger, retry: { baseMs: 50, maxMs: 200 } });
  if (connect) {
    await db.connectWithRetry();
    if (migrate) await runMigrations(db.pool, { logger });
  }
  const app = createApp({ config, logger, db });
  return { app, db, config };
}

export const VALID = Object.freeze({
  name: 'John Doe',
  email: 'john@example.com',
  message: 'I would like to know more about FormFlow.',
});

export const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
