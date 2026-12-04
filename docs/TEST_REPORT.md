# FormFlow Test Report

Date: 2026-12-04. Code under test: branch `main`, commits `40315c7` through `c47f926` plus the documentation commit that adds this file. The `/api/version` result in row 3 and the footer in section 6 were captured from images rebuilt at `f842d14` (same application code as the phase 6 build); the commit shown is the `GIT_SHA` build argument.

## 1. Summary

| Area | Result |
|---|---|
| Backend lint (`npm run lint`) | Pass |
| Backend tests (`npm test`) | 121 of 121 pass, 10 files |
| Backend coverage (`npm run test:coverage`) | Lines 97.31%, statements 96.71%, branches 92.96%, functions 95.94% |
| Backend `npm audit --omit=dev` | 0 vulnerabilities |
| Frontend lint, tests, build | Pass; 46 of 46 tests, 3 files |
| Frontend `npm audit --omit=dev` | 0 vulnerabilities |
| Same commands in the CI image (`node:26`, Node 26.14.0, npm 11.21.3, Debian 13) | All pass, identical counts |
| Docker Compose end to end (section 5) | All checks pass |
| Fresh clone with only `.env` filled in | Stack healthy, submission stored, database not exposed |
| Browser check (Chrome, desktop) and headless Chrome at 360, 768, 1024, 1440 px | Pass |

## 2. Environment

| Item | Version |
|---|---|
| Host OS | Ubuntu 26.04.1 LTS |
| Docker, Compose | 29.1.3, 2.40.3 |
| Node.js (local), npm | 24.3.0, 11.7.0 |
| Node.js (containers and CI) | 26 (`node:26-alpine3.24`, `node:26`) |
| MongoDB (containers and tests) | 8.0.38 (`mongo:8.0.38-noble`; `mongodb-memory-server` pinned to the same version) |
| Nginx | `nginxinc/nginx-unprivileged:1.30-alpine` |

The host already runs Apache on port 80, so the local `.env` used `HTTP_PORT=8080` (DECISIONS D-21). Every `http://localhost` command from the brief below therefore uses port 8080. On a host where port 80 is free the default `.env.example` value (80) applies unchanged.

## 3. Backend tests

Commands: `cd backend && npm ci && npm run lint && npm run test:coverage && npm audit --omit=dev`.

Integration tests run against a real `mongod` 8.0.38 started by `mongodb-memory-server`. Mongoose is never mocked in integration tests.

| File | Tests | What it covers |
|---|---|---|
| `tests/unit/config.test.js` | 25 | Defaults, empty strings treated as unset, URI built from components with URL encoded credentials, `MONGO_PASSWORD_FILE`, database name taken from `MONGODB_URI`, every invalid variable rejected, secret values never echoed |
| `tests/unit/http.test.js` | 15 | Health 200 and 503 with a fake database, live endpoint always 200, version from env and defaults, 404 envelope, 405 with `Allow`, request id generated, propagated and sanitised, no `X-Powered-By` |
| `tests/unit/errorHandler.test.js` | 15 | Mapping of zod, body-parser, Mongoose, validator (code 121) and MongoDB network errors; unknown errors hidden behind `INTERNAL_ERROR`; email masking |
| `tests/unit/migrations.test.js` | 2 | Migration 001 limits and indexes match the current schema module (drift guard) |
| `tests/integration/submissions.test.js` | 28 | Health with a real database; 201 with body shape, `Location`, normalised stored values and exact stored fields; limits at the boundary; every field missing, empty, whitespace only, too short, too long, wrong type, invalid email; all errors at once; unknown field; array body; direct inserts rejected by the collection validator |
| `tests/integration/hardening.test.js` | 23 | Operator injection (`$gt`, `$ne`, `$regex`, `$where`, `__proto__`, `constructor`); malformed JSON and JSON primitives; 415 for other content types, no body and unsupported charset; 413 over 16 kB; 405 on list and read paths; helmet headers; CORS only in development and only for the allowlist; 429 with `Retry-After` after the threshold; per IP limiting through `X-Forwarded-For`; 500 without stack, URI, password or paths; logs never contain name, email, message, authorization or cookie |
| `tests/integration/dbDown.test.js` | 3 | Database never reachable: health 503, live 200, POST 503 in under 3 s with nothing leaked; API started before the database connects once it appears; outage after startup: 503 within 3 s, then automatic recovery and a successful POST |
| `tests/integration/migrations.test.js` | 5 | First run creates the validator (strict, error) and both indexes; second run is a no op; crash recovery reapplies safely; a collection created without a validator is repaired; duplicate or malformed migrations rejected |
| `tests/integration/migrateCli.test.js` | 2 | `src/migrate.js` as a process: exit 0 twice with one record; exit 1 without leaking the URI when the database is unreachable |
| `tests/integration/server.test.js` | 3 | `src/server.js` as a process: invalid config exits 1 with a clear message and no secret; graceful shutdown on `SIGTERM` and `SIGINT` exits 0 |

