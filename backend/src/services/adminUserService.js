import { and, count, desc, eq, gt, ilike, or, sql } from 'drizzle-orm';
import { hashPassword } from '../auth/password.js';
import { PgCodes, pgCode } from '../db/errors.js';
import { submissions, userEvents, userSessions, users } from '../db/schema.js';
import { encodeCursor } from '../utils/cursor.js';
import { isStaffEmail } from './adminAuthService.js';
import { escapeLike } from './adminSubmissionService.js';

/** What staff see of an end user account. Never the password hash. */
export function toAdminUser(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    active: row.active,
    emailVerifiedAt: row.emailVerifiedAt ? row.emailVerifiedAt.toISOString() : null,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A taken email address: another account, or a staff member (D-71), already uses it. */
export class EmailTakenError extends Error {
  constructor() {
    super('Email already in use');
    this.name = 'EmailTakenError';
  }
}

const isEmailTaken = (err) => pgCode(err) === PgCodes.UNIQUE_VIOLATION;

/** End user accounts as seen from the admin console. */
export function createAdminUserService({ db, now = () => new Date() }) {
  const q = () => db.db;

  return {
    /** Newest accounts first, keyset paged on (created_at, id). */
    async list({ q: search, status, limit, cursor }) {
      const conditions = [];
      if (search) {
        const pattern = `%${escapeLike(search)}%`;
        conditions.push(or(ilike(users.email, pattern), ilike(users.displayName, pattern)));
      }
      if (status === 'active') conditions.push(eq(users.active, true));
      if (status === 'inactive') conditions.push(eq(users.active, false));
      if (cursor) conditions.push(sql`(${users.createdAt}, ${users.id}) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`);
      const rows = await q()
        .select()
        .from(users)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(users.createdAt), desc(users.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      return { items: page.map(toAdminUser), nextCursor: rows.length > limit ? encodeCursor(page.at(-1)) : null };
    },

    /** One account with how many messages it sent and how many sessions are open. */
    async get(id) {
      const [row] = await q().select().from(users).where(eq(users.id, id)).limit(1);
      if (!row) return null;
      const [[{ submissionCount }], [{ activeSessions }]] = await Promise.all([
        q().select({ submissionCount: count() }).from(submissions).where(eq(submissions.userId, id)),
        q()
          .select({ activeSessions: count() })
          .from(userSessions)
          .where(and(eq(userSessions.userId, id), gt(userSessions.expiresAt, now()))),
      ]);
      return { ...toAdminUser(row), submissionCount, activeSessions };
    },

    /**
     * Deactivate or reactivate an account. Deactivating also ends every session
     * in the same transaction, so the person is signed out at once. Returns null
     * for an unknown id. Repeating the same change is harmless.
     */
    async setActive(id, active) {
      const changed = await q().transaction(async (tx) => {
        const updated = await tx.update(users).set({ active }).where(eq(users.id, id)).returning({ id: users.id });
        if (updated.length === 0) return false;
        if (!active) await tx.delete(userSessions).where(eq(userSessions.userId, id));
        return true;
      });
      return changed ? this.get(id) : null;
    },

    /**
     * Create an account for someone. Staff choose a first password, which the
     * person can change under Account. Throws EmailTakenError for a used address
     * (staff may know that; the public registration never says it).
     */
    async create({ email, displayName, password, active = true }) {
      const passwordHash = await hashPassword(password);
      const at = now();
      try {
        const id = await q().transaction(async (tx) => {
          if (await isStaffEmail(tx, email)) throw new EmailTakenError();
          const [row] = await tx
            .insert(users)
            .values({ email, displayName, passwordHash, active, createdAt: at, updatedAt: at })
            .returning({ id: users.id });
          await tx.insert(userEvents).values({ userId: row.id, type: 'account_created', createdAt: at });
          return row.id;
        });
        return this.get(id);
      } catch (err) {
        if (isEmailTaken(err)) throw new EmailTakenError();
        throw err;
      }
    },

    /**
     * Change email, display name or active state. A new email is not verified,
     * so emailVerifiedAt is cleared. Deactivating ends every session. Returns
     * null for an unknown id; throws EmailTakenError for a used address.
     */
    async update(id, changes) {
      const at = now();
      try {
        const changed = await q().transaction(async (tx) => {
          const [current] = await tx.select({ email: users.email }).from(users).where(eq(users.id, id)).limit(1).for('update');
          if (!current) return false;
          if (changes.email !== undefined && changes.email !== current.email && (await isStaffEmail(tx, changes.email))) {
            throw new EmailTakenError();
          }
          const set = { ...changes, updatedAt: at };
          if (changes.email !== undefined && changes.email !== current.email) set.emailVerifiedAt = null;
          await tx.update(users).set(set).where(eq(users.id, id));
          if (changes.active === false) await tx.delete(userSessions).where(eq(userSessions.userId, id));
          return true;
        });
        return changed ? this.get(id) : null;
      } catch (err) {
        if (isEmailTaken(err)) throw new EmailTakenError();
        throw err;
      }
    },

    /** Set a new password (for a person who lost theirs) and end every session. False for an unknown id. */
    async setPassword(id, password) {
      const passwordHash = await hashPassword(password);
      const at = now();
      return q().transaction(async (tx) => {
        const updated = await tx.update(users).set({ passwordHash, updatedAt: at }).where(eq(users.id, id)).returning({ id: users.id });
        if (updated.length === 0) return false;
        await tx.delete(userSessions).where(eq(userSessions.userId, id));
        await tx.insert(userEvents).values({ userId: id, type: 'password_changed', createdAt: at });
        return true;
      });
    },

    /**
     * Delete an account with its sessions and events (ON DELETE CASCADE). Its
     * messages stay for staff, no longer linked (ON DELETE SET NULL), exactly as
     * when people delete their own account. False for an unknown id.
     */
    async remove(id) {
      const deleted = await q().delete(users).where(eq(users.id, id)).returning({ id: users.id });
      return deleted.length > 0;
    },
  };
}
