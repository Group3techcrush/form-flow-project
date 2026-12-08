import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UUID_V7, VALID, buildRealApp, signInUser, startPostgres } from '../helpers/realApp.js';

let pg;
let ctx;
let sender; // { cookie, id }
const post = (body) =>
  request(ctx.app).post('/api/submissions').set('Cookie', sender.cookie).set('Content-Type', 'application/json').send(body);
const sql = (text, values) => ctx.db.pool.query(text, values);
const count = async () => (await sql('SELECT count(*)::int AS n FROM submissions')).rows[0].n;

beforeAll(async () => {
  pg = await startPostgres();
  ctx = await buildRealApp({ url: await pg.createDatabase('formflow') });
  sender = await signInUser(ctx.app);
});
afterAll(async () => {
  await ctx?.db.disconnect();
  await pg?.destroy();
});
beforeEach(async () => {
  await sql('TRUNCATE submissions');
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
    expect(res.body.id).toMatch(UUID_V7);
    expect(res.headers.location).toBe(`/api/submissions/${res.body.id}`);
    expect(res.body.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    const { rows } = await sql('SELECT * FROM submissions WHERE id = $1', [res.body.id]);
    expect(rows).toHaveLength(1);
    const [stored] = rows;
    expect(stored).toMatchObject({ name: 'John Doe', email: 'john@example.com', message: VALID.message, schema_version: 1 });
    expect(stored.created_at.toISOString()).toBe(res.body.createdAt);
    expect(stored.updated_at).toBeInstanceOf(Date);
    expect(stored).toMatchObject({ read_at: null, read_by: null, user_id: sender.id });
    expect(Object.keys(stored).sort()).toEqual(
      ['created_at', 'email', 'id', 'message', 'name', 'read_at', 'read_by', 'schema_version', 'updated_at', 'user_id'].sort(),
    );
  });

  it('gives each submission a new, time ordered id', async () => {
    const first = (await post(VALID)).body.id;
    const second = (await post(VALID)).body.id;
    expect(first).not.toBe(second);
    expect(first < second).toBe(true); // UUID version 7 sorts by creation time
  });

  it('accepts values exactly at the limits', async () => {
    const res = await post({
      name: 'Jo',
      email: `${'a'.repeat(242)}@example.com`, // 254 chars
      message: 'x'.repeat(2000),
    });
    expect(res.status).toBe(201);
  });

  it('counts lengths in Unicode characters, in the API and in the database alike', async () => {
    // zod and PostgreSQL's char_length both count characters: one emoji is one character.
    const res = await post({ ...VALID, name: '😀😀', message: '😀'.repeat(2000) });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('😀😀');
    const short = await post({ ...VALID, name: '😀' });
    expect(short.status).toBe(400);
    expect(short.body.error.details).toContainEqual({ field: 'name', message: 'Name must be at least 2 characters' });
    const long = await post({ ...VALID, message: '😀'.repeat(2001) });
    expect(long.body.error.details).toContainEqual({ field: 'message', message: 'Message must be at most 2000 characters' });
  });

  it('accepts a charset parameter on the content type', async () => {
    const res = await request(ctx.app)
      .post('/api/submissions')
      .set('Cookie', sender.cookie)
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
    expect(await count()).toBe(0);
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
    expect(await count()).toBe(0);
  });

  it.each([[[]], [[VALID]]])('rejects a JSON array body %j', async (body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('submissions table constraints (defence in depth)', () => {
  const insert = (row) =>
    sql('INSERT INTO submissions (name, email, message) VALUES ($1, $2, $3)', [row.name, row.email, row.message]);
  const CHECK_VIOLATION = { code: '23514' };

  it('accepts a valid row inserted directly, at the limits', async () => {
    await expect(insert({ name: 'Jo', email: `${'a'.repeat(242)}@example.com`, message: 'x'.repeat(2000) })).resolves.toBeTruthy();
    await expect(insert({ name: '😀😀', email: VALID.email, message: '😀'.repeat(2000) })).resolves.toBeTruthy();
  });

  it.each([
    ['name too short', { name: 'X' }],
    ['name too long', { name: 'n'.repeat(101) }],
    ['name not trimmed', { name: ' John Doe' }],
    ['email without @', { email: 'bad' }],
    ['email in upper case', { email: 'John@Example.com' }],
    ['email too long', { email: `${'a'.repeat(243)}@example.com` }],
    ['message too short', { message: 'short' }],
    ['message too long', { message: 'm'.repeat(2001) }],
    ['name too short (one emoji)', { name: '😀' }],
    ['message too long (2001 emoji)', { message: '😀'.repeat(2001) }],
  ])('rejects a direct insert with %s', async (_label, over) => {
    await expect(insert({ ...VALID, ...over })).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('rejects missing fields, unknown columns and half written read tracking', async () => {
    await expect(sql('INSERT INTO submissions (name, email) VALUES ($1, $2)', [VALID.name, VALID.email])).rejects.toMatchObject({ code: '23502' });
    await expect(sql('INSERT INTO submissions (name, email, message, extra) VALUES ($1, $2, $3, 1)', [VALID.name, VALID.email, VALID.message])).rejects.toMatchObject({ code: '42703' });
    await expect(
      sql('INSERT INTO submissions (name, email, message, read_at) VALUES ($1, $2, $3, now())', [VALID.name, VALID.email, VALID.message]),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      sql("INSERT INTO submissions (name, email, message, read_at, read_by) VALUES ($1, $2, $3, now(), '')", [VALID.name, VALID.email, VALID.message]),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    expect(await count()).toBe(0);
  });

  it('the list query is served by the created_at index', async () => {
    const client = await ctx.db.pool.connect(); // one connection, so the SET applies to the EXPLAIN
    try {
      await client.query('SET enable_seqscan = off');
      for (const order of ['DESC', 'ASC']) {
        const { rows } = await client.query(`EXPLAIN SELECT * FROM submissions ORDER BY created_at ${order}, id ${order} LIMIT 25`);
        expect(rows.map((r) => r['QUERY PLAN']).join('\n')).toMatch(/Index Scan( Backward)? using submissions_created_at_id_idx/);
      }
    } finally {
      await client.query('RESET enable_seqscan');
      client.release();
    }
  });
});
