#!/usr/bin/env bash
set -Eeuo pipefail

: "${FRAMESELECT_APP_PASSWORD:?FRAMESELECT_APP_PASSWORD wajib diisi}"

psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  --set app_password="$FRAMESELECT_APP_PASSWORD" <<-'EOSQL'
SELECT format(
  'CREATE ROLE frameselect_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
  :'app_password'
) WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'frameselect_app') \gexec

SELECT 'CREATE DATABASE frameselect OWNER frameselect_owner'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'frameselect') \gexec
EOSQL
