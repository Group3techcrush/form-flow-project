import {
  clearUserSessionCookie,
  parseUserAgentLabel,
  readUserSessionToken,
  setSessionCookie,
  setUserSessionCookie,
} from '../auth/session.js';
import { AppError, ErrorCodes } from '../utils/errors.js';
import { ID_PATTERN } from '../validation/adminSchemas.js';
import { zodIssuesToDetails } from '../validation/details.js';
import {
  changePasswordSchema,
  deleteAccountSchema,
  registerSchema,
  updateProfileSchema,
  userLoginSchema,
} from '../validation/userAuthSchemas.js';

function parse(schema, value) {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Request validation failed', {
      details: zodIssuesToDetails(parsed.error.issues),
    });
  }
  return parsed.data;
}

/**
 * @param staff  optional { auth, cookie }: the admin auth service and the staff
 *               cookie settings. With it, the sign in page serves both realms (D-71).
 */
export function createAuthController({ auth, cookie, emailVerificationEnabled, staff = null }) {
  return {
    async register(req, res) {
      const input = parse(registerSchema, req.body);
      await auth.register(input);
      req.log?.info('user registration processed');
      res.status(202).json({
        message: 'If this email is not already registered, your account has been created. You can now sign in.',
      });
    },

    /**
     * One sign in for everyone (DECISIONS D-71). A staff account with this
     * email is tried first and opens a staff session; otherwise the end user
     * account. `realm` tells the page where to go. Both checks always run one
     * password verification each when the first one fails, so a failure takes
     * the same time and gives the same answer whoever the address belongs to.
     */
    async login(req, res) {
      const { email, password } = parse(userLoginSchema, req.body);
      if (staff) {
        const admin = await staff.auth.signInByEmail(email, password);
        if (admin) {
          setSessionCookie(req, res, admin.token, staff.cookie);
          req.log?.info({ adminUser: admin.user.username }, 'admin signed in');
          res.json({ realm: 'staff', user: admin.user, expiresAt: admin.expiresAt.toISOString() });
          return;
        }
      }
      const userAgentLabel = parseUserAgentLabel(req.get('user-agent'));
      const result = await auth.signIn(email, password, { userAgentLabel, previousToken: readUserSessionToken(req) });
      if (!result) {
        req.log?.warn('sign in failed');
        throw new AppError(401, ErrorCodes.INVALID_CREDENTIALS, 'Incorrect email or password');
      }
      setUserSessionCookie(req, res, result.token, cookie);
      req.log?.info({ userId: result.user.id }, 'user signed in');
      res.json({
        realm: 'user',
        user: result.user,
        expiresAt: result.expiresAt.toISOString(),
        emailVerificationEnabled,
      });
    },

    async logout(req, res) {
      await auth.signOut(readUserSessionToken(req));
      clearUserSessionCookie(req, res, cookie);
      req.log?.info('user signed out');
      res.status(204).end();
    },

    me(req, res) {
      res.json({
        user: req.user.user,
        expiresAt: req.user.expiresAt.toISOString(),
        emailVerificationEnabled,
      });
    },

    async updateProfile(req, res) {
      const changes = parse(updateProfileSchema, req.body);
      const user = await auth.updateProfile(req.user.userId, changes);
      if (!user) throw new AppError(401, ErrorCodes.UNAUTHORIZED, 'Please sign in to continue');
      // Field names only, never the values (a display name is personal data).
      req.log?.info({ userId: req.user.userId, fields: Object.keys(changes) }, 'user profile updated');
      res.json({ user, expiresAt: req.user.expiresAt.toISOString(), emailVerificationEnabled });
    },

    async changePassword(req, res) {
      const { currentPassword, newPassword } = parse(changePasswordSchema, req.body);
      const userAgentLabel = parseUserAgentLabel(req.get('user-agent'));
      const result = await auth.changePassword(req.user.userId, currentPassword, newPassword, { userAgentLabel });
      if (!result.ok) {
        req.log?.warn({ userId: req.user.userId }, 'user password change failed');
        throw new AppError(401, ErrorCodes.INVALID_CREDENTIALS, 'Current password is incorrect');
      }
      setUserSessionCookie(req, res, result.token, cookie);
      req.log?.info({ userId: req.user.userId }, 'user password changed');
      res.json({ user: result.user, expiresAt: result.expiresAt.toISOString() });
    },

    async listSessions(req, res) {
      const items = await auth.listSessions(req.user.userId, req.user.tokenHash);
      res.json({ items });
    },

    async revokeSession(req, res) {
      const { id } = req.params;
      if (!ID_PATTERN.test(id)) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Session not found');
      const deleted = await auth.revokeSession(req.user.userId, id);
      if (!deleted) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Session not found');
      if (deleted.tokenHash === req.user.tokenHash) {
        clearUserSessionCookie(req, res, cookie);
      }
      req.log?.info({ userId: req.user.userId, sessionId: deleted.id }, 'user session revoked');
      res.status(204).end();
    },

    async signOutEverywhere(req, res) {
      await auth.signOutEverywhere(req.user.userId);
      clearUserSessionCookie(req, res, cookie);
      req.log?.info({ userId: req.user.userId }, 'user signed out everywhere');
      res.status(204).end();
    },

    async deleteAccount(req, res) {
      const { password } = parse(deleteAccountSchema, req.body);
      const deleted = await auth.deleteAccount(req.user.userId, password);
      if (!deleted) {
        req.log?.warn({ userId: req.user.userId }, 'user account deletion failed');
        throw new AppError(401, ErrorCodes.INVALID_CREDENTIALS, 'Incorrect password');
      }
      clearUserSessionCookie(req, res, cookie);
      req.log?.info({ userId: req.user.userId }, 'user account deleted');
      res.status(204).end();
    },
  };
}
