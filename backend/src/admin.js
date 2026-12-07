/**
 * Admin account management (command line only; there is no sign up page).
 *
 *   npm run admin -- create <username>          create an account (asks for the password twice)
 *   npm run admin -- reset-password <username>  set a new password and sign the account out everywhere
 *   npm run admin -- disable <username>         block sign in and end its sessions
 *   npm run admin -- enable <username>          allow sign in again
 *   npm run admin -- list                       show accounts (never passwords)
 *
 * In Docker: docker compose exec backend node src/admin.js <command> [username]
 *
 * Passwords are typed at a hidden prompt, or read from the first line of
 * standard input when it is not a terminal (for scripts). They are never
 * accepted as command line arguments, which would leave them in shell history.
 */
import { ConfigError, loadConfig } from './config/index.js';
import { checkPasswordPolicy } from './auth/password.js';
import { createDatabase } from './db/connection.js';
import { PgCodes, isDbUnavailableError, pgCode, safeDbError } from './db/errors.js';
import { USERNAME_PATTERN } from './models/admin.js';
import { createAdminAuthService } from './services/adminAuthService.js';
import { createLogger } from './utils/logger.js';

const USAGE = `Usage: node src/admin.js <command> [username]

Commands:
  create <username>           Create an admin account
  reset-password <username>   Set a new password (signs the account out everywhere)
  disable <username>          Block sign in and end all sessions
  enable <username>           Allow sign in again
  list                        List admin accounts

Usernames: 3 to 64 characters, lowercase letters, digits, dot, underscore or hyphen.
Passwords: at least 12 characters.
`;

const out = (text) => process.stdout.write(`${text}\n`);
const fail = (text, code = 1) => {
  process.stderr.write(`${text}\n`);
  process.exitCode = code;
};

function promptHidden(question) {
  const { stdin, stdout } = process;
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const cleanup = () => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
    };
    function onData(chunk) {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (ch === '\u0003' || ch === '\u0004') {
          cleanup();
          reject(new Error('Cancelled'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    }
    stdin.on('data', onData);
  });
}

async function readFirstLine() {
  let data = '';
  for await (const chunk of process.stdin) {
    data += chunk;
    if (data.includes('\n')) break;
  }
  return data.split('\n')[0].replace(/\r$/, '');
}

async function askNewPassword() {
  let password;
  if (process.stdin.isTTY) {
    password = await promptHidden('New password: ');
    const policy = checkPasswordPolicy(password);
    if (policy) throw new Error(policy);
    if ((await promptHidden('Repeat password: ')) !== password) throw new Error('Passwords do not match');
  } else {
    password = await readFirstLine();
  }
  const policy = checkPasswordPolicy(password);
  if (policy) throw new Error(policy);
  return password;
}

const [command, rawUsername] = process.argv.slice(2);
const COMMANDS = new Set(['create', 'reset-password', 'disable', 'enable', 'list']);
if (!COMMANDS.has(command) || (command !== 'list' && !rawUsername)) {
  process.stdout.write(USAGE);
  process.exit(command === undefined || command === 'help' || command === '--help' ? 0 : 2);
}
const username = rawUsername?.trim().toLowerCase();
if (command !== 'list' && !new RegExp(USERNAME_PATTERN).test(username)) {
  fail('Invalid username. Use 3 to 64 characters: lowercase letters, digits, dot, underscore or hyphen.', 2);
  process.exit();
}

let config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    fail(err.message);
    process.exit();
  }
  throw err;
}

const logger = createLogger({ level: 'silent' });
const db = createDatabase({ config, logger, retry: { maxAttempts: 4, maxMs: 2000 } });
const auth = createAdminAuthService({ db, sessionTtlMs: config.admin.sessionTtlMs });

try {
  if (command === 'create' || command === 'reset-password') {
    const password = await askNewPassword(); // ask before connecting, so a slow database does not interrupt typing
    if (!(await db.connectWithRetry())) throw new Error('Could not connect to the database');
    if (command === 'create') {
      await auth.createUser(username, password);
      out(`Created admin account "${username}". Sign in at /admin`);
    } else if (await auth.setPassword(username, password)) {
      out(`Password changed for "${username}". Existing sessions were signed out.`);
    } else {
      fail(`No admin account named "${username}".`);
    }
  } else {
    if (!(await db.connectWithRetry())) throw new Error('Could not connect to the database');
    if (command === 'list') {
      const users = await auth.listUsers();
      if (users.length === 0) out('No admin accounts yet. Create one with: create <username>');
      for (const u of users) {
        const last = u.lastLoginAt ? u.lastLoginAt.toISOString() : 'never';
        out(`${u.username.padEnd(24)} ${u.active ? 'active  ' : 'disabled'}  created ${u.createdAt.toISOString()}  last sign in ${last}`);
      }
    } else {
      const active = command === 'enable';
      if (await auth.setActive(username, active)) out(`Admin account "${username}" ${active ? 'enabled' : 'disabled'}.`);
      else fail(`No admin account named "${username}".`);
    }
  }
} catch (err) {
  const code = pgCode(err);
  if (code === PgCodes.UNIQUE_VIOLATION) fail(`An admin account named "${username}" already exists.`);
  else if (code === PgCodes.UNDEFINED_TABLE) fail('The admin tables do not exist yet. Run the migrations first (npm run migrate).');
  else if (code === PgCodes.CHECK_VIOLATION) fail('The database rejected the account. Check the username rules and run the migrations (npm run migrate).');
  else if (err?.message === 'Cancelled') fail('Cancelled.');
  else if (isDbUnavailableError(err)) fail('Could not reach the database. Is it running?');
  else fail(`Failed: ${code ? safeDbError(err).message ?? code : (err?.message ?? 'unknown error')}`);
} finally {
  await db.disconnect().catch(() => {});
}
process.exit();
