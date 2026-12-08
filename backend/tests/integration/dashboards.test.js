import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminAuthService } from '../../src/services/adminAuthService.js';
import { freePort } from '../helpers/postgres.js';
import { VALID, buildRealApp, startPostgres } from '../helpers/realApp.js';

/**
 * Phase 4 and 5 additions: profile and preferences (PATCH /api/auth/me),
 * bulk "mark as opened" and the extra headline numbers for staff.
 */

const PASSWORD = 'correct horse battery staple';
const USER_COOKIE = 'ff_user_session';
const ADMIN_COOKIE = 'ff_admin_session';
const MISSING_ID = '00000000-0000-7000-8000-000000000000';

let server;
let ctx;
const logLines = [];
let ada;
let adminCookie;

const sql = (text, values) => ctx.db.pool.query(text, values);
const cookieFrom = (res, name) => res.headers['set-cookie']?.find((c) => c.startsWith(`${name}=`))?.split(';')[0];
const patchMe = (cookie, body) => request(ctx.app).patch('/api/auth/me').set('Cookie', cookie).send(body);

async function createUser(email, displayName) {
  await request(ctx.app).post('/api/auth/register').send({ email, displayName, password: PASSWORD });
  const login = await request(ctx.app).post('/api/auth/login').send({ email, password: PASSWORD });
  return { id: login.body.user.id, cookie: cookieFrom(login, USER_COOKIE), user: login.body.user };
}

async function insertMessage({ at = new Date(), readAt = null, userId = null } = {}) {
  const { rows } = await sql(
    `INSERT INTO submissions (name, email, message, schema_version, created_at, updated_at, user_id, read_at, read_by)
     VALUES ('Some One', 'someone@example.com', 'A message long enough to store.', 1, $1, $1, $2, $3, $4) RETURNING id`,
    [at, userId, readAt, readAt ? 'first-staff' : null],
  );
  return rows[0].id;
}

beforeAll(async () => {
  server = await startPostgres();
  const destination = new Writable({
    write(chunk, _enc, done) {
      logLines.push(chunk.toString());
      done();
    },
  });
  ctx = await buildRealApp({ url: await server.createDatabase('formflow_dashboards'), logDestination: destination });
  const adminAuth = createAdminAuthService({ db: ctx.db, sessionTtlMs: ctx.config.admin.sessionTtlMs });
  await adminAuth.createUser('staff', PASSWORD);
  adminCookie = cookieFrom(
    await request(ctx.app).post('/api/admin/session').send({ username: 'staff', password: PASSWORD }),
    ADMIN_COOKIE,
  );
  ada = await createUser('ada@example.com', 'Ada Lovelace');
});

afterAll(async () => {
  await ctx?.db.disconnect();
  await server?.destroy();
});

