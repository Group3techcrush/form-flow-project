import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCode } from '../../src/db/errors.js';
import { createAdminAuthService } from '../../src/services/adminAuthService.js';
import { createAdminSubmissionService } from '../../src/services/adminSubmissionService.js';
import { UUID_V7, VALID, buildRealApp, signInUser, startPostgres } from '../helpers/realApp.js';

const PASSWORD = 'correct horse battery staple';
const COOKIE = 'ff_admin_session';
const HOUR = 3_600_000;
const MISSING_ID = '00000000-0000-7000-8000-000000000000';

let server;
let url;
let ctx;
let auth;

beforeAll(async () => {
  server = await startPostgres();
  url = await server.createDatabase('formflow_admin');
  ctx = await buildRealApp({ url });
  auth = createAdminAuthService({ db: ctx.db, sessionTtlMs: 8 * HOUR });
  await auth.createUser('admin', PASSWORD);
  await auth.createUser('second', PASSWORD);
});

afterAll(async () => {
  await ctx?.db.disconnect();
  await server?.destroy();
});

const sql = (text, values) => ctx.db.pool.query(text, values);
const tokenHashOf = (cookie) => createHash('sha256').update(cookie.split('=')[1]).digest('hex');
const sessionCount = async (tokenHash) =>
  (await sql('SELECT count(*)::int AS n FROM admin_sessions WHERE token_hash = $1', [tokenHash])).rows[0].n;

async function signIn(username = 'admin', password = PASSWORD, app = ctx.app) {
  const res = await request(app).post('/api/admin/session').send({ username, password });
  const cookie = res.headers['set-cookie']?.find((c) => c.startsWith(`${COOKIE}=`));
  return { res, cookie: cookie?.split(';')[0] };
}

