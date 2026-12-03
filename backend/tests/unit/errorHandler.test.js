import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DatabaseUnavailableError, isDbUnavailableError } from '../../src/db/errors.js';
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

  it('maps a Mongoose validation error to 400', () => {
    const err = Object.assign(new Error('v'), { name: 'ValidationError', errors: { email: { path: 'email' } } });
    expect(classifyError(err)).toMatchObject({ status: 400, details: [{ field: 'email', message: 'Invalid value' }] });
  });

  it('maps a server side document validation failure (code 121) to 400', () => {
    expect(classifyError(Object.assign(new Error('Document failed validation'), { code: 121 })).status).toBe(400);
  });

  it.each(['MongoServerSelectionError', 'MongooseServerSelectionError', 'MongoNetworkError', 'MongoNotConnectedError'])(
    'maps %s to 503 with Retry-After',
    (name) => {
      const err = Object.assign(new Error('connect ECONNREFUSED mongodb://user:pw@host'), { name });
      const r = classifyError(err);
      expect(r).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', headers: { 'Retry-After': '5' } });
      expect(r.message).not.toContain('mongodb://');
    },
  );

  it('treats DatabaseUnavailableError and retryable labels as unavailable', () => {
    expect(isDbUnavailableError(new DatabaseUnavailableError())).toBe(true);
    expect(isDbUnavailableError({ name: 'MongoServerError', hasErrorLabel: (l) => l === 'RetryableWriteError' })).toBe(
      true,
    );
    expect(isDbUnavailableError(null)).toBe(false);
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
