import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminAuthService } from '../../src/services/adminAuthService.js';
import { createUserDashboardService } from '../../src/services/userDashboardService.js';
import { freePort } from '../helpers/postgres.js';
import { UUID_V7, VALID, buildRealApp, startPostgres } from '../helpers/realApp.js';

const PASSWORD = 'correct horse battery staple';
const USER_COOKIE = 'ff_user_session';
const ADMIN_COOKIE = 'ff_admin_session';
const MISSING_ID = '00000000-0000-7000-8000-000000000000';
const WELL_FORMED_TOKEN = 'A'.repeat(43);

let server;
let ctx;
const logLines = [];
let ada; // { id, cookie }
let bob;
let adminCookie;

const sql = (text, values) => ctx.db.pool.query(text, values);
const cookieFrom = (res, name) => res.headers['set-cookie']?.find((c) => c.startsWith(`${name}=`))?.split(';')[0];

async function createUser(email, displayName) {
  await request(ctx.app).post('/api/auth/register').send({ email, displayName, password: PASSWORD });
  const login = await request(ctx.app).post('/api/auth/login').send({ email, password: PASSWORD });
  return { id: login.body.user.id, cookie: cookieFrom(login, USER_COOKIE), email };
}

/** Insert a message directly, with a chosen time and owner. */
async function insertMessage({ userId = null, at, message = 'A message long enough to store.', email = 'someone@example.com', readAt = null }) {
  const { rows } = await sql(
    `INSERT INTO submissions (name, email, message, schema_version, created_at, updated_at, user_id, read_at, read_by)
     VALUES ('Some One', $1, $2, 1, $3, $3, $4, $5, $6) RETURNING id`,
    [email, message, at, userId, readAt, readAt ? 'staff' : null],
  );
  return rows[0].id;
}

const me = (path, cookie) => request(ctx.app).get(`/api/me${path}`).set('Cookie', cookie);

beforeAll(async () => {
  server = await startPostgres();
  const destination = new Writable({
    write(chunk, _enc, done) {
      logLines.push(chunk.toString());
      done();
    },
  });
  ctx = await buildRealApp({ url: await server.createDatabase('formflow_me'), logDestination: destination });
  const adminAuth = createAdminAuthService({ db: ctx.db, sessionTtlMs: ctx.config.admin.sessionTtlMs });
  await adminAuth.createUser('staff', PASSWORD);
  adminCookie = cookieFrom(
    await request(ctx.app).post('/api/admin/session').send({ username: 'staff', password: PASSWORD }),
    ADMIN_COOKIE,
  );
  ada = await createUser('ada@example.com', 'Ada Lovelace');
  bob = await createUser('bob@example.com', 'Bob Builder');
});

afterAll(async () => {
  await ctx?.db.disconnect();
  await server?.destroy();
});

