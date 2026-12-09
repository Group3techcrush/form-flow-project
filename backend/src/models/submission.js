import { sql } from 'drizzle-orm';
import { check, index, pgTable, smallint, text, uuid, varchar } from 'drizzle-orm/pg-core';
import {
  EMAIL_PATTERN,
  SUBMISSION_LIMITS as L,
  SUBMISSION_SCHEMA_VERSION,
} from '../validation/submissionLimits.js';
import { timestampMs } from './columns.js';
import { users } from './user.js';

export { timestampMs };

// Limits are written into the SQL as literals. char_length counts Unicode characters
// (code points), exactly as zod's .min() and .max() do in the API.
const n = (value) => sql.raw(String(value));

/**
 * The submissions table. Defence in depth: zod validates requests, and the
 * CHECK constraints below make the database refuse anything that slipped
 * past the API (wrong lengths, untrimmed or upper case values, a bad email
 * shape, half written read tracking). Limits come from submissionLimits.js;
 * drizzle-kit writes them into the SQL migrations, and CI fails when the
 * migrations and this file disagree.
 */
export const submissions = pgTable(
  'submissions',
  {
    // UUID version 7: random, but ordered by creation time (PostgreSQL 18 uuidv7()).
    id: uuid('id').primaryKey().default(sql`uuidv7()`),
    name: text('name').notNull(),
    email: text('email').notNull(),
    message: text('message').notNull(),
    schemaVersion: smallint('schema_version').notNull().default(SUBMISSION_SCHEMA_VERSION),
    createdAt: timestampMs('created_at').notNull().defaultNow(),
    updatedAt: timestampMs('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    // Read tracking for the admin console. Null until an admin first opens the message.
    readAt: timestampMs('read_at'),
    readBy: varchar('read_by', { length: 64 }),
    // Optional link to an authenticated user account; kept null on account deletion.
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('submissions_created_at_id_idx').on(t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
    index('submissions_email_created_at_idx').on(t.email, t.createdAt.desc().nullsFirst()),
    index('submissions_user_id_created_at_id_idx').on(t.userId, t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
    // "Opened by staff" entries of the admin activity feed, newest first (D-72).
    index('submissions_read_at_id_idx')
      .on(t.readAt.desc().nullsFirst(), t.id.desc().nullsFirst())
      .where(sql`${t.readAt} IS NOT NULL`),
    check('submissions_name_check', sql`char_length(${t.name}) BETWEEN ${n(L.name.min)} AND ${n(L.name.max)} AND ${t.name} = btrim(${t.name})`),
    check(
      'submissions_email_check',
      sql`char_length(${t.email}) <= ${n(L.email.max)} AND ${t.email} = lower(${t.email}) AND ${t.email} ~ ${sql.raw(`'${EMAIL_PATTERN}'`)}`,
    ),
    check('submissions_message_check', sql`char_length(${t.message}) BETWEEN ${n(L.message.min)} AND ${n(L.message.max)} AND ${t.message} = btrim(${t.message})`),
    check('submissions_schema_version_check', sql`${t.schemaVersion} >= 1`),
    check('submissions_read_check', sql`(${t.readAt} IS NULL) = (${t.readBy} IS NULL) AND char_length(${t.readBy}) >= 1`),
  ],
);

/** Public representation: exactly these five fields. */
export function toPublicSubmission(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Admin representation: the public fields plus read tracking and the sending account, if any. */
export function toAdminSubmission(row) {
  return {
    ...toPublicSubmission(row),
    readAt: row.readAt ? row.readAt.toISOString() : null,
    readBy: row.readBy ?? null,
    userId: row.userId ?? null,
  };
}

/**
 * What the sender sees of their own message: delivery and read status with the
 * time it was read, but never which staff member read it (read_by stays staff only).
 */
export function toUserSubmission(row) {
  return {
    ...toPublicSubmission(row),
    delivery: 'delivered',
    status: row.readAt ? 'read' : 'unread',
    readAt: row.readAt ? row.readAt.toISOString() : null,
  };
}
