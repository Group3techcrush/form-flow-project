# FormFlow Handover

Combined handover for work package 1 (frontend, Group 1) and work package 2 (backend and database, Group 2), with integration notes for Groups 3, 4 and 5.

1. Repository: `winny393/form-flow-project`, branch `main`.
2. Commits delivered (oldest first):

| Commit | Summary |
|---|---|
| `40315c7` | docs: audit, decisions log, MongoDB ADR; root `.gitignore`; stray root lockfile removed |
| `aef26da` | feat(backend): Express skeleton with health, version and error handling |
| `9bbbdca` | feat(backend): MongoDB persistence and migrations |
| `7647644` | feat(backend): hardening and failure mode tests |
| `32329fa` | fix(frontend): API integration and complete form UX |
| `811201a` | chore(docker): images, Nginx and Compose stack |
| `c47f926` | ci: lint, test, build and publish workflow |
| `f842d14` | docs: API, runbook, test report, handover, READMEs |

## 1. Features delivered

### Frontend (work package 1)

1. Landing screen with FormFlow branding, navigation, heading and introduction; footer with the deployed version and commit.
2. Form with Name, Email, Message and Submit. Client validation (required, email format, length limits identical to the backend), loading state, duplicate submit protection, clear success and error messages, form cleared on success.
3. Field level errors with `aria-invalid` and `aria-describedby`; status messages in an `aria-live` region; visible focus; 44 px touch targets; reduced motion support; WCAG AA contrast.
4. Responsive from 360 px (single column) to desktop (introduction beside the form).
5. Relative API paths only (`/api/...`). Nginx serves the app and proxies `/api/`.
6. Friendly messages for an unreachable backend, a 503, rate limiting and timeouts.

### Admin console (added 2026-12-07)