describe('admin sign in', () => {
  it('signs in, sets a hardened session cookie and never caches the response', async () => {
    const { res } = await signIn();
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ username: 'admin', email: null, role: 'admin' });
    expect(Date.parse(res.body.expiresAt)).toBeGreaterThan(Date.now() + 7 * HOUR);
    expect(res.headers['cache-control']).toBe('no-store');

    const setCookie = res.headers['set-cookie'].join(';');
    expect(setCookie).toMatch(/ff_admin_session=[A-Za-z0-9_-]{43}/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/api/admin');
    expect(setCookie).not.toContain('Secure'); // plain HTTP and SESSION_COOKIE_SECURE=auto
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('accepts the username in any case and records lastLoginAt', async () => {
    const { res } = await signIn('  ADMIN ');
    expect(res.status).toBe(200);
    const { rows } = await sql("SELECT last_login_at FROM admin_users WHERE username = 'admin'");
    expect(Date.now() - rows[0].last_login_at.getTime()).toBeLessThan(10_000);
  });

  it('stores only a SHA-256 hash of the session token', async () => {
    const { cookie } = await signIn();
    const token = cookie.split('=')[1];
    expect(await sessionCount(tokenHashOf(cookie))).toBe(1);
    expect(await sessionCount(token)).toBe(0);
  });

  it('gives the same answer for a wrong password, an unknown user and a disabled account', async () => {
    await auth.createUser('retired', PASSWORD);
    await auth.setActive('retired', false);
    const bodies = [];
    for (const [u, p] of [
      ['admin', 'wrong password here'],
      ['nobody', PASSWORD],
      ['retired', PASSWORD],
    ]) {
      const { res, cookie } = await signIn(u, p);
      expect(res.status).toBe(401);
      expect(cookie).toBeUndefined();
      bodies.push({ code: res.body.error.code, message: res.body.error.message });
    }
    expect(bodies[0]).toEqual({ code: 'INVALID_CREDENTIALS', message: 'Incorrect username or password' });
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
  });

  it('validates the body and requires JSON', async () => {
    const missing = await request(ctx.app).post('/api/admin/session').send({ username: 'admin' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details).toEqual([{ field: 'password', message: 'Password is required' }]);

    const extra = await request(ctx.app).post('/api/admin/session').send({ username: 'a', password: 'b', role: 'x' });
    expect(extra.status).toBe(400);

    const injection = await request(ctx.app).post('/api/admin/session').send({ username: { $ne: '' }, password: PASSWORD });
    expect(injection.status).toBe(400);

    const form = await request(ctx.app).post('/api/admin/session').type('form').send('username=admin&password=x');
    expect(form.status).toBe(415);
  });

  it('refuses sign in requests that the browser marks as cross site', async () => {
    const res = await request(ctx.app)
      .post('/api/admin/session')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ username: 'admin', password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('marks the cookie Secure when the proxy reports HTTPS', async () => {
    const res = await request(ctx.app)
      .post('/api/admin/session')
      .set('X-Forwarded-Proto', 'https')
      .send({ username: 'admin', password: PASSWORD });
    expect(res.headers['set-cookie'].join(';')).toContain('Secure');
  });
});

describe('admin session', () => {
  it('GET /session returns the signed in admin, 401 without a cookie or with a bad one', async () => {
    const { cookie } = await signIn();
    const me = await request(ctx.app).get('/api/admin/session').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe('admin');

    const none = await request(ctx.app).get('/api/admin/session');
    expect(none.status).toBe(401);
    expect(none.body.error.code).toBe('UNAUTHORIZED');

    const forged = await request(ctx.app).get('/api/admin/session').set('Cookie', `${COOKIE}=${'a'.repeat(43)}`);
    expect(forged.status).toBe(401);
  });

  it('signs out: the session is deleted and the cookie no longer works', async () => {
    const { cookie } = await signIn();
    const out = await request(ctx.app).delete('/api/admin/session').set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect(out.headers['set-cookie'].join(';')).toMatch(/ff_admin_session=;.*Expires=Thu, 01 Jan 1970/);
    const after = await request(ctx.app).get('/api/admin/session').set('Cookie', cookie);
    expect(after.status).toBe(401);
  });

  it('rejects an expired session, and the next sign in deletes expired sessions', async () => {
    const { cookie } = await signIn();
    const hash = tokenHashOf(cookie);
    await sql("UPDATE admin_sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [hash]);
    const res = await request(ctx.app).get('/api/admin/stats').set('Cookie', cookie);
    expect(res.status).toBe(401);
    expect(await sessionCount(hash)).toBe(1);

    await signIn('second');
    expect(await sessionCount(hash)).toBe(0);
  });

  it('resetting a password or disabling an account ends its sessions', async () => {
    await auth.createUser('temp_user', PASSWORD);
    const a = await signIn('temp_user');
    expect(await auth.setPassword('temp_user', 'another long password')).toBe(true);
    expect((await request(ctx.app).get('/api/admin/session').set('Cookie', a.cookie)).status).toBe(401);
    expect((await signIn('temp_user', PASSWORD)).res.status).toBe(401);

    const b = await signIn('temp_user', 'another long password');
    expect(b.res.status).toBe(200);
    expect(await auth.setActive('temp_user', false)).toBe(true);
    expect((await request(ctx.app).get('/api/admin/session').set('Cookie', b.cookie)).status).toBe(401);
    expect(await auth.setPassword('does_not_exist', 'whatever long password')).toBe(false);
  });

  it('rejects duplicate usernames at the database', async () => {
    const err = await auth.createUser('admin', PASSWORD).catch((e) => e);
    expect(pgCode(err)).toBe('23505');
  });

  it('lists accounts without password hashes', async () => {
    const users = await auth.listUsers();
    expect(users.map((u) => u.username)).toContain('admin');
    expect(JSON.stringify(users)).not.toContain('scrypt');
  });
});

describe('admin submissions', () => {
  let cookie;
  const now = Date.now();
  const at = (msAgo) => new Date(now - msAgo);
  const insertRows = async (rows) => {
    for (const r of rows) {
      const row = { ...VALID, createdAt: at(0), readAt: null, readBy: null, ...r };
      await sql(
        'INSERT INTO submissions (name, email, message, created_at, updated_at, read_at, read_by) VALUES ($1, $2, $3, $4, $4, $5, $6)',
        [row.name, row.email, row.message, row.createdAt, row.readAt, row.readBy],
      );
    }
  };

  beforeEach(async () => {
    await sql('TRUNCATE submissions');
    await insertRows([
      { name: 'Amina Bello', email: 'amina@example.com', message: 'Please call me (urgent) today.', createdAt: at(60_000) },
      { name: 'John Doe', email: 'john@example.com', message: 'Pricing for a team of twenty?', createdAt: at(3 * 24 * HOUR) },
      { name: '=HYPERLINK("http://x")', email: 'eve@example.com', message: '+cmd "quoted", text', createdAt: at(20 * 24 * HOUR) },
      { name: 'Old Timer', email: 'old@example.com', message: 'An older message here.', createdAt: at(40 * 24 * HOUR), readAt: at(39 * 24 * HOUR), readBy: 'second' },
    ]);
    ({ cookie } = await signIn());
  });

  const get = (path) => request(ctx.app).get(path).set('Cookie', cookie);

  it('requires a session for every admin data route', async () => {
    for (const path of ['/api/admin/stats', '/api/admin/submissions', '/api/admin/submissions/export', `/api/admin/submissions/${MISSING_ID}`]) {
      const res = await request(ctx.app).get(path);
      expect(res.status, path).toBe(401);
    }
    const mark = await request(ctx.app).post(`/api/admin/submissions/${MISSING_ID}/read`).send({});
    expect(mark.status).toBe(401);
  });

  it('lists newest first with paging metadata and read tracking fields', async () => {
    const res = await get('/api/admin/submissions?pageSize=10');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ page: 1, pageSize: 10, total: 4, totalPages: 1 });
    expect(res.body.items.map((i) => i.name)).toEqual(['Amina Bello', 'John Doe', '=HYPERLINK("http://x")', 'Old Timer']);
    expect(res.body.items[0]).toEqual({
      id: expect.stringMatching(UUID_V7),
      name: 'Amina Bello',
      email: 'amina@example.com',
      message: 'Please call me (urgent) today.',
      createdAt: expect.any(String),
      readAt: null,
      readBy: null,
      userId: null,
    });
    expect(res.body.items[3]).toMatchObject({ readBy: 'second' });

    const oldest = await get('/api/admin/submissions?sort=oldest&pageSize=10');
    expect(oldest.body.items[0].name).toBe('Old Timer');
  });

  it('pages through results', async () => {
    await insertRows(Array.from({ length: 11 }, (_, i) => ({ name: `Bulk ${i}`, createdAt: at(HOUR + i) })));
    const p2 = await get('/api/admin/submissions?pageSize=10&page=2');
    expect(p2.body).toMatchObject({ page: 2, total: 15, totalPages: 2 });
    expect(p2.body.items).toHaveLength(5);
  });

  it('searches name, email and message case insensitively, treating regex characters literally', async () => {
    const byEmail = await get('/api/admin/submissions?q=JOHN%40EXAMPLE');
    expect(byEmail.body.items.map((i) => i.name)).toEqual(['John Doe']);
    const byMessage = await get('/api/admin/submissions?q=pricing');
    expect(byMessage.body.total).toBe(1);
    const literal = await get('/api/admin/submissions?q=' + encodeURIComponent('(urgent)'));
    expect(literal.body.items.map((i) => i.name)).toEqual(['Amina Bello']);
    const dotStar = await get('/api/admin/submissions?q=' + encodeURIComponent('.*'));
    expect(dotStar.body.total).toBe(0);
    // LIKE wildcards are literal too: "%" and "_" match only themselves.
    for (const wildcard of ['%', '_', '\\']) {
      expect((await get('/api/admin/submissions?q=' + encodeURIComponent(wildcard))).body.total, wildcard).toBe(0);
    }
  });

  it('filters by date range and by status', async () => {
    const from = at(10 * 24 * HOUR).toISOString();
    const to = at(HOUR).toISOString();
    const range = await get(`/api/admin/submissions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    expect(range.body.items.map((i) => i.name)).toEqual(['John Doe']);

    const fresh = await get('/api/admin/submissions?status=new');
    expect(fresh.body.total).toBe(3);
    const opened = await get('/api/admin/submissions?status=read');
    expect(opened.body.items.map((i) => i.name)).toEqual(['Old Timer']);
  });

  it('rejects bad query parameters, including operator injection', async () => {
    const cases = [
      ['pageSize=7', 'pageSize'],
      ['page=0', 'page'],
      ['page=abc', 'page'],
      ['from=yesterday', 'from'],
      ['sort=random', 'sort'],
      ['status=deleted', 'status'],
      [`q=${'x'.repeat(101)}`, 'q'],
      ['q[$ne]=x', 'q[$ne]'],
      ['unknown=1', 'unknown'],
    ];
    for (const [query, field] of cases) {
      const res = await get(`/api/admin/submissions?${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body.error.details.map((d) => d.field), query).toContain(field);
    }
    const reversed = await get(
      `/api/admin/submissions?from=${encodeURIComponent(at(0).toISOString())}&to=${encodeURIComponent(at(HOUR).toISOString())}`,
    );
    expect(reversed.status).toBe(400);
    expect(reversed.body.error.details).toEqual([{ field: 'to', message: 'Start must be before end' }]);
  });

  it('returns one message, 404 for unknown or malformed ids', async () => {
    const { body } = await get('/api/admin/submissions?q=amina');
    const id = body.items[0].id;
    const one = await get(`/api/admin/submissions/${id}`);
    expect(one.status).toBe(200);
    expect(one.body.item).toMatchObject({ id, name: 'Amina Bello', readAt: null });

    expect((await get(`/api/admin/submissions/${MISSING_ID}`)).status).toBe(404);
    for (const bad of ['not-an-id', '6b16818b0566b8dc2b1a7272', `${MISSING_ID}x`]) {
      const res = await get(`/api/admin/submissions/${bad}`);
      expect(res.status, bad).toBe(404);
      expect(res.body.error.message).toBe('Message not found');
    }
  });

  it('marks a message as opened once, keeping the first admin and time', async () => {
    const { body } = await get('/api/admin/submissions?q=john');
    const id = body.items[0].id;

    const first = await request(ctx.app).post(`/api/admin/submissions/${id}/read`).set('Cookie', cookie).send({});
    expect(first.status).toBe(200);
    expect(first.body.item.readBy).toBe('admin');
    expect(Date.now() - Date.parse(first.body.item.readAt)).toBeLessThan(10_000);

    const other = await signIn('second');
    const again = await request(ctx.app).post(`/api/admin/submissions/${id}/read`).set('Cookie', other.cookie).send({});
    expect(again.body.item).toEqual(first.body.item);

    const missing = await request(ctx.app).post(`/api/admin/submissions/${MISSING_ID}/read`).set('Cookie', cookie).send({});
    expect(missing.status).toBe(404);
    const withBody = await request(ctx.app).post(`/api/admin/submissions/${id}/read`).set('Cookie', cookie).send({ readBy: 'x' });
    expect(withBody.status).toBe(400);
  });

  it('keeps the sending API unchanged: no read tracking fields, no read access', async () => {
    const { cookie: userCookie } = await signInUser(ctx.app);
    const res = await request(ctx.app).post('/api/submissions').set('Cookie', userCookie).send(VALID);
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'email', 'id', 'message', 'name']);
    expect((await request(ctx.app).get(`/api/submissions/${res.body.id}`)).status).toBe(405);
  });

  it('reports headline numbers and a daily series in the requested time zone', async () => {
    const res = await get('/api/admin/stats?tz=UTC');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 4, unread: 3, last7Days: 2, last30Days: 3, timeZone: 'UTC' });
    expect(res.body.today).toBeGreaterThanOrEqual(0); // 1 unless the test runs within a minute after midnight UTC
    expect(res.body.daily).toHaveLength(14);
    expect(res.body.daily.reduce((n, d) => n + d.count, 0)).toBe(2);
    expect(res.body.daily.at(-1).date).toBe(new Date().toISOString().slice(0, 10));

    const lagos = await get('/api/admin/stats?tz=Africa%2FLagos');
    expect(lagos.status).toBe(200);
    expect(lagos.body.total).toBe(4);

    for (const tz of ['Mars/Olympus', '+01:00', 'UTC+1', "UTC'; DROP TABLE submissions; --"]) {
      const bad = await get(`/api/admin/stats?tz=${encodeURIComponent(tz)}`);
      expect(bad.status, tz).toBe(400);
      expect(bad.body.error.details).toEqual([{ field: 'tz', message: 'Unknown time zone' }]);
    }
    expect((await get('/api/admin/stats?tz=Etc%2FGMT%2B1')).status).toBe(200);
  });

  it('buckets days by the calendar of the requested time zone', async () => {
    await sql('TRUNCATE submissions');
    // 23:30 UTC on 9 March is already 00:30 on 10 March in Lagos (UTC+1).
    await insertRows([{ createdAt: new Date('2026-03-09T23:30:00Z') }, { createdAt: new Date('2026-03-10T08:00:00Z') }]);
    const service = createAdminSubmissionService({ db: ctx.db, now: () => new Date('2026-03-10T12:00:00Z') });
    const utc = await service.stats({ timeZone: 'UTC' });
    const lagos = await service.stats({ timeZone: 'Africa/Lagos' });
    expect(utc.daily.slice(-2)).toEqual([{ date: '2026-03-09', count: 1 }, { date: '2026-03-10', count: 1 }]);
    expect(utc.today).toBe(1);
    expect(lagos.daily.slice(-2)).toEqual([{ date: '2026-03-09', count: 0 }, { date: '2026-03-10', count: 2 }]);
    expect(lagos.today).toBe(2);
  });

  it('exports CSV with safe quoting and formula protection', async () => {
    const res = await get('/api/admin/submissions/export?sort=oldest');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="formflow-messages-\d{8}-\d{4}\.csv"$/);
    expect(res.headers['cache-control']).toBe('no-store');

    const text = res.text;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe('"Reference","Received (UTC)","Name","Email","Message","Delivery","Opened (UTC)","Opened by"');
    expect(lines).toHaveLength(5);
    expect(lines[1]).toContain('"Old Timer","old@example.com"');
    expect(lines[1]).toContain('"second"');
    expect(lines[2]).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(lines[2]).toContain(`"'+cmd ""quoted"", text"`);
    expect(lines[2]).toContain('"Delivered"');

    const filtered = await get('/api/admin/submissions/export?q=amina');
    expect(filtered.text.trimEnd().split('\r\n')).toHaveLength(2);
  });

  it('exports large result sets in batches without gaps or repeats, up to the 10,000 row cap', async () => {
    // Many rows share a timestamp, so batch boundaries must fall back to the id to stay exact.
    await sql(`INSERT INTO submissions (name, email, message, created_at, updated_at)
      SELECT 'Bulk ' || g, 'bulk' || g || '@example.com', 'Bulk message number ' || g, $1, $1
      FROM generate_series(1, 10050) AS g`, [at(2 * HOUR)]);
    for (const sort of ['newest', 'oldest']) {
      const res = await get(`/api/admin/submissions/export?sort=${sort}`);
      expect(res.status).toBe(200);
      const ids = res.text.slice(1).trimEnd().split('\r\n').slice(1).map((line) => line.slice(1, 37));
      expect(ids, sort).toHaveLength(10_000);
      expect(new Set(ids).size).toBe(10_000);
    }
    const all = await get('/api/admin/submissions/export?q=bulk');
    expect(all.text.trimEnd().split('\r\n')).toHaveLength(10_001);
  }, 60_000);

  it('answers 405 for unsupported methods', async () => {
    const del = await request(ctx.app).delete('/api/admin/submissions').set('Cookie', cookie);
    expect(del.status).toBe(405);
    expect(del.headers.allow).toBe('GET, HEAD');
    const put = await request(ctx.app).put('/api/admin/session').set('Cookie', cookie);
    expect(put.status).toBe(405);
  });
});

