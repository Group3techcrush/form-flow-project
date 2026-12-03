import { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';
import { createVersionController } from '../controllers/versionController.js';
import { methodNotAllowed } from '../middleware/notFound.js';

export function createApiRouter({ config, db }) {
  const router = Router();
  const health = createHealthController({ db });
  const version = createVersionController({ config });
  const readOnly = methodNotAllowed(['GET', 'HEAD']);

  router.route('/health/live').get(health.live).all(readOnly);
  router.route('/health').get(health.health).all(readOnly);
  router.route('/version').get(version.version).all(readOnly);

  return router;
}
