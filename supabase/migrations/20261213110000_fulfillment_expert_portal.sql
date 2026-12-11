-- Fulfillment Phase 8, Step 3 of Verified Expert & Authority Building: the expert approvals link (profile part).
--
-- Every expert gets ONE continuous, private "approvals link". It is created
-- automatically when the expert is added, it does not expire, and it opens a page
-- with no login. Through it the expert can see and edit their own profile and,
-- in a later step, approve pitches. Staff (admin, FMM for the client) can copy
-- the link and revoke or replace it. AGENTS CAN NEVER READ IT: holding the link
-- lets you act as the expert, and an agent must not be able to approve on an
-- expert's behalf.
--
-- What is added:
--   expert_portal_links       one row per link. Holds the token itself (staff must be able to
--                             copy the same link again) and its SHA-256 hash (the lookup key).
--                             CLOSED: row-level security on, no policy, no grant to anon,
--                             authenticated or service_role. Reached only through the
--                             SECURITY DEFINER functions below. NOT audited by trigger, so the
--                             token can never be copied into the audit log.
--   expert_portal_link_hits   one row per use, for the per-link rolling-hour rate limit. Closed.
--   expert_portal_get_profile, expert_portal_update_profile, expert_portal_save_credential,
--   expert_portal_save_membership, expert_portal_save_profile_url
--                             the PUBLIC surface: take the token, do ALL authorization, return
--                             a jsonb envelope ({ok:true,...} or {ok:false,code}). Callable ONLY
--                             by service_role (the expert-portal Edge Function).
--   fulfillment_get_expert_portal_link, fulfillment_regenerate_expert_portal_link,
--   fulfillment_revoke_expert_portal_link
--                             the PEOPLE surface (admin, or FMM with access to the client).
--                             Refused for agents.
--   a trigger that creates the link when an expert entity is added (or an entity becomes an
--   expert) and revokes it when an entity stops being an expert; a backfill for existing experts.
--   fulfillment_expert_overview now also says whether a link exists and when it was last used
--   (never the token or the hash).
--   fulfillment_audit() learns one extra actor kind, 'expert' (used only when there is no
--   signed-in user and the portal function has said so); every other caller gets what it got.
--
-- A link resolves only while: the link is active, the expert entity is active and of type
-- expert, the client's authority module is active (state, availability and effective dates,
-- checked here directly because has_fulfillment_module checks the caller), and the feature
-- flag fulfillment_experts is enabled. Anything else is reported exactly like an unknown
-- token (code not_found). Limits per link, enforced here: 120 reads and 30 writes per
-- rolling hour (code rate_limited).
--
-- Writes through the link set data_source = 'expert_portal' and verification_status =
-- 'self_reported' on the touched record, clear verified_by, leave created_by empty, and are
-- audited with actor kind 'expert'. An expert's edit to a verified record un-verifies it.
-- No deletes.
--
-- TWO FACTORS. The link token alone reveals nothing (expert_portal_check says only that a
-- valid link needs a password or a first-time setup). Every link is created with a one-time
-- SETUP CODE (10 characters, no 0/O/1/I/L) that staff read and hand over separately; the
-- expert uses it once to choose a password (12 to 200 characters, not the code, not
-- containing their name); the code is then nulled. The password is kept only as bcrypt
-- (pgcrypto crypt/gen_salt('bf', 12), the strongest scheme pgcrypto offers here) over the
-- SHA-256 of the password (so bcrypt's 72-byte limit cannot truncate it). Sign-in and setup
-- return a 12-hour session token (32 random bytes, only its hash is stored); every data
-- action needs the link token AND a live session. 5 failed attempts in 15 minutes lock
-- sign-in for the link for 15 minutes. One bcrypt run is done whether or not a password
-- exists. Staff can reset the password (new setup code, sessions ended) or replace the link
-- (same, plus a new token). Setup code, password, hashes and session tokens never reach the
-- audit log, an overview, an agent, or a public response.
-- Nothing here schedules anything, calls an outside provider or sends anything.
-- Additive only. Applied to Dev only. Production needs a separate approval.
-- Requires: 20261213100000 (expert records).
-- Down: supabase/migrations/down/20261213110000_fulfillment_expert_portal.down.sql
-- Test: supabase/migrations/tests/20261213110000_fulfillment_expert_portal.test.sql

-- ---------------------------------------------------------------------------
-- 1. Closed tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expert_portal_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id   uuid NOT NULL,
  token       text,
  token_hash  text NOT NULL,
  status      text NOT NULL DEFAULT 'active',
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at  timestamptz,
  revoked_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_used_at timestamptz,
  use_count   bigint NOT NULL DEFAULT 0,
  -- Second factor. setup_code is the one-time code staff hand over separately; it is
  -- nulled when the expert chooses a password. password_hash is a salted slow hash
  -- (bcrypt cost 12 over the SHA-256 of the password); the password itself is never kept.
  setup_code        text,
  password_hash     text,
  password_set_at   timestamptz,
  last_signin_at    timestamptz,
  locked_until      timestamptz,
  failures_reset_at timestamptz,
  CONSTRAINT expert_portal_links_setup_shape CHECK (setup_code IS NULL OR setup_code ~ '^[A-HJ-KM-NP-Z2-9]{10}$'),
  CONSTRAINT expert_portal_links_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT expert_portal_links_hash UNIQUE (token_hash),
  CONSTRAINT expert_portal_links_status CHECK (status IN ('active', 'revoked')),
  CONSTRAINT expert_portal_links_token_shape CHECK (token IS NULL OR (length(token) >= 43 AND token ~ '^[A-Za-z0-9_-]+$')),
  CONSTRAINT expert_portal_links_token_state CHECK ((status = 'active') = (token IS NOT NULL)),
  CONSTRAINT expert_portal_links_revoked CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);
