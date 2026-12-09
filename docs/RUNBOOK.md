# FormFlow Runbook

Operational procedures for the FormFlow stack (Nginx frontend, Express backend, PostgreSQL) run with Docker Compose.

## The one rule

**Never delete the `postgres_data` volume.** It holds every submission and every admin account. In particular:

1. Never run `docker compose down -v` or `docker compose down --volumes`.
2. Never run `docker volume rm formflow_postgres_data` or `docker volume prune` on a server.
3. Deploys and rollbacks only change image tags. They never touch the volume.

`docker compose down` (without `-v`) is safe: containers are removed, the volume stays.

The old MongoDB volume, `formflow_mongo_data`, is also still on disk after the move to PostgreSQL. It is not part of the Compose file any more. Removing it is a deliberate, separate step (see "Moving data from MongoDB").

## Files and conventions

1. Compose project name is fixed to `formflow` (in `docker-compose.yml`), so the volume is always `formflow_postgres_data`, regardless of the directory name.
2. Configuration lives in `.env` next to `docker-compose.yml` (copied from `.env.example`). It is never committed.
3. **On servers, always pass `-f docker-compose.yml`.** Without it Compose also loads `docker-compose.override.yml`, which is for local development and publishes PostgreSQL and the backend on the loopback interface. All commands below use a shell alias for this:

```bash
alias dc='docker compose -f docker-compose.yml'
```

On a developer machine plain `docker compose` (with the override) is fine.

## Start, stop, status

```bash
dc up -d                 # start (builds nothing; uses IMAGE_TAG images)
dc up -d --build         # build images locally and start
dc ps -a                 # all services; migrate should show "Exited (0)"
dc stop                  # stop containers, keep them
dc start                 # start stopped containers
dc restart backend       # restart one service
dc down                  # remove containers and networks; the volume stays
```

Startup order is enforced by Compose: `postgres` (healthy) then `migrate` (must exit 0) then `backend` (healthy) then `frontend`. On the very first start with an empty volume, `postgres` creates the database and the two roles (`postgres/init/01-create-roles.sh`) before it turns healthy.

## Logs

```bash
dc logs -f backend                # JSON lines (pino)
dc logs --since 15m backend
dc logs migrate                   # result of the last migration run
dc logs postgres                  # server log; never contains query values
dc logs frontend                  # Nginx access and error log
```

Find a request by its id (shown to clients as `X-Request-Id` and in every error body):

```bash
dc logs backend | grep '<request id>'
```

Backend logs never contain submission content, names, email addresses, credentials, cookies or authorization headers.

## Health checks

```bash
curl -i http://localhost/api/health        # 200 ok, or 503 degraded when the database is down
curl -i http://localhost/api/health/live   # 200 while the backend process is up
curl -s http://localhost/api/version       # deployed version and commit
dc ps                                      # Docker health status for each service
```

A `503` from `/api/health` with `"database":"down"` means the API is up but cannot reach PostgreSQL. The backend reconnects on its own when PostgreSQL returns; no restart is needed. A `503` with `"code":"SERVICE_UNAVAILABLE"` and no `status` field comes from Nginx and means the backend container is not reachable.

## Migrations

Migrations are SQL files in `backend/migrations/`, written by drizzle-kit, listed in `backend/migrations/meta/_journal.json`, and recorded in the `drizzle.__drizzle_migrations` table. Running them again is a no op.

1. They run automatically as the one shot `migrate` service on every `up`.
2. To run them explicitly (for example as a deploy step before switching traffic):

```bash
dc run --rm migrate
```

3. Migrations connect as the migration role (`DB_MIGRATE_USER`), which owns the tables. The API connects as the app role (`DB_APP_USER`), which can only read and write rows.
4. All pending files are applied in one transaction: a failure leaves nothing half applied. An advisory lock makes a second runner wait for the first.
5. The runner refuses to start if an already applied file was edited ("was changed after it was applied"). Restore the file from git and put the change in a new migration.
6. Locally without Docker: `cd backend && npm run migrate` (uses the same environment variables as the API).

Writing a migration (developers):

1. Change the table in `backend/src/models/`.
2. Run `cd backend && npm run db:generate -- --name short_description`.
3. Read the generated SQL file. Then run `npm test`: the drift test passes only when the tables and the migrations agree.

