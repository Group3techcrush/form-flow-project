import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, uuid, varchar } from 'drizzle-orm/pg-core';
import { TIME_ZONE_MAX, TIME_ZONE_SQL_PATTERN } from '../validation/timeZone.js';
import { EMAIL_PATTERN, USER_LIMITS as L } from '../validation/userLimits.js';
import { timestampMs } from './columns.js';

export const USER_ROLES = Object.freeze(['user']);

/** Colour theme preference, applied in every browser the person signs in with. */
export const USER_THEMES = Object.freeze(['system', 'light', 'dark']);

/**
 * Account events shown to staff in the admin activity feed (D-72). Only a type
 * and a time are stored: no IP address, no browser, no content. "Message sent"
 * and "message opened by staff" are not events; the feed reads them from submissions.
 */
export const USER_EVENT_TYPES = Object.freeze([
  'account_created',
  'signed_in',
  'password_changed',
  'session_revoked',
  'signed_out_everywhere',
]);

/** Events older than this are deleted at the user's next sign in. */
export const USER_EVENT_RETENTION_DAYS = 365;

// Limits are written into the SQL as literals so drizzle-kit and migrations stay self-contained.
const n = (value) => sql.raw(String(value));

/**
 * End user accounts. Registered over HTTP, separate from staff (admin_users).
 * Role starts as 'user' and is checked by capabilities.
 */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().default(sql`uuidv7()`),
    email: text('email').notNull().unique('users_email_key'),
    displayName: text('display_name').notNull(),
    passwordHash: varchar('password_hash', { length: 512 }).notNull(),
    role: text('role').notNull().default('user'),
    active: boolean('active').notNull().default(true),
    emailVerifiedAt: timestampMs('email_verified_at'),
    lastLoginAt: timestampMs('last_login_at'),
    // Preferences (migration 0003). The time zone is an IANA name, checked by the API against Intl.
    theme: text('theme').notNull().default('system'),
    timeZone: text('time_zone').notNull().default('UTC'),
    createdAt: timestampMs('created_at').notNull().defaultNow(),
    updatedAt: timestampMs('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check(
      'users_email_check',
      sql`char_length(${t.email}) <= ${n(L.email.max)} AND ${t.email} = lower(${t.email}) AND ${t.email} ~ ${sql.raw(`'${EMAIL_PATTERN}'`)}`,
    ),
    check(
      'users_display_name_check',
      sql`char_length(${t.displayName}) BETWEEN ${n(L.displayName.min)} AND ${n(L.displayName.max)} AND ${t.displayName} = btrim(${t.displayName})`,
    ),
    check('users_password_hash_check', sql`${t.passwordHash} LIKE 'scrypt$%'`),
    check('users_role_check', sql`${t.role} IN (${sql.raw(USER_ROLES.map((r) => `'${r}'`).join(', '))})`),
    check('users_theme_check', sql`${t.theme} IN (${sql.raw(USER_THEMES.map((v) => `'${v}'`).join(', '))})`),
    check(
      'users_time_zone_check',
      sql`char_length(${t.timeZone}) <= ${n(TIME_ZONE_MAX)} AND ${t.timeZone} ~ ${sql.raw(`'${TIME_ZONE_SQL_PATTERN}'`)}`,
    ),
  ],
);

/**
 * End user sessions. Only a SHA-256 hash of the cookie token is stored.
 * Expired rows are ignored when read and deleted at each sign in, and they
 * go with their account (ON DELETE CASCADE).
 */
export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').primaryKey().default(sql`uuidv7()`),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique('user_sessions_token_hash_key'),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userAgentLabel: varchar('user_agent_label', { length: 64 }).notNull().default('Unknown browser'),
    createdAt: timestampMs('created_at').notNull().defaultNow(),
    lastSeenAt: timestampMs('last_seen_at').notNull(),
    expiresAt: timestampMs('expires_at').notNull(),
  },
  (t) => [
    index('user_sessions_user_id_idx').on(t.userId),
    index('user_sessions_expires_at_idx').on(t.expiresAt),
    check('user_sessions_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'user_sessions_user_agent_label_check',
      sql`char_length(${t.userAgentLabel}) BETWEEN ${n(L.userAgentLabel.min)} AND ${n(L.userAgentLabel.max)} AND ${t.userAgentLabel} = btrim(${t.userAgentLabel})`,
    ),
  ],
);

/** Account events, shown to staff in the admin activity feed (D-72). Deleted with the account. */
export const userEvents = pgTable(
  'user_events',
  {
    id: uuid('id').primaryKey().default(sql`uuidv7()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    createdAt: timestampMs('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('user_events_user_id_created_at_id_idx').on(t.userId, t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
    // The staff activity feed reads every account's events newest first (D-72).
    index('user_events_created_at_id_idx').on(t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
    check('user_events_type_check', sql`${t.type} IN (${sql.raw(USER_EVENT_TYPES.map((v) => `'${v}'`).join(', '))})`),
  ],
);

/** Public user representation: never exposes passwordHash or internal flags unless needed. */
export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
    theme: user.theme,
    timeZone: user.timeZone,
    createdAt: user.createdAt.toISOString(),
  };
}

/** Public session representation for the user's active sessions list: never exposes tokenHash. */
export function toPublicUserSession(session, currentTokenHash) {
  return {
    id: session.id,
    userAgentLabel: session.userAgentLabel,
    createdAt: session.createdAt.toISOString(),
    lastSeenAt: session.lastSeenAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    current: Boolean(currentTokenHash && session.tokenHash === currentTokenHash),
  };
}
