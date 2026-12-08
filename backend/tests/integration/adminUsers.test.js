import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminAuthService } from '../../src/services/adminAuthService.js';
import { UUID_V7, VALID, buildRealApp, signInUser, startPostgres } from '../helpers/realApp.js';

// Staff manage end user accounts: create, read, update, set a password, delete (DECISIONS D-68).

const STAFF_PASSWORD = 'correct horse battery staple';
const FIRST_PASSWORD = 'first password for nadia 7';
const NEW_PASSWORD = 'a brand new password 2026';
const MISSING_ID = '00000000-0000-7000-8000-000000000000';

let server;
let ctx;
let staff;
const logLines = [];
const sql = (text, values) => ctx.db.pool.query(text, values);
const api = (method, path) => request(ctx.app)[method](`/api/admin${path}`).set('Cookie', staff);
const login = (email, password) => request(ctx.app).post('/api/auth/login').send({ email, password });

beforeAll(async () => {
  server = await startPostgres();
  const destination = new Writable({
    write(chunk, _enc, done) {
      logLines.push(chunk.toString());
      done();
    },
  });
  ctx = await buildRealApp({ url: await server.createDatabase('formflow_admin_users'), logDestination: destination });
  await createAdminAuthService({ db: ctx.db, sessionTtlMs: 3_600_000 }).createUser('staff', STAFF_PASSWORD);
  const res = await request(ctx.app).post('/api/admin/session').send({ username: 'staff', password: STAFF_PASSWORD });
  staff = res.headers['set-cookie'].find((c) => c.startsWith('ff_admin_session=')).split(';')[0];
});
afterAll(async () => {
  await ctx?.db.disconnect();
  await server?.destroy();
});

