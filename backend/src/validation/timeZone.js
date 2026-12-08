import { z } from 'zod';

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
export const TIME_ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

/** The same pattern as PostgreSQL regex source for the users.time_zone CHECK (no backslashes needed). */
export const TIME_ZONE_SQL_PATTERN = '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$';

export const TIME_ZONE_MAX = 64;

/** A known IANA time zone name. */
export const timeZoneName = z
  .string({ error: 'Time zone must be a string' })
  .trim()
  .max(TIME_ZONE_MAX, 'Unknown time zone')
  .refine((tz) => TIME_ZONE_NAME.test(tz) && isTimeZone(tz), 'Unknown time zone');

/** Query parameter `tz`: a known IANA time zone name, UTC when absent. */
export const timeZoneField = timeZoneName.default('UTC');
