#!/bin/sh
# Runs once, on first start with an empty data volume (docker-entrypoint-initdb.d),
# as the superuser. Also safe to run again on an existing volume (docs/RUNBOOK.md):
# missing roles are created, existing roles and their passwords are left unchanged.
#
# Two least privilege roles on the application database only:
#   1. the migration role (DB_MIGRATE_USER): owns the tables, so it can create and
#      change them. Used only by the one shot migrate service.
#   2. the app role (DB_APP_USER): may read and write rows, nothing else. It cannot
#      create, alter or drop tables. Used by the running API.
# Passwords are passed to psql as variables and never printed.
set -eu

: "${DB_APP_USER:?DB_APP_USER must be set}"
: "${DB_APP_PASSWORD:?DB_APP_PASSWORD must be set}"
: "${DB_MIGRATE_USER:?DB_MIGRATE_USER must be set}"
: "${DB_MIGRATE_PASSWORD:?DB_MIGRATE_PASSWORD must be set}"

psql --no-psqlrc --quiet -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v db="$POSTGRES_DB" \
  -v app_user="$DB_APP_USER" -v app_password="$DB_APP_PASSWORD" \
  -v migrate_user="$DB_MIGRATE_USER" -v migrate_password="$DB_MIGRATE_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'migrate_user', :'migrate_password')
 WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'migrate_user') \gexec
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'app_user', :'app_password')
 WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'app_user') \gexec

-- Only these two roles (and the superuser) may connect to the application database.
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO :"app_user";
-- CREATE lets the migration role keep its migration records in a "drizzle" schema.
GRANT CONNECT, CREATE ON DATABASE :"db" TO :"migrate_user";

-- The migration role owns schema public and everything it creates there.
ALTER SCHEMA public OWNER TO :"migrate_user";
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"app_user";

-- Rows only, for tables the migration role creates from now on, and for any that already exist.
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrate_user" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrate_user" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO :"app_user";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_user";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
SQL

echo "[init] roles \"$DB_MIGRATE_USER\" (owner) and \"$DB_APP_USER\" (read and write rows) ready on \"$POSTGRES_DB\""