describe('only signed in users can send a message', () => {
  const send = () => request(ctx.app).post('/api/submissions').set('Content-Type', 'application/json');
  const stored = async () => (await sql('SELECT count(*)::int AS n FROM submissions')).rows[0].n;

  it('links a message sent with a user session to that account', async () => {
    const signedIn = await send().set('Cookie', ada.cookie).send(VALID);
    expect(signedIn.status).toBe(201);
    expect(signedIn.headers['cache-control']).toBe('no-store');
    expect(Object.keys(signedIn.body).sort()).toEqual(['createdAt', 'email', 'id', 'message', 'name']);
    const { rows } = await sql('SELECT user_id FROM submissions WHERE id = $1', [signedIn.body.id]);
    expect(rows[0].user_id).toBe(ada.id);
  });

  it.each([
    ['no session', null],
    ['an unknown or expired session', `${USER_COOKIE}=${WELL_FORMED_TOKEN}`],
    ['a staff session (another realm)', () => adminCookie],
  ])('refuses a message with %s and stores nothing', async (_label, cookie) => {
    const before = await stored();
    const req = send();
    const value = typeof cookie === 'function' ? cookie() : cookie;
    if (value) req.set('Cookie', value);
    const res = await req.send(VALID);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    expect(await stored()).toBe(before);
  });

  it('checks the session before reading the body', async () => {
    const res = await request(ctx.app).post('/api/submissions').set('Content-Type', 'text/plain').send('hello');
    expect(res.status).toBe(401);
  });

  it('refuses a cross site request even with a valid session', async () => {
    const before = await stored();
    const res = await send().set('Cookie', ada.cookie).set('Sec-Fetch-Site', 'cross-site').send(VALID);
    expect(res.status).toBe(403);
    expect(await stored()).toBe(before);
  });

  it('never takes the account from the request body', async () => {
    for (const field of ['user_id', 'userId']) {
      const res = await send()
        .set('Cookie', bob.cookie)
        .send({ ...VALID, [field]: ada.id });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    const { rows } = await sql('SELECT count(*)::int AS n FROM submissions WHERE user_id = $1', [bob.id]);
    expect(rows[0].n).toBe(0);
  });
});

describe('/api/me/submissions', () => {
  const adaIds = [];
  let bobId;

  beforeAll(async () => {
    await sql('TRUNCATE submissions');
    // 25 messages for Ada. Three share one millisecond, so paging must break ties by id.
    for (let i = 0; i < 22; i += 1) {
      adaIds.push(await insertMessage({ userId: ada.id, at: new Date(Date.UTC(2026, 10, 1 + i, 9)), message: `Ada message number ${i} 100% sure` }));
    }
    for (let i = 0; i < 3; i += 1) {
      adaIds.push(await insertMessage({ userId: ada.id, at: new Date('2026-11-30T12:00:00.000Z'), message: `Ada tie message ${i} here` }));
    }
    bobId = await insertMessage({ userId: bob.id, at: new Date('2026-11-15T10:00:00Z'), message: 'Bob private message text' });
    // Anonymous messages with Ada's address are never linked to her account by email.
    await insertMessage({ at: new Date('2026-11-20T10:00:00Z'), email: 'ada@example.com', message: 'Anonymous but same email' });
  });

  it('pages through only the user\'s own messages, newest first, without gaps or repeats', async () => {
    const seen = [];
    let cursor;
    let pages = 0;
    do {
      const res = await me(`/submissions?limit=10${cursor ? `&cursor=${cursor}` : ''}`, ada.cookie);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      seen.push(...res.body.items);
      cursor = res.body.nextCursor;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(25);
    expect(new Set(seen.map((s) => s.id))).toEqual(new Set(adaIds));
    const keys = seen.map((s) => [s.createdAt, s.id]);
    const sorted = [...keys].sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? 1 : -1) : a[0] < b[0] ? 1 : -1));
    expect(keys).toEqual(sorted);
    expect(seen.some((s) => s.message.includes('Anonymous'))).toBe(false);

    const bobList = await me('/submissions', bob.cookie);
    expect(bobList.body.items.map((s) => s.id)).toEqual([bobId]);
  });

  it('shows delivery and read status with the time, never who read it, and reading here changes nothing', async () => {
    const id = adaIds[0];
    const before = await me(`/submissions/${id}`, ada.cookie);
    expect(before.status).toBe(200);
    expect(before.body.item).toMatchObject({ id, delivery: 'delivered', status: 'unread', readAt: null });
    expect(before.body.item).not.toHaveProperty('readBy');
    expect(before.body.item).not.toHaveProperty('userId');
    expect((await sql('SELECT read_at FROM submissions WHERE id = $1', [id])).rows[0].read_at).toBeNull();

    const opened = await request(ctx.app).post(`/api/admin/submissions/${id}/read`).set('Cookie', adminCookie).send({});
    expect(opened.status).toBe(200);
    const after = await me(`/submissions/${id}`, ada.cookie);
    expect(after.body.item.status).toBe('read');
    expect(after.body.item.readAt).toBe(opened.body.item.readAt);
    expect(JSON.stringify(after.body)).not.toContain('staff');
  });

  it('answers 404 for someone else\'s message exactly as for one that does not exist', async () => {
    const foreign = await me(`/submissions/${bobId}`, ada.cookie);
    const missing = await me(`/submissions/${MISSING_ID}`, ada.cookie);
    const malformed = await me('/submissions/not-an-id', ada.cookie);
    for (const res of [foreign, missing, malformed]) {
      expect(res.status).toBe(404);
      expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', message: 'Message not found' });
    }
    expect((await me(`/submissions/${bobId}`, bob.cookie)).status).toBe(200);
  });

  it('filters by status, date range and literal search text', async () => {
    const read = await me('/submissions?status=read', ada.cookie);
    expect(read.body.items.map((s) => s.id)).toEqual([adaIds[0]]);
    const unread = await me('/submissions?status=unread&limit=50', ada.cookie);
    expect(unread.body.items).toHaveLength(24);

    const range = await me('/submissions?from=2026-11-05T00:00:00Z&to=2026-11-07T23:59:59Z', ada.cookie);
    expect(range.body.items).toHaveLength(3);

    // "%" is matched literally, not as a wildcard; Bob's text is never searched for Ada.
    expect((await me('/submissions?q=100%25%20sure&limit=50', ada.cookie)).body.items).toHaveLength(22);
    expect((await me('/submissions?q=tie', ada.cookie)).body.items).toHaveLength(3);
    expect((await me('/submissions?q=Bob%20private', ada.cookie)).body.items).toHaveLength(0);
  });

  it('rejects bad query parameters with field details', async () => {
    const cases = [
      ['cursor=not*valid', 'cursor'],
      [`cursor=${Buffer.from('{"t":"yesterday","i":"x"}').toString('base64url')}`, 'cursor'],
      ['limit=0', 'limit'],
      ['limit=51', 'limit'],
      ['status=new', 'status'],
      ['from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z', 'to'],
      ['userId=whatever', 'userId'],
    ];
    for (const [query, field] of cases) {
      const res = await me(`/submissions?${query}`, ada.cookie);
      expect(res.status, query).toBe(400);
      expect(res.body.error.details.map((d) => d.field), query).toContain(field);
    }
  });

  it('counts only the user\'s own messages in their stats', async () => {
    const res = await me('/stats?tz=Africa/Lagos', ada.cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 25, read: 1, unread: 24, timeZone: 'Africa/Lagos' });
    expect(res.body.weekly).toHaveLength(12);
    expect((await me('/stats', bob.cookie)).body).toMatchObject({ total: 1, read: 0, averageSecondsToRead: null });
  });

  it('lists recent activity: account events, sent messages and staff reads, but nothing about other people', async () => {
    const res = await me('/activity?limit=50', ada.cookie);
    expect(res.status).toBe(200);
    const types = new Set(res.body.items.map((i) => i.type));
    for (const type of ['account_created', 'signed_in', 'submission_sent', 'submission_read']) expect(types).toContain(type);
    const times = res.body.items.map((i) => i.at);
    expect(times).toEqual([...times].sort().reverse());
    expect(JSON.stringify(res.body)).not.toMatch(/staff|readBy|bob/i);
    expect(res.body.items.filter((i) => i.submissionId).every((i) => adaIds.includes(i.submissionId))).toBe(true);
    expect((await me('/activity?limit=3', ada.cookie)).body.items).toHaveLength(3);
  });
});

