# FormFlow Runbook

Operational procedures for the FormFlow stack (Nginx frontend, Express backend, MongoDB) run with Docker Compose.

## The one rule

**Never delete the `mongo_data` volume.** It holds every submission. In particular:

* Never run `docker compose down -v` or `docker compose down --volumes`.
* Never run `docker volume rm formflow_mongo_data` or `docker volume prune` on a server.
* Deploys and rollbacks only change image tags. They never touch the volume.

`docker compose down` (without `-v`) is safe: containers are removed, the volume stays.

## Files and conventions

* Compose project name is fixed to `formflow` (in `docker-compose.yml`), so the volume is always `formflow_mongo_data`, regardless of the directory name.
* Configuration lives in `.env` next to `docker-compose.yml` (copied from `.env.example`). It is never committed.
* **On servers, always pass `-f docker-compose.yml`.** Without it Compose also loads `docker-compose.override.yml`, which is for local development and publishes MongoDB and the backend on the loopback interface. All commands below use a shell alias for this:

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

Startup order is enforced by Compose: `mongo` (healthy) then `migrate` (must exit 0) then `backend` (healthy) then `frontend`.

## Logs

```bash
dc logs -f backend                # JSON lines (pino)
dc logs --since 15m backend
dc logs migrate                   # result of the last migration run
dc logs mongo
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

A `503` from `/api/health` with `"database":"down"` means the API is up but cannot reach MongoDB. The backend reconnects on its own when MongoDB returns; no restart is needed. A `503` with `"code":"SERVICE_UNAVAILABLE"` and no `status` field comes from Nginx and means the backend container is not reachable.

## Migrations

Migrations live in `backend/migrations/`, are listed in `backend/migrations/index.js`, and are recorded in the `migrations` collection. They are idempotent: running them again is a no op.

* They run automatically as the one shot `migrate` service on every `up`.
* To run them explicitly (for example as a deploy step before switching traffic):

```bash
dc run --rm migrate
```

* Migrations authenticate as the migration user (`MONGO_MIGRATE_USER`, roles `readWrite` and `dbAdmin` on the app database). The API uses the app user (`readWrite` only).
* Locally without Docker: `cd backend && npm run migrate` (uses the same environment variables as the API).

Rules for new migrations: append a new file (never edit an applied one), make it idempotent, keep changes backward compatible (add optional fields, widen rather than narrow, bump `schemaVersion` for new writes), so the previous release still works during a rollback.

## Database access

```bash
set -a; . ./.env; set +a
dc exec mongo mongosh -u "$MONGO_APP_USER" -p --authenticationDatabase "$MONGO_DB" "$MONGO_DB"
```

`-p` without a value prompts for the password, so it does not land in shell history. Useful queries:

```js
db.submissions.find().sort({ createdAt: -1 }).limit(5)
db.submissions.countDocuments()
db.migrations.find()
```

## Backup and restore

Backups use `mongodump` inside the `mongo` container, authenticated as root. Store archives off the server.

Backup:

```bash
set -a; . ./.env; set +a
mkdir -p backups
dc exec -T mongo sh -c 'mongodump --quiet --archive --gzip \
  -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin \
  --db "$MONGO_APP_DB"' > "backups/formflow-$(date -u +%Y%m%dT%H%M%SZ).archive.gz"
```

The root credentials are read from the container's own environment, so they never appear on the host command line.

Check a backup:

```bash
ls -lh backups/
dc exec -T mongo sh -c 'mongorestore --quiet --archive --gzip --dryRun \
  -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' \
  < backups/<file>.archive.gz && echo "archive readable"
```

Restore (adds documents; existing documents with the same `_id` are kept):

```bash
dc exec -T mongo sh -c 'mongorestore --quiet --archive --gzip \
  -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' \
  < backups/<file>.archive.gz
```

Documents that already exist are reported as "failed to restore" (duplicate `_id`); that is expected and harmless. To replace the database contents instead, add `--drop` to `mongorestore`. That deletes the current collections first; take a fresh backup before doing it.

## Deploy by tag

CI publishes images to GHCR tagged `sha-<short sha>` for every push to `main`, plus `<version>` and `<major>.<minor>` for tags `v<version>`. A deploy selects one tag for both images.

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

## Roll back by tag

Rollback is a deploy of the previous tag. The volume and the data are not touched.

```bash
export IMAGE_TAG=<previous tag>
dc pull
dc up -d --remove-orphans
curl -s http://localhost/api/version     # confirm the previous commit is live
```

Do not run migrations backwards. Migrations are additive and backward compatible, so the previous release works with the newer schema. If a migration ever is not backward compatible, its pull request must document the manual rollback steps.

## Credentials

* MongoDB creates users only on the first start with an empty volume. Changing `.env` afterwards does not change existing passwords.
* Rotate the app user password:

```bash
dc exec mongo sh -c 'mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
  --authenticationDatabase admin "$MONGO_APP_DB" --eval "db.changeUserPassword(\"$MONGO_APP_USER\", passwordPrompt())"'
```

Then update `MONGO_APP_PASSWORD` in `.env` and run `dc up -d` (recreates the backend with the new value). The same applies to the migration user with `MONGO_MIGRATE_USER` and `MONGO_MIGRATE_PASSWORD`.

* Add missing users to an existing volume (for example the migration user, introduced after the first deploy). The init script is idempotent and leaves existing users unchanged:

```bash
dc up -d mongo     # recreates mongo so it sees the current .env values; data is kept
dc exec -T mongo sh -c 'mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
  --authenticationDatabase admin /docker-entrypoint-initdb.d/01-create-app-user.js'
```

* In `.env`, a literal `$` in a password must be written as `$$`. Other special characters (`@ : / % #`) are fine: the backend URL encodes credentials.

## Troubleshooting

| Symptom | Check | Likely cause and fix |
|---|---|---|
| `migrate` exits 1 | `dc logs migrate` | Database unreachable or wrong migration user credentials. Fix `.env`, then `dc up -d`. |
| Backend never becomes healthy | `dc logs backend` | Invalid configuration: the process prints `Invalid configuration` and the variable name, then exits 1. |
| `/api/health` returns 503 degraded | `dc ps mongo`, `dc logs mongo` | MongoDB down or unhealthy. Start it with `dc start mongo`; the backend reconnects by itself. |
| Website shows "temporarily unavailable" | `curl -i http://localhost/api/health` | Backend or database down (see the two rows above). |
| 429 for a single user | `RATE_LIMIT_*` in `.env` | Many submissions from one IP. Behind an additional proxy, set `TRUST_PROXY` to the number of proxies so client IPs are correct. |
| Port 80 already in use | `ss -ltn` | Another web server owns port 80. Set `HTTP_PORT` in `.env`. |
