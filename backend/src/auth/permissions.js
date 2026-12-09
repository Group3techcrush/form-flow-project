import { AppError, ErrorCodes } from '../utils/errors.js';

/**
 * Who may do what. Routes check named capabilities, never role names, so a new
 * role is one entry in ROLE_CAPABILITIES and no route changes.
 *
 * Staff and end users are separate realms with separate tables and cookies
 * (DECISIONS D-37). A role name only has meaning inside its realm: even if a
 * user row ever carried the role "admin", it would map to nothing here.
 */
export const Realms = Object.freeze({ USER: 'user', STAFF: 'staff' });

export const Capabilities = Object.freeze({
  // End users: their own data only.
  OWN_SUBMISSIONS_CREATE: 'submissions:create:own',
  OWN_SUBMISSIONS_READ: 'submissions:read:own',
  OWN_STATS_READ: 'stats:read:own',
  // Staff.
  ANY_SUBMISSIONS_READ: 'submissions:read:any',
  SUBMISSIONS_MARK_READ: 'submissions:mark-read',
  SUBMISSIONS_EXPORT: 'submissions:export',
  GLOBAL_STATS_READ: 'stats:read:global',
  USERS_READ: 'users:read',
  USERS_MANAGE: 'users:manage',
  // Every account's activity feed (D-72). Users no longer see a feed of their own.
  ANY_ACTIVITY_READ: 'activity:read:any',
});

const C = Capabilities;

const ROLE_CAPABILITIES = Object.freeze({
  [Realms.USER]: Object.freeze({
    user: [C.OWN_SUBMISSIONS_CREATE, C.OWN_SUBMISSIONS_READ, C.OWN_STATS_READ],
  }),
  [Realms.STAFF]: Object.freeze({
    admin: [
      C.ANY_SUBMISSIONS_READ,
      C.SUBMISSIONS_MARK_READ,
      C.SUBMISSIONS_EXPORT,
      C.GLOBAL_STATS_READ,
      C.USERS_READ,
      C.USERS_MANAGE,
      C.ANY_ACTIVITY_READ,
    ],
  }),
});

const EMPTY = Object.freeze(new Set());

/** The capabilities of `role` in `realm`. Unknown realms and roles get none. */
export function capabilitiesFor(realm, role) {
  const roles = Object.hasOwn(ROLE_CAPABILITIES, realm) ? ROLE_CAPABILITIES[realm] : null;
  if (!roles || !Object.hasOwn(roles, role)) return EMPTY;
  return new Set(roles[role]);
}

/** The roles each realm knows, for tests that every stored role is mapped. */
export function knownRoles(realm) {
  return Object.keys(ROLE_CAPABILITIES[realm] ?? {});
}

/** What the session middleware puts on req.principal. */
export function makePrincipal(realm, { id, role }) {
  return Object.freeze({ realm, id, role, capabilities: capabilitiesFor(realm, role) });
}

/**
 * Allow the request only if the signed in principal has `capability`.
 * Mount after requireAdmin or requireUser. Without a principal the answer is
 * 401, so a route that forgets the session middleware stays closed.
 */
export function requireCapability(capability) {
  if (!Object.values(Capabilities).includes(capability)) throw new Error(`Unknown capability: ${capability}`);
  return function checkCapability(req, res, next) {
    if (!req.principal) {
      next(new AppError(401, ErrorCodes.UNAUTHORIZED, 'Please sign in to continue'));
      return;
    }
    if (!req.principal.capabilities.has(capability)) {
      req.log?.warn({ capability, realm: req.principal.realm }, 'capability denied');
      next(new AppError(403, ErrorCodes.FORBIDDEN, 'You do not have permission to do this'));
      return;
    }
    next();
  };
}
