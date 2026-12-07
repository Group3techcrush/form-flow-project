import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { startPostgres } from '../helpers/realApp.js';

const CLI = fileURLToPath(new URL('../../src/admin.js', import.meta.url));
const PASSWORD = 'a very long test password';
let server;
let url;

beforeAll(async () => {
  server = await startPostgres();
  url = await server.createDatabase('formflow_admin_cli');
  const pool = new pg.Pool({ connectionString: url });
  await runMigrations(pool);
  await pool.end();
});
afterAll(async () => {
  await server?.destroy();
});

/** Run the CLI with the password piped on stdin (not a TTY). */
async function run(args, stdin = '') {
  const child = spawn(process.execPath, [CLI, ...args], {
    env: { PATH: process.env.PATH, NODE_ENV: 'production', DATABASE_URL: url },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  child.stdin.end(stdin);
  const [code] = await once(child, 'exit');
  return { code, out };
}

describe('admin CLI', () => {
  it('creates, lists, disables, enables and resets an account', async () => {
    const created = await run(['create', 'Owner'], `${PASSWORD}\n`);
    expect(created).toEqual({ code: 0, out: 'Created admin account "owner". Sign in at /admin\n' });

    const dup = await run(['create', 'owner'], `${PASSWORD}\n`);
    expect(dup.code).toBe(1);
    expect(dup.out).toContain('already exists');

    const list = await run(['list']);
    expect(list.code).toBe(0);
    expect(list.out).toMatch(/^owner\s+active\s+created .+ last sign in never\n$/);
    expect(list.out).not.toContain('scrypt');

    expect((await run(['disable', 'owner'])).out).toBe('Admin account "owner" disabled.\n');
    expect((await run(['list'])).out).toContain('disabled');
    expect((await run(['enable', 'owner'])).out).toBe('Admin account "owner" enabled.\n');

    const reset = await run(['reset-password', 'owner'], 'another long password\n');
    expect(reset).toEqual({ code: 0, out: 'Password changed for "owner". Existing sessions were signed out.\n' });
    expect((await run(['reset-password', 'ghost'], `${PASSWORD}\n`)).code).toBe(1);
  });

  it('rejects weak passwords, bad usernames and unknown commands without touching the database', async () => {
    const weak = await run(['create', 'weakling'], 'short\n');
    expect(weak.code).toBe(1);
    expect(weak.out).toContain('at least 12 characters');

    const badName = await run(['create', 'no spaces allowed'], `${PASSWORD}\n`);
    expect(badName.code).toBe(2);
    expect(badName.out).toContain('Invalid username');

    const unknown = await run(['drop-everything']);
    expect(unknown.code).toBe(2);
    expect(unknown.out).toContain('Usage:');

    const help = await run([]);
    expect(help.code).toBe(0);
  });

  it('never prints the password', async () => {
    const { out } = await run(['create', 'quiet_one'], `${PASSWORD}\n`);
    expect(out).not.toContain(PASSWORD);
  });

  it('explains what to do when the migrations have not run', async () => {
    const empty = await server.createDatabase('formflow_not_migrated');
    const child = spawn(process.execPath, [CLI, 'create', 'early_bird'], {
      env: { PATH: process.env.PATH, NODE_ENV: 'production', DATABASE_URL: empty },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.stdin.end(`${PASSWORD}\n`);
    const [code] = await once(child, 'exit');
    expect(code).toBe(1);
    expect(out).toBe('The admin tables do not exist yet. Run the migrations first (npm run migrate).\n');
  });
});
