# FormFlow Test Report

Date: 2026-12-04, updated 2026-12-07 for the admin console (section 9) and for the move to PostgreSQL (section 10), and 2026-12-08 for user accounts, the user dashboard and the rebuilt admin console (section 11). Sections 1 to 4 show the current results. Sections 5 to 9 were run while FormFlow used MongoDB; section 10 repeats the checks that depend on the database against PostgreSQL. Code under test: branch `main`, commits `40315c7` through `c47f926` plus the documentation commit that adds this file. The `/api/version` result in row 3 and the footer in section 6 were captured from images rebuilt at `f842d14` (same application code as the phase 6 build); the commit shown is the `GIT_SHA` build argument.

## 1. Summary

| Area | Result |
|---|---|
| Backend lint (`npm run lint`) | Pass |
| Backend tests (`npm test`) | 262 of 262 pass, 19 files, against a real PostgreSQL 18.7 (194 before user accounts, 167 on MongoDB) |
| Backend coverage (`npm run test:coverage`) | Lines 98.05%, statements 96.65%, branches 91.02%, functions 97% |
| `npx drizzle-kit check` | "Everything's fine" (migrations 0000 to 0003) |
| Backend `npm audit --omit=dev` | 0 vulnerabilities |
| Frontend lint, tests, build | Pass; 286 of 286 tests, 12 files (64 before user accounts), including axe checks of every screen |
| Frontend coverage (`npm run test:coverage`) | Lines 91.59%, statements 90.54%, branches 88.64%, functions 91.68% |
| Frontend `npm audit --omit=dev` | 0 vulnerabilities |
| Same commands in the CI image (`node:26`, Node 26.14.0, npm 11.21.3, Debian 13) | All pass, identical counts |
| Docker Compose end to end (section 5) | All checks pass |
| Fresh clone with only `.env` filled in | Stack healthy, submission stored, database not exposed |
| Browser check (Chrome, desktop) and headless Chrome at 360, 768, 1024, 1440 px | Pass |
| Admin console in Chrome (desktop) and headless Chrome at 390 px, against the real local database | Pass (section 9), repeated in Chrome on PostgreSQL (section 10) |
| Move to PostgreSQL: data copy, least privilege, backup and restore (section 10) | All checks pass; 10 messages and 2 accounts copied, every field identical |

## 2. Environment

| Item | Version |
|---|---|
| Host OS | Ubuntu 26.04.1 LTS |
| Docker, Compose | 29.1.3, 2.40.3 |
| Node.js (local), npm | 24.3.0, 11.7.0 |
| Node.js (containers and CI) | 26 (`node:26-alpine3.24`, `node:26`) |
| PostgreSQL (containers and tests) | 18.7 (`postgres:18.7-alpine3.24`; `embedded-postgres` 18.7.0-beta.19 bundles the same server release) |
| Drizzle ORM, drizzle-kit, pg | 0.45.4, 0.31.11, 8.23.1 |
| MongoDB (before 2026-12-07) | 8.0.38 (`mongo:8.0.38-noble`) |
| Nginx | `nginxinc/nginx-unprivileged:1.30-alpine` |

The host already runs Apache on port 80, so the local `.env` used `HTTP_PORT=8080` (DECISIONS D-21). Every `http://localhost` command from the brief below therefore uses port 8080. On a host where port 80 is free the default `.env.example` value (80) applies unchanged.

## 3. Backend tests

Commands: `cd backend && npm ci && npm run lint && npm run test:coverage && npm audit --omit=dev`.

Integration tests run against a real PostgreSQL 18.7, one server per test file, started by `embedded-postgres`. The database is never mocked in integration tests.

