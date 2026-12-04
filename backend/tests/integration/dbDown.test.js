import { createServer } from 'node:net';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { VALID, buildRealApp, startMongo } from '../helpers/realApp.js';

const SECRET = 'S3cretPassw0rd';
const post = (app) => request(app).post('/api/submissions').set('Content-Type', 'application/json').send(VALID);

async function freePort() {
  return new Promise((resolve) => {
    const srv = createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitFor(fn, timeoutMs = 15000, stepMs = 100) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return false;
}

const cleanup = [];
afterAll(async () => {
  for (const fn of cleanup.reverse()) await fn().catch(() => {});
});

describe('database never reachable', () => {
  it('health is 503 degraded, live is 200, POST fails fast with 503 and leaks nothing', async () => {
    const port = await freePort();
    const { app, db } = await buildRealApp({
      uri: `mongodb://formflow_app:${SECRET}@127.0.0.1:${port}/formflow?authSource=formflow`,
      connect: false,
    });
    cleanup.push(() => db.disconnect());
    db.connectWithRetry(); // keeps retrying in the background, as server.js does

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(503);
    expect(health.body).toMatchObject({ status: 'degraded', checks: { database: 'down' } });
    expect((await request(app).get('/api/health/live')).status).toBe(200);

    const started = Date.now();
    const res = await post(app);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(res.headers['retry-after']).toBe('5');
    for (const r of [res, health]) {
      for (const needle of ['stack', 'mongodb://', SECRET]) expect(r.text).not.toContain(needle);
    }
  });
});

describe('database starts after the API (startup retry)', () => {
  it('connects automatically once MongoDB appears', async () => {
    const port = await freePort();
    const { app, db } = await buildRealApp({ uri: `mongodb://127.0.0.1:${port}/formflow`, connect: false });
    cleanup.push(() => db.disconnect());
    const connecting = db.connectWithRetry();

    expect((await request(app).get('/api/health')).status).toBe(503);

    const mongo = await startMongo({ instance: { port } });
    cleanup.push(() => mongo.stop());
    await connecting;
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

describe('database outage after startup', () => {
  it('reports 503 during the outage, answers POST within 3 s, and recovers afterwards', async () => {
    const mongo = await startMongo();
    cleanup.push(() => mongo.stop());
    const { app, db } = await buildRealApp({ uri: mongo.getUri('formflow') });
    cleanup.push(() => db.disconnect());

    expect((await post(app)).status).toBe(201);

    await mongo.stop({ doCleanup: false });

    expect((await request(app).get('/api/health')).status).toBe(503);
    const started = Date.now();
    const down = await post(app);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('SERVICE_UNAVAILABLE');

    await mongo.start(true); // same port, as when a container restarts
    const recovered = await waitFor(async () => (await request(app).get('/api/health')).status === 200);
    expect(recovered).toBe(true);
    expect((await post(app)).status).toBe(201);
  });
});