-- Exactly one active link per expert.
CREATE UNIQUE INDEX IF NOT EXISTS expert_portal_links_one_active
  ON public.expert_portal_links (entity_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_expert_portal_links_entity ON public.expert_portal_links (client_id, entity_id);
COMMENT ON TABLE public.expert_portal_links IS
  'The private approvals link of one expert. CLOSED: no policy and no grant to any API role; reached only through SECURITY DEFINER functions. token is kept so staff can copy the same link again (null once revoked); token_hash is the lookup key. Never audited by trigger, never returned to an agent.';

CREATE TABLE IF NOT EXISTS public.expert_portal_link_hits (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  link_id uuid NOT NULL REFERENCES public.expert_portal_links(id) ON DELETE CASCADE,
  kind    text NOT NULL,
  at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expert_portal_link_hits_kind CHECK (kind IN ('read', 'write'))
);
CREATE INDEX IF NOT EXISTS idx_expert_portal_link_hits ON public.expert_portal_link_hits (link_id, at);
COMMENT ON TABLE public.expert_portal_link_hits IS
  'One row per use of an approvals link, kept for one hour, for the rolling per-link rate limit. CLOSED.';

-- Sessions: a 12-hour session token (32 random bytes), stored only as its SHA-256 hash.
CREATE TABLE IF NOT EXISTS public.expert_portal_sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id    uuid NOT NULL REFERENCES public.expert_portal_links(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_expert_portal_sessions_link ON public.expert_portal_sessions (link_id);
COMMENT ON TABLE public.expert_portal_sessions IS 'Sign-in sessions of approvals links. CLOSED. Only the hash of the session token is kept.';

-- Failed sign-in or setup-code attempts, for the lockout. Holds no secret.
CREATE TABLE IF NOT EXISTS public.expert_portal_attempts (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  link_id uuid NOT NULL REFERENCES public.expert_portal_links(id) ON DELETE CASCADE,
  at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_expert_portal_attempts ON public.expert_portal_attempts (link_id, at);
COMMENT ON TABLE public.expert_portal_attempts IS 'Failed password or setup-code attempts per link (lockout: 5 within 15 minutes). CLOSED.';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['expert_portal_links', 'expert_portal_link_hits', 'expert_portal_sessions', 'expert_portal_attempts'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    -- No policy on purpose: nobody reads these through the API.
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Audit: one extra actor kind, only for the portal functions
-- ---------------------------------------------------------------------------
-- Same function as 20261211110000 with one change: when there is no signed-in
-- user and the portal function has set app.ff_actor_kind to 'expert' for this
-- transaction, the actor kind is 'expert'. Every other caller gets exactly what
-- it got before. The hidden-column list is unchanged and none of the tables it
-- is attached to holds a token.
CREATE OR REPLACE FUNCTION public.fulfillment_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_hidden text[] := ARRAY['credentials_notes', 'cost_per_month', 'affiliate_url', 'full_content'];
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) - v_hidden END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) - v_hidden END;
  v_client uuid := COALESCE((v_new ->> 'client_id')::uuid, (v_old ->> 'client_id')::uuid);
BEGIN
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (
    (SELECT c.id FROM public.clients c WHERE c.id = v_client),
    TG_TABLE_NAME,
    COALESCE((v_new ->> 'id')::uuid, (v_old ->> 'id')::uuid),
    TG_OP,
    auth.uid(),
    COALESCE(
      CASE WHEN auth.uid() IS NULL AND current_setting('app.ff_actor_kind', true) = 'expert' THEN 'expert' END,
      public.fulfillment_caller_kind(),
      CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END),
    v_old,
    v_new
  );
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fulfillment_audit() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Internal helpers (callable by nobody through the API)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ff_portal_hash(_token text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$ SELECT encode(sha256(convert_to(_token, 'UTF8')), 'hex') $$;

-- 32 random bytes as URL-safe base64 without padding: 43 characters.
CREATE OR REPLACE FUNCTION public.ff_portal_new_token()
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = 'public'
AS $$ SELECT translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_') $$;

-- A link event in the audit log. The caller passes only safe fields; no token,
-- setup code, password, session or hash is ever part of an entry.
CREATE OR REPLACE FUNCTION public.ff_portal_log(_client_id uuid, _link_id uuid, _action text, _event text, _entity_id uuid, _kind text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (_client_id, 'expert_portal_links', _link_id, _action, auth.uid(),
          COALESCE(_kind, public.fulfillment_caller_kind(), CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END),
          NULL, jsonb_build_object('event', _event, 'entity_id', _entity_id));
END $$;

-- 10 characters from an alphabet without 0, O, 1, I or L.
CREATE OR REPLACE FUNCTION public.ff_portal_new_setup_code()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = 'public'
AS $$
DECLARE
  v_alpha constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(10);
  v_out text := '';
  i integer;
BEGIN
  FOR i IN 0..9 LOOP
    v_out := v_out || substr(v_alpha, (get_byte(v_bytes, i) % length(v_alpha)) + 1, 1);
  END LOOP;
  RETURN v_out;
END $$;

-- The password is hashed with SHA-256 first so that bcrypt's 72-byte limit never
-- silently ignores the end of a long password; then bcrypt, cost 12, per-hash salt.
CREATE OR REPLACE FUNCTION public.ff_portal_pw(_pw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$ SELECT encode(sha256(convert_to(_pw, 'UTF8')), 'hex') $$;

-- Creates the one active link of an expert, with a new setup code and no password.
-- Fails with a unique violation if an active link exists.
CREATE OR REPLACE FUNCTION public.ff_portal_create_link(_client_id uuid, _entity_id uuid, _event text DEFAULT 'created')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_token text := public.ff_portal_new_token();
  v_id uuid;
BEGIN
  INSERT INTO public.expert_portal_links (client_id, entity_id, token, token_hash, created_by, setup_code)
  VALUES (_client_id, _entity_id, v_token, public.ff_portal_hash(v_token), auth.uid(), public.ff_portal_new_setup_code())
  RETURNING id INTO v_id;
  PERFORM public.ff_portal_log(_client_id, v_id, 'INSERT', _event, _entity_id);
  RETURN v_id;
END $$;

-- Ends the active link of an expert, if any. The token, setup code and password
-- hash are wiped and every session ends; the token hash stays so that a revoked
-- token still resolves to "not found" and never to another link.
CREATE OR REPLACE FUNCTION public.ff_portal_revoke_link(_client_id uuid, _entity_id uuid, _event text DEFAULT 'revoked')
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_id uuid;
BEGIN
  UPDATE public.expert_portal_links
     SET status = 'revoked', token = NULL, setup_code = NULL, password_hash = NULL, revoked_at = now(), revoked_by = auth.uid()
   WHERE client_id = _client_id AND entity_id = _entity_id AND status = 'active'
   RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.expert_portal_sessions SET revoked_at = now() WHERE link_id = v_id AND revoked_at IS NULL;
  PERFORM public.ff_portal_log(_client_id, v_id, 'UPDATE', _event, _entity_id);
  RETURN true;
END $$;

-- Keeps links in step with entities: an expert gets a link; a former expert loses it.
CREATE OR REPLACE FUNCTION public.ff_portal_entity_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF NEW.entity_type = 'expert' AND (TG_OP = 'INSERT' OR OLD.entity_type IS DISTINCT FROM 'expert') THEN
    IF NOT EXISTS (SELECT 1 FROM public.expert_portal_links l WHERE l.entity_id = NEW.id AND l.status = 'active') THEN
      PERFORM public.ff_portal_create_link(NEW.client_id, NEW.id, 'created');
    END IF;
  ELSIF TG_OP = 'UPDATE' AND OLD.entity_type = 'expert' AND NEW.entity_type <> 'expert' THEN
    PERFORM public.ff_portal_revoke_link(NEW.client_id, NEW.id, 'revoked_not_an_expert');
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS authority_entities_portal_link ON public.authority_entities;
CREATE TRIGGER authority_entities_portal_link AFTER INSERT OR UPDATE OF entity_type ON public.authority_entities
  FOR EACH ROW EXECUTE FUNCTION public.ff_portal_entity_trigger();

-- Small validators for the jsonb patches the public functions accept.
CREATE OR REPLACE FUNCTION public.ff_portal_str_ok(_p jsonb, _key text, _min integer, _max integer, _nullable boolean)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT CASE jsonb_typeof(_p -> _key)
    WHEN 'string' THEN length(btrim(_p ->> _key)) BETWEEN _min AND _max
    WHEN 'null'   THEN _nullable AND _min = 0
    ELSE false END
$$;

-- A full http or https address, normalized; NULL when not acceptable. Stricter
-- than normalize_page_url: no spaces or control characters, no quotes, angle
-- brackets, backticks or backslashes, no user name or password, at most 2000.
CREATE OR REPLACE FUNCTION public.ff_portal_url(_s text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT CASE
    WHEN _s IS NULL OR length(btrim(_s)) > 2000 THEN NULL
    WHEN btrim(_s) !~ '^[Hh][Tt][Tt][Pp][Ss]?://[^/?#@[:space:][:cntrl:]<>"''`\\]+([/?#][^[:space:][:cntrl:]<>"''`\\]*)?$' THEN NULL
    ELSE public.normalize_page_url(btrim(_s)) END
$$;

CREATE OR REPLACE FUNCTION public.ff_portal_date(_s text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path = 'public'
AS $$
DECLARE d date;
BEGIN
  IF _s IS NULL OR _s !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN NULL; END IF;
  d := _s::date;
  IF d < DATE '1900-01-01' OR d > DATE '2100-12-31' THEN RETURN NULL; END IF;
  RETURN d;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END $$;

-- Who may ask: resolves a link token (and, for data actions, a session token).
-- o_code is 'ok', 'not_found', 'rate_limited' or 'unauthorized' (link fine, no valid
-- session). 'not_found' is the single answer for every reason a link does not work.
-- _kind: 'check' and 'auth' (no session needed; they count as reads for the rate
-- limit but do not count as use), 'read' and 'write' (session required).
CREATE OR REPLACE FUNCTION public.ff_portal_resolve(
  _token text, _kind text, _session text,
  OUT o_code text, OUT o_link_id uuid, OUT o_client_id uuid, OUT o_entity_id uuid)
RETURNS record
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  l public.expert_portal_links;
  v_reads integer;
  v_writes integer;
  v_bucket text := CASE WHEN _kind = 'write' THEN 'write' ELSE 'read' END;
BEGIN
  o_code := 'not_found';
  IF _kind NOT IN ('check', 'auth', 'read', 'write') OR _token IS NULL OR length(_token) < 43 OR length(_token) > 128 OR _token !~ '^[A-Za-z0-9_-]+$' THEN
    RETURN;
  END IF;
  SELECT * INTO l FROM public.expert_portal_links
   WHERE token_hash = public.ff_portal_hash(_token) AND status = 'active'
   FOR UPDATE;
  IF l.id IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e
                  WHERE e.client_id = l.client_id AND e.id = l.entity_id AND e.entity_type = 'expert' AND e.status = 'active') THEN
    RETURN;
  END IF;
  -- The module check of has_fulfillment_module, replicated: that helper checks the caller.
  IF NOT EXISTS (
       SELECT 1 FROM public.client_fulfillment_modules cfm
         JOIN public.fulfillment_modules m ON m.key = cfm.module_key
        WHERE cfm.client_id = l.client_id AND cfm.module_key = 'authority' AND cfm.state = 'active' AND m.is_available
          AND (cfm.effective_from IS NULL OR cfm.effective_from <= CURRENT_DATE)
          AND (cfm.effective_to   IS NULL OR cfm.effective_to   >= CURRENT_DATE)) THEN
    RETURN;
  END IF;
  IF NOT COALESCE((SELECT f.enabled FROM public.feature_flags f WHERE f.key = 'fulfillment_experts'), false) THEN
    RETURN;
  END IF;

  DELETE FROM public.expert_portal_link_hits WHERE link_id = l.id AND at < now() - interval '1 hour';
  SELECT count(*) FILTER (WHERE kind = 'read'), count(*) FILTER (WHERE kind = 'write')
    INTO v_reads, v_writes FROM public.expert_portal_link_hits WHERE link_id = l.id;
  IF (v_bucket = 'read' AND v_reads >= 120) OR (v_bucket = 'write' AND v_writes >= 30) THEN
    o_code := 'rate_limited';
    RETURN;
  END IF;
  INSERT INTO public.expert_portal_link_hits (link_id, kind) VALUES (l.id, v_bucket);
  o_link_id := l.id;
  o_client_id := l.client_id;
  o_entity_id := l.entity_id;

  IF _kind IN ('read', 'write') THEN
    IF _session IS NULL OR length(_session) < 43 OR length(_session) > 128 OR _session !~ '^[A-Za-z0-9_-]+$'
       OR NOT EXISTS (SELECT 1 FROM public.expert_portal_sessions s
                       WHERE s.link_id = l.id AND s.token_hash = public.ff_portal_hash(_session)
                         AND s.revoked_at IS NULL AND s.expires_at > now()) THEN
      o_code := 'unauthorized';
      o_link_id := NULL; o_client_id := NULL; o_entity_id := NULL;
      RETURN;
    END IF;
    UPDATE public.expert_portal_links SET last_used_at = now(), use_count = use_count + 1 WHERE id = l.id;
  END IF;
  o_code := 'ok';
END $$;

-- What the expert may see. Nothing about any other record: no other expert, no
-- business-entity records, no contacts, tasks or opportunities, no verification
-- fields, no evidence addresses of permissions.
CREATE OR REPLACE FUNCTION public.ff_portal_profile(_client_id uuid, _entity_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT jsonb_build_object(
    'business_name', (SELECT COALESCE(NULLIF(btrim(c.company_name), ''), c.name) FROM public.clients c WHERE c.id = _client_id),
    'expert', (SELECT jsonb_build_object('name', e.name, 'role_title', e.role_title, 'description', e.description,
                         'review', CASE WHEN e.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id),
    'details', COALESCE((SELECT jsonb_build_object('short_bio', d.short_bio, 'long_bio', d.long_bio, 'headshot_url', d.headshot_url,
                           'preferred_topics', to_jsonb(d.preferred_topics), 'availability_notes', d.availability_notes,
                           'review', CASE WHEN d.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                 FROM public.authority_expert_details d WHERE d.client_id = _client_id AND d.entity_id = _entity_id),
               jsonb_build_object('short_bio', NULL, 'long_bio', NULL, 'headshot_url', NULL, 'preferred_topics', '[]'::jsonb, 'availability_notes', NULL, 'review', 'awaiting_review')),
    'onboarding_submitted', COALESCE((SELECT d.onboarding_stage <> 'invited' FROM public.authority_expert_details d
                 WHERE d.client_id = _client_id AND d.entity_id = _entity_id), false),
    'credentials', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'credential_name', c.credential_name, 'credential_type', c.credential_type,
                           'issuer', c.issuer, 'credential_number', c.credential_id, 'credential_status', c.credential_status,
                           'issued_date', c.issued_date, 'expiry_date', c.expiry_date, 'evidence_url', c.evidence_url,
                           'review', CASE WHEN c.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                           ORDER BY c.credential_name, c.id)
                 FROM public.authority_credentials c WHERE c.client_id = _client_id AND c.entity_id = _entity_id), '[]'::jsonb),
    'memberships', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'organization', m.organization,
                           'relationship_type', m.relationship_type, 'membership_status', m.membership_status,
                           'review', CASE WHEN m.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                           ORDER BY m.organization, m.id)
                 FROM public.authority_memberships m WHERE m.client_id = _client_id AND m.entity_id = _entity_id), '[]'::jsonb),
    'profile_links', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'platform_name', p.platform_name,
                           'profile_type', p.profile_type, 'profile_url', p.profile_url,
                           'review', CASE WHEN p.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                           ORDER BY p.platform_name, p.id)
                 FROM public.authority_entity_profiles p WHERE p.client_id = _client_id AND p.entity_id = _entity_id), '[]'::jsonb),
    'permissions', COALESCE((SELECT jsonb_agg(jsonb_build_object('permission_type', pm.permission_type,
                           'status', CASE WHEN pm.status = 'revoked' THEN 'revoked'
                                          WHEN pm.expires_on IS NOT NULL AND pm.expires_on < CURRENT_DATE THEN 'expired'
                                          WHEN pm.granted_on > CURRENT_DATE THEN 'not_started'
                                          ELSE 'in_force' END,
                           'granted_on', pm.granted_on, 'expires_on', pm.expires_on)
                           ORDER BY pm.permission_type, pm.created_at, pm.id)
                 FROM public.expert_permissions pm WHERE pm.client_id = _client_id AND pm.entity_id = _entity_id), '[]'::jsonb),
    'media_features', COALESCE((SELECT jsonb_agg(jsonb_build_object('publication', mf.publication, 'feature_url', mf.feature_url,
                           'coverage_type', mf.coverage_type, 'published_date', mf.published_date)
                           ORDER BY mf.published_date DESC NULLS LAST, mf.id)
                 FROM public.media_features mf WHERE mf.client_id = _client_id AND mf.entity_id = _entity_id), '[]'::jsonb),
    'approvals', '[]'::jsonb
  )
