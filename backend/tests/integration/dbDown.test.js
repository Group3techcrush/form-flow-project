import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { freePort } from '../helpers/postgres.js';
import { VALID, buildRealApp, signInUser, startPostgres } from '../helpers/realApp.js';

const SECRET = 'S3cretPassw0rd';
// Sending needs a user session, so even a well formed but unknown token makes the API ask the database.
const UNCHECKED_COOKIE = `ff_user_session=${'A'.repeat(43)}`;
const post = (app, cookie = UNCHECKED_COOKIE) =>
  request(app).post('/api/submissions').set('Cookie', cookie).set('Content-Type', 'application/json').send(VALID);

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
      url: `postgres://formflow_app:${SECRET}@127.0.0.1:${port}/formflow`,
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
      for (const needle of ['stack', 'postgres://', SECRET, 'ECONNREFUSED']) expect(r.text).not.toContain(needle);
    }
  });
});

describe('database starts after the API (startup retry)', () => {
  it('connects automatically once PostgreSQL appears', async () => {
    const port = await freePort();
    // The database is created by the server's initdb (database "postgres"), as the Docker image does for DB_NAME.
    const { app, db } = await buildRealApp({ url: `postgres://postgres:test-only-superuser@127.0.0.1:${port}/postgres`, connect: false });
    cleanup.push(() => db.disconnect());
    const connecting = db.connectWithRetry();

    expect((await request(app).get('/api/health')).status).toBe(503);

    const pg = await startPostgres({ port });
    cleanup.push(() => pg.destroy());
    expect(await connecting).toBe(true);
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

describe('database outage after startup', () => {
  it('reports 503 during the outage, answers POST within 3 s, and recovers afterwards', async () => {
    const pg = await startPostgres();
    cleanup.push(() => pg.destroy());
    const { app, db } = await buildRealApp({ url: await pg.createDatabase('formflow') });
    cleanup.push(() => db.disconnect());

    const { cookie } = await signInUser(app);
    expect((await post(app, cookie)).status).toBe(201);

    await pg.stop();

    expect((await request(app).get('/api/health')).status).toBe(503);
    const started = Date.now();
    const down = await post(app, cookie);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('SERVICE_UNAVAILABLE');

    await pg.start(); // same port and data, as when a container restarts
    const recovered = await waitFor(async () => (await request(app).get('/api/health')).status === 200);
    expect(recovered).toBe(true);
    expect((await post(app, cookie)).status).toBe(201);
  });
});
