import express, { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';
import { createSubmissionController } from '../controllers/submissionController.js';
import { createVersionController } from '../controllers/versionController.js';
import { methodNotAllowed } from '../middleware/notFound.js';
import { requireJson } from '../middleware/requireJson.js';
import { noStore, rejectCrossSite, requireUser } from '../middleware/auth.js';
import { Capabilities, requireCapability } from '../auth/permissions.js';
import { createSubmissionService } from '../services/submissionService.js';
import { createAdminAuthService } from '../services/adminAuthService.js';
import { createUserAuthService } from '../services/userAuthService.js';
import { createAdminRouter } from './admin.js';
import { createAuthRouter } from './auth.js';
import { createMeRouter } from './me.js';

export const JSON_BODY_LIMIT = '16kb';

export function createApiRouter({
  config,
  db,
  submissionLimiter,
  loginLimiter,
  userLoginLimiter,
  registerLimiter,
  passwordChangeLimiter,
}) {
  const router = Router();
  const health = createHealthController({ db });
  const version = createVersionController({ config });
  const submissions = createSubmissionController({ service: createSubmissionService({ db }) });
  const readOnly = methodNotAllowed(['GET', 'HEAD']);
  // One user session service for sign in, the dashboard and sending messages.
  const userAuth = createUserAuthService({ db, sessionTtlMs: config.auth.sessionTtlMs });
  // Staff sessions: the admin API checks them, and the shared sign in opens them (D-71).
  const staffAuth = createAdminAuthService({ db, sessionTtlMs: config.admin.sessionTtlMs });

  router.route('/health/live').get(health.live).all(readOnly);
  router.route('/health').get(health.health).all(readOnly);
  router.route('/version').get(version.version).all(readOnly);

  // Only signed in users may send a message (DECISIONS D-66). The session is
  // checked before the body is read, and the message is linked to that account.
  const postPipeline = [
    ...(submissionLimiter ? [submissionLimiter] : []),
    noStore,
    rejectCrossSite(config.isDevelopment ? config.corsOrigins : []),
    requireUser(userAuth),
    requireCapability(Capabilities.OWN_SUBMISSIONS_CREATE),
    requireJson,
    express.json({ limit: JSON_BODY_LIMIT, strict: true }),
    submissions.create,
  ];
  router.route('/submissions').post(...postPipeline).all(methodNotAllowed(['POST']));
  // Individual submissions are not readable on the public API. Signed in admins
  // read them under /api/admin (DECISIONS D-14, superseded in part by D-22).
  router.route('/submissions/:id').all(methodNotAllowed([]));

  router.use('/auth', createAuthRouter({ config, db, auth: userAuth, staffAuth, userLoginLimiter, registerLimiter, passwordChangeLimiter }));
  router.use('/me', createMeRouter({ db, auth: userAuth }));
  router.use('/admin', createAdminRouter({ config, db, auth: staffAuth, loginLimiter }));

  return router;
}
