# ADR 0002: Move from MongoDB to PostgreSQL with Drizzle ORM

1. Status: Accepted
2. Date: 2026-12-07
3. Deciders: FormFlow project owner
4. Supersedes: [ADR 0001](0001-use-mongodb.md)

## Context

FormFlow ran on MongoDB 8.0 (ADR 0001), although work package 2 originally specified PostgreSQL. Since then the admin console added data that is relational by nature: admin accounts, sessions that belong to an account, and read tracking that refers to an admin. The project owner asked on 2026-12-07 to move to PostgreSQL, keeping the existing architecture, the API and all data, and chose Drizzle ORM and a full copy of the existing data.

## Decision

1. PostgreSQL 18 (image `postgres:18.7-alpine3.24`) replaces MongoDB in the Compose stack. 18 is the mature series; 19.0 had only just been released. It also provides `uuidv7()` natively.
2. The backend uses Drizzle ORM on the `pg` driver. Tables are defined in `backend/src/models/`; drizzle-kit writes the SQL migrations into `backend/migrations/`; the app applies them with Drizzle's migrator, wrapped in an advisory lock and a check that applied files were not edited.
3. Every MongoDB protection has a PostgreSQL equivalent, so nothing the earlier ADR promised is lost:

| Before (MongoDB) | Now (PostgreSQL) |
|---|---|
| `$jsonSchema` validator, `additionalProperties: false` | Typed columns, NOT NULL, CHECK constraints with the same limits; unknown columns cannot exist |
| Mongoose `sanitizeFilter`, `strictQuery` | Every value is a query parameter; search text is LIKE escaped |
| App user `readWrite`, migration user `readWrite` + `dbAdmin` | App role: SELECT, INSERT, UPDATE, DELETE on rows only. Migration role: owns the tables |
| TTL index removes expired sessions | Expired sessions are ignored when read and deleted at each sign in; they also go with their account (ON DELETE CASCADE) |
| Custom runner, `migrations` collection, unique index | Drizzle migrator, `drizzle.__drizzle_migrations`, all pending files in one transaction, advisory lock |
| `mongodb-memory-server` (real mongod) in tests | `embedded-postgres` (real PostgreSQL 18.7) in tests |
| Volume `mongo_data` | Volume `postgres_data` |

4. Ids change from 24 character ObjectIds to UUIDs (version 7). The API still returns `id` as a string, so clients are unaffected; the documented format changes.
5. Existing data is copied once by `backend/scripts/import-mongo-export.js`: every message with its original times and read tracking, and every admin account with its password hash (passwords keep working). Copied records get a deterministic UUID derived from their old id and creation time, so the import can be rerun safely, and a mapping file links old references to new ones. Sessions are not copied.
6. The MongoDB volume is not deleted. It is no longer listed in `docker-compose.yml`, so no Compose command can remove it by accident. The owner removes it when no longer needed (docs/RUNBOOK.md).

## Consequences

1. Positive: one relational store with real foreign keys, transactions for multi step changes (password reset ends sessions atomically), SQL for reporting, standard backup tools (`pg_dump`), and the database the work package asked for.
2. Positive: schema drift is caught in two places: a unit test compares the table definitions with the latest migration snapshot, and CI runs `drizzle-kit check`.
3. Negative: one more migration step for anyone running the old stack (documented in the runbook), and old ObjectId references need the mapping file.
4. Negative: search uses `ILIKE '%text%'`, which scans the table. That is fine at the current size; a `pg_trgm` index is the next step if the table grows large (noted in the handover).
5. Neutral: `embedded-postgres` publishes its npm versions with a `beta` suffix although the bundled server binaries are the regular PostgreSQL releases. It is pinned exactly (`18.7.0-beta.19`) so tests match the Docker image.
