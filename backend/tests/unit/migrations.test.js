import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, listMigrations } from '../../src/db/migrate.js';
import * as schema from '../../src/db/schema.js';
import { USER_EVENT_TYPES } from '../../src/models/user.js';
import { SUBMISSION_LIMITS as L } from '../../src/validation/submissionLimits.js';
import { USER_LIMITS as U } from '../../src/validation/userLimits.js';

const journal = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'));
const latest = journal.entries.at(-1);
const latestSnapshot = JSON.parse(
  readFileSync(join(MIGRATIONS_FOLDER, 'meta', `${String(latest.idx).padStart(4, '0')}_snapshot.json`), 'utf8'),
);

describe('migrations match the table definitions (drift guard)', () => {
  it('drizzle-kit finds nothing to generate: every schema change has a migration', async () => {
    // If this fails, run `npm run db:generate -- --name <what_changed>` and commit the new SQL file.
    const statements = await generateMigration(latestSnapshot, generateDrizzleJson(schema, latestSnapshot.id));
    expect(statements).toEqual([]);
  });

  it('the frozen SQL holds the current submission and user limits', () => {
    const initialSql = readFileSync(join(MIGRATIONS_FOLDER, `${journal.entries[0].tag}.sql`), 'utf8');
    expect(initialSql).toContain(`BETWEEN ${L.name.min} AND ${L.name.max}`);
    expect(initialSql).toContain(`<= ${L.email.max}`);
    expect(initialSql).toContain(`BETWEEN ${L.message.min} AND ${L.message.max}`);

    const migrationSql = (tag) => readFileSync(join(MIGRATIONS_FOLDER, `${tag}.sql`), 'utf8');
    const userSql = migrationSql('0001_add_user_accounts');
    expect(userSql).toContain(`BETWEEN ${U.displayName.min} AND ${U.displayName.max}`);
    expect(userSql).toContain(`<= ${U.email.max}`);
    expect(userSql).toContain(`BETWEEN ${U.userAgentLabel.min} AND ${U.userAgentLabel.max}`);

    const eventsSql = migrationSql('0002_add_user_events');
    for (const type of USER_EVENT_TYPES) expect(eventsSql).toContain(`'${type}'`);
  });

  it('lists every journal entry with a tag, a timestamp and a hash, oldest first', () => {
    const list = listMigrations();
    expect(list.map((m) => m.tag)).toEqual(journal.entries.map((e) => e.tag));
    for (const m of list) expect(m.hash).toMatch(/^[0-9a-f]{64}$/);
    expect([...list].sort((a, b) => a.when - b.when)).toEqual(list);
  });
});
