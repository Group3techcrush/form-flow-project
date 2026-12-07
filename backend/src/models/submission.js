import { sql } from 'drizzle-orm';
import { check, index, pgTable, smallint, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import {
  EMAIL_PATTERN,
  SUBMISSION_LIMITS as L,
  SUBMISSION_SCHEMA_VERSION,
} from '../validation/submissionLimits.js';

/** Timestamps are UTC with millisecond precision, exactly what a JavaScript Date holds. */
export const timestampMs = (name) => timestamp(name, { withTimezone: true, precision: 3, mode: 'date' });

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
  },
  (t) => [
    index('submissions_created_at_id_idx').on(t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
    index('submissions_email_created_at_idx').on(t.email, t.createdAt.desc().nullsFirst()),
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

/** Admin representation: the public fields plus read tracking. */
export function toAdminSubmission(row) {
  return {
    ...toPublicSubmission(row),
    readAt: row.readAt ? row.readAt.toISOString() : null,
    readBy: row.readBy ?? null,
  };
}
