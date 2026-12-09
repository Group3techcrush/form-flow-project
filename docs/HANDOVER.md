# FormFlow Handover

Combined handover for work packages 1 and 2 (frontend, backend and database), with integration notes for Groups 3, 4 and 5.

**Repository:** `Group3techcrush/form-flow-project`
**Branch:** `main`
**Latest verified commit:** `0e1c3f8979f03ce9dce3e13868aa684e66c827f2`
**Latest verified commit short SHA:** `0e1c3f8`
**Handover update:** 2026-12-09

## Delivered commits

The following are the previously documented delivery commits, followed by the latest verified repository commit.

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
| `0e1c3f8` | Add Git attributes to enforce LF for shell scripts |

The later PostgreSQL, user-account, dashboard, admin-console and CI updates are documented in the current repository history and test report.

---

## 1. Features delivered

### Frontend (work package 1)

1. Landing screen with FormFlow branding, navigation, heading and introduction; footer with the deployed version and commit.
2. Form with Name, Email, Message and Submit. Client validation (required, email format, length limits identical to the backend), loading state, duplicate-submit protection, clear success and error messages, and form clearing on success.
3. Field-level errors with `aria-invalid` and `aria-describedby`; status messages in an `aria-live` region; visible focus; 44 px touch targets; reduced-motion support; WCAG AA contrast.
4. Responsive from 360 px (single column) to desktop (introduction beside the form).
5. Relative API paths only (`/api/...`). Nginx serves the app and proxies `/api/`.
6. Friendly messages for an unreachable backend, a 503, rate limiting and timeouts.

### Admin console (added 2026-12-07)

1. Staff console at `/admin`. Staff sign in on the same `/login` page as users, with their email (D-71), and are taken to the console. Accounts are created on the server only (`docker compose exec backend node src/admin.js create <username> <email>`); there is no public sign-up.
2. For every message: sender name and email, whether the sender is a registered user or anonymous visitor, exact received date and time in the viewer's time zone with UTC, delivery status, and whether it has been opened, by whom and when.
3. Overview (rebuilt 2026-12-08 on the shared design system): new today, unread, total, registered users and average time until read; a 14-day trend; latest unread messages; quick filters.
4. Messages: search, status, sender, account and date filters kept in the address bar, paging, CSV export (keyset batches, 10,000-row cap), automatic refresh every minute, and bulk "Mark as opened".
5. Activity (D-72): every account's sign ins, account changes, messages sent and messages opened by staff, newest first, filterable by account and event type. Each user page links to that account's activity.
6. Users: full account management. List and search accounts, create one, open one with counts and message history, edit name and email, set a new password, deactivate or reactivate, and delete with email confirmation. Deactivation, password changes and deletion sign the person out everywhere.
7. Security: scrypt passwords, server-side sessions in `HttpOnly`, `SameSite=Strict` cookies (only a hash is stored), rate-limited sign-in, one answer for every failed sign-in, cross-site requests refused, no caching or search indexing of admin pages, and no update or delete of messages.
8. Works on phones down to 320 px: tables become cards and the message panel fills the screen. Follows the light or dark theme; the violet accent and "Admin console" badge distinguish it from the user dashboard.

### User accounts and dashboards (added 2026-12-08)

