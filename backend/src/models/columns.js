import { timestamp } from 'drizzle-orm/pg-core';

/** Timestamps are UTC with millisecond precision, exactly what a JavaScript Date holds. */
export const timestampMs = (name) => timestamp(name, { withTimezone: true, precision: 3, mode: 'date' });
