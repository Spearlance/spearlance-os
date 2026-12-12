-- Fulfillment Phase 7, Step 2 of Verified Expert & Authority Building: expert records.
--
-- An expert is an authority_entities row with entity_type = 'expert'. This
-- migration gives that row what the authority work needs around it, as typed
-- tables with real foreign keys (the same pattern as the Authority Map):
--
--   authority_expert_details   ONE row per expert: onboarding stage, bios, headshot,
--                              the client's own contact, preferred topics, availability.
--                              Verifiable like every other authority fact.
--   expert_permissions         one permission granted BY one expert (name and likeness,
--                              quoting without per-pitch approval, ghostwritten bylines,
--                              headshot use, topics off limits). Recorded and revoked
--                              by PEOPLE only. Not a verified fact: it is a grant with
--                              its own evidence, dates and revocation.
--   authority_expert_services  which of the client's services an expert speaks to.
--
-- Also:
--   * authority_credentials gains a nullable evidence_url.
--   * Two value lists are WIDENED (supersets only): profile types gain author_bio,
--     official_bio, podcast_profile, expert_platform; media coverage gains
--     earned_editorial and expert_quote. Existing rows already comply.
--   * Typed write functions for details, credentials, memberships, media features,
--     expert services and permissions, and one read function (fulfillment_expert_overview).
--   * The verification control and record history now cover expert details, and the
--     history covers permissions (ff_record_type_info and ff_record_type_for_table are
--     re-created as supersets).
--   * Feature flag fulfillment_experts, off by default. Rollout visibility only.
--
-- Rules held here (and again in the API layer):
--   * An agent can save expert details and credentials, memberships, media features and
--     expert services, but everything it writes is needs_review, it can never mark
--     anything verified, and it can never set the client's contact link.
--   * Recording or revoking a permission is people only (admin, fmm) and is refused
--     for agents in the database.
--   * Contact details of the client's people (email, phone) are never returned by
--     fulfillment_expert_overview. A person caller gets the contact's full name only.
--
-- Nothing here schedules anything, calls an outside provider or sends anything.
-- Additive only: no column dropped or renamed, no row rewritten.
--
-- Applied to Dev only. Production needs a separate approval.
-- Requires: 20261210190000 (authority map), 20261210200000 (client_contacts),
--           20261211110000 (manual edits), 20261212100000 (verification rules).
-- Down: supabase/migrations/down/20261213100000_fulfillment_expert_records.down.sql
-- Test: supabase/migrations/tests/20261213100000_fulfillment_expert_records.test.sql

-- ---------------------------------------------------------------------------
-- 1. Feature flag (rollout visibility only; it is not access control)
-- ---------------------------------------------------------------------------
INSERT INTO public.feature_flags (key, name, description, enabled, category)
VALUES (
  'fulfillment_experts',
  'Fulfillment: Verified Experts',
  'Shows the Experts view and the add/edit forms for credentials, memberships and media features in the Business Authority Map. Access is still enforced per client and role.',
  false,
  'fulfillment'
)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Small shared helpers (not callable through the API)
-- ---------------------------------------------------------------------------
-- A patch for an optional address: NULL keeps the stored value, an empty string
-- clears it, anything else must be a full http or https URL and is stored
-- normalized (so it satisfies the same check as sibling columns).
CREATE OR REPLACE FUNCTION public.ff_patch_url(_new text, _old text, _what text)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = 'public'
AS $$
DECLARE
  v text;
BEGIN
  IF _new IS NULL THEN
    RETURN _old;
  END IF;
  IF btrim(_new) = '' THEN
    RETURN NULL;
  END IF;
  v := public.normalize_page_url(_new);
  IF v IS NULL OR length(v) > 2000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The ' || _what || ' must be a full http or https URL.');
  END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.ff_patch_url(text, text, text) FROM PUBLIC, anon, authenticated;

-- Rows that belong to an expert may only point at an entity of type 'expert'.
CREATE OR REPLACE FUNCTION public.ff_require_expert_entity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e
                  WHERE e.client_id = NEW.client_id AND e.id = NEW.entity_id AND e.entity_type = 'expert') THEN
    RAISE EXCEPTION 'This record can only belong to an expert entity.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ff_require_expert_entity() FROM PUBLIC, anon, authenticated;

