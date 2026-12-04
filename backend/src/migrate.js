/**
 * CLI: `npm run migrate`. Connects (with a bounded retry), applies pending
 * migrations and exits 0 on success, 1 on failure. Safe to run on every deploy.
 */
import { ConfigError, loadConfig } from './config/index.js';
import { createDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { createLogger } from './utils/logger.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
  throw err;
}

const logger = createLogger({ level: config.logLevel, pretty: config.isDevelopment }).child({ task: 'migrate' });
const db = createDatabase({ config, logger, retry: { maxAttempts: 8, maxMs: 5000 } }); // about 10 to 20 s in total

let exitCode = 0;
try {
  if (!(await db.connectWithRetry())) throw new Error('Could not connect to the database');
  await runMigrations(db.connection.db, { logger });
} catch (err) {
  logger.error({ err: { name: err?.name, message: err?.message, code: err?.code } }, 'migration failed');
  exitCode = 1;
} finally {
  await db.disconnect().catch(() => {});
}
logger.flush?.();
process.exit(exitCode);
