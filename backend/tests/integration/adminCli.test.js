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
    const created = await run(['create', 'Owner', 'Owner@Example.com'], `${PASSWORD}\n`);
    expect(created).toEqual({ code: 0, out: 'Created admin account "owner". Sign in at /login with owner@example.com\n' });

    const dup = await run(['create', 'owner', 'other@example.com'], `${PASSWORD}\n`);
    expect(dup.code).toBe(1);
    expect(dup.out).toContain('already exists');

    const sameEmail = await run(['create', 'second', 'owner@example.com'], `${PASSWORD}\n`);
    expect(sameEmail).toEqual({ code: 1, out: 'Another admin account already uses owner@example.com.\n' });

    const list = await run(['list']);
    expect(list.code).toBe(0);
    expect(list.out).toMatch(/^owner\s+active\s+owner@example\.com\s+created .+ last sign in never\n$/);
    expect(list.out).not.toContain('scrypt');

    expect((await run(['disable', 'owner'])).out).toBe('Admin account "owner" disabled.\n');
    expect((await run(['list'])).out).toContain('disabled');
    expect((await run(['enable', 'owner'])).out).toBe('Admin account "owner" enabled.\n');

    const reset = await run(['reset-password', 'owner'], 'another long password\n');
    expect(reset).toEqual({ code: 0, out: 'Password changed for "owner". Existing sessions were signed out.\n' });
    expect((await run(['reset-password', 'ghost'], `${PASSWORD}\n`)).code).toBe(1);
  });

  it('sets the sign in email of an account made before emails existed, but never one a user already has', async () => {
    const pool = new pg.Pool({ connectionString: url });
    try {
      // An account from before migration 0004: no email, so it cannot use the sign in page yet.
      await pool.query("INSERT INTO admin_users (username, password_hash) VALUES ('legacy', 'scrypt$placeholder')");
      expect((await run(['list'])).out).toMatch(/^legacy\s+active\s+no email \(cannot sign in: run set-email\)/m);

      const set = await run(['set-email', 'legacy', 'Legacy@Example.com']);
      expect(set).toEqual({ code: 0, out: 'Admin account "legacy" now signs in at /login with legacy@example.com\n' });
      const { rows } = await pool.query("SELECT email FROM admin_users WHERE username = 'legacy'");
      expect(rows[0].email).toBe('legacy@example.com');

      await pool.query(
        "INSERT INTO users (email, display_name, password_hash) VALUES ('customer@example.com', 'A Customer', 'scrypt$placeholder')",
      );
      const taken = await run(['set-email', 'legacy', 'customer@example.com']);
      expect(taken).toEqual({
        code: 1,
        out: 'customer@example.com belongs to a user account. Staff and users need different email addresses.\n',
      });
      const takenOnCreate = await run(['create', 'newcomer', 'customer@example.com'], `${PASSWORD}\n`);
      expect(takenOnCreate.code).toBe(1);
      expect(takenOnCreate.out).toContain('belongs to a user account');

      expect((await run(['set-email', 'ghost', 'ghost@example.com'])).out).toBe('No admin account named "ghost".\n');
    } finally {
      await pool.end();
    }
  });

  it('rejects weak passwords, bad usernames, bad emails and unknown commands without touching the database', async () => {
    const weak = await run(['create', 'weakling', 'weak@example.com'], 'short\n');
    expect(weak.code).toBe(1);
    expect(weak.out).toContain('at least 12 characters');

    const badName = await run(['create', 'no spaces allowed', 'ok@example.com'], `${PASSWORD}\n`);
    expect(badName.code).toBe(2);
    expect(badName.out).toContain('Invalid username');

    const badEmail = await run(['create', 'mailless', 'not-an-email'], `${PASSWORD}\n`);
    expect(badEmail).toEqual({ code: 2, out: 'Invalid email address.\n' });

    const noEmail = await run(['create', 'mailless'], `${PASSWORD}\n`);
    expect(noEmail.code).toBe(2);
    expect(noEmail.out).toContain('Usage:');

    const unknown = await run(['drop-everything']);
    expect(unknown.code).toBe(2);
    expect(unknown.out).toContain('Usage:');

    const help = await run([]);
    expect(help.code).toBe(0);
  });

  it('never prints the password', async () => {
    const { out } = await run(['create', 'quiet_one', 'quiet@example.com'], `${PASSWORD}\n`);
    expect(out).not.toContain(PASSWORD);
  });

  it('explains what to do when the migrations have not run', async () => {
    const empty = await server.createDatabase('formflow_not_migrated');
    const child = spawn(process.execPath, [CLI, 'create', 'early_bird', 'early@example.com'], {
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
