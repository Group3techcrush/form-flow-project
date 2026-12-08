import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAdminAuthService } from '../../src/services/adminAuthService.js';
import { createUserAuthService } from '../../src/services/userAuthService.js';
import { UUID_V7, VALID, buildRealApp, startPostgres } from '../helpers/realApp.js';

const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'another strong passphrase 99';
const USER_COOKIE = 'ff_user_session';
const ADMIN_COOKIE = 'ff_admin_session';
const MISSING_ID = '00000000-0000-7000-8000-000000000000';

let server;
let url;
let ctx;
let adminAuth;

beforeAll(async () => {
  server = await startPostgres();
  url = await server.createDatabase('formflow_user_auth');
  ctx = await buildRealApp({ url });
  adminAuth = createAdminAuthService({ db: ctx.db, sessionTtlMs: ctx.config.admin.sessionTtlMs });
  await adminAuth.createUser('staff', PASSWORD);
});

afterAll(async () => {
  await ctx?.db.disconnect();
  await server?.destroy();
});

beforeEach(async () => {
  await ctx.db.pool.query('TRUNCATE submissions, user_sessions, users RESTART IDENTITY CASCADE');
});

const sql = (text, values) => ctx.db.pool.query(text, values);
const tokenHashOf = (cookie) => createHash('sha256').update(cookie.split('=')[1]).digest('hex');

function extractCookie(res, name = USER_COOKIE) {
  const header = res.headers['set-cookie']?.find((c) => c.startsWith(`${name}=`));
  return header ? header.split(';')[0] : undefined;
}

async function registerUser(overrides = {}, app = ctx.app) {
  return request(app)
    .post('/api/auth/register')
    .send({
      email: 'ada@example.com',
      displayName: 'Ada Lovelace',
      password: PASSWORD,
      ...overrides,
    });
}

async function signInUser(email = 'ada@example.com', password = PASSWORD, { app = ctx.app, ua = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0' } = {}) {
  const res = await request(app)
    .post('/api/auth/login')
    .set('User-Agent', ua)
    .send({ email, password });
  return { res, cookie: extractCookie(res, USER_COOKIE) };
}

describe('user registration', () => {
  it('registers a user with scrypt hash, role user, null emailVerifiedAt, and enumeration safe response', async () => {
    const res = await registerUser({ email: '  Ada@Example.COM ', displayName: '  Ada   Lovelace  ' });
    expect(res.status).toBe(202);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).toEqual({
      message: 'If this email is not already registered, your account has been created. You can now sign in.',
    });

    const { rows } = await sql('SELECT id, email, display_name, password_hash, role, active, email_verified_at FROM users');
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toMatch(UUID_V7);
    expect(rows[0].email).toBe('ada@example.com');
    expect(rows[0].display_name).toBe('Ada Lovelace');
    expect(rows[0].password_hash).toMatch(/^scrypt\$65536\$8\$2\$/);
    expect(rows[0].role).toBe('user');
    expect(rows[0].active).toBe(true);
    expect(rows[0].email_verified_at).toBeNull();
  });

  it('returns the exact same response on duplicate email without overwriting the account', async () => {
    const first = await registerUser();
    const [{ password_hash: hashBefore, id: idBefore }] = (await sql('SELECT id, password_hash FROM users')).rows;

    const second = await registerUser({ displayName: 'Impostor', password: NEW_PASSWORD });
    expect(second.status).toBe(first.status);
    expect(second.body).toEqual(first.body);
    expect(second.headers['set-cookie']).toBeUndefined();

    const { rows } = await sql('SELECT id, display_name, password_hash FROM users');
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(idBefore);
    expect(rows[0].display_name).toBe('Ada Lovelace');
    expect(rows[0].password_hash).toBe(hashBefore);
  });

  it('rejects weak, too short, too long, common passwords, and unknown fields with 400', async () => {
    const short = await registerUser({ password: 'short' });
    expect(short.status).toBe(400);
    expect(short.body.error.details[0].field).toBe('password');

    const common = await registerUser({ password: 'password1234' });
    expect(common.status).toBe(400);
    expect(common.body.error.details[0].message).toMatch(/common/i);

    const tooLong = await registerUser({ password: 'x'.repeat(129) });
    expect(tooLong.status).toBe(400);

    const extra = await registerUser({ role: 'admin' });
    expect(extra.status).toBe(400);
  });

  it('rate limits registration attempts with 429 RATE_LIMITED', async () => {
    const limited = await buildRealApp({ url, env: { REGISTER_RATE_LIMIT_MAX: '2' }, migrate: false });
    try {
      expect((await registerUser({ email: 'a@example.com' }, limited.app)).status).toBe(202);
      expect((await registerUser({ email: 'b@example.com' }, limited.app)).status).toBe(202);
      const blocked = await registerUser({ email: 'c@example.com' }, limited.app);
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      expect(blocked.headers['retry-after']).toBeDefined();
    } finally {
      await limited.db.disconnect();
    }
  });
});

