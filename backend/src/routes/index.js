import express, { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';
import { createSubmissionController } from '../controllers/submissionController.js';
import { createVersionController } from '../controllers/versionController.js';
import { methodNotAllowed } from '../middleware/notFound.js';
import { requireJson } from '../middleware/requireJson.js';
import { createSubmissionService } from '../services/submissionService.js';
import { createAdminRouter } from './admin.js';

export const JSON_BODY_LIMIT = '16kb';

export function createApiRouter({ config, db, submissionLimiter, loginLimiter }) {
  const router = Router();
  const health = createHealthController({ db });
  const version = createVersionController({ config });
  const submissions = createSubmissionController({ service: createSubmissionService({ db }) });
  const readOnly = methodNotAllowed(['GET', 'HEAD']);

  router.route('/health/live').get(health.live).all(readOnly);
  router.route('/health').get(health.health).all(readOnly);
  router.route('/version').get(version.version).all(readOnly);

  const postPipeline = [
    ...(submissionLimiter ? [submissionLimiter] : []),
    requireJson,
    express.json({ limit: JSON_BODY_LIMIT, strict: true }),
    submissions.create,
  ];
  router.route('/submissions').post(...postPipeline).all(methodNotAllowed(['POST']));
  // Individual submissions are not readable on the public API. Signed in admins
  // read them under /api/admin (DECISIONS D-14, superseded in part by D-22).
  router.route('/submissions/:id').all(methodNotAllowed([]));

  router.use('/admin', createAdminRouter({ config, db, loginLimiter }));

  return router;
}