Before applying migrations to a database that holds real data, take a backup first (see "Backup and restore"); for example the user account migrations `0001` to `0003` only add tables and columns, but a backup is still the rule. Never use `down -v` or anything that removes the `postgres_data` volume.

Rules: never edit or delete an applied migration; keep changes backward compatible (add nullable columns or columns with defaults, widen rather than narrow, bump `schema_version` for new writes), so the previous release still works during a rollback.

## Database access

As the app role (rows only, safe for looking around):

```bash
set -a; . ./.env; set +a
dc exec -e PGPASSWORD="$DB_APP_PASSWORD" postgres psql -h 127.0.0.1 -U "$DB_APP_USER" -d "$DB_NAME"
```

The password is passed through the environment, so it does not appear in the process list or the shell history. Useful queries:

```sql
SELECT id, name, email, created_at, read_by FROM submissions ORDER BY created_at DESC LIMIT 5;
SELECT count(*) FROM submissions;
SELECT count(*) FROM submissions WHERE read_at IS NULL;      -- not opened yet
SELECT username, role, active, last_login_at FROM admin_users;
```

As the superuser (for maintenance only): `dc exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'` (inside the container no password is needed on the local socket). Migration records: `SELECT * FROM drizzle.__drizzle_migrations;`.

On a developer machine the override also publishes PostgreSQL on `127.0.0.1:${DB_DEV_PORT}` for a GUI or a local `psql`.

## Backup and restore

Backups use `pg_dump` inside the `postgres` container, as the superuser on the local socket. Store backups off the server.

Backup (custom format, compressed):

```bash
mkdir -p backups
dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' \
  > "backups/formflow-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Check a backup (lists its contents without touching the database):

```bash
ls -lh backups/
dc exec -T postgres pg_restore --list < backups/<file>.dump | head
```

Restore into a fresh, empty stack (new volume): start the stack once so the migrations create the tables, then load the rows only:

```bash
dc exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --data-only --schema=public --disable-triggers --single-transaction' \
  < backups/<file>.dump
```

`--schema=public` restores the application tables only; the migration records were already written by the new stack's migrate run. `--single-transaction` means a failed restore changes nothing. Restoring into a database that already has rows fails on duplicate ids, by design. To replace the contents instead, stop the backend, take a fresh backup, then empty the tables (`TRUNCATE submissions, admin_sessions, admin_users;` as the superuser) and restore. That deletes the current data, so never skip the fresh backup.

## Moving data from MongoDB

FormFlow used MongoDB until 2026-12-07. A stack that still has data in the `formflow_mongo_data` volume copies it once into PostgreSQL. Nothing here deletes anything.

1. Update the code and `.env` (the `POSTGRES_*` and `DB_*` settings from `.env.example`), then start the new stack: `dc up -d --build`. The old `mongo` container, if it still runs, keeps running untouched.
2. Export the MongoDB data as canonical Extended JSON. If the old `mongo` container still runs:

```bash
umask 077
docker exec formflow-mongo-1 sh -c 'mongosh --quiet -u "$MONGO_APP_USER" -p "$MONGO_APP_PASSWORD" \
  --authenticationDatabase "$MONGO_APP_DB" "$MONGO_APP_DB" --eval "print(EJSON.stringify({
    submissions: db.submissions.find().sort({ createdAt: 1 }).toArray(),
    admin_users: db.admin_users.find().sort({ createdAt: 1 }).toArray() }, { relaxed: false }))"' > mongo-export.json
```

   If it no longer runs, start a temporary MongoDB on the old volume with no network at all (it needs no password then, and nothing can reach it), export, and remove the temporary container:

```bash
docker run -d --name formflow-mongo-export --network none -v formflow_mongo_data:/data/db mongo:8.0.38-noble
sleep 5
docker exec formflow-mongo-export mongosh --quiet formflow --eval 'print(EJSON.stringify({
  submissions: db.submissions.find().sort({ createdAt: 1 }).toArray(),
  admin_users: db.admin_users.find().sort({ createdAt: 1 }).toArray() }, { relaxed: false }))' > mongo-export.json
