# FormFlow Repository Audit

Audit date: 2026-12-03
Audited revision: `013f5a8` ("formflow project") on `main`, plus one uncommitted change to `frontend/package-lock.json`.

## 1. Method

1. Read every tracked file in the repository (14 files, all under `frontend/` plus a root `package-lock.json`).
2. Checked raw bytes of `frontend/index.html` and `frontend/vite.config.js` with `od -c` to confirm the reported doctype problem.
3. Exported `HEAD` into a scratch directory and ran `npm ci`, `npm run build`, `npm run lint` and `npm audit` there, so the working tree was not modified.
4. Checked the installed Vite type definitions (`node_modules/vite/dist/node/index.d.ts`) to confirm whether the `devtools` config option exists.
5. Checked current registry versions with `npm view` and the Node.js release index for the active LTS line.

### Toolchain observed

| Tool | Version |
|---|---|
| Node.js (local) | 24.3.0 |
| npm (local) | 11.7.0 |
| Node.js active LTS | 26.x ("Lithium"), 26.14.0 at audit time |
| Docker / Compose | 29.1.3 / 2.40.3 |
| Vite (installed by lockfile) | 8.4.1 |

### Build verification of the current frontend (clean copy of `HEAD`)

| Command | Result |
|---|---|
| `npm ci` | Pass, 0 vulnerabilities |
| `npm run build` | Pass, 17 modules, JS bundle 220 kB (69 kB gzip) |
| `npm run lint` | Pass, no findings |
| `npm audit` | 0 vulnerabilities |

## 2. Findings

Severity scale: Critical (blocks the demo or the work package), High (functional or security defect), Medium (quality, accessibility or maintainability gap that a reviewer would flag), Low (cosmetic or housekeeping).

