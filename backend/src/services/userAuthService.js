import { and, desc, eq, gt, lte } from 'drizzle-orm';
import { getDummyHash, hashPassword, verifyPassword } from '../auth/password.js';
import { hashToken, newSessionToken } from '../auth/session.js';
import { userEvents, userSessions, users } from '../db/schema.js';
import { USER_EVENT_RETENTION_DAYS, toPublicUser, toPublicUserSession } from '../models/user.js';
import { isStaffEmail } from './adminAuthService.js';

const TOUCH_INTERVAL_MS = 60_000; // update lastSeenAt at most once a minute per session
const RETENTION_MS = USER_EVENT_RETENTION_DAYS * 86_400_000;

/** One activity feed entry, written in the same transaction as the change it records. */
const recordEvent = (tx, userId, type, at) => tx.insert(userEvents).values({ userId, type, createdAt: at });

/**
 * End user accounts and sessions. Separate from admin_users and admin_sessions
 * so an end user boundary failure can never cross into staff privileges.
 */
export function createUserAuthService({ db, sessionTtlMs, now = () => new Date() }) {
  const q = () => db.db;

  return {
    /**
     * Register an account. Always runs one scrypt hash even when the email is
     * already registered, so response status, body and timing never reveal
     * whether an address exists. A staff member's address counts as taken
     * (one address, one person: DECISIONS D-71).
     */
    async register({ email, displayName, password }) {
      const normalizedEmail = String(email).trim().toLowerCase();
      const passwordHash = await hashPassword(password);
      const at = now();
      return q().transaction(async (tx) => {
        if (await isStaffEmail(tx, normalizedEmail)) return { created: false };
        const inserted = await tx
          .insert(users)
          .values({ email: normalizedEmail, displayName, passwordHash, createdAt: at, updatedAt: at })
          .onConflictDoNothing({ target: users.email })
          .returning({ id: users.id });
        if (inserted.length > 0) await recordEvent(tx, inserted[0].id, 'account_created', at);
        return { created: inserted.length > 0 };
      });
    },

    /**
     * Check credentials and open a session. Returns null on any failure
     * (unknown email, wrong password, disabled account) without saying which.
     */
    async signIn(email, password, { userAgentLabel = 'Unknown browser', previousToken = null } = {}) {
      const normalizedEmail = String(email).trim().toLowerCase();
      const [user] = await q().select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
      // Always run one scrypt verification so timing does not reveal whether the email exists.
      const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
      if (!user || !ok || !user.active) return null;

      const at = now();
      const token = newSessionToken();
      const expiresAt = new Date(at.getTime() + sessionTtlMs);
      await q().transaction(async (tx) => {
        await tx.delete(userSessions).where(lte(userSessions.expiresAt, at));
        // Rotation: a session the browser already held (for this or another account) ends here.
        if (previousToken) await tx.delete(userSessions).where(eq(userSessions.tokenHash, hashToken(previousToken)));
        await tx.insert(userSessions).values({
          tokenHash: hashToken(token),
          userId: user.id,
          userAgentLabel,
          expiresAt,
          lastSeenAt: at,
        });
        await tx.update(users).set({ lastLoginAt: at }).where(eq(users.id, user.id));
        // Housekeeping for this account's activity feed, then record this sign in.
        await tx
          .delete(userEvents)
          .where(and(eq(userEvents.userId, user.id), lte(userEvents.createdAt, new Date(at.getTime() - RETENTION_MS))));
        await recordEvent(tx, user.id, 'signed_in', at);
      });
      return { token, expiresAt, user: toPublicUser(user) };
    },

    /** Resolve a cookie token to an active user session, or null. */
    async resolve(token) {
      if (!token) return null;
      const at = now();
      const tokenHash = hashToken(token);
      const [row] = await q()
        .select({ session: userSessions, user: users })
        .from(userSessions)
        .innerJoin(users, eq(users.id, userSessions.userId))
        .where(eq(userSessions.tokenHash, tokenHash))
        .limit(1);
      if (!row || row.session.expiresAt <= at || !row.user.active) return null;
      if (at - row.session.lastSeenAt > TOUCH_INTERVAL_MS) {
        await q().update(userSessions).set({ lastSeenAt: at }).where(eq(userSessions.id, row.session.id));
      }
      return {
        user: toPublicUser(row.user),
        userId: row.user.id,
        sessionId: row.session.id,
        tokenHash,
        expiresAt: row.session.expiresAt,
      };
    },

    async signOut(token) {
      if (!token) return;
      await q().delete(userSessions).where(eq(userSessions.tokenHash, hashToken(token)));
    },

    /**
     * Verify current password, update password hash, revoke all existing sessions
     * for the user, and issue one fresh rotated session.
     */
    async changePassword(userId, currentPassword, newPassword, { userAgentLabel = 'Unknown browser' } = {}) {
      const [user] = await q().select().from(users).where(eq(users.id, userId)).limit(1);
      const ok = await verifyPassword(currentPassword, user?.passwordHash ?? (await getDummyHash()));
      if (!user || !ok || !user.active) return { ok: false };

      const passwordHash = await hashPassword(newPassword);
      const at = now();
      const token = newSessionToken();
      const expiresAt = new Date(at.getTime() + sessionTtlMs);

      const updatedUser = await q().transaction(async (tx) => {
        const [saved] = await tx
          .update(users)
          .set({ passwordHash, updatedAt: at })
          .where(eq(users.id, user.id))
          .returning();
        await tx.delete(userSessions).where(eq(userSessions.userId, user.id));
        await tx.insert(userSessions).values({
          tokenHash: hashToken(token),
          userId: user.id,
          userAgentLabel,
          expiresAt,
          lastSeenAt: at,
        });
        await recordEvent(tx, user.id, 'password_changed', at);
        return saved;
      });
      return { ok: true, token, expiresAt, user: toPublicUser(updatedUser) };
    },

    /** Change display name, theme or time zone. Returns the updated public user, or null when the account is gone. */
    async updateProfile(userId, changes) {
      const [saved] = await q()
        .update(users)
        .set({ ...changes, updatedAt: now() })
        .where(and(eq(users.id, userId), eq(users.active, true)))
        .returning();
      return saved ? toPublicUser(saved) : null;
    },

    async listSessions(userId, currentTokenHash) {
      const at = now();
      const rows = await q()
        .select()
        .from(userSessions)
        .where(and(eq(userSessions.userId, userId), gt(userSessions.expiresAt, at)))
        .orderBy(desc(userSessions.lastSeenAt), desc(userSessions.id));
      return rows.map((row) => toPublicUserSession(row, currentTokenHash));
    },

    async revokeSession(userId, sessionId) {
      return q().transaction(async (tx) => {
        const deleted = await tx
          .delete(userSessions)
          .where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, userId)))
          .returning({ id: userSessions.id, tokenHash: userSessions.tokenHash });
        if (deleted.length > 0) await recordEvent(tx, userId, 'session_revoked', now());
        return deleted[0] ?? null;
      });
    },

    async signOutEverywhere(userId) {
      await q().transaction(async (tx) => {
        await tx.delete(userSessions).where(eq(userSessions.userId, userId));
        await recordEvent(tx, userId, 'signed_out_everywhere', now());
      });
    },

    /**
     * Delete the account after verifying the password. PostgreSQL cascades
     * user_sessions and sets submissions.user_id to NULL.
     */
    async deleteAccount(userId, password) {
      const [user] = await q().select().from(users).where(eq(users.id, userId)).limit(1);
      const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
      if (!user || !ok || !user.active) return false;
      await q().delete(users).where(eq(users.id, user.id));
      return true;
    },
  };
}