-- An entity that has expert records cannot be turned into a business.
CREATE OR REPLACE FUNCTION public.ff_keep_expert_entity_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF NEW.entity_type IS DISTINCT FROM OLD.entity_type AND OLD.entity_type = 'expert' AND (
       EXISTS (SELECT 1 FROM public.authority_expert_details d WHERE d.client_id = OLD.client_id AND d.entity_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.expert_permissions p WHERE p.client_id = OLD.client_id AND p.entity_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.authority_expert_services s WHERE s.client_id = OLD.client_id AND s.entity_id = OLD.id)) THEN
    RAISE EXCEPTION 'An expert with expert records cannot be changed into another kind of entity.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ff_keep_expert_entity_type() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.authority_expert_details (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id           uuid NOT NULL,
  onboarding_stage    text NOT NULL DEFAULT 'invited',
  short_bio           text,
  long_bio            text,
  headshot_url        text,
  client_contact_id   uuid,
  preferred_topics    text[] NOT NULL DEFAULT '{}',
  availability_notes  text,
  data_source         text,
  source_url          text,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  verified_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_expert_details_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_expert_details_one_per_expert UNIQUE (client_id, entity_id),
  CONSTRAINT authority_expert_details_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_expert_details_contact_fk FOREIGN KEY (client_id, client_contact_id)
    REFERENCES public.client_contacts (client_id, id) ON DELETE SET NULL (client_contact_id),
  CONSTRAINT authority_expert_details_stage CHECK (onboarding_stage IN
    ('invited', 'intake_received', 'interview_scheduled', 'interviewed', 'knowledge_review', 'ready', 'paused')),
  CONSTRAINT authority_expert_details_short_bio CHECK (short_bio IS NULL OR length(short_bio) <= 600),
  CONSTRAINT authority_expert_details_long_bio CHECK (long_bio IS NULL OR length(long_bio) <= 20000),
  CONSTRAINT authority_expert_details_headshot CHECK (headshot_url IS NULL OR headshot_url = public.normalize_page_url(headshot_url)),
  CONSTRAINT authority_expert_details_topics CHECK (cardinality(preferred_topics) <= 20),
  CONSTRAINT authority_expert_details_availability CHECK (availability_notes IS NULL OR length(availability_notes) <= 2000),
  CONSTRAINT authority_expert_details_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS authority_expert_details_client_record_key
  ON public.authority_expert_details (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.authority_expert_details IS
  'One row per expert entity: onboarding stage, bios, headshot, the client''s own contact (id only), preferred topics, availability. Verifiable.';
COMMENT ON COLUMN public.authority_expert_details.client_contact_id IS
  'The expert''s record in client_contacts, when they are also a client contact. Only a person can set it. The contact''s email and phone are never returned with the expert.';

CREATE TABLE IF NOT EXISTS public.expert_permissions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id       uuid NOT NULL,
  permission_type text NOT NULL,
  scope_note      text,
  status          text NOT NULL DEFAULT 'granted',
  granted_on      date NOT NULL DEFAULT CURRENT_DATE,
  expires_on      date,
  evidence_type   text NOT NULL DEFAULT 'other',
  evidence_url    text,
  recorded_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at      timestamptz,
  revoked_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_reason  text,
  record_key      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expert_permissions_tenant_key UNIQUE (client_id, id),
  CONSTRAINT expert_permissions_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT expert_permissions_type CHECK (permission_type IN
    ('name_and_likeness', 'quote_without_per_pitch_approval', 'ghostwritten_byline', 'headshot_use', 'topics_off_limits', 'other')),
  CONSTRAINT expert_permissions_status CHECK (status IN ('granted', 'revoked', 'expired')),
  CONSTRAINT expert_permissions_evidence_type CHECK (evidence_type IN ('signed_form', 'email', 'recorded_statement', 'share_link', 'other')),
  CONSTRAINT expert_permissions_evidence_url CHECK (evidence_url IS NULL OR evidence_url = public.normalize_page_url(evidence_url)),
  CONSTRAINT expert_permissions_dates CHECK (expires_on IS NULL OR expires_on >= granted_on),
  CONSTRAINT expert_permissions_scope CHECK (scope_note IS NULL OR length(scope_note) <= 1000),
  CONSTRAINT expert_permissions_revoked_reason CHECK (revoked_reason IS NULL OR length(revoked_reason) <= 1000),
  CONSTRAINT expert_permissions_revoked CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);
-- One active (not revoked) grant per expert and permission type.
CREATE UNIQUE INDEX IF NOT EXISTS expert_permissions_one_active
  ON public.expert_permissions (client_id, entity_id, permission_type) WHERE status = 'granted';
CREATE UNIQUE INDEX IF NOT EXISTS expert_permissions_client_record_key
  ON public.expert_permissions (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_expert_permissions_entity ON public.expert_permissions (client_id, entity_id);
COMMENT ON TABLE public.expert_permissions IS
  'What an expert has allowed (name and likeness, quoting without per-pitch approval, ghostwritten bylines, headshot use) or ruled out (topics off limits). Stored as granted or revoked; "expired" is worked out from expires_on when read. People record and revoke these; agents only read them.';

CREATE TABLE IF NOT EXISTS public.authority_expert_services (
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id  uuid NOT NULL,
  service_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_id, service_id),
  CONSTRAINT authority_expert_services_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_expert_services_service_fk FOREIGN KEY (client_id, service_id)
    REFERENCES public.services (client_id, id) ON DELETE CASCADE
);

