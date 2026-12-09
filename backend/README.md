# FormFlow backend

Express 5 REST API (Node.js, ES modules) that validates contact form submissions and stores them in PostgreSQL with Drizzle ORM. The API contract is in [../docs/API.md](../docs/API.md).

## Setup

Requirements: Node.js 24 or later (the Docker image and CI use Node 26) and PostgreSQL 18.

```bash
npm ci
cp .env.example .env      # placeholders only; fill in your local values
npm run migrate           # create the tables, constraints and indexes (idempotent)
npm run dev               # http://localhost:3000, restarts on file changes
```

## Scripts

| Script | Purpose |
|---|---|
| `npm start` | Start the API (`src/server.js`) |
| `npm run dev` | Start with `node --watch` |
| `npm run migrate` | Apply pending migrations, then exit (0 on success) |
| `npm run db:generate -- --name <change>` | After changing a table in `src/models/`, write the SQL migration into `migrations/` (review it before committing) |
| `npm run db:check` | Check that the migration files and journal are consistent |
| `npm run admin -- <command>` | Manage admin console accounts: `create`, `reset-password`, `disable`, `enable` (each takes a username) and `list` |
| `npm run lint` | ESLint |
| `npm test` | Unit and integration tests (Vitest, supertest, a real PostgreSQL from embedded-postgres) |
| `npm run test:coverage` | Tests with a V8 coverage report in `coverage/` |

## Configuration

Read from environment variables and validated at startup. The npm scripts also load `backend/.env` if it exists (Node's `--env-file-if-exists`); variables already set in the environment take precedence. The Docker image contains no `.env` and gets its values from Compose. On an invalid value the process prints `Invalid configuration` with the variable names (never their values) and exits 1.

| Variable | Purpose | Default |
|---|---|---|
| `NODE_ENV` | `development`, `test` or `production` | `development` |
| `PORT`, `HOST` | Listen address | `3000`, `0.0.0.0` |
| `LOG_LEVEL` | pino level (`fatal` to `trace`, or `silent`) | `info` (`silent` in test) |
| `DATABASE_URL` | Full connection URL (`postgres://...`). Overrides the `DB_*` components. The database name is taken from its path | unset |
| `DB_HOST`, `DB_PORT`, `DB_NAME` | Database location | `localhost`, `5432`, `formflow` |
| `DB_USER`, `DB_PASSWORD` | Credentials, passed to the driver as separate fields (no URL encoding needed). Required in production | unset |
| `DB_PASSWORD_FILE` | Read the password from a file (Docker secrets) | unset |
| `DB_SSL` | `true` for TLS with certificate checks (a managed database); `false` inside the private Docker network | `false` |
| `DB_CONNECT_TIMEOUT_MS` | How long a request waits for a database connection before failing with 503 | `2000` |
| `DB_STATEMENT_TIMEOUT_MS` | The server cancels any statement that runs longer | `10000` |
| `DB_POOL_MAX` | Connections in the pool | `10` |
| `APP_VERSION`, `GIT_SHA`, `BUILD_TIME` | Release metadata, set by CI at image build | `0.0.0-dev`, `unknown`, `unknown` |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | Submission rate limit per client IP | `60000`, `10` |
| `TRUST_PROXY` | Number of reverse proxies in front of the API | `1` |
| `CORS_ORIGINS` | Comma separated origins allowed by CORS, development only | unset |
| `SHUTDOWN_TIMEOUT_MS` | Grace period for in flight requests on shutdown | `10000` |
| `SESSION_TTL_HOURS` | Admin console: how long a sign in lasts (1 to 168) | `8` |
| `SESSION_COOKIE_SECURE` | Admin console: `auto` (Secure cookie over HTTPS), `true` or `false` | `auto` |
| `LOGIN_RATE_LIMIT_WINDOW_MS`, `LOGIN_RATE_LIMIT_MAX` | Failed username sign ins on `POST /api/admin/session` (scripts) allowed per client IP. Sign ins on `/login`, staff included, use the user sign in limit | `900000`, `10` |

## Structure

```
src/
  app.js              Builds the Express app (no listen); used by tests
  server.js           Starts HTTP, connects to PostgreSQL in the background, graceful shutdown
  migrate.js          CLI entry point for npm run migrate
  admin.js            CLI for admin accounts (npm run admin)
  auth/               Password hashing (scrypt) and session cookies
  config/             Environment loading and validation
  db/                 Pool and Drizzle with retry and backoff, ping, migration runner (advisory lock),
                      error classification and safe error logging; schema.js lists every table
  models/             Table definitions (columns, CHECK constraints, indexes) and public mappings
  routes/             Route table, including 405 handling; admin.js mounts /api/admin
  controllers/        Health, version, submissions, admin
  services/           Submission persistence; admin sign in, sessions and read only queries
  validation/         Field limits (single source), zod request schemas (public and admin)
  middleware/         Request id, error handler, 404 and 405, JSON only, rate limit, security headers
  utils/              Logger (pino with redaction), error helpers
migrations/           SQL migrations written by drizzle-kit, plus meta/ (journal and snapshots). Append only
scripts/              One time tools: import-mongo-export.js copies a MongoDB export into PostgreSQL
drizzle.config.js     drizzle-kit settings (development only)
tests/unit, tests/integration
```

## Behaviour notes

1. **Validation in depth**: zod (strict, strings only) in the API, then CHECK constraints in PostgreSQL that repeat every rule (lengths, trimming, lowercase email, email shape, read tracking written in full or not at all). Limits come from `src/validation/submissionLimits.js`. The SQL migrations hold a frozen copy, and a unit test fails when the table definitions and the migrations drift apart.
2. **Injection**: request bodies are parsed by a strict schema before use; every value reaches SQL as a query parameter; search text is matched literally (LIKE wildcards escaped).
3. **Database outages**: the HTTP server starts immediately and connects with exponential backoff. Connections are opened on demand, so during an outage requests fail fast with 503 (`DB_CONNECT_TIMEOUT_MS`), and the first request after recovery simply works.
4. **Schema changes** happen only in migrations, run by the migration role. The API's role can read and write rows but cannot create, change or drop tables.
5. **Ids** are UUID version 7 (`uuidv7()` in PostgreSQL 18): random, yet ordered by creation time.
6. **Logging**: JSON in production, pretty in development. Request bodies, names, email addresses, messages, cookies and authorization headers are never logged. Database errors are logged by SQLSTATE, constraint and table only, never with their query values or the failing row. Every line carries the request id.
7. **Admin console**: sign in creates a server side session (random token in an `HttpOnly`, `SameSite=Strict` cookie; only its SHA-256 hash is stored). Passwords use scrypt. Failed sign ins are rate limited and give one message whatever the cause. See `docs/DECISIONS.md` D-22 to D-27.
8. **Shutdown**: `SIGTERM` and `SIGINT` stop accepting connections, let in flight requests finish (up to `SHUTDOWN_TIMEOUT_MS`), close the connection pool and exit 0. Unhandled rejections and uncaught exceptions are logged and exit 1 so Docker restarts the process.

## Docker

`Dockerfile` builds a two stage image on `node:26-alpine3.24` with production dependencies only, running as the `node` user. Build arguments `APP_VERSION`, `GIT_SHA` and `BUILD_TIME` become environment variables and OCI labels. The `HEALTHCHECK` uses `/api/health/live`. The same image runs migrations with `node src/migrate.js` and contains `scripts/` for one time tools.