docker rm -f formflow-mongo-export      # removes the temporary container only; the volume stays
```

3. Dry run (every row goes through the table constraints, then everything is rolled back):

```bash
dc exec -T backend node scripts/import-mongo-export.js --dry-run < mongo-export.json
```

4. Import, keeping the map from old ObjectIds to new UUIDs:

```bash
dc exec -T backend node scripts/import-mongo-export.js --map < mongo-export.json > id-map-mongo-to-postgres.csv
```

   It prints how many messages and accounts were added, and "Verified" when every exported record is in PostgreSQL. Running it again adds nothing. Admin passwords keep working; admins sign in again because sessions are not copied.
5. Check the admin console, then keep `mongo-export.json` and the map with your backups (they contain personal data: store them like a backup, readable only by you).
6. Stop the old container: `docker stop formflow-mongo-1`. Remove the container and, much later, the volume only when you are sure you no longer need them: `docker rm formflow-mongo-1`, then `docker volume rm formflow_mongo_data`. **The volume removal cannot be undone.** Take a `mongodump` backup first (see the git history of this runbook for the MongoDB backup commands).

## Deploy by tag

CI publishes images to GHCR tagged `sha-<short sha>` for every push to `main`, plus `<version>` and `<major>.<minor>` for tags `v<version>`. A deploy selects one tag for both images. Every image is built for `linux/amd64` and `linux/arm64` (D-67), so the same tag runs on x86 and ARM64 VMs; Docker pulls the right one by itself. CI fails the publish job if either platform is missing.

1. Take a backup (see above).
2. Set the tag and deploy:

```bash
export IMAGE_TAG=sha-abc1234                       # or a release, for example 1.2.0
export BACKEND_IMAGE=ghcr.io/<owner>/formflow-backend
export FRONTEND_IMAGE=ghcr.io/<owner>/formflow-frontend
dc pull
dc run --rm migrate
dc up -d --remove-orphans
```

`IMAGE_TAG`, `BACKEND_IMAGE` and `FRONTEND_IMAGE` can also be set in `.env`; exported variables take precedence.

3. Verify:

```bash
curl -s http://localhost/api/version     # commit must match the tag you deployed
curl -s http://localhost/api/health      # 200 ok
dc ps
```

4. Record the deployed tag (for example in the deploy log) so the previous one is known for rollback.

## HTTPS on a server (Azure VM)

The beginner guide for a single Ubuntu VM that builds the images itself is [DEPLOY_AZURE.md](DEPLOY_AZURE.md). In short:

1. `docker-compose.https.yml` adds Caddy in front of Nginx. Caddy publishes ports 80 and 443, gets a Let's Encrypt certificate for `SITE_ADDRESS` from `.env`, and redirects HTTP to HTTPS. Nginx no longer publishes a port. The certificates live in the `formflow_caddy_data` volume: never delete it, Let's Encrypt limits how often a name can be issued again.
2. With two proxies in front of the API the overlay sets `TRUST_PROXY=2` (so rate limits see the visitor's address, not Caddy's) and `SESSION_COOKIE_SECURE=true`. These override the values in `.env`.
3. On such a server use this alias instead of the one above, so every command includes the overlay:

```bash
alias dc='docker compose -f docker-compose.yml -f docker-compose.https.yml'
```

4. `scripts/make-server-env.sh <site address>` writes `.env` with new random passwords and refuses to overwrite an existing one. `scripts/deploy.sh` pulls `main`, backs up the database (private file in `backups/`, checked with `pg_restore --list`), builds, migrates, starts, and checks `/api/version` over HTTPS. With automatic deploys set up (docs/DEPLOY_AZURE.md, Part 11; D-73) the **Deploy** workflow runs it after CI passes on `main`, through `scripts/deploy-from-ci.sh`; only one deploy runs at a time. `scripts/server-setup.sh` installs Docker from Ubuntu's packages and adds 2 GB of swap.

## Roll back by tag

Rollback is a deploy of the previous tag. The volume and the data are not touched.

```bash
export IMAGE_TAG=<previous tag>
dc pull
dc up -d --remove-orphans
curl -s http://localhost/api/version     # confirm the previous commit is live
```

Do not run migrations backwards. Migrations are additive and backward compatible, so the previous release works with the newer schema. If a migration ever is not backward compatible, its pull request must document the manual rollback steps.

## Admin console

The admin console is at `http://<host>/admin`. Staff sign in on the same page as users, `/login`, with their email (D-71), and are taken to the console (or to the `/admin` page they opened). They see every message: who sent it, when, whether it came from a registered user or an anonymous visitor, that it was delivered, and whether it has been opened. Staff can mark messages as opened (one by one by opening them, or several at once with the check boxes and "Mark as opened"), export the filtered list as CSV, manage end user accounts under "Users", and follow every account's activity under "Activity" (D-72). The console has the violet accent and an "Admin console" badge, so it cannot be mistaken for a user's own dashboard. There is no sign up page for staff: staff accounts are managed from the command line on the server.