Coverage by file (lines, branches):

| File | Lines | Branches |
|---|---|---|
| `src/config/index.js` | 98% | 100% |
| `src/db/connection.js` | 97.67% | 95.45% |
| `src/db/migrate.js` | 95.45% | 78.57% |
| `src/middleware/errorHandler.js` | 92.59% | 92.3% |
| `src/controllers/*`, `src/services/*`, `src/models/*`, `src/validation/submissionSchema.js`, other middleware | 100% | 100% |
| `migrations/001-create-submissions.js` | 90% | 76.92% |

`src/server.js` and `src/migrate.js` are process entry points. They are tested by spawning them (`server.test.js`, `migrateCli.test.js`) and are excluded from in process coverage. The uncovered lines are the `headersSent` branch of the error handler and the concurrent `NamespaceExists` path in migration 001.

## 4. Frontend tests

Commands: `cd frontend && npm ci && npm run lint && npm test && npm run build`.

| File | Tests | What it covers |
|---|---|---|
| `src/validation/validate.test.js` | 18 | Every client rule matches the backend messages and limits; normalisation |
| `src/api/client.test.js` | 13 | Relative URLs only; envelope mapped to field errors; non JSON 502, 503, 504, 500 and 429 pages tolerated; invalid JSON tolerated; network error; 10 second timeout; caller abort; 2xx without JSON |
| `src/App.test.jsx` | 15 | Branding, heading, release version in the footer (hidden when the API is unreachable); field named `message`; empty submit blocked with errors, `aria-invalid`, `aria-describedby` and focus on the first invalid field; whitespace and bad email blocked; errors clear as fields become valid; `maxLength` limits; busy state (`aria-busy`, disabled button, read only fields, "Sending..."); no duplicate submit by second click or Enter; normalised JSON sent once; success clears the form and announces through `aria-live`; server field errors shown next to fields with input kept; friendly messages for 503, Nginx 502 HTML, 429, 500 and an unreachable backend |

## 5. End to end checks (Docker Compose)

Commands from the brief, run with `HTTP_PORT=8080`. Response headers are shortened to the relevant ones; passwords were masked in the captured output.

| # | Command | Expected | Result |
|---|---|---|---|
| 1 | `docker compose up -d --build` then `docker compose ps -a` | All healthy, `migrate` exited 0 | `backend`, `frontend`, `mongo` healthy; `migrate` `Exited (0)`; mongo init logged `created user "formflow_app" with readWrite on "formflow"` |
| 2 | `curl -i http://localhost:8080/api/health` | 200 | `200 OK` `{"status":"ok","checks":{"database":"up"},...}` with `X-Request-Id` (32 hex characters from Nginx) |
| 3 | `curl -i http://localhost:8080/api/version` | Version and commit from CI variables | `200 OK` `{"version":"1.0.0","commit":"f842d14e07ab13079d00873853c82c343ba8ee95","buildTime":"2026-12-04T09:45:49Z","environment":"production"}` |
| 4 | Valid POST (John Doe) | 201 with `Location` | `201 Created`, `Location: /api/submissions/6b122ac3e0db20a6bb6a602d`, body with `id`, normalised fields and `createdAt` |
| 5 | POST `{"name":"","email":"bad"}` | 400 with field details | `400` `VALIDATION_ERROR` with `name`, `email` and `message` details |
| 6 | POST with `"email":{"$gt":""}` | 400, nothing stored | `400` `VALIDATION_ERROR` `{"field":"email","message":"Email must be a string"}` |
| 7 | `mongosh` as the app user: latest 3 submissions | Records with normalised values | Records show `name`, lowercase `email`, `message`, `schemaVersion: 1`, `createdAt`, `updatedAt`, no `__v` |
| 8 | `docker compose restart backend` then health and count | 200, record still present | `200 ok`; count unchanged (2) |
| 9 | `docker compose down && docker compose up -d` (no `-v`) | Record still present | All healthy again; count unchanged (2); `migrate` logged `"applied":[],"skipped":1` (no op) |
| 10 | `docker compose stop mongo` then health | 503 degraded | `503` `{"status":"degraded","checks":{"database":"down"},...}` |
| 11 | POST while the database is down | Fast 503 | `503` `SERVICE_UNAVAILABLE` with `Retry-After: 5` in **0.048 s** |
| 12 | 20 s into the outage: container state | Backend not restarted | Backend `Up (healthy)`, `RestartCount` 0 |
| 13 | `docker compose start mongo`, wait 10 s, health | 200, recovered | `200 ok`; backend log `disconnected` then `connected` and `reconnected`; a new POST returned `201` |
| 14 | `docker compose stop backend` then health | JSON 503 from Nginx | `503` `Content-Type: application/json`, `Retry-After: 5`, `SERVICE_UNAVAILABLE` envelope |

