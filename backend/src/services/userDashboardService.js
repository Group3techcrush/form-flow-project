import { and, avg, count, desc, eq, gte, ilike, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { PgCodes, pgCode } from '../db/errors.js';
import { submissions, userEvents } from '../db/schema.js';
import { toUserSubmission } from '../models/submission.js';
import { encodeCursor } from '../utils/cursor.js';
import { AppError, ErrorCodes } from '../utils/errors.js';
import { dayKey, escapeLike } from './adminSubmissionService.js';

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** The Monday (YYYY-MM-DD) that starts the week containing the calendar day `key`. */
export function weekStart(key) {
  const ms = Date.parse(`${key}T00:00:00Z`);
  const sinceMonday = (new Date(ms).getUTCDay() + 6) % 7;
  return new Date(ms - sinceMonday * DAY_MS).toISOString().slice(0, 10);
}

/** The `count` week starts ending with the week of `todayKey`, oldest first. */
export function previousWeeks(todayKey, count) {
  const last = Date.parse(`${weekStart(todayKey)}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(last - (count - 1 - i) * WEEK_MS).toISOString().slice(0, 10));
}

function unknownTimeZone(err) {
  if (pgCode(err) !== PgCodes.INVALID_PARAMETER_VALUE) return err;
  return new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Request validation failed', {
    details: [{ field: 'tz', message: 'Unknown time zone' }],
  });
}

/**
 * Everything a signed in user may see about their own messages. Every query is
 * scoped by userId, which the caller takes from the session and never from the
 * request. A message that exists but belongs to someone else is "not found".
 * Nothing here changes read tracking: only staff opening a message does that.
 */
export function createUserDashboardService({ db, now = () => new Date() }) {
  const q = () => db.db;
  const own = (userId) => eq(submissions.userId, userId);

  return {
    async list({ userId, q: search, status, from, to, limit, cursor }) {
      const conditions = [own(userId)];
      if (search) conditions.push(ilike(submissions.message, `%${escapeLike(search)}%`));
      if (status === 'unread') conditions.push(isNull(submissions.readAt));
      if (status === 'read') conditions.push(isNotNull(submissions.readAt));
      if (from) conditions.push(gte(submissions.createdAt, new Date(from)));
      if (to) conditions.push(lte(submissions.createdAt, new Date(to)));
      if (cursor) {
        conditions.push(sql`(${submissions.createdAt}, ${submissions.id}) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`);
      }
      // One extra row tells whether another page exists.
      const rows = await q()
        .select()
        .from(submissions)
        .where(and(...conditions))
        .orderBy(desc(submissions.createdAt), desc(submissions.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      return {
        items: page.map(toUserSubmission),
        nextCursor: rows.length > limit ? encodeCursor(page.at(-1)) : null,
      };
    },

    async get(userId, id) {
      const [row] = await q()
        .select()
        .from(submissions)
        .where(and(eq(submissions.id, id), own(userId)))
        .limit(1);
      return row ? toUserSubmission(row) : null;
    },

    /** Totals, time until read, and a weekly series with weeks (Monday to Sunday) in the user's time zone. */
    async stats({ userId, timeZone, weeks }) {
      const at = now();
      const keys = previousWeeks(dayKey(at, timeZone), weeks);
      // Over-fetch by a day, then bucket by local week; the keys decide what counts.
      const since = new Date(Date.parse(`${keys[0]}T00:00:00Z`) - DAY_MS);
      const week = sql`to_char(date_trunc('week', ${submissions.createdAt} AT TIME ZONE ${timeZone}), 'YYYY-MM-DD')`;

      let buckets;
      try {
        buckets = await q()
          .select({ week: week.mapWith(String), count: count() })
          .from(submissions)
          .where(and(own(userId), gte(submissions.createdAt, since)))
          .groupBy(sql`1`);
      } catch (err) {
        throw unknownTimeZone(err);
      }
      const byWeek = new Map(buckets.map((b) => [b.week, b.count]));

      const [totals] = await q()
        .select({
          total: count(),
          read: count(submissions.readAt),
          averageSeconds: avg(sql`extract(epoch from ${submissions.readAt} - ${submissions.createdAt})`).mapWith(Number),
        })
        .from(submissions)
        .where(own(userId));

      return {
        total: totals.total,
        read: totals.read,
        unread: totals.total - totals.read,
        averageSecondsToRead: totals.read > 0 ? Math.round(totals.averageSeconds) : null,
        weekly: keys.map((weekStartKey) => ({ weekStart: weekStartKey, count: byWeek.get(weekStartKey) ?? 0 })),
        timeZone,
        generatedAt: at.toISOString(),
      };
    },

    /**
     * Recent activity, newest first: account events plus "you sent a message"
     * and "staff read your message". Each source contributes at most `limit`
     * rows, which is enough to fill the newest `limit` after merging.
     */
    async activity({ userId, limit }) {
      const [events, sent, read] = await Promise.all([
        q()
          .select({ type: userEvents.type, at: userEvents.createdAt, id: userEvents.id })
          .from(userEvents)
          .where(eq(userEvents.userId, userId))
          .orderBy(desc(userEvents.createdAt), desc(userEvents.id))
          .limit(limit),
        q()
          .select({ submissionId: submissions.id, at: submissions.createdAt })
          .from(submissions)
          .where(own(userId))
          .orderBy(desc(submissions.createdAt), desc(submissions.id))
          .limit(limit),
        q()
          .select({ submissionId: submissions.id, at: submissions.readAt })
          .from(submissions)
          .where(and(own(userId), isNotNull(submissions.readAt)))
          .orderBy(desc(submissions.readAt), desc(submissions.id))
          .limit(limit),
      ]);
      const items = [
        ...events.map((e) => ({ type: e.type, at: e.at })),
        ...sent.map((s) => ({ type: 'submission_sent', at: s.at, submissionId: s.submissionId })),
        ...read.map((s) => ({ type: 'submission_read', at: s.at, submissionId: s.submissionId })),
      ];
      items.sort((a, b) => b.at - a.at);
      return { items: items.slice(0, limit).map((item) => ({ ...item, at: item.at.toISOString() })) };
    },
  };
}
