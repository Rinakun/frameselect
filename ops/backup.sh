#!/usr/bin/env bash
set -Eeuo pipefail

: "${BACKUP_AGE_RECIPIENT:?BACKUP_AGE_RECIPIENT wajib diisi}"
: "${R2_BACKUP_BUCKET:?R2_BACKUP_BUCKET wajib diisi}"
: "${R2_ENDPOINT:?R2_ENDPOINT wajib diisi}"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Only ciphertext touches disk: pg_dump is piped straight into age.
TEMP_DIR="$(mktemp -d /tmp/frameselect-backup.XXXXXX)"
trap 'case "$TEMP_DIR" in /tmp/frameselect-backup.*) rm -rf -- "$TEMP_DIR" ;; esac' EXIT

STAMP="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
ENCRYPTED_PATH="$TEMP_DIR/frameselect-$STAMP.dump.age"

cd "$ROOT_DIR/infra"
# --no-owner (objects belong to whoever restores) but KEEP ACLs: the GRANTs for
# frameselect_app live in migrations that do not re-run on restore. Dropping them
# (--no-acl) produces a dump the application cannot read.
docker compose exec -T postgres pg_dump --username frameselect_owner --dbname frameselect --format custom --no-owner \
  | age --recipient "$BACKUP_AGE_RECIPIENT" --output "$ENCRYPTED_PATH"
[ -s "$ENCRYPTED_PATH" ] || { echo "Backup kosong; dibatalkan." >&2; exit 1; }

aws --endpoint-url "$R2_ENDPOINT" s3 cp "$ENCRYPTED_PATH" "s3://$R2_BACKUP_BUCKET/daily/$(basename "$ENCRYPTED_PATH")" --only-show-errors
if [ "$(date -u +%u)" = "7" ]; then
  aws --endpoint-url "$R2_ENDPOINT" s3 cp "$ENCRYPTED_PATH" "s3://$R2_BACKUP_BUCKET/weekly/$(basename "$ENCRYPTED_PATH")" --only-show-errors
fi

echo "Backup terenkripsi tersimpan: $STAMP"
echo "Retensi: jalankan lifecycle rule R2 untuk daily=7 hari dan weekly=28 hari. Jangan mengandalkan penghapusan lokal."
