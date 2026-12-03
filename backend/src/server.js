import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config/index.js';
import { createDatabase } from './db/connection.js';
import { createLogger } from './utils/logger.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    // Plain stderr: the logger depends on config. Messages never include values.
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
  throw err;
}

const logger = createLogger({ level: config.logLevel, pretty: config.isDevelopment });
const db = createDatabase({ config, logger });
const app = createApp({ config, logger, db });

const server = app.listen(config.port, config.host, () => {
  logger.info(
    { host: config.host, port: config.port, env: config.env, version: config.release.version, commit: config.release.commit },
    'FormFlow API listening',
  );
});
server.on('error', (err) => {
  logger.fatal({ err }, 'HTTP server error');
  process.exit(1);
});
// Keep-alive must outlive Nginx's upstream keepalive to avoid 502s on reused sockets.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 30_000;

// Connect in the background so the HTTP server (and /api/health/live) is up immediately.
db.connectWithRetry().catch((err) => logger.error({ err }, 'database connect loop stopped'));

let shuttingDown = false;
async function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  const forceExit = setTimeout(() => {
    logger.error('graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, config.shutdownTimeoutMs);
  forceExit.unref();

  try {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeIdleConnections();
    });
    await db.disconnect();
    logger.info('shutdown complete');
  } catch (err) {
    logger.error({ err }, 'error during shutdown');
    exitCode = 1;
  }
  logger.flush?.();
  process.exit(exitCode);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Unknown state: log and exit non zero so Docker restarts a clean process.
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception');
  shutdown('uncaughtException', 1);
});
