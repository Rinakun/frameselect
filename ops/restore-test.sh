#!/usr/bin/env bash
set -Eeuo pipefail

if [ "$#" -ne 1 ]; then
  echo "Penggunaan: ops/restore-test.sh /path/backup.dump.age" >&2
  exit 1
fi

BACKUP_FILE="$(realpath "$1")"
case "$BACKUP_FILE" in *.dump.age) ;; *) echo "File harus berakhiran .dump.age" >&2; exit 1 ;; esac

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMP_DIR="$(mktemp -d /tmp/frameselect-restore.XXXXXX)"
trap 'case "$TEMP_DIR" in /tmp/frameselect-restore.*) rm -rf -- "$TEMP_DIR" ;; esac' EXIT
DUMP_PATH="$TEMP_DIR/restore.dump"
TEST_DB="frameselect_restore_$(date -u +%Y%m%d%H%M%S)"

age --decrypt --output "$DUMP_PATH" "$BACKUP_FILE"
cd "$ROOT_DIR/infra"
docker compose exec -T postgres createdb --username frameselect_owner "$TEST_DB"
trap 'docker compose exec -T postgres dropdb --if-exists --username frameselect_owner "$TEST_DB" >/dev/null 2>&1 || true; case "$TEMP_DIR" in /tmp/frameselect-restore.*) rm -rf -- "$TEMP_DIR" ;; esac' EXIT
docker compose exec -T postgres pg_restore --username frameselect_owner --dbname "$TEST_DB" --no-owner --no-acl < "$DUMP_PATH"
docker compose exec -T postgres psql --username frameselect_owner --dbname "$TEST_DB" --tuples-only --command "select count(*) from galleries;"
echo "Restore test berhasil untuk database sementara $TEST_DB"
