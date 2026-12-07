import { asc, eq, lte } from 'drizzle-orm';
import { getDummyHash, hashPassword, verifyPassword } from '../auth/password.js';
import { hashToken, newSessionToken } from '../auth/session.js';
import { adminSessions, adminUsers } from '../db/schema.js';

const TOUCH_INTERVAL_MS = 60_000; // update lastSeenAt at most once a minute per session

export function toPublicAdmin(user) {
  return { username: user.username, role: user.role };
}

/**
 * Admin accounts and sessions. Accounts are managed from the command line
 * (src/admin.js); HTTP only signs in, checks and ends sessions.
 */
export function createAdminAuthService({ db, sessionTtlMs, now = () => new Date() }) {
  const q = () => db.db;

  return {
    /**
     * Check credentials and open a session. Returns null on any failure
     * (unknown user, wrong password, disabled account) without saying which.
     */
    async signIn(username, password) {
      const [user] = await q()
        .select()
        .from(adminUsers)
        .where(eq(adminUsers.username, String(username).trim().toLowerCase()))
        .limit(1);
      // Always run one scrypt verification so timing does not reveal whether the account exists.
      const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
      if (!user || !ok || !user.active) return null;

      const at = now();
      const token = newSessionToken();
      const expiresAt = new Date(at.getTime() + sessionTtlMs);
      await q().transaction(async (tx) => {
        // Housekeeping: PostgreSQL has no TTL index, so expired sessions are removed here.
        await tx.delete(adminSessions).where(lte(adminSessions.expiresAt, at));
        await tx.insert(adminSessions).values({ tokenHash: hashToken(token), userId: user.id, expiresAt, lastSeenAt: at });
        await tx.update(adminUsers).set({ lastLoginAt: at }).where(eq(adminUsers.id, user.id));
      });
      return { token, expiresAt, user: toPublicAdmin(user) };
    },

    /** Resolve a cookie token to an active admin, or null. */
    async resolve(token) {
      if (!token) return null;
      const at = now();
      const [row] = await q()
        .select({ session: adminSessions, user: adminUsers })
        .from(adminSessions)
        .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.userId))
        .where(eq(adminSessions.tokenHash, hashToken(token)))
        .limit(1);
      if (!row || row.session.expiresAt <= at || !row.user.active) return null;
      if (at - row.session.lastSeenAt > TOUCH_INTERVAL_MS) {
        await q().update(adminSessions).set({ lastSeenAt: at }).where(eq(adminSessions.id, row.session.id));
      }
      return { user: toPublicAdmin(row.user), userId: row.user.id, expiresAt: row.session.expiresAt };
    },

    async signOut(token) {
      if (!token) return;
      await q().delete(adminSessions).where(eq(adminSessions.tokenHash, hashToken(token)));
    },

    // Account management, used by the CLI.

    async createUser(username, password) {
      const [row] = await q()
        .insert(adminUsers)
        .values({ username, passwordHash: await hashPassword(password) })
        .returning();
      return toPublicAdmin(row);
    },

    /** Set a new password and end every session of that account. Returns false if no such user. */
    async setPassword(username, password) {
      const passwordHash = await hashPassword(password);
      return q().transaction(async (tx) => {
        const [user] = await tx.update(adminUsers).set({ passwordHash }).where(eq(adminUsers.username, username)).returning({ id: adminUsers.id });
        if (!user) return false;
        await tx.delete(adminSessions).where(eq(adminSessions.userId, user.id));
        return true;
      });
    },

    /** Enable or disable an account. Disabling ends its sessions. Returns false if no such user. */
    async setActive(username, active) {
      return q().transaction(async (tx) => {
        const [user] = await tx.update(adminUsers).set({ active }).where(eq(adminUsers.username, username)).returning({ id: adminUsers.id });
        if (!user) return false;
        if (!active) await tx.delete(adminSessions).where(eq(adminSessions.userId, user.id));
        return true;
      });
    },

    async listUsers() {
      return q()
        .select({
          username: adminUsers.username,
          role: adminUsers.role,
          active: adminUsers.active,
          createdAt: adminUsers.createdAt,
          lastLoginAt: adminUsers.lastLoginAt,
        })
        .from(adminUsers)
        .orderBy(asc(adminUsers.username));
    },
  };
}
