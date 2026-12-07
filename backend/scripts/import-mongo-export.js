/**
 * One time import of a FormFlow MongoDB export into PostgreSQL.
 *
 *   node scripts/import-mongo-export.js [--dry-run] [--map] < export.json
 *
 * In Docker (the export file stays on the host):
 *   docker compose exec -T backend node scripts/import-mongo-export.js --dry-run < export.json
 *   docker compose exec -T backend node scripts/import-mongo-export.js --map < export.json > id-map.csv
 *
 * Copies every message (with its original times and "opened by" record) and
 * every admin account (with its password hash, so passwords keep working).
 * Sessions are not copied: admins sign in again.
 *
 * Safety:
 *   1. Everything runs in one transaction: either all rows are written or none.
 *   2. Each row passes the same table constraints as the live app.
 *   3. --dry-run does all of that, then rolls back.
 *   4. Ids are derived from the MongoDB ids, so running it again adds nothing twice.
 *   5. Output names documents by position and constraint, never by content.
 *
 * Exit codes: 0 done, 1 failed (nothing written), 2 usage error.
 * --map prints "mongo_id,postgres_id,table" lines on standard output, so references
 * from older CSV exports can still be traced. The summary goes to standard error.
 */
import { ConfigError, loadConfig } from '../src/config/index.js';
import { createDatabase } from '../src/db/connection.js';
import { isDbUnavailableError, pgCode, safeDbError } from '../src/db/errors.js';
import { createLogger } from '../src/utils/logger.js';
import { ExportFormatError, parseExport } from './lib/mongoExport.js';

const args = new Set(process.argv.slice(2));
const dryRun = args.delete('--dry-run');
const printMap = args.delete('--map');
const say = (text) => process.stderr.write(`${text}\n`);

if (args.size > 0 || process.stdin.isTTY) {
  say('Usage: node scripts/import-mongo-export.js [--dry-run] [--map] < export.json');
  process.exit(2);
}

class RowRejected extends Error {}

async function readStdin() {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

async function insertAll(client, rows) {
  let usersAdded = 0;
  for (const [i, u] of rows.adminUsers.entries()) {
    try {
      // ON CONFLICT DO NOTHING: an account with the same id or username is kept as it is.
      const r = await client.query(
        `INSERT INTO admin_users (id, username, password_hash, role, active, last_login_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
        [u.id, u.username, u.passwordHash, u.role, u.active, u.lastLoginAt, u.createdAt, u.updatedAt],
      );
      usersAdded += r.rowCount;
    } catch (err) {
      throw new RowRejected(`admin_users[${i}] was rejected by the database (${describe(err)})`, { cause: err });
    }
  }
  let messagesAdded = 0;
  for (const [i, s] of rows.submissions.entries()) {
    try {
      const r = await client.query(
        `INSERT INTO submissions (id, name, email, message, schema_version, created_at, updated_at, read_at, read_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING`,
        [s.id, s.name, s.email, s.message, s.schemaVersion, s.createdAt, s.updatedAt, s.readAt, s.readBy],
      );
      messagesAdded += r.rowCount;
    } catch (err) {
      throw new RowRejected(`submissions[${i}] was rejected by the database (${describe(err)})`, { cause: err });
    }
  }
  return { usersAdded, messagesAdded };
}

function describe(err) {
  const safe = safeDbError(err);
  return [safe.code && `SQLSTATE ${safe.code}`, safe.constraint && `constraint ${safe.constraint}`].filter(Boolean).join(', ') || safe.type;
}

async function verify(client, rows) {
  const ids = rows.submissions.map((s) => s.id);
  const names = rows.adminUsers.map((u) => u.username);
  const { rows: [m] } = await client.query('SELECT count(*)::int AS n FROM submissions WHERE id = ANY($1::uuid[])', [ids]);
  const { rows: [a] } = await client.query('SELECT count(*)::int AS n FROM admin_users WHERE username = ANY($1::text[])', [names]);
  if (m.n !== ids.length || a.n !== names.length) {
    throw new Error(`Verification failed: found ${m.n} of ${ids.length} messages and ${a.n} of ${names.length} admin accounts`);
  }
}

let config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    say(err.message);
    process.exit(1);
  }
  throw err;
}

const db = createDatabase({ config, logger: createLogger({ level: 'silent' }), retry: { maxAttempts: 4, maxMs: 2000 } });
let exitCode = 0;
try {
  const rows = parseExport(await readStdin());
  say(`Read ${rows.submissions.length} messages and ${rows.adminUsers.length} admin accounts from the export.`);
  if (!(await db.connectWithRetry())) throw new Error('Could not connect to the database');

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const { usersAdded, messagesAdded } = await insertAll(client, rows);
    await verify(client, rows);
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    const verb = dryRun ? 'Would add' : 'Added';
    say(`${verb} ${messagesAdded} messages (${rows.submissions.length - messagesAdded} already present).`);
    say(`${verb} ${usersAdded} admin accounts (${rows.adminUsers.length - usersAdded} already present or a username already taken).`);
    say(dryRun ? 'Dry run: every row passed the database checks. Nothing was written.' : 'Verified: every message and account in the export is in PostgreSQL.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  if (printMap) {
    process.stdout.write('mongo_id,postgres_id,table\n');
    for (const u of rows.adminUsers) process.stdout.write(`${u.legacyId},${u.id},admin_users\n`);
    for (const s of rows.submissions) process.stdout.write(`${s.legacyId},${s.id},submissions\n`);
  }
} catch (err) {
  exitCode = 1;
  if (err instanceof ExportFormatError || err instanceof RowRejected) say(`Import failed, nothing was written: ${err.message}`);
  else if (pgCode(err) === '42P01') say('Import failed, nothing was written: the tables do not exist yet. Run the migrations first.');
  else if (isDbUnavailableError(err)) say('Import failed, nothing was written: could not reach the database.');
  else say(`Import failed, nothing was written: ${pgCode(err) ? describe(err) : err.message}`);
} finally {
  await db.disconnect().catch(() => {});
}
process.exit(exitCode);
