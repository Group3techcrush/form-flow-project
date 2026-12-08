import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildAppWithFakeDb } from '../helpers/testApp.js';
import { VALID, buildRealApp, signInUser, startPostgres } from '../helpers/realApp.js';

let pg;
let url;
let ctx;
const logLines = [];
const logSink = new Writable({
  write(chunk, _enc, cb) {
    logLines.push(chunk.toString());
    cb();
  },
});
let sender; // a signed in user: only they may send messages
const post = (app, body, cookie = sender.cookie) =>
  request(app).post('/api/submissions').set('Cookie', cookie).set('Content-Type', 'application/json').send(body);
const count = async () => (await ctx.db.pool.query('SELECT count(*)::int AS n FROM submissions')).rows[0].n;

beforeAll(async () => {
  pg = await startPostgres();
  url = await pg.createDatabase('formflow');
  ctx = await buildRealApp({ url, logDestination: logSink });
  sender = await signInUser(ctx.app);
});
afterAll(async () => {
  await ctx?.db.disconnect();
  await pg?.destroy();
});
beforeEach(async () => {
  await ctx.db.pool.query('TRUNCATE submissions');
});

describe('operator injection', () => {
  it.each([
    ['email as operator object', { ...VALID, email: { $gt: '' } }, 'email'],
    ['name as $ne', { ...VALID, name: { $ne: null } }, 'name'],
    ['message as $regex', { ...VALID, message: { $regex: '.*' } }, 'message'],
    ['top level $where', { ...VALID, $where: 'sleep(1000)' }, '$where'],
    ['__proto__ key', JSON.parse(`{"name":"John Doe","email":"john@example.com","message":"0123456789ab","__proto__":{"isAdmin":true}}`), '__proto__'],
    ['constructor key', { ...VALID, constructor: { prototype: { x: 1 } } }, 'constructor'],
  ])('rejects %s with 400 and stores nothing', async (_label, body, field) => {
    const res = await post(ctx.app, JSON.stringify(body));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
    expect(await count()).toBe(0);
  });

  it('stores a string that merely looks like an operator as plain text', async () => {
    const res = await post(ctx.app, { ...VALID, name: '$gt Eve' });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('$gt Eve');
  });
});

