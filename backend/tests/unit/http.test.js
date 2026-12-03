import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildAppWithFakeDb } from '../helpers/testApp.js';

describe('health endpoints (fake database)', () => {
  it('GET /api/health returns 200 ok when the database is up', async () => {
    const { app } = buildAppWithFakeDb({ dbUp: true });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up' } });
    expect(typeof res.body.uptime).toBe('number');
    expect(new Date(res.body.timestamp).toString()).not.toBe('Invalid Date');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('GET /api/health returns 503 degraded when the database is down', async () => {
    const { app } = buildAppWithFakeDb({ dbUp: false });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', checks: { database: 'down' } });
  });

  it('GET /api/health/live returns 200 even when the database is down', async () => {
    const { app } = buildAppWithFakeDb({ dbUp: false });
    const res = await request(app).get('/api/health/live');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

describe('GET /api/version', () => {
  it('returns release info from env vars', async () => {
    const { app } = buildAppWithFakeDb();
    const res = await request(app).get('/api/version');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      version: '9.9.9-test',
      commit: 'abc1234def',
      buildTime: '2026-12-03T10:00:00Z',
      environment: 'test',
    });
  });

  it('falls back to defaults when CI values are absent', async () => {
    const { app } = buildAppWithFakeDb({ env: { APP_VERSION: '', GIT_SHA: '', BUILD_TIME: '' } });
    const res = await request(app).get('/api/version');
    expect(res.body).toMatchObject({ version: '0.0.0-dev', commit: 'unknown', buildTime: 'unknown' });
  });
});

describe('routing errors', () => {
  it('returns 404 JSON envelope for unknown /api routes', async () => {
    const { app } = buildAppWithFakeDb();
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND' });
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it.each(['post', 'put', 'patch', 'delete'])('returns 405 with Allow header for %s on /api/health', async (m) => {
    const { app } = buildAppWithFakeDb();
    const res = await request(app)[m]('/api/health');
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET, HEAD');
    expect(res.body.error.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('returns 405 on /api/version and /api/health/live for POST', async () => {
    const { app } = buildAppWithFakeDb();
    for (const path of ['/api/version', '/api/health/live']) {
      const res = await request(app).post(path);
      expect(res.status).toBe(405);
    }
  });
});

describe('request id and headers', () => {
  it('generates an X-Request-Id when none is sent', async () => {
    const { app } = buildAppWithFakeDb();
    const res = await request(app).get('/api/version');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('propagates a safe incoming X-Request-Id', async () => {
    const { app } = buildAppWithFakeDb();
    const id = '0123456789abcdef0123456789abcdef';
    const res = await request(app).get('/api/version').set('X-Request-Id', id);
    expect(res.headers['x-request-id']).toBe(id);
  });

  it('replaces an unsafe incoming X-Request-Id', async () => {
    const { app } = buildAppWithFakeDb();
    const res = await request(app).get('/api/version').set('X-Request-Id', 'bad id with spaces <script>');
    expect(res.headers['x-request-id']).not.toContain('script');
  });

  it('does not advertise Express', async () => {
    const { app } = buildAppWithFakeDb();
    const res = await request(app).get('/api/version');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
