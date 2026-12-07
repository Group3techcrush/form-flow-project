import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DatabaseUnavailableError, isDbUnavailableError, pgCode, rootDbError, safeDbError } from '../../src/db/errors.js';
import { classifyError } from '../../src/middleware/errorHandler.js';
import { AppError } from '../../src/utils/errors.js';
import { maskEmail } from '../../src/utils/logger.js';

describe('classifyError', () => {
  it('passes AppError through', () => {
    const r = classifyError(new AppError(418, 'TEAPOT', 'short and stout', { headers: { A: 'b' } }));
    expect(r).toMatchObject({ status: 418, code: 'TEAPOT', message: 'short and stout', headers: { A: 'b' } });
  });

  it('maps ZodError to VALIDATION_ERROR with details', () => {
    const result = z.strictObject({ a: z.string() }).safeParse({ a: 1, b: 2 });
    const r = classifyError(result.error);
    expect(r.status).toBe(400);
    expect(r.code).toBe('VALIDATION_ERROR');
    expect(r.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'a' }), { field: 'b', message: 'Unknown field' }]),
    );
  });

  it.each([
    ['entity.parse.failed', 400, 'INVALID_JSON'],
    ['entity.too.large', 413, 'PAYLOAD_TOO_LARGE'],
    ['encoding.unsupported', 415, 'UNSUPPORTED_MEDIA_TYPE'],
    ['charset.unsupported', 415, 'UNSUPPORTED_MEDIA_TYPE'],
  ])('maps body-parser %s', (type, status, code) => {
    const err = Object.assign(new Error('x'), { type });
    expect(classifyError(err)).toMatchObject({ status, code });
  });

  // A pg error as Drizzle delivers it: wrapped, with the query values in the message and `params`.
  const drizzleError = (pgFields) => {
    const cause = Object.assign(new Error(pgFields.message ?? 'db error'), { name: 'error', ...pgFields });
    return Object.assign(new Error('Failed query: insert into "submissions" ...\nparams: Zed,zed@example.org,Secret body'), {
      name: 'DrizzleQueryError',
      query: 'insert into "submissions" ...',
      params: ['Zed', 'zed@example.org', 'Secret body'],
      cause,
    });
  };

  it.each(['23514', '23502', '22001'])('maps a constraint failure (SQLSTATE %s) to 400', (code) => {
    expect(classifyError(drizzleError({ code }))).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it.each([
    ['refused connection', Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' })],
    ['unknown host', Object.assign(new Error('getaddrinfo ENOTFOUND postgres'), { code: 'ENOTFOUND' })],
    ['both address families refused', Object.assign(new AggregateError([{ code: 'ECONNREFUSED' }, { code: 'ECONNREFUSED' }], ''), {})],
    ['pool connect timeout', new Error('timeout exceeded when trying to connect')],
    ['connection dropped mid query', new Error('Connection terminated unexpectedly')],
    ['server shutting down (57P01)', drizzleError({ code: '57P01', message: 'terminating connection due to administrator command' })],
    ['server starting up (57P03)', drizzleError({ code: '57P03', message: 'the database system is starting up' })],
    ['connection failure class 08', drizzleError({ code: '08006', message: 'connection failure' })],
    ['statement timeout (57014)', drizzleError({ code: '57014', message: 'canceling statement due to statement timeout' })],
  ])('maps %s to 503 with Retry-After', (_label, err) => {
    const r = classifyError(err);
    expect(r).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', headers: { 'Retry-After': '5' } });
    expect(r.message).not.toContain('127.0.0.1');
  });

  it('does not treat query errors as an outage', () => {
    expect(isDbUnavailableError(drizzleError({ code: '23505', message: 'duplicate key value violates unique constraint "x"' }))).toBe(false);
    expect(isDbUnavailableError(drizzleError({ code: '42601', message: 'syntax error at or near "connection terminated"' }))).toBe(false);
    expect(isDbUnavailableError(new DatabaseUnavailableError())).toBe(true);
    expect(isDbUnavailableError(null)).toBe(false);
  });

  it('reduces database errors to safe fields for logging', () => {
    const err = drizzleError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "admin_users_username_key"',
      detail: 'Key (username)=(zed) already exists.',
      constraint: 'admin_users_username_key',
      table: 'admin_users',
    });
    expect(pgCode(err)).toBe('23505');
    expect(rootDbError(err)).toBe(err.cause);
    const safe = safeDbError(err);
    expect(safe).toEqual({
      type: 'error',
      code: '23505',
      message: 'duplicate key value violates unique constraint "admin_users_username_key"',
      constraint: 'admin_users_username_key',
      table: 'admin_users',
    });
    // Data exceptions can quote the input, so their message is dropped.
    expect(safeDbError(drizzleError({ code: '22P02', message: 'invalid input syntax for type uuid: "zed@example.org"' }))).toEqual({
      type: 'error',
      code: '22P02',
    });
    expect(JSON.stringify(safeDbError(err))).not.toMatch(/Zed|zed@example|Secret body|Key \(/);
  });

  it('hides unknown errors behind INTERNAL_ERROR', () => {
    const r = classifyError(new Error('secret internal detail at /app/src/x.js'));
    expect(r).toEqual({ status: 500, code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' });
  });
});

describe('maskEmail', () => {
  it('masks the local part', () => {
    expect(maskEmail('john@example.com')).toBe('jo***@example.com');
    expect(maskEmail('j@example.com')).toBe('j***@example.com');
    expect(maskEmail('nope')).toBe('***');
    expect(maskEmail(42)).toBeUndefined();
  });
});
