-- Security review H4 (Drive confused deputy).
-- A: every studio gets a stable Drive verification code. A gallery folder is accepted only when
--    the folder or its direct parent holds a file named `frameselect-<code>` (checked in app code).
-- B: a narrow SECURITY DEFINER tripwire that reports (boolean only) whether another studio already
--    uses a Drive folder and records the conflict in platform_audit_events.
ALTER TABLE tenants ADD COLUMN drive_verification_code varchar(8);
--> statement-breakpoint
-- Backfill: 8 characters from an unambiguous alphabet (no 0/O/1/I/L), drawn from pgcrypto's
-- CSPRNG with rejection sampling (248 = 8 * 31, so every character is equally likely).
DO $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  tenant record;
  candidate text;
  random_byte integer;
BEGIN
  FOR tenant IN SELECT id FROM tenants WHERE drive_verification_code IS NULL ORDER BY created_at FOR UPDATE LOOP
    LOOP
      candidate := '';
      WHILE length(candidate) < 8 LOOP
        random_byte := get_byte(gen_random_bytes(1), 0);
        IF random_byte < 248 THEN
          candidate := candidate || substr(alphabet, random_byte % 31 + 1, 1);
        END IF;
      END LOOP;
      EXIT WHEN NOT EXISTS (SELECT 1 FROM tenants WHERE drive_verification_code = candidate);
    END LOOP;
    UPDATE tenants SET drive_verification_code = candidate WHERE id = tenant.id;
  END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE tenants ALTER COLUMN drive_verification_code SET NOT NULL;
ALTER TABLE tenants ADD CONSTRAINT tenants_drive_verification_code_format CHECK (drive_verification_code ~ '^[A-HJKMNP-Z2-9]{8}$');
CREATE UNIQUE INDEX tenants_drive_verification_code_unique ON tenants(drive_verification_code);
CREATE INDEX galleries_drive_folder_idx ON galleries(drive_folder_id);
--> statement-breakpoint
-- Called inside withTenant(): the requesting tenant comes from app.tenant_id, never from an argument.
-- Returns true only when a non-deleted gallery of ANOTHER tenant uses the folder, and then writes
-- exactly one DRIVE_FOLDER_CLAIM_CONFLICT audit row (folder ID stored as SHA-256 only).
-- The advisory lock serializes concurrent claims of the same folder until the caller commits.
CREATE OR REPLACE FUNCTION drive_folder_claimed_by_other_tenant(p_folder_id text, p_actor_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  requesting_tenant uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
  other_tenants uuid[];
BEGIN
  IF requesting_tenant IS NULL THEN
    RAISE EXCEPTION 'app.tenant_id is not set' USING ERRCODE = '42501';
  END IF;
  IF p_folder_id IS NULL OR p_folder_id = '' THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('frameselect.drive_folder:' || p_folder_id, 0));
  SELECT array_agg(DISTINCT g.tenant_id ORDER BY g.tenant_id) INTO other_tenants
  FROM galleries g
  WHERE g.drive_folder_id = p_folder_id
    AND g.tenant_id <> requesting_tenant
    AND g.deleted_at IS NULL
    AND g.status <> 'DELETED';
  IF other_tenants IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO platform_audit_events (tenant_id, actor_id, action, metadata)
  VALUES (
    requesting_tenant,
    coalesce(nullif(p_actor_id, ''), 'unknown'),
    'DRIVE_FOLDER_CLAIM_CONFLICT',
    jsonb_build_object(
      'folderIdSha256', encode(sha256(convert_to(p_folder_id, 'UTF8')), 'hex'),
      'requestingTenantId', requesting_tenant,
      'existingTenantIds', to_jsonb(other_tenants)
    )
  );
  RETURN true;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION drive_folder_claimed_by_other_tenant(text, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'frameselect_app') THEN
    GRANT EXECUTE ON FUNCTION drive_folder_claimed_by_other_tenant(text, text) TO frameselect_app;
  END IF;
END $$;
