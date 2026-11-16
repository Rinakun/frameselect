-- Idempotent runtime grants for the `frameselect_app` role.
--
-- Mirrors the GRANT/REVOKE statements in packages/db/migrations (0000, 0001, 0002).
-- Migrations run once, so a database restored from a dump taken WITHOUT ACLs
-- (legacy backups made with `--no-acl`) has no grants. Apply this file as the
-- table owner to the restored database:
--   psql -U frameselect_owner -d <db> -v ON_ERROR_STOP=1 -f ops/grants.sql
-- Backups made by ops/backup.sh now keep ACLs, so this is only needed for legacy
-- dumps. When a migration adds grants, update this file in the same PR.
-- The role itself is created by infra/postgres/00-create-runtime-role.sh
-- (LOGIN NOSUPERUSER NOBYPASSRLS); this file never creates or alters it.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'frameselect_app') THEN
    RAISE EXCEPTION 'role frameselect_app tidak ada; jalankan infra/postgres/00-create-runtime-role.sh dahulu';
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO frameselect_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO frameselect_app;
REVOKE UPDATE ON gallery_events FROM frameselect_app;
REVOKE ALL ON FUNCTION lookup_public_gallery(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_active_membership(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION drive_folder_claimed_by_other_tenant(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_public_gallery(text) TO frameselect_app;
GRANT EXECUTE ON FUNCTION lookup_active_membership(text, uuid) TO frameselect_app;
GRANT EXECUTE ON FUNCTION drive_folder_claimed_by_other_tenant(text, text) TO frameselect_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO frameselect_app;
