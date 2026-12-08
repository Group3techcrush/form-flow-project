import { Router } from 'express';
import { Capabilities, requireCapability } from '../auth/permissions.js';
import { createMeController } from '../controllers/meController.js';
import { noStore, requireUser } from '../middleware/auth.js';
import { methodNotAllowed } from '../middleware/notFound.js';
import { createUserDashboardService } from '../services/userDashboardService.js';

/**
 * The signed in user's dashboard API, mounted at /api/me. Read only: every
 * route needs a user session (an admin session is not one) and a capability.
 */
export function createMeRouter({ db, auth }) {
  const router = Router();
  const me = createMeController({ dashboard: createUserDashboardService({ db }) });
  const signedIn = requireUser(auth);
  const readOnly = methodNotAllowed(['GET', 'HEAD']);
  const can = (capability) => [signedIn, requireCapability(capability)];

  router.use(noStore);
  router.route('/submissions').get(...can(Capabilities.OWN_SUBMISSIONS_READ), me.listSubmissions).all(readOnly);
  router.route('/submissions/:id').get(...can(Capabilities.OWN_SUBMISSIONS_READ), me.getSubmission).all(readOnly);
  router.route('/stats').get(...can(Capabilities.OWN_STATS_READ), me.stats).all(readOnly);
  router.route('/activity').get(...can(Capabilities.OWN_ACTIVITY_READ), me.activity).all(readOnly);

  return router;
}