| ID | Area | Severity | File and line | Problem | Fix |
|---|---|---|---|---|---|
| F-01 | Frontend | Low (reported issue not reproduced) | `frontend/index.html:1`, `frontend/vite.config.js:12` | Reported: doctype commented out with `//`. Not confirmed: line 1 is a valid `<!doctype html>` in both `HEAD` and the working tree (verified byte by byte). The stray `//` actually exists as the last line of `vite.config.js` (line 12, no trailing newline). It is harmless to the build but is leftover debris. | Remove the stray `//` from `vite.config.js` when the file is rewritten in phase 5. Keep the doctype as is. |
| F-02 | Frontend | Low | `frontend/index.html:5`, `:7` | Favicon link declares `type="image/svg+xml"` but points to a PNG (`/form.png`, 512x512 RGBA). Title is the default `form-flow`. No `meta description` or `theme-color`. | Use `type="image/png"`, add an `apple-touch-icon`, set title to "FormFlow: Contact us", add description and theme colour. |
| F-03 | Frontend | High | `frontend/src/App.jsx:9, 24, 31, 61-68` | Field is named `msg` in state, `id`, `name` and the wrapper class. The API contract requires `message`. | Rename to `message` everywhere. |
| F-04 | Frontend | Critical | `frontend/src/App.jsx:18-32` | Submit never calls an API. It logs the full submission (including personal data) to the browser console with `console.log` and always shows the success message. Users are told their message was sent when nothing was stored. | Add `src/api/client.js` and submit to `POST /api/submissions`. Show success only on a 201 response. Remove the `console.log`. |
| F-05 | Frontend | High | `frontend/src/App.jsx:18-32, 72` | No validation beyond native `required` and `type="email"`. Whitespace only input passes native validation, then `handleSubmit` silently returns with no feedback. No length limits. No loading state, no duplicate submit protection, no error state or error messages. | Client validation module mirroring backend limits, explicit idle, submitting, success and error states, button disabled while submitting, field level and form level errors. |
| F-06 | Frontend accessibility | Medium | `frontend/src/App.jsx:37-75` | Status message is not in an `aria-live` region, so screen readers do not announce success. No `aria-invalid` or `aria-describedby` on fields (there are no error messages to describe). No `<h1>` or landmark header, so the page has no accessible name beyond the title. | `role="status"` with `aria-live="polite"`, `aria-invalid` and `aria-describedby` on fields, header with `<h1>`. |
| F-07 | Frontend accessibility | Medium | `frontend/src/App.css:71-77` | Inputs remove the focus outline (`outline: none`) and replace it with a ring at 15% opacity (`rgba(37,99,235,0.15)`), which is well below the 3:1 non text contrast that WCAG 2.2 SC 1.4.11 and 2.4.7 expect for focus indicators. Button has no disabled style. No `prefers-reduced-motion` handling for the transitions. | Solid `:focus-visible` outline with at least 3:1 contrast, disabled button style, reduced motion media query. |
| F-08 | Frontend branding | Medium | `frontend/src/App.jsx:34-77` | No branding, heading, introduction or navigation. The landing screen is only a bare form. Work package 1 requires branding and a heading. | Header with logo and "FormFlow" wordmark, heading, short introduction, footer with release version. |
| F-09 | Frontend | Low | `frontend/src/index.css` (empty), `frontend/src/main.jsx:3`, `frontend/src/assets/form.png` | `index.css` is empty but still imported. `form.png` is duplicated byte for byte (same MD5) in `public/` and `src/assets/`; the `src/assets` copy is not referenced anywhere. | Move global styles into `index.css` (tokens, reset), keep component styles separate, delete `src/assets/form.png`. |
| F-10 | Frontend docs | Low | `frontend/README.md` | Stock Vite template README. | Replace with tier specific README (setup, scripts, env, proxy, tests). |
| F-11 | Repository | Low | `package-lock.json` (root) | Stray lockfile with `"name": "frontend"` and no packages. There is no root `package.json`, so it serves no purpose and confuses tooling (npm may treat the root as a project). | Delete it. No npm workspaces (each tier is self contained). |
| F-12 | Frontend build | Low | `frontend/vite.config.js:6-9`, `frontend/package.json:20-22` | Confirmed: `devtools` is a real option in Vite 8.4.1 (`UserConfig.devtools?: boolean \| DevToolsConfig`) and requires `@vitejs/devtools`. With the pinned versions `npm ci`, build and lint pass. However, the three `@vitejs/devtools*` packages are pre 1.0 (0.8.3), pull in extra transitive dependencies and are not needed for the deliverable. | Remove the `devtools` block and the three packages to reduce risk and install size. |
| F-13 | Repository | Medium | `frontend/package-lock.json` (uncommitted) | The working tree has an uncommitted change that removes the `libc` fields from optional native binary entries (30 lines). This is typical of the lockfile being rewritten by a different npm version. Mixed npm versions cause lockfile churn and can change which optional native binaries are installed on glibc versus musl (Alpine) systems. | Discard the uncommitted change and regenerate the lockfile once during phase 5, when dependencies change anyway. Needs owner confirmation because it discards a local change. Resolution (phase 5): the owner approved discarding it. Regenerating with the local npm 11.7.0 (and with npm 12.2.3) also produces a lockfile without `libc` fields, so the stripping comes from current npm rather than an old one. Without the field npm installs every platform variant of optional native binaries and the package picks the right one at runtime. Phase 6 confirms `npm ci` and the build work on Alpine (musl). |
| F-14 | Repository security | High | (missing) root `.gitignore` | Only `frontend/.gitignore` exists. Nothing ignores `.env` files at the root or in `backend/`. As soon as a `.env` is created for Compose it could be committed with database credentials. | Root `.gitignore` covering `.env`, `.env.*` (except `.env.example`), `node_modules`, `coverage`, `dist`, logs. |
| F-15 | Frontend | Medium | `frontend/vite.config.js` | No dev server proxy for `/api`, so local development cannot use the same relative paths as production. | `server.proxy['/api'] = 'http://localhost:3000'`. |
| F-16 | Frontend quality | Medium | `frontend/package.json:6-11` | No test script, no test dependencies, no tests. No `engines` field, so the required Node version is undocumented. | Vitest with React Testing Library and jsdom, `npm test`, `engines` field. |
| F-17 | Backend | Critical | (missing) | No backend API exists: none of `GET /api/health`, `GET /api/version`, `POST /api/submissions` are implemented. | Phases 2 to 4. |
| F-18 | Database | Critical | (missing) | No database, schema, migrations, app user or persistent volume. | Phase 3 (MongoDB, see ADR 0001). |
| F-19 | Infrastructure | Critical | (missing) | No Dockerfiles, no Compose file, no Nginx config, no `.dockerignore`. | Phase 6. |
| F-20 | Configuration | High | (missing) | No `.env.example` and no configuration validation anywhere. | Phases 2 and 6. |
| F-21 | Delivery | High | (missing) | No CI workflow, no image build, no version or commit traceability. | Phase 7. |
| F-22 | Documentation | Medium | (missing) | No root README, API contract, runbook, test report or handover. | Phase 8. |