$$;

-- ---------------------------------------------------------------------------
-- 4. The public surface (service_role only)
-- ---------------------------------------------------------------------------
-- Before sign-in: says only that a valid link needs a password (or a first-time setup).
-- Names, the client and everything else stay hidden until a session exists.
CREATE OR REPLACE FUNCTION public.expert_portal_check(_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  l public.expert_portal_links;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'check', NULL);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  SELECT * INTO l FROM public.expert_portal_links WHERE id = r.o_link_id;
  RETURN jsonb_build_object('ok', true, 'state', CASE WHEN l.password_hash IS NULL THEN 'setup_required' ELSE 'password_required' END);
END $$;

-- Records one failed attempt; locks the link for 15 minutes after 5 within 15 minutes.
CREATE OR REPLACE FUNCTION public.ff_portal_fail_attempt(_link_id uuid, _client_id uuid, _entity_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_n integer;
  v_since timestamptz;
BEGIN
  DELETE FROM public.expert_portal_attempts WHERE link_id = _link_id AND at < now() - interval '1 day';
  INSERT INTO public.expert_portal_attempts (link_id, at) VALUES (_link_id, clock_timestamp());
  SELECT GREATEST(now() - interval '15 minutes', COALESCE(failures_reset_at, '-infinity'::timestamptz)) INTO v_since
    FROM public.expert_portal_links WHERE id = _link_id;
  SELECT count(*) INTO v_n FROM public.expert_portal_attempts WHERE link_id = _link_id AND at > v_since;
  IF v_n >= 5 THEN
    UPDATE public.expert_portal_links SET locked_until = now() + interval '15 minutes', failures_reset_at = clock_timestamp() WHERE id = _link_id;
    PERFORM public.ff_portal_log(_client_id, _link_id, 'UPDATE', 'sign_in_locked', _entity_id, 'expert');
  ELSE
    PERFORM public.ff_portal_log(_client_id, _link_id, 'UPDATE', 'sign_in_failed', _entity_id, 'expert');
  END IF;
END $$;

-- Starts a session for a link: returns the session token (shown once; only its hash is kept).
CREATE OR REPLACE FUNCTION public.ff_portal_start_session(_link_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_token text := public.ff_portal_new_token();
  v_exp timestamptz := now() + interval '12 hours';
BEGIN
  DELETE FROM public.expert_portal_sessions WHERE link_id = _link_id AND (expires_at < now() - interval '1 day' OR revoked_at < now() - interval '1 day');
  INSERT INTO public.expert_portal_sessions (link_id, token_hash, expires_at) VALUES (_link_id, public.ff_portal_hash(v_token), v_exp);
  RETURN jsonb_build_object('session', v_token, 'expires_at', v_exp);
END $$;

-- Sign in with the password. The same work (one bcrypt comparison) is done whether
-- or not a password is set; a wrong password and a missing one are the same answer.
CREATE OR REPLACE FUNCTION public.expert_portal_sign_in(_token text, _password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  l public.expert_portal_links;
  v_calc text;
  v_match boolean;
  v_pw text := COALESCE(left(_password, 201), '');
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'auth', NULL);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  SELECT * INTO l FROM public.expert_portal_links WHERE id = r.o_link_id;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'locked');
  END IF;
  v_calc := extensions.crypt(public.ff_portal_pw(v_pw), COALESCE(l.password_hash, '$2a$12$......................'));
  v_match := l.password_hash IS NOT NULL AND length(v_pw) BETWEEN 1 AND 200 AND v_calc = l.password_hash;
  IF NOT v_match THEN
    PERFORM public.ff_portal_fail_attempt(l.id, l.client_id, l.entity_id);
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_credentials');
  END IF;
  UPDATE public.expert_portal_links SET last_signin_at = now(), last_used_at = now(), failures_reset_at = clock_timestamp(), locked_until = NULL WHERE id = l.id;
  PERFORM public.ff_portal_log(l.client_id, l.id, 'UPDATE', 'signed_in', l.entity_id, 'expert');
  RETURN jsonb_build_object('ok', true) || public.ff_portal_start_session(l.id);
END $$;

-- First-time setup: the one-time setup code and the expert's own new password.
CREATE OR REPLACE FUNCTION public.expert_portal_set_password(_token text, _setup_code text, _password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  l public.expert_portal_links;
  v_pw text := COALESCE(left(_password, 201), '');
  v_new text;
  v_code_ok boolean;
  v_name text;
  v_word text;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'auth', NULL);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  SELECT * INTO l FROM public.expert_portal_links WHERE id = r.o_link_id;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'locked');
  END IF;
  -- Always one bcrypt run, so a wrong code costs the same as a right one.
  v_new := extensions.crypt(public.ff_portal_pw(v_pw), extensions.gen_salt('bf', 12));
  v_code_ok := l.setup_code IS NOT NULL AND l.password_hash IS NULL AND _setup_code IS NOT NULL
               AND upper(btrim(_setup_code)) = l.setup_code;
  IF NOT v_code_ok THEN
    PERFORM public.ff_portal_fail_attempt(l.id, l.client_id, l.entity_id);
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_credentials');
  END IF;
  -- The code was right; now the password rules.
  SELECT regexp_replace(lower(e.name), '\s+', '', 'g') INTO v_name FROM public.authority_entities e WHERE e.id = l.entity_id;
  IF length(_password) < 12 OR length(_password) > 200 OR upper(btrim(_password)) = l.setup_code
     OR (v_name <> '' AND position(v_name IN regexp_replace(lower(_password), '\s+', '', 'g')) > 0)
     OR EXISTS (SELECT 1 FROM regexp_split_to_table((SELECT lower(e.name) FROM public.authority_entities e WHERE e.id = l.entity_id), '\s+') w
                 WHERE length(w) >= 4 AND position(w IN lower(_password)) > 0) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('password'));
  END IF;
  UPDATE public.expert_portal_links
     SET password_hash = v_new, password_set_at = now(), setup_code = NULL, last_signin_at = now(), last_used_at = now(),
         failures_reset_at = clock_timestamp(), locked_until = NULL
   WHERE id = l.id;
  PERFORM public.ff_portal_log(l.client_id, l.id, 'UPDATE', 'password_set', l.entity_id, 'expert');
  RETURN jsonb_build_object('ok', true) || public.ff_portal_start_session(l.id);
