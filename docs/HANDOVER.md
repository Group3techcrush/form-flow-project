# FormFlow Handover

Combined handover for work package 1 (frontend, Group 1) and work package 2 (backend and database, Group 2), with integration notes for Groups 3, 4 and 5.

* Repository: `winny393/form-flow-project`, branch `main`.
* Commits delivered (oldest first):

| Commit | Summary |
|---|---|
| `5d9f3c4` | docs: audit, decisions log, MongoDB ADR; root `.gitignore`; stray root lockfile removed |
| `a5c7422` | feat(backend): Express skeleton with health, version and error handling |
| `1b9af4f` | feat(backend): MongoDB persistence and migrations |
| `80a3562` | feat(backend): hardening and failure mode tests |
| `e9ef352` | fix(frontend): API integration and complete form UX |
| `21bd8a6` | chore(docker): images, Nginx and Compose stack |
| `3bb1cb9` | ci: lint, test, build and publish workflow |
| (this commit) | docs: API, runbook, test report, handover, READMEs |

## 1. Features delivered

### Frontend (work package 1)

* Landing screen with FormFlow branding, navigation, heading and introduction; footer with the deployed version and commit.
* Form with Name, Email, Message and Submit. Client validation (required, email format, length limits identical to the backend), loading state, duplicate submit protection, clear success and error messages, form cleared on success.
* Field level errors with `aria-invalid` and `aria-describedby`; status messages in an `aria-live` region; visible focus; 44 px touch targets; reduced motion support; WCAG AA contrast.
* Responsive from 360 px (single column) to desktop (introduction beside the form).
* Relative API paths only (`/api/...`). Nginx serves the app and proxies `/api/`.
* Friendly messages for an unreachable backend, a 503, rate limiting and timeouts.

### Backend and database (work package 2)

* `GET /api/health` (real database ping, 503 when the database is down), `GET /api/health/live` (liveness), `GET /api/version` (CI supplied version, commit, build time), `POST /api/submissions`.
* Consistent JSON error envelope and status codes (400, 404, 405, 413, 415, 429, 500, 503) with a request id on every response.
* Server side validation and normalisation; strict schema that blocks operator injection; 16 kB body limit; rate limit; security headers.
* Configuration from environment variables, validated at startup; `.env` ignored by Git; placeholder only `.env.example` files.
* No stack traces, connection strings or secrets in responses; logs redact credentials and never contain submission content or email addresses.
* Recovery after database outages without restarts; graceful shutdown.
* MongoDB with a server side validator, versioned idempotent migrations, a persistent named volume, least privilege users, and data that survives backend and full stack restarts.

## 2. Final API contract

Full contract with examples for every status code: [API.md](API.md). Summary:

| Method and path | Success | Errors |
|---|---|---|
| `GET /api/health` | `200 {"status":"ok","checks":{"database":"up"},"uptime":..,"timestamp":..}` | `503 {"status":"degraded","checks":{"database":"down"},..}` |
| `GET /api/health/live` | `200 {"status":"ok",..}` | none |
| `GET /api/version` | `200 {"version","commit","buildTime","environment"}` | none |
| `POST /api/submissions` | `201` with `Location` and `{"id","name","email","message","createdAt"}` | `400`, `413`, `415`, `429`, `503`, `500` |

Field rules: `name` 2 to 100 (whitespace collapsed), `email` valid and at most 254 (lowercased), `message` 10 to 2000; all strings, all required, no other fields.

## 3. Data model and migrations

