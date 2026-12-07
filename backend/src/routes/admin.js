import express, { Router } from 'express';
import { createAdminController } from '../controllers/adminController.js';
import { adminNoStore, rejectCrossSite, requireAdmin } from '../middleware/admin.js';
import { methodNotAllowed } from '../middleware/notFound.js';
import { requireJson } from '../middleware/requireJson.js';
import { createAdminAuthService } from '../services/adminAuthService.js';
import { createAdminSubmissionService } from '../services/adminSubmissionService.js';

const ADMIN_JSON_LIMIT = '4kb';

/**
 * Admin console API, mounted at /api/admin. Every route except sign in and
 * sign out requires a session. Read only access to submissions, plus
 * "mark as opened". See docs/API.md and DECISIONS D-22 to D-26.
 */
export function createAdminRouter({ config, db, loginLimiter }) {
  const router = Router();
  const auth = createAdminAuthService({ db, sessionTtlMs: config.admin.sessionTtlMs });
  const submissions = createAdminSubmissionService({ db });
  const admin = createAdminController({
    auth,
    submissions,
    cookie: { ttlMs: config.admin.sessionTtlMs, cookieSecure: config.admin.cookieSecure },
  });
  const signedIn = requireAdmin(auth);
  const json = [rejectCrossSite, requireJson, express.json({ limit: ADMIN_JSON_LIMIT, strict: true })];
  const readOnly = methodNotAllowed(['GET', 'HEAD']);
  const postOnly = methodNotAllowed(['POST']);

  router.use(adminNoStore);

  router
    .route('/session')
    .post(...(loginLimiter ? [loginLimiter] : []), ...json, admin.login)
    .get(signedIn, admin.me)
    .delete(rejectCrossSite, admin.logout)
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'DELETE']));

  router.route('/stats').get(signedIn, admin.stats).all(readOnly);
  router.route('/submissions').get(signedIn, admin.list).all(readOnly);
  router.route('/submissions/export').get(signedIn, admin.exportCsv).all(readOnly);
  router.route('/submissions/:id').get(signedIn, admin.get).all(readOnly);
  router.route('/submissions/:id/read').post(...json, signedIn, admin.markRead).all(postOnly);

  return router;
}