END $$;

CREATE OR REPLACE FUNCTION public.expert_portal_sign_out(_token text, _session text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'check', NULL);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  IF _session IS NOT NULL AND length(_session) BETWEEN 43 AND 128 THEN
    UPDATE public.expert_portal_sessions SET revoked_at = now()
     WHERE link_id = r.o_link_id AND token_hash = public.ff_portal_hash(_session) AND revoked_at IS NULL;
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

-- "Submit for review": invited -> intake_received, never backwards, never any other stage.
CREATE OR REPLACE FUNCTION public.expert_portal_submit_onboarding(_token text, _session text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  d public.authority_expert_details;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  SELECT * INTO d FROM public.authority_expert_details WHERE client_id = r.o_client_id AND entity_id = r.o_entity_id FOR UPDATE;
  IF d.id IS NULL THEN
    INSERT INTO public.authority_expert_details (client_id, entity_id, onboarding_stage, data_source, verification_status)
    VALUES (r.o_client_id, r.o_entity_id, 'intake_received', 'expert_portal', 'self_reported');
  ELSIF d.onboarding_stage = 'invited' THEN
    UPDATE public.authority_expert_details SET onboarding_stage = 'intake_received' WHERE id = d.id;
  END IF;
  PERFORM public.ff_portal_log(r.o_client_id, r.o_link_id, 'UPDATE', 'onboarding_submitted', r.o_entity_id, 'expert');
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

CREATE OR REPLACE FUNCTION public.expert_portal_get_profile(_token text, _session text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'read', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  RETURN jsonb_build_object('ok', true, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

-- _patch keys (all optional): role_title, short_bio, long_bio, headshot_url,
-- preferred_topics, availability_notes. Absent keeps; null or '' clears text.
CREATE OR REPLACE FUNCTION public.expert_portal_update_profile(_token text, _session text, _patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  d public.authority_expert_details;
  v_bad text[] := ARRAY[]::text[];
  v_allowed text[] := ARRAY['role_title', 'short_bio', 'long_bio', 'headshot_url', 'preferred_topics', 'availability_notes'];
  v_details boolean;
  v_topics text[];
  v_head text;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  IF _patch IS NULL OR jsonb_typeof(_patch) <> 'object' OR _patch = '{}'::jsonb THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('patch'));
  END IF;
  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_bad FROM jsonb_object_keys(_patch) AS k WHERE k <> ALL (v_allowed);
  IF _patch ? 'role_title' AND NOT public.ff_portal_str_ok(_patch, 'role_title', 0, 200, true) THEN v_bad := array_append(v_bad, 'role_title'); END IF;
  IF _patch ? 'short_bio' AND NOT public.ff_portal_str_ok(_patch, 'short_bio', 0, 600, true) THEN v_bad := array_append(v_bad, 'short_bio'); END IF;
  IF _patch ? 'long_bio' AND NOT public.ff_portal_str_ok(_patch, 'long_bio', 0, 20000, true) THEN v_bad := array_append(v_bad, 'long_bio'); END IF;
  IF _patch ? 'availability_notes' AND NOT public.ff_portal_str_ok(_patch, 'availability_notes', 0, 2000, true) THEN v_bad := array_append(v_bad, 'availability_notes'); END IF;
  IF _patch ? 'headshot_url' THEN
    IF jsonb_typeof(_patch -> 'headshot_url') = 'null' OR (_patch ->> 'headshot_url') = '' THEN
      v_head := NULL;
    ELSIF jsonb_typeof(_patch -> 'headshot_url') = 'string' AND public.ff_portal_url(_patch ->> 'headshot_url') IS NOT NULL THEN
      v_head := public.ff_portal_url(_patch ->> 'headshot_url');
    ELSE
      v_bad := array_append(v_bad, 'headshot_url');
    END IF;
  END IF;
  IF _patch ? 'preferred_topics' THEN
    IF jsonb_typeof(_patch -> 'preferred_topics') <> 'array'
       OR jsonb_array_length(_patch -> 'preferred_topics') > 100
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(_patch -> 'preferred_topics') x
                   WHERE jsonb_typeof(x) <> 'string' OR length(btrim(x #>> '{}')) > 100) THEN
      v_bad := array_append(v_bad, 'preferred_topics');
    ELSE
      SELECT COALESCE(array_agg(g.t ORDER BY g.first_pos), ARRAY[]::text[]) INTO v_topics
        FROM (SELECT s.t, min(s.pos) AS first_pos
                FROM (SELECT btrim(e.x) AS t, e.pos FROM jsonb_array_elements_text(_patch -> 'preferred_topics') WITH ORDINALITY AS e(x, pos)) s
               WHERE s.t <> '' GROUP BY s.t) g;
      IF cardinality(v_topics) > 20 THEN v_bad := array_append(v_bad, 'preferred_topics'); END IF;
    END IF;
  END IF;
  IF cardinality(v_bad) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', (SELECT to_jsonb(array_agg(DISTINCT f ORDER BY f)) FROM unnest(v_bad) f));
  END IF;

  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  v_details := _patch ?| ARRAY['short_bio', 'long_bio', 'headshot_url', 'preferred_topics', 'availability_notes'];
  IF v_details THEN
    SELECT * INTO d FROM public.authority_expert_details WHERE client_id = r.o_client_id AND entity_id = r.o_entity_id FOR UPDATE;
    IF d.id IS NULL THEN
      INSERT INTO public.authority_expert_details (client_id, entity_id, short_bio, long_bio, headshot_url, preferred_topics,
                                                    availability_notes, data_source, verification_status)
      VALUES (r.o_client_id, r.o_entity_id,
              CASE WHEN _patch ? 'short_bio' THEN NULLIF(btrim(_patch ->> 'short_bio'), '') END,
              CASE WHEN _patch ? 'long_bio' THEN NULLIF(btrim(_patch ->> 'long_bio'), '') END,
              v_head,
              COALESCE(v_topics, ARRAY[]::text[]),
              CASE WHEN _patch ? 'availability_notes' THEN NULLIF(btrim(_patch ->> 'availability_notes'), '') END,
              'expert_portal', 'self_reported');
    ELSE
      UPDATE public.authority_expert_details SET
        short_bio          = CASE WHEN _patch ? 'short_bio' THEN NULLIF(btrim(_patch ->> 'short_bio'), '') ELSE short_bio END,
        long_bio           = CASE WHEN _patch ? 'long_bio' THEN NULLIF(btrim(_patch ->> 'long_bio'), '') ELSE long_bio END,
        headshot_url       = CASE WHEN _patch ? 'headshot_url' THEN v_head ELSE headshot_url END,
        preferred_topics   = CASE WHEN _patch ? 'preferred_topics' THEN v_topics ELSE preferred_topics END,
        availability_notes = CASE WHEN _patch ? 'availability_notes' THEN NULLIF(btrim(_patch ->> 'availability_notes'), '') ELSE availability_notes END,
        data_source = 'expert_portal', verification_status = 'self_reported', verified_by = NULL
      WHERE id = d.id;
    END IF;
  END IF;
  IF _patch ? 'role_title' THEN
    UPDATE public.authority_entities SET
      role_title = NULLIF(btrim(_patch ->> 'role_title'), ''),
      data_source = 'expert_portal', verification_status = 'self_reported', verified_by = NULL
    WHERE client_id = r.o_client_id AND id = r.o_entity_id;
  END IF;
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

-- _id null creates; otherwise edits that one credential of this expert.
-- _data keys: credential_name, credential_type, issuer, credential_number,
-- credential_status, issued_date, expiry_date, evidence_url.
CREATE OR REPLACE FUNCTION public.expert_portal_save_credential(_token text, _session text, _id uuid, _data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  c public.authority_credentials;
  v_bad text[] := ARRAY[]::text[];
  v_allowed text[] := ARRAY['credential_name', 'credential_type', 'issuer', 'credential_number', 'credential_status', 'issued_date', 'expiry_date', 'evidence_url'];
  v_issued date; v_expiry date; v_ev text;
  v_saved uuid;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO c FROM public.authority_credentials WHERE id = _id AND client_id = r.o_client_id AND entity_id = r.o_entity_id FOR UPDATE;
    IF c.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_found');
    END IF;
  END IF;
  IF _data IS NULL OR jsonb_typeof(_data) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('data'));
  END IF;
  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_bad FROM jsonb_object_keys(_data) AS k WHERE k <> ALL (v_allowed);
  IF _id IS NULL THEN
    IF NOT (_data ? 'credential_name') THEN v_bad := array_append(v_bad, 'credential_name'); END IF;
    IF NOT (_data ? 'issuer') THEN v_bad := array_append(v_bad, 'issuer'); END IF;
  END IF;
  IF _data ? 'credential_name' AND NOT public.ff_portal_str_ok(_data, 'credential_name', 1, 200, false) THEN v_bad := array_append(v_bad, 'credential_name'); END IF;
  IF _data ? 'issuer' AND NOT public.ff_portal_str_ok(_data, 'issuer', 1, 200, false) THEN v_bad := array_append(v_bad, 'issuer'); END IF;
  IF _data ? 'credential_number' AND NOT public.ff_portal_str_ok(_data, 'credential_number', 0, 120, true) THEN v_bad := array_append(v_bad, 'credential_number'); END IF;
  IF _data ? 'credential_type' AND NOT (jsonb_typeof(_data -> 'credential_type') = 'string'
       AND (_data ->> 'credential_type') IN ('award', 'certification', 'licence', 'accreditation', 'other')) THEN v_bad := array_append(v_bad, 'credential_type'); END IF;
  IF _data ? 'credential_status' AND NOT (jsonb_typeof(_data -> 'credential_status') = 'string'
       AND (_data ->> 'credential_status') IN ('active', 'expired', 'revoked', 'pending', 'unknown')) THEN v_bad := array_append(v_bad, 'credential_status'); END IF;
  v_issued := CASE WHEN _data ? 'issued_date' THEN NULL ELSE c.issued_date END;
  IF _data ? 'issued_date' THEN
    IF jsonb_typeof(_data -> 'issued_date') = 'null' OR (_data ->> 'issued_date') = '' THEN v_issued := NULL;
    ELSIF jsonb_typeof(_data -> 'issued_date') = 'string' AND public.ff_portal_date(_data ->> 'issued_date') IS NOT NULL THEN v_issued := public.ff_portal_date(_data ->> 'issued_date');
    ELSE v_bad := array_append(v_bad, 'issued_date'); END IF;
  END IF;
  v_expiry := CASE WHEN _data ? 'expiry_date' THEN NULL ELSE c.expiry_date END;
  IF _data ? 'expiry_date' THEN
    IF jsonb_typeof(_data -> 'expiry_date') = 'null' OR (_data ->> 'expiry_date') = '' THEN v_expiry := NULL;
    ELSIF jsonb_typeof(_data -> 'expiry_date') = 'string' AND public.ff_portal_date(_data ->> 'expiry_date') IS NOT NULL THEN v_expiry := public.ff_portal_date(_data ->> 'expiry_date');
    ELSE v_bad := array_append(v_bad, 'expiry_date'); END IF;
  END IF;
  IF v_issued IS NOT NULL AND v_expiry IS NOT NULL AND v_expiry < v_issued AND NOT ('expiry_date' = ANY (v_bad)) AND NOT ('issued_date' = ANY (v_bad)) THEN
    v_bad := array_append(v_bad, 'expiry_date');
  END IF;
  v_ev := CASE WHEN _data ? 'evidence_url' THEN NULL ELSE c.evidence_url END;
  IF _data ? 'evidence_url' THEN
    IF jsonb_typeof(_data -> 'evidence_url') = 'null' OR (_data ->> 'evidence_url') = '' THEN v_ev := NULL;
    ELSIF jsonb_typeof(_data -> 'evidence_url') = 'string' AND public.ff_portal_url(_data ->> 'evidence_url') IS NOT NULL THEN v_ev := public.ff_portal_url(_data ->> 'evidence_url');
    ELSE v_bad := array_append(v_bad, 'evidence_url'); END IF;
  END IF;
  IF cardinality(v_bad) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', (SELECT to_jsonb(array_agg(DISTINCT f ORDER BY f)) FROM unnest(v_bad) f));
  END IF;

  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  BEGIN
    IF _id IS NULL THEN
      INSERT INTO public.authority_credentials (client_id, entity_id, credential_name, credential_type, issuer, credential_id, credential_status,
                                                issued_date, expiry_date, evidence_url, data_source, first_discovered_on, verification_status)
      VALUES (r.o_client_id, r.o_entity_id, btrim(_data ->> 'credential_name'), COALESCE(_data ->> 'credential_type', 'certification'),
              btrim(_data ->> 'issuer'), NULLIF(btrim(_data ->> 'credential_number'), ''), COALESCE(_data ->> 'credential_status', 'unknown'),
              v_issued, v_expiry, v_ev, 'expert_portal', CURRENT_DATE, 'self_reported')
      RETURNING id INTO v_saved;
    ELSE
      UPDATE public.authority_credentials SET
        credential_name   = CASE WHEN _data ? 'credential_name' THEN btrim(_data ->> 'credential_name') ELSE credential_name END,
        credential_type   = CASE WHEN _data ? 'credential_type' THEN _data ->> 'credential_type' ELSE credential_type END,
        issuer            = CASE WHEN _data ? 'issuer' THEN btrim(_data ->> 'issuer') ELSE issuer END,
        credential_id     = CASE WHEN _data ? 'credential_number' THEN NULLIF(btrim(_data ->> 'credential_number'), '') ELSE credential_id END,
        credential_status = CASE WHEN _data ? 'credential_status' THEN _data ->> 'credential_status' ELSE credential_status END,
        issued_date = v_issued, expiry_date = v_expiry, evidence_url = v_ev,
        data_source = 'expert_portal', verification_status = 'self_reported', verified_by = NULL
      WHERE id = c.id
      RETURNING id INTO v_saved;
    END IF;
  EXCEPTION
    WHEN unique_violation THEN
      PERFORM set_config('app.ff_actor_kind', '', true);
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('credential_name'));
    WHEN check_violation OR not_null_violation THEN
      PERFORM set_config('app.ff_actor_kind', '', true);
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('credential_name'));
  END;
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'saved_id', v_saved, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

-- _data keys: organization, relationship_type, membership_status.
CREATE OR REPLACE FUNCTION public.expert_portal_save_membership(_token text, _session text, _id uuid, _data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  m public.authority_memberships;
  v_bad text[] := ARRAY[]::text[];
  v_allowed text[] := ARRAY['organization', 'relationship_type', 'membership_status'];
  v_saved uuid;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO m FROM public.authority_memberships WHERE id = _id AND client_id = r.o_client_id AND entity_id = r.o_entity_id FOR UPDATE;
    IF m.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_found');
    END IF;
  END IF;
  IF _data IS NULL OR jsonb_typeof(_data) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('data'));
  END IF;
  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_bad FROM jsonb_object_keys(_data) AS k WHERE k <> ALL (v_allowed);
  IF _id IS NULL AND NOT (_data ? 'organization') THEN v_bad := array_append(v_bad, 'organization'); END IF;
  IF _data ? 'organization' AND NOT public.ff_portal_str_ok(_data, 'organization', 1, 200, false) THEN v_bad := array_append(v_bad, 'organization'); END IF;
  IF _data ? 'relationship_type' AND NOT (jsonb_typeof(_data -> 'relationship_type') = 'string'
       AND (_data ->> 'relationship_type') IN ('member', 'partner', 'sponsor', 'board', 'accredited', 'supplier', 'other')) THEN v_bad := array_append(v_bad, 'relationship_type'); END IF;
  IF _data ? 'membership_status' AND NOT (jsonb_typeof(_data -> 'membership_status') = 'string'
       AND (_data ->> 'membership_status') IN ('active', 'lapsed', 'pending', 'unknown')) THEN v_bad := array_append(v_bad, 'membership_status'); END IF;
  IF cardinality(v_bad) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', (SELECT to_jsonb(array_agg(DISTINCT f ORDER BY f)) FROM unnest(v_bad) f));
  END IF;

  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  BEGIN
    IF _id IS NULL THEN
      INSERT INTO public.authority_memberships (client_id, entity_id, organization, relationship_type, membership_status, data_source,
                                                first_discovered_on, verification_status)
      VALUES (r.o_client_id, r.o_entity_id, btrim(_data ->> 'organization'), COALESCE(_data ->> 'relationship_type', 'member'),
              COALESCE(_data ->> 'membership_status', 'unknown'), 'expert_portal', CURRENT_DATE, 'self_reported')
      RETURNING id INTO v_saved;
    ELSE
      UPDATE public.authority_memberships SET
        organization      = CASE WHEN _data ? 'organization' THEN btrim(_data ->> 'organization') ELSE organization END,
        relationship_type = CASE WHEN _data ? 'relationship_type' THEN _data ->> 'relationship_type' ELSE relationship_type END,
        membership_status = CASE WHEN _data ? 'membership_status' THEN _data ->> 'membership_status' ELSE membership_status END,
        data_source = 'expert_portal', verification_status = 'self_reported', verified_by = NULL
      WHERE id = m.id
      RETURNING id INTO v_saved;
    END IF;
  EXCEPTION
    WHEN unique_violation OR check_violation OR not_null_violation THEN
      PERFORM set_config('app.ff_actor_kind', '', true);
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('organization'));
  END;
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'saved_id', v_saved, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

-- _data keys: platform_name, profile_type, profile_url.
CREATE OR REPLACE FUNCTION public.expert_portal_save_profile_url(_token text, _session text, _id uuid, _data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  p public.authority_entity_profiles;
  v_bad text[] := ARRAY[]::text[];
  v_allowed text[] := ARRAY['platform_name', 'profile_type', 'profile_url'];
  v_url text;
  v_saved uuid;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO p FROM public.authority_entity_profiles WHERE id = _id AND client_id = r.o_client_id AND entity_id = r.o_entity_id FOR UPDATE;
    IF p.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_found');
    END IF;
  END IF;
  IF _data IS NULL OR jsonb_typeof(_data) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('data'));
  END IF;
  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_bad FROM jsonb_object_keys(_data) AS k WHERE k <> ALL (v_allowed);
  IF _id IS NULL THEN
    IF NOT (_data ? 'platform_name') THEN v_bad := array_append(v_bad, 'platform_name'); END IF;
    IF NOT (_data ? 'profile_url') THEN v_bad := array_append(v_bad, 'profile_url'); END IF;
  END IF;
  IF _data ? 'platform_name' AND NOT public.ff_portal_str_ok(_data, 'platform_name', 1, 200, false) THEN v_bad := array_append(v_bad, 'platform_name'); END IF;
  IF _data ? 'profile_type' AND NOT (jsonb_typeof(_data -> 'profile_type') = 'string'
       AND (_data ->> 'profile_type') IN ('social', 'directory', 'professional', 'licensing', 'knowledge_base', 'review_site', 'other',
                                          'author_bio', 'official_bio', 'podcast_profile', 'expert_platform')) THEN v_bad := array_append(v_bad, 'profile_type'); END IF;
  IF _data ? 'profile_url' THEN
    IF jsonb_typeof(_data -> 'profile_url') = 'string' AND public.ff_portal_url(_data ->> 'profile_url') IS NOT NULL THEN
      v_url := public.ff_portal_url(_data ->> 'profile_url');
    ELSE
      v_bad := array_append(v_bad, 'profile_url');
    END IF;
  END IF;
  IF cardinality(v_bad) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', (SELECT to_jsonb(array_agg(DISTINCT f ORDER BY f)) FROM unnest(v_bad) f));
  END IF;

  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  BEGIN
    IF _id IS NULL THEN
      INSERT INTO public.authority_entity_profiles (client_id, entity_id, platform_name, profile_type, profile_url, data_source,
                                                    first_discovered_on, verification_status)
      VALUES (r.o_client_id, r.o_entity_id, btrim(_data ->> 'platform_name'), COALESCE(_data ->> 'profile_type', 'other'), v_url,
              'expert_portal', CURRENT_DATE, 'self_reported')
      RETURNING id INTO v_saved;
    ELSE
      UPDATE public.authority_entity_profiles SET
        platform_name = CASE WHEN _data ? 'platform_name' THEN btrim(_data ->> 'platform_name') ELSE platform_name END,
        profile_type  = CASE WHEN _data ? 'profile_type' THEN _data ->> 'profile_type' ELSE profile_type END,
        profile_url   = CASE WHEN _data ? 'profile_url' THEN v_url ELSE profile_url END,
        data_source = 'expert_portal', verification_status = 'self_reported', verified_by = NULL
      WHERE id = p.id
      RETURNING id INTO v_saved;
    END IF;
  EXCEPTION
    WHEN unique_violation OR check_violation OR not_null_violation THEN
      PERFORM set_config('app.ff_actor_kind', '', true);
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('profile_url'));
  END;
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'saved_id', v_saved, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

-- ---------------------------------------------------------------------------
-- 5. The people surface: admin, or FMM with access to the client. Never an agent.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ff_portal_require_expert(_client_id uuid, _entity_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  PERFORM public.ff_require_person('see or change an expert''s approvals link');
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id AND e.entity_type = 'expert') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client.');
  END IF;
END $$;

-- What a person sees about the link. link is null when the expert has no active link.
-- The setup code is present only until the expert has chosen a password.
CREATE OR REPLACE FUNCTION public.ff_portal_link_view(_l public.expert_portal_links)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT jsonb_build_object(
    'token', _l.token, 'created_at', _l.created_at, 'last_used_at', _l.last_used_at, 'use_count', _l.use_count,
    'setup_code', _l.setup_code,
    'password_set', _l.password_hash IS NOT NULL, 'password_set_at', _l.password_set_at,
    'last_signin_at', _l.last_signin_at,
    'failed_attempts', (SELECT count(*) FROM public.expert_portal_attempts a
                         WHERE a.link_id = _l.id AND a.at > GREATEST(now() - interval '15 minutes', COALESCE(_l.failures_reset_at, '-infinity'::timestamptz))),
    'locked_until', CASE WHEN _l.locked_until > now() THEN _l.locked_until END)
$$;

CREATE OR REPLACE FUNCTION public.fulfillment_get_expert_portal_link(_client_id uuid, _entity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE l public.expert_portal_links;
BEGIN
  PERFORM public.ff_portal_require_expert(_client_id, _entity_id);
  SELECT * INTO l FROM public.expert_portal_links WHERE client_id = _client_id AND entity_id = _entity_id AND status = 'active';
  IF l.id IS NULL THEN
    RETURN jsonb_build_object('link', NULL);
  END IF;
  RETURN jsonb_build_object('link', public.ff_portal_link_view(l));
END $$;

-- Clears the password, ends every session and issues a new setup code. The link stays the same.
CREATE OR REPLACE FUNCTION public.fulfillment_reset_expert_portal_password(_client_id uuid, _entity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE l public.expert_portal_links;
BEGIN
  PERFORM public.ff_portal_require_expert(_client_id, _entity_id);
  UPDATE public.expert_portal_links
     SET password_hash = NULL, password_set_at = NULL, setup_code = public.ff_portal_new_setup_code(),
         locked_until = NULL, failures_reset_at = clock_timestamp()
   WHERE client_id = _client_id AND entity_id = _entity_id AND status = 'active'
   RETURNING * INTO l;
  IF l.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'This expert has no active link. Replace the link first.');
  END IF;
  UPDATE public.expert_portal_sessions SET revoked_at = now() WHERE link_id = l.id AND revoked_at IS NULL;
  PERFORM public.ff_portal_log(_client_id, l.id, 'UPDATE', 'password_reset', _entity_id);
  RETURN jsonb_build_object('link', public.ff_portal_link_view(l));
END $$;

-- Ends the current link and creates a new active one. Returns the new link.
CREATE OR REPLACE FUNCTION public.fulfillment_regenerate_expert_portal_link(_client_id uuid, _entity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  l public.expert_portal_links;
  v_id uuid;
  v_had boolean;
BEGIN
  PERFORM public.ff_portal_require_expert(_client_id, _entity_id);
  PERFORM 1 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id FOR UPDATE;
  v_had := public.ff_portal_revoke_link(_client_id, _entity_id, 'revoked_for_replacement');
  BEGIN
    v_id := public.ff_portal_create_link(_client_id, _entity_id, CASE WHEN v_had THEN 'regenerated' ELSE 'created' END);
  EXCEPTION WHEN unique_violation THEN
    PERFORM public.ff_fail('CONFLICT', 'The link was replaced by someone else at the same moment. Open it again.');
  END;
  SELECT * INTO l FROM public.expert_portal_links WHERE id = v_id;
  RETURN jsonb_build_object('link', public.ff_portal_link_view(l));
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_revoke_expert_portal_link(_client_id uuid, _entity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE v_done boolean;
BEGIN
  PERFORM public.ff_portal_require_expert(_client_id, _entity_id);
  v_done := public.ff_portal_revoke_link(_client_id, _entity_id, 'revoked');
  RETURN jsonb_build_object('revoked', v_done);
END $$;

-- ---------------------------------------------------------------------------
-- 6. The overview agents read: whether a link exists and when it was last used.
--    Never the token or the hash.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fulfillment_expert_overview(_client_id uuid, _entity_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
  v_experts jsonb;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _entity_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id AND e.entity_type = 'expert') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client.');
  END IF;

  SELECT COALESCE(jsonb_agg(x.expert ORDER BY x.name, x.id), '[]'::jsonb) INTO v_experts
  FROM (
    SELECT e.id, lower(e.name) AS name, jsonb_build_object(
      'entity', to_jsonb(e),
      'details', (SELECT to_jsonb(d) || CASE WHEN v_person THEN jsonb_build_object('client_contact_name',
                    (SELECT c.full_name FROM public.client_contacts c WHERE c.client_id = _client_id AND c.id = d.client_contact_id))
                  ELSE '{}'::jsonb END
                  FROM public.authority_expert_details d WHERE d.client_id = _client_id AND d.entity_id = e.id),
      'profiles', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.platform_name, p.id)
                  FROM public.authority_entity_profiles p WHERE p.client_id = _client_id AND p.entity_id = e.id), '[]'::jsonb),
      'credentials', COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.credential_name, c.id)
                  FROM public.authority_credentials c WHERE c.client_id = _client_id AND c.entity_id = e.id), '[]'::jsonb),
      'memberships', COALESCE((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.organization, m.id)
                  FROM public.authority_memberships m WHERE m.client_id = _client_id AND m.entity_id = e.id), '[]'::jsonb),
      'permissions', COALESCE((SELECT jsonb_agg(to_jsonb(pm) || jsonb_build_object(
                    'is_active', (pm.status = 'granted' AND pm.granted_on <= CURRENT_DATE AND (pm.expires_on IS NULL OR pm.expires_on >= CURRENT_DATE)),
                    'is_expired', (pm.status = 'granted' AND pm.expires_on IS NOT NULL AND pm.expires_on < CURRENT_DATE))
                    ORDER BY pm.permission_type, pm.created_at, pm.id)
                  FROM public.expert_permissions pm WHERE pm.client_id = _client_id AND pm.entity_id = e.id), '[]'::jsonb),
      'services', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) ORDER BY s.name, s.id)
                  FROM public.authority_expert_services es
                  JOIN public.services s ON s.client_id = es.client_id AND s.id = es.service_id
                  WHERE es.client_id = _client_id AND es.entity_id = e.id), '[]'::jsonb),
      'media_features', COALESCE((SELECT jsonb_agg(to_jsonb(mf) || jsonb_build_object('service_ids',
                    COALESCE((SELECT jsonb_agg(mfs.service_id) FROM public.media_feature_services mfs
                               WHERE mfs.client_id = _client_id AND mfs.media_feature_id = mf.id), '[]'::jsonb))
                    ORDER BY mf.published_date DESC NULLS LAST, mf.id)
                  FROM public.media_features mf WHERE mf.client_id = _client_id AND mf.entity_id = e.id), '[]'::jsonb),
      'has_portal_link', EXISTS (SELECT 1 FROM public.expert_portal_links l WHERE l.client_id = _client_id AND l.entity_id = e.id AND l.status = 'active'),
      'portal_last_used_at', (SELECT max(l.last_used_at) FROM public.expert_portal_links l WHERE l.client_id = _client_id AND l.entity_id = e.id),
      'counts', jsonb_build_object(
        'profiles',           (SELECT count(*) FROM public.authority_entity_profiles p WHERE p.client_id = _client_id AND p.entity_id = e.id),
        'credentials',        (SELECT count(*) FROM public.authority_credentials c WHERE c.client_id = _client_id AND c.entity_id = e.id),
        'memberships',        (SELECT count(*) FROM public.authority_memberships m WHERE m.client_id = _client_id AND m.entity_id = e.id),
        'media_features',     (SELECT count(*) FROM public.media_features mf WHERE mf.client_id = _client_id AND mf.entity_id = e.id),
        'permissions',        (SELECT count(*) FROM public.expert_permissions pm WHERE pm.client_id = _client_id AND pm.entity_id = e.id),
        'permissions_active', (SELECT count(*) FROM public.expert_permissions pm WHERE pm.client_id = _client_id AND pm.entity_id = e.id
                                 AND pm.status = 'granted' AND pm.granted_on <= CURRENT_DATE AND (pm.expires_on IS NULL OR pm.expires_on >= CURRENT_DATE)),
        'services',           (SELECT count(*) FROM public.authority_expert_services es WHERE es.client_id = _client_id AND es.entity_id = e.id))
    ) AS expert
    FROM public.authority_entities e
    WHERE e.client_id = _client_id AND e.entity_type = 'expert' AND (_entity_id IS NULL OR e.id = _entity_id)
    ORDER BY lower(e.name), e.id
    LIMIT 200
  ) x;

  RETURN jsonb_build_object('experts', v_experts, 'as_of', CURRENT_DATE);