describe('profile and preferences', () => {
  it('starts with the system theme and UTC, and returns both with the account', async () => {
    expect(ada.user).toMatchObject({ theme: 'system', timeZone: 'UTC', displayName: 'Ada Lovelace' });
    const me = await request(ctx.app).get('/api/auth/me').set('Cookie', ada.cookie);
    expect(me.body.user).toMatchObject({ theme: 'system', timeZone: 'UTC' });
    expect(me.body.user).not.toHaveProperty('passwordHash');
  });

  it('changes display name, theme and time zone, together or one at a time', async () => {
    const all = await patchMe(ada.cookie, { displayName: '  Ada   King ', theme: 'dark', timeZone: 'Africa/Lagos' });
    expect(all.status).toBe(200);
    expect(all.headers['cache-control']).toBe('no-store');
    expect(all.body.user).toMatchObject({ displayName: 'Ada King', theme: 'dark', timeZone: 'Africa/Lagos' });
    expect(all.body.expiresAt).toEqual(expect.any(String));

    const one = await patchMe(ada.cookie, { theme: 'light' });
    expect(one.body.user).toMatchObject({ displayName: 'Ada King', theme: 'light', timeZone: 'Africa/Lagos' });

    const { rows } = await sql('SELECT display_name, theme, time_zone FROM users WHERE id = $1', [ada.id]);
    expect(rows[0]).toEqual({ display_name: 'Ada King', theme: 'light', time_zone: 'Africa/Lagos' });
    // The preference follows the person to a new browser.
    const again = await request(ctx.app).post('/api/auth/login').send({ email: 'ada@example.com', password: PASSWORD });
    expect(again.body.user).toMatchObject({ theme: 'light', timeZone: 'Africa/Lagos' });
    ada.cookie = cookieFrom(again, USER_COOKIE);
  });

  it('refuses bad values with field details and changes nothing', async () => {
    const cases = [
      [{ theme: 'purple' }, 'theme'],
      [{ timeZone: 'Mars/Base' }, 'timeZone'],
      [{ timeZone: '+01:00' }, 'timeZone'],
      [{ timeZone: 'A'.repeat(65) }, 'timeZone'],
      [{ displayName: 'A' }, 'displayName'],
      [{ displayName: '😀'.repeat(101) }, 'displayName'],
    ];
    for (const [body, field] of cases) {
      const res = await patchMe(ada.cookie, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.details.map((d) => d.field)).toContain(field);
    }
    // Emoji count as one character, like everywhere else: 100 of them is allowed.
    expect((await patchMe(ada.cookie, { displayName: '😀'.repeat(100) })).status).toBe(200);
    await patchMe(ada.cookie, { displayName: 'Ada King' });
  });

  it('refuses an empty change and any field that is not a preference', async () => {
    expect((await patchMe(ada.cookie, {})).status).toBe(400);
    for (const field of ['email', 'role', 'active', 'id', 'passwordHash', 'userId']) {
      const res = await patchMe(ada.cookie, { theme: 'dark', [field]: 'x' });
      expect(res.status, field).toBe(400);
    }
    const { rows } = await sql('SELECT email, role, active FROM users WHERE id = $1', [ada.id]);
    expect(rows[0]).toEqual({ email: 'ada@example.com', role: 'user', active: true });
  });

  it('needs a user session, JSON and a same site request', async () => {
    expect((await request(ctx.app).patch('/api/auth/me').send({ theme: 'dark' })).status).toBe(401);
    expect((await patchMe(adminCookie, { theme: 'dark' })).status).toBe(401);
    const crossSite = await request(ctx.app)
      .patch('/api/auth/me')
      .set('Cookie', ada.cookie)
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ theme: 'dark' });
    expect(crossSite.status).toBe(403);
    const form = await request(ctx.app)
      .patch('/api/auth/me')
      .set('Cookie', ada.cookie)
      .type('form')
      .send('theme=dark');
    expect(form.status).toBe(415);
  });

  it('a deactivated account cannot change anything', async () => {
    const eve = await createUser('eve@example.com', 'Eve Example');
    await sql('UPDATE users SET active = false WHERE id = $1', [eve.id]);
    expect((await patchMe(eve.cookie, { theme: 'dark' })).status).toBe(401);
  });

  it('the database refuses invalid preferences written directly', async () => {
    for (const [column, value] of [
      ['theme', 'neon'],
      ['time_zone', '+01:00'],
      ['time_zone', 'Europe/../etc'],
      ['time_zone', 'A'.repeat(65)],
    ]) {
      await expect(sql(`UPDATE users SET ${column} = $1 WHERE id = $2`, [value, ada.id]), `${column}=${value}`).rejects.toMatchObject({
        code: '23514',
        constraint: column === 'theme' ? 'users_theme_check' : 'users_time_zone_check',
      });
    }
  });
});

