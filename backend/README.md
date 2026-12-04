# FormFlow backend

Express 5 REST API (Node.js, ES modules) that validates contact form submissions and stores them in MongoDB with Mongoose. The API contract is in [../docs/API.md](../docs/API.md).

## Setup

Requirements: Node.js 24 or later (the Docker image and CI use Node 26) and MongoDB 8.0.

```bash
npm ci
cp .env.example .env      # placeholders only; fill in your local values
npm run migrate           # create the collection, validator and indexes (idempotent)
npm run dev               # http://localhost:3000, restarts on file changes
```

## Scripts

| Script | Purpose |
|---|---|
| `npm start` | Start the API (`src/server.js`) |
| `npm run dev` | Start with `node --watch` |
| `npm run migrate` | Apply pending migrations, then exit (0 on success) |
| `npm run lint` | ESLint |
| `npm test` | Unit and integration tests (Vitest, supertest, mongodb-memory-server) |
| `npm run test:coverage` | Tests with a V8 coverage report in `coverage/` |

## Configuration

Read from environment variables and validated at startup. The npm scripts also load `backend/.env` if it exists (Node's `--env-file-if-exists`); variables already set in the environment take precedence. The Docker image contains no `.env` and gets its values from Compose. On an invalid value the process prints `Invalid configuration` with the variable names (never their values) and exits 1.

| Variable | Purpose | Default |
|---|---|---|
| `NODE_ENV` | `development`, `test` or `production` | `development` |
| `PORT`, `HOST` | Listen address | `3000`, `0.0.0.0` |
| `LOG_LEVEL` | pino level (`fatal` to `trace`, or `silent`) | `info` (`silent` in test) |
| `MONGODB_URI` | Full connection string. Overrides the `MONGO_*` components. The database name is taken from its path | unset |
| `MONGO_HOST`, `MONGO_PORT`, `MONGO_DB` | Database location | `localhost`, `27017`, `formflow` |
| `MONGO_USER`, `MONGO_PASSWORD` | Credentials, URL encoded by the app. Required in production | unset |
| `MONGO_PASSWORD_FILE` | Read the password from a file (Docker secrets) | unset |
| `MONGO_AUTH_SOURCE` | Authentication database | value of `MONGO_DB` |
| `MONGO_SERVER_SELECTION_TIMEOUT_MS` | How long a query waits for a reachable server before failing with 503 | `2000` |
| `APP_VERSION`, `GIT_SHA`, `BUILD_TIME` | Release metadata, set by CI at image build | `0.0.0-dev`, `unknown`, `unknown` |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | Submission rate limit per client IP | `60000`, `10` |
| `TRUST_PROXY` | Number of reverse proxies in front of the API | `1` |
| `CORS_ORIGINS` | Comma separated origins allowed by CORS, development only | unset |
| `SHUTDOWN_TIMEOUT_MS` | Grace period for in flight requests on shutdown | `10000` |

## Structure

```
src/
  app.js              Builds the Express app (no listen); used by tests
  server.js           Starts HTTP, connects to MongoDB in the background, graceful shutdown
  migrate.js          CLI entry point for npm run migrate
  config/             Environment loading and validation
  db/                 Connection with retry and backoff, ping, migration runner, error classification
  models/             Submission schema and public mapping (id, never _id or __v)
  routes/             Route table, including 405 handling
  controllers/        Health, version, submissions
  services/           Submission persistence
  validation/         Field limits (single source), zod request schema
  middleware/         Request id, error handler, 404 and 405, JSON only, rate limit, security headers
  utils/              Logger (pino with redaction), error helpers
migrations/           Versioned, idempotent migrations (append only)
tests/unit, tests/integration
```

## Behaviour notes

* **Validation in depth**: zod (strict, strings only) in the API, Mongoose schema in the model, `$jsonSchema` validator on the collection. Limits come from `src/validation/submissionLimits.js`; migration 001 holds a frozen copy and a test fails if they drift.
* **Injection**: request bodies are parsed by a strict schema before use; Mongoose runs with `sanitizeFilter` and `strictQuery: 'throw'`.
* **Database outages**: the HTTP server starts immediately and connects with exponential backoff. `bufferCommands` is off, so requests fail fast with 503 instead of hanging. The driver reconnects on its own.
* **Indexes** are created only by migrations (`autoIndex` is off in every environment).
* **Logging**: JSON in production, pretty in development. Request bodies, names, email addresses, messages, cookies and authorization headers are never logged. Every line carries the request id.
* **Shutdown**: `SIGTERM` and `SIGINT` stop accepting connections, let in flight requests finish (up to `SHUTDOWN_TIMEOUT_MS`), close MongoDB and exit 0. Unhandled rejections and uncaught exceptions are logged and exit 1 so Docker restarts the process.

## Docker

`Dockerfile` builds a two stage image on `node:26-alpine3.24` with production dependencies only, running as the `node` user. Build arguments `APP_VERSION`, `GIT_SHA` and `BUILD_TIME` become environment variables and OCI labels. The `HEALTHCHECK` uses `/api/health/live`. The same image runs migrations with `node src/migrate.js`.
