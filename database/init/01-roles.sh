#!/bin/sh
# Runs once, on first start of the local Postgres container.
# Creates the development and test databases and two least-privilege roles:
#   technetics_migrator — owns the schema, runs Alembic migrations (DDL)
#   technetics_app      — used by the API/worker at runtime (DML only; grants come from migrations)
set -eu

psql -v ON_ERROR_STOP=1 --username postgres <<SQL
CREATE ROLE technetics_migrator LOGIN PASSWORD '${MIGRATOR_PASSWORD}';
CREATE ROLE technetics_app LOGIN PASSWORD '${APP_PASSWORD}';
CREATE DATABASE technetics OWNER technetics_migrator;
CREATE DATABASE technetics_test OWNER technetics_migrator;
SQL

for db in technetics technetics_test; do
  psql -v ON_ERROR_STOP=1 --username postgres --dbname "$db" <<SQL
-- Extensions need superuser; create them here so migrations can rely on them.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO technetics_migrator;
GRANT CONNECT ON DATABASE $db TO technetics_app;
GRANT USAGE ON SCHEMA public TO technetics_app;
SQL
done