describe('staff: bulk mark as opened', () => {
  const bulk = (cookie, body) => request(ctx.app).post('/api/admin/submissions/read').set('Cookie', cookie).send(body);

  it('marks only unopened messages, keeps the first record and ignores unknown ids', async () => {
    const firstOpened = new Date('2026-12-01T09:00:00Z');
    const opened = await insertMessage({ readAt: firstOpened });
    const a = await insertMessage();
    const b = await insertMessage();
    const untouched = await insertMessage();

    const res = await bulk(adminCookie, { ids: [a, b.toUpperCase(), b, opened, MISSING_ID] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ updated: 2 });

    const { rows } = await sql('SELECT id, read_at, read_by FROM submissions WHERE id = ANY($1::uuid[])', [[opened, a, b, untouched]]);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[a].read_by).toBe('staff');
    expect(byId[b].read_by).toBe('staff');
    expect(byId[opened]).toMatchObject({ read_by: 'first-staff', read_at: firstOpened });
    expect(byId[untouched].read_at).toBeNull();

    expect((await bulk(adminCookie, { ids: [a, b] })).body).toEqual({ updated: 0 }); // repeating is harmless
  });

  it('accepts a full page of 100 ids and refuses more, none, or anything that is not an id', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => `00000000-0000-7000-8000-${String(i).padStart(12, '0')}`);
    expect((await bulk(adminCookie, { ids })).status).toBe(200);
    for (const body of [{ ids: [...ids, MISSING_ID.replace('0000-7', '0001-7')] }, { ids: [] }, { ids: ['nope'] }, { ids: 'x' }, {}, { ids: [MISSING_ID], extra: 1 }]) {
      const res = await bulk(adminCookie, body);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('is for staff only', async () => {
    expect((await request(ctx.app).post('/api/admin/submissions/read').send({ ids: [MISSING_ID] })).status).toBe(401);
    expect((await bulk(ada.cookie, { ids: [MISSING_ID] })).status).toBe(401);
    expect((await request(ctx.app).get('/api/admin/submissions/read').set('Cookie', adminCookie)).status).toBe(405);
  });
});

describe('staff: headline numbers', () => {
  it('counts registered users and the average time until a message is opened', async () => {
    await sql('TRUNCATE submissions');
    const stats = async () => (await request(ctx.app).get('/api/admin/stats?tz=UTC').set('Cookie', adminCookie)).body;
    expect(await stats()).toMatchObject({ total: 0, unread: 0, averageSecondsToRead: null });
    const { rows } = await sql('SELECT count(*)::int AS n FROM users');
    expect((await stats()).registeredUsers).toBe(rows[0].n);

    const at = new Date('2026-12-07T10:00:00Z');
    await insertMessage({ at, readAt: new Date(at.getTime() + 60_000) });
    await insertMessage({ at, readAt: new Date(at.getTime() + 180_000) });
    await insertMessage({ at });
    expect(await stats()).toMatchObject({ total: 3, unread: 1, averageSecondsToRead: 120 });
  });
});

describe('privacy and outages', () => {
  it('logs which preference fields changed, never their values or the person', () => {
    const updates = logLines.map((l) => JSON.parse(l)).filter((l) => l.msg === 'user profile updated');
    expect(updates[0]).toMatchObject({ userId: ada.id, fields: ['displayName', 'theme', 'timeZone'] });
    const text = logLines.join('');
    for (const secret of ['Ada King', 'Ada Lovelace', 'ada@example.com', 'eve@example.com', PASSWORD, ada.cookie.split('=')[1]]) {
      expect(text).not.toContain(secret);
    }
  });

  it('answers 503 on the new endpoints while the database is unreachable', async () => {
    const port = await freePort();
    const down = await buildRealApp({ url: `postgres://formflow_app:x@127.0.0.1:${port}/formflow`, connect: false });
    try {
      const token = 'A'.repeat(43);
      const profile = await request(down.app).patch('/api/auth/me').set('Cookie', `${USER_COOKIE}=${token}`).send({ theme: 'dark' });
      expect(profile.status).toBe(503);
      const opened = await request(down.app)
        .post('/api/admin/submissions/read')
        .set('Cookie', `${ADMIN_COOKIE}=${token}`)
        .send({ ids: [MISSING_ID] });
      expect(opened.status).toBe(503);
      expect((await request(down.app).post('/api/submissions').set('Cookie', `${USER_COOKIE}=${token}`).send(VALID)).status).toBe(503);
    } finally {
      await down.db.disconnect();
    }
  });
});
