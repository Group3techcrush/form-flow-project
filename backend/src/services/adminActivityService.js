import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { submissions, userEvents, users } from '../db/schema.js';
import { USER_EVENT_TYPES } from '../models/user.js';
import { encodeCursor } from '../utils/cursor.js';

/** Activity types: the stored account events plus two read from submissions. */
export const ACTIVITY_TYPES = Object.freeze([...USER_EVENT_TYPES, 'submission_sent', 'submission_read']);

const SUBMISSION_TYPES = new Set(['submission_sent', 'submission_read']);

/** Rows strictly after the cursor in newest first order of (at, id). */
const before = (atColumn, idColumn, cursor) => sql`(${atColumn}, ${idColumn}) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`;

const person = (row) => (row.userId ? { id: row.userId, email: row.email, displayName: row.displayName } : null);

/**
 * The staff activity feed (DECISIONS D-72): every account's events, newest
 * first, merged from three sources: user_events, messages sent (submissions)
 * and messages opened by staff (submissions.read_at). Keyset paged on (at, id),
 * where id is the event id or the message id.
 *
 * Each source returns at most limit + 1 rows after the cursor, which is always
 * enough to know the newest `limit` of the merged feed and whether more exist.
 */
export function createAdminActivityService({ db }) {
  const q = () => db.db;

  function accountEvents({ userId, type, cursor, take }) {
    const conditions = [];
    if (userId) conditions.push(eq(userEvents.userId, userId));
    if (type) conditions.push(eq(userEvents.type, type));
    if (cursor) conditions.push(before(userEvents.createdAt, userEvents.id, cursor));
    return q()
      .select({
        id: userEvents.id,
        type: userEvents.type,
        at: userEvents.createdAt,
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
      })
      .from(userEvents)
      .innerJoin(users, eq(users.id, userEvents.userId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(userEvents.createdAt), desc(userEvents.id))
      .limit(take);
  }

  function messageEvents({ kind, userId, cursor, take }) {
    const at = kind === 'submission_read' ? submissions.readAt : submissions.createdAt;
    const conditions = [];
    if (kind === 'submission_read') conditions.push(isNotNull(submissions.readAt));
    if (userId) conditions.push(eq(submissions.userId, userId));
    if (cursor) conditions.push(before(at, submissions.id, cursor));
    return q()
      .select({
        id: submissions.id,
        at,
        readBy: submissions.readBy,
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
        senderName: submissions.name,
      })
      .from(submissions)
      .leftJoin(users, eq(users.id, submissions.userId))
      .where(and(...conditions))
      .orderBy(desc(at), desc(submissions.id))
      .limit(take);
  }

  return {
    /**
     * @param userId  only this account's activity
     * @param type    only one activity type (ACTIVITY_TYPES)
     */
    async list({ userId, type, limit, cursor }) {
      const take = limit + 1;
      const wanted = (t) => !type || type === t;
      const [events, sent, read] = await Promise.all([
        type && SUBMISSION_TYPES.has(type) ? [] : accountEvents({ userId, type, cursor, take }),
        wanted('submission_sent') ? messageEvents({ kind: 'submission_sent', userId, cursor, take }) : [],
        wanted('submission_read') ? messageEvents({ kind: 'submission_read', userId, cursor, take }) : [],
      ]);

      const items = [
        ...events.map((e) => ({ key: e.id, id: e.id, type: e.type, at: e.at, user: person(e) })),
        ...sent.map((s) => ({
          key: `${s.id}:sent`,
          id: s.id,
          type: 'submission_sent',
          at: s.at,
          user: person(s),
          submissionId: s.id,
          // Messages sent before accounts existed (D-66) have no account: show who wrote them.
          ...(s.userId ? {} : { senderName: s.senderName }),
        })),
        ...read.map((s) => ({
          key: `${s.id}:read`,
          id: s.id,
          type: 'submission_read',
          at: s.at,
          user: person(s),
          submissionId: s.id,
          readBy: s.readBy,
          ...(s.userId ? {} : { senderName: s.senderName }),
        })),
      ];
      // Newest first by (at, id), the same order the cursor uses.
      items.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
      const page = items.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map(({ id: _id, at, ...item }) => ({ ...item, at: at.toISOString() })),
        nextCursor: items.length > limit ? encodeCursor({ createdAt: last.at, id: last.id }) : null,
      };
    },
  };
}
