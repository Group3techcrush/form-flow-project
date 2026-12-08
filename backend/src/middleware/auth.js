import { Realms, makePrincipal } from '../auth/permissions.js';
import { readUserSessionToken } from '../auth/session.js';
import { AppError, ErrorCodes } from '../utils/errors.js';

/** Authenticated user responses carry personal data: never cache or index them. */
export function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
}

/**
 * Refuse state changing requests that come from another site. Defence in depth
 * alongside SameSite=Strict cookies and JSON only bodies.
 *
 * Every current browser sends Sec-Fetch-Site, which a page cannot forge, so when
 * it is present it decides alone. Origin is compared with Host only for older
 * browsers that do not send it. (Behind a proxy Host must keep its port: Nginx
 * forwards $http_host for that reason.)
 */
export function rejectCrossSite(allowedOrigins = []) {
  const allowed = new Set(allowedOrigins);
  return function checkSameOrigin(req, res, next) {
    const site = req.get('sec-fetch-site');
    if (site) {
      if (site === 'same-origin' || site === 'none') next();
      else next(new AppError(403, ErrorCodes.FORBIDDEN, 'Cross site requests are not allowed'));
      return;
    }
    const origin = req.get('origin');
    if (origin && !allowed.has(origin)) {
      const host = req.get('host');
      let originHost;
      try {
        originHost = new URL(origin).host;
      } catch {
        originHost = null;
      }
      if (!originHost || !host || originHost !== host) {
        next(new AppError(403, ErrorCodes.FORBIDDEN, 'Cross site requests are not allowed'));
        return;
      }
    }
    next();
  };
}

/** Require a valid end user session; sets req.user and req.principal (user realm). */
export function requireUser(authService) {
  return async function requireUserSession(req, res, next) {
    const session = await authService.resolve(readUserSessionToken(req));
    if (!session) {
      next(new AppError(401, ErrorCodes.UNAUTHORIZED, 'Please sign in to continue'));
      return;
    }
    req.user = session;
    req.principal = makePrincipal(Realms.USER, { id: session.userId, role: session.user.role });
    next();
  };
}

/**
 * Use a user session when there is a valid one, and carry on anonymously when
 * there is none (no cookie, expired, revoked or disabled). Only a database error
 * stops the request, and only when a cookie was actually sent.
 */
export function optionalUser(authService) {
  return async function optionalUserSession(req, res, next) {
    const token = readUserSessionToken(req);
    if (!token) {
      next();
      return;
    }
    const session = await authService.resolve(token);
    if (session) {
      req.user = session;
      req.principal = makePrincipal(Realms.USER, { id: session.userId, role: session.user.role });
    }
    next();
  };
}