describe('create', () => {
  it('creates an account that can sign in, normalising the fields, and records it in the activity feed', async () => {
    const res = await api('post', '/users').send({ email: '  Nadia@Example.COM ', displayName: '  Nadia   Ali ', password: FIRST_PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body.item).toMatchObject({ email: 'nadia@example.com', displayName: 'Nadia Ali', role: 'user', active: true, submissionCount: 0 });
    expect(res.body.item.id).toMatch(UUID_V7);
    expect(res.headers.location).toBe(`/api/admin/users/${res.body.item.id}`);
    expect(res.body.item).not.toHaveProperty('passwordHash');
    expect((await login('nadia@example.com', FIRST_PASSWORD)).status).toBe(200);
    const { rows } = await sql('SELECT type FROM user_events WHERE user_id = $1', [res.body.item.id]);
    expect(rows.map((r) => r.type)).toContain('account_created');
  });

  it('can create an account that starts deactivated', async () => {
    const res = await api('post', '/users').send({ email: 'later@example.com', displayName: 'Later', password: FIRST_PASSWORD, active: false });
    expect(res.status).toBe(201);
    expect(res.body.item.active).toBe(false);
    expect((await login('later@example.com', FIRST_PASSWORD)).status).toBe(401);
  });

  it('answers 409 with a field error for an email that is taken, in any letter case', async () => {
    const res = await api('post', '/users').send({ email: 'NADIA@example.com', displayName: 'Other', password: FIRST_PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'CONFLICT', details: [{ field: 'email' }] });
  });

  it.each([
    ['a weak password', { email: 'w@example.com', displayName: 'Weak', password: 'short' }, 'password'],
    ['a bad email', { email: 'nope', displayName: 'Bad', password: FIRST_PASSWORD }, 'email'],
    ['a role', { email: 'r@example.com', displayName: 'Role', password: FIRST_PASSWORD, role: 'admin' }, 'role'],
    ['a password hash', { email: 'h@example.com', displayName: 'Hash', password: FIRST_PASSWORD, passwordHash: 'x' }, 'passwordHash'],
  ])('refuses %s with 400', async (_label, body, field) => {
    const res = await api('post', '/users').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });
});

describe('update', () => {
  let id;
  beforeAll(async () => {
    id = (await api('post', '/users').send({ email: 'edit@example.com', displayName: 'Edit Me', password: FIRST_PASSWORD })).body.item.id;
  });

  it('changes the display name and email, and clears email verification when the address changes', async () => {
    await sql('UPDATE users SET email_verified_at = now() WHERE id = $1', [id]);
    const name = await api('patch', `/users/${id}`).send({ displayName: 'Edited  Name' });
    expect(name.status).toBe(200);
    expect(name.body.item.displayName).toBe('Edited Name');
    expect(name.body.item.emailVerifiedAt).not.toBeNull();

    const email = await api('patch', `/users/${id}`).send({ email: 'Edited@Example.com' });
    expect(email.body.item).toMatchObject({ email: 'edited@example.com', emailVerifiedAt: null });
    expect((await login('edited@example.com', FIRST_PASSWORD)).status).toBe(200);
  });

  it('deactivating through an update ends every session', async () => {
    const cookie = (await login('edited@example.com', FIRST_PASSWORD)).headers['set-cookie'][0].split(';')[0];
    const off = await api('patch', `/users/${id}`).send({ active: false });
    expect(off.body.item).toMatchObject({ active: false, activeSessions: 0 });
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    expect((await api('patch', `/users/${id}`).send({ active: true })).body.item.active).toBe(true);
  });

  it('refuses a taken email (409), an empty change, a role and unknown ids', async () => {
    expect((await api('patch', `/users/${id}`).send({ email: 'nadia@example.com' })).status).toBe(409);
    expect((await api('patch', `/users/${id}`).send({})).status).toBe(400);
    expect((await api('patch', `/users/${id}`).send({ role: 'admin' })).status).toBe(400);
    expect((await api('patch', `/users/${id}`).send({ password: NEW_PASSWORD })).status).toBe(400);
    expect((await api('patch', `/users/${MISSING_ID}`).send({ displayName: 'Ghost' })).status).toBe(404);
    expect((await api('patch', '/users/nope').send({ displayName: 'Ghost' })).status).toBe(404);
  });
});

describe('set a new password', () => {
  it('replaces the password, ends every session and shows in the activity feed', async () => {
    const created = await api('post', '/users').send({ email: 'lost@example.com', displayName: 'Lost Key', password: FIRST_PASSWORD });
    const id = created.body.item.id;
    const session = await login('lost@example.com', FIRST_PASSWORD);
    const cookie = session.headers['set-cookie'][0].split(';')[0];

    const res = await api('post', `/users/${id}/password`).send({ password: NEW_PASSWORD });
    expect(res.status).toBe(204);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    expect((await login('lost@example.com', FIRST_PASSWORD)).status).toBe(401);
    expect((await login('lost@example.com', NEW_PASSWORD)).status).toBe(200);
    const { rows } = await sql("SELECT count(*)::int AS n FROM user_events WHERE user_id = $1 AND type = 'password_changed'", [id]);
    expect(rows[0].n).toBe(1);

    expect((await api('post', `/users/${id}/password`).send({ password: 'weak' })).status).toBe(400);
    expect((await api('post', `/users/${MISSING_ID}/password`).send({ password: NEW_PASSWORD })).status).toBe(404);
    expect((await api('get', `/users/${id}/password`)).status).toBe(405);
  });
});

describe('delete', () => {
  it('deletes the account, its sessions and events, and keeps its messages for staff without the link', async () => {
    const { cookie, id } = await signInUser(ctx.app, { email: 'gone@example.com', displayName: 'Gone Soon' });
    const sent = await request(ctx.app).post('/api/submissions').set('Cookie', cookie).send(VALID);
    expect(sent.status).toBe(201);

    const res = await api('delete', `/users/${id}`);
    expect(res.status).toBe(204);
    expect((await api('get', `/users/${id}`)).status).toBe(404);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    for (const table of ['user_sessions', 'user_events']) {
      const { rows } = await sql(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [id]);
      expect(rows[0].n, table).toBe(0);
    }
    const { rows } = await sql('SELECT user_id FROM submissions WHERE id = $1', [sent.body.id]);
    expect(rows).toEqual([{ user_id: null }]);

    expect((await api('delete', `/users/${id}`)).status).toBe(404); // already gone
  });
});

describe('access', () => {
  it('needs a staff session: users and visitors get 401, and cross site requests 403', async () => {
    const { cookie } = await signInUser(ctx.app, { email: 'plain@example.com', displayName: 'Plain User' });
    const body = { email: 'x@example.com', displayName: 'X Person', password: FIRST_PASSWORD };
    expect((await request(ctx.app).post('/api/admin/users').send(body)).status).toBe(401);
    expect((await request(ctx.app).post('/api/admin/users').set('Cookie', cookie).send(body)).status).toBe(401);
    expect((await request(ctx.app).delete(`/api/admin/users/${MISSING_ID}`).set('Cookie', cookie)).status).toBe(401);
    expect((await api('post', '/users').set('Sec-Fetch-Site', 'cross-site').send(body)).status).toBe(403);
    expect((await api('delete', `/users/${MISSING_ID}`).set('Sec-Fetch-Site', 'cross-site')).status).toBe(403);
    expect((await api('put', `/users/${MISSING_ID}`).send({})).status).toBe(405);
  });

  it('logs each change with the action and ids only, never names, emails or passwords', () => {
    const changes = logLines.map((l) => JSON.parse(l)).filter((l) => l.msg === 'admin changed a user account');
    expect(new Set(changes.map((l) => l.action))).toEqual(
      new Set(['user.create', 'user.update', 'user.password_reset', 'user.delete']),
    );
    expect(changes.find((l) => l.action === 'user.update').fields).toBeDefined();
    const text = logLines.join('');
    for (const secret of [FIRST_PASSWORD, NEW_PASSWORD, 'nadia@example.com', 'Nadia Ali', 'Edited Name', 'gone@example.com']) {
      expect(text).not.toContain(secret);
    }
  });
});
