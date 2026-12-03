import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { VALID, buildRealApp, startMongo } from '../helpers/realApp.js';

let mongo;
let ctx;
const post = (body) => request(ctx.app).post('/api/submissions').set('Content-Type', 'application/json').send(body);
const collection = () => ctx.db.connection.db.collection('submissions');

beforeAll(async () => {
  mongo = await startMongo();
  ctx = await buildRealApp({ uri: mongo.getUri('formflow') });
});
afterAll(async () => {
  await ctx?.db.disconnect();
  await mongo?.stop();
});
beforeEach(async () => {
  await collection().deleteMany({});
});

describe('GET /api/health with a real database', () => {
  it('returns 200 ok and database up', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up' } });
  });
});

describe('POST /api/submissions: success', () => {
  it('returns 201 with Location and the public body, and stores normalised values', async () => {
    const res = await post({ name: '  John    Doe ', email: '  John@Example.COM ', message: `  ${VALID.message}  ` });

    expect(res.status).toBe(201);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'email', 'id', 'message', 'name']);
    expect(res.body).toMatchObject({ name: 'John Doe', email: 'john@example.com', message: VALID.message });
    expect(Types.ObjectId.isValid(res.body.id)).toBe(true);
    expect(res.headers.location).toBe(`/api/submissions/${res.body.id}`);
    expect(res.body.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(res.body).not.toHaveProperty('_id');
    expect(res.body).not.toHaveProperty('__v');

    const stored = await collection().findOne({ _id: new Types.ObjectId(res.body.id) });
    expect(stored).toMatchObject({ name: 'John Doe', email: 'john@example.com', message: VALID.message, schemaVersion: 1 });
    expect(stored.createdAt).toBeInstanceOf(Date);
    expect(stored.updatedAt).toBeInstanceOf(Date);
    expect(stored).not.toHaveProperty('__v');
    expect(Object.keys(stored).sort()).toEqual(
      ['_id', 'createdAt', 'email', 'message', 'name', 'schemaVersion', 'updatedAt'].sort(),
    );
  });

  it('accepts values exactly at the limits', async () => {
    const res = await post({
      name: 'Jo',
      email: `${'a'.repeat(242)}@example.com`, // 254 chars
      message: 'x'.repeat(2000),
    });
    expect(res.status).toBe(201);
  });

  it('accepts a charset parameter on the content type', async () => {
    const res = await request(ctx.app)
      .post('/api/submissions')
      .set('Content-Type', 'application/json; charset=utf-8')
      .send(JSON.stringify(VALID));
    expect(res.status).toBe(201);
  });
});

describe('POST /api/submissions: field validation', () => {
  const cases = [
    ['name', 'missing', undefined, 'Name is required'],
    ['name', 'empty', '', 'Name is required'],
    ['name', 'whitespace only', '    ', 'Name is required'],
    ['name', 'too short', 'J', 'Name must be at least 2 characters'],
    ['name', 'too long', 'n'.repeat(101), 'Name must be at most 100 characters'],
    ['name', 'wrong type', 42, 'Name must be a string'],
    ['email', 'missing', undefined, 'Email is required'],
    ['email', 'empty', '', 'Email is required'],
    ['email', 'whitespace only', '   ', 'Email is required'],
    ['email', 'invalid', 'not-an-email', 'Must be a valid email address'],
    ['email', 'invalid (no tld)', 'a@b', 'Must be a valid email address'],
    ['email', 'too long', `${'a'.repeat(243)}@example.com`, 'Email must be at most 254 characters'],
    ['email', 'wrong type', ['a@b.com'], 'Email must be a string'],
    ['message', 'missing', undefined, 'Message is required'],
    ['message', 'empty', '', 'Message is required'],
    ['message', 'whitespace only', '\n\t   ', 'Message is required'],
    ['message', 'too short', 'short', 'Message must be at least 10 characters'],
    ['message', 'too long', 'm'.repeat(2001), 'Message must be at most 2000 characters'],
    ['message', 'wrong type', true, 'Message must be a string'],
  ];

  it.each(cases)('%s %s returns 400 VALIDATION_ERROR', async (field, _label, value, expected) => {
    const body = { ...VALID };
    if (value === undefined) delete body[field];
    else body[field] = value;

    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toContainEqual({ field, message: expected });
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
    expect(await collection().countDocuments()).toBe(0);
  });

  it('reports every invalid field at once', async () => {
    const res = await post({ name: '', email: 'bad' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field).sort()).toEqual(['email', 'message', 'name']);
  });

  it('rejects unknown extra fields', async () => {
    const res = await post({ ...VALID, isAdmin: true });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ field: 'isAdmin', message: 'Unknown field' });
    expect(await collection().countDocuments()).toBe(0);
  });

  it.each([[[]], [[VALID]]])('rejects a JSON array body %j', async (body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/submissions: server side collection validator (defence in depth)', () => {
  it('rejects a direct insert that bypasses the application', async () => {
    const now = new Date();
    await expect(
      collection().insertOne({ name: 'X', email: 'bad', message: 'short', schemaVersion: 1, createdAt: now, updatedAt: now }),
    ).rejects.toMatchObject({ code: 121 });
    await expect(
      collection().insertOne({ ...VALID, schemaVersion: 1, createdAt: now, updatedAt: now, extra: 'nope' }),
    ).rejects.toMatchObject({ code: 121 });
  });
});