describe('who may call what', () => {
  it('requires a user session: no cookie, an admin cookie or a forged one all get 401', async () => {
    const forged = ada.cookie.replace(`${USER_COOKIE}=`, `${ADMIN_COOKIE}=`);
    for (const path of ['/submissions', `/submissions/${MISSING_ID}`, '/stats', '/activity']) {
      expect((await request(ctx.app).get(`/api/me${path}`)).status, path).toBe(401);
      expect((await me(path, adminCookie)).status, path).toBe(401);
      expect((await me(path, forged)).status, path).toBe(401);
    }
  });

  it('refuses user sessions on every new admin route', async () => {
    for (const path of ['/users', `/users/${ada.id}`, `/submissions?userId=${ada.id}`]) {
      expect((await request(ctx.app).get(`/api/admin${path}`).set('Cookie', ada.cookie)).status, path).toBe(401);
    }
    const res = await request(ctx.app).post(`/api/admin/users/${bob.id}/deactivate`).set('Cookie', ada.cookie).send({});
    expect(res.status).toBe(401);
  });

  it('is read only', async () => {
    const res = await request(ctx.app).post('/api/me/stats').set('Cookie', ada.cookie).send({});
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET, HEAD');
  });
});

describe('admin user management', () => {
  const admin = (path) => request(ctx.app).get(`/api/admin${path}`).set('Cookie', adminCookie);
  const post = (path) => request(ctx.app).post(`/api/admin${path}`).set('Cookie', adminCookie).send({});

  it('lists accounts newest first with search, status filter and keyset paging', async () => {
    const all = await admin('/users');
    expect(all.status).toBe(200);
    expect(all.body.items.map((u) => u.email)).toEqual(['bob@example.com', 'ada@example.com']);
    expect(all.body.items[0]).not.toHaveProperty('passwordHash');
    expect(all.body.items[0]).toMatchObject({ displayName: 'Bob Builder', role: 'user', active: true, emailVerifiedAt: null });

    const first = await admin('/users?limit=1');
    expect(first.body.items).toHaveLength(1);
    const second = await admin(`/users?limit=1&cursor=${first.body.nextCursor}`);
    expect(second.body.items.map((u) => u.email)).toEqual(['ada@example.com']);
    expect(second.body.nextCursor).toBeNull();

    expect((await admin('/users?q=lovelace')).body.items.map((u) => u.email)).toEqual(['ada@example.com']);
    expect((await admin('/users?q=_')).body.items).toHaveLength(0); // "_" is not a wildcard
    expect((await admin('/users?status=inactive')).body.items).toHaveLength(0);
    expect((await admin('/users?status=nope')).status).toBe(400);
  });

  it('shows one account with its message and session counts', async () => {
    const res = await admin(`/users/${ada.id}`);
    expect(res.status).toBe(200);
    expect(res.body.item).toMatchObject({ id: ada.id, submissionCount: 25, activeSessions: 1 });
    expect((await admin(`/users/${MISSING_ID}`)).status).toBe(404);
    expect((await admin('/users/nope')).status).toBe(404);
  });

  it('filters messages by account and by anonymous or registered sender', async () => {
    const byAda = await admin(`/submissions?userId=${ada.id}&pageSize=100`);
    expect(byAda.body.total).toBe(25);
    expect(byAda.body.items.every((s) => s.userId === ada.id)).toBe(true);
    expect((await admin('/submissions?sender=anonymous')).body.total).toBe(1);
    expect((await admin('/submissions?sender=registered')).body.total).toBe(26);
    expect((await admin('/submissions?userId=nope')).status).toBe(400);
    const csv = await admin(`/submissions/export?sender=anonymous`);
    expect(csv.status).toBe(200);
    expect(csv.text.trim().split('\n')).toHaveLength(2); // header and one row
  });

  it('deactivating ends every session at once and blocks sign in; reactivating allows it again', async () => {
    const extra = await request(ctx.app).post('/api/auth/login').send({ email: bob.email, password: PASSWORD });
    const extraCookie = cookieFrom(extra, USER_COOKIE);

    const off = await post(`/users/${bob.id}/deactivate`);
    expect(off.status).toBe(200);
    expect(off.body.item).toMatchObject({ active: false, activeSessions: 0 });
    expect((await post(`/users/${bob.id}/deactivate`)).status).toBe(200); // repeating is harmless
    for (const cookie of [bob.cookie, extraCookie]) expect((await me('/stats', cookie)).status).toBe(401);
    expect((await request(ctx.app).post('/api/auth/login').send({ email: bob.email, password: PASSWORD })).status).toBe(401);
    expect((await admin('/users?status=inactive')).body.items.map((u) => u.id)).toEqual([bob.id]);

    const on = await post(`/users/${bob.id}/reactivate`);
    expect(on.body.item.active).toBe(true);
    const again = await request(ctx.app).post('/api/auth/login').send({ email: bob.email, password: PASSWORD });
    expect(again.status).toBe(200);
    bob.cookie = cookieFrom(again, USER_COOKIE);

    expect((await post(`/users/${MISSING_ID}/deactivate`)).status).toBe(404);
    const crossSite = await request(ctx.app)
      .post(`/api/admin/users/${bob.id}/deactivate`)
      .set('Cookie', adminCookie)
      .set('Sec-Fetch-Site', 'cross-site')
      .send({});
    expect(crossSite.status).toBe(403);
    expect((await admin(`/users/${bob.id}/deactivate`)).status).toBe(405);
    const withBody = await request(ctx.app).post(`/api/admin/users/${bob.id}/deactivate`).set('Cookie', adminCookie).send({ active: false });
    expect(withBody.status).toBe(400);
  });

  it('logs each account change with the action and the two ids only', () => {
    const changes = logLines.map((l) => JSON.parse(l)).filter((l) => l.msg === 'admin changed a user account');
    expect(changes.map((l) => l.action)).toEqual(['user.deactivate', 'user.deactivate', 'user.reactivate']);
    expect(changes[0]).toMatchObject({ targetUserId: bob.id, adminId: expect.stringMatching(UUID_V7) });
  });
});