### Create the first account

```bash
dc exec backend node src/admin.js create <username> <email>
```

Type the password twice at the hidden prompt (at least 12 characters; nothing is shown while you type). Usernames are 3 to 64 characters: lowercase letters, digits, dot, underscore or hyphen. The email is the sign in address. It must not belong to a user account or to another staff account: one address, one person. Then open `/login` and sign in with that email.

### Manage accounts

| Task | Command |
|---|---|
| List accounts, with email, status and last sign in | `dc exec backend node src/admin.js list` |
| Give an account its sign in email, or change it | `dc exec backend node src/admin.js set-email <username> <email>` |
| Set a new password (also signs that account out everywhere) | `dc exec backend node src/admin.js reset-password <username>` |
| Block an account (ends its sessions at once) | `dc exec backend node src/admin.js disable <username>` |
| Allow it again | `dc exec backend node src/admin.js enable <username>` |

Run these from the project folder while the stack is up. For scripts, pipe the password on standard input instead of typing it: `printf '%s\n' "$NEW_PASSWORD" | dc exec -T backend node src/admin.js reset-password <username>`. Never pass a password as a command line argument.

Without Docker: `cd backend && npm run admin -- create <username> <email>` (uses `backend/.env`).

Staff accounts made before sign in by email have no email and cannot sign in at `/login` until `set-email` gives them one; `list` shows them as "no email". After deploying this change, run `set-email` once for each existing staff account. Scripts can still sign in by username with `POST /api/admin/session`.

### Activity

"Activity" in the console lists every account's events, newest first: account created, signed in, password changed, signed out of one device or everywhere, message sent, and message opened by staff (with who opened it). Filter by event type, or open it from a user's page ("Activity") to see one account only. Only the event and its time are stored: no IP addresses or devices. Account events are kept for one year and deleted with the account.

### Settings

| Variable in `.env` | Default | Meaning |
|---|---|---|
| `SESSION_TTL_HOURS` | `8` | How long a sign in lasts |
| `SESSION_COOKIE_SECURE` | `auto` | `auto` marks the cookie `Secure` when the request came in over HTTPS. Set `true` once the site is only served over HTTPS |
| `LOGIN_RATE_LIMIT_MAX` | `10` | Failed sign in attempts allowed per IP address every 15 minutes |

After changing them, run `dc up -d` to recreate the backend.

### What is recorded

1. Sessions live in the `admin_sessions` table as SHA-256 hashes of the cookie token. Expired sessions are never accepted and are deleted at the next sign in.
2. The first time an admin opens a message, `readAt` and `readBy` are stored on it. Opening it again changes nothing.
3. The backend log records each sign in, failed sign in, sign out, message viewed and export, with the admin username and request id. Message content and sender emails are never logged.

### Locked out

1. "Too many sign in attempts": wait 15 minutes, or restart the backend (`dc restart backend`) to clear the in memory counter.
2. Forgotten password: run `reset-password` as shown above.
3. All admins lost: run `create` with a new username. Access to the server is the root of trust.

## User accounts

Visitors register at `/register`; only signed in users can send a message (D-66). A signed in person has their own dashboard at `/dashboard`: their messages and whether staff have read them, and settings at `/account` (name, theme, time zone, password, sessions, account deletion). They only ever see their own data.

### Managing user accounts

1. Open `/admin/users` and search by part of the email or name; filter by Active or Deactivated.
2. Open an account to see when it joined, its last sign in, how many messages it sent and how many sessions are signed in, and its message history ("Open in messages" shows them with every filter of the messages screen).
3. "Deactivate account" asks for confirmation, then signs the person out everywhere at once and blocks sign in. Their messages and data are kept. "Reactivate account" allows sign in again with the same password.
4. "New user" on the list creates an account with a display name, email and first password ("Generate" makes a strong one). Share the password with the person privately; they can change it under Account.
5. "Edit details" changes the display name or the email the person signs in with.
6. A person who forgot their password: there is no reset by email yet (no mail service). Confirm who they are by another channel, then use "Set new password". They are signed out everywhere and sign in with the new password.
7. "Delete account" (in the Danger zone) asks you to type the account's email, then deletes the account, its sessions and activity for good. Its messages stay in the console without the link. Prefer deactivating when you may need the account again.
8. The same actions exist in the API for scripts (docs/API.md): `POST /api/admin/users`, `PATCH`, `POST .../password` and `DELETE /api/admin/users/<id>`, and `/deactivate` or `/reactivate` with body `{}`.
9. Staff never see passwords and cannot sign in as a user. People can still delete their own account from `/account`.

