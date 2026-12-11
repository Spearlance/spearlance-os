-- Fulfillment, Phase 1 foundation (docs/fulfillment/MIGRATIONS-PROPOSED.md 1.1 to 1.6).
--
-- Purely additive: four new tables, three new functions, one feature flag row.
-- No existing table, policy, function or trigger is changed.
--
-- Access model for every table here:
--   * admin (user_roles)            read all clients, write
--   * fmm   (user_roles) + assigned read assigned clients, no write
--   * web_designer, client, anon    nothing
-- Roles are read from user_roles (via has_role), never from profiles.role.
--
-- Disabling a module never deletes anything: there is no DELETE grant or
-- policy on the entitlement or mapping tables.
--
-- Down: supabase/migrations/down/20261210100000_fulfillment_foundation.down.sql

-- ---------------------------------------------------------------------------
-- 1.1 Feature flag. Rollout visibility only; it is not access control.
-- ---------------------------------------------------------------------------
INSERT INTO public.feature_flags (key, name, description, enabled, category)
VALUES (
  'fulfillment',
  'Fulfillment',
  'Shows the staff-only Fulfillment area (per-client service modules). Access is still enforced per client and role.',
  false,
  'fulfillment'
)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 1.2 Module catalogue (global lookup).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_modules (
  key           text PRIMARY KEY,
  label         text NOT NULL,
  sort_order    integer NOT NULL,
  is_available  boolean NOT NULL DEFAULT true,   -- false = sold later; cannot be activated yet
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fulfillment_modules_key_format CHECK (key ~ '^[a-z][a-z0-9_]*$')
);

COMMENT ON TABLE public.fulfillment_modules IS
  'Catalogue of Spearlance fulfillment services. One row per module key. Global, not per client.';