### Summary by severity

| Severity | Count | IDs |
|---|---|---|
| Critical | 4 | F-04, F-17, F-18, F-19 |
| High | 5 | F-03, F-05, F-14, F-20, F-21 |
| Medium | 7 | F-06, F-07, F-08, F-13, F-15, F-16, F-22 |
| Low | 6 | F-01, F-02, F-09, F-10, F-11, F-12 |

## 3. Gap analysis

### Work package 1 (frontend)

| Requirement | Current state | Gap |
|---|---|---|
| Landing screen with branding and heading | Bare form only | Missing (F-08) |
| Form with Name, Email, Message, Submit | Present, but field named `msg` | Field name wrong (F-03) |
| Required fields and email format validation | Native browser validation only; whitespace input silently ignored | Partial (F-05) |
| Loading state, no duplicate submits | None | Missing (F-05) |
| Clear success and error messages | Fake success only, no error path | Missing (F-04, F-05) |
| Clear form on success | Clears unconditionally, without any real submission | Wrong (F-04) |
| Responsive on desktop, tablet, Android, iOS | Basic responsive CSS, 16px inputs avoid iOS zoom | Mostly present; focus, touch target and motion gaps (F-07) |
| Relative API paths only | No API calls at all | Missing (F-04) |
| Nginx serves frontend and proxies `/api/` | No Nginx config | Missing (F-19) |

### Work package 2 (backend and database)

| Requirement | Current state | Gap |
|---|---|---|
| `GET /api/health` with DB status | None | Missing (F-17) |
| `GET /api/version` from CI env vars | None | Missing (F-17, F-21) |
| `POST /api/submissions` with validation and storage | None | Missing (F-17, F-18) |
| Consistent status codes and JSON errors | None | Missing |
| Server side validation and normalisation | None | Missing |
| Env based config, placeholder `.env.example`, `.env` ignored | None, and `.env` not ignored | Missing (F-14, F-20) |
| No stack traces or secrets in responses, safe logging | None | Missing |
| Request size limits | None | Missing |
| Recovery after DB outage | None | Missing |
| Backward compatible data changes, migrations | None | Missing (F-18) |
| Persistent data volume, never reset on deploy or rollback | None | Missing (F-19) |
| Listen on `0.0.0.0` in the container | None | Missing |
| Data survives backend and full stack restarts | None | Missing |

## 4. Implementation plan

Each phase ends with its verification commands and one focused conventional commit. Phase 1 is committed only after the plan is reviewed.