| File | Tests | What it covers |
|---|---|---|
| `tests/unit/config.test.js` | 22 | Defaults, empty strings treated as unset, `DATABASE_URL` or `DB_*` components, `DB_PASSWORD_FILE`, `DB_SSL`, production requires credentials, every invalid value reported at once |
| `tests/unit/http.test.js` | 15 | Health 200 and 503 with a fake database, live endpoint, version, security headers, 404 and JSON errors |
| `tests/unit/errorHandler.test.js` | 22 | Mapping of zod and body-parser errors, PostgreSQL constraint codes (23514, 23502, 22001) to 400, connection failures (network codes, SQLSTATE class 08, shutdown codes, pool timeouts) to 503; unknown errors hidden behind `INTERNAL_ERROR`; logged errors never carry query values or row data |
| `tests/unit/migrations.test.js` | 3 | No drift: drizzle-kit finds nothing to generate; the frozen SQL holds the current limits; the journal lists every migration with its hash, oldest first |
| `tests/unit/admin.test.js` | 12 | scrypt hash format and parameters, token hashing, admin filter SQL (LIKE escaping, date ranges, read status) rendered by Drizzle |
| `tests/integration/submissions.test.js` | 42 | Health with a real database; 201 with UUID version 7 ids; normalisation; every validation rule, including Unicode counting; every CHECK constraint refuses bad rows written directly; index scans in both list orders (EXPLAIN) |
| `tests/integration/hardening.test.js` | 24 | Operator injection attempts (`$gt`, `$ne` and similar) refused, query strings treated as text; body limits; a real duplicate key error leaks no row data to the response or log |
| `tests/integration/dbDown.test.js` | 3 | Database never reachable: health 503, live 200, fast 503 that leaks nothing; connects once PostgreSQL appears; outage during operation answered within 3 s, then recovery |
| `tests/integration/migrations.test.js` | 7 | First run applies all files, second run applies none; two runners at once (advisory lock); edited applied file refused; unknown newer migration tolerated; admin table constraints refuse bad rows. (The app role's missing schema rights are checked on the Compose stack, section 10, and in CI.) |
| `tests/integration/migrateCli.test.js` | 2 | `src/migrate.js` as a process: exit 0 twice, exit 1 without leaking the URL when the database is unreachable |
| `tests/integration/server.test.js` | 3 | `src/server.js` as a process: invalid config exits 1, graceful shutdown with exit 0 on `SIGTERM` and `SIGINT` |
| `tests/integration/admin.test.js` | 29 | Sign in, sessions, expired session cleanup, list, filters, LIKE wildcards matched literally, mark as read once, stats bucketed by IANA time zone on a fixed clock, CSV export of 10,050 rows in batches |
| `tests/integration/adminCli.test.js` | 4 | `src/admin.js` as a process: create, list, disable, enable and reset; weak passwords and bad usernames refused; password never printed; clear message when the migrations have not run |
| `tests/unit/permissions.test.js` | 9 | Every role maps to the right capabilities per realm, unknown roles get none; strict schemas for profile changes (`PATCH /api/auth/me`) and bulk read ids |
| `tests/unit/userAuth.test.js` | 7 | Password rules (length counted in Unicode characters, common password list), browser label from the User-Agent, cursor encoding |
| `tests/integration/userAuth.test.js` | 16 | Register (same answer for new and existing addresses), sign in, session rotation, password change ends other sessions, sessions list and revoke, delete account keeps messages unlinked, cross site and JSON rules, realm isolation both ways, rate limits, log privacy |
| `tests/integration/me.test.js` | 22 | Own messages only, `404` for another account's id, keyset paging, search and filters, stats by time zone, activity feed, reading never sets `read_at`, no `read_by` exposed, admin user list, detail, deactivate and reactivate |
| `tests/integration/dashboards.test.js` | 13 | Profile and preference changes (defaults, emoji names, unknown fields refused, CHECK constraints), bulk mark as opened (first reader kept, limits, staff only), new stats fields, log privacy, `503` when the database is down |
| `tests/integration/importMongo.test.js` | 7 | MongoDB export decoding, deterministic UUIDs, dry run writes nothing, copy with times, read tracking and working passwords, rerun adds nothing, one bad row rolls back everything without printing its content |

Coverage by file (lines, branches):

| File | Lines | Branches |
|---|---|---|
| `src/config/index.js` | 97.72% | 100% |
| `src/db/connection.js` | 97.72% | 84.61% |
| `src/db/migrate.js` | 100% | 100% |
| `src/db/errors.js` | 100% | 87.5% |
| `src/middleware/errorHandler.js` | 92% | 91.3% |

`src/server.js` and `src/migrate.js` are process entry points. They are tested by spawning them (`server.test.js`, `migrateCli.test.js`) and are excluded from in process coverage. The uncovered lines are the `headersSent` branch of the error handler and the concurrent `NamespaceExists` path in migration 001.

## 4. Frontend tests

Commands: `cd frontend && npm ci && npm run lint && npm run test:coverage && npm run build`.

| File | Tests | What it covers |
|---|---|---|
| `src/validation/validate.test.js` | 23 | Every client rule matches the backend messages and limits; normalisation |
| `src/api/client.test.js` | 14 | Relative URLs only; envelope mapped to field errors; non JSON 502, 503, 504, 500 and 429 pages tolerated; invalid JSON tolerated; network error; 10 second timeout; caller abort; 2xx without JSON |
| `src/App.test.jsx` | 16 | Branding, heading, release version in the footer (hidden when the API is unreachable); field named `message`; empty submit blocked with errors, `aria-invalid`, `aria-describedby` and focus on the first invalid field; whitespace and bad email blocked; errors clear as fields become valid; `maxLength` limits; busy state (`aria-busy`, disabled button, read only fields, "Sending..."); no duplicate submit by second click or Enter; normalised JSON sent once; success clears the form and announces through `aria-live`; server field errors shown next to fields with input kept; friendly messages for 503, Nginx 502 HTML, 429, 500 and an unreachable backend |
| `src/admin/AdminApp.test.jsx` | 27 | Staff sign in (focus, validation, show password, wrong password and rate limit messages, a user session does not open the console, sign out); overview (five key numbers, trend, latest unread, quick filters, opening a message in place); messages (sender type, delivery and status, opening records once and returns focus, reply link encoded, search, status and sender filters, account filter from the address bar, unknown values ignored, CSV link, bulk mark as opened, paging and page size, empty states, error with retry, expired session); users (list, search, status filter, keyset paging, empty); user detail (counts, history, deactivate only after confirmation, cancel returns focus, reactivate, failure kept in the dialog, unknown account) |
| `src/user/UserApp.test.jsx` | 24 | Route guards (redirect to sign in and back, no open redirect, expired session notice, retry when the server is down); overview; the four view states of "My messages"; keyset paging; detail in the user's time zone with read time but never the staff name; 404 state; new message prefilled with a linked confirmation; activity; registration (all fields checked, emoji counted as one, error summary focused, server field error mapped, auto sign in, neutral notice for an existing address); sign in errors; sessions (this device, sign out one, sign out everywhere behind a dialog that returns focus); preferences saved and applied; wrong current password mapped to its field; delete account behind a password dialog |
| `src/utils/format.test.js` | 27 | Relative times, time zones, durations, previews that never split an emoji, filter query building, realm routing, safe return paths after sign in |
| `src/components/ui/ui.test.jsx` | 23 | Shared components: buttons, fields and counters, error summary, dialog focus trap and focus return, toasts, tables as stacked cards, charts with text summaries and table view, view states |
| `src/router/router.test.jsx`, `src/shell/AppShell.test.jsx`, `src/theme/theme.test.jsx` | 12, 7, 4 | Router and links, shell navigation and focus on page change, theme choice and storage |
| `src/a11y.test.jsx` | 18 | axe (WCAG rules, colour contrast excluded because jsdom has no layout) on every public, user and admin screen, including forms with errors, open dialogs, the message panel and the selection bar; one test proves the helper reports real problems |
| `src/styles/tokens.test.js` | 91 | Every drawn colour pair of both themes and both realms meets WCAG 2.2 AA |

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
| Admin component test | The sender button's accessible name ran the name and email together ("Amina Belloamina@example.com") | A space between the two text spans |
| Admin code review | An email address containing `?` could add headers (for example `bcc`) to the "Reply by email" link | Address percent encoded in the `mailto:` link, covered by a test |
| Admin browser check | Two line clamping on the table cell broke its borders | Clamp moved to an inner element |
| Admin browser check at 390 px | Chart labels shrank to about 7 px | Larger SVG text on small screens |
| Full backend run on the development machine | Seven parallel mongods ran out of memory (process killed) | At most 3 test files in parallel, 60 s mongod launch timeout (D-28) |

## 8. Known limitations

1. The rate limiter uses an in memory store, so limits are per backend instance (D-11).
2. `actionlint` was not available on the development machine. The workflow was parsed and checked structurally, and every command it runs was executed in the `node:26` image (section 1). It has not yet run on GitHub.
3. No TLS in this stack; HSTS and certificates belong at the deployment edge (Group 4).
4. Accessibility was checked with automated tests (labels, roles, `aria-invalid`, `aria-describedby`, `aria-live`, `aria-busy`, focus management) and by computing WCAG contrast ratios for every colour pair in the design tokens (lowest text pair 5.9:1, input borders 4.8:1, all AA). No screen reader session, manual keyboard walkthrough or external audit was done; these are in the handover evidence checklist.

## 9. Admin console checks (2026-12-07)

Run against the Compose stack on the development machine, with the real local database (10 messages) after migration 002. A temporary account `qa_tester` was created for these checks and disabled afterwards; the two messages it opened were set back to New.

| # | Check | Result |
|---|---|---|
| 1 | Back up the database, then `docker compose up -d --build` | Backup taken; migrate log `"applied":["002-admin-console"],"skipped":1`; all 10 messages kept |
| 2 | `docker compose exec backend node src/admin.js create qa_tester` in a real terminal | Hidden prompt asked twice, password never shown, account created |
| 3 | `curl -I /admin` | `200`, `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` |
| 4 | `GET /api/admin/submissions` without a session | `401 UNAUTHORIZED` |
| 5 | Sign in with a wrong password in Chrome | "Incorrect username or password.", password cleared |
| 6 | Sign in with the right password | Dashboard: 10 total, 10 new, 1 today, 10 in the last 7 days; chart busiest day Dec 4 with 9; times in the browser time zone |
| 7 | Open a message | Panel with sender, email, full received time with time zone and UTC, Delivered, first opened by `qa_tester`, reference and full text; row and New count updated |
| 8 | Escape | Panel closes, focus returns to the row |
| 9 | Search "pricing" and status "New only" | One match; filters kept in the address bar |
| 10 | Export CSV through Nginx | `text/csv`, attachment file name, byte order mark, 10 rows plus the header |
| 11 | Headless Chrome at 390 px | No horizontal scrolling; rows become cards; panel full width; chart labels readable |
| 12 | Sign out, then reload `/admin` | Sign in page with "You have signed out."; the old session no longer works |
| 13 | Browser console during all of the above | No errors |

## 10. PostgreSQL checks (2026-12-07)

Run on the development machine after the move from MongoDB, with the full Compose stack (`postgres`, `migrate`, `backend`, `frontend`) and the old `mongo` container still present but untouched.

| Check | Result |
|---|---|
| `docker compose up -d --build`, then `docker compose ps -a` | `postgres`, `backend`, `frontend` healthy; `migrate` `Exited (0)`; health reports `"database":"up"` |
| PostgreSQL server log after the first migration run | No ERROR lines |
| Backup of MongoDB before the move (`mongodump`), checked with a dry run restore | Archive readable |
| Export, then import dry run | Every row passed the table constraints; nothing written |
| Import with `--map` | 10 messages and 2 admin accounts added, "Verified"; map file with 12 entries |
| Independent field by field comparison of MongoDB and PostgreSQL | 90 fields compared, 0 differences; 2 messages marked opened, as before |
| Second export after the import | Identical to the first, so nothing arrived during the move |
| Export from the old volume with a networkless temporary container (runbook procedure) | Identical to the imported export; temporary container removed, volume kept |
| Sign in with the copied `admin` password through Nginx | 200 |
| Stats (Africa/Lagos), list, one message, CSV export, sign out | Total 10, unread 8; CSV has 10 rows; all 200 |
| Public form submission through Nginx | 201 with a UUID version 7 id (test row removed afterwards) |
| Admin console in Chrome (desktop), temporary test account | Dashboard, chart, list and message drawer correct; UUID reference shown; no console errors (account disabled afterwards) |
| App role (`formflow_app`) tries DROP, ALTER, CREATE, TRUNCATE and reading the `drizzle` schema | All refused |
| Migration role owns every table; an unknown role cannot connect | Confirmed |
| `pg_dump` backup, `pg_restore --list`, full restore into a scratch database | 4 table data entries; restore gave 10 messages and 3 accounts; scratch database dropped |
| `npx drizzle-kit check` | "Everything's fine" |
| `npm audit --omit=dev`, both tiers | 0 vulnerabilities |

## 11. User accounts and dashboards (2026-12-08)

Run on the development machine against a throwaway stack: the API on embedded PostgreSQL 18.7 with migrations 0000 to 0003 applied, and the Vite development server. Test data only (one staff account, one test user, three anonymous messages); the live Compose stack and its volume were not touched.

| Check | Result |
|---|---|
| Signed out visit to `/dashboard/submissions` | Redirected to `/login?next=...`; after sign in, back on the requested page |
| Registration with an emoji in the display name | Counted as one character; signed in automatically; dashboard shown |
| New message from the dashboard | Name and email prefilled; confirmation links to the stored message; message linked to the account |
| Preferences (dark theme, Africa/Lagos) | Saved to the account, applied at once, kept after reload |
| Admin overview | Five key numbers, 14 day trend, latest unread with "Open" in place |
| Admin messages: select all new, bulk bar; open the registered user's message | Bulk bar counts correctly; opening records "First opened by staff", Escape closes, focus returns to the sender |
| User side after staff opened the message | Status "read" with the time; no staff name in the response; activity shows "message read" |
| Admin users: list, detail, deactivate with confirmation | Confirmation dialog; account deactivated, the user's session answers `401` at once; reactivated afterwards |
| Every admin and user page at 320 px wide | No horizontal scrolling (the select all box stays visible in the card layout; the theme toggle moves into the menu) |
| Nginx configuration in a throwaway container with the production build | `/dashboard`, `/dashboard/...`, `/account`, `/login`, `/register`, `/admin`, `/admin/users` serve the app with `no-store` (and `noindex` except sign in pages); `/api/...` still proxied |
| CSP | `script-src 'self'`, `style-src 'self'`, no `unsafe-inline`; the build has no inline script or style, and no component uses inline styles |

Added after the owner's approval: frontend coverage (`@vitest/coverage-v8`) and axe checks (`axe-core`), both development only and run in CI. Not done, and listed as open: a screen reader session, Safari and Firefox, and a real phone. The Compose smoke test in CI now covers registration, sign in, the user dashboard API, preferences and the new routes, but has not yet run on GitHub.
