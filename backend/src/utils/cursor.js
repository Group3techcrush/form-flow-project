import { z } from 'zod';
import { ID_PATTERN } from '../validation/ids.js';

/**
 * Keyset pagination cursors. A cursor names the last row of a page by its
 * (created_at, id) pair, so the next page starts right after it even when rows
 * are added meanwhile. It is opaque to clients (base64url JSON) but carries
 * nothing secret: only a time and an id the client has already seen.
 */
export function encodeCursor(row) {
  return Buffer.from(JSON.stringify({ t: row.createdAt.toISOString(), i: row.id })).toString('base64url');
}

function decodeCursor(text) {
  try {
    const value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (typeof value?.t !== 'string' || typeof value?.i !== 'string' || !ID_PATTERN.test(value.i)) return null;
    const createdAt = new Date(value.t);
    if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== value.t) return null;
    return { createdAt, id: value.i.toLowerCase() };
  } catch {
    return null;
  }
}

/** Query parameter `cursor`: decodes to { createdAt, id }, or fails validation. */
export const cursorField = z
  .string()
  .max(200, 'Invalid cursor')
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid cursor')
  .transform((text, ctx) => {
    const cursor = decodeCursor(text);
    if (!cursor) ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
    return cursor ?? z.NEVER;
  });

/** Query parameter `limit`: page size for keyset lists. */
export const limitField = (max, fallback) =>
  z.coerce.number({ error: 'Must be a whole number' }).int('Must be a whole number').min(1).max(max).default(fallback);
