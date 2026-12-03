import { migrations as defaultMigrations } from '../../migrations/index.js';

export const MIGRATIONS_COLLECTION = 'migrations';

/**
 * Apply pending migrations in order. Applied ids are recorded in the
 * `migrations` collection (unique index on `id`). Each migration is itself
 * idempotent, so a crash between `up()` and the record, or two runners racing,
 * is safe: the next run repeats `up()` as a no op.
 *
 * @param {import('mongodb').Db} db
 * @returns {Promise<{ applied: string[], skipped: string[] }>}
 */
export async function runMigrations(db, { logger, migrations = defaultMigrations } = {}) {
  const ids = new Set();
  for (const m of migrations) {
    if (!m.id || typeof m.up !== 'function') throw new Error('Invalid migration module');
    if (ids.has(m.id)) throw new Error(`Duplicate migration id ${m.id}`);
    ids.add(m.id);
  }

  const record = db.collection(MIGRATIONS_COLLECTION);
  await record.createIndex({ id: 1 }, { unique: true, name: 'id_unique' });

  const applied = [];
  const skipped = [];
  for (const m of migrations) {
    if (await record.findOne({ id: m.id })) {
      skipped.push(m.id);
      continue;
    }
    logger?.info({ migration: m.id }, 'applying migration');
    await m.up(db);
    try {
      await record.insertOne({ id: m.id, description: m.description ?? '', appliedAt: new Date() });
    } catch (err) {
      if (err?.code !== 11000) throw err; // another runner recorded it first
    }
    applied.push(m.id);
  }
  logger?.info({ applied, skipped: skipped.length }, 'migrations complete');
  return { applied, skipped };
}