INSERT INTO public.fulfillment_modules (key, label, sort_order, is_available) VALUES
  ('website',       'Website Management',                               10, true),
  ('seo',           'SEO Workbook',                                     20, true),
  ('aeo',           'AEO Buyer Question Map',                           30, true),
  ('authority',     'Business Authority Map',                           40, true),
  ('ai_visibility', 'AI Visibility Tracking',                           50, true),
  ('local_seo',     'Local SEO / Google Business Profile Management',   60, false),
  ('google_ads',    'Google Ads Management',                            70, false)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Access helper shared by the policies below.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_access_fulfillment(_user_id uuid, _client_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT _user_id IS NOT NULL
     AND (
       public.has_role(_user_id, 'admin'::public.app_role)
       OR (
         public.has_role(_user_id, 'fmm'::public.app_role)
         AND EXISTS (
           SELECT 1 FROM public.profiles p
           WHERE p.id = _user_id AND _client_id = ANY (p.associated_client_ids)
         )
       )
     );
$$;

COMMENT ON FUNCTION public.can_access_fulfillment(uuid, uuid) IS
  'True for admins, and for FMMs assigned to the client. Web designers and client users are excluded.';

REVOKE ALL ON FUNCTION public.can_access_fulfillment(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_fulfillment(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1.3 Per-client entitlement.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_fulfillment_modules (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id                uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  module_key               text NOT NULL REFERENCES public.fulfillment_modules(key),
  state                    text NOT NULL DEFAULT 'not_configured',
  effective_from           date,
  effective_to             date,
  readiness                jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved_cadence         text,
  approved_account_scopes  jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes                    text,
  updated_by               uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_fulfillment_modules_unique UNIQUE (client_id, module_key),
  CONSTRAINT client_fulfillment_modules_tenant_key UNIQUE (client_id, id),
  CONSTRAINT client_fulfillment_modules_state CHECK (
    state IN ('not_configured', 'configured', 'active', 'paused', 'ended')
  ),
  CONSTRAINT client_fulfillment_modules_dates CHECK (
    effective_from IS NULL OR effective_to IS NULL OR effective_to >= effective_from
  ),
  CONSTRAINT client_fulfillment_modules_readiness_object CHECK (jsonb_typeof(readiness) = 'object'),
  CONSTRAINT client_fulfillment_modules_scopes_array CHECK (jsonb_typeof(approved_account_scopes) = 'array')
);

COMMENT ON TABLE public.client_fulfillment_modules IS
  'Which Spearlance services a client has. Only state = active, inside its effective dates, permits module work. Rows are never deleted; ending a service sets state = ended.';

CREATE INDEX IF NOT EXISTS idx_client_fulfillment_modules_client
  ON public.client_fulfillment_modules (client_id);

DROP TRIGGER IF EXISTS update_client_fulfillment_modules_updated_at ON public.client_fulfillment_modules;
CREATE TRIGGER update_client_fulfillment_modules_updated_at
  BEFORE UPDATE ON public.client_fulfillment_modules
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- A module marked unavailable in the catalogue cannot be activated.
CREATE OR REPLACE FUNCTION public.client_fulfillment_modules_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF NEW.state = 'active'
     AND NOT EXISTS (
       SELECT 1 FROM public.fulfillment_modules m WHERE m.key = NEW.module_key AND m.is_available
     ) THEN
    RAISE EXCEPTION 'Module % is not available yet and cannot be activated', NEW.module_key
      USING ERRCODE = 'check_violation';
  END IF;
  IF auth.uid() IS NOT NULL THEN
    NEW.updated_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS client_fulfillment_modules_guard ON public.client_fulfillment_modules;
CREATE TRIGGER client_fulfillment_modules_guard
  BEFORE INSERT OR UPDATE ON public.client_fulfillment_modules
  FOR EACH ROW EXECUTE FUNCTION public.client_fulfillment_modules_guard();

-- ---------------------------------------------------------------------------
-- 1.4 ClickUp mapping (identifiers only; no token is stored here).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_clickup_mappings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid NOT NULL UNIQUE REFERENCES public.clients(id) ON DELETE CASCADE,
  workspace_id     text,
  space_id         text,
  folder_id        text,
  primary_list_id  text,
  board_view_id    text,
  board_url        text,
  mapping_version  integer NOT NULL DEFAULT 1,
  mapping_state    text NOT NULL DEFAULT 'unverified',
  verified_at      timestamptz,
  verified_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_clickup_mappings_state CHECK (mapping_state IN ('unverified', 'verified', 'invalid')),
  CONSTRAINT client_clickup_mappings_board_url CHECK (
    board_url IS NULL OR board_url ~ '^https://app\.clickup\.com/[^[:space:]]+$'
  ),
  CONSTRAINT client_clickup_mappings_verified_needs_url CHECK (
    mapping_state <> 'verified' OR (board_url IS NOT NULL AND verified_at IS NOT NULL)
  )
);

COMMENT ON TABLE public.client_clickup_mappings IS
  'Where a client''s work lives in ClickUp. Entered by ID and verified by an admin; never matched by name. Holds identifiers only.';

-- Any change to an identifier or the URL bumps the version and returns a
-- verified mapping to unverified. Verifying is always a separate, later step,
-- so what was verified is exactly what is stored.
CREATE OR REPLACE FUNCTION public.client_clickup_mappings_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.workspace_id, NEW.space_id, NEW.folder_id, NEW.primary_list_id, NEW.board_view_id, NEW.board_url)
       IS DISTINCT FROM
       (OLD.workspace_id, OLD.space_id, OLD.folder_id, OLD.primary_list_id, OLD.board_view_id, OLD.board_url) THEN
      NEW.mapping_version := OLD.mapping_version + 1;
      IF NEW.mapping_state = 'verified' AND OLD.mapping_state = 'verified' THEN
        NEW.mapping_state := 'unverified';
      END IF;
    END IF;
  END IF;

  IF NEW.mapping_state = 'verified' THEN
    IF TG_OP = 'INSERT' OR OLD.mapping_state IS DISTINCT FROM 'verified' THEN
      NEW.verified_at := now();
      NEW.verified_by := auth.uid();
    END IF;
  ELSE
    NEW.verified_at := NULL;
    NEW.verified_by := NULL;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    NEW.updated_by := auth.uid();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS client_clickup_mappings_guard ON public.client_clickup_mappings;
CREATE TRIGGER client_clickup_mappings_guard
  BEFORE INSERT OR UPDATE ON public.client_clickup_mappings
  FOR EACH ROW EXECUTE FUNCTION public.client_clickup_mappings_guard();

-- ---------------------------------------------------------------------------
-- 1.5 The single server-side entitlement check.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_fulfillment_module(_client_id uuid, _module_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT
    -- Callers: the service role (workers, Edge Functions), a database-side job
    -- with no JWT, or a staff user who may see this client.
    (
      COALESCE(auth.role(), '') = 'service_role'
      OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin'))
      OR public.can_access_fulfillment(auth.uid(), _client_id)
    )
    AND EXISTS (
      SELECT 1
      FROM public.client_fulfillment_modules cfm
      JOIN public.fulfillment_modules m ON m.key = cfm.module_key
      WHERE cfm.client_id = _client_id
        AND cfm.module_key = _module_key
        AND cfm.state = 'active'
        AND m.is_available
        AND (cfm.effective_from IS NULL OR cfm.effective_from <= CURRENT_DATE)
        AND (cfm.effective_to   IS NULL OR cfm.effective_to   >= CURRENT_DATE)
    );
$$;

COMMENT ON FUNCTION public.has_fulfillment_module(uuid, text) IS
  'True only when the client has the module in state active, inside its effective dates, and the caller may see the client. Every policy, API and worker uses this one check.';

REVOKE ALL ON FUNCTION public.has_fulfillment_module(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_fulfillment_module(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1.6 Append-only audit log, written by triggers only.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  table_name  text NOT NULL,
  record_id   uuid,
  action      text NOT NULL,
  actor_id    uuid,
  before      jsonb,
  after       jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fulfillment_audit_log_action CHECK (action IN ('INSERT', 'UPDATE', 'DELETE'))
);

COMMENT ON TABLE public.fulfillment_audit_log IS
  'Who changed a fulfillment entitlement or ClickUp mapping, with before and after. Rows are written by triggers; no role can insert, update or delete through the API.';

CREATE INDEX IF NOT EXISTS idx_fulfillment_audit_log_client
  ON public.fulfillment_audit_log (client_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.fulfillment_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
BEGIN
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, before, after)
  VALUES (
    COALESCE((v_new ->> 'client_id')::uuid, (v_old ->> 'client_id')::uuid),
    TG_TABLE_NAME,
    COALESCE((v_new ->> 'id')::uuid, (v_old ->> 'id')::uuid),
    TG_OP,
    auth.uid(),
    v_old,
    v_new
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS client_fulfillment_modules_audit ON public.client_fulfillment_modules;
CREATE TRIGGER client_fulfillment_modules_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.client_fulfillment_modules
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

DROP TRIGGER IF EXISTS client_clickup_mappings_audit ON public.client_clickup_mappings;
CREATE TRIGGER client_clickup_mappings_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.client_clickup_mappings
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

REVOKE ALL ON FUNCTION public.fulfillment_audit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.client_fulfillment_modules_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.client_clickup_mappings_guard() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Grants and row-level security. Closed by default.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.fulfillment_modules         FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.client_fulfillment_modules  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.client_clickup_mappings     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.fulfillment_audit_log       FROM PUBLIC, anon, authenticated;

GRANT SELECT                 ON public.fulfillment_modules        TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.client_fulfillment_modules TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.client_clickup_mappings    TO authenticated;
GRANT SELECT                 ON public.fulfillment_audit_log      TO authenticated;

ALTER TABLE public.fulfillment_modules        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_fulfillment_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_clickup_mappings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_audit_log      ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Fulfillment staff can read the module catalogue" ON public.fulfillment_modules;
CREATE POLICY "Fulfillment staff can read the module catalogue"
  ON public.fulfillment_modules FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'fmm'::public.app_role)
  );

DROP POLICY IF EXISTS "Fulfillment staff can read client modules" ON public.client_fulfillment_modules;
CREATE POLICY "Fulfillment staff can read client modules"
  ON public.client_fulfillment_modules FOR SELECT TO authenticated
  USING (public.can_access_fulfillment(auth.uid(), client_id));

DROP POLICY IF EXISTS "Admins can add client modules" ON public.client_fulfillment_modules;
CREATE POLICY "Admins can add client modules"
  ON public.client_fulfillment_modules FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins can change client modules" ON public.client_fulfillment_modules;
CREATE POLICY "Admins can change client modules"
  ON public.client_fulfillment_modules FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Fulfillment staff can read ClickUp mappings" ON public.client_clickup_mappings;
CREATE POLICY "Fulfillment staff can read ClickUp mappings"
  ON public.client_clickup_mappings FOR SELECT TO authenticated
  USING (public.can_access_fulfillment(auth.uid(), client_id));

DROP POLICY IF EXISTS "Admins can add ClickUp mappings" ON public.client_clickup_mappings;
CREATE POLICY "Admins can add ClickUp mappings"
  ON public.client_clickup_mappings FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins can change ClickUp mappings" ON public.client_clickup_mappings;
CREATE POLICY "Admins can change ClickUp mappings"
  ON public.client_clickup_mappings FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins can read the fulfillment audit log" ON public.fulfillment_audit_log;
CREATE POLICY "Admins can read the fulfillment audit log"
  ON public.fulfillment_audit_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));