| Phase | Scope | Verification before commit | Commit |
|---|---|---|---|
| 1 | This audit, `docs/DECISIONS.md`, `docs/adr/0001-use-mongodb.md`, root `.gitignore` (F-14), delete stray root lockfile (F-11) | Owner review of the plan | `docs: add audit, decisions and MongoDB ADR` |
| 2 | `backend/` scaffold: Express 5, ESM, zod config validation (fail fast), pino logger with redaction, request id middleware, `app.js` and `server.js` split, `/api/health/live`, `/api/health` (DB reported down until phase 3), `/api/version`, 404 and 405 handlers, central error handler and error envelope, ESLint, Vitest unit tests | `npm run lint`, `npm test`, `curl` against a locally started server | `feat(backend): add Express skeleton with health, version and error handling` |
| 3 | Mongo connection with retry and exponential backoff, event logging without URI, `admin().ping()` health with 1 second timeout, `bufferCommands: false`, Submission model, `$jsonSchema` validator, custom idempotent migration runner (`npm run migrate`), migration 001, `POST /api/submissions` (strict zod schema, `sanitizeFilter`, `Location` header, `id` mapping) | Integration tests on `mongodb-memory-server`, migration idempotency test | `feat(backend): persist submissions in MongoDB with migrations` |
| 4 | Helmet, rate limit on POST with `Retry-After`, 16 kB body limit, 415 handling, injection tests, DB down tests (fast 503), graceful shutdown, `unhandledRejection` and `uncaughtException` handling, dev only CORS | Full suite green with coverage, `npm audit --omit=dev` clean or each item documented | `feat(backend): harden API and add failure mode tests` |
| 5 | Frontend: fix F-01 to F-10, F-12, F-13, F-15, F-16; API client with timeout and envelope mapping, shared limits module, states and accessibility, branding, version footer, Vite proxy, component tests | `npm run lint`, `npm run build`, `npm test`, manual submit through the Vite proxy reaching a local backend and Mongo | `fix(frontend): integrate API and complete form UX` |
| 6 | Backend and frontend Dockerfiles, `.dockerignore` files, `frontend/nginx.conf`, `mongo/init/01-create-app-user.js`, `docker-compose.yml`, `docker-compose.override.yml`, root `.env.example` | `docker compose up -d --build` healthy and the end to end checks from the brief, with outputs captured for the test report; browser check at 360, 768, 1024 and 1440 px including CSP | `chore(docker): add images, Nginx and Compose stack` |
| 7 | `.github/workflows/ci.yml`: lint and test both tiers, build images with version args, push to GHCR on `main` and `v*` tags, disabled placeholder deploy job | `actionlint` (installed locally if available), commands identical to those run locally | `ci: add lint, test, build and publish workflow` |
| 8 | Root, backend and frontend READMEs, `docs/API.md`, `docs/RUNBOOK.md`, `docs/TEST_REPORT.md`, `docs/HANDOVER.md`, final dash check | Docs reviewed against final code; `grep` for em and en dashes returns nothing | `docs: add API, runbook, test report and handover` |

## 5. Resolution status

Status at the end of phase 8. All findings are fixed; none are deferred.

| ID | Status | Where |
|---|---|---|
| F-01 | Not reproduced for `index.html` (doctype was valid); stray `//` removed from `vite.config.js` | `e9ef352` |
| F-02 | Fixed: PNG favicon type, apple touch icon, title "FormFlow: Contact us", description, theme colour | `e9ef352` |
| F-03 | Fixed: field is `message` everywhere | `e9ef352` |
| F-04 | Fixed: form posts to `/api/submissions`; success only on 201; console logging removed | `e9ef352` |
| F-05 | Fixed: validation mirroring the backend, loading state, duplicate submit guard, error states | `e9ef352` |
| F-06 | Fixed: `aria-live` status, `aria-invalid`, `aria-describedby`, header with `<h1>` | `e9ef352` |
| F-07 | Fixed: visible focus outline, 4.8:1 input borders, disabled style, reduced motion | `e9ef352` |
| F-08 | Fixed: branding header, introduction, footer with release version | `e9ef352` |
| F-09 | Fixed: global styles in `index.css`; duplicate logo removed | `e9ef352` |
| F-10 | Fixed: frontend README rewritten | phase 8 commit |
| F-11 | Fixed: stray root lockfile removed | `5d9f3c4` |
| F-12 | Fixed: devtools option and the three `@vitejs/devtools*` packages removed | `e9ef352` |
| F-13 | Fixed: uncommitted change discarded with owner approval; lockfile regenerated; Alpine (musl) build verified in Docker | `e9ef352`, `21bd8a6` |
| F-14 | Fixed: root `.gitignore` ignores `.env` and `.env.*` except `.env.example` | `5d9f3c4` |
| F-15 | Fixed: Vite dev and preview proxy for `/api` | `e9ef352` |
| F-16 | Fixed: Vitest and Testing Library tests, `engines` field | `e9ef352` |
| F-17 | Fixed: backend API with all required routes | `a5c7422`, `1b9af4f`, `80a3562` |
| F-18 | Fixed: MongoDB with validator, migrations, volume, least privilege users | `1b9af4f`, `21bd8a6` |
| F-19 | Fixed: Dockerfiles, Nginx config, Compose files | `21bd8a6` |
| F-20 | Fixed: validated configuration and `.env.example` files | `a5c7422`, `21bd8a6` |
| F-21 | Fixed: CI workflow with traceable image builds | `3bb1cb9` |
| F-22 | Fixed: README, API, runbook, test report, handover | phase 8 commit |

