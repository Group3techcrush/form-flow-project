import { and, asc, avg, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { PgCodes, pgCode } from '../db/errors.js';
import { submissions, users } from '../db/schema.js';
import { toAdminSubmission } from '../models/submission.js';
import { AppError, ErrorCodes } from '../utils/errors.js';

export const EXPORT_MAX_ROWS = 10_000;
const EXPORT_BATCH_ROWS = 500;
const DAY_MS = 86_400_000;

/** Escape the LIKE wildcards (% and _) and the escape character itself, so search text matches literally. */
export function escapeLike(text) {
  return text.replace(/[\\%_]/g, '\\$&');
}

/**
 * Build the WHERE condition from already validated query values. Every value
 * becomes a query parameter; nothing from the request is ever spliced into SQL.
 * Returns undefined when there is nothing to filter.
 */
export function buildFilter({ q, from, to, status, userId, sender } = {}) {
  const conditions = [];
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    conditions.push(or(ilike(submissions.name, pattern), ilike(submissions.email, pattern), ilike(submissions.message, pattern)));
  }
  if (from) conditions.push(gte(submissions.createdAt, new Date(from)));
  if (to) conditions.push(lte(submissions.createdAt, new Date(to)));
  if (status === 'new') conditions.push(isNull(submissions.readAt));
  if (status === 'read') conditions.push(isNotNull(submissions.readAt));
  if (userId) conditions.push(eq(submissions.userId, userId));
  if (sender === 'anonymous') conditions.push(isNull(submissions.userId));
  if (sender === 'registered') conditions.push(isNotNull(submissions.userId));
  return conditions.length ? and(...conditions) : undefined;
}

/** YYYY-MM-DD for `date` as seen in `timeZone`. */
export function dayKey(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** The `count` calendar days ending with `lastKey` (inclusive), oldest first. DST safe. */
export function previousDays(lastKey, count) {
  const end = Date.parse(`${lastKey}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(end - (count - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

// Newest first by default. The id breaks ties between messages stored in the same millisecond.
const orderBy = (sort) =>
  sort === 'oldest' ? [asc(submissions.createdAt), asc(submissions.id)] : [desc(submissions.createdAt), desc(submissions.id)];

export function createAdminSubmissionService({ db, now = () => new Date() }) {
  const q = () => db.db;

  return {
    async list({ page, pageSize, sort, ...criteria }) {
      const where = buildFilter(criteria);
      const [[{ total }], rows] = await Promise.all([
        q().select({ total: count() }).from(submissions).where(where),
        q()
          .select()
          .from(submissions)
          .where(where)
          .orderBy(...orderBy(sort))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
      ]);
      return {
        items: rows.map(toAdminSubmission),
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      };
    },

    async get(id) {
      const [row] = await q().select().from(submissions).where(eq(submissions.id, id)).limit(1);
      return row ? toAdminSubmission(row) : null;
    },

    /** Record the first time an admin opens a message. Later opens keep the first record. */
    async markRead(id, username) {
      await q()
        .update(submissions)
        .set({ readAt: now(), readBy: username })
        .where(and(eq(submissions.id, id), isNull(submissions.readAt)));
      return this.get(id);
    },

    /**
     * Mark several messages as opened by `username`. Messages already opened
     * keep their first record. Unknown ids are ignored. Returns how many changed.
     */
    async markManyRead(ids, username) {
      const changed = await q()
        .update(submissions)
        .set({ readAt: now(), readBy: username })
        .where(and(inArray(submissions.id, ids), isNull(submissions.readAt)))
        .returning({ id: submissions.id });
      return { updated: changed.length };
    },

    /** Headline counts and a daily series, with calendar days in the viewer's time zone. */
    async stats({ timeZone, days = 14 }) {
      const at = now();
      const today = dayKey(at, timeZone);
      const last30 = previousDays(today, 30);
      // Over-fetch by a day on each side, then bucket by local day; the keys decide what counts.
      const since = new Date(Date.parse(`${last30[0]}T00:00:00Z`) - DAY_MS);
      const day = sql`to_char(${submissions.createdAt} AT TIME ZONE ${timeZone}, 'YYYY-MM-DD')`;

      let buckets;
      try {
        buckets = await q()
          .select({ date: day.mapWith(String), count: count() })
          .from(submissions)
          .where(gte(submissions.createdAt, since))
          .groupBy(sql`1`); // by position: the same expression twice would be two different parameters
      } catch (err) {
        if (pgCode(err) === PgCodes.INVALID_PARAMETER_VALUE) {
          throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Request validation failed', {
            details: [{ field: 'tz', message: 'Unknown time zone' }],
          });
        }
        throw err;
      }
      const byDay = new Map(buckets.map((b) => [b.date, b.count]));
      const sum = (keys) => keys.reduce((n, k) => n + (byDay.get(k) ?? 0), 0);

      const [[{ total, unread, averageSeconds }], [{ registeredUsers }]] = await Promise.all([
        q()
          .select({
            total: count(),
            unread: count(sql`CASE WHEN ${submissions.readAt} IS NULL THEN 1 END`),
            averageSeconds: avg(sql`extract(epoch from ${submissions.readAt} - ${submissions.createdAt})`).mapWith(Number),
          })
          .from(submissions),
        q().select({ registeredUsers: count() }).from(users),
      ]);

      return {
        total,
        unread,
        registeredUsers,
        averageSecondsToRead: total - unread > 0 ? Math.round(averageSeconds) : null,
        today: byDay.get(today) ?? 0,
        last7Days: sum(last30.slice(-7)),
        last30Days: sum(last30),
        daily: previousDays(today, days).map((date) => ({ date, count: byDay.get(date) ?? 0 })),
        timeZone,
        generatedAt: at.toISOString(),
      };
    },

    /**
     * Matching submissions for CSV export, at most EXPORT_MAX_ROWS, read in
     * batches by keyset (created_at, id) so memory use stays flat.
     */
    async *exportRows({ sort, ...criteria }) {
      const where = buildFilter(criteria);
      const newestFirst = sort !== 'oldest';
      let last;
      let sent = 0;
      while (sent < EXPORT_MAX_ROWS) {
        const limit = Math.min(EXPORT_BATCH_ROWS, EXPORT_MAX_ROWS - sent);
        const after = last
          ? newestFirst
            ? sql`(${submissions.createdAt}, ${submissions.id}) < (${last.createdAt}::timestamptz, ${last.id}::uuid)`
            : sql`(${submissions.createdAt}, ${submissions.id}) > (${last.createdAt}::timestamptz, ${last.id}::uuid)`
          : undefined;
        const rows = await q()
          .select()
          .from(submissions)
          .where(and(where, after))
          .orderBy(...orderBy(sort))
          .limit(limit);
        for (const row of rows) yield row;
        sent += rows.length;
        if (rows.length < limit) return;
        last = rows.at(-1);
      }
    },
  };
}
