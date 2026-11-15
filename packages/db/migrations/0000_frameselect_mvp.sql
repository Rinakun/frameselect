CREATE EXTENSION IF NOT EXISTS pgcrypto;
--> statement-breakpoint
CREATE TYPE gallery_status AS ENUM ('DRAFT','PROCESSING','READY','OPEN','EXPIRED','FAILED','DELETED');
CREATE TYPE tenant_status AS ENUM ('active','suspended');
CREATE TYPE membership_role AS ENUM ('owner','photographer');
CREATE TYPE photo_status AS ENUM ('pending','processing','ready','failed','unavailable');
CREATE TYPE derivative_variant AS ENUM ('thumb','grid','preview');
CREATE TYPE event_actor AS ENUM ('client','photographer','platform_admin','system');
CREATE TYPE invitation_status AS ENUM ('pending','accepted','revoked','expired');
--> statement-breakpoint
CREATE TABLE users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  platform_role text NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE sessions (
  id text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  ip_address text,
  user_agent text,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE accounts (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider_id, account_id)
);
CREATE INDEX accounts_user_idx ON accounts(user_id);

CREATE TABLE verifications (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifications_identifier_idx ON verifications(identifier);

CREATE TABLE tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(120) NOT NULL,
  slug varchar(80) NOT NULL UNIQUE,
  status tenant_status NOT NULL DEFAULT 'active',
  suspended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tenant_memberships (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role membership_role NOT NULL DEFAULT 'photographer',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX tenant_memberships_user_idx ON tenant_memberships(user_id);

CREATE TABLE plan_limits (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  active_gallery_limit integer NOT NULL DEFAULT 10 CHECK (active_gallery_limit > 0),
  photos_per_gallery_limit integer NOT NULL DEFAULT 300 CHECK (photos_per_gallery_limit BETWEEN 1 AND 300),
  storage_bytes_limit bigint NOT NULL DEFAULT 10737418240 CHECK (storage_bytes_limit > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email text NOT NULL,
  role membership_role NOT NULL DEFAULT 'photographer',
  token_hash varchar(64) NOT NULL UNIQUE,
  status invitation_status NOT NULL DEFAULT 'pending',
  invited_by text NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invitations_tenant_email_idx ON invitations(tenant_id, lower(email));

CREATE TABLE galleries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  title varchar(120) NOT NULL,
  client_name varchar(120) NOT NULL,
  client_email text,
  notes varchar(500),
  public_token_hash varchar(64) NOT NULL UNIQUE,
  pin_hash text NOT NULL,
  drive_folder_id text NOT NULL,
  drive_resource_key text,
  max_selections integer NOT NULL CHECK (max_selections BETWEEN 1 AND 300),
  status gallery_status NOT NULL DEFAULT 'DRAFT',
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  photo_count integer NOT NULL DEFAULT 0 CHECK (photo_count >= 0),
  processed_count integer NOT NULL DEFAULT 0 CHECK (processed_count >= 0),
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  last_import_error text,
  expires_at timestamptz NOT NULL,
  published_at timestamptz,
  submitted_at timestamptz,
  locked_at timestamptz,
  deleted_at timestamptz,
  derivatives_purged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX galleries_tenant_status_idx ON galleries(tenant_id, status);
CREATE INDEX galleries_expiry_idx ON galleries(expires_at);

CREATE TABLE gallery_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  gallery_id uuid NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  drive_file_id text NOT NULL,
  file_name text NOT NULL,
  mime_type varchar(80) NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size >= 0),
  width integer,
  height integer,
  modified_time timestamptz NOT NULL,
  md5_checksum varchar(64),
  sort_order integer NOT NULL DEFAULT 0,
  status photo_status NOT NULL DEFAULT 'pending',
  error_code varchar(80),
  error_message text,
  retry_count integer NOT NULL DEFAULT 0,
  available boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(gallery_id, drive_file_id)
);
CREATE INDEX gallery_photos_manifest_idx ON gallery_photos(gallery_id, sort_order, id);
CREATE INDEX gallery_photos_tenant_idx ON gallery_photos(tenant_id);

CREATE TABLE photo_derivatives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  gallery_id uuid NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  photo_id uuid NOT NULL REFERENCES gallery_photos(id) ON DELETE CASCADE,
  variant derivative_variant NOT NULL,
  object_key text NOT NULL,
  checksum varchar(64) NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  byte_size bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(photo_id, variant, checksum)
);
CREATE INDEX photo_derivatives_gallery_idx ON photo_derivatives(gallery_id);

CREATE TABLE photo_feedback (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  gallery_id uuid NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  photo_id uuid NOT NULL REFERENCES gallery_photos(id) ON DELETE CASCADE,
  selected boolean NOT NULL DEFAULT false,
  comment varchar(300),
  selected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gallery_id, photo_id)
);
CREATE INDEX photo_feedback_selected_idx ON photo_feedback(gallery_id, selected);

