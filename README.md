# FormFlow

FormFlow is a small SaaS contact form service. Registered users sign in and fill in a form with their name, email address and message; the submission is validated, stored in PostgreSQL and confirmed. The system is built as three tiers packaged with Docker and Docker Compose, with release version and commit traceability and a tag based deploy and rollback process.

## Architecture

```mermaid
flowchart LR
    user([Browser]) -->|HTTP :80| nginx

    subgraph host[Docker host]
        subgraph web[network: web]
            nginx[frontend<br/>Nginx, React build<br/>port 8080 in container]
            backend[backend<br/>Node.js 26, Express 5<br/>port 3000]
        end
        subgraph db[network: db, internal]
            postgres[(postgres 18<br/>volume postgres_data)]
            migrate[migrate<br/>one shot, same image as backend]
        end
    end

    nginx -->|/api/* proxied| backend
    nginx -->|static files| nginx
    backend -->|app role: rows only| postgres
    migrate -->|migration role: owns the tables| postgres
```

1. **frontend**: Nginx serves the React single page app and proxies `/api/` to the backend on the same origin, so the browser only ever uses relative paths. It is the only service that publishes a port.
2. **backend**: Express 5 REST API: `GET /api/health`, `GET /api/health/live`, `GET /api/version`, `POST /api/submissions`, plus the signed in admin API under `/api/admin`. See [docs/API.md](docs/API.md).
3. **postgres**: PostgreSQL 18 with password authentication, a named volume, CHECK constraints that repeat every validation rule, and no route from outside the Docker host.
4. **migrate**: applies versioned SQL migrations (written by drizzle-kit) before the backend starts.

The backend talks to PostgreSQL through Drizzle ORM. FormFlow ran on MongoDB until 2026-12-07; why it moved back to PostgreSQL, and how existing data was copied, is in [docs/adr/0002-move-to-postgresql.md](docs/adr/0002-move-to-postgresql.md).

## Quick start

Requirements: Docker with the Compose plugin.

```bash
cp .env.example .env
# Edit .env: replace every CHANGE_ME with a strong password.
docker compose up -d --build
docker compose ps          # backend, frontend and postgres healthy; migrate "Exited (0)"
```

Open http://localhost/. If port 80 is taken on your machine, set `HTTP_PORT` in `.env` (for example 8080).

Check the API:

```bash
curl -i http://localhost/api/health
curl -s http://localhost/api/version
curl -i -X POST http://localhost/api/submissions -H 'Content-Type: application/json' \
  -d '{"name":"John Doe","email":"john@example.com","message":"I would like to know more about FormFlow."}'
```

Stop with `docker compose down`. **Never add `-v`**: that deletes the database volume and every submission. Operations, backups, deploys and rollbacks are in [docs/RUNBOOK.md](docs/RUNBOOK.md). A step by step guide to put the site online with HTTPS on an Azure Ubuntu VM is in [docs/DEPLOY_AZURE.md](docs/DEPLOY_AZURE.md).

`docker-compose.override.yml` is loaded automatically on developer machines and publishes PostgreSQL (port `DB_DEV_PORT`, default 5432) and the backend on `127.0.0.1` for local tools. Servers deploy with `docker compose -f docker-compose.yml ...` so that file is ignored.

## Admin console

Staff read and track messages at http://localhost/admin (or your `HTTP_PORT`). It shows who sent each message, the exact date and time it arrived, that it was delivered, and whether it has been opened and by whom. It also has search, status and date filters, a messages per day chart, and CSV export.

There is no sign up page for staff. Create the first account on the server with a username and the email it signs in with, then sign in at `/login` like everyone else (staff are taken to the console):

```bash
docker compose exec backend node src/admin.js create admin admin@example.com    # asks for the password twice (hidden)
```

The console also has an Activity page: every account's sign ins, account changes and messages, newest first.

Managing accounts (reset a password, disable, list) is in [docs/RUNBOOK.md](docs/RUNBOOK.md#admin-console). The admin API is in [docs/API.md](docs/API.md#admin-api).

## Local development without Docker

Requirements: Node.js 24 or later (containers and CI use Node 26), and a PostgreSQL 18 you can reach. The simplest option is to start only the database with Docker: `docker compose up -d postgres` (the override publishes it on `127.0.0.1`, port `DB_DEV_PORT`).

```bash
# Terminal 1: backend on http://localhost:3000
cd backend
cp .env.example .env        # set DB_USER / DB_PASSWORD (or DATABASE_URL), and DB_PORT if not 5432
npm ci
npm run migrate
npm run dev

# Terminal 2: frontend on http://localhost:5173
cd frontend
npm ci
npm run dev                 # Vite proxies /api to http://localhost:3000
```

When running migrations locally against the Compose database, use the migration role from the root `.env` (`DB_MIGRATE_USER`), because the app role cannot create or change tables.

## Tests

```bash
cd backend  && npm run lint && npm test          # 191 tests; integration tests use a real PostgreSQL
cd backend  && npm run test:coverage
cd frontend && npm run lint && npm test && npm run build
```

Integration tests start a real PostgreSQL 18.7 per test file through `embedded-postgres` (installed by `npm ci`, no Docker needed). CI runs the same commands, then boots the Compose stack and checks it end to end: [.github/workflows/ci.yml](.github/workflows/ci.yml). Results: [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Project layout

```
.
├── backend/                 Express API, migrations, tests, Dockerfile
├── frontend/                React app, Nginx config, tests, Dockerfile
├── postgres/init/           First start script: creates the app and migration roles
├── caddy/Caddyfile          HTTPS in front of the site on a server
├── scripts/                 Server setup, .env creation and one command deploy
├── docs/
│   ├── API.md               API contract with examples
│   ├── AUDIT.md             Initial audit, findings and their resolution
│   ├── DECISIONS.md         Decisions and assumptions log
│   ├── adr/                 Architecture decision records
│   ├── RUNBOOK.md           Operations: deploy, rollback, backup, troubleshooting
│   ├── DEPLOY_AZURE.md      Step by step deploy on an Azure Ubuntu VM
│   ├── TEST_REPORT.md       Test evidence
│   └── HANDOVER.md          Handover for the next groups
├── .github/workflows/ci.yml CI: lint, test, smoke test, build and publish images
├── docker-compose.yml       Production shaped stack
├── docker-compose.override.yml  Local development additions only
├── docker-compose.https.yml Server additions: Caddy and HTTPS
└── .env.example             Configuration template (placeholders only)
```

## Release traceability

CI builds each image with `APP_VERSION`, `GIT_SHA` and `BUILD_TIME`. They are visible at `GET /api/version`, in the website footer, and as OCI image labels (`org.opencontainers.image.version`, `.revision`, `.created`). Images are published to GHCR as `sha-<short sha>` for every push to `main`, and as `<version>` for tags `v<version>`.
