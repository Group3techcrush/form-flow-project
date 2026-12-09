import express, { Router } from 'express';
import { Capabilities, requireCapability } from '../auth/permissions.js';
import { createAdminController } from '../controllers/adminController.js';
import { adminNoStore, rejectCrossSite, requireAdmin } from '../middleware/admin.js';
import { methodNotAllowed } from '../middleware/notFound.js';
import { requireJson } from '../middleware/requireJson.js';
import { createAdminActivityService } from '../services/adminActivityService.js';
import { createAdminAuthService } from '../services/adminAuthService.js';
import { createAdminSubmissionService } from '../services/adminSubmissionService.js';
import { createAdminUserService } from '../services/adminUserService.js';

const ADMIN_JSON_LIMIT = '4kb';

/**
 * Admin console API, mounted at /api/admin. Every route except sign in and
 * sign out requires a staff session and a capability (src/auth/permissions.js).
 * Read only access to submissions plus "mark as opened", and end user account
 * management: list, view, create, edit, set a new password, deactivate and
 * delete, and every account's activity feed. Staff normally sign in on the
 * shared page (POST /api/auth/login, D-71); POST /session takes a username
 * and stays for scripts. See docs/API.md and DECISIONS D-22 to D-26, D-45,
 * D-68, D-71 and D-72.
 */
export function createAdminRouter({ config, db, auth: sharedAuth, loginLimiter }) {
  const router = Router();
  const auth = sharedAuth ?? createAdminAuthService({ db, sessionTtlMs: config.admin.sessionTtlMs });
  const submissions = createAdminSubmissionService({ db });
  const admin = createAdminController({
    auth,
    submissions,
    users: createAdminUserService({ db }),
    activity: createAdminActivityService({ db }),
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

  const C = Capabilities;
  const can = (capability) => [signedIn, requireCapability(capability)];

  router.route('/stats').get(...can(C.GLOBAL_STATS_READ), admin.stats).all(readOnly);
  router.route('/submissions').get(...can(C.ANY_SUBMISSIONS_READ), admin.list).all(readOnly);
  router.route('/submissions/export').get(...can(C.SUBMISSIONS_EXPORT), admin.exportCsv).all(readOnly);
  router.route('/submissions/read').post(...json, ...can(C.SUBMISSIONS_MARK_READ), admin.markManyRead).all(postOnly);
  router.route('/submissions/:id').get(...can(C.ANY_SUBMISSIONS_READ), admin.get).all(readOnly);
  router.route('/submissions/:id/read').post(...json, ...can(C.SUBMISSIONS_MARK_READ), admin.markRead).all(postOnly);

  router
    .route('/users')
    .get(...can(C.USERS_READ), admin.listUsers)
    .post(...json, ...can(C.USERS_MANAGE), admin.createUser)
    .all(methodNotAllowed(['GET', 'HEAD', 'POST']));
  router
    .route('/users/:id')
    .get(...can(C.USERS_READ), admin.getUser)
    .patch(...json, ...can(C.USERS_MANAGE), admin.updateUser)
    .delete(rejectCrossSite, ...can(C.USERS_MANAGE), admin.deleteUser)
    .all(methodNotAllowed(['GET', 'HEAD', 'PATCH', 'DELETE']));
  router.route('/users/:id/password').post(...json, ...can(C.USERS_MANAGE), admin.setUserPassword).all(postOnly);
  router.route('/users/:id/deactivate').post(...json, ...can(C.USERS_MANAGE), admin.deactivateUser).all(postOnly);
  router.route('/activity').get(...can(C.ANY_ACTIVITY_READ), admin.listActivity).all(readOnly);
  router.route('/users/:id/reactivate').post(...json, ...can(C.USERS_MANAGE), admin.reactivateUser).all(postOnly);

  return router;
}