CREATE TABLE gallery_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  gallery_id uuid NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  type varchar(80) NOT NULL,
  actor event_actor NOT NULL,
  actor_id text,
  idempotency_key varchar(128),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gallery_events_timeline_idx ON gallery_events(gallery_id, created_at DESC);
CREATE UNIQUE INDEX gallery_events_idempotency_unique ON gallery_events(gallery_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE access_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  gallery_id uuid NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  token_hash varchar(64) NOT NULL UNIQUE,
  ip_hash text NOT NULL,
  user_agent_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_sessions_expiry_idx ON access_sessions(expires_at);

CREATE TABLE outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  aggregate_id uuid NOT NULL,
  type varchar(80) NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_pending_idx ON outbox_events(published_at, available_at) WHERE published_at IS NULL;

CREATE TABLE platform_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id) ON DELETE SET NULL,
  actor_id text NOT NULL,
  action varchar(80) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_audit_timeline_idx ON platform_audit_events(created_at DESC);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_tenant_matches(row_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT row_tenant::text = current_setting('app.tenant_id', true)
      OR current_setting('app.platform_admin', true) = 'true'
$$;

CREATE OR REPLACE FUNCTION lookup_public_gallery(p_token_hash text)
RETURNS TABLE(gallery_id uuid, tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT id, galleries.tenant_id
  FROM galleries
  WHERE public_token_hash = p_token_hash
    AND status NOT IN ('DELETED','EXPIRED')
    AND expires_at > now()
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION lookup_active_membership(p_user_id text, p_tenant_id uuid DEFAULT NULL)
RETURNS TABLE(tenant_id uuid, tenant_name text, tenant_slug text, membership_role membership_role)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT t.id, t.name::text, t.slug::text, tm.role
  FROM tenant_memberships tm
  JOIN tenants t ON t.id = tm.tenant_id
  WHERE tm.user_id = p_user_id
    AND t.status = 'active'
    AND (p_tenant_id IS NULL OR t.id = p_tenant_id)
  ORDER BY tm.created_at
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION lookup_public_gallery(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_active_membership(text, uuid) FROM PUBLIC;
--> statement-breakpoint
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE galleries ENABLE ROW LEVEL SECURITY;
ALTER TABLE gallery_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_derivatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE gallery_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_audit_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenants_isolation ON tenants USING (app_tenant_matches(id)) WITH CHECK (app_tenant_matches(id));
CREATE POLICY memberships_isolation ON tenant_memberships USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY limits_isolation ON plan_limits USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY invitations_isolation ON invitations USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY galleries_isolation ON galleries USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY photos_isolation ON gallery_photos USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY derivatives_isolation ON photo_derivatives USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY feedback_isolation ON photo_feedback USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY events_read ON gallery_events FOR SELECT USING (app_tenant_matches(tenant_id));
CREATE POLICY events_append ON gallery_events FOR INSERT WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY events_retention ON gallery_events FOR DELETE USING (current_setting('app.platform_admin', true) = 'true');
CREATE POLICY access_sessions_isolation ON access_sessions USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY outbox_isolation ON outbox_events USING (app_tenant_matches(tenant_id)) WITH CHECK (app_tenant_matches(tenant_id));
CREATE POLICY platform_audit_admin ON platform_audit_events USING (current_setting('app.platform_admin', true) = 'true') WITH CHECK (current_setting('app.platform_admin', true) = 'true');
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'frameselect_app') THEN
    GRANT USAGE ON SCHEMA public TO frameselect_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO frameselect_app;
    REVOKE UPDATE ON gallery_events FROM frameselect_app;
    GRANT EXECUTE ON FUNCTION lookup_public_gallery(text) TO frameselect_app;
    GRANT EXECUTE ON FUNCTION lookup_active_membership(text, uuid) TO frameselect_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO frameselect_app;
  END IF;
END $$;
