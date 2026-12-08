import { z } from 'zod';
import { cursorField, limitField } from '../utils/cursor.js';
import { SEARCH_MAX } from './adminSchemas.js';
import { timeZoneField } from './timeZone.js';

const isoDateTime = z.iso.datetime({ offset: true, error: 'Must be an ISO 8601 date and time' });

export const ME_PAGE_MAX = 50;
export const STATS_WEEKS_MAX = 52;

/** GET /api/me/submissions. Newest first, keyset paged. */
export const meListQuerySchema = z
  .strictObject({
    q: z.string().trim().max(SEARCH_MAX, `Search must be at most ${SEARCH_MAX} characters`).optional(),
    status: z.enum(['all', 'unread', 'read'], { error: 'Must be all, unread or read' }).default('all'),
    from: isoDateTime.optional(),
    to: isoDateTime.optional(),
    limit: limitField(ME_PAGE_MAX, 20),
    cursor: cursorField.optional(),
  })
  .refine((v) => !v.from || !v.to || Date.parse(v.from) <= Date.parse(v.to), {
    message: 'Start must be before end',
    path: ['to'],
  });

/** GET /api/me/stats */
export const meStatsQuerySchema = z.strictObject({
  tz: timeZoneField,
  weeks: limitField(STATS_WEEKS_MAX, 12),
});

/** GET /api/me/activity */
export const meActivityQuerySchema = z.strictObject({ limit: limitField(ME_PAGE_MAX, 20) });
