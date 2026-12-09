import express, { Router } from 'express';
import { createAuthController } from '../controllers/authController.js';
import { noStore, rejectCrossSite, requireUser } from '../middleware/auth.js';
import { methodNotAllowed } from '../middleware/notFound.js';
import { requireJson } from '../middleware/requireJson.js';
import { createUserAuthService } from '../services/userAuthService.js';

const AUTH_JSON_LIMIT = '4kb';

/**
 * End user authentication API, mounted at /api/auth.
 * Uses a separate cookie (ff_user_session) and separate tables (users, user_sessions)
 * from the admin console. POST /login is the one sign in for everyone: an
 * address that belongs to a staff account opens a staff session instead (D-71).
 */
export function createAuthRouter({
  config,
  db,
  auth: sharedAuth,
  staffAuth = null,
  userLoginLimiter,
  registerLimiter,
  passwordChangeLimiter,
}) {
  const router = Router();
  const auth = sharedAuth ?? createUserAuthService({ db, sessionTtlMs: config.auth.sessionTtlMs });
  const controller = createAuthController({
    auth,
    cookie: { ttlMs: config.auth.sessionTtlMs, cookieSecure: config.auth.cookieSecure },
    emailVerificationEnabled: config.auth.emailVerificationEnabled,
    // POST /login also signs staff in, by email (DECISIONS D-71).
    staff: staffAuth ? { auth: staffAuth, cookie: { ttlMs: config.admin.sessionTtlMs, cookieSecure: config.admin.cookieSecure } } : null,
  });

  const signedIn = requireUser(auth);
  const csrf = rejectCrossSite(config.isDevelopment ? config.corsOrigins : []);
  const json = [csrf, requireJson, express.json({ limit: AUTH_JSON_LIMIT, strict: true })];

  router.use(noStore);

  router
    .route('/register')
    .post(...(registerLimiter ? [registerLimiter] : []), ...json, controller.register)
    .all(methodNotAllowed(['POST']));

  router
    .route('/login')
    .post(...(userLoginLimiter ? [userLoginLimiter] : []), ...json, controller.login)
    .all(methodNotAllowed(['POST']));

  router
    .route('/logout')
    .post(csrf, controller.logout)
    .all(methodNotAllowed(['POST']));

  router
    .route('/me')
    .get(signedIn, controller.me)
    .patch(...json, signedIn, controller.updateProfile)
    .all(methodNotAllowed(['GET', 'HEAD', 'PATCH']));

  router
    .route('/password')
    .post(signedIn, ...(passwordChangeLimiter ? [passwordChangeLimiter] : []), ...json, controller.changePassword)
    .all(methodNotAllowed(['POST']));

  router
    .route('/sessions')
    .get(signedIn, controller.listSessions)
    .delete(csrf, signedIn, controller.signOutEverywhere)
    .all(methodNotAllowed(['GET', 'HEAD', 'DELETE']));

  router
    .route('/sessions/:id')
    .delete(csrf, signedIn, controller.revokeSession)
    .all(methodNotAllowed(['DELETE']));

  router
    .route('/account')
    .delete(...json, signedIn, controller.deleteAccount)
    .all(methodNotAllowed(['DELETE']));

  return router;
}
