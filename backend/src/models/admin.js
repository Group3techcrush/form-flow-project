import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, uuid, varchar } from 'drizzle-orm/pg-core';
import { EMAIL_PATTERN, USER_LIMITS } from '../validation/userLimits.js';
import { timestampMs } from './submission.js';

export const USERNAME_PATTERN = '^[a-z0-9][a-z0-9._-]{2,63}$';
export const ADMIN_ROLES = Object.freeze(['admin']);

/**
 * Admin console accounts. Created only from the command line (src/admin.js),
 * never over HTTP. Staff sign in on the shared /login page with their email
 * (DECISIONS D-71); the username names the account in the CLI and in
 * "opened by". Accounts made before migration 0004 have no email until one is
 * set with "set-email", and cannot sign in on the website until then.
 */
export const adminUsers = pgTable(
  'admin_users',
  {
    id: uuid('id').primaryKey().default(sql`uuidv7()`),
    username: varchar('username', { length: 64 }).notNull().unique('admin_users_username_key'),
    email: text('email').unique('admin_users_email_key'),
    passwordHash: varchar('password_hash', { length: 512 }).notNull(),
    role: text('role').notNull().default('admin'),
    active: boolean('active').notNull().default(true),
    lastLoginAt: timestampMs('last_login_at'),
    createdAt: timestampMs('created_at').notNull().defaultNow(),
    updatedAt: timestampMs('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check('admin_users_username_check', sql`${t.username} ~ ${sql.raw(`'${USERNAME_PATTERN}'`)}`),
    check(
      'admin_users_email_check',
      sql`${t.email} IS NULL OR (char_length(${t.email}) <= ${sql.raw(String(USER_LIMITS.email.max))} AND ${t.email} = lower(${t.email}) AND ${t.email} ~ ${sql.raw(`'${EMAIL_PATTERN}'`)})`,
    ),
    check('admin_users_password_hash_check', sql`${t.passwordHash} LIKE 'scrypt$%'`),
    check('admin_users_role_check', sql`${t.role} IN (${sql.raw(ADMIN_ROLES.map((r) => `'${r}'`).join(', '))})`),
  ],
);

/**
 * Server side sessions. Only a SHA-256 hash of the cookie token is stored.
 * Expired rows are ignored when read and deleted at each sign in, and they
 * go with their account (ON DELETE CASCADE).
 */
export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: uuid('id').primaryKey().default(sql`uuidv7()`),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique('admin_sessions_token_hash_key'),
    userId: uuid('user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    expiresAt: timestampMs('expires_at').notNull(),
    lastSeenAt: timestampMs('last_seen_at').notNull(),
    createdAt: timestampMs('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('admin_sessions_user_id_idx').on(t.userId),
    index('admin_sessions_expires_at_idx').on(t.expiresAt),
    check('admin_sessions_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
  ],
);