describe('user sign in, cookies, session isolation, and CSRF', () => {
  beforeEach(async () => {
    await registerUser();
  });

  it('signs in, sets HttpOnly SameSite=Strict Path=/api cookie, rotates token, and cleans expired sessions', async () => {
    const { res, cookie } = await signInUser();
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('ada@example.com');
    expect(res.body.user.displayName).toBe('Ada Lovelace');
    expect(res.body.user.role).toBe('user');
    expect(res.body.user.emailVerifiedAt).toBeNull();
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.emailVerificationEnabled).toBe(false);

    const cookieHeader = res.headers['set-cookie'].find((c) => c.startsWith(`${USER_COOKIE}=`));
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Strict');
    expect(cookieHeader).toContain('Path=/api');
    expect(cookieHeader).not.toContain('Secure');

    const { rows: sessionRows } = await sql('SELECT token_hash FROM user_sessions WHERE token_hash = $1', [
      tokenHashOf(cookie),
    ]);
    expect(sessionRows).toHaveLength(1);

    const httpsRes = await request(ctx.app)
      .post('/api/auth/login')
      .set('X-Forwarded-Proto', 'https')
      .send({ email: 'ada@example.com', password: PASSWORD });
    const httpsCookieHeader = httpsRes.headers['set-cookie'].find((c) => c.startsWith(`${USER_COOKIE}=`));
    expect(httpsCookieHeader).toContain('Secure');
    expect(extractCookie(httpsRes)).not.toBe(cookie);

    // Expired sessions are cleaned up on sign in.
    const { rows: usersRows } = await sql('SELECT id FROM users');
    await sql(
      "INSERT INTO user_sessions (token_hash, user_id, user_agent_label, expires_at, last_seen_at) VALUES ($1, $2, 'Old', now() - interval '1 hour', now() - interval '2 hours')",
      ['f'.repeat(64), usersRows[0].id],
    );
    await signInUser();
    const expired = await sql('SELECT count(*)::int AS n FROM user_sessions WHERE token_hash = $1', ['f'.repeat(64)]);
    expect(expired.rows[0].n).toBe(0);
  });

  it('gives identical 401 INVALID_CREDENTIALS for unknown email, wrong password, and inactive user', async () => {
    const unknown = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: PASSWORD });
    const wrong = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'wrong password 123' });

    await sql("UPDATE users SET active = false WHERE email = 'ada@example.com'");
    const inactive = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: PASSWORD });

    for (const r of [unknown, wrong, inactive]) {
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(r.body.error.message).toBe('Incorrect email or password');
    }
  });

  it('rate limits failed user sign ins with 429 RATE_LIMITED', async () => {
    const limited = await buildRealApp({ url, env: { USER_LOGIN_RATE_LIMIT_MAX: '2' }, migrate: false });
    try {
      await request(limited.app).post('/api/auth/login').send({ email: 'ada@example.com', password: 'wrong-password-1' });
      await request(limited.app).post('/api/auth/login').send({ email: 'ada@example.com', password: 'wrong-password-2' });
      const blocked = await request(limited.app).post('/api/auth/login').send({ email: 'ada@example.com', password: PASSWORD });
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await limited.db.disconnect();
    }
  });

  it('isolates user and admin sessions strictly', async () => {
    const { cookie: userCookie } = await signInUser();
    const adminLogin = await request(ctx.app).post('/api/admin/session').send({ username: 'staff', password: PASSWORD });
    const adminCookie = extractCookie(adminLogin, ADMIN_COOKIE);

    expect(userCookie).toBeDefined();
    expect(adminCookie).toBeDefined();

    // User cookie rejected by every /api/admin route.
    for (const req of [
      request(ctx.app).get('/api/admin/session'),
      request(ctx.app).get('/api/admin/stats'),
      request(ctx.app).get('/api/admin/submissions'),
      request(ctx.app).get('/api/admin/submissions/export'),
      request(ctx.app).get(`/api/admin/submissions/${MISSING_ID}`),
      request(ctx.app).post(`/api/admin/submissions/${MISSING_ID}/read`).send({}),
    ]) {
      const res = await req.set('Cookie', userCookie);
      expect(res.status).toBe(401);
    }

    // Even if a user token is forged into ff_admin_session, admin rejects it.
    const forgedAdminCookie = userCookie.replace(`${USER_COOKIE}=`, `${ADMIN_COOKIE}=`);
    expect((await request(ctx.app).get('/api/admin/session').set('Cookie', forgedAdminCookie)).status).toBe(401);

    // Admin cookie rejected by user auth routes.
    for (const req of [
      request(ctx.app).get('/api/auth/me'),
      request(ctx.app).get('/api/auth/sessions'),
      request(ctx.app).post('/api/auth/password').send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD }),
      request(ctx.app).delete('/api/auth/sessions'),
      request(ctx.app).delete('/api/auth/account').send({ password: PASSWORD }),
    ]) {
      const res = await req.set('Cookie', adminCookie);
      expect(res.status).toBe(401);
    }
  });

  it('blocks cross-site requests and enforces JSON and HTTP methods', async () => {
    const { cookie } = await signInUser();

    const crossSiteSec = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set('Sec-Fetch-Site', 'cross-site');
    expect(crossSiteSec.status).toBe(403);
    expect(crossSiteSec.body.error.code).toBe('FORBIDDEN');

    const crossSiteOrigin = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example');
    expect(crossSiteOrigin.status).toBe(403);

    // Behind Nginx the Host header may lack the port the browser shows in Origin.
    // A browser's own Sec-Fetch-Site decides, so same origin requests still pass.
    const behindProxy = await request(ctx.app)
      .post('/api/auth/login')
      .set('Host', 'localhost')
      .set('Origin', 'http://localhost:8080')
      .set('Sec-Fetch-Site', 'same-origin')
      .send({ email: 'ada@example.com', password: PASSWORD });
    expect(behindProxy.status).toBe(200);

    // Without Sec-Fetch-Site (older browsers), Origin must match Host including the port.
    const oldBrowserSame = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set('Host', 'localhost:8080')
      .set('Origin', 'http://localhost:8080');
    expect(oldBrowserSame.status).toBe(204);
    const oldBrowserOther = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Host', 'localhost:8080')
      .set('Origin', 'http://localhost:9999');
    expect(oldBrowserOther.status).toBe(403);
    const forgedSameSite = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:8080')
      .set('Sec-Fetch-Site', 'same-site');
    expect(forgedSameSite.status).toBe(403);

    const formSubmit = await request(ctx.app)
      .post('/api/auth/login')
      .type('form')
      .send('email=ada@example.com&password=x');
    expect(formSubmit.status).toBe(415);

    const wrongMethod = await request(ctx.app).get('/api/auth/login');
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.allow).toBe('POST');
  });
});

