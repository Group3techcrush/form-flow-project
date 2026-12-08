import { Realms, makePrincipal } from '../auth/permissions.js';
import { readSessionToken } from '../auth/session.js';
import { AppError, ErrorCodes } from '../utils/errors.js';

/** Admin responses carry personal data: never cache them, never index them. */
export function adminNoStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
}

/**
 * Refuse state changing requests that a browser marks as cross site.
 * Defence in depth next to SameSite=Strict cookies and the JSON only rule.
 */
export function rejectCrossSite(req, res, next) {
  const site = req.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    next(new AppError(403, ErrorCodes.FORBIDDEN, 'Cross site requests are not allowed'));
    return;
  }
  next();
}

/** Require a valid admin session; sets req.admin and req.principal (staff realm). */
export function requireAdmin(authService) {
  return async function requireAdminSession(req, res, next) {
    const session = await authService.resolve(readSessionToken(req));
    if (!session) {
      next(new AppError(401, ErrorCodes.UNAUTHORIZED, 'Please sign in to continue'));
      return;
    }
    req.admin = session;
    req.principal = makePrincipal(Realms.STAFF, { id: session.userId, role: session.user.role });
    next();
  };
}
