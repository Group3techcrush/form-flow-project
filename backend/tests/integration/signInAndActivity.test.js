import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminAuthService } from '../../src/services/adminAuthService.js';
import { buildRealApp, startPostgres } from '../helpers/realApp.js';

// One sign in page for staff and users (DECISIONS D-71), and the staff
// activity feed of every account (D-72).

const STAFF_PASSWORD = 'correct horse battery staple';
const USER_PASSWORD = 'a user password that is long';
const USER_COOKIE = 'ff_user_session';
const STAFF_COOKIE = 'ff_admin_session';

let server;
let ctx;
let staffAuth;
const logLines = [];
const sql = (text, values) => ctx.db.pool.query(text, values);
const login = (email, password) => request(ctx.app).post('/api/auth/login').send({ email, password });
const cookieFrom = (res, name) => res.headers['set-cookie']?.find((c) => c.startsWith(`${name}=`))?.split(';')[0];
const register = (email, displayName = 'Some Person') =>
  request(ctx.app).post('/api/auth/register').send({ email, displayName, password: USER_PASSWORD });

beforeAll(async () => {
  server = await startPostgres();
  const destination = new Writable({
    write(chunk, _enc, done) {
      logLines.push(chunk.toString());
      done();
    },
  });
  ctx = await buildRealApp({ url: await server.createDatabase('formflow_sign_in_activity'), logDestination: destination });
  staffAuth = createAdminAuthService({ db: ctx.db, sessionTtlMs: 3_600_000 });
  await staffAuth.createUser('owner', STAFF_PASSWORD, 'Owner@Example.com');
  await staffAuth.createUser('nomail', STAFF_PASSWORD); // made before emails existed
});
afterAll(async () => {
  await ctx?.db.disconnect();
  await server?.destroy();
});

