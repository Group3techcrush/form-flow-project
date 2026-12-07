import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMigrations } from '../../src/db/migrate.js';
import { startPostgres } from '../helpers/realApp.js';

const CLI = fileURLToPath(new URL('../../src/migrate.js', import.meta.url));
const TAGS = listMigrations().map((m) => m.tag);
let server;

beforeAll(async () => {
  server = await startPostgres();
});
afterAll(async () => {
  await server?.destroy();
});

async function runCli(env) {
  const child = spawn(process.execPath, [CLI], {
    env: { PATH: process.env.PATH, NODE_ENV: 'production', LOG_LEVEL: 'info', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const [code] = await once(child, 'exit');
  return { code, out };
}

describe('npm run migrate (CLI)', () => {
  it('applies migrations, then is a no op on the second run (exit 0 both times)', async () => {
    const url = await server.createDatabase('formflow_cli');
    const env = { DATABASE_URL: url };
    const first = await runCli(env);
    expect(first.code).toBe(0);
    expect(first.out).toContain(`"applied":${JSON.stringify(TAGS)}`);

    const second = await runCli(env);
    expect(second.code).toBe(0);
    expect(second.out).toContain('"applied":[]');

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      const { rows } = await client.query('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations');
      expect(rows[0].n).toBe(TAGS.length);
    } finally {
      await client.end();
    }
  });

  it('exits 1 without leaking the URL when the database is unreachable', async () => {
    const { code, out } = await runCli({
      DATABASE_URL: 'postgres://formflow_migrate:HiddenPw@127.0.0.1:1/formflow',
      DB_CONNECT_TIMEOUT_MS: '200',
    });
    expect(code).toBe(1);
    expect(out).toContain('migration failed');
    expect(out).not.toContain('HiddenPw');
  }, 60000);
});