* Database `formflow`, collection `submissions`: `_id`, `name`, `email`, `message`, `schemaVersion` (1), `createdAt`, `updatedAt`. Indexes `{ createdAt: -1 }` and `{ email: 1, createdAt: -1 }`.
* Enforced three times: zod in the API, Mongoose in the model, `$jsonSchema` validator on the collection (`strict`, `error`, `additionalProperties: false`).
* Migrations: `backend/migrations/`, run by `npm run migrate` or the `migrate` Compose service, recorded in the `migrations` collection. Idempotent; safe on every deploy. Append only, backward compatible changes only (see [RUNBOOK.md](RUNBOOK.md#migrations)).
* Users: root (bootstrap only), `formflow_app` (`readWrite`, used by the API), `formflow_migrate` (`readWrite` + `dbAdmin`, used only by migrations). Created by `mongo/init/01-create-app-user.js` on first start.
* Why MongoDB instead of PostgreSQL, and how each PostgreSQL requirement is met: [adr/0001-use-mongodb.md](adr/0001-use-mongodb.md).

## 4. Environment variables

Root `.env` (Compose), names and purpose only; values are in `.env.example` as placeholders:

| Variable | Purpose |
|---|---|
| `BACKEND_IMAGE`, `FRONTEND_IMAGE`, `IMAGE_TAG` | Which images to run; `IMAGE_TAG` selects the release for deploy and rollback |
| `HTTP_PORT` | Host port for the website (default 80) |
| `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD` | MongoDB bootstrap user |
| `MONGO_DB` | Application database name |
| `MONGO_APP_USER`, `MONGO_APP_PASSWORD` | API database user (`readWrite`) |
| `MONGO_MIGRATE_USER`, `MONGO_MIGRATE_PASSWORD` | Migration database user (`readWrite` + `dbAdmin`) |
| `LOG_LEVEL` | Backend log level |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | Submission rate limit |
| `TRUST_PROXY` | Number of reverse proxies in front of the backend |
| `APP_VERSION`, `GIT_SHA`, `BUILD_TIME` | Release metadata baked into images at build time |

Backend specific variables: [../backend/README.md](../backend/README.md#configuration). Frontend: [../frontend/README.md](../frontend/README.md#environment-variables).

## 5. Test evidence

Full report: [TEST_REPORT.md](TEST_REPORT.md). In short: backend 121 tests (97.3% line coverage) against a real MongoDB; frontend 46 tests; lint and `npm audit` clean on both tiers; every end to end check from the brief passes, including persistence across restarts, a 503 in 48 ms while the database is down, automatic recovery, and a clean clone bring up.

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
| 9 | Record stored in MongoDB | `docker compose exec mongo mongosh -u "$MONGO_APP_USER" -p --authenticationDatabase formflow formflow --eval 'db.submissions.find().sort({createdAt:-1}).limit(3)'` |
| 10 | Backend down message in the UI | `docker compose stop backend`, submit, then `docker compose start backend` |
| 11 | Network tab showing a relative request | DevTools Network: request URL `/api/submissions` on the same origin, status 201 |
| 12 | Health endpoint up | `curl -i http://<host>/api/health` |
| 13 | Health endpoint degraded | `docker compose stop mongo; curl -i http://<host>/api/health` (expect 503), then `docker compose start mongo` |
| 14 | Version endpoint and footer version | `curl -s http://<host>/api/version` and the page footer |
| 15 | Validation error response | `curl -i -X POST ... -d '{"name":"","email":"bad"}'` |
| 16 | Injection attempt rejected | `curl -i -X POST ... -d '{"name":"Eve Example","email":{"$gt":""},"message":"Injection attempt payload"}'` |
| 17 | Containers healthy, migrate exited 0 | `docker compose ps -a` |
| 18 | Database port not published | `docker compose -f docker-compose.yml ps` (mongo shows `27017/tcp` with no host mapping) |
| 19 | Persistence after full restart | `docker compose down && docker compose up -d`, then the query from item 9 |
| 20 | Test runs | `npm test` in `backend/` and `frontend/`, and `npm run test:coverage` summary |
| 21 | CI run | GitHub Actions run page for `main` with all jobs green (after the first push) |
| 22 | Images with traceability labels | `docker image inspect <image> --format '{{json .Config.Labels}}'` or the GHCR package page |
| 23 | Keyboard only use | Tab through the form, submit with Enter; focus outline visible |

## 7. Known issues and limitations

* Rate limiting is per backend instance (in memory). Use a shared store before running more than one backend replica.
* No TLS in this stack. HTTPS, HSTS and certificates belong at the deployment edge.
* If another reverse proxy sits in front of the frontend container, set `TRUST_PROXY=2` so rate limiting sees real client IPs.
* MongoDB runs as a single node (no replica set), so multi document transactions are not available (not needed today).
* The CI workflow has not yet run on GitHub; it was validated locally (see the test report).
* MongoDB creates users only when the volume is empty. Changing passwords in `.env` later needs the runbook procedure.
* No admin interface to read submissions; data is read with `mongosh` for now (see `DECISIONS.md` D-14 for the proposed authenticated endpoint).

## 8. Integration notes

### Group 3 (Docker integration)

Ready to review and adopt: `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/nginx/security-headers.conf`, `docker-compose.yml`, `docker-compose.override.yml`, `mongo/init/`, `.env.example`.

* Backend, migrate and frontend run as non root users with read only root filesystems, `no-new-privileges` and all capabilities dropped. MongoDB uses the official image defaults (it needs a writable data directory).
* Health checks: mongo (`mongosh` ping), backend (`/api/health/live`), frontend (`/healthz`). Startup order uses `service_healthy` and `service_completed_successfully`.
* Networks: `db` is internal (MongoDB unreachable from outside); only the frontend publishes a port.
* Image names and tags come from `BACKEND_IMAGE`, `FRONTEND_IMAGE` and `IMAGE_TAG`.
* The override file is for developer machines only.

### Group 4 (VM deployment and CI/CD)

Ready to review and adopt: `.github/workflows/ci.yml` and [RUNBOOK.md](RUNBOOK.md).

* CI already lints, tests, smoke tests the stack and publishes `ghcr.io/<owner>/formflow-backend` and `formflow-frontend` tagged `sha-<short sha>` (main) and `<version>` (tags `v*`). Owner names are lowercased for GHCR.
* The `deploy` job is a disabled placeholder with the intended steps in comments. It expects a GitHub Environment `production` with secrets for host, user, SSH key and known hosts. No real hostnames or keys are in the repository.
* Deploy: `docker compose -f docker-compose.yml pull`, `run --rm migrate`, `up -d`. Rollback: same with the previous `IMAGE_TAG`. Never `down -v`.
* On the VM, keep `.env` outside version control with mode 600, and take a `mongodump` before each deploy (runbook commands).
* If a host level Nginx terminates TLS in front of the stack, set `HTTP_PORT` to a loopback port (for example `127.0.0.1:8080`) and `TRUST_PROXY=2`.
* GHCR packages are private by default; the VM needs a read only token (`docker login ghcr.io`) or the packages must be made public.

### Group 5 (testing and quality, and the demo)

* Test commands and results: [TEST_REPORT.md](TEST_REPORT.md). The end to end commands there can be replayed on the VM.
* Demo script: see the root [README.md](../README.md#quick-start) and the evidence checklist above. The failure demos (database down, backend down) recover without restarting anything else.
* Requests can be traced end to end by the `X-Request-Id` shown in error responses and backend logs.