Additional checks:

| Check | Result |
|---|---|
| `GET /` headers | `Content-Security-Policy` (self only, `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cache-Control: no-cache`, `Server: nginx` (no version) |
| SPA deep link `/some/deep/link` | `200` `text/html`, `no-cache` |
| Hashed asset `/assets/index-*.js` | `Cache-Control: public, max-age=31536000, immutable`, `Content-Encoding: gzip` |
| `GET /api/nope`, `DELETE /api/health` | `404 NOT_FOUND`; `405` with `Allow: GET, HEAD` |
| 40 kB POST | `413` JSON `PAYLOAD_TOO_LARGE` (from Nginx) |
| API CSP | `default-src 'none';frame-ancestors 'none'` |
| Production file only (`-f docker-compose.yml`) | Only the frontend publishes a port; MongoDB shows `27017/tcp` (internal only) |
| Container users | Backend `uid=1000(node)`, frontend `uid=101(nginx)` |
| App user privileges | `collMod` refused (`Unauthorized`); `admin` database not readable |
| Migration user privileges | `collMod` allowed (`ok=1`) |
| Direct insert of an invalid document as the app user | Rejected by the collection validator (code 121) |
| Image labels | `org.opencontainers.image.version`, `.revision` (full SHA), `.created` present |
| Upgrade of an existing volume to add the migration user (RUNBOOK) | Init script rerun as root: existing user left unchanged, migration user created; redeploy healthy; data intact |
| Backup, dry run, restore (RUNBOOK commands) | `mongodump` exit 0; dry run "archive readable"; restore into the live database kept the count unchanged (duplicates skipped) |
| Fresh `git clone`, `.env` from `.env.example` with new passwords, `-f docker-compose.yml up -d --build` (separate project name and port) | All healthy, both users created by the init script, POST `201`, page `200` |

## 6. Browser checks

| Check | Result |
|---|---|
| Page load in Chrome at `http://localhost:8080/` | Renders under the CSP; no console messages or CSP violations after reload |
| Footer | "Version 1.0.0 (f842d14)" |
| Empty submit | Errors under each field, focus moved to Name, form level message |
| Valid submit | "Thank you! Your message has been sent." Form cleared. Record present in MongoDB with the email lowercased |
| Submit with the backend stopped | "Our service is temporarily unavailable. Your message was not sent." Input kept |
| Responsive layout (headless Chrome, exact viewports) | 360 px and 768 px: single column, full width fields and button; 1024 px and 1440 px: introduction beside the form. No horizontal scrolling. Inputs at least 44 px high, button 48 px |

The interactive Chrome window could not be resized below desktop width on this machine (window manager), so the narrow layouts were checked with headless Chrome at exact viewport sizes instead. Real device testing on Android and iOS is listed in the handover evidence checklist.

## 7. Defects found and fixed during testing

| Found by | Defect | Fix |
|---|---|---|
| Integration tests | With `autoIndex` on outside production, Mongoose could create `submissions` without a validator while migration 001 ran | `autoIndex` off everywhere; migration tolerates concurrent creation (D-19) |
| Migrate CLI test | `MONGODB_URI` with a database name was ignored in favour of `MONGO_DB` | Database name taken from the URI when present |
| Compose end to end | `readWrite` cannot run `collMod`, contrary to the original ADR text | Separate migration user with `dbAdmin` (D-20); ADR corrected |
| Compose end to end | Bodies over 32 kB got Nginx's HTML 413 page | JSON envelope for 413 at Nginx |
| Compose end to end | Helmet merged HTML oriented CSP defaults into JSON responses | Minimal API CSP (`useDefaults: false`) |
| Code review during phase 5 | A regex lookbehind would break parsing on older iOS Safari | Same regex as the backend (zod), no lookbehind |

## 8. Known limitations

* The rate limiter uses an in memory store, so limits are per backend instance (D-11).
* `actionlint` was not available on the development machine. The workflow was parsed and checked structurally, and every command it runs was executed in the `node:26` image (section 1). It has not yet run on GitHub.
* No TLS in this stack; HSTS and certificates belong at the deployment edge (Group 4).
* Accessibility was checked with automated tests (labels, roles, `aria-invalid`, `aria-describedby`, `aria-live`, `aria-busy`, focus management) and by computing WCAG contrast ratios for every colour pair in the design tokens (lowest text pair 5.9:1, input borders 4.8:1, all AA). No screen reader session, manual keyboard walkthrough or external audit was done; these are in the handover evidence checklist.
