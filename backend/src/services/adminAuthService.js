import { asc, eq, lte } from 'drizzle-orm';
import { getDummyHash, hashPassword, verifyPassword } from '../auth/password.js';
import { hashToken, newSessionToken } from '../auth/session.js';
import { adminSessions, adminUsers, users } from '../db/schema.js';

const TOUCH_INTERVAL_MS = 60_000; // update lastSeenAt at most once a minute per session

export function toPublicAdmin(user) {
  return { username: user.username, email: user.email ?? null, role: user.role };
}

/** The address already belongs to an end user account. */
export class EmailInUseError extends Error {
  constructor() {
    super('Email belongs to a user account');
    this.name = 'EmailInUseError';
  }
}

const normalizeEmail = (email) => String(email).trim().toLowerCase();

/**
 * One email address belongs to one person: staff and end users share the
 * sign in page (DECISIONS D-71), so an address used in one realm is refused
 * in the other. `db` may be a transaction.
 */
export async function isStaffEmail(db, email) {
  const rows = await db.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, normalizeEmail(email))).limit(1);
  return rows.length > 0;
}

export async function isUserEmail(db, email) {
  const rows = await db.select({ id: users.id }).from(users).where(eq(users.email, normalizeEmail(email))).limit(1);
  return rows.length > 0;
}

/**
 * Admin accounts and sessions. Accounts are managed from the command line
 * (src/admin.js); HTTP only signs in, checks and ends sessions.
 */
export function createAdminAuthService({ db, sessionTtlMs, now = () => new Date() }) {
  const q = () => db.db;

  async function openSession(user, password) {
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
  }

  return {
    /**
     * Check credentials and open a session. Returns null on any failure
     * (unknown user, wrong password, disabled account) without saying which.
     * Used by POST /api/admin/session, which takes a username.
     */
    async signIn(username, password) {
      const [user] = await q()
        .select()
        .from(adminUsers)
        .where(eq(adminUsers.username, String(username).trim().toLowerCase()))
        .limit(1);
      return openSession(user, password);
    },

    /**
     * The same check by email, for the shared sign in page (POST /api/auth/login,
     * DECISIONS D-71). An account without an email never matches.
     */
    async signInByEmail(email, password) {
      const [user] = await q().select().from(adminUsers).where(eq(adminUsers.email, normalizeEmail(email))).limit(1);
      return openSession(user, password);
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

    /**
     * Create an account. Throws EmailInUseError when an end user already has
     * the address; a taken username or staff email fails on the unique index.
     */
    async createUser(username, password, email) {
      const passwordHash = await hashPassword(password);
      return q().transaction(async (tx) => {
        if (email && (await isUserEmail(tx, email))) throw new EmailInUseError();
        const [row] = await tx
          .insert(adminUsers)
          .values({ username, email: email ? normalizeEmail(email) : null, passwordHash })
          .returning();
        return toPublicAdmin(row);
      });
    },

    /** Set the sign in email. False if no such account; EmailInUseError when an end user has it. */
    async setEmail(username, email) {
      return q().transaction(async (tx) => {
        if (await isUserEmail(tx, email)) throw new EmailInUseError();
        const updated = await tx
          .update(adminUsers)
          .set({ email: normalizeEmail(email) })
          .where(eq(adminUsers.username, username))
          .returning({ id: adminUsers.id });
        return updated.length > 0;
      });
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
          email: adminUsers.email,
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
