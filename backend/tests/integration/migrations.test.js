import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMigrations, runMigrations } from '../../src/db/migrate.js';
import { SUBMISSION_LIMITS as L } from '../../src/validation/submissionLimits.js';
import { startPostgres } from '../helpers/realApp.js';

let server;
let url;
let pool;
const sql = (text, values) => pool.query(text, values);
const TAGS = listMigrations().map((m) => m.tag);
const recordedCount = async () => (await sql('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations')).rows[0].n;

beforeAll(async () => {
  server = await startPostgres();
  url = await server.createDatabase('formflow_migrations');
  pool = new pg.Pool({ connectionString: url, max: 4 });
});
afterAll(async () => {
  await pool?.end();
  await server?.destroy();
});

describe('migrations', () => {
  it('first run creates all tables with their keys, constraints and indexes', async () => {
    const result = await runMigrations(pool);
    expect(result).toEqual({ applied: TAGS, skipped: [] });

    const tables = await sql("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1");
    expect(tables.rows.map((r) => r.tablename)).toEqual([
      'admin_sessions',
      'admin_users',
      'submissions',
      'user_events',
      'user_sessions',
      'users',
    ]);

    // PostgreSQL 18 also lists NOT NULL rules here (contype n); keep checks, keys and foreign keys.
    const constraints = await sql(`
      SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'submissions'::regclass AND contype IN ('c', 'p', 'u', 'f') ORDER BY conname`);
    const defs = Object.fromEntries(constraints.rows.map((r) => [r.conname, r.def]));
    expect(Object.keys(defs)).toEqual([
      'submissions_email_check',
      'submissions_message_check',
      'submissions_name_check',
      'submissions_pkey',
      'submissions_read_check',
      'submissions_schema_version_check',
      'submissions_user_id_users_id_fk',
    ]);
    expect(defs.submissions_name_check).toContain(`>= ${L.name.min}`);
    expect(defs.submissions_name_check).toContain(`<= ${L.name.max}`);
    expect(defs.submissions_message_check).toContain(`<= ${L.message.max}`);

    // Preferences from migration 0003, with defaults for accounts that existed before it.
    const userChecks = await sql(`
      SELECT conname FROM pg_constraint WHERE conrelid = 'users'::regclass AND contype = 'c' ORDER BY conname`);
    expect(userChecks.rows.map((r) => r.conname)).toEqual(
      expect.arrayContaining(['users_theme_check', 'users_time_zone_check']),
    );
    const prefs = await sql(`
      SELECT column_name, column_default, is_nullable FROM information_schema.columns
      WHERE table_name = 'users' AND column_name IN ('theme', 'time_zone') ORDER BY 1`);
    expect(prefs.rows).toEqual([
      { column_name: 'theme', column_default: "'system'::text", is_nullable: 'NO' },
      { column_name: 'time_zone', column_default: "'UTC'::text", is_nullable: 'NO' },
    ]);

    const indexes = await sql("SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1");
    expect(indexes.rows.map((r) => r.indexname)).toEqual([
      'admin_sessions_expires_at_idx',
      'admin_sessions_pkey',
      'admin_sessions_token_hash_key',
      'admin_sessions_user_id_idx',
      'admin_users_email_key',
      'admin_users_pkey',
      'admin_users_username_key',
      'submissions_created_at_id_idx',
      'submissions_email_created_at_idx',
      'submissions_pkey',
      'submissions_read_at_id_idx',
      'submissions_user_id_created_at_id_idx',
      'user_events_created_at_id_idx',
      'user_events_pkey',
      'user_events_user_id_created_at_id_idx',
      'user_sessions_expires_at_idx',
      'user_sessions_pkey',
      'user_sessions_token_hash_key',
      'user_sessions_user_id_idx',
      'users_email_key',
      'users_pkey',
    ]);

    const adminFk = await sql("SELECT confdeltype FROM pg_constraint WHERE conname = 'admin_sessions_user_id_admin_users_id_fk'");
    expect(adminFk.rows[0].confdeltype).toBe('c'); // ON DELETE CASCADE
    const userFk = await sql("SELECT confdeltype FROM pg_constraint WHERE conname = 'user_sessions_user_id_users_id_fk'");
    expect(userFk.rows[0].confdeltype).toBe('c'); // ON DELETE CASCADE
    const subFk = await sql("SELECT confdeltype FROM pg_constraint WHERE conname = 'submissions_user_id_users_id_fk'");
    expect(subFk.rows[0].confdeltype).toBe('n'); // ON DELETE SET NULL
    expect(await recordedCount()).toBe(TAGS.length);
  });

  it('second run is a no op', async () => {
    expect(await runMigrations(pool)).toEqual({ applied: [], skipped: TAGS });
    expect(await recordedCount()).toBe(TAGS.length);
  });

  it('two runners at once: the advisory lock makes one wait, and both succeed', async () => {
    const fresh = await server.createDatabase('formflow_race');
    const a = new pg.Pool({ connectionString: fresh, max: 2 });
    const b = new pg.Pool({ connectionString: fresh, max: 2 });
    try {
      const results = await Promise.all([runMigrations(a), runMigrations(b)]);
      expect(results.map((r) => r.applied.length).sort()).toEqual([0, TAGS.length]);
      const { rows } = await a.query('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations');
      expect(rows[0].n).toBe(TAGS.length);
    } finally {
      await a.end();
      await b.end();
    }
  });

  it('refuses to run when an applied migration file was edited afterwards', async () => {
    const { rows } = await sql('SELECT id, hash FROM drizzle.__drizzle_migrations ORDER BY created_at LIMIT 1');
    await sql('UPDATE drizzle.__drizzle_migrations SET hash = $1 WHERE id = $2', ['0'.repeat(64), rows[0].id]);
    try {
      await expect(runMigrations(pool)).rejects.toThrow(`Migration ${TAGS[0]} was changed after it was applied`);
    } finally {
      await sql('UPDATE drizzle.__drizzle_migrations SET hash = $1 WHERE id = $2', [rows[0].hash, rows[0].id]);
    }
  });

  it('tolerates a newer migration it does not know (an older release during a rollback)', async () => {
    const future = Date.now() + 365 * 86_400_000;
    await sql('INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)', ['f'.repeat(64), future]);
    const warnings = [];
    const logger = { info() {}, warn: (obj, msg) => warnings.push(msg) };
    try {
      expect(await runMigrations(pool, { logger })).toEqual({ applied: [], skipped: TAGS });
      expect(warnings).toContain('database has a migration this release does not know; continuing');
    } finally {
      await sql('DELETE FROM drizzle.__drizzle_migrations WHERE created_at = $1', [future]);
    }
  });

  it('table constraints reject bad admin accounts and sessions at the database', async () => {
    const user = (over) =>
      sql('INSERT INTO admin_users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id', [
        over.username ?? 'ok_user',
        over.passwordHash ?? 'scrypt$1',
        over.role ?? 'admin',
      ]);
    for (const bad of [{ username: 'Bad Name' }, { username: 'ab' }, { passwordHash: 'plaintext' }, { role: 'root' }]) {
      await expect(user(bad)).rejects.toMatchObject({ code: '23514' });
    }
    const { rows } = await user({});
    await expect(user({})).rejects.toMatchObject({ code: '23505' }); // username is unique

    const session = (tokenHash) =>
      sql("INSERT INTO admin_sessions (token_hash, user_id, expires_at, last_seen_at) VALUES ($1, $2, now() + interval '1 hour', now())", [
        tokenHash,
        rows[0].id,
      ]);
    await expect(session('not-a-hash')).rejects.toMatchObject({ code: '23514' });
    await session('a'.repeat(64));
    await expect(session('a'.repeat(64))).rejects.toMatchObject({ code: '23505' });

    // Deleting an account deletes its sessions.
    await sql('DELETE FROM admin_users WHERE id = $1', [rows[0].id]);
    expect((await sql('SELECT count(*)::int AS n FROM admin_sessions')).rows[0].n).toBe(0);
  });

  it('table constraints reject bad end user accounts and sessions at the database', async () => {
    const createUser = (over) =>
      sql('INSERT INTO users (email, display_name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id', [
        over.email ?? 'ada@example.com',
        over.displayName ?? 'Ada Lovelace',
        over.passwordHash ?? 'scrypt$1',
        over.role ?? 'user',
      ]);
    for (const bad of [
      { email: 'not-an-email' },
      { email: 'Ada@Example.com' },
      { email: `${'a'.repeat(243)}@example.com` },
      { displayName: 'A' },
      { displayName: 'x'.repeat(101) },
      { displayName: ' Ada ' },
      { passwordHash: 'plaintext' },
      { role: 'admin' },
    ]) {
      await expect(createUser(bad)).rejects.toMatchObject({ code: '23514' });
    }
    const { rows } = await createUser({});
    await expect(createUser({})).rejects.toMatchObject({ code: '23505' });

    const createSession = (over) =>
      sql(
        "INSERT INTO user_sessions (token_hash, user_id, user_agent_label, expires_at, last_seen_at) VALUES ($1, $2, $3, now() + interval '1 hour', now())",
        [over.tokenHash ?? 'b'.repeat(64), rows[0].id, over.label ?? 'Chrome on Linux'],
      );
    await expect(createSession({ tokenHash: 'bad' })).rejects.toMatchObject({ code: '23514' });
    await expect(createSession({ label: ' ' })).rejects.toMatchObject({ code: '23514' });
    await expect(createSession({ label: 'x'.repeat(65) })).rejects.toMatchObject({ code: '22001' });
    await createSession({});
    await expect(createSession({})).rejects.toMatchObject({ code: '23505' });

    const sub = await sql(
      'INSERT INTO submissions (name, email, message, user_id) VALUES ($1, $2, $3, $4) RETURNING id',
      ['Ada Lovelace', 'ada@example.com', 'Hello from Ada Lovelace', rows[0].id],
    );
    await sql('DELETE FROM users WHERE id = $1', [rows[0].id]);
    expect((await sql('SELECT count(*)::int AS n FROM user_sessions')).rows[0].n).toBe(0);
    const subAfter = await sql('SELECT user_id FROM submissions WHERE id = $1', [sub.rows[0].id]);
    expect(subAfter.rows[0].user_id).toBeNull();
  });
});
