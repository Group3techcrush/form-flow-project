import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../migrations', import.meta.url));
export const MIGRATIONS_SCHEMA = 'drizzle';
export const MIGRATIONS_TABLE = '__drizzle_migrations';
// Session level advisory lock: only one migration runner works at a time (two deploys, two replicas).
export const MIGRATION_LOCK_KEY = 7_342_015_001;

/** Migrations in the folder, in journal order: { tag, when, hash }. */
export function listMigrations(migrationsFolder = MIGRATIONS_FOLDER) {
  const journal = JSON.parse(readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'));
  const files = readMigrationFiles({ migrationsFolder }); // also fails when a listed .sql file is missing
  return journal.entries.map((entry, i) => ({ tag: entry.tag, when: entry.when, hash: files[i].hash }));
}

async function appliedRows(client) {
  // Ask first instead of catching "table does not exist": that would leave an ERROR line in the server log.
  const table = `"${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`;
  const { rows: [probe] } = await client.query('SELECT to_regclass($1) IS NOT NULL AS present', [table]);
  if (!probe.present) return []; // first run
  const { rows } = await client.query(`SELECT hash, created_at FROM ${table} ORDER BY created_at`);
  return rows.map((r) => ({ hash: r.hash, when: Number(r.created_at) }));
}

/**
 * Apply pending migrations from migrations/ (SQL written by drizzle-kit).
 * Drizzle records each applied file in drizzle.__drizzle_migrations and runs
 * all pending files in one transaction, so a failure leaves nothing half
 * applied. Around that, this runner:
 *   1. holds an advisory lock, so concurrent runners wait instead of colliding;
 *   2. refuses to run when an applied migration file was edited afterwards;
 *   3. tolerates applied migrations it does not know (an older release
 *      running after a newer one, as in a rollback).
 *
 * @param {import('pg').Pool} pool
 * @returns {Promise<{ applied: string[], skipped: string[] }>}
 */
export async function runMigrations(pool, { logger, migrationsFolder = MIGRATIONS_FOLDER } = {}) {
  const known = listMigrations(migrationsFolder);
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      const before = await appliedRows(client);
      for (const row of before) {
        const file = known.find((m) => m.when === row.when);
        if (!file) {
          logger?.warn({ appliedAt: row.when }, 'database has a migration this release does not know; continuing');
        } else if (file.hash !== row.hash) {
          throw new Error(`Migration ${file.tag} was changed after it was applied. Restore the original file and add a new migration instead.`);
        }
      }
      // Same rule as Drizzle's migrator: a file is pending when it is newer than the last applied one.
      const lastWhen = Math.max(-Infinity, ...before.map((row) => row.when));
      const pending = known.filter((m) => m.when > lastWhen);
      for (const m of pending) logger?.info({ migration: m.tag }, 'applying migration');
      if (pending.length) {
        await migrate(drizzle({ client }), { migrationsFolder, migrationsSchema: MIGRATIONS_SCHEMA, migrationsTable: MIGRATIONS_TABLE });
      }
      const applied = pending.map((m) => m.tag);
      const skipped = known.filter((m) => !pending.includes(m)).map((m) => m.tag);
      logger?.info({ applied, skipped: skipped.length }, 'migrations complete');
      return { applied, skipped };
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
    }
  } finally {
    client.release();
  }
}
