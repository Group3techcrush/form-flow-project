# FormFlow

FormFlow is a small SaaS contact form service. Visitors fill in a form with their name, email address and message; the submission is validated, stored in MongoDB and confirmed. The system is built as three tiers packaged with Docker and Docker Compose, with release version and commit traceability and a tag based deploy and rollback process.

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
            mongo[(mongo 8.0<br/>volume mongo_data)]
            migrate[migrate<br/>one shot, same image as backend]
        end
    end

    nginx -->|/api/* proxied| backend
    nginx -->|static files| nginx
    backend -->|app user, readWrite| mongo
    migrate -->|migration user, readWrite + dbAdmin| mongo
```

* **frontend**: Nginx serves the React single page app and proxies `/api/` to the backend on the same origin, so the browser only ever uses relative paths. It is the only service that publishes a port.
* **backend**: Express 5 REST API: `GET /api/health`, `GET /api/health/live`, `GET /api/version`, `POST /api/submissions`. See [docs/API.md](docs/API.md).
* **mongo**: MongoDB 8.0 with authentication, a named volume, a server side `$jsonSchema` validator, and no route from outside the Docker host.
* **migrate**: runs versioned, idempotent migrations before the backend starts.

MongoDB replaces the PostgreSQL database named in the original work package. The reasoning and the mapping of every PostgreSQL requirement are in [docs/adr/0001-use-mongodb.md](docs/adr/0001-use-mongodb.md).

## Quick start

Requirements: Docker with the Compose plugin.

```bash
cp .env.example .env
# Edit .env: replace every CHANGE_ME with a strong password.
docker compose up -d --build
docker compose ps          # backend, frontend and mongo healthy; migrate "Exited (0)"
```

Open http://localhost/. If port 80 is taken on your machine, set `HTTP_PORT` in `.env` (for example 8080).

Check the API:

```bash
curl -i http://localhost/api/health
curl -s http://localhost/api/version
curl -i -X POST http://localhost/api/submissions -H 'Content-Type: application/json' \
  -d '{"name":"John Doe","email":"john@example.com","message":"I would like to know more about FormFlow."}'
```

Stop with `docker compose down`. **Never add `-v`**: that deletes the database volume and every submission. Operations, backups, deploys and rollbacks are in [docs/RUNBOOK.md](docs/RUNBOOK.md).

`docker-compose.override.yml` is loaded automatically on developer machines and publishes MongoDB and the backend on `127.0.0.1` for local tools. Servers deploy with `docker compose -f docker-compose.yml ...` so that file is ignored.

## Local development without Docker

Requirements: Node.js 24 or later (containers and CI use Node 26), and a MongoDB 8.0 you can reach. The simplest option is to start only the database with Docker: `docker compose up -d mongo` (the override publishes it on `127.0.0.1:27017`).

```bash
# Terminal 1: backend on http://localhost:3000
cd backend
cp .env.example .env        # set MONGO_USER / MONGO_PASSWORD (or MONGODB_URI)
npm ci
npm run migrate
npm run dev

# Terminal 2: frontend on http://localhost:5173
cd frontend
npm ci
npm run dev                 # Vite proxies /api to http://localhost:3000
```

When running migrations locally against the Compose database, use the migration user from the root `.env` (`MONGO_MIGRATE_USER`), because the app user cannot change validators.

## Tests

```bash
cd backend  && npm run lint && npm test          # 121 tests; integration tests use a real mongod
cd backend  && npm run test:coverage
cd frontend && npm run lint && npm test && npm run build
```

The first backend test run downloads a MongoDB 8.0.38 binary (about 100 MB) for `mongodb-memory-server`. CI runs the same commands, then boots the Compose stack and checks it end to end: [.github/workflows/ci.yml](.github/workflows/ci.yml). Results: [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Project layout

```
.
├── backend/                 Express API, migrations, tests, Dockerfile
├── frontend/                React app, Nginx config, tests, Dockerfile
├── mongo/init/              First start script: creates the app and migration users
├── docs/
│   ├── API.md               API contract with examples
│   ├── AUDIT.md             Initial audit, findings and their resolution
│   ├── DECISIONS.md         Decisions and assumptions log
│   ├── adr/                 Architecture decision records
│   ├── RUNBOOK.md           Operations: deploy, rollback, backup, troubleshooting
│   ├── TEST_REPORT.md       Test evidence
│   └── HANDOVER.md          Handover for the next groups
├── .github/workflows/ci.yml CI: lint, test, smoke test, build and publish images
├── docker-compose.yml       Production shaped stack
├── docker-compose.override.yml  Local development additions only
└── .env.example             Configuration template (placeholders only)
```

## Release traceability

CI builds each image with `APP_VERSION`, `GIT_SHA` and `BUILD_TIME`. They are visible at `GET /api/version`, in the website footer, and as OCI image labels (`org.opencontainers.image.version`, `.revision`, `.created`). Images are published to GHCR as `sha-<short sha>` for every push to `main`, and as `<version>` for tags `v<version>`.
