import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, hashPassword, verifyPassword } from '../../src/auth/password.js';
import { hashToken, newSessionToken, readSessionToken } from '../../src/auth/session.js';
import { PgDialect } from 'drizzle-orm/pg-core';
import { buildFilter, dayKey, escapeLike, previousDays } from '../../src/services/adminSubmissionService.js';
import { csvField, csvRow } from '../../src/utils/csv.js';

const FAST = { N: 2 ** 10, r: 8, p: 1 }; // low cost parameters keep unit tests quick

describe('password hashing', () => {
  it('produces a self describing scrypt hash that verifies', async () => {
    const hash = await hashPassword('a long enough password', FAST);
    expect(hash).toMatch(/^scrypt\$1024\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(await verifyPassword('a long enough password', hash)).toBe(true);
    expect(await verifyPassword('a long enough passworD', hash)).toBe(false);
  });

  it('uses a fresh salt every time', async () => {
    expect(await hashPassword('same password here', FAST)).not.toBe(await hashPassword('same password here', FAST));
  });

  it('uses the OWASP parameters by default', async () => {
    expect(await hashPassword('default cost password')).toMatch(/^scrypt\$65536\$8\$2\$/);
  });

  it('never throws on malformed hashes or input', async () => {
    for (const bad of [undefined, '', 'plain', 'scrypt$1$2$3', 'scrypt$x$8$1$AAAA$BBBB', 'bcrypt$1$1$1$AAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBB']) {
      expect(await verifyPassword('anything', bad)).toBe(false);
    }
    expect(await verifyPassword(undefined, await hashPassword('x'.repeat(12), FAST))).toBe(false);
  });

  it('enforces the password policy', () => {
    expect(checkPasswordPolicy('short')).toMatch(/at least 12/);
    expect(checkPasswordPolicy(' leading space pw')).toMatch(/spaces/);
    expect(checkPasswordPolicy('x'.repeat(257))).toMatch(/at most 256/);
    expect(checkPasswordPolicy('twelve chars')).toBeNull();
  });
});

describe('session tokens', () => {
  it('are 256 bit base64url values hashed with SHA-256', () => {
    const token = newSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(newSessionToken()).not.toBe(token);
  });

  it('are read only from a well formed cookie', () => {
    const token = 'A'.repeat(43);
    const req = (cookie) => ({ headers: { cookie } });
    expect(readSessionToken(req(`other=1; ff_admin_session=${token}; x=2`))).toBe(token);
    expect(readSessionToken(req('ff_admin_session=short'))).toBeNull();
    expect(readSessionToken(req(`ff_admin_session=${token}$`))).toBeNull();
    expect(readSessionToken(req(undefined))).toBeNull();
    expect(readSessionToken(req('x'.repeat(9000)))).toBeNull();
  });
});

describe('admin filters', () => {
  const render = (condition) => new PgDialect().sqlToQuery(condition);

  it('turns every value into a query parameter and matches search text literally', () => {
    const { sql, params } = render(buildFilter({ q: "50%_off\\'; DROP TABLE x", from: '2026-12-01T00:00:00Z', status: 'new' }));
    expect(sql).toBe(
      '(("submissions"."name" ilike $1 or "submissions"."email" ilike $2 or "submissions"."message" ilike $3)' +
        ' and "submissions"."created_at" >= $4 and "submissions"."read_at" is null)',
    );
    expect(params.slice(0, 3)).toEqual(Array(3).fill("%50\\%\\_off\\\\'; DROP TABLE x%"));
    expect(params[3]).toBe('2026-12-01T00:00:00.000Z');
    expect(render(buildFilter({ status: 'read', to: '2026-12-02T00:00:00Z' })).sql).toBe(
      '("submissions"."created_at" <= $1 and "submissions"."read_at" is not null)',
    );
    expect(buildFilter({ status: 'all' })).toBeUndefined();
  });

  it('escapes the LIKE wildcards and the escape character', () => {
    expect(escapeLike('100% of a_b\\c')).toBe('100\\% of a\\_b\\\\c');
  });

  it('computes calendar days in a time zone, safe across DST changes', () => {
    const instant = new Date('2026-12-07T23:30:00Z');
    expect(dayKey(instant, 'UTC')).toBe('2026-12-07');
    expect(dayKey(instant, 'Africa/Lagos')).toBe('2026-12-08'); // UTC+1
    expect(previousDays('2026-03-30', 3)).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
  });
});

describe('CSV', () => {
  it('quotes every field and doubles quotes', () => {
    expect(csvRow(['a', 'b "c"', null, 3])).toBe('"a","b ""c""","","3"\r\n');
  });

  it('neutralises spreadsheet formulas', () => {
    for (const start of ['=', '+', '-', '@', '\t', '\r']) {
      expect(csvField(`${start}SUM(A1)`)).toBe(`"'${start}SUM(A1)"`);
    }
    expect(csvField('plain text')).toBe('"plain text"');
  });
});