describe('stats in the user\'s time zone (fixed clock)', () => {
  it('puts a late Sunday message in a different week depending on the time zone', async () => {
    const { rows } = await sql(
      `INSERT INTO users (email, display_name, password_hash) VALUES ('tz@example.com', 'Time Zone', 'scrypt$test') RETURNING id`,
    );
    const userId = rows[0].id;
    // Sunday 23:30 UTC is already Monday 00:30 in Lagos (UTC+1) and still Sunday in New York.
    await insertMessage({ userId, at: new Date('2026-12-06T23:30:00Z'), readAt: new Date('2026-12-07T00:30:00Z') });
    await insertMessage({ userId, at: new Date('2026-12-07T10:00:00Z'), readAt: new Date('2026-12-07T12:00:00Z') });
    const service = createUserDashboardService({ db: ctx.db, now: () => new Date('2026-12-07T12:00:00Z') });

    const utc = await service.stats({ userId, timeZone: 'UTC', weeks: 2 });
    expect(utc.weekly).toEqual([
      { weekStart: '2026-11-30', count: 1 },
      { weekStart: '2026-12-07', count: 1 },
    ]);
    const lagos = await service.stats({ userId, timeZone: 'Africa/Lagos', weeks: 2 });
    expect(lagos.weekly).toEqual([
      { weekStart: '2026-11-30', count: 0 },
      { weekStart: '2026-12-07', count: 2 },
    ]);
    // Read after one hour and after two hours: 5400 seconds on average.
    expect(lagos).toMatchObject({ total: 2, read: 2, unread: 0, averageSecondsToRead: 5400 });
  });

  it('refuses time zones that are not IANA names', async () => {
    for (const tz of ['Mars/Base', '+01:00', 'UTC+1']) {
      const res = await me(`/stats?tz=${encodeURIComponent(tz)}`, ada.cookie);
      expect(res.status, tz).toBe(400);
      expect(res.body.error.details[0].field).toBe('tz');
    }
    expect((await me('/stats?weeks=53', ada.cookie)).status).toBe(400);
  });
});

