CREATE OR REPLACE FUNCTION lookup_public_gallery(p_token_hash text)
RETURNS TABLE(gallery_id uuid, tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT g.id, g.tenant_id
  FROM galleries g
  JOIN tenants t ON t.id = g.tenant_id
  WHERE g.public_token_hash = p_token_hash
    AND g.status NOT IN ('DELETED','EXPIRED')
    AND g.deleted_at IS NULL
    AND g.expires_at > now()
    AND t.status = 'active'
  LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION lookup_public_gallery(text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'frameselect_app') THEN
    GRANT EXECUTE ON FUNCTION lookup_public_gallery(text) TO frameselect_app;
  END IF;
END $$;