describe('one sign in page (D-71)', () => {
  it('signs staff in by email with a staff session, and no user session', async () => {
    const res = await login('  OWNER@example.com ', STAFF_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      realm: 'staff',
      user: { username: 'owner', email: 'owner@example.com', role: 'admin' },
      expiresAt: expect.any(String),
    });
    const staffCookie = res.headers['set-cookie'].find((c) => c.startsWith(`${STAFF_COOKIE}=`));
    expect(staffCookie).toMatch(/HttpOnly/i);
    expect(staffCookie).toMatch(/SameSite=Strict/i);
    expect(cookieFrom(res, USER_COOKIE)).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');

    // The staff session works on the admin API and is not a user session.
    const cookie = cookieFrom(res, STAFF_COOKIE);
    expect((await request(ctx.app).get('/api/admin/session').set('Cookie', cookie)).body.user.username).toBe('owner');
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('signs users in as before, now telling the page which realm it is', async () => {
    await register('reader@example.com', 'Reader One');
    const res = await login('reader@example.com', USER_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ realm: 'user', user: { email: 'reader@example.com' } });
    expect(cookieFrom(res, USER_COOKIE)).toBeDefined();
    expect(cookieFrom(res, STAFF_COOKIE)).toBeUndefined();
  });

  it('gives the same answer to every failure, whoever the address belongs to', async () => {
    const failures = [
      await login('owner@example.com', 'the wrong password entirely'),
      await login('reader@example.com', 'the wrong password entirely'),
      await login('nobody@example.com', STAFF_PASSWORD),
    ];
    for (const res of failures) {
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password' });
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('refuses a disabled staff account', async () => {
    await staffAuth.createUser('leaver', STAFF_PASSWORD, 'leaver@example.com');
    await staffAuth.setActive('leaver', false);
    expect((await login('leaver@example.com', STAFF_PASSWORD)).status).toBe(401);
  });

  it('keeps the username sign in of the admin API for scripts', async () => {
    const res = await request(ctx.app).post('/api/admin/session').send({ username: 'nomail', password: STAFF_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ username: 'nomail', email: null, role: 'admin' });
  });

  it('never logs the email or the password', () => {
    const joined = logLines.join('');
    expect(joined).not.toContain(STAFF_PASSWORD);
    expect(joined).not.toContain('owner@example.com');
    expect(joined).toContain('admin signed in');
  });
});

describe('one address, one person (D-71)', () => {
  it('does not register a user with a staff address, and does not say so', async () => {
    const res = await register('owner@example.com', 'Impostor');
    expect(res.status).toBe(202);
    expect((await register('fresh@example.com')).body).toEqual(res.body);
    const { rows } = await sql("SELECT count(*)::int AS n FROM users WHERE email = 'owner@example.com'");
    expect(rows[0].n).toBe(0);
    // The staff member still signs in as staff.
    expect((await login('owner@example.com', STAFF_PASSWORD)).body.realm).toBe('staff');
  });

  it('refuses a staff address when staff create or edit a user account', async () => {
    const staff = cookieFrom(await login('owner@example.com', STAFF_PASSWORD), STAFF_COOKIE);
    const api = (method, path) => request(ctx.app)[method](`/api/admin${path}`).set('Cookie', staff);

    const created = await api('post', '/users').send({ email: 'OWNER@example.com', displayName: 'Copy', password: USER_PASSWORD });
    expect(created.status).toBe(409);
    expect(created.body.error).toMatchObject({ code: 'CONFLICT', details: [{ field: 'email' }] });

    const ok = await api('post', '/users').send({ email: 'temp@example.com', displayName: 'Temp', password: USER_PASSWORD });
    expect(ok.status).toBe(201);
    const edited = await api('patch', `/users/${ok.body.item.id}`).send({ email: 'owner@example.com' });
    expect(edited.status).toBe(409);
    const unchanged = await api('patch', `/users/${ok.body.item.id}`).send({ email: 'temp@example.com', displayName: 'Temp Two' });
    expect(unchanged.status).toBe(200);
  });

  it('refuses a user address for a staff account', async () => {
    await expect(staffAuth.createUser('copycat', STAFF_PASSWORD, 'reader@example.com')).rejects.toThrow('belongs to a user account');
    await expect(staffAuth.setEmail('nomail', 'READER@example.com')).rejects.toThrow('belongs to a user account');
    expect(await staffAuth.setEmail('ghost', 'ghost@example.com')).toBe(false);
  });

  it('enforces lower case, valid and unique staff emails in the database too', async () => {
    await expect(sql("UPDATE admin_users SET email = 'Upper@Example.com' WHERE username = 'nomail'")).rejects.toMatchObject({ code: '23514' });
    await expect(sql("UPDATE admin_users SET email = 'not an email' WHERE username = 'nomail'")).rejects.toMatchObject({ code: '23514' });
    await expect(sql("UPDATE admin_users SET email = 'owner@example.com' WHERE username = 'nomail'")).rejects.toMatchObject({ code: '23505' });
  });
});

describe('staff activity feed (D-72)', () => {
  let staff;
  let ada;
  let bob;
  const feed = (query = '') => request(ctx.app).get(`/api/admin/activity${query}`).set('Cookie', staff);

  beforeAll(async () => {
    staff = cookieFrom(await login('owner@example.com', STAFF_PASSWORD), STAFF_COOKIE);
    for (const [email, name] of [
      ['ada@example.com', 'Ada Lovelace'],
      ['bob@example.com', 'Bob Builder'],
    ]) {
      await register(email, name);
      await login(email, USER_PASSWORD);
    }
    const { rows } = await sql("SELECT id, email FROM users WHERE email IN ('ada@example.com', 'bob@example.com')");
    ada = rows.find((r) => r.email === 'ada@example.com').id;
    bob = rows.find((r) => r.email === 'bob@example.com').id;
    const insert = (userId, at, readAt = null, name = 'Some One') =>
      sql(
        `INSERT INTO submissions (name, email, message, schema_version, created_at, updated_at, user_id, read_at, read_by)
         VALUES ($1, 'x@example.com', 'A message long enough to store.', 1, $2, $2, $3, $4, $5)`,
        [name, at, userId, readAt, readAt ? 'owner' : null],
      );
    await insert(ada, '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z');
    await insert(bob, '2026-12-02T10:00:00Z');
    await insert(null, '2026-11-01T10:00:00Z', null, 'Old Visitor'); // from before sign in was required
  });

  it('lists every account\'s events newest first, with who did it', async () => {
    const res = await feed('?limit=100');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { items } = res.body;
    const types = new Set(items.map((i) => i.type));
    for (const type of ['account_created', 'signed_in', 'submission_sent', 'submission_read']) expect(types).toContain(type);
    const times = items.map((i) => i.at);
    expect(times).toEqual([...times].sort().reverse());
    expect(items.some((i) => i.user?.id === ada)).toBe(true);
    expect(items.some((i) => i.user?.id === bob)).toBe(true);

    const read = items.find((i) => i.type === 'submission_read');
    expect(read).toMatchObject({ user: { id: ada, email: 'ada@example.com', displayName: 'Ada Lovelace' }, readBy: 'owner' });
    expect(read.submissionId).toMatch(/^[0-9a-f-]{36}$/);
    const anonymous = items.find((i) => i.type === 'submission_sent' && !i.user);
    expect(anonymous).toMatchObject({ user: null, senderName: 'Old Visitor' });

    // Each entry has a unique key; nothing secret is exposed.
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
    expect(JSON.stringify(res.body)).not.toMatch(/password|token|scrypt|userAgent/i);
  });

  it('filters by account and by type', async () => {
    const onlyAda = (await feed(`?userId=${ada.toUpperCase()}&limit=100`)).body.items;
    expect(onlyAda.length).toBeGreaterThan(0);
    expect(onlyAda.every((i) => i.user.id === ada)).toBe(true);

    const reads = (await feed('?type=submission_read')).body.items;
    expect(reads).toHaveLength(1);
    const signIns = (await feed('?type=signed_in&limit=100')).body.items;
    expect(signIns.length).toBeGreaterThanOrEqual(2);
    expect(signIns.every((i) => i.type === 'signed_in')).toBe(true);
    expect((await feed(`?type=submission_sent&userId=${bob}`)).body.items).toHaveLength(1);
  });

  it('pages through the whole feed with the cursor, without repeats or gaps', async () => {
    const everything = (await feed('?limit=100')).body.items.map((i) => i.key);
    const seen = [];
    let cursor = null;
    for (let page = 0; page < 50; page += 1) {
      const res = await feed(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      expect(res.status).toBe(200);
      seen.push(...res.body.items.map((i) => i.key));
      cursor = res.body.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(everything);
  });

  it('rejects bad parameters with field details', async () => {
    for (const [query, field] of [
      ['?type=everything', 'type'],
      ['?userId=nope', 'userId'],
      ['?limit=0', 'limit'],
      ['?cursor=***', 'cursor'],
      ['?search=x', ''],
    ]) {
      const res = await feed(query);
      expect(res.status, query).toBe(400);
      if (field) expect(res.body.error.details.map((d) => d.field), query).toContain(field);
    }
  });

  it('is for staff only', async () => {
    const userCookie = cookieFrom(await login('ada@example.com', USER_PASSWORD), USER_COOKIE);
    expect((await request(ctx.app).get('/api/admin/activity')).status).toBe(401);
    expect((await request(ctx.app).get('/api/admin/activity').set('Cookie', userCookie)).status).toBe(401);
    expect((await request(ctx.app).get('/api/me/activity').set('Cookie', userCookie)).status).toBe(404);
    expect((await request(ctx.app).post('/api/admin/activity').set('Cookie', staff).send({})).status).toBe(405);
  });
});
