import express from 'express';
import { pinoHttp } from 'pino-http';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import {
  createLoginLimiter,
  createPasswordChangeLimiter,
  createRegisterLimiter,
  createSubmissionLimiter,
  createUserLoginLimiter,
} from './middleware/rateLimit.js';
import { requestId } from './middleware/requestId.js';
import { devCors, securityHeaders } from './middleware/security.js';
import { createApiRouter } from './routes/index.js';

/**
 * Build the Express application. Does not listen and does not connect to the
 * database: dependencies are injected so tests can control them.
 *
 * @param {object} deps
 * @param {object} deps.config  validated config from loadConfig()
 * @param {object} deps.logger  pino logger
 * @param {object} deps.db      { ping(timeoutMs): Promise<boolean> }
 */
export function createApp({ config, logger, db }) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy); // hops of reverse proxies (Nginx = 1)
  app.set('json spaces', 0);

  app.use(requestId());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customLogLevel: (req, res, err) => {
        if (res.statusCode === 503) return 'warn'; // expected while the database is down
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      // The error handler already logs real errors with full detail; keep access lines short.
      customErrorObject: (req, res, error, val) => ({ ...val, err: undefined }),
      autoLogging: { ignore: (req) => req.url === '/api/health/live' },
      // Default serializers log method, url and headers only; drop the query string too.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  app.use(securityHeaders());
  const corsMiddleware = devCors(config);
  if (corsMiddleware) app.use('/api', corsMiddleware);

  const submissionLimiter = createSubmissionLimiter(config.rateLimit);
  const loginLimiter = createLoginLimiter(config.admin.loginRateLimit);
  const userLoginLimiter = createUserLoginLimiter(config.auth.loginRateLimit);
  const registerLimiter = createRegisterLimiter(config.auth.registerRateLimit);
  const passwordChangeLimiter = createPasswordChangeLimiter(config.auth.passwordChangeRateLimit);
  app.use(
    '/api',
    createApiRouter({
      config,
      db,
      submissionLimiter,
      loginLimiter,
      userLoginLimiter,
      registerLimiter,
      passwordChangeLimiter,
    }),
  );

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
