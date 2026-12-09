import { z } from 'zod';
import { displayNameField, emailField, newPasswordField } from './userAuthSchemas.js';
import { cursorField, limitField } from '../utils/cursor.js';
import { ACTIVITY_TYPES } from '../services/adminActivityService.js';
import { ID_PATTERN } from './ids.js';
import { timeZoneField } from './timeZone.js';

export const PAGE_SIZES = Object.freeze([10, 25, 50, 100]);
export const SEARCH_MAX = 100;

export const loginSchema = z.strictObject({
  username: z.string({ error: 'Username is required' }).trim().min(1, 'Username is required').max(64, 'Username is too long'),
  password: z.string({ error: 'Password is required' }).min(1, 'Password is required').max(256, 'Password is too long'),
});

/** An empty body is allowed (the client sends {}); nothing else is. */
export const emptyBodySchema = z.strictObject({});

const isoDateTime = z.iso.datetime({ offset: true, error: 'Must be an ISO 8601 date and time' });

const filterFields = {
  q: z.string().trim().max(SEARCH_MAX, `Search must be at most ${SEARCH_MAX} characters`).optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  status: z.enum(['all', 'new', 'read'], { error: 'Must be all, new or read' }).default('all'),
  sort: z.enum(['newest', 'oldest'], { error: 'Must be newest or oldest' }).default('newest'),
  // Messages from one account, or only anonymous or only signed in senders.
  userId: z.string().regex(ID_PATTERN, 'Must be a user id').transform((v) => v.toLowerCase()).optional(),
  sender: z.enum(['all', 'anonymous', 'registered'], { error: 'Must be all, anonymous or registered' }).default('all'),
};

const fromBeforeTo = (v) => !v.from || !v.to || Date.parse(v.from) <= Date.parse(v.to);
const rangeIssue = { message: 'Start must be before end', path: ['to'] };

export const listQuerySchema = z
  .strictObject({
    ...filterFields,
    page: z.coerce.number({ error: 'Must be a whole number' }).int('Must be a whole number').min(1).max(100_000).default(1),
    pageSize: z.coerce
      .number({ error: 'Must be a whole number' })
      .refine((n) => PAGE_SIZES.includes(n), `Must be one of ${PAGE_SIZES.join(', ')}`)
      .default(25),
  })
  .refine(fromBeforeTo, rangeIssue);

export const exportQuerySchema = z.strictObject(filterFields).refine(fromBeforeTo, rangeIssue);

export const statsQuerySchema = z.strictObject({ tz: timeZoneField });

export { ID_PATTERN } from './ids.js';

/** GET /api/admin/users. Newest accounts first, keyset paged. */
export const usersListQuerySchema = z.strictObject({
  q: z.string().trim().max(SEARCH_MAX, `Search must be at most ${SEARCH_MAX} characters`).optional(),
  status: z.enum(['all', 'active', 'inactive'], { error: 'Must be all, active or inactive' }).default('all'),
  limit: limitField(100, 25),
  cursor: cursorField.optional(),
});

const bodyOptions = {
  error: (issue) => (issue.code === 'invalid_type' ? 'Request body must be a JSON object' : undefined),
};

/** GET /api/admin/activity: every account's activity, newest first, keyset paged (D-72). */
export const activityQuerySchema = z.strictObject({
  userId: z.string().regex(ID_PATTERN, 'Must be a user id').transform((v) => v.toLowerCase()).optional(),
  type: z.enum(ACTIVITY_TYPES, { error: `Must be one of ${ACTIVITY_TYPES.join(', ')}` }).optional(),
  limit: limitField(100, 25),
  cursor: cursorField.optional(),
});

/** POST /api/admin/users: staff create an account with a first password the person changes later. */
export const createUserSchema = z.strictObject(
  { email: emailField, displayName: displayNameField, password: newPasswordField('Password'), active: z.boolean().default(true) },
  bodyOptions,
);

/** PATCH /api/admin/users/:id: change any of these; at least one. Role and password are not here. */
export const updateUserSchema = z
  .strictObject({ email: emailField.optional(), displayName: displayNameField.optional(), active: z.boolean().optional() }, bodyOptions)
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

/** POST /api/admin/users/:id/password: set a new password and end every session. */
export const setUserPasswordSchema = z.strictObject({ password: newPasswordField('Password') }, bodyOptions);

export const BULK_READ_MAX = 100;

/** POST /api/admin/submissions/read: mark up to 100 messages as opened at once. */
export const bulkReadSchema = z.strictObject({
  ids: z
    .array(z.string().regex(ID_PATTERN, 'Must be a message id').transform((v) => v.toLowerCase()), {
      error: 'ids must be a list of message ids',
    })
    .min(1, 'Select at least one message')
    .max(BULK_READ_MAX, `At most ${BULK_READ_MAX} messages at once`)
    .transform((ids) => [...new Set(ids)]),
});