-- Triggers: expert-only rows, entity type guard, updated_at, audit, agent edit guard.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['authority_expert_details', 'expert_permissions', 'authority_expert_services'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_expert_only', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF client_id, entity_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.ff_require_expert_entity()',
      t || '_expert_only', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_audit', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit()',
      t || '_audit', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['authority_expert_details', 'expert_permissions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS authority_expert_details_agent_edit_guard ON public.authority_expert_details;
CREATE TRIGGER authority_expert_details_agent_edit_guard BEFORE UPDATE ON public.authority_expert_details
  FOR EACH ROW EXECUTE FUNCTION public.ff_agent_edit_demotes_verified();

DROP TRIGGER IF EXISTS authority_entities_keep_expert_type ON public.authority_entities;
CREATE TRIGGER authority_entities_keep_expert_type BEFORE UPDATE OF entity_type ON public.authority_entities
  FOR EACH ROW EXECUTE FUNCTION public.ff_keep_expert_entity_type();

-- ---------------------------------------------------------------------------
-- 4. Existing tables: one new column, two widened lists, three natural keys
-- ---------------------------------------------------------------------------
ALTER TABLE public.authority_credentials ADD COLUMN IF NOT EXISTS evidence_url text;
ALTER TABLE public.authority_credentials DROP CONSTRAINT IF EXISTS authority_credentials_evidence_url;
ALTER TABLE public.authority_credentials ADD CONSTRAINT authority_credentials_evidence_url
  CHECK (evidence_url IS NULL OR evidence_url = public.normalize_page_url(evidence_url));
COMMENT ON COLUMN public.authority_credentials.evidence_url IS
  'A link that shows the credential (a licence lookup, a certificate, an award page). Optional.';

-- Supersets of the lists in 20261210190000; every existing row already complies.
ALTER TABLE public.authority_entity_profiles DROP CONSTRAINT IF EXISTS authority_entity_profiles_type;
ALTER TABLE public.authority_entity_profiles ADD CONSTRAINT authority_entity_profiles_type CHECK (profile_type IN
  ('social', 'directory', 'professional', 'licensing', 'knowledge_base', 'review_site', 'other',
   'author_bio', 'official_bio', 'podcast_profile', 'expert_platform'));
ALTER TABLE public.media_features DROP CONSTRAINT IF EXISTS media_features_type;
ALTER TABLE public.media_features ADD CONSTRAINT media_features_type CHECK (coverage_type IN
  ('feature', 'mention', 'interview', 'guest_post', 'press_release', 'podcast', 'other',
   'earned_editorial', 'expert_quote'));

-- A record_key, when given, identifies one record per client. Partial, so the
-- many rows without a key are unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS authority_credentials_client_record_key
  ON public.authority_credentials (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS authority_memberships_client_record_key
  ON public.authority_memberships (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS media_features_client_record_key
  ON public.media_features (client_id, record_key) WHERE record_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. Grants and row-level security: closed by default, read-only while the
--    client's Authority module is active.
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['authority_expert_details', 'expert_permissions', 'authority_expert_services'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Authority staff can read" ON public.%I', t);
    EXECUTE format($p$CREATE POLICY "Authority staff can read" ON public.%I FOR SELECT TO authenticated
      USING (client_id IN (SELECT public.fulfillment_module_client_ids('authority')))$p$, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Verification: record types, history and the administrative columns
-- ---------------------------------------------------------------------------
-- Superset of the list in 20261211110000. Two additions: expert details are
-- verifiable; expert permissions have history only (they are a grant with
-- evidence, not a fact that is verified).
CREATE OR REPLACE FUNCTION public.ff_record_type_info(_record_type text)
RETURNS TABLE (table_name text, module_keys text[], verifiable boolean, has_source_url boolean,
               people_only boolean, child_tables text[], child_key text)
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT x.table_name, x.module_keys, x.verifiable, x.has_source_url, x.people_only, x.child_tables, x.child_key
  FROM (VALUES
    ('keyword',               'keywords',                  ARRAY['seo'],                   true,  true,  false, ARRAY['keyword_target_pages'], 'keyword_id'),
    ('keyword_target_page',   'keyword_target_pages',      ARRAY['seo'],                   true,  false, false, ARRAY[]::text[], NULL),
    ('technical_seo_issue',   'technical_seo_issues',      ARRAY['seo'],                   true,  true,  false, ARRAY[]::text[], NULL),
    ('website_page',          'website_pages',             ARRAY['website', 'seo', 'aeo'], true,  true,  false,
       ARRAY['website_page_aliases', 'website_page_services', 'website_page_service_areas', 'website_page_notes'], 'page_id'),
    ('buyer_question',        'buyer_questions',           ARRAY['aeo'],                   true,  true,  false,
       ARRAY['buyer_question_evaluations', 'buyer_question_evidence', 'buyer_question_pages', 'buyer_question_services',
             'buyer_question_service_areas'], 'question_id'),
    ('authority_entity',      'authority_entities',        ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_profile',     'authority_entity_profiles', ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_membership',  'authority_memberships',     ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_credential',  'authority_credentials',     ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('business_citation',     'business_citations',        ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('maps_listing',          'maps_listings',             ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('media_feature',         'media_features',            ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_project',     'authority_projects',        ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_review',      'authority_reviews',         ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('backlink',              'backlinks',                 ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_opportunity', 'authority_opportunities',   ARRAY['authority'],             true,  true,  false,
       ARRAY['authority_opportunity_services'], 'opportunity_id'),
    ('client_domain',         'client_domains',            ARRAY['website'],               true,  true,  false, ARRAY['client_domain_accounts'], 'domain_id'),
    ('tool',                  'marketing_tools',           ARRAY['website'],               true,  false, false, ARRAY[]::text[], NULL),
    ('expert_details',        'authority_expert_details',  ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    -- History only (not verifiable through fulfillment_set_verification):
    ('expert_permission',     'expert_permissions',        ARRAY['authority'],             false, false, false, ARRAY[]::text[], NULL),
    ('client_contact',        'client_contacts',           ARRAY['website'],               false, false, true,  ARRAY[]::text[], NULL),
    ('business_info',         'business_info',
       ARRAY['website', 'seo', 'aeo', 'authority', 'ai_visibility', 'local_seo', 'google_ads'],
                                                                                           false, false, true,  ARRAY['client_locations'], 'client_id')
  ) AS x (record_type, table_name, module_keys, verifiable, has_source_url, people_only, child_tables, child_key)
  WHERE x.record_type = _record_type;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_info(text) FROM PUBLIC, anon, authenticated;

-- Superset of the list in 20261212110000.
CREATE OR REPLACE FUNCTION public.ff_record_type_for_table(_table_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT CASE _table_name
    WHEN 'keywords'                  THEN 'keyword'
    WHEN 'technical_seo_issues'      THEN 'technical_seo_issue'
    WHEN 'website_pages'             THEN 'website_page'
    WHEN 'buyer_questions'           THEN 'buyer_question'
    WHEN 'authority_entities'        THEN 'authority_entity'
    WHEN 'authority_entity_profiles' THEN 'authority_profile'
    WHEN 'authority_memberships'     THEN 'authority_membership'
    WHEN 'authority_credentials'     THEN 'authority_credential'
    WHEN 'business_citations'        THEN 'business_citation'
    WHEN 'maps_listings'             THEN 'maps_listing'
    WHEN 'media_features'            THEN 'media_feature'
    WHEN 'authority_projects'        THEN 'authority_project'
    WHEN 'authority_reviews'         THEN 'authority_review'
    WHEN 'backlinks'                 THEN 'backlink'
    WHEN 'authority_opportunities'   THEN 'authority_opportunity'
    WHEN 'client_domains'            THEN 'client_domain'
    WHEN 'marketing_tools'           THEN 'tool'
    WHEN 'ai_prompt_sets'            THEN 'ai_prompt_set'
    WHEN 'ai_tracked_questions'      THEN 'ai_tracked_question'
    WHEN 'authority_expert_details'  THEN 'expert_details'
    WHEN 'expert_permissions'        THEN 'expert_permission'
  END;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_for_table(text) FROM PUBLIC, anon, authenticated;

-- Administrative columns of expert details: changing them by a person does not
-- reset verification. The bios, headshot, topics and the source link are what
-- the record claims, so they stay substantive. Permissions and expert-service
-- links are not verifiable records, so they have no rules.
INSERT INTO public.fulfillment_verification_rules (table_name, column_name, reason) VALUES
  ('authority_expert_details', 'record_key',         'Internal key; says nothing about the expert.'),
  ('authority_expert_details', 'data_source',        'Label of where the record came from; not a claim about the expert.'),
  ('authority_expert_details', 'created_by',         'Who created the row; bookkeeping.'),
  ('authority_expert_details', 'created_at',         'When the row was created; bookkeeping.'),
  ('authority_expert_details', 'onboarding_stage',   'Where the expert is in our onboarding; internal workflow.'),
  ('authority_expert_details', 'availability_notes', 'Scheduling notes for our team; not a public claim.'),
  ('authority_expert_details', 'client_contact_id',  'Link to the client''s own contact record; bookkeeping.')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 7. Reads
-- ---------------------------------------------------------------------------
-- Is the permission in force on a date? Granted, not revoked, started, and not
-- past its end date. Runs with the caller's own rights, so RLS applies (the
-- caller needs the client's Authority module). Dates are judged in UTC.
CREATE OR REPLACE FUNCTION public.fulfillment_expert_has_permission(
  _client_id uuid, _entity_id uuid, _permission_type text, _on date DEFAULT CURRENT_DATE)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.expert_permissions p
     WHERE p.client_id = _client_id AND p.entity_id = _entity_id AND p.permission_type = _permission_type
       AND p.status = 'granted'
       AND p.granted_on <= COALESCE(_on, CURRENT_DATE)
       AND (p.expires_on IS NULL OR p.expires_on >= COALESCE(_on, CURRENT_DATE))
  );
$$;

-- Everything known about one expert (or every expert of the client) in one call.
-- Never returns a client contact's email or phone: only the contact id and, for
-- a person caller, the contact's full name. Reads with explicit client filters
-- because it runs as the definer after checking access and the Authority module.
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
-- 8. Typed writes
-- ---------------------------------------------------------------------------
-- Saves (creates or updates) the one details row of an expert. NULL keeps a
-- stored value; an empty string clears optional text. An agent can save
-- everything except the contact link; its result is needs_review.
CREATE OR REPLACE FUNCTION public.fulfillment_save_expert_details(
  _client_id uuid, _entity_id uuid,
  _onboarding_stage text DEFAULT NULL, _short_bio text DEFAULT NULL, _long_bio text DEFAULT NULL,
  _headshot_url text DEFAULT NULL, _client_contact_id uuid DEFAULT NULL, _clear_client_contact boolean DEFAULT false,
  _preferred_topics text[] DEFAULT NULL, _availability_notes text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  d public.authority_expert_details;
  v_ver text;
  v_created boolean := false;
  v_agent boolean := public.fulfillment_caller_kind() = 'agent';
  v_topics text[];
  v_head text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF v_agent AND (_client_contact_id IS NOT NULL OR COALESCE(_clear_client_contact, false)) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can link an expert to a client contact.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e
                  WHERE e.client_id = _client_id AND e.id = _entity_id AND e.entity_type = 'expert') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client.');
  END IF;
  IF length(COALESCE(_short_bio, '')) > 600 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The short bio can be at most 600 characters.');
  END IF;
  IF length(COALESCE(_long_bio, '')) > 20000 OR length(COALESCE(_availability_notes, '')) > 2000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;
  IF _preferred_topics IS NOT NULL THEN
    v_topics := ARRAY(SELECT x FROM (SELECT btrim(t) AS x, min(o) AS o
                                       FROM unnest(_preferred_topics) WITH ORDINALITY AS u (t, o)
                                      WHERE btrim(t) <> '' GROUP BY btrim(t)) s ORDER BY o);
    IF cardinality(v_topics) > 20 OR EXISTS (SELECT 1 FROM unnest(v_topics) AS x WHERE length(x) > 100) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'An expert can have at most 20 preferred topics of 100 characters each.');
    END IF;
  END IF;

  SELECT * INTO d FROM public.authority_expert_details WHERE client_id = _client_id AND entity_id = _entity_id FOR UPDATE;
  BEGIN
    IF d.id IS NULL THEN
      INSERT INTO public.authority_expert_details (client_id, entity_id, onboarding_stage, short_bio, long_bio, headshot_url,
        client_contact_id, preferred_topics, availability_notes, data_source, source_url, verification_status,
        last_verified_at, verified_by, created_by)
      VALUES (_client_id, _entity_id, COALESCE(_onboarding_stage, 'invited'), NULLIF(btrim(_short_bio), ''), NULLIF(btrim(_long_bio), ''),
        public.ff_patch_url(_headshot_url, NULL, 'headshot address'),
        CASE WHEN COALESCE(_clear_client_contact, false) THEN NULL ELSE _client_contact_id END,
        COALESCE(v_topics, '{}'), NULLIF(btrim(_availability_notes), ''), NULLIF(btrim(_data_source), ''), NULLIF(btrim(_source_url), ''),
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END,
        CASE WHEN v_ver = 'verified' THEN auth.uid() END, auth.uid())
      RETURNING * INTO d;
      v_created := true;
    ELSE
      PERFORM public.ff_check_expected(d.updated_at, _expected_updated_at);
      v_head := public.ff_patch_url(_headshot_url, d.headshot_url, 'headshot address');
      UPDATE public.authority_expert_details SET
        onboarding_stage    = COALESCE(_onboarding_stage, onboarding_stage),
        short_bio           = public.ff_patch_text(_short_bio, short_bio),
        long_bio            = public.ff_patch_text(_long_bio, long_bio),
        headshot_url        = v_head,
        client_contact_id   = CASE WHEN COALESCE(_clear_client_contact, false) THEN NULL ELSE COALESCE(_client_contact_id, client_contact_id) END,
        preferred_topics    = COALESCE(v_topics, preferred_topics),
        availability_notes  = public.ff_patch_text(_availability_notes, availability_notes),
        data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
        source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
      WHERE id = d.id
      RETURNING * INTO d;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The client contact was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The expert details are not valid (stage, bios, headshot address and topics are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'The details were saved by someone else at the same moment. Try again.');
  END;

  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'expert_details', d.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('details', to_jsonb(d), 'created', v_created);
END $$;

-- Credentials ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_authority_credential(
  _client_id uuid, _entity_id uuid, _credential_name text, _issuer text,
  _credential_type text DEFAULT NULL, _credential_number text DEFAULT NULL, _credential_status text DEFAULT NULL,
  _issued_date date DEFAULT NULL, _expiry_date date DEFAULT NULL, _evidence_url text DEFAULT NULL,
  _record_key text DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  c public.authority_credentials;
  v_ver text;
  v_created boolean := false;
  v_ev text;
  v_key text := NULLIF(btrim(_record_key), '');
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF v_key IS NOT NULL AND length(v_key) NOT BETWEEN 3 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A record key is 3 to 200 characters.');
  END IF;
  IF length(COALESCE(_credential_number, '')) > 120 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The credential number is too long.');
  END IF;
  v_ev := public.ff_patch_url(_evidence_url, NULL, 'evidence address');
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert or business was not found for this client.');
  END IF;
  BEGIN
    IF v_key IS NOT NULL THEN
      SELECT * INTO c FROM public.authority_credentials WHERE client_id = _client_id AND record_key = v_key FOR UPDATE;
    END IF;
    IF c.id IS NULL THEN
      SELECT * INTO c FROM public.authority_credentials
       WHERE client_id = _client_id AND entity_id = _entity_id
         AND lower(btrim(issuer)) = lower(btrim(_issuer)) AND lower(btrim(credential_name)) = lower(btrim(_credential_name))
         AND COALESCE(issued_date, '0001-01-01'::date) = COALESCE(_issued_date, '0001-01-01'::date)
       FOR UPDATE;
    END IF;
    IF c.id IS NULL THEN
      INSERT INTO public.authority_credentials (client_id, entity_id, credential_name, credential_type, issuer, credential_id,
        credential_status, issued_date, expiry_date, evidence_url, data_source, source_url, first_discovered_on,
        verification_status, last_verified_at, verified_by, record_key, created_by)
      VALUES (_client_id, _entity_id, btrim(_credential_name), COALESCE(_credential_type, 'certification'), btrim(_issuer),
        NULLIF(btrim(_credential_number), ''), COALESCE(_credential_status, 'unknown'), _issued_date, _expiry_date, v_ev,
        NULLIF(btrim(_data_source), ''), NULLIF(btrim(_source_url), ''), CURRENT_DATE,
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END,
        CASE WHEN v_ver = 'verified' THEN auth.uid() END, v_key, auth.uid())
      RETURNING * INTO c;
      v_created := true;
    ELSE
      UPDATE public.authority_credentials SET
        credential_name     = COALESCE(NULLIF(btrim(_credential_name), ''), credential_name),
        issuer              = COALESCE(NULLIF(btrim(_issuer), ''), issuer),
        credential_type     = COALESCE(_credential_type, credential_type),
        credential_id       = COALESCE(NULLIF(btrim(_credential_number), ''), credential_id),
        credential_status   = COALESCE(_credential_status, credential_status),
        issued_date         = COALESCE(_issued_date, issued_date),
        expiry_date         = COALESCE(_expiry_date, expiry_date),
        evidence_url        = COALESCE(v_ev, evidence_url),
        data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
        source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
        record_key          = COALESCE(record_key, v_key),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
      WHERE id = c.id
      RETURNING * INTO c;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The expert or business was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The credential is not valid (name, issuer, type, status and dates are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This credential was saved by someone else at the same moment, or the key is already used. Try again.');
  END;
  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'authority_credential', c.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('credential', to_jsonb(c), 'created', v_created);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_update_authority_credential(
  _client_id uuid, _credential_id uuid,
  _credential_name text DEFAULT NULL, _issuer text DEFAULT NULL, _credential_type text DEFAULT NULL,
  _credential_number text DEFAULT NULL, _credential_status text DEFAULT NULL,
  _issued_date date DEFAULT NULL, _clear_issued_date boolean DEFAULT false,
  _expiry_date date DEFAULT NULL, _clear_expiry_date boolean DEFAULT false,
  _evidence_url text DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL, _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  c public.authority_credentials;
  v_ver text;
  v_name text; v_issuer text; v_issued date;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF length(COALESCE(_credential_number, '')) > 120 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The credential number is too long.');
  END IF;

  SELECT * INTO c FROM public.authority_credentials WHERE id = _credential_id AND client_id = _client_id FOR UPDATE;
  IF c.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The credential was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(c.updated_at, _expected_updated_at);

  v_name   := COALESCE(NULLIF(btrim(_credential_name), ''), c.credential_name);
  v_issuer := COALESCE(NULLIF(btrim(_issuer), ''), c.issuer);
  v_issued := CASE WHEN COALESCE(_clear_issued_date, false) THEN NULL ELSE COALESCE(_issued_date, c.issued_date) END;
  IF EXISTS (SELECT 1 FROM public.authority_credentials o
              WHERE o.client_id = _client_id AND o.id <> c.id AND o.entity_id = c.entity_id
                AND lower(btrim(o.issuer)) = lower(v_issuer) AND lower(btrim(o.credential_name)) = lower(v_name)
                AND COALESCE(o.issued_date, '0001-01-01'::date) = COALESCE(v_issued, '0001-01-01'::date)) THEN
    PERFORM public.ff_fail('CONFLICT', 'This expert already has that credential from that issuer.');
  END IF;

  BEGIN
    UPDATE public.authority_credentials SET
      credential_name     = v_name,
      issuer              = v_issuer,
      credential_type     = COALESCE(_credential_type, credential_type),
      credential_id       = public.ff_patch_text(_credential_number, credential_id),
      credential_status   = COALESCE(_credential_status, credential_status),
      issued_date         = v_issued,
      expiry_date         = CASE WHEN COALESCE(_clear_expiry_date, false) THEN NULL ELSE COALESCE(_expiry_date, expiry_date) END,
      evidence_url        = public.ff_patch_url(_evidence_url, evidence_url, 'evidence address'),
      data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
      source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
      verification_status = COALESCE(v_ver, verification_status),
      last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
      verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
    WHERE id = c.id
    RETURNING * INTO c;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The credential is not valid (name, issuer, type, status and dates are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This expert already has that credential from that issuer.');
  END;
  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'authority_credential', c.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('credential', to_jsonb(c));
END $$;

-- Memberships ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_authority_membership(
  _client_id uuid, _entity_id uuid, _organization text,
  _relationship_type text DEFAULT NULL, _membership_status text DEFAULT NULL,
  _record_key text DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  m public.authority_memberships;
  v_ver text;
  v_created boolean := false;
  v_key text := NULLIF(btrim(_record_key), '');
  v_rel text := COALESCE(_relationship_type, 'member');
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF v_key IS NOT NULL AND length(v_key) NOT BETWEEN 3 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A record key is 3 to 200 characters.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert or business was not found for this client.');
  END IF;
  BEGIN
    IF v_key IS NOT NULL THEN
      SELECT * INTO m FROM public.authority_memberships WHERE client_id = _client_id AND record_key = v_key FOR UPDATE;
    END IF;
    IF m.id IS NULL THEN
      SELECT * INTO m FROM public.authority_memberships
       WHERE client_id = _client_id AND entity_id = _entity_id
         AND lower(btrim(organization)) = lower(btrim(_organization)) AND relationship_type = v_rel
       FOR UPDATE;
    END IF;
    IF m.id IS NULL THEN
      INSERT INTO public.authority_memberships (client_id, entity_id, organization, relationship_type, membership_status,
        data_source, source_url, first_discovered_on, verification_status, last_verified_at, verified_by, record_key, created_by)
      VALUES (_client_id, _entity_id, btrim(_organization), v_rel, COALESCE(_membership_status, 'unknown'),
        NULLIF(btrim(_data_source), ''), NULLIF(btrim(_source_url), ''), CURRENT_DATE,
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END,
        CASE WHEN v_ver = 'verified' THEN auth.uid() END, v_key, auth.uid())
      RETURNING * INTO m;
      v_created := true;
    ELSE
      UPDATE public.authority_memberships SET
        organization        = COALESCE(NULLIF(btrim(_organization), ''), organization),
        relationship_type   = COALESCE(_relationship_type, relationship_type),
        membership_status   = COALESCE(_membership_status, membership_status),
        data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
        source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
        record_key          = COALESCE(record_key, v_key),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
      WHERE id = m.id
      RETURNING * INTO m;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The expert or business was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The membership is not valid (organization, relationship and status are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This membership was saved by someone else at the same moment, or the key is already used. Try again.');
  END;
  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'authority_membership', m.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('membership', to_jsonb(m), 'created', v_created);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_update_authority_membership(
  _client_id uuid, _membership_id uuid,
  _organization text DEFAULT NULL, _relationship_type text DEFAULT NULL, _membership_status text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  m public.authority_memberships;
  v_ver text;
  v_org text; v_rel text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);

  SELECT * INTO m FROM public.authority_memberships WHERE id = _membership_id AND client_id = _client_id FOR UPDATE;
  IF m.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The membership was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(m.updated_at, _expected_updated_at);

  v_org := COALESCE(NULLIF(btrim(_organization), ''), m.organization);
  v_rel := COALESCE(_relationship_type, m.relationship_type);
  IF EXISTS (SELECT 1 FROM public.authority_memberships o
              WHERE o.client_id = _client_id AND o.id <> m.id AND o.entity_id = m.entity_id
                AND lower(btrim(o.organization)) = lower(v_org) AND o.relationship_type = v_rel) THEN
    PERFORM public.ff_fail('CONFLICT', 'This expert already has that membership.');
  END IF;

  BEGIN
    UPDATE public.authority_memberships SET
      organization        = v_org,
      relationship_type   = v_rel,
      membership_status   = COALESCE(_membership_status, membership_status),
      data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
      source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
      verification_status = COALESCE(v_ver, verification_status),
      last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
      verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
    WHERE id = m.id
    RETURNING * INTO m;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The membership is not valid (organization, relationship and status are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This expert already has that membership.');
  END;
  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'authority_membership', m.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('membership', to_jsonb(m));
END $$;

-- Media features -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_media_feature(
  _client_id uuid, _publication text, _feature_url text,
  _entity_id uuid DEFAULT NULL, _coverage_type text DEFAULT NULL, _mentioned_entity text DEFAULT NULL,
  _published_date date DEFAULT NULL, _service_ids uuid[] DEFAULT NULL,
  _record_key text DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  f public.media_features;
  v_ver text;
  v_created boolean := false;
  v_url text := public.normalize_page_url(_feature_url);
  v_key text := NULLIF(btrim(_record_key), '');
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF v_url IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The feature address must be a full http or https URL.');
  END IF;
  IF length(btrim(COALESCE(_publication, ''))) NOT BETWEEN 1 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Name the publication (up to 200 characters).');
  END IF;
  IF v_key IS NOT NULL AND length(v_key) NOT BETWEEN 3 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A record key is 3 to 200 characters.');
  END IF;
  IF _service_ids IS NOT NULL AND cardinality(_service_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A media feature can be linked to at most 20 services.');
  END IF;
  IF length(COALESCE(_mentioned_entity, '')) > 300 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;
  BEGIN
    IF v_key IS NOT NULL THEN
      SELECT * INTO f FROM public.media_features WHERE client_id = _client_id AND record_key = v_key FOR UPDATE;
    END IF;
    IF f.id IS NULL THEN
      SELECT * INTO f FROM public.media_features
       WHERE client_id = _client_id AND feature_url = v_url
         AND COALESCE(entity_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(_entity_id, '00000000-0000-0000-0000-000000000000'::uuid)
       FOR UPDATE;
    END IF;
    IF f.id IS NULL THEN
      INSERT INTO public.media_features (client_id, entity_id, publication, feature_url, coverage_type, mentioned_entity,
        published_date, data_source, source_url, first_discovered_on, verification_status, last_verified_at, verified_by,
        record_key, created_by)
      VALUES (_client_id, _entity_id, btrim(_publication), v_url, COALESCE(_coverage_type, 'mention'), NULLIF(btrim(_mentioned_entity), ''),
        _published_date, NULLIF(btrim(_data_source), ''), NULLIF(btrim(_source_url), ''), CURRENT_DATE,
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END,
        CASE WHEN v_ver = 'verified' THEN auth.uid() END, v_key, auth.uid())
      RETURNING * INTO f;
      v_created := true;
    ELSE
      UPDATE public.media_features SET
        publication         = COALESCE(NULLIF(btrim(_publication), ''), publication),
        coverage_type       = COALESCE(_coverage_type, coverage_type),
        mentioned_entity    = COALESCE(NULLIF(btrim(_mentioned_entity), ''), mentioned_entity),
        published_date      = COALESCE(_published_date, published_date),
        data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
        source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
        record_key          = COALESCE(record_key, v_key),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
      WHERE id = f.id
      RETURNING * INTO f;
    END IF;
    IF _service_ids IS NOT NULL THEN
      DELETE FROM public.media_feature_services WHERE media_feature_id = f.id AND NOT (service_id = ANY (_service_ids));
      INSERT INTO public.media_feature_services (client_id, media_feature_id, service_id)
      SELECT _client_id, f.id, s FROM unnest(_service_ids) AS s
      ON CONFLICT (media_feature_id, service_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The expert or a service was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The media feature is not valid (publication, address and type are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This media feature was saved by someone else at the same moment, or the key is already used. Try again.');
  END;
  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'media_feature', f.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('media_feature', to_jsonb(f), 'created', v_created,
    'service_ids', COALESCE((SELECT jsonb_agg(service_id) FROM public.media_feature_services WHERE media_feature_id = f.id), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_update_media_feature(
  _client_id uuid, _media_feature_id uuid,
  _publication text DEFAULT NULL, _feature_url text DEFAULT NULL, _coverage_type text DEFAULT NULL,
  _mentioned_entity text DEFAULT NULL, _published_date date DEFAULT NULL, _clear_published_date boolean DEFAULT false,
  _entity_id uuid DEFAULT NULL, _clear_entity boolean DEFAULT false, _service_ids uuid[] DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  f public.media_features;
  v_ver text;
  v_url text;
  v_entity uuid;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF _service_ids IS NOT NULL AND cardinality(_service_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A media feature can be linked to at most 20 services.');
  END IF;
  IF length(COALESCE(_mentioned_entity, '')) > 300 OR length(COALESCE(_publication, '')) > 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  SELECT * INTO f FROM public.media_features WHERE id = _media_feature_id AND client_id = _client_id FOR UPDATE;
  IF f.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The media feature was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(f.updated_at, _expected_updated_at);

  v_url := f.feature_url;
  IF _feature_url IS NOT NULL THEN
    v_url := public.normalize_page_url(_feature_url);
    IF v_url IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The feature address must be a full http or https URL.');
    END IF;
  END IF;
  v_entity := CASE WHEN COALESCE(_clear_entity, false) THEN NULL ELSE COALESCE(_entity_id, f.entity_id) END;
  IF EXISTS (SELECT 1 FROM public.media_features o
              WHERE o.client_id = _client_id AND o.id <> f.id AND o.feature_url = v_url
                AND COALESCE(o.entity_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(v_entity, '00000000-0000-0000-0000-000000000000'::uuid)) THEN
    PERFORM public.ff_fail('CONFLICT', 'This feature address is already recorded for that expert.');
  END IF;

  BEGIN
    UPDATE public.media_features SET
      publication         = COALESCE(NULLIF(btrim(_publication), ''), publication),
      feature_url         = v_url,
      coverage_type       = COALESCE(_coverage_type, coverage_type),
      mentioned_entity    = public.ff_patch_text(_mentioned_entity, mentioned_entity),
      published_date      = CASE WHEN COALESCE(_clear_published_date, false) THEN NULL ELSE COALESCE(_published_date, published_date) END,
      entity_id           = v_entity,
      data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
      source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
      verification_status = COALESCE(v_ver, verification_status),
      last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
      verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
    WHERE id = f.id
    RETURNING * INTO f;
    IF _service_ids IS NOT NULL THEN
      DELETE FROM public.media_feature_services WHERE media_feature_id = f.id AND NOT (service_id = ANY (_service_ids));
      INSERT INTO public.media_feature_services (client_id, media_feature_id, service_id)
      SELECT _client_id, f.id, s FROM unnest(_service_ids) AS s
      ON CONFLICT (media_feature_id, service_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The expert or a service was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The media feature is not valid (publication, address and type are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This feature address is already recorded for that expert.');
  END;
  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'media_feature', f.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('media_feature', to_jsonb(f),
    'service_ids', COALESCE((SELECT jsonb_agg(service_id) FROM public.media_feature_services WHERE media_feature_id = f.id), '[]'::jsonb));
END $$;

-- Services an expert speaks to. The set becomes exactly _service_ids (empty clears it).
CREATE OR REPLACE FUNCTION public.fulfillment_set_expert_services(_client_id uuid, _entity_id uuid, _service_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _service_ids IS NULL OR cardinality(_service_ids) > 50 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give the services as a list of at most 50 ids (an empty list clears it).');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e
                  WHERE e.client_id = _client_id AND e.id = _entity_id AND e.entity_type = 'expert') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client.');
  END IF;
  BEGIN
    DELETE FROM public.authority_expert_services WHERE client_id = _client_id AND entity_id = _entity_id AND NOT (service_id = ANY (_service_ids));
    INSERT INTO public.authority_expert_services (client_id, entity_id, service_id)
    SELECT _client_id, _entity_id, s FROM unnest(_service_ids) AS s
    ON CONFLICT (entity_id, service_id) DO NOTHING;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A service was not found for this client.');
  END;
  RETURN jsonb_build_object('entity_id', _entity_id,
    'service_ids', COALESCE((SELECT jsonb_agg(service_id ORDER BY service_id) FROM public.authority_expert_services
                              WHERE client_id = _client_id AND entity_id = _entity_id), '[]'::jsonb));
END $$;

-- Permissions (people only) ----------------------------------------------------
-- Records what an expert has allowed. The same expert and permission type again
-- updates the one active grant (renewing its dates, scope or evidence); it does
-- not add a second one.
CREATE OR REPLACE FUNCTION public.fulfillment_record_expert_permission(
  _client_id uuid, _entity_id uuid, _permission_type text,
  _evidence_type text DEFAULT NULL, _scope_note text DEFAULT NULL,
  _granted_on date DEFAULT NULL, _expires_on date DEFAULT NULL, _clear_expires_on boolean DEFAULT false,
  _evidence_url text DEFAULT NULL, _record_key text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.expert_permissions;
  v_created boolean := false;
  v_key text := NULLIF(btrim(_record_key), '');
  v_scope text;
  v_ev text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  PERFORM public.ff_require_person('record an expert''s permission');
  IF _permission_type IS NULL OR _permission_type NOT IN
     ('name_and_likeness', 'quote_without_per_pitch_approval', 'ghostwritten_byline', 'headshot_use', 'topics_off_limits', 'other') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown kind of permission.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e
                  WHERE e.client_id = _client_id AND e.id = _entity_id AND e.entity_type = 'expert') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client.');
  END IF;
  IF _granted_on IS NOT NULL AND _granted_on > CURRENT_DATE THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A permission cannot be recorded as granted on a future date.');
  END IF;
  IF v_key IS NOT NULL AND length(v_key) NOT BETWEEN 3 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A record key is 3 to 200 characters.');
  END IF;
  v_ev := public.ff_patch_url(_evidence_url, NULL, 'evidence address');
  v_scope := NULLIF(btrim(_scope_note), '');
  IF length(COALESCE(v_scope, '')) > 1000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The scope note is too long.');
  END IF;

  BEGIN
    SELECT * INTO p FROM public.expert_permissions
     WHERE client_id = _client_id AND entity_id = _entity_id AND permission_type = _permission_type AND status = 'granted'
     FOR UPDATE;
    IF p.id IS NULL AND v_key IS NOT NULL THEN
      SELECT * INTO p FROM public.expert_permissions WHERE client_id = _client_id AND record_key = v_key AND status = 'granted' FOR UPDATE;
    END IF;
    IF _permission_type IN ('topics_off_limits', 'other') AND (CASE WHEN _scope_note IS NULL THEN p.scope_note ELSE v_scope END) IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Say what this permission covers in the scope note.');
    END IF;
    IF p.id IS NULL THEN
      INSERT INTO public.expert_permissions (client_id, entity_id, permission_type, scope_note, status, granted_on, expires_on,
        evidence_type, evidence_url, recorded_by, record_key)
      VALUES (_client_id, _entity_id, _permission_type, v_scope, 'granted', COALESCE(_granted_on, CURRENT_DATE),
        CASE WHEN COALESCE(_clear_expires_on, false) THEN NULL ELSE _expires_on END,
        COALESCE(_evidence_type, 'other'), v_ev, auth.uid(), v_key)
      RETURNING * INTO p;
      v_created := true;
    ELSE
      UPDATE public.expert_permissions SET
        scope_note    = public.ff_patch_text(_scope_note, scope_note),
        granted_on    = COALESCE(_granted_on, granted_on),
        expires_on    = CASE WHEN COALESCE(_clear_expires_on, false) THEN NULL ELSE COALESCE(_expires_on, expires_on) END,
        evidence_type = COALESCE(_evidence_type, evidence_type),
        evidence_url  = COALESCE(v_ev, evidence_url),
        recorded_by   = auth.uid(),
        record_key    = COALESCE(record_key, v_key)
      WHERE id = p.id
      RETURNING * INTO p;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The permission is not valid (type, evidence type and dates are checked; the end date cannot be before the start date).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This permission was recorded by someone else at the same moment, or the key is already used. Try again.');
  END;
  RETURN jsonb_build_object('permission', to_jsonb(p) || jsonb_build_object(
      'is_active', (p.status = 'granted' AND p.granted_on <= CURRENT_DATE AND (p.expires_on IS NULL OR p.expires_on >= CURRENT_DATE)),
      'is_expired', (p.status = 'granted' AND p.expires_on IS NOT NULL AND p.expires_on < CURRENT_DATE)),
    'created', v_created);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_revoke_expert_permission(_client_id uuid, _permission_id uuid, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.expert_permissions;
  v_already boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  PERFORM public.ff_require_person('revoke an expert''s permission');
  IF length(COALESCE(_reason, '')) > 1000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The reason is too long.');
  END IF;
  SELECT * INTO p FROM public.expert_permissions WHERE id = _permission_id AND client_id = _client_id FOR UPDATE;
  IF p.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The permission was not found for this client.');
  END IF;
  IF p.status = 'revoked' THEN
    v_already := true;
  ELSE
    UPDATE public.expert_permissions SET
      status = 'revoked', revoked_at = now(), revoked_by = auth.uid(), revoked_reason = NULLIF(btrim(_reason), '')
    WHERE id = p.id
    RETURNING * INTO p;
  END IF;
  RETURN jsonb_build_object('permission', to_jsonb(p) || jsonb_build_object('is_active', false, 'is_expired', false),
    'already_revoked', v_already);
END $$;

-- ---------------------------------------------------------------------------
-- 9. Function privileges (names are unique, so no argument lists are needed)
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fulfillment_expert_has_permission FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_expert_overview FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_save_expert_details FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_authority_credential FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_update_authority_credential FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_authority_membership FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_update_authority_membership FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_media_feature FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_update_media_feature FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_set_expert_services FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_expert_permission FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_revoke_expert_permission FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_expert_has_permission TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_expert_overview TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_expert_details TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_authority_credential TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_authority_credential TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_authority_membership TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_authority_membership TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_media_feature TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_media_feature TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_set_expert_services TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_expert_permission TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_revoke_expert_permission TO authenticated;
