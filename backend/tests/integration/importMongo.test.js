import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeExtendedJson, legacyUuid, parseExport } from '../../scripts/lib/mongoExport.js';
import { hashPassword } from '../../src/auth/password.js';
import { UUID_V7, buildRealApp, startPostgres } from '../helpers/realApp.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/import-mongo-export.js', import.meta.url));
const PASSWORD = 'the original mongo era password';

// Canonical Extended JSON, exactly as mongosh EJSON.stringify(..., { relaxed: false }) writes it.
const date = (iso) => ({ $date: { $numberLong: String(Date.parse(iso)) } });
const message = (oid, over = {}) => ({
  _id: { $oid: oid },
  name: 'Amina Bello',
  email: 'amina@example.com',
  message: 'Hello FormFlow, I would like a product demo.',
  schemaVersion: { $numberInt: '1' },
  createdAt: date('2026-12-04T09:52:40.820Z'),
  updatedAt: date('2026-12-04T09:52:40.820Z'),
  ...over,
});

let server;
let ctx;
let exportJson;

async function runImport(input, args = []) {
  const child = spawn(process.execPath, [SCRIPT, ...args], {
    env: { PATH: process.env.PATH, NODE_ENV: 'production', DATABASE_URL: ctx.config.database.connectionString },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  child.stdin.end(input);
  const [code] = await once(child, 'exit');
  return { code, out, err };
}
const count = async (table) => (await ctx.db.pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

beforeAll(async () => {
  server = await startPostgres();
  ctx = await buildRealApp({ url: await server.createDatabase('formflow_import') });
  const passwordHash = await hashPassword(PASSWORD, { N: 2 ** 10, r: 8, p: 1 });
  exportJson = JSON.stringify({
    submissions: [
      message('6b1188f37a2a1b5c9d0e1f20'),
      message('6b1188f37a2a1b5c9d0e1f21', {
        name: 'John Doe',
        email: 'john@example.com',
        createdAt: date('2026-12-05T10:00:00.000Z'),
        updatedAt: date('2026-12-06T08:00:00.000Z'),
        readAt: date('2026-12-06T08:00:00.000Z'),
        readBy: 'admin',
      }),
    ],
    admin_users: [
      {
        _id: { $oid: '6b16818b0566b8dc2b1a7001' },
        username: 'admin',
        passwordHash,
        role: 'admin',
        active: true,
        lastLoginAt: date('2026-12-07T12:29:09.219Z'),
        createdAt: date('2026-12-07T12:29:08.689Z'),
        updatedAt: date('2026-12-07T12:29:09.219Z'),
      },
      {
        _id: { $oid: '6b16818b0566b8dc2b1a7002' },
        username: 'qa_tester',
        passwordHash,
        role: 'admin',
        active: false,
        createdAt: date('2026-12-07T11:55:12.754Z'),
        updatedAt: date('2026-12-07T11:55:12.754Z'),
      },
    ],
  });
});
afterAll(async () => {
  await ctx?.db.disconnect();
  await server?.destroy();
});

describe('export decoding', () => {
  it('decodes canonical Extended JSON and derives stable, time ordered UUIDs', () => {
    expect(decodeExtendedJson({ a: { $numberInt: '7' }, b: { $date: '2026-01-01T00:00:00Z' }, c: { $oid: 'ABC' } })).toEqual({
      a: 7,
      b: new Date('2026-01-01T00:00:00Z'),
      c: 'abc',
    });
    const at = new Date('2026-12-04T09:52:40.820Z');
    const id = legacyUuid('6b1188f37a2a1b5c9d0e1f20', at);
    expect(id).toMatch(UUID_V7);
    expect(legacyUuid('6b1188f37a2a1b5c9d0e1f20', at)).toBe(id);
    expect(legacyUuid('6b1188f37a2a1b5c9d0e1f21', at)).not.toBe(id);
    expect(id.slice(0, 13).replace('-', '')).toBe(at.getTime().toString(16).padStart(12, '0'));
  });

  it('names a malformed document by its position only', () => {
    const bad = JSON.stringify({ submissions: [message('6b1188f37a2a1b5c9d0e1f20', { createdAt: 'yesterday' })] });
    expect(() => parseExport(bad)).toThrow('submissions[0]: createdAt is missing or not a date');
    expect(() => parseExport('{"nope":1}')).toThrow('must be an object with a "submissions" array');
  });
});

describe('import script', () => {
  it('dry run checks every row against the database and writes nothing', async () => {
    const r = await runImport(exportJson, ['--dry-run']);
    expect(r.code).toBe(0);
    expect(r.err).toContain('Would add 2 messages');
    expect(r.err).toContain('Nothing was written');
    expect(await count('submissions')).toBe(0);
    expect(await count('admin_users')).toBe(0);
  });

  it('copies messages with their times and read tracking, and accounts with working passwords', async () => {
    const r = await runImport(exportJson, ['--map']);
    expect(r.code).toBe(0);
    expect(r.err).toContain('Added 2 messages (0 already present)');
    expect(r.err).toContain('Added 2 admin accounts');
    expect(r.err).toContain('Verified');
    const map = r.out.trim().split('\n');
    expect(map[0]).toBe('mongo_id,postgres_id,table');
    expect(map).toHaveLength(5);

    const { rows } = await ctx.db.pool.query('SELECT * FROM submissions ORDER BY created_at');
    expect(rows.map((x) => x.id)).toEqual(map.slice(3).map((line) => line.split(',')[1]));
    expect(rows[0]).toMatchObject({ name: 'Amina Bello', read_at: null, read_by: null, schema_version: 1 });
    expect(rows[0].created_at.toISOString()).toBe('2026-12-04T09:52:40.820Z');
    expect(rows[1]).toMatchObject({ name: 'John Doe', read_by: 'admin' });
    expect(rows[1].read_at.toISOString()).toBe('2026-12-06T08:00:00.000Z');

    // The copied scrypt hash still verifies, and the disabled account stays disabled.
    const ok = await request(ctx.app).post('/api/admin/session').send({ username: 'admin', password: PASSWORD });
    expect(ok.status).toBe(200);
    const off = await request(ctx.app).post('/api/admin/session').send({ username: 'qa_tester', password: PASSWORD });
    expect(off.status).toBe(401);

    // The admin API lists the copied messages like any other.
    const cookie = ok.headers['set-cookie'][0].split(';')[0];
    const list = await request(ctx.app).get('/api/admin/submissions').set('Cookie', cookie);
    expect(list.body.items.map((i) => i.name)).toEqual(['John Doe', 'Amina Bello']);
    expect(list.body.items[0]).toMatchObject({ readBy: 'admin', readAt: '2026-12-06T08:00:00.000Z' });
  });

  it('running it again adds nothing', async () => {
    const r = await runImport(exportJson);
    expect(r.code).toBe(0);
    expect(r.err).toContain('Added 0 messages (2 already present)');
    expect(await count('submissions')).toBe(2);
    expect(await count('admin_users')).toBe(2);
  });

  it('rolls back everything when one row breaks a rule, without printing its content', async () => {
    const bad = JSON.stringify({
      submissions: [
        message('6b1188f37a2a1b5c9d0e1f30', { name: 'Fine Person' }),
        message('6b1188f37a2a1b5c9d0e1f31', { name: 'Secret Shouter', email: 'SHOUTING@EXAMPLE.COM' }),
      ],
    });
    const r = await runImport(bad);
    expect(r.code).toBe(1);
    expect(r.err).toContain('Import failed, nothing was written: submissions[1] was rejected by the database (SQLSTATE 23514, constraint submissions_email_check)');
    expect(`${r.out}${r.err}`).not.toMatch(/Secret Shouter|SHOUTING|Fine Person/);
    expect(await count('submissions')).toBe(2);
  });

  it('refuses input that is not an export', async () => {
    const r = await runImport('not json');
    expect(r.code).toBe(1);
    expect(r.err).toContain('input: is not valid JSON');
  });
});