describe('request parsing limits', () => {
  it('returns 400 INVALID_JSON for malformed JSON', async () => {
    const res = await post(ctx.app, '{"name": "John", ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('returns 400 INVALID_JSON for a top level JSON primitive (strict parser)', async () => {
    const res = await post(ctx.app, '"just a string"');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it.each([
    ['text/plain', 'hello'],
    ['application/x-www-form-urlencoded', 'name=John'],
    ['multipart/form-data; boundary=x', '--x--'],
  ])('returns 415 for Content-Type %s', async (type, body) => {
    const res = await request(ctx.app).post('/api/submissions').set('Cookie', sender.cookie).set('Content-Type', type).send(body);
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('returns 415 when there is no body and no Content-Type', async () => {
    const res = await request(ctx.app).post('/api/submissions').set('Cookie', sender.cookie);
    expect(res.status).toBe(415);
  });

  it('returns 415 for an unsupported charset', async () => {
    const res = await request(ctx.app)
      .post('/api/submissions')
      .set('Cookie', sender.cookie)
      .set('Content-Type', 'application/json; charset=latin1')
      .send(JSON.stringify(VALID));
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('returns 413 PAYLOAD_TOO_LARGE for bodies over 16 kB', async () => {
    const res = await post(ctx.app, { ...VALID, message: 'x'.repeat(17 * 1024) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(await count()).toBe(0);
  });

  it('returns 405 with Allow: POST for GET /api/submissions (no list endpoint)', async () => {
    const res = await request(ctx.app).get('/api/submissions');
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('POST');
  });

  it('returns 405 for any method on /api/submissions/:id (no read endpoint)', async () => {
    const res = await request(ctx.app).get('/api/submissions/6b11e72b461c658eca0ea2fc');
    expect(res.status).toBe(405);
    expect(res.body.error.code).toBe('METHOD_NOT_ALLOWED');
  });
});

describe('security headers', () => {
  it('sets helmet headers and no CORS headers outside development', async () => {
    const res = await request(ctx.app).get('/api/version').set('Origin', 'http://evil.example');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('enables CORS in development for allowlisted origins only', async () => {
    const { app } = buildAppWithFakeDb({ env: { NODE_ENV: 'development', CORS_ORIGINS: 'http://localhost:5173' } });
    const ok = await request(app).options('/api/submissions').set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const bad = await request(app).get('/api/version').set('Origin', 'http://evil.example');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('rate limiting', () => {
  it('returns 429 RATE_LIMITED with Retry-After after the threshold', async () => {
    const limited = await buildRealApp({ url, env: { RATE_LIMIT_MAX: '3' }, migrate: false });
    try {
      for (let i = 0; i < 3; i += 1) {
        const ok = await post(limited.app, VALID);
        expect(ok.status).toBe(201);
        expect(ok.headers.ratelimit).toBeDefined();
      }
      const res = await post(limited.app, VALID);
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      // Other routes are not limited.
      expect((await request(limited.app).get('/api/health')).status).toBe(200);
    } finally {
      await limited.db.disconnect();
    }
  });

  it('keys clients by X-Forwarded-For from the trusted proxy', async () => {
    const limited = await buildRealApp({ url, env: { RATE_LIMIT_MAX: '1' }, migrate: false });
    try {
      const a1 = await post(limited.app, VALID).set('X-Forwarded-For', '203.0.113.1');
      const a2 = await post(limited.app, VALID).set('X-Forwarded-For', '203.0.113.1');
      const b1 = await post(limited.app, VALID).set('X-Forwarded-For', '203.0.113.2');
      expect([a1.status, a2.status, b1.status]).toEqual([201, 429, 201]);
    } finally {
      await limited.db.disconnect();
    }
  });
});

describe('no leakage in responses or logs', () => {
  const SECRET = 'S3cretPassw0rd';

  it('unexpected errors return a generic 500 without stack, URI or password', async () => {
    const boom = new Error(`connect failed postgres://formflow_app:${SECRET}@postgres:5432 at /app/src/x.js:1`);
    // A fake session lookup that finds an active account, so the request reaches the insert.
    const at = new Date();
    const found = {
      session: { id: 's1', expiresAt: new Date(at.getTime() + 3_600_000), lastSeenAt: at },
      user: { id: 'u1', email: 'u@example.com', displayName: 'U One', role: 'user', active: true, theme: 'system', timeZone: 'UTC', createdAt: at },
    };
    const chain = { from: () => chain, innerJoin: () => chain, where: () => chain, limit: async () => [found] };
    const { app } = buildAppWithFakeDb({
      extra: {
        db: {
          select: () => chain,
          insert() {
            throw boom;
          },
        },
      },
    });
    const res = await post(app, VALID, `ff_user_session=${'A'.repeat(43)}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred', requestId: res.headers['x-request-id'] },
    });
    for (const needle of ['stack', 'postgres://', SECRET, '/app/src']) expect(res.text).not.toContain(needle);
  });

  it('never logs the message body, the email address or the name', async () => {
    logLines.length = 0;
    const unique = { name: 'Zed Loggington', email: 'zed.logs@example.org', message: 'Top secret message body 42' };
    const res = await post(ctx.app, unique).set('Authorization', 'Bearer abc.def').set('Cookie', `${sender.cookie}; sid=xyz`);
    expect(res.status).toBe(201);
    await post(ctx.app, { ...unique, email: 'not-valid' });
    const all = logLines.join('\n');
    expect(all).toContain('submission stored');
    for (const needle of [unique.name, unique.email, unique.message, 'not-valid', 'Bearer abc.def', 'sid=xyz', sender.cookie.split('=')[1]]) {
      expect(all).not.toContain(needle);
    }
  });

  it('logs a failed query by SQLSTATE and constraint only, never its values or the failing row', async () => {
    // A real database error: a unique index this test adds, hit by the second identical submission.
    // Drizzle puts the name, email and message in the error (params); PostgreSQL repeats the key in `detail`.
    await ctx.db.pool.query('CREATE UNIQUE INDEX hardening_email_once ON submissions (email)');
    try {
      const unique = { name: 'Quinn Duplicate', email: 'quinn.dup@example.org', message: 'A message that will be sent twice' };
      expect((await post(ctx.app, unique)).status).toBe(201);
      logLines.length = 0;
      const res = await post(ctx.app, unique);
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('INTERNAL_ERROR');
      const all = logLines.join('\n');
      expect(all).toContain('"code":"23505"');
      expect(all).toContain('"constraint":"hardening_email_once"');
      for (const needle of [unique.name, unique.email, unique.message, 'Failed query', 'params', 'Key (email)']) {
        expect(res.text).not.toContain(needle);
        expect(all).not.toContain(needle);
      }
    } finally {
      await ctx.db.pool.query('DROP INDEX hardening_email_once');
    }
  });
});
