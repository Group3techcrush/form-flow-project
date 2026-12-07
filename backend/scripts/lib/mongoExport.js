import { createHash } from 'node:crypto';

/**
 * Helpers to read a FormFlow MongoDB export (canonical Extended JSON, as
 * written by mongosh EJSON.stringify(..., { relaxed: false })) and turn its
 * documents into PostgreSQL rows. Used once, when moving from MongoDB to
 * PostgreSQL (docs/RUNBOOK.md, "Moving data from MongoDB").
 */

export class ExportFormatError extends Error {
  constructor(where, problem) {
    super(`${where}: ${problem}`);
    this.name = 'ExportFormatError';
  }
}

/** Decode canonical (or relaxed) Extended JSON wrappers into plain values. */
export function decodeExtendedJson(value) {
  if (Array.isArray(value)) return value.map(decodeExtendedJson);
  if (!value || typeof value !== 'object') return value;
  const keys = Object.keys(value);
  if (keys.length === 1) {
    const [key] = keys;
    const inner = value[key];
    if (key === '$oid' && typeof inner === 'string') return inner.toLowerCase();
    if (key === '$date') {
      if (typeof inner === 'string') return new Date(inner);
      if (inner && typeof inner.$numberLong === 'string') return new Date(Number(inner.$numberLong));
      if (typeof inner === 'number') return new Date(inner);
    }
    if ((key === '$numberInt' || key === '$numberLong' || key === '$numberDouble') && typeof inner === 'string') return Number(inner);
  }
  return Object.fromEntries(keys.map((k) => [k, decodeExtendedJson(value[k])]));
}

/**
 * Deterministic UUID version 7 for a migrated record: the 48 bit timestamp is
 * the record's creation time (so new and migrated ids sort together by time),
 * and the remaining bits come from a SHA-256 of the MongoDB ObjectId. The same
 * record always gets the same id, which makes the import safe to run again.
 */
export function legacyUuid(objectId, createdAt) {
  const ms = createdAt.getTime();
  if (!Number.isSafeInteger(ms) || ms < 0) throw new Error('createdAt is not a valid date');
  const h = createHash('sha256').update(`formflow:${objectId}`).digest();
  const b = Buffer.alloc(16);
  b.writeUIntBE(ms, 0, 6);
  b[6] = 0x70 | (h[0] & 0x0f); // version 7
  b[7] = h[1];
  b[8] = 0x80 | (h[2] & 0x3f); // RFC 9562 variant
  h.copy(b, 9, 3, 10);
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const OBJECT_ID = /^[0-9a-f]{24}$/;

function need(doc, where, field, check, label) {
  const value = doc[field];
  if (!check(value)) throw new ExportFormatError(where, `${field} is missing or not ${label}`);
  return value;
}
const isString = (v) => typeof v === 'string';
const isDate = (v) => v instanceof Date && !Number.isNaN(v.getTime());
const isOptionalDate = (v) => v === undefined || v === null || isDate(v);

/** A decoded submissions document as a row for the submissions table. Values are checked again by the table's constraints. */
export function toSubmissionRow(doc, index) {
  const where = `submissions[${index}]`;
  const legacyId = need(doc, where, '_id', (v) => isString(v) && OBJECT_ID.test(v), 'an ObjectId');
  const createdAt = need(doc, where, 'createdAt', isDate, 'a date');
  const readAt = need(doc, where, 'readAt', isOptionalDate, 'a date');
  return {
    legacyId,
    id: legacyUuid(legacyId, createdAt),
    name: need(doc, where, 'name', isString, 'text'),
    email: need(doc, where, 'email', isString, 'text'),
    message: need(doc, where, 'message', isString, 'text'),
    schemaVersion: need(doc, where, 'schemaVersion', Number.isInteger, 'a whole number'),
    createdAt,
    updatedAt: need(doc, where, 'updatedAt', isDate, 'a date'),
    readAt: readAt ?? null,
    readBy: doc.readBy ?? null,
  };
}

/** A decoded admin_users document as a row for the admin_users table (the scrypt hash is kept, so passwords keep working). */
export function toAdminUserRow(doc, index) {
  const where = `admin_users[${index}]`;
  const legacyId = need(doc, where, '_id', (v) => isString(v) && OBJECT_ID.test(v), 'an ObjectId');
  const createdAt = need(doc, where, 'createdAt', isDate, 'a date');
  return {
    legacyId,
    id: legacyUuid(legacyId, createdAt),
    username: need(doc, where, 'username', isString, 'text'),
    passwordHash: need(doc, where, 'passwordHash', isString, 'text'),
    role: need(doc, where, 'role', isString, 'text'),
    active: need(doc, where, 'active', (v) => typeof v === 'boolean', 'true or false'),
    lastLoginAt: need(doc, where, 'lastLoginAt', isOptionalDate, 'a date') ?? null,
    createdAt,
    updatedAt: need(doc, where, 'updatedAt', isDate, 'a date'),
  };
}

/** Parse the whole export. Returns { submissions, adminUsers } as table rows. */
export function parseExport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ExportFormatError('input', 'is not valid JSON');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.submissions)) {
    throw new ExportFormatError('input', 'must be an object with a "submissions" array (and optionally "admin_users")');
  }
  const decoded = decodeExtendedJson(data);
  return {
    submissions: decoded.submissions.map(toSubmissionRow),
    adminUsers: (decoded.admin_users ?? []).map(toAdminUserRow),
  };
}