describe('admin sign in rate limit', () => {
  it('blocks repeated failures per IP but does not count successful sign ins', async () => {
    const limited = await buildRealApp({ url, migrate: false, env: { LOGIN_RATE_LIMIT_MAX: '3' } });
    try {
      for (let i = 0; i < 3; i += 1) {
        expect((await signIn('admin', PASSWORD, limited.app)).res.status).toBe(200);
      }
      for (let i = 0; i < 3; i += 1) {
        expect((await signIn('admin', 'wrong password!!', limited.app)).res.status).toBe(401);
      }
      const blocked = await signIn('admin', PASSWORD, limited.app);
      expect(blocked.res.status).toBe(429);
      expect(blocked.res.body.error.code).toBe('RATE_LIMITED');
      expect(blocked.res.headers['retry-after']).toBeDefined();
    } finally {
      await limited.db.disconnect();
    }
  });
});

describe('admin while the database is down', () => {
  it('answers 503 instead of hanging, and 401 when there is no cookie at all', async () => {
    const down = await buildRealApp({ url: 'postgres://127.0.0.1:1/formflow_down', connect: false });
    const withCookie = await request(down.app).get('/api/admin/stats').set('Cookie', `${COOKIE}=${'a'.repeat(43)}`);
    expect(withCookie.status).toBe(503);
    expect(withCookie.body.error.code).toBe('SERVICE_UNAVAILABLE');
    const signInDown = await request(down.app).post('/api/admin/session').send({ username: 'admin', password: PASSWORD });
    expect(signInDown.status).toBe(503);
    expect((await request(down.app).get('/api/admin/stats')).status).toBe(401);
  });
});