describe('privacy and outages', () => {
  it('never logs email addresses, names, message text or session tokens', () => {
    const text = logLines.join('');
    expect(text.length).toBeGreaterThan(0);
    for (const secret of ['ada@example.com', 'bob@example.com', 'Ada Lovelace', 'Bob private message', ada.cookie.split('=')[1], PASSWORD]) {
      expect(text).not.toContain(secret);
    }
  });

  it('answers 503 on the new endpoints while the database is unreachable', async () => {
    const port = await freePort();
    const down = await buildRealApp({ url: `postgres://formflow_app:x@127.0.0.1:${port}/formflow`, connect: false });
    try {
      const userCookie = `${USER_COOKIE}=${WELL_FORMED_TOKEN}`;
      const staffCookie = `${ADMIN_COOKIE}=${WELL_FORMED_TOKEN}`;
      for (const [path, cookie] of [
        ['/api/me/submissions', userCookie],
        ['/api/me/stats', userCookie],
        ['/api/me/activity', userCookie],
        ['/api/admin/users', staffCookie],
      ]) {
        const started = Date.now();
        const res = await request(down.app).get(path).set('Cookie', cookie);
        expect(res.status, path).toBe(503);
        expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
        expect(Date.now() - started).toBeLessThan(3000);
      }
      const post = await request(down.app).post('/api/submissions').set('Cookie', userCookie).send(VALID);
      expect(post.status).toBe(503);
    } finally {
      await down.db.disconnect();
    }
  });
});
