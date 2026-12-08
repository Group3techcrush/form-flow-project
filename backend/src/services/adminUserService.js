import { and, count, desc, eq, gt, ilike, or, sql } from 'drizzle-orm';
import { submissions, userSessions, users } from '../db/schema.js';
import { encodeCursor } from '../utils/cursor.js';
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
  };
}