1. Staff console at `/admin` with sign in. Accounts are created on the server only (`docker compose exec backend node src/admin.js create <username>`); there is no public sign up.
2. For every message: who sent it (name and email, registered user or anonymous visitor), the exact date and time it arrived (in the viewer's time zone, with UTC), delivery status, and whether it has been opened, by whom and when.
3. Overview (rebuilt 2026-12-08 on the shared design system): new today, unread, total, registered users and average time until read; a 14 day trend; the latest unread messages; quick filters.
4. Messages: search, status, sender (registered or anonymous), account and date filters kept in the address bar, paging, CSV export (keyset batches, 10,000 row cap), automatic refresh every minute, and bulk "Mark as opened".
5. Users: full account management (D-68). List and search accounts, create one, open one with its counts and message history, edit name and email, set a new password, deactivate or reactivate, and delete (typing the email to confirm). Deactivating, a new password and deleting sign the person out everywhere.
6. Security: scrypt passwords, server side sessions in `HttpOnly`, `SameSite=Strict` cookies (only a hash is stored), rate limited sign in, one answer for every failed sign in, cross site requests refused, no caching or search indexing of admin pages, no update or delete of messages.
7. Works on phones down to 320 px: tables become cards and the message panel fills the screen. Follows the light or dark theme; the violet accent and "Admin console" badge set it apart from the user dashboard.

### User accounts and dashboards (added 2026-12-08)

1. Accounts: `/register` and `/login`. Only signed in users can send a message (D-66); the public page links to sign in and registration, then to the form at `/dashboard/new`.
2. Each person's own dashboard at `/dashboard`: overview (messages sent, unread by staff, read, average time until read, a weekly chart, the latest five), "My messages" (search, filters, keyset paging, detail with the time in their own time zone, delivery and read status with time), "New message" (prefilled, confirmation linked to the message) and "Activity".
3. Account settings at `/account`: display name, theme, time zone, change password, sessions with "sign out this session" and "sign out everywhere", and delete account behind a password confirmation.
4. Privacy and safety: a person only ever sees their own messages (another account's id answers 404), users never see which staff member read a message, older anonymous messages are never linked by email, and logs carry ids and field names only. Design in [adr/0003-multi-user-accounts.md](adr/0003-multi-user-accounts.md).

### Backend and database (work package 2)

1. `GET /api/health` (real database ping, 503 when the database is down), `GET /api/health/live` (liveness), `GET /api/version` (CI supplied version, commit, build time), `POST /api/submissions`.
2. Consistent JSON error envelope and status codes (400, 404, 405, 413, 415, 429, 500, 503) with a request id on every response.
3. Server side validation and normalisation; strict schema that blocks operator injection; 16 kB body limit; rate limit; security headers.
4. Configuration from environment variables, validated at startup; `.env` ignored by Git; placeholder only `.env.example` files.
5. No stack traces, connection strings or secrets in responses; logs redact credentials and never contain submission content or email addresses.
6. Recovery after database outages without restarts; graceful shutdown.
7. PostgreSQL with CHECK constraints that repeat every validation rule, versioned SQL migrations, a persistent named volume, least privilege roles, and data that survives backend and full stack restarts.

## 2. Final API contract

Full contract with examples for every status code: [API.md](API.md). Summary:

| Method and path | Success | Errors |
|---|---|---|
| `GET /api/health` | `200 {"status":"ok","checks":{"database":"up"},"uptime":..,"timestamp":..}` | `503 {"status":"degraded","checks":{"database":"down"},..}` |
| `GET /api/health/live` | `200 {"status":"ok",..}` | none |
| `GET /api/version` | `200 {"version","commit","buildTime","environment"}` | none |
| `POST /api/submissions` (signed in users only) | `201` with `Location` and `{"id","name","email","message","createdAt"}` | `400`, `401`, `403`, `413`, `415`, `429`, `503`, `500` |
| `/api/admin/...` (signed in staff only) | Sign in and out, stats, list, one message, mark opened, CSV export | `400`, `401`, `403`, `404`, `405`, `429`, `503` |

Field rules: `name` 2 to 100 (whitespace collapsed), `email` valid and at most 254 (lowercased), `message` 10 to 2000; all strings, all required, no other fields.

## 3. Data model and migrations

1. Database `formflow`, table `submissions`: `id` (UUID version 7), `name`, `email`, `message`, `schema_version` (1), `created_at`, `updated_at`, and the nullable `read_at` and `read_by`. Tables `admin_users` and `admin_sessions` hold staff accounts and sessions (sessions are deleted with their account; expired ones are cleaned up at sign in). Tables `users`, `user_sessions` and `user_events` hold end user accounts (with `theme` and `time_zone` preferences), their sessions and account events; `submissions.user_id` links a message sent while signed in (set to empty when the account is deleted). Migrations `0001` to `0003` add them. Indexes on `(created_at DESC, id DESC)` and `(email, created_at DESC)`. Full column list: [API.md](API.md#stored-data).
2. Enforced twice, independently: zod in the API and CHECK constraints in PostgreSQL. Tables are defined with Drizzle ORM in `backend/src/models/`.
3. Migrations: SQL files in `backend/migrations/` written by drizzle-kit, applied by `npm run migrate` or the `migrate` Compose service, recorded in `drizzle.__drizzle_migrations`. Safe on every deploy (advisory lock, one transaction, edited files refused). Append only, backward compatible changes only (see [RUNBOOK.md](RUNBOOK.md#migrations)).
4. Roles: the superuser (bootstrap and maintenance only), `formflow_app` (rows only, used by the API), `formflow_migrate` (owns the tables, used only by migrations). Created by `postgres/init/01-create-roles.sh` on first start.
5. FormFlow ran on MongoDB until 2026-12-07 ([adr/0001-use-mongodb.md](adr/0001-use-mongodb.md), now superseded). Why it moved to PostgreSQL and how the data was copied: [adr/0002-move-to-postgresql.md](adr/0002-move-to-postgresql.md). Existing records were copied with new UUIDs; the map from old ids is kept with the backups.

## 4. Environment variables

Root `.env` (Compose), names and purpose only; values are in `.env.example` as placeholders:

| Variable | Purpose |
|---|---|
| `BACKEND_IMAGE`, `FRONTEND_IMAGE`, `IMAGE_TAG` | Which images to run; `IMAGE_TAG` selects the release for deploy and rollback |
| `HTTP_PORT` | Host port for the website (default 80) |
| `POSTGRES_SUPERUSER`, `POSTGRES_SUPERUSER_PASSWORD` | PostgreSQL bootstrap superuser |
| `DB_NAME` | Application database name |
| `DB_APP_USER`, `DB_APP_PASSWORD` | API database role (rows only) |
| `DB_MIGRATE_USER`, `DB_MIGRATE_PASSWORD` | Migration database role (owns the tables) |
| `DB_DEV_PORT` | Developer machines only: host port for PostgreSQL on `127.0.0.1` (default 5432) |
| `LOG_LEVEL` | Backend log level |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | Submission rate limit |
| `TRUST_PROXY` | Number of reverse proxies in front of the backend |
| `SESSION_TTL_HOURS` | How long an admin sign in lasts (default 8) |
| `SESSION_COOKIE_SECURE` | `auto` (Secure cookie over HTTPS), `true` or `false` |
| `LOGIN_RATE_LIMIT_MAX` | Failed admin sign ins allowed per IP every 15 minutes (default 10) |
| `USER_SESSION_TTL_HOURS` | How long a user sign in lasts (default 24) |
| `USER_LOGIN_RATE_LIMIT_MAX`, `REGISTER_RATE_LIMIT_MAX`, `PASSWORD_CHANGE_RATE_LIMIT_MAX` | Per IP limits every 15 minutes for user sign in, registration and password change (default 5 each) |
| `EMAIL_VERIFICATION_ENABLED` | Stays `false` until a mail service exists (D-42) |
| `APP_VERSION`, `GIT_SHA`, `BUILD_TIME` | Release metadata baked into images at build time |

Backend specific variables: [../backend/README.md](../backend/README.md#configuration). Frontend: [../frontend/README.md](../frontend/README.md#environment-variables).

## 5. Test evidence

Full report: [TEST_REPORT.md](TEST_REPORT.md). In short: backend 262 tests (98.05% line coverage) against a real PostgreSQL; frontend 286 tests (91.59% line coverage, axe checks on every screen); lint and `npm audit` clean on both tiers; every end to end check from the brief passes, including persistence across restarts, a fast 503 while the database is down, automatic recovery, and a clean clone bring up.

## 6. Evidence checklist (screenshots to capture)

Capture these on the demo machine (or the VM) with the stack running. Where a command is given, screenshot the terminal showing the command and its output.

| # | Evidence | How to capture |
|---|---|---|
| 1 | Landing screen with branding, heading and form (desktop) | Browser at about 1440 px wide, `http://<host>/` |
| 2 | Same page on a phone (Android) | Real Android device or Chrome device mode at 360 px |
| 3 | Same page on an iPhone (iOS Safari) | Real iOS device; confirm no zoom on input focus |
| 4 | Same page on a tablet | 768 px wide |
| 5 | Client validation errors | Click Send with empty fields |
| 6 | Invalid email message | Enter `john@` and submit |
| 7 | Loading state | Submit with DevTools network throttling ("Slow 4G") to catch "Sending..." |
| 8 | Success message and cleared form | Submit a valid message |
| 9 | Record stored in PostgreSQL | `docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, name, email, created_at FROM submissions ORDER BY created_at DESC LIMIT 3"'` |
| 10 | Backend down message in the UI | `docker compose stop backend`, submit, then `docker compose start backend` |
| 11 | Network tab showing a relative request | DevTools Network: request URL `/api/submissions` on the same origin, status 201 |
| 12 | Health endpoint up | `curl -i http://<host>/api/health` |
| 13 | Health endpoint degraded | `docker compose stop postgres; curl -i http://<host>/api/health` (expect 503), then `docker compose start postgres` |
| 14 | Version endpoint and footer version | `curl -s http://<host>/api/version` and the page footer |
| 15 | Validation error response | `curl -i -X POST ... -d '{"name":"","email":"bad"}'` |
| 16 | Injection attempt rejected | `curl -i -X POST ... -d '{"name":"Eve Example","email":{"$gt":""},"message":"Injection attempt payload"}'` |
| 17 | Containers healthy, migrate exited 0 | `docker compose ps -a` |
| 18 | Database port not published | `docker compose -f docker-compose.yml ps` (postgres shows `5432/tcp` with no host mapping) |
| 19 | Persistence after full restart | `docker compose down && docker compose up -d`, then the query from item 9 |
| 20 | Test runs | `npm test` in `backend/` and `frontend/`, and `npm run test:coverage` summary |
| 21 | CI run | GitHub Actions run page for `main` with all jobs green (after the first push) |
| 22 | Images with traceability labels | `docker image inspect <image> --format '{{json .Config.Labels}}'` or the GHCR package page |
| 23 | Keyboard only use | Tab through the form, submit with Enter; focus outline visible |
| 24 | Admin sign in page | `http://<host>/admin` |
| 25 | Admin dashboard with tiles, chart and message list | After signing in |
| 26 | One message opened, showing received time, Delivered and "First opened by" | Select a sender in the list |
| 27 | Search and filters | For example search "pricing" with status "New only" |
| 28 | CSV export opened in a spreadsheet | Export CSV button |
| 29 | Wrong password message | Sign in with a wrong password |
| 30 | Admin on a phone | Real phone or Chrome device mode at 390 px |
| 31 | Account management in a terminal | `docker compose exec backend node src/admin.js list` |

## 7. Known issues and limitations

1. Rate limiting is per backend instance (in memory). Use a shared store before running more than one backend replica.
2. No TLS in this stack. HTTPS, HSTS and certificates belong at the deployment edge.
3. If another reverse proxy sits in front of the frontend container, set `TRUST_PROXY=2` so rate limiting sees real client IPs.
4. Admin search uses `ILIKE '%text%'`, which reads the whole table. That is fast at the current size; add a `pg_trgm` index if the table grows to hundreds of thousands of rows.
5. The CI workflow has not yet run on GitHub; it was validated locally (see the test report).
6. PostgreSQL creates the roles only when the volume is empty. Changing passwords in `.env` later needs the runbook procedure.
7. The admin sign in limit is in memory, like the submission limit: it resets when the backend restarts and is per backend instance.
8. Admin accounts can be disabled but not deleted from the command line (a disabled account cannot sign in and has no sessions). There is a single `admin` role.
9. The admin console was checked in Chrome on Linux at desktop width and at 390 px in headless Chrome. It has not been tried on a real phone, in Safari or Firefox, or with a screen reader.
10. The old MongoDB volume `formflow_mongo_data` is still on the development machine, kept on purpose after the data was copied. It can be removed once nobody needs it (runbook, "Moving data from MongoDB"). Old ObjectId references, for example in earlier CSV exports, map to the new UUIDs through the id map kept with the backups.
11. User accounts have no password reset by email and no email verification (no mail service yet). A person who forgets their password needs staff help (runbook, "User accounts").
12. Older anonymous messages are never linked to an account, even with the same email (D-42).
13. Unknown paths answer status 200 with the in app "Page not found" (D-62).
14. The user dashboard and the rebuilt admin console were checked in Chrome on Linux at desktop width and 320 px. Every screen passes automated axe checks in the test suite; no screen reader session, no Safari, Firefox or real phone yet.
15. Before the release with user accounts reaches a server that holds real data, take a `pg_dump` backup; the `migrate` service then applies `0001` to `0003` on the next `up`.

## 8. Integration notes

### Group 3 (Docker integration)

Ready to review and adopt: `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/nginx/security-headers.conf`, `docker-compose.yml`, `docker-compose.override.yml`, `postgres/init/`, `.env.example`.

1. Backend, migrate and frontend run as non root users with read only root filesystems, `no-new-privileges` and all capabilities dropped. PostgreSQL also runs with a read only root filesystem and `no-new-privileges`; it keeps only the capabilities its entrypoint needs to switch to the `postgres` user (CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID).
2. Health checks: postgres (`pg_isready` over TCP, so it turns healthy only after first start initialisation), backend (`/api/health/live`), frontend (`/healthz`). Startup order uses `service_healthy` and `service_completed_successfully`.
3. Networks: `db` is internal (PostgreSQL unreachable from outside); only the frontend publishes a port.
4. Image names and tags come from `BACKEND_IMAGE`, `FRONTEND_IMAGE` and `IMAGE_TAG`.
5. The override file is for developer machines only.

### Group 4 (VM deployment and CI/CD)

Ready to review and adopt: `.github/workflows/ci.yml` and [RUNBOOK.md](RUNBOOK.md).

1. CI already lints, tests, smoke tests the stack and publishes `ghcr.io/<owner>/formflow-backend` and `formflow-frontend` tagged `sha-<short sha>` (main) and `<version>` (tags `v*`). Owner names are lowercased for GHCR.
2. The `deploy` job is a disabled placeholder with the intended steps in comments. It expects a GitHub Environment `production` with secrets for host, user, SSH key and known hosts. No real hostnames or keys are in the repository.
3. Deploy: `docker compose -f docker-compose.yml pull`, `run --rm migrate`, `up -d`. Rollback: same with the previous `IMAGE_TAG`. Never `down -v`.
4. On the VM, keep `.env` outside version control with mode 600, and take a `pg_dump` before each deploy (runbook commands).
5. If a host level Nginx terminates TLS in front of the stack, set `HTTP_PORT` to a loopback port (for example `127.0.0.1:8080`) and `TRUST_PROXY=2`.
6. GHCR packages are private by default; the VM needs a read only token (`docker login ghcr.io`) or the packages must be made public.

### Group 5 (testing and quality, and the demo)

1. Test commands and results: [TEST_REPORT.md](TEST_REPORT.md). The end to end commands there can be replayed on the VM.
2. Demo script: see the root [README.md](../README.md#quick-start) and the evidence checklist above. The failure demos (database down, backend down) recover without restarting anything else.
3. Requests can be traced end to end by the `X-Request-Id` shown in error responses and backend logs.
