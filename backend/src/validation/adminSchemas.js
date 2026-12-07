import { z } from 'zod';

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

function isTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// IANA names only ("Africa/Lagos", "UTC", "Etc/GMT+1"). Offsets such as "+01:00" are refused: PostgreSQL
// reads those as POSIX zones, where the sign is the other way round, so days would be bucketed wrongly.
const TIME_ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

export const statsQuerySchema = z.strictObject({
  tz: z
    .string()
    .trim()
    .max(64)
    .refine((tz) => TIME_ZONE_NAME.test(tz) && isTimeZone(tz), 'Unknown time zone')
    .default('UTC'),
});

/** Message ids are UUIDs (version 7 for new messages). Anything else cannot exist, so it is a 404 without a query. */
export const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