1. Accounts: `/register` and `/login`. Only signed-in users can send a message (D-66). The public page links to sign-in and registration, then to the form at `/dashboard/new`.
2. Each person's own dashboard at `/dashboard`: overview (messages sent, unread by staff, read, average time until read, a weekly chart and the latest five), "My messages" (search, filters, keyset paging, detail with the time in their own time zone, delivery and read status with time), "New message" (prefilled, confirmation linked to the message). The activity feed moved to the admin console in D-72.
3. Account settings at `/account`: display name, theme, time zone, change password, sessions with "sign out this session" and "sign out everywhere", and delete account behind a password confirmation.
4. Privacy and safety: a person only ever sees their own messages (another account's ID answers 404), users never see which staff member read a message, older anonymous messages are never linked by email, and logs carry IDs and field names only. Design in `adr/0003-multi-user-accounts.md`.

### Backend and database (work package 2)

1. `GET /api/health` (real database ping, 503 when the database is down), `GET /api/health/live` (liveness), `GET /api/version` (CI-supplied version, commit and build time), and `POST /api/submissions`.
2. Consistent JSON error envelope and status codes (400, 404, 405, 413, 415, 429, 500, 503) with a request ID on every response.
3. Server-side validation and normalisation; strict schema that blocks operator injection; 16 kB body limit; rate limit; security headers.
4. Configuration from environment variables, validated at startup; `.env` ignored by Git; placeholder-only `.env.example` files.
5. No stack traces, connection strings or secrets in responses; logs redact credentials and never contain submission content or email addresses.
6. Recovery after database outages without restarts; graceful shutdown.
7. PostgreSQL with CHECK constraints that repeat validation rules, versioned SQL migrations, a persistent named volume, least-privilege roles and data that survives application-container recreation.

---

## 2. Final API contract

Full contract with examples for every status code: `API.md`.

| Method and path | Success | Errors |
|---|---|---|
| `GET /api/health` | `200` with database status, uptime and timestamp | `503` when database is down |
| `GET /api/health/live` | `200` liveness response | None |
| `GET /api/version` | `200` with version, commit, build time and environment | None |
| `POST /api/submissions` (signed-in users only) | `201` with `Location` and submission details | `400`, `401`, `403`, `413`, `415`, `429`, `503`, `500` |
| `/api/admin/...` (signed-in staff only) | Sign-in and sign-out, stats, list, one message, mark opened, CSV export | `400`, `401`, `403`, `404`, `405`, `429`, `503` |

Field rules:

- `name`: 2 to 100 characters; whitespace collapsed.
- `email`: valid email, at most 254 characters and lowercased.
- `message`: 10 to 2000 characters.
- All fields are required strings. Additional fields are rejected.

---

## 3. Data model and migrations

1. The application database is PostgreSQL. The `submissions` table contains the submission ID (UUID version 7), name, email, message, schema version, creation and update timestamps, and nullable read information (`read_at` and `read_by`).
2. `admin_users` and `admin_sessions` hold staff accounts and sessions. Sessions are deleted with their account; expired sessions are cleaned up at sign-in.
3. `users`, `user_sessions` and `user_events` hold end-user accounts, their sessions and account events, including theme and time-zone preferences.
4. `submissions.user_id` links a message sent while signed in. It is cleared when the associated account is deleted.
5. The data model is enforced twice, independently: Zod validation in the API and CHECK constraints in PostgreSQL. Tables are defined with Drizzle ORM in `backend/src/models/`.
6. SQL migration files are in `backend/migrations/`, generated with drizzle-kit and applied by `npm run migrate` or the `migrate` Compose service. Migration execution is recorded in the Drizzle migration journal.
7. Migrations use an advisory lock and a transaction. Edited migration files are refused. Changes should be append-only and backward-compatible (see `RUNBOOK.md`).
8. Roles: the superuser is reserved for bootstrap and maintenance; `formflow_app` is used by the API and has row-level application permissions; `formflow_migrate` owns the tables and is used for migrations. Roles are created by `postgres/init/01-create-roles.sh` on first start.
9. FormFlow previously ran on MongoDB until 2026-12-07 (`adr/0001-use-mongodb.md`, now superseded). The move to PostgreSQL and data-copy decisions are documented in `adr/0002-move-to-postgresql.md`. The previous MongoDB data volume was deliberately retained after migration. The old-ID mapping is kept with the backups.

Full column list: `API.md#stored-data`.

---

## 4. Environment variables

Root `.env` (Compose), names and purpose only. Actual values are stored locally and are not included in this document. `.env.example` contains placeholders.

| Variable | Purpose |
|---|---|
| `BACKEND_IMAGE`, `FRONTEND_IMAGE`, `IMAGE_TAG` | Which images to run; `IMAGE_TAG` selects a release for deployment and rollback |
| `HTTP_PORT` | Host port for the website (default 80) |
| `POSTGRES_SUPERUSER`, `POSTGRES_SUPERUSER_PASSWORD` | PostgreSQL bootstrap superuser |
| `DB_NAME` | Application database name |
| `DB_APP_USER`, `DB_APP_PASSWORD` | API database role |
| `DB_MIGRATE_USER`, `DB_MIGRATE_PASSWORD` | Migration database role |
| `DB_DEV_PORT` | Developer machines only: host port for PostgreSQL on `127.0.0.1` (default 5432) |
| `LOG_LEVEL` | Backend log level |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | Submission rate limit |
| `TRUST_PROXY` | Number of reverse proxies in front of the backend |
| `SESSION_TTL_HOURS` | How long an admin sign-in lasts (default 8) |
| `SESSION_COOKIE_SECURE` | `auto` (Secure cookie over HTTPS), `true` or `false` |
| `LOGIN_RATE_LIMIT_MAX` | Failed admin sign-ins allowed per IP every 15 minutes (default 10) |
| `USER_SESSION_TTL_HOURS` | How long a user sign-in lasts (default 24) |
| `USER_LOGIN_RATE_LIMIT_MAX`, `REGISTER_RATE_LIMIT_MAX`, `PASSWORD_CHANGE_RATE_LIMIT_MAX` | Per-IP limits every 15 minutes for user sign-in, registration and password change |
| `EMAIL_VERIFICATION_ENABLED` | Stays `false` until a mail service exists |
| `APP_VERSION`, `GIT_SHA`, `BUILD_TIME` | Release metadata baked into images at build time |

Backend-specific variables: `backend/README.md#configuration`.

Frontend variables: `frontend/README.md#environment-variables`.

Never commit the root `.env` or expose its credentials in screenshots, terminal output or handover documents.

---

## 5. Test evidence and results

Full report: `TEST_REPORT.md`.

### Automated test results

| Test area | Result |
|---|---:|
| Backend automated tests | 262 passed |
| Backend line coverage | 98.05% |
| Frontend automated tests | 286 passed |
| Frontend line coverage | 91.59% |
| Frontend axe accessibility checks | Passed |
| Backend and frontend linting | Passed |
| Dependency security audits | Passed |

Backend tests use a real PostgreSQL instance.

### Integration and deployment verification

The following have been verified:

- Frontend and backend Docker image builds.
- ARM64 image builds and runtime checks through emulation.
- Docker Compose service startup and health checks.
- PostgreSQL integration and migration execution.
- Form submission and database storage.
- Persistence after application-container recreation.
- GitHub Actions CI workflow success.
- GHCR frontend and backend image publishing.
- Successful pull and inspection of published images.
- Separate Compose deployment using published images.
- Application HTTP health checks and version metadata.
- Successful authenticated form submission against the published-image environment.
- Database record remains present after frontend and backend container recreation.

The successful published-image integration test is documented in Section 12 of `TEST_REPORT.md`.

**Important scope distinction:** The separate published-image Compose test was run on the development machine. It was not a production VM deployment.

---

## 6. Evidence checklist

Capture these on the demo machine or deployment VM where applicable. For terminal evidence, show the command and its output. Do not include passwords, tokens, private keys or other credentials in screenshots.

| # | Evidence | How to capture |
|---|---|---|
| 1 | Landing screen with branding, heading and form (desktop) | Browser at about 1440 px wide |
| 2 | Landing screen on a phone | Real Android device or Chrome device mode at 360 px |
| 3 | Landing screen on iPhone | Real iOS device; confirm no zoom on input focus |
| 4 | Landing screen on a tablet | 768 px wide |
| 5 | Client validation errors | Submit with empty fields |
| 6 | Invalid email message | Enter an invalid email and submit |
| 7 | Loading state | Submit with DevTools network throttling |
| 8 | Success message and cleared form | Submit a valid message |
| 9 | Record stored in PostgreSQL | SQL query showing recent submissions |
| 10 | Backend-down message in UI | Stop backend, submit, then restart backend |
| 11 | Relative API request | DevTools Network showing `/api/submissions` |
| 12 | Health endpoint up | `curl -i http://<host>/api/health` |
| 13 | Health endpoint degraded | Stop PostgreSQL, check for 503, then restart it |
| 14 | Version endpoint and footer version | `curl -s http://<host>/api/version` and page footer |
| 15 | Validation error response | Invalid API request and response |
| 16 | Injection attempt rejected | Submit an invalid structured email payload |
| 17 | Containers healthy, migration exited 0 | `docker compose ps -a` |
| 18 | Database port not published | Inspect production Compose service ports |
| 19 | Persistence after full restart | Restart the stack without deleting volumes, then query again |
| 20 | Test runs | Backend and frontend test and coverage summaries |
| 21 | GitHub Actions CI | Successful GitHub Actions workflow run |
| 22 | Images with traceability labels | `docker image inspect` or GHCR package page |
| 23 | Keyboard-only use | Tab through the form and submit with Enter |
| 24 | Admin sign-in page | Open `/admin` |
| 25 | Admin dashboard | Show tiles, chart and message list |
| 26 | Opened message details | Show received time and opened information |
| 27 | Search and filters | Demonstrate message search and status filters |
| 28 | CSV export | Open exported CSV in a spreadsheet |
| 29 | Wrong-password message | Sign in with an incorrect password |
| 30 | Admin on a phone | Real phone or Chrome device mode at 390 px |
| 31 | Account management | `docker compose exec backend node src/admin.js list` |
| 32 | Published frontend and backend images | Successful GHCR pull output |
| 33 | Separate published-image Compose deployment | `docker compose -p formflow-ghcr-test -f docker-compose.yml ps -a` |
| 34 | Published application health | HTTP 200 responses from `/`, `/healthz` and `/api/health` |
| 35 | Published application version | `/api/version` showing commit `0e1c3f8` |
| 36 | Published application form submission | Browser confirmation messages |
| 37 | Published database record | SQL query showing the stored test submission |
| 38 | Persistence after application-container recreation | Recreation output and subsequent query showing the same record |

This checklist identifies evidence to retain. Items should only be marked captured when the corresponding screenshot or file has actually been saved.

---

## 7. Known issues and limitations

1. Rate limiting is per backend instance (in memory). Use a shared store before running more than one backend replica.
2. TLS, HTTPS certificates and HSTS are not configured in this application stack. HTTPS belongs at the deployment edge.
3. If another reverse proxy sits in front of the frontend container, configure `TRUST_PROXY` to match the proxy arrangement.
4. Admin search uses PostgreSQL `ILIKE` matching. Add a `pg_trgm` index if the dataset grows substantially.
5. `actionlint` was not available on the development machine. The GitHub Actions workflow was subsequently executed successfully on GitHub.
6. PostgreSQL creates the roles only when the volume is first initialised. Changing passwords in `.env` later requires the documented runbook procedure.
7. Admin sign-in rate limiting is in memory, resets when the backend restarts and is per backend instance.
8. Admin accounts can be disabled but the command-line management functionality does not provide account deletion. There is a single `admin` role.
9. The admin console was checked in Chrome on Linux at desktop and mobile viewport sizes. Real-device testing and testing in Safari and Firefox remain outstanding.
10. The old MongoDB volume `formflow_mongo_data` is still on the development machine intentionally after the data was copied. Do not remove it until the retained data is no longer required. Old ObjectId references map to new UUIDs through the ID map kept with the backups.
11. User accounts do not have password reset by email or email verification because a mail service has not been integrated.
12. Older anonymous messages are never linked to an account, even with the same email.
13. Unknown paths currently return the application-level Page Not Found interface.
14. Automated axe accessibility checks passed, but a separate manual screen-reader test has not been completed. Safari, Firefox and real-phone testing remain outstanding.
15. Before deploying the user-account release to a server holding real data, take a PostgreSQL backup. Apply outstanding migrations using the documented migration procedure.
16. The GHCR packages are private by default. A deployment host needs authenticated read access or the packages must be made public.
17. The published-image integration test was performed locally, not on the final cloud VM.
18. The current GitHub Actions workflow publishes to GHCR. The original project discussion specified Docker Hub repositories. The project lead should confirm the agreed registry before production deployment.

---

## 8. Integration notes

### Group 3 – Docker integration

The following files form the Docker integration baseline:

- `backend/Dockerfile`
- `frontend/Dockerfile`
- `frontend/nginx.conf`
- `frontend/nginx/security-headers.conf`
- `docker-compose.yml`
- `docker-compose.override.yml`
- `postgres/init/`
- `.env.example`

1. Backend, migration and frontend services run as non-root users with read-only root filesystems, `no-new-privileges` and dropped capabilities.
2. PostgreSQL also uses a read-only root filesystem and `no-new-privileges`, retaining only the capabilities required by its entrypoint.
3. Health checks: PostgreSQL (`pg_isready` over TCP), backend (`/api/health/live`) and frontend (`/healthz`).
4. Startup order uses `service_healthy` and `service_completed_successfully`.
5. The `db` network is internal, so PostgreSQL is not directly reachable from outside. Only the frontend publishes an application port.
6. Image names and tags come from `BACKEND_IMAGE`, `FRONTEND_IMAGE` and `IMAGE_TAG`.
7. The override file is for developer machines only.
8. Git attributes enforce LF line endings for shell scripts through `.gitattributes`.

The published frontend and backend images have been tested in a separate Compose project using `--no-build`. The test confirmed that the published images can start with PostgreSQL and successfully process a form submission.

### Group 4 – VM deployment and CI/CD

Ready to review and adopt:

- `.github/workflows/ci.yml`
- `RUNBOOK.md`
- `docker-compose.yml`

1. GitHub Actions runs backend and frontend checks, Docker Compose smoke tests, and publishes frontend and backend images to GHCR.
2. Images are tagged with a commit-specific tag such as `sha-0e1c3f8`; version tags are also supported for version releases.
3. The workflow builds and publishes `linux/amd64` and `linux/arm64` images.
4. The latest verified workflow run (#9) completed successfully, including both image publishing jobs.
5. The `deploy` job remains a disabled placeholder. Its intended steps are documented in the workflow comments. It expects a GitHub Environment named `production` with secrets for host, user, SSH key and known hosts.
6. No production hostnames or SSH keys are stored in the repository.
7. Deployment procedure:
   - Pull the selected images using `docker compose -f docker-compose.yml pull`.
   - Run database migrations using `docker compose -f docker-compose.yml run --rm migrate`.
   - Start or update the application using `docker compose -f docker-compose.yml up -d`.
8. Rollback uses the previous known-good `IMAGE_TAG`.
9. Never use `docker compose down -v` during normal deployment or rollback. It deletes named volumes and can destroy database data.
10. On the VM, keep `.env` outside version control with restrictive permissions, such as mode `600`.
11. Take a PostgreSQL backup before each production deployment.
12. If host-level Nginx terminates TLS in front of the stack, bind the application to a loopback port and configure `TRUST_PROXY` appropriately.
13. GHCR packages are private by default. The VM needs a read-only token for `docker login ghcr.io`, or the packages must be made public.
14. The separate local published-image test is a deployment baseline, not evidence that the cloud VM has already been deployed.
15. **Registry decision pending:** Confirm with the project lead whether GHCR is accepted or whether the workflow must publish to the originally specified Docker Hub repositories.

### Group 5 – Testing, quality and demo

1. Test commands and results: `TEST_REPORT.md`.
2. The report documents backend and frontend automated test results, PostgreSQL integration, CI, published images and the separate published-image Compose test.
3. Demo instructions: root `README.md#quick-start`.
4. Use the evidence checklist in Section 6 to prepare screenshots and supporting terminal output.
5. Database-down and backend-down demonstrations should be performed only in a controlled test environment.
6. Requests can be traced end to end using the `X-Request-Id` returned in error responses and recorded in backend logs.

---

## 9. Final handover status

### Completed

- Frontend and backend implementation.
- PostgreSQL integration and migration.
- User accounts and dashboards.
- Admin console.
- Dockerfiles and Docker Compose integration.
- Application health checks and service networking.
- Frontend and backend image builds.
- ARM64 image build and emulation tests.
- GitHub Actions CI validation.
- GHCR image publishing.
- Published image pull and inspection.
- Independent published-image Compose deployment.
- HTTP health and version verification.
- Authenticated form submission against the published application.
- PostgreSQL record verification.
- Persistence verification after frontend and backend container recreation.
- Test report update.

### Remaining for the next stage

1. Complete and save outstanding screenshot evidence.
2. Confirm the approved container registry with the project lead.
3. Group 4 to provision the cloud VM and complete production deployment.
4. Group 4 to configure production secrets and activate the deployment workflow after approval.
5. Group 5 to perform independent testing and final demo review.

**Final handover statement:** Group 3's Docker integration, CI validation, container image publishing and published-image integration verification have been completed. The application has a tested deployment baseline using PostgreSQL and published container images. Production cloud VM deployment remains the responsibility of Group 4, with final registry approval still to be confirmed.