### Revoking sessions

1. A person can end one session ("Sign out this session") or all of them ("Sign out everywhere") under `/account`. Changing the password also ends every other session.
2. Staff end every session of an account by deactivating it (above). Reactivating does not bring old sessions back; the person signs in again.
3. To end every user session of the whole site at once (for example after a leaked database copy), run as the superuser. Nobody is deleted and accounts stay active; everyone simply signs in again:

```bash
dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "DELETE FROM user_sessions"'
```

### A compromised user account

1. Disable it at once (step 2 above). Every session ends immediately.
2. If the admin API is unavailable, do the same in the database as the superuser (the change is reversible):

```bash
dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v id="<user id>"' <<'SQL'
BEGIN;
UPDATE users SET active = false WHERE id = :'id';
DELETE FROM user_sessions WHERE user_id = :'id';
COMMIT;
SQL
```

3. Check what the account did: `SELECT type, created_at FROM user_events WHERE user_id = '<user id>' ORDER BY created_at DESC LIMIT 50;` and its messages with `GET /api/admin/submissions?userId=<id>`.
4. Once the owner has been reached and has chosen a new password, reactivate the account. Their password change ends every other session.

Backend logs record account changes as `admin changed a user account` with `action`, `adminId` and `targetUserId`, never names or emails.

## Credentials

1. PostgreSQL creates the roles only on the first start with an empty volume. Changing `.env` afterwards does not change existing passwords.
2. Rotate the app role password (you type the new password twice at a prompt):

```bash
dc exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\password $DB_APP_USER"'
```

Then update `DB_APP_PASSWORD` in `.env` and run `dc up -d` (recreates the backend with the new value). The same applies to the migration role with `DB_MIGRATE_USER` and `DB_MIGRATE_PASSWORD`. `\password` sends only a hash to the server, so the new password never appears in any log.

3. Add missing roles or grants to an existing volume. The first start script is safe to run again and leaves existing roles and passwords unchanged:

```bash
dc up -d postgres     # recreates postgres so it sees the current .env values; data is kept
dc exec -T postgres sh /docker-entrypoint-initdb.d/01-create-roles.sh
```

4. In `.env`, a literal `$` in a password must be written as `$$`. Other special characters are fine: the backend passes the password to the driver as is.

## Troubleshooting

| Symptom | Check | Likely cause and fix |
|---|---|---|
| `migrate` exits 1 | `dc logs migrate` | Database unreachable or wrong migration user credentials. Fix `.env`, then `dc up -d`. |
| Backend never becomes healthy | `dc logs backend` | Invalid configuration: the process prints `Invalid configuration` and the variable name, then exits 1. |
| `/api/health` returns 503 degraded | `dc ps postgres`, `dc logs postgres` | PostgreSQL down or unhealthy. Start it with `dc start postgres`; the backend reconnects by itself. |
| Website shows "temporarily unavailable" | `curl -i http://localhost/api/health` | Backend or database down (see the two rows above). |
| 429 for a single user | `RATE_LIMIT_*` in `.env` | Many submissions from one IP. Behind an additional proxy, set `TRUST_PROXY` to the number of proxies so client IPs are correct. |
| Port 80 already in use | `ss -ltn` | Another web server owns port 80. Set `HTTP_PORT` in `.env`. |
| Creating an admin says "The admin tables do not exist yet" | `dc logs migrate` | The migrations have not run. Run `dc run --rm migrate`. |
| `migrate` exits 1 with "was changed after it was applied" | `git diff backend/migrations` | An applied migration file was edited. Restore it from git and put the change in a new migration. |
| Backend logs `password authentication failed` | `.env` | The `DB_*_PASSWORD` values no longer match the roles (they are only set on the first start). See Credentials. |
| Admins are signed out straight after signing in | Browser address bar | The site is opened over plain HTTP but `SESSION_COOKIE_SECURE=true`. Use HTTPS, or set it back to `auto`. |
| Admin console shows "Your session has ended" | `SESSION_TTL_HOURS` | The session expired, the password was reset, or the account was disabled. Sign in again. |