describe('me, logout, password change, sessions management, and account deletion', () => {
  beforeEach(async () => {
    await registerUser();
  });

  it('signing in again ends the session the browser already held', async () => {
    const first = await signInUser();
    const second = await request(ctx.app)
      .post('/api/auth/login')
      .set('Cookie', first.cookie)
      .send({ email: 'ada@example.com', password: PASSWORD });
    expect(second.status).toBe(200);
    const secondCookie = extractCookie(second);
    expect(secondCookie).not.toBe(first.cookie);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', first.cookie)).status).toBe(401);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', secondCookie)).status).toBe(200);
    const { rows } = await sql('SELECT count(*)::int AS n FROM user_sessions');
    expect(rows[0].n).toBe(1);
  });

  it('returns current user on GET /api/auth/me and signs out cleanly', async () => {
    expect((await request(ctx.app).get('/api/auth/me')).status).toBe(401);

    const { cookie } = await signInUser();
    const me = await request(ctx.app).get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('ada@example.com');

    const out = await request(ctx.app).post('/api/auth/logout').set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect(out.headers['set-cookie'][0]).toContain(`${USER_COOKIE}=;`);

    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('rotates session and revokes all other sessions on password change, and rate limits attempts', async () => {
    const { cookie: firstCookie } = await signInUser();
    const { cookie: secondCookie } = await signInUser();

    const wrong = await request(ctx.app)
      .post('/api/auth/password')
      .set('Cookie', firstCookie)
      .send({ currentPassword: 'wrong current password', newPassword: NEW_PASSWORD });
    expect(wrong.status).toBe(401);

    const changed = await request(ctx.app)
      .post('/api/auth/password')
      .set('Cookie', firstCookie)
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(changed.status).toBe(200);
    const rotatedCookie = extractCookie(changed);
    expect(rotatedCookie).toBeDefined();
    expect(rotatedCookie).not.toBe(firstCookie);
    expect(rotatedCookie).not.toBe(secondCookie);

    // Old sessions are revoked; rotated session works.
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', firstCookie)).status).toBe(401);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', secondCookie)).status).toBe(401);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', rotatedCookie)).status).toBe(200);

    // Old password no longer signs in; new password does.
    expect((await signInUser('ada@example.com', PASSWORD)).res.status).toBe(401);
    expect((await signInUser('ada@example.com', NEW_PASSWORD)).res.status).toBe(200);

    // Rate limit on password change.
    const limited = await buildRealApp({ url, env: { PASSWORD_CHANGE_RATE_LIMIT_MAX: '2' }, migrate: false });
    try {
      const { cookie: c } = await signInUser('ada@example.com', NEW_PASSWORD, { app: limited.app });
      await request(limited.app)
        .post('/api/auth/password')
        .set('Cookie', c)
        .send({ currentPassword: 'wrong-password-1', newPassword: PASSWORD });
      await request(limited.app)
        .post('/api/auth/password')
        .set('Cookie', c)
        .send({ currentPassword: 'wrong-password-2', newPassword: PASSWORD });
      const blocked = await request(limited.app)
        .post('/api/auth/password')
        .set('Cookie', c)
        .send({ currentPassword: NEW_PASSWORD, newPassword: PASSWORD });
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await limited.db.disconnect();
    }
  });

  it('lists active sessions with coarse labels, revokes one session, blocks cross user revocation with 404, and signs out everywhere', async () => {
    await registerUser({ email: 'grace@example.com', displayName: 'Grace Hopper' });
    const { cookie: ada1 } = await signInUser('ada@example.com', PASSWORD, {
      ua: 'Mozilla/5.0 (Windows NT 10.0) Firefox/132.0',
    });
    const { cookie: ada2 } = await signInUser('ada@example.com', PASSWORD, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
    });
    const { cookie: graceCookie } = await signInUser('grace@example.com', PASSWORD);

    const list = await request(ctx.app).get('/api/auth/sessions').set('Cookie', ada1);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(2);
    for (const s of list.body.items) {
      expect(s.tokenHash).toBeUndefined();
      expect(s.id).toMatch(UUID_V7);
    }
    const current = list.body.items.find((s) => s.current);
    const other = list.body.items.find((s) => !s.current);
    expect(current.userAgentLabel).toBe('Firefox on Windows');
    expect(other.userAgentLabel).toBe('Safari on iOS');

    // Grace cannot revoke Ada's session (404, never 403).
    const crossUser = await request(ctx.app).delete(`/api/auth/sessions/${other.id}`).set('Cookie', graceCookie);
    expect(crossUser.status).toBe(404);
    expect((await request(ctx.app).delete('/api/auth/sessions/not-a-uuid').set('Cookie', ada1)).status).toBe(404);

    // Ada revokes her other session.
    const revoked = await request(ctx.app).delete(`/api/auth/sessions/${other.id}`).set('Cookie', ada1);
    expect(revoked.status).toBe(204);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', ada2)).status).toBe(401);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', ada1)).status).toBe(200);

    // Sign out everywhere removes remaining sessions.
    const { cookie: ada3 } = await signInUser('ada@example.com', PASSWORD);
    const allOut = await request(ctx.app).delete('/api/auth/sessions').set('Cookie', ada1);
    expect(allOut.status).toBe(204);
    expect(allOut.headers['set-cookie'][0]).toContain(`${USER_COOKIE}=;`);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', ada1)).status).toBe(401);
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', ada3)).status).toBe(401);
  });

  it('requires current password to delete account and leaves submissions with user_id NULL', async () => {
    const { cookie } = await signInUser();
    const { rows: [user] } = await sql("SELECT id FROM users WHERE email = 'ada@example.com'");
    const { rows: [sub] } = await sql(
      'INSERT INTO submissions (name, email, message, user_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [VALID.name, 'ada@example.com', VALID.message, user.id],
    );

    const wrong = await request(ctx.app)
      .delete('/api/auth/account')
      .set('Cookie', cookie)
      .send({ password: 'wrong password' });
    expect(wrong.status).toBe(401);

    const deleted = await request(ctx.app)
      .delete('/api/auth/account')
      .set('Cookie', cookie)
      .send({ password: PASSWORD });
    expect(deleted.status).toBe(204);
    expect(deleted.headers['set-cookie'][0]).toContain(`${USER_COOKIE}=;`);

    expect((await sql('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(0);
    expect((await sql('SELECT count(*)::int AS n FROM user_sessions')).rows[0].n).toBe(0);
    const afterSub = await sql('SELECT user_id FROM submissions WHERE id = $1', [sub.id]);
    expect(afterSub.rows[0].user_id).toBeNull();
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
});

describe('resilience and log privacy for user auth', () => {
  it('returns fast 503 SERVICE_UNAVAILABLE when database is down', async () => {
    const outagePg = await startPostgres();
    const outageUrl = await outagePg.createDatabase('formflow_auth_down');
    const outageApp = await buildRealApp({ url: outageUrl });
    try {
      await outagePg.stop();
      const started = Date.now();
      const reg = await request(outageApp.app).post('/api/auth/register').send({
        email: 'ada@example.com',
        displayName: 'Ada Lovelace',
        password: PASSWORD,
      });
      expect(Date.now() - started).toBeLessThan(3000);
      expect(reg.status).toBe(503);
      expect(reg.body.error.code).toBe('SERVICE_UNAVAILABLE');

      const login = await request(outageApp.app).post('/api/auth/login').send({
        email: 'ada@example.com',
        password: PASSWORD,
      });
      expect(login.status).toBe(503);
      expect(login.body.error.code).toBe('SERVICE_UNAVAILABLE');
    } finally {
      await outageApp.db.disconnect();
      await outagePg.destroy();
    }
  });

  it('never writes email, displayName, password, or session token to logs', async () => {
    const lines = [];
    const destination = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString('utf8'));
        cb();
      },
    });
    const logged = await buildRealApp({ url, migrate: false, logDestination: destination });
    try {
      const secretEmail = 'secret.person@example.com';
      const secretName = 'Secret Person Name';
      const secretPass = 'very-secret-passphrase-1';
      const nextPass = 'another-secret-passphrase-2';

      await registerUser({ email: secretEmail, displayName: secretName, password: secretPass }, logged.app);
      await signInUser(secretEmail, 'wrong-guess-passphrase', { app: logged.app });
      const { cookie } = await signInUser(secretEmail, secretPass, { app: logged.app });
      const token = cookie.split('=')[1];
      await request(logged.app)
        .post('/api/auth/password')
        .set('Cookie', cookie)
        .send({ currentPassword: secretPass, newPassword: nextPass });
      const { cookie: fresh } = await signInUser(secretEmail, nextPass, { app: logged.app });
      await request(logged.app)
        .delete('/api/auth/account')
        .set('Cookie', fresh)
        .send({ password: nextPass });

      // Also check service-level resolve for touched/expired session without logging token.
      const svc = createUserAuthService({ db: logged.db, sessionTtlMs: 3_600_000 });
      expect(await svc.resolve(token)).toBeNull();

      const combined = lines.join('\n');
      for (const sensitive of [secretEmail, secretName, secretPass, nextPass, token, 'wrong-guess-passphrase']) {
        expect(combined).not.toContain(sensitive);
      }
    } finally {
      await logged.db.disconnect();
    }
  });
});