END $$;

-- ---------------------------------------------------------------------------
-- 7. Backfill: one link for every existing expert
-- ---------------------------------------------------------------------------
DO $$
DECLARE e record;
BEGIN
  FOR e IN SELECT x.client_id, x.id FROM public.authority_entities x
            WHERE x.entity_type = 'expert'
              AND NOT EXISTS (SELECT 1 FROM public.expert_portal_links l WHERE l.entity_id = x.id AND l.status = 'active') LOOP
    PERFORM public.ff_portal_create_link(e.client_id, e.id, 'created_by_backfill');
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 8. Function privileges. Supabase grants EXECUTE on new functions to anon,
--    authenticated and service_role by default; remove all of it, then give back
--    only what each surface needs.
-- ---------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'ff_portal_hash(text)', 'ff_portal_new_token()', 'ff_portal_log(uuid, uuid, text, text, uuid, text)',
    'ff_portal_create_link(uuid, uuid, text)', 'ff_portal_revoke_link(uuid, uuid, text)', 'ff_portal_entity_trigger()',
    'ff_portal_str_ok(jsonb, text, integer, integer, boolean)', 'ff_portal_url(text)', 'ff_portal_date(text)',
    'ff_portal_resolve(text, text, text)', 'ff_portal_new_setup_code()', 'ff_portal_pw(text)', 'ff_portal_fail_attempt(uuid, uuid, uuid)', 'ff_portal_start_session(uuid)', 'ff_portal_link_view(public.expert_portal_links)', 'ff_portal_profile(uuid, uuid)', 'ff_portal_require_expert(uuid, uuid)',
    'expert_portal_check(text)', 'expert_portal_sign_in(text, text)', 'expert_portal_set_password(text, text, text)',
    'expert_portal_sign_out(text, text)', 'expert_portal_submit_onboarding(text, text)',
    'expert_portal_get_profile(text, text)', 'expert_portal_update_profile(text, text, jsonb)',
    'expert_portal_save_credential(text, text, uuid, jsonb)', 'expert_portal_save_membership(text, text, uuid, jsonb)',
    'expert_portal_save_profile_url(text, text, uuid, jsonb)', 'fulfillment_reset_expert_portal_password(uuid, uuid)',
    'fulfillment_get_expert_portal_link(uuid, uuid)', 'fulfillment_regenerate_expert_portal_link(uuid, uuid)',
    'fulfillment_revoke_expert_portal_link(uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
END $$;

-- Public surface: the Edge Function (service role) only.
GRANT EXECUTE ON FUNCTION public.expert_portal_check(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_sign_in(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_set_password(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_sign_out(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_submit_onboarding(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_get_profile(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_update_profile(text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_save_credential(text, text, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_save_membership(text, text, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_save_profile_url(text, text, uuid, jsonb) TO service_role;
-- People surface: signed-in callers; each function checks admin or FMM for the client.
GRANT EXECUTE ON FUNCTION public.fulfillment_get_expert_portal_link(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_regenerate_expert_portal_link(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_revoke_expert_portal_link(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_reset_expert_portal_password(uuid, uuid) TO authenticated;
