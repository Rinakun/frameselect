#!/usr/bin/env bash
# Restore a backup into a throwaway database and prove the APPLICATION role can use it.
#   ops/restore-test.sh [--apply-grants] /path/backup.dump.age
# --apply-grants: apply ops/grants.sql after restore. Only for legacy backups made with
#   --no-acl (they carry no grants). Without it the test fails if the dump lost its grants,
#   which is the point: a backup the app cannot read is not a working backup.
set -Eeuo pipefail

APPLY_GRANTS=false
if [ "${1:-}" = "--apply-grants" ]; then APPLY_GRANTS=true; shift; fi
if [ "$#" -ne 1 ]; then
  echo "Penggunaan: ops/restore-test.sh [--apply-grants] /path/backup.dump.age" >&2
  exit 1
fi

BACKUP_FILE="$(realpath "$1")"
case "$BACKUP_FILE" in *.dump.age) ;; *) echo "File harus berakhiran .dump.age" >&2; exit 1 ;; esac

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_DB="frameselect_restore_$(date -u +%Y%m%d%H%M%S)"
cd "$ROOT_DIR/infra"

psql_owner() { docker compose exec -T postgres psql --username frameselect_owner --dbname "$TEST_DB" --set ON_ERROR_STOP=1 "$@"; }

docker compose exec -T postgres createdb --username frameselect_owner "$TEST_DB"
trap 'docker compose exec -T postgres dropdb --if-exists --username frameselect_owner "$TEST_DB" >/dev/null 2>&1 || true' EXIT

# Decrypt straight into pg_restore: no plaintext dump on disk. ACLs are restored
# (no --no-acl); only ownership is rewritten to the restoring role.
age --decrypt "$BACKUP_FILE" | docker compose exec -T postgres pg_restore --username frameselect_owner --dbname "$TEST_DB" --no-owner
if [ "$APPLY_GRANTS" = true ]; then
  psql_owner < "$ROOT_DIR/ops/grants.sql" >/dev/null
  echo "ops/grants.sql diterapkan (mode backup legacy)."
fi

# Exercise the runtime role exactly as the app does: SET ROLE frameselect_app
# (so privileges and RLS of that role apply, not the superuser's) and a tenant-scoped
# query with app.tenant_id set. Any error (e.g. "permission denied") fails the test.
psql_owner --no-psqlrc --quiet --tuples-only --no-align <<'EOSQL'
DO $$
DECLARE
  tenant uuid;
  visible bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'frameselect_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'role frameselect_app hilang, superuser, atau BYPASSRLS';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.galleries'::regclass) THEN
    RAISE EXCEPTION 'RLS galleries tidak aktif setelah restore';
  END IF;
  SELECT tenant_id INTO tenant FROM galleries LIMIT 1;
  tenant := COALESCE(tenant, '00000000-0000-0000-0000-000000000000');
  SET LOCAL ROLE frameselect_app;
  PERFORM set_config('app.tenant_id', tenant::text, true);
  SELECT count(*) INTO visible FROM galleries;
  PERFORM 1 FROM users LIMIT 1;
  PERFORM 1 FROM lookup_public_gallery('restore-test');
  RAISE NOTICE 'frameselect_app membaca galleries (tenant %): % baris terlihat', tenant, visible;
END $$;
EOSQL
echo "Count galleries (owner):"
psql_owner --tuples-only --command "select count(*) from galleries;"
echo "Restore test berhasil untuk database sementara $TEST_DB (role frameselect_app dapat membaca data tenant)"
