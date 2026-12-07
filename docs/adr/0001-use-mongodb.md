# ADR 0001: Use MongoDB instead of PostgreSQL

1. Status: Superseded by [ADR 0002](0002-move-to-postgresql.md) on 2026-12-07. Kept as a record of the earlier design.
2. Date: 2026-12-03
3. Deciders: FormFlow project owner, backend group (Group 2)

## Context

Work package 2 specifies PostgreSQL for storing contact form submissions. The project owner has approved MongoDB as the database instead. The data is a single, append only collection of small documents (name, email, message, timestamps). There are no relations, joins or reporting queries in scope.

The work package requirements behind the PostgreSQL choice (typed and constrained storage, safe queries, repeatable initialisation, persistence, least privilege) still apply and must be met with MongoDB equivalents.

## Decision

Use MongoDB (official `mongo` image, 8.0 series) with Mongoose as the application data layer. Every PostgreSQL requirement is mapped to a MongoDB mechanism as follows.

| PostgreSQL requirement | MongoDB implementation |
|---|---|
| `submissions` table with primary key, typed columns and constraints | `submissions` collection with two layers of enforcement: a Mongoose schema in the application, and a server side `$jsonSchema` collection validator with `validationLevel: "strict"` and `validationAction: "error"`. Writes that bypass the application (for example from `mongosh`) are still validated. |
| `id` UUID or serial | `_id` ObjectId. The API exposes it only as a string `id`. `_id` and `__v` never appear in responses (`versionKey: false` and a response mapper). |
| `VARCHAR` limits and `TEXT` | `minLength` and `maxLength` on each field in the Mongoose schema and the `$jsonSchema` validator, matching the API contract: name 2 to 100, email up to 254, message 10 to 2000. |
| `created_at TIMESTAMPTZ` | `createdAt` and `updatedAt` as BSON dates (always UTC) via Mongoose `timestamps`, both required by the validator. |
| Parameterised queries, no SQL injection | No query operator injection: the zod schema is strict and only accepts plain strings, so objects such as `{ "$gt": "" }` are rejected with 400 before reaching Mongoose. Mongoose `sanitizeFilter` and `strictQuery` are enabled globally. Raw `req.body` and `req.query` are never passed into queries; only the parsed, validated output is used. |
| Repeatable init and migrations | Versioned, idempotent migration scripts in `backend/migrations/`, applied by a small runner with `npm run migrate`. Applied migrations are recorded in a `migrations` collection with a unique index. Migration 001 creates the collection with its validator and the indexes `{ createdAt: -1 }` and `{ email: 1, createdAt: -1 }`. Rerunning is a no op. Compose runs it as a one shot `migrate` service before the backend starts. |
| Indexes managed by DDL | Indexes are created only by migrations. `autoIndex` is disabled in production so the application never builds indexes at startup. |
| Persistent volume | Named Docker volume `mongo_data` mounted at `/data/db`. No script or document uses `docker compose down -v`. |
| Database user with limited privileges | The root user exists only for bootstrap. `mongo/init/01-create-app-user.js` (run once from `/docker-entrypoint-initdb.d/` on first start) creates two users scoped to the `formflow` database only: the app user with `readWrite`, used by the running API, and a migration user with `readWrite` and `dbAdmin`, used only by the one shot `migrate` service. `readWrite` does not allow `collMod` (verified against MongoDB 8.0.38), so changing a validator needs `dbAdmin`. Keeping that right out of the API means a compromised API cannot alter or remove the schema validator. |
| Backward compatible schema changes | Every document carries `schemaVersion: 1`. Future changes add fields as optional, bump the version for new writes, and use migrations to update the validator so old and new documents both pass. |

## Data minimisation

Only the three submitted fields, a schema version and timestamps are stored. Client IP addresses and user agents are not persisted (see `docs/DECISIONS.md` D-08). Logs never contain the message body, and emails are not logged.

## Consequences

### Positive

1. Schema evolution is simpler for a single document type: new optional fields need no table rewrite.
2. The official image supports auth, init scripts and health checks with `mongosh`, so the Compose setup stays small.
3. `mongodb-memory-server` allows real database integration tests in CI without Docker.

### Negative and trade offs

1. Constraints are enforced by a validator, not a relational schema. The validator is less expressive than SQL constraints (for example no email `CHECK` with full RFC rules; format is validated in the application and only a simple pattern in the validator).
2. No multi document transactions are used or needed today. If related collections are added later, transactions need a replica set, which changes the Compose topology.
3. The team and the work package documents assume SQL. Operations staff need MongoDB specific runbook steps (`mongodump`, `mongorestore`, `mongosh`), which are documented in `docs/RUNBOOK.md`.
4. Mongo authentication users are created only on first initialisation of an empty volume. Changing the app password later needs a manual `db.changeUserPassword` step, documented in the runbook.

## Alternatives considered

1. PostgreSQL as specified: rejected by the owner in favour of MongoDB.
2. MongoDB without a server side validator (Mongoose schema only): rejected, because writes outside the application would not be checked. Defence in depth is required.
