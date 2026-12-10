-- Fulfillment Phase 5: manual create and edit, by people and by agents, through
-- one path.
--
-- Owner decision: "authorized staff should be able to create and edit records
-- directly through the interface. The system should be agent-first, not
-- agent-only. ... All manual edits should enforce the same validation, client
-- isolation, permissions and audit requirements as agent actions.
-- Agent-generated information must not automatically become verified."
--
-- What this file does:
--   * Adds typed write functions that edit a record BY ID (so a person can
--     correct a natural key such as a keyword's text or a page's address),
--     with optimistic concurrency (_expected_updated_at) and a CONFLICT refusal
--     when the corrected value collides with another record of the same client.
--   * Adds fulfillment_set_verification: people only, fixed list of record
--     types, records who verified and keeps the evidence note in a closed table.
--   * Makes "an agent's change to a verified record returns it to needs_review"
--     a rule of the TABLE (a trigger), so no function, old or new, can forget it.
--   * Extends the audit trigger to record the kind of actor (admin, fmm, agent,
--     other, system) and puts it on every table these functions write.
--   * Adds fulfillment_record_history: the audit entries of one record.
--
-- No new direct-write policy is added anywhere. Every write here is a
-- SECURITY DEFINER function that checks the caller, the client and the module.
--
-- Pre-existing objects changed (all additive; listed in
-- docs/fulfillment/evidence/2026-12-11-phase5/NOTES-manual-edits.md):
--   fulfillment_audit_log (+actor_kind), fulfillment_audit() (replaced),
--   buyer_question_evaluations (+3 columns, coverage check widened),
--   buyer_question_current (view, +4 columns at the end), keyword_target_pages
--   (+id and verification columns), marketing_tools (+verification_status,
--   +verified_by), website_pages and sixteen Fulfillment tables (+verified_by),
--   client_contacts (+verified_by), new triggers on those tables and on
--   client_locations.
--
-- Applied to Dev only. Production needs a separate approval.
-- Requires: every Fulfillment migration up to 20261210200000.
-- Down: supabase/migrations/down/20261211110000_fulfillment_manual_edits.down.sql
-- Test: supabase/migrations/tests/20261211110000_fulfillment_manual_edits.test.sql

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.fulfillment_audit_log ADD COLUMN IF NOT EXISTS actor_kind text;
COMMENT ON COLUMN public.fulfillment_audit_log.actor_kind IS
  'Who made the change: admin, fmm, agent, other (a signed-in account with no Fulfillment role) or system (no signed-in user). NULL on rows written before 2026-12-11.';
CREATE INDEX IF NOT EXISTS idx_fulfillment_audit_log_record
  ON public.fulfillment_audit_log (table_name, record_id, created_at DESC);

-- Who verified a record. Nullable; filled only by a person.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['keywords', 'keyword_target_pages', 'technical_seo_issues', 'website_pages', 'buyer_questions',
    'authority_entities', 'authority_entity_profiles', 'authority_memberships', 'authority_credentials',
    'business_citations', 'maps_listings', 'media_features', 'authority_projects', 'authority_reviews', 'backlinks',
    'authority_opportunities', 'client_domains', 'marketing_tools', 'client_contacts'] LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL', t);
  END LOOP;
END $$;

-- A keyword-to-page link gets its own id so it can be verified and audited as
-- one record. Its primary key (keyword_id, page_id) is unchanged.
ALTER TABLE public.keyword_target_pages
  ADD COLUMN IF NOT EXISTS id               uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS keyword_target_pages_id_key ON public.keyword_target_pages (id);

-- marketing_tools had last_verified_at but no status to go with it.
ALTER TABLE public.marketing_tools ADD COLUMN IF NOT EXISTS verification_status text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketing_tools_verification_status') THEN
    ALTER TABLE public.marketing_tools ADD CONSTRAINT marketing_tools_verification_status
      CHECK (verification_status IS NULL OR verification_status IN
        ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'));
  END IF;
END $$;

-- An answer evaluation can say which page answers the question, who judged it
-- (person or agent) and whether a person stands behind it. "unknown" becomes a
-- recordable coverage value so a person can withdraw an earlier judgement
-- without deleting history.
ALTER TABLE public.buyer_question_evaluations
  ADD COLUMN IF NOT EXISTS verification_status text,
  ADD COLUMN IF NOT EXISTS answer_page_id      uuid,
  ADD COLUMN IF NOT EXISTS evaluator_kind      text;
ALTER TABLE public.buyer_question_evaluations DROP CONSTRAINT IF EXISTS buyer_question_evaluations_coverage;
ALTER TABLE public.buyer_question_evaluations ADD CONSTRAINT buyer_question_evaluations_coverage
  CHECK (coverage IN ('unknown', 'unanswered', 'partial', 'adequate', 'needs_review'));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'buyer_question_evaluations_verification_status') THEN
    ALTER TABLE public.buyer_question_evaluations ADD CONSTRAINT buyer_question_evaluations_verification_status
      CHECK (verification_status IS NULL OR verification_status IN
        ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'buyer_question_evaluations_answer_page_fk') THEN
    ALTER TABLE public.buyer_question_evaluations ADD CONSTRAINT buyer_question_evaluations_answer_page_fk
      FOREIGN KEY (client_id, answer_page_id)
      REFERENCES public.website_pages (client_id, id) ON DELETE SET NULL (answer_page_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'buyer_question_evaluations_evaluator_kind') THEN
    ALTER TABLE public.buyer_question_evaluations ADD CONSTRAINT buyer_question_evaluations_evaluator_kind
      CHECK (evaluator_kind IS NULL OR evaluator_kind IN ('admin', 'fmm', 'agent'));
  END IF;
END $$;

-- Same view as Phase 2 with four columns added at the end.
CREATE OR REPLACE VIEW public.buyer_question_current
WITH (security_invoker = true) AS
SELECT
  q.id,
  q.client_id,
  q.question_text,
  q.locale,
  q.intent,
  q.stage_key,
  q.client_stage_text,
  q.topic,
  q.priority,
  q.status,
  q.data_source,
  q.verification_status,
  q.last_verified_at,
  q.record_key,
  q.created_at,
  q.updated_at,
  COALESCE(e.coverage, 'unknown')  AS coverage_state,
  e.answer_score,
  e.rationale                      AS evaluation_rationale,
  e.current_answer,
  e.recommended_answer,
  e.evaluated_at                   AS last_evaluated_at,
  e.method                         AS evaluation_method,
  e.method_version                 AS evaluation_method_version,
  ev.evidence_count,
  ev.strongest_evidence_type,
  ev.last_observed_on,
  e.verification_status            AS evaluation_verification_status,
  e.answer_page_id,
  e.evaluated_by,
  e.evaluator_kind
FROM public.buyer_questions q
LEFT JOIN LATERAL (
  SELECT x.coverage, x.answer_score, x.rationale, x.current_answer, x.recommended_answer,
         x.evaluated_at, x.method, x.method_version,
         x.verification_status, x.answer_page_id, x.evaluated_by, x.evaluator_kind
  FROM public.buyer_question_evaluations x
  WHERE x.client_id = q.client_id AND x.question_id = q.id
  ORDER BY x.evaluated_at DESC, x.created_at DESC, x.id DESC
  LIMIT 1
) e ON true
LEFT JOIN LATERAL (
  SELECT count(*)::integer AS evidence_count,
         CASE min(CASE y.evidence_type WHEN 'heard' THEN 1 WHEN 'searched' THEN 2 ELSE 3 END)
           WHEN 1 THEN 'heard' WHEN 2 THEN 'searched' WHEN 3 THEN 'inferred' END AS strongest_evidence_type,
         max(y.observed_on) AS last_observed_on
  FROM public.buyer_question_evidence y
  WHERE y.client_id = q.client_id AND y.question_id = q.id
) ev ON true;

-- ---------------------------------------------------------------------------
-- 2. New tables
-- ---------------------------------------------------------------------------

-- Staff notes about a page. Kept OUT of website_pages on purpose: client users
-- can read their own website_pages rows, and a staff note is not for them.
CREATE TABLE IF NOT EXISTS public.website_page_notes (
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  page_id    uuid PRIMARY KEY,
  notes      text NOT NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_page_notes_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE,
  CONSTRAINT website_page_notes_text CHECK (length(btrim(notes)) BETWEEN 1 AND 8000)
);
CREATE INDEX IF NOT EXISTS idx_website_page_notes_client ON public.website_page_notes (client_id);

-- Every verification decision, with its evidence and note. Append-only and
-- closed: it is read only through fulfillment_record_history.
CREATE TABLE IF NOT EXISTS public.fulfillment_verifications (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  record_type         text NOT NULL,
  record_id           uuid NOT NULL,
  verification_status text NOT NULL,
  source_url          text,
  note                text,
  actor_id            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_kind          text NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fulfillment_verifications_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale')),
  CONSTRAINT fulfillment_verifications_kind CHECK (actor_kind IN ('admin', 'fmm', 'agent')),
  CONSTRAINT fulfillment_verifications_note CHECK (note IS NULL OR length(note) <= 2000)
);
CREATE INDEX IF NOT EXISTS idx_fulfillment_verifications_record
  ON public.fulfillment_verifications (client_id, record_type, record_id, created_at DESC);
COMMENT ON TABLE public.fulfillment_verifications IS
  'Who set which verification status on which record, with the evidence address and note. Append-only. No role reads it directly.';

REVOKE ALL ON public.website_page_notes, public.fulfillment_verifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.website_page_notes TO authenticated;
ALTER TABLE public.website_page_notes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_verifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Fulfillment staff can read page notes" ON public.website_page_notes;
CREATE POLICY "Fulfillment staff can read page notes" ON public.website_page_notes FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));
-- fulfillment_verifications: no policy. Read through fulfillment_record_history.

-- ---------------------------------------------------------------------------
-- 3. Audit: record the kind of actor; never copy secrets or page bodies
-- ---------------------------------------------------------------------------
-- Same trigger function as Phase 1, with three additions:
--   * actor_kind is stored;
--   * credentials_notes, cost_per_month, affiliate_url (marketing_tools) and
--     full_content (website_pages) are never copied into the log;
--   * the client reference is left empty when the client itself is being
--     deleted, so a cascading delete is not stopped by the log's own key.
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
    COALESCE(public.fulfillment_caller_kind(), CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END),
    v_old,
    v_new
  );
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fulfillment_audit() FROM PUBLIC, anon, authenticated;

-- website_pages, marketing_tools and client_locations existed before
-- Fulfillment and are written by other parts of the app (the page crawler, the
-- tools and locations cards). Their history is kept too, with two differences
-- so that nothing that already works can be slowed down or stopped by it:
--   * a change that only touches crawl bookkeeping is not recorded;
--   * if recording fails for any reason the original write still goes through
--     (a warning is logged instead).
CREATE OR REPLACE FUNCTION public.fulfillment_audit_existing_table()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_hidden text[] := ARRAY['credentials_notes', 'cost_per_month', 'affiliate_url', 'full_content'];
  v_bookkeeping text[] := ARRAY['updated_at', 'last_crawled_at', 'word_count'];
  v_old jsonb;
  v_new jsonb;
  v_client uuid;
BEGIN
  v_old := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) - v_hidden END;
  v_new := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) - v_hidden END;
  IF TG_OP = 'UPDATE' AND (v_old - v_bookkeeping) IS NOT DISTINCT FROM (v_new - v_bookkeeping) THEN
    RETURN NULL;
  END IF;
  v_client := COALESCE((v_new ->> 'client_id')::uuid, (v_old ->> 'client_id')::uuid);
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (
    (SELECT c.id FROM public.clients c WHERE c.id = v_client),
    TG_TABLE_NAME,
    COALESCE((v_new ->> 'id')::uuid, (v_old ->> 'id')::uuid),
    TG_OP,
    auth.uid(),
    COALESCE(public.fulfillment_caller_kind(), CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END),
    v_old,
    v_new
  );
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'fulfillment_audit_existing_table: history not recorded for % (%): %', TG_TABLE_NAME, TG_OP, SQLERRM;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fulfillment_audit_existing_table() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'website_pages', 'website_page_aliases', 'website_page_services', 'website_page_service_areas', 'website_page_notes',
    'keywords', 'keyword_target_pages', 'technical_seo_issues',
    'buyer_question_evidence', 'buyer_question_evaluations', 'buyer_question_pages', 'buyer_question_services',
    'buyer_question_service_areas',
    'authority_entities', 'authority_entity_profiles', 'authority_memberships', 'authority_credentials',
    'business_citations', 'maps_listings', 'media_features', 'authority_projects', 'authority_reviews', 'backlinks',
    'authority_opportunities', 'authority_opportunity_services',
    'client_domains', 'client_domain_accounts', 'client_contacts', 'marketing_tools', 'client_locations'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_audit', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.%I()',
      t || '_audit', t,
      CASE WHEN t IN ('website_pages', 'marketing_tools', 'client_locations') THEN 'fulfillment_audit_existing_table' ELSE 'fulfillment_audit' END);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 4. The verification rule, held by the tables themselves
-- ---------------------------------------------------------------------------
-- When an AGENT changes anything of substance on a record a person verified,
-- the record returns to needs_review. Housekeeping columns do not count, so an
-- agent repeating a save with the same values changes nothing.
CREATE OR REPLACE FUNCTION public.ff_agent_edit_demotes_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  -- updated_at and the verification columns are housekeeping. The two
  -- generated columns are not yet computed in a BEFORE trigger.
  v_skip text[] := ARRAY['updated_at', 'last_verified_at', 'verification_status', 'verified_by',
                         'keyword_normalized', 'normalized_question'];
BEGIN
  -- Nested so the cheap checks come first: most writes stop at the first line.
  IF OLD.verification_status = 'verified' AND NEW.verification_status = 'verified' THEN
    IF public.fulfillment_caller_kind() = 'agent' THEN
      IF (to_jsonb(NEW) - v_skip) IS DISTINCT FROM (to_jsonb(OLD) - v_skip) THEN
        NEW.verification_status := 'needs_review';
        NEW.verified_by := NULL;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ff_agent_edit_demotes_verified() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['keywords', 'technical_seo_issues', 'website_pages', 'buyer_questions',
    'authority_entities', 'authority_entity_profiles', 'authority_memberships', 'authority_credentials',
    'business_citations', 'maps_listings', 'media_features', 'authority_projects', 'authority_reviews', 'backlinks',
    'authority_opportunities', 'client_domains', 'marketing_tools'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_agent_edit_guard', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.ff_agent_edit_demotes_verified()',
      t || '_agent_edit_guard', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Internal helpers (not callable through the API)
-- ---------------------------------------------------------------------------

-- Fails unless the caller may work on this client and at least one of the
-- modules is active (shared records such as pages belong to several modules).
CREATE OR REPLACE FUNCTION public.ff_require_any_module(_client_id uuid, _module_keys text[])
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR _client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM unnest(_module_keys) AS k WHERE public.has_fulfillment_module(_client_id, k)) THEN
    PERFORM public.ff_fail('MODULE_DISABLED', 'This module is not active for the client.');
  END IF;
END $$;

-- Fails unless the caller is a person on the Spearlance team.
CREATE OR REPLACE FUNCTION public.ff_require_person(_what text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF COALESCE(public.fulfillment_caller_kind(), '') NOT IN ('admin', 'fmm') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can ' || _what || '.');
  END IF;
END $$;

-- Optimistic concurrency: refuse when the row changed since the caller read it.
CREATE OR REPLACE FUNCTION public.ff_check_expected(_actual timestamptz, _expected timestamptz)
RETURNS void
LANGUAGE plpgsql
SET search_path = 'public'
AS $$
BEGIN
  IF _expected IS NOT NULL AND _actual IS DISTINCT FROM _expected THEN
    PERFORM public.ff_fail('CONFLICT', 'This record was changed by someone else since you opened it. Reload it and try again.');
  END IF;
END $$;

-- Patch rule for optional text: NULL keeps the stored value, an empty string
-- clears it, anything else replaces it.
CREATE OR REPLACE FUNCTION public.ff_patch_text(_new text, _old text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT CASE WHEN _new IS NULL THEN _old ELSE NULLIF(btrim(_new), '') END;
$$;

-- An evidence address must be a plain http or https URL.
CREATE OR REPLACE FUNCTION public.ff_check_source_url(_url text)
RETURNS void
LANGUAGE plpgsql
SET search_path = 'public'
AS $$
BEGIN
  IF _url IS NOT NULL AND btrim(_url) <> '' AND (_url !~* '^https?://[^[:space:]]+$' OR length(_url) > 2000) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The source address must be a full http or https URL.');
  END IF;
END $$;

-- The fixed list of record types. Everything that needs a table name from a
-- record type gets it here, never from the caller.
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
    -- History only (not verifiable through fulfillment_set_verification):
    ('client_contact',        'client_contacts',           ARRAY['website'],               false, false, true,  ARRAY[]::text[], NULL),
    ('business_info',         'business_info',
       ARRAY['website', 'seo', 'aeo', 'authority', 'ai_visibility', 'local_seo', 'google_ads'],
                                                                                           false, false, true,  ARRAY['client_locations'], 'client_id')
  ) AS x (record_type, table_name, module_keys, verifiable, has_source_url, people_only, child_tables, child_key)
  WHERE x.record_type = _record_type;
$$;

-- Appends one verification decision.
CREATE OR REPLACE FUNCTION public.ff_log_verification(
  _client_id uuid, _record_type text, _record_id uuid, _status text, _source_url text, _note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  INSERT INTO public.fulfillment_verifications (client_id, record_type, record_id, verification_status, source_url, note, actor_id, actor_kind)
  VALUES (_client_id, _record_type, _record_id, _status, NULLIF(btrim(_source_url), ''), NULLIF(btrim(left(_note, 2000)), ''),
          auth.uid(), public.fulfillment_caller_kind());
END $$;

-- Replaces the set of links from one record to others (keyword to pages, page
-- to services, question to pages ...). The table and column names come from
-- the fixed list below, never from the caller.
--   A person: the set becomes exactly _child_ids, and every link is verified.
--   An agent: missing links are added as proposals. Nothing is removed and no
--   verified link is touched; what was left in place is returned.
CREATE OR REPLACE FUNCTION public.ff_replace_links(
  _kind text, _client_id uuid, _parent_id uuid, _child_ids uuid[], _data_source text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_table text; v_parent text; v_child text;
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(_child_ids) AS x WHERE x IS NOT NULL);
  v_not_removed jsonb := '[]'::jsonb;
  v_links jsonb;
BEGIN
  CASE _kind
    WHEN 'keyword_pages'          THEN v_table := 'keyword_target_pages';         v_parent := 'keyword_id';  v_child := 'page_id';
    WHEN 'page_services'          THEN v_table := 'website_page_services';        v_parent := 'page_id';     v_child := 'service_id';
    WHEN 'page_service_areas'     THEN v_table := 'website_page_service_areas';   v_parent := 'page_id';     v_child := 'service_area_id';
    WHEN 'question_pages'         THEN v_table := 'buyer_question_pages';         v_parent := 'question_id'; v_child := 'page_id';
    WHEN 'question_services'      THEN v_table := 'buyer_question_services';      v_parent := 'question_id'; v_child := 'service_id';
    WHEN 'question_service_areas' THEN v_table := 'buyer_question_service_areas'; v_parent := 'question_id'; v_child := 'service_area_id';
    ELSE RAISE EXCEPTION 'ff_replace_links: unknown kind %', _kind;
  END CASE;
  IF cardinality(v_ids) > 50 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A record can be linked to at most 50 others of one kind.');
  END IF;

  IF v_person THEN
    EXECUTE format('DELETE FROM public.%1$I WHERE client_id = $1 AND %2$I = $2 AND NOT (%3$I = ANY ($3))', v_table, v_parent, v_child)
      USING _client_id, _parent_id, v_ids;
    EXECUTE format(
      'INSERT INTO public.%1$I AS l (client_id, %2$I, %3$I, relation_state, data_source, created_by)
       SELECT $1, $2, x, ''verified'', $4, $5 FROM unnest($3) AS x
       ON CONFLICT (%2$I, %3$I) DO UPDATE SET relation_state = ''verified'' WHERE l.relation_state <> ''verified''',
      v_table, v_parent, v_child)
      USING _client_id, _parent_id, v_ids, _data_source, auth.uid();
    IF _kind = 'keyword_pages' THEN
      UPDATE public.keyword_target_pages SET verified_by = auth.uid(), last_verified_at = now()
       WHERE client_id = _client_id AND keyword_id = _parent_id AND relation_state = 'verified' AND verified_by IS NULL;
    END IF;
  ELSE
    EXECUTE format('SELECT COALESCE(jsonb_agg(%3$I ORDER BY %3$I), ''[]''::jsonb) FROM public.%1$I WHERE client_id = $1 AND %2$I = $2 AND NOT (%3$I = ANY ($3))',
      v_table, v_parent, v_child)
      INTO v_not_removed USING _client_id, _parent_id, v_ids;
    EXECUTE format(
      'INSERT INTO public.%1$I (client_id, %2$I, %3$I, relation_state, data_source, created_by)
       SELECT $1, $2, x, ''proposed'', $4, $5 FROM unnest($3) AS x
       ON CONFLICT (%2$I, %3$I) DO NOTHING',
      v_table, v_parent, v_child)
      USING _client_id, _parent_id, v_ids, _data_source, auth.uid();
  END IF;

  EXECUTE format(
    'SELECT COALESCE(jsonb_agg(jsonb_build_object(%3$L, %3$I, ''relation_state'', relation_state) ORDER BY created_at, %3$I), ''[]''::jsonb)
       FROM public.%1$I WHERE client_id = $1 AND %2$I = $2',
    v_table, v_parent, v_child)
    INTO v_links USING _client_id, _parent_id;
  RETURN jsonb_build_object('links', v_links, 'not_removed', v_not_removed);
END $$;

REVOKE ALL ON FUNCTION public.ff_require_any_module(uuid, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_require_person(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_check_expected(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_patch_text(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_check_source_url(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_record_type_info(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_log_verification(uuid, text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_replace_links(text, uuid, uuid, uuid[], text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Website pages
-- ---------------------------------------------------------------------------
-- Creates a page, or edits one. With _page_id the page is edited by id and its
-- address can be corrected; the old address is kept as an alias. Without
-- _page_id the address is the identity: the same address again updates the
-- same page, so the call is safe to repeat.
-- Shared record: allowed while the client's Website, SEO or AEO module is
-- active (the same rule that governs reading pages through the API).
CREATE OR REPLACE FUNCTION public.fulfillment_save_website_page(
  _client_id uuid, _url text DEFAULT NULL, _page_id uuid DEFAULT NULL,
  _page_type text DEFAULT NULL, _page_title text DEFAULT NULL, _h1 text DEFAULT NULL,
  _content_status text DEFAULT NULL, _index_status text DEFAULT NULL, _canonical_url text DEFAULT NULL,
  _content_topic text DEFAULT NULL, _notes text DEFAULT NULL,
  _service_ids uuid[] DEFAULT NULL, _service_area_ids uuid[] DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.website_pages;
  v_url text;
  v_path text;
  v_canonical text;
  v_ver text;
  v_kind text := public.fulfillment_caller_kind();
  v_created boolean := false;
  v_services jsonb;
  v_areas jsonb;
  v_notes text;
BEGIN
  PERFORM public.ff_require_any_module(_client_id, ARRAY['website', 'seo', 'aeo']);
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF _url IS NOT NULL THEN
    v_url := public.normalize_page_url(_url);
    IF v_url IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The page address must be a full http or https URL.');
    END IF;
    v_path := regexp_replace(v_url, '^https?://[^/?#]+', '');
  END IF;
  IF _canonical_url IS NOT NULL AND btrim(_canonical_url) <> '' THEN
    v_canonical := public.normalize_page_url(_canonical_url);
    IF v_canonical IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The canonical address must be a full http or https URL.');
    END IF;
  END IF;
  IF NULLIF(btrim(_page_type), '') IS NOT NULL AND btrim(_page_type) NOT IN
     ('home', 'service', 'location', 'blog', 'faq', 'about', 'contact', 'legal', 'landing', 'case_study', 'pillar', 'other') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown page type.');
  END IF;
  IF NULLIF(btrim(_content_status), '') IS NOT NULL AND btrim(_content_status) NOT IN
     ('planned', 'draft', 'published', 'needs_update', 'archived') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown content status.');
  END IF;
  IF NULLIF(btrim(_index_status), '') IS NOT NULL AND btrim(_index_status) NOT IN ('indexed', 'not_indexed', 'blocked', 'unknown') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown index status.');
  END IF;
  IF length(COALESCE(_page_title, '')) > 500 OR length(COALESCE(_h1, '')) > 500 OR length(COALESCE(_content_topic, '')) > 500
     OR length(COALESCE(_notes, '')) > 8000 OR length(COALESCE(_data_source, '')) > 120 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  BEGIN
    IF _page_id IS NOT NULL THEN
      SELECT * INTO p FROM public.website_pages WHERE id = _page_id AND client_id = _client_id FOR UPDATE;
      IF p.id IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The page was not found for this client.');
      END IF;
    ELSE
      IF v_url IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'A new page needs its address.');
      END IF;
      SELECT * INTO p FROM public.website_pages WHERE client_id = _client_id AND url = v_url FOR UPDATE;
      IF p.id IS NULL THEN
        -- A row left by the older crawler: same path, no canonical address yet.
        SELECT * INTO p FROM public.website_pages
         WHERE client_id = _client_id AND url IS NULL AND page_path IN (v_path, v_url)
         ORDER BY created_at LIMIT 1 FOR UPDATE;
      END IF;
    END IF;

    IF p.id IS NOT NULL THEN
      PERFORM public.ff_check_expected(p.updated_at, _expected_updated_at);
    END IF;

    -- The address is new for this page: it must not belong to another page,
    -- as its address or as one of its recorded old addresses.
    IF v_url IS NOT NULL AND (p.id IS NULL OR p.url IS DISTINCT FROM v_url) THEN
      IF EXISTS (SELECT 1 FROM public.website_pages o
                  WHERE o.client_id = _client_id AND o.url = v_url AND (p.id IS NULL OR o.id <> p.id)) THEN
        PERFORM public.ff_fail('CONFLICT', 'Another page of this client already has this address.');
      END IF;
      IF EXISTS (SELECT 1 FROM public.website_page_aliases a
                  WHERE a.client_id = _client_id AND a.alias_url = v_url AND (p.id IS NULL OR a.page_id <> p.id)) THEN
        PERFORM public.ff_fail('CONFLICT', 'This address is recorded as an old address of another page of this client.');
      END IF;
    END IF;

    IF p.id IS NULL THEN
      INSERT INTO public.website_pages (client_id, page_path, url, page_title, h1, page_type, content_status, index_status,
        canonical_url, content_topic, discovery_method, data_source, source_url, first_discovered_on,
        verification_status, last_verified_at, verified_by)
      VALUES (_client_id,
        CASE WHEN EXISTS (SELECT 1 FROM public.website_pages o WHERE o.client_id = _client_id AND o.page_path = v_path)
             THEN v_url ELSE v_path END,
        v_url, NULLIF(btrim(_page_title), ''), NULLIF(btrim(_h1), ''), NULLIF(btrim(_page_type), ''),
        NULLIF(btrim(_content_status), ''), NULLIF(btrim(_index_status), ''), v_canonical, NULLIF(btrim(_content_topic), ''),
        CASE WHEN v_kind = 'agent' THEN 'agent' ELSE 'manual' END, NULLIF(btrim(_data_source), ''), NULLIF(btrim(_source_url), ''),
        CURRENT_DATE, COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END,
        CASE WHEN v_ver = 'verified' THEN auth.uid() END)
      RETURNING * INTO p;
      v_created := true;
    ELSE
      IF v_url IS NOT NULL AND p.url IS DISTINCT FROM v_url THEN
        -- Going back to an address this page used before: it stops being an alias.
        DELETE FROM public.website_page_aliases WHERE client_id = _client_id AND page_id = p.id AND alias_url = v_url;
        IF p.url IS NOT NULL THEN
          INSERT INTO public.website_page_aliases (client_id, page_id, alias_url, reason, data_source)
          VALUES (_client_id, p.id, p.url, 'previous_url', COALESCE(NULLIF(btrim(_data_source), ''), 'manual_edit'))
          ON CONFLICT (client_id, alias_url) DO NOTHING;
        END IF;
      END IF;
      UPDATE public.website_pages SET
        url                 = COALESCE(v_url, url),
        -- Keep the older path key in step with the address when it is free.
        page_path           = CASE
                                WHEN v_url IS NULL OR v_url IS NOT DISTINCT FROM p.url THEN page_path
                                WHEN EXISTS (SELECT 1 FROM public.website_pages o
                                              WHERE o.client_id = _client_id AND o.page_path = v_path AND o.id <> p.id) THEN page_path
                                ELSE v_path END,
        page_title          = public.ff_patch_text(_page_title, page_title),
        h1                  = public.ff_patch_text(_h1, h1),
        page_type           = public.ff_patch_text(_page_type, page_type),
        content_status      = public.ff_patch_text(_content_status, content_status),
        index_status        = public.ff_patch_text(_index_status, index_status),
        canonical_url       = CASE WHEN _canonical_url IS NULL THEN canonical_url ELSE v_canonical END,
        content_topic       = public.ff_patch_text(_content_topic, content_topic),
        data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
        source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END,
        updated_at          = now()
      WHERE id = p.id
      RETURNING * INTO p;
    END IF;

    IF _notes IS NOT NULL THEN
      IF btrim(_notes) = '' THEN
        DELETE FROM public.website_page_notes WHERE page_id = p.id;
      ELSE
        INSERT INTO public.website_page_notes AS n (client_id, page_id, notes, updated_by)
        VALUES (_client_id, p.id, btrim(_notes), auth.uid())
        ON CONFLICT (page_id) DO UPDATE SET notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_at = now()
          WHERE n.notes IS DISTINCT FROM EXCLUDED.notes;
      END IF;
    END IF;
    IF _service_ids IS NOT NULL THEN
      v_services := public.ff_replace_links('page_services', _client_id, p.id, _service_ids, NULLIF(btrim(_data_source), ''));
    END IF;
    IF _service_area_ids IS NOT NULL THEN
      v_areas := public.ff_replace_links('page_service_areas', _client_id, p.id, _service_area_ids, NULLIF(btrim(_data_source), ''));
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A linked service or service area was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The page is not valid (address, type, content state and index state are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'Another page of this client already has this address.');
    WHEN raise_exception THEN
      -- Our own refusals pass through; anything else here is the older domain
      -- check on website_pages (editor addresses, or no website set for the client).
      IF SQLERRM LIKE 'FF|%' THEN RAISE; END IF;
      PERFORM public.ff_fail('INVALID_INPUT', 'This address cannot be stored as a page of this client (it is an editor or platform address, or the client has no website address on record).');
  END;

  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'website_page', p.id, v_ver, _source_url, NULL);
  END IF;
  SELECT n.notes INTO v_notes FROM public.website_page_notes n WHERE n.page_id = p.id;

  RETURN jsonb_build_object(
    'page', to_jsonb(p) - 'full_content', 'created', v_created, 'notes', v_notes,
    'services', COALESCE(v_services -> 'links', (SELECT COALESCE(jsonb_agg(jsonb_build_object('service_id', service_id, 'relation_state', relation_state)), '[]'::jsonb)
                                                  FROM public.website_page_services WHERE page_id = p.id)),
    'service_areas', COALESCE(v_areas -> 'links', (SELECT COALESCE(jsonb_agg(jsonb_build_object('service_area_id', service_area_id, 'relation_state', relation_state)), '[]'::jsonb)
                                                    FROM public.website_page_service_areas WHERE page_id = p.id)),
    'links_not_removed', jsonb_build_object(
      'service_ids', COALESCE(v_services -> 'not_removed', '[]'::jsonb),
      'service_area_ids', COALESCE(v_areas -> 'not_removed', '[]'::jsonb)));
END $$;

-- ---------------------------------------------------------------------------
-- 7. Keywords
-- ---------------------------------------------------------------------------
-- Edits a keyword by id. The text and the search context (engine, device,
-- locale, market) can be corrected; a correction that would make it identical
-- to another keyword of the client is refused.
CREATE OR REPLACE FUNCTION public.fulfillment_update_keyword(
  _client_id uuid, _keyword_id uuid,
  _keyword text DEFAULT NULL, _search_engine text DEFAULT NULL, _device text DEFAULT NULL, _locale text DEFAULT NULL,
  _target_market text DEFAULT NULL, _keyword_intent text DEFAULT NULL, _status text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  k public.keywords;
  v_ver text;
  v_keyword text; v_norm text; v_engine text; v_device text; v_locale text; v_market text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'seo');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);

  SELECT * INTO k FROM public.keywords WHERE id = _keyword_id AND client_id = _client_id FOR UPDATE;
  IF k.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The keyword was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(k.updated_at, _expected_updated_at);

  v_keyword := COALESCE(NULLIF(btrim(_keyword), ''), k.keyword);
  v_norm    := lower(regexp_replace(btrim(v_keyword), '\s+', ' ', 'g'));
  v_engine  := COALESCE(_search_engine, k.search_engine);
  v_device  := COALESCE(_device, k.device);
  v_locale  := COALESCE(_locale, k.locale);
  v_market  := lower(btrim(COALESCE(_target_market, k.target_market)));

  IF EXISTS (SELECT 1 FROM public.keywords o
              WHERE o.client_id = _client_id AND o.id <> k.id AND o.keyword_normalized = v_norm
                AND o.search_engine = v_engine AND o.locale = v_locale AND o.target_market = v_market AND o.device = v_device) THEN
    PERFORM public.ff_fail('CONFLICT', 'This client already has that keyword in the same search context.');
  END IF;

  BEGIN
    UPDATE public.keywords SET
      keyword             = v_keyword,
      search_engine       = v_engine,
      device              = v_device,
      locale              = v_locale,
      target_market       = v_market,
      keyword_intent      = COALESCE(_keyword_intent, keyword_intent),
      status              = COALESCE(_status, status),
      data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
      source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
      verification_status = COALESCE(v_ver, verification_status),
      last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
      verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
    WHERE id = k.id
    RETURNING * INTO k;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The keyword is not valid (text, search engine, device, intent and status are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has that keyword in the same search context.');
  END;

  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'keyword', k.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('keyword', to_jsonb(k),
    'target_pages', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'page_id', page_id, 'relation_state', relation_state))
                                FROM public.keyword_target_pages WHERE keyword_id = k.id), '[]'::jsonb));
END $$;

-- Sets which pages should rank for a keyword. A person replaces the set and
-- the links are verified. An agent can only add proposals: nothing is removed
-- and verified links stay as they are.
CREATE OR REPLACE FUNCTION public.fulfillment_set_keyword_target_pages(
  _client_id uuid, _keyword_id uuid, _page_ids uuid[], _data_source text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  k public.keywords;
  v jsonb;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'seo');
  IF _page_ids IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give the list of target pages (an empty list removes them all).');
  END IF;
  SELECT * INTO k FROM public.keywords WHERE id = _keyword_id AND client_id = _client_id FOR UPDATE;
  IF k.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The keyword was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(k.updated_at, _expected_updated_at);
  IF cardinality(_page_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A keyword can have at most 20 target pages.');
  END IF;
  BEGIN
    v := public.ff_replace_links('keyword_pages', _client_id, k.id, _page_ids, NULLIF(btrim(_data_source), ''));
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A target page was not found for this client.');
  END;
  RETURN jsonb_build_object('keyword_id', k.id,
    'target_pages', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'page_id', page_id, 'relation_state', relation_state) ORDER BY created_at, page_id)
                                FROM public.keyword_target_pages WHERE keyword_id = k.id), '[]'::jsonb),
    'not_removed_page_ids', v -> 'not_removed');
END $$;

-- ---------------------------------------------------------------------------
-- 8. Buyer questions and answer coverage
-- ---------------------------------------------------------------------------
-- Creates a buyer question, or edits one. With _question_id the wording can be
-- corrected. Without it, the wording (per locale and intent) is the identity,
-- so the same question again updates the same row. _evidence_type adds one
-- evidence record (how we know the question is asked); evidence is never
-- overwritten. Archive with _status => 'archived'.
CREATE OR REPLACE FUNCTION public.fulfillment_save_buyer_question(
  _client_id uuid, _question_text text DEFAULT NULL, _question_id uuid DEFAULT NULL,
  _stage_key text DEFAULT NULL, _intent text DEFAULT NULL, _topic text DEFAULT NULL, _priority text DEFAULT NULL,
  _status text DEFAULT NULL, _locale text DEFAULT NULL, _client_stage_text text DEFAULT NULL,
  _evidence_type text DEFAULT NULL, _evidence_note text DEFAULT NULL, _evidence_source_url text DEFAULT NULL,
  _service_ids uuid[] DEFAULT NULL, _service_area_ids uuid[] DEFAULT NULL, _page_ids uuid[] DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  q public.buyer_questions;
  v_ver text;
  v_text text; v_norm text; v_locale text; v_intent text; v_stage text;
  v_created boolean := false;
  v_evidence_added boolean := false;
  v_pages jsonb; v_services jsonb; v_areas jsonb;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'aeo');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  PERFORM public.ff_check_source_url(_evidence_source_url);
  IF _evidence_type IS NOT NULL AND _evidence_type NOT IN ('heard', 'searched', 'inferred') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Evidence type must be heard, searched or inferred.');
  END IF;
  IF length(COALESCE(_question_text, '')) > 1000 OR length(COALESCE(_topic, '')) > 200 OR length(COALESCE(_client_stage_text, '')) > 200
     OR length(COALESCE(_evidence_note, '')) > 2000 OR length(COALESCE(_data_source, '')) > 120 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  BEGIN
    IF _question_id IS NOT NULL THEN
      SELECT * INTO q FROM public.buyer_questions WHERE id = _question_id AND client_id = _client_id FOR UPDATE;
      IF q.id IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The question was not found for this client.');
      END IF;
    ELSIF NULLIF(btrim(_question_text), '') IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A new question needs its wording.');
    END IF;

    v_text   := COALESCE(NULLIF(btrim(_question_text), ''), q.question_text);
    v_norm   := lower(regexp_replace(btrim(v_text), '\s+', ' ', 'g'));
    v_locale := COALESCE(NULLIF(btrim(_locale), ''), q.locale, 'en-US');
    v_intent := public.ff_patch_text(_intent, q.intent);

    IF q.id IS NULL THEN
      SELECT * INTO q FROM public.buyer_questions
       WHERE client_id = _client_id AND normalized_question = v_norm AND locale = v_locale AND COALESCE(intent, '') = COALESCE(v_intent, '')
       FOR UPDATE;
    ELSIF EXISTS (SELECT 1 FROM public.buyer_questions o
                   WHERE o.client_id = _client_id AND o.id <> q.id AND o.normalized_question = v_norm
                     AND o.locale = v_locale AND COALESCE(o.intent, '') = COALESCE(v_intent, '')) THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has that question (same wording, locale and intent).');
    END IF;

    v_stage := public.ff_patch_text(_stage_key, q.stage_key);
    IF v_stage IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.buyer_journey_stages s WHERE s.key = v_stage) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Unknown stage. Use one of the five fixed buyer journey stages.');
    END IF;

    IF q.id IS NOT NULL THEN
      PERFORM public.ff_check_expected(q.updated_at, _expected_updated_at);
      UPDATE public.buyer_questions SET
        question_text       = v_text,
        locale              = v_locale,
        intent              = v_intent,
        stage_key           = v_stage,
        client_stage_text   = public.ff_patch_text(_client_stage_text, client_stage_text),
        topic               = public.ff_patch_text(_topic, topic),
        priority            = public.ff_patch_text(_priority, priority),
        status              = COALESCE(NULLIF(btrim(_status), ''), status),
        data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
        source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
      WHERE id = q.id
      RETURNING * INTO q;
    ELSE
      INSERT INTO public.buyer_questions (client_id, question_text, locale, intent, stage_key, client_stage_text, topic, priority,
        status, data_source, source_url, first_discovered_on, verification_status, last_verified_at, verified_by, created_by)
      VALUES (_client_id, v_text, v_locale, v_intent, v_stage, NULLIF(btrim(_client_stage_text), ''), NULLIF(btrim(_topic), ''),
        NULLIF(btrim(_priority), ''), COALESCE(NULLIF(btrim(_status), ''), 'active'), NULLIF(btrim(_data_source), ''),
        NULLIF(btrim(_source_url), ''), CURRENT_DATE, COALESCE(v_ver, 'needs_review'),
        CASE WHEN v_ver = 'verified' THEN now() END, CASE WHEN v_ver = 'verified' THEN auth.uid() END, auth.uid())
      RETURNING * INTO q;
      v_created := true;
    END IF;

    -- Evidence is a dated fact: added, never replaced. The same fact from the
    -- same account on the same day is not added twice, so a retry is safe.
    IF _evidence_type IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.buyer_question_evidence e
          WHERE e.client_id = _client_id AND e.question_id = q.id AND e.evidence_type = _evidence_type
            AND e.observed_on = CURRENT_DATE AND e.created_by IS NOT DISTINCT FROM auth.uid()
            AND e.source_description IS NOT DISTINCT FROM NULLIF(btrim(_evidence_note), '')
            AND e.source_url IS NOT DISTINCT FROM NULLIF(btrim(_evidence_source_url), '')) THEN
      INSERT INTO public.buyer_question_evidence (client_id, question_id, evidence_type, original_wording, source_description,
        source_url, observed_on, data_source, created_by)
      VALUES (_client_id, q.id, _evidence_type, q.question_text, NULLIF(btrim(_evidence_note), ''),
        NULLIF(btrim(_evidence_source_url), ''), CURRENT_DATE, NULLIF(btrim(_data_source), ''), auth.uid());
      v_evidence_added := true;
    END IF;

    IF _page_ids IS NOT NULL THEN
      v_pages := public.ff_replace_links('question_pages', _client_id, q.id, _page_ids, NULLIF(btrim(_data_source), ''));
    END IF;
    IF _service_ids IS NOT NULL THEN
      v_services := public.ff_replace_links('question_services', _client_id, q.id, _service_ids, NULLIF(btrim(_data_source), ''));
    END IF;
    IF _service_area_ids IS NOT NULL THEN
      v_areas := public.ff_replace_links('question_service_areas', _client_id, q.id, _service_area_ids, NULLIF(btrim(_data_source), ''));
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A linked page, service or service area was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The question is not valid (wording, intent, priority and status are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has that question (same wording, locale and intent).');
  END;

  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'buyer_question', q.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('question', to_jsonb(q), 'created', v_created, 'evidence_added', v_evidence_added,
    'pages', COALESCE(v_pages -> 'links', (SELECT COALESCE(jsonb_agg(jsonb_build_object('page_id', page_id, 'relation_state', relation_state, 'relation_type', relation_type)), '[]'::jsonb)
                                            FROM public.buyer_question_pages WHERE question_id = q.id)),
    'services', COALESCE(v_services -> 'links', (SELECT COALESCE(jsonb_agg(jsonb_build_object('service_id', service_id, 'relation_state', relation_state)), '[]'::jsonb)
                                                  FROM public.buyer_question_services WHERE question_id = q.id)),
    'service_areas', COALESCE(v_areas -> 'links', (SELECT COALESCE(jsonb_agg(jsonb_build_object('service_area_id', service_area_id, 'relation_state', relation_state)), '[]'::jsonb)
                                                    FROM public.buyer_question_service_areas WHERE question_id = q.id)),
    'links_not_removed', jsonb_build_object(
      'page_ids', COALESCE(v_pages -> 'not_removed', '[]'::jsonb),
      'service_ids', COALESCE(v_services -> 'not_removed', '[]'::jsonb),
      'service_area_ids', COALESCE(v_areas -> 'not_removed', '[]'::jsonb)));
END $$;

-- Records how well a question is answered today. Adds an evaluation; earlier
-- evaluations are kept. An agent's evaluation is stored as needs_review. A
-- person can mark theirs verified; for "partial" or "adequate" that needs the
-- page that answers the question, and the page is then linked as verified.
CREATE OR REPLACE FUNCTION public.fulfillment_set_answer_coverage(
  _client_id uuid, _question_id uuid, _coverage text,
  _answer_score integer DEFAULT NULL, _rationale text DEFAULT NULL, _current_answer text DEFAULT NULL,
  _recommended_answer text DEFAULT NULL, _answer_page_id uuid DEFAULT NULL, _verified boolean DEFAULT false,
  _method text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  q public.buyer_questions;
  e public.buyer_question_evaluations;
  l public.buyer_question_evaluations;
  v_kind text := public.fulfillment_caller_kind();
  v_person boolean;
  v_status text;
  v_method text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'aeo');
  v_person := COALESCE(v_kind, '') IN ('admin', 'fmm');
  IF _coverage IS NULL OR _coverage NOT IN ('unknown', 'unanswered', 'partial', 'adequate', 'needs_review') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Coverage must be unknown, unanswered, partial, adequate or needs_review.');
  END IF;
  IF _answer_score IS NOT NULL AND _answer_score NOT BETWEEN 0 AND 4 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The answer score runs from 0 to 4.');
  END IF;
  IF COALESCE(_verified, false) AND NOT v_person THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can mark an evaluation verified.');
  END IF;
  IF COALESCE(_verified, false) AND _coverage IN ('partial', 'adequate') AND _answer_page_id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'To verify that a question is answered, give the page that answers it.');
  END IF;
  IF length(COALESCE(_rationale, '')) > 4000 OR length(COALESCE(_current_answer, '')) > 8000
     OR length(COALESCE(_recommended_answer, '')) > 8000 OR length(COALESCE(_method, '')) > 120 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  SELECT * INTO q FROM public.buyer_questions WHERE id = _question_id AND client_id = _client_id FOR UPDATE;
  IF q.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The question was not found for this client.');
  END IF;

  v_status := CASE WHEN COALESCE(_verified, false) THEN 'verified' ELSE 'needs_review' END;
  v_method := COALESCE(NULLIF(btrim(_method), ''), CASE WHEN v_person THEN 'manual_review' ELSE 'agent_review' END);

  -- The same judgement from the same account twice in a row is one fact.
  SELECT * INTO l FROM public.buyer_question_evaluations x
   WHERE x.client_id = _client_id AND x.question_id = q.id
   ORDER BY x.evaluated_at DESC, x.created_at DESC, x.id DESC LIMIT 1;
  IF l.id IS NOT NULL AND l.evaluated_by IS NOT DISTINCT FROM auth.uid() AND l.coverage = _coverage
     AND l.answer_score IS NOT DISTINCT FROM _answer_score::smallint
     AND l.rationale IS NOT DISTINCT FROM NULLIF(btrim(_rationale), '')
     AND l.current_answer IS NOT DISTINCT FROM NULLIF(btrim(_current_answer), '')
     AND l.recommended_answer IS NOT DISTINCT FROM NULLIF(btrim(_recommended_answer), '')
     AND l.answer_page_id IS NOT DISTINCT FROM _answer_page_id
     AND l.verification_status IS NOT DISTINCT FROM v_status THEN
    RETURN jsonb_build_object('evaluation', to_jsonb(l), 'duplicate', true, 'coverage_state', l.coverage);
  END IF;

  BEGIN
    INSERT INTO public.buyer_question_evaluations (client_id, question_id, coverage, answer_score, rationale, current_answer,
      recommended_answer, method, evaluated_by, verification_status, answer_page_id, evaluator_kind, evaluated_at, created_at)
    -- The wall clock, not the transaction start: two evaluations written in one
    -- transaction must still sort in the order they were made.
    VALUES (_client_id, q.id, _coverage, _answer_score, NULLIF(btrim(_rationale), ''), NULLIF(btrim(_current_answer), ''),
      NULLIF(btrim(_recommended_answer), ''), v_method, auth.uid(), v_status, _answer_page_id, v_kind, clock_timestamp(), clock_timestamp())
    RETURNING * INTO e;

    IF _answer_page_id IS NOT NULL AND _coverage IN ('partial', 'adequate') THEN
      IF v_person AND COALESCE(_verified, false) THEN
        INSERT INTO public.buyer_question_pages AS bp (client_id, question_id, page_id, relation_type, relation_state, data_source, created_by)
        VALUES (_client_id, q.id, _answer_page_id, CASE _coverage WHEN 'adequate' THEN 'answers' ELSE 'partially_answers' END,
                'verified', v_method, auth.uid())
        ON CONFLICT (question_id, page_id) DO UPDATE SET relation_type = EXCLUDED.relation_type, relation_state = 'verified';
      ELSE
        INSERT INTO public.buyer_question_pages (client_id, question_id, page_id, relation_type, relation_state, data_source, created_by)
        VALUES (_client_id, q.id, _answer_page_id, 'candidate', 'proposed', v_method, auth.uid())
        ON CONFLICT (question_id, page_id) DO NOTHING;
      END IF;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The answering page was not found for this client.');
    WHEN check_violation OR not_null_violation OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The evaluation is not valid (coverage and a score from 0 to 4 are checked).');
  END;
  RETURN jsonb_build_object('evaluation', to_jsonb(e), 'duplicate', false, 'coverage_state', e.coverage);
END $$;

-- ---------------------------------------------------------------------------
-- 9. Business and expert entities, profiles, opportunities
-- ---------------------------------------------------------------------------
-- Edits an entity by id (its name can be corrected). A client has one primary
-- business: a person who makes another business primary moves the mark; an
-- agent is refused while a different primary exists. Archive with
-- _status => 'retired' (or 'former' for someone who has left).
CREATE OR REPLACE FUNCTION public.fulfillment_update_authority_entity(
  _client_id uuid, _entity_id uuid,
  _name text DEFAULT NULL, _role_title text DEFAULT NULL, _description text DEFAULT NULL,
  _status text DEFAULT NULL, _is_primary boolean DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  e public.authority_entities;
  v_ver text;
  v_name text;
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF length(COALESCE(_role_title, '')) > 200 OR length(COALESCE(_description, '')) > 4000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  SELECT * INTO e FROM public.authority_entities WHERE id = _entity_id AND client_id = _client_id FOR UPDATE;
  IF e.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The entity was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(e.updated_at, _expected_updated_at);

  v_name := COALESCE(NULLIF(btrim(_name), ''), e.name);
  IF EXISTS (SELECT 1 FROM public.authority_entities o
              WHERE o.client_id = _client_id AND o.id <> e.id AND o.entity_type = e.entity_type
                AND lower(btrim(o.name)) = lower(btrim(v_name))) THEN
    PERFORM public.ff_fail('CONFLICT', 'This client already has an entity of that type with that name.');
  END IF;

  IF COALESCE(_is_primary, false) AND e.entity_type = 'business' AND NOT e.is_primary
     AND EXISTS (SELECT 1 FROM public.authority_entities o
                  WHERE o.client_id = _client_id AND o.id <> e.id AND o.entity_type = 'business' AND o.is_primary) THEN
    IF NOT v_person THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has a primary business entity. Only a person can change which one is primary.');
    END IF;
    UPDATE public.authority_entities SET is_primary = false
     WHERE client_id = _client_id AND id <> e.id AND entity_type = 'business' AND is_primary;
  END IF;

  BEGIN
    UPDATE public.authority_entities SET
      name                = v_name,
      role_title          = public.ff_patch_text(_role_title, role_title),
      description         = public.ff_patch_text(_description, description),
      status              = COALESCE(_status, status),
      is_primary          = COALESCE(_is_primary, is_primary),
      data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
      source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
      verification_status = COALESCE(v_ver, verification_status),
      last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
      verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
    WHERE id = e.id
    RETURNING * INTO e;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The entity is not valid (name and status are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has an entity of that type with that name, or another primary business.');
  END;

  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'authority_entity', e.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('entity', to_jsonb(e));
END $$;

-- Edits a public profile by id (its address can be corrected).
CREATE OR REPLACE FUNCTION public.fulfillment_update_authority_profile(
  _client_id uuid, _profile_id uuid,
  _platform_name text DEFAULT NULL, _profile_url text DEFAULT NULL, _profile_type text DEFAULT NULL,
  _sameas_eligibility text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.authority_entity_profiles;
  v_ver text;
  v_url text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF length(COALESCE(_platform_name, '')) > 120 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  SELECT * INTO p FROM public.authority_entity_profiles WHERE id = _profile_id AND client_id = _client_id FOR UPDATE;
  IF p.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The profile was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(p.updated_at, _expected_updated_at);

  v_url := p.profile_url;
  IF _profile_url IS NOT NULL THEN
    v_url := public.normalize_page_url(_profile_url);
    IF v_url IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The profile address must be a full http or https URL.');
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.authority_entity_profiles o
              WHERE o.client_id = _client_id AND o.id <> p.id AND o.entity_id = p.entity_id AND o.profile_url = v_url) THEN
    PERFORM public.ff_fail('CONFLICT', 'This entity already has a profile with that address.');
  END IF;

  BEGIN
    UPDATE public.authority_entity_profiles SET
      platform_name       = COALESCE(NULLIF(btrim(_platform_name), ''), platform_name),
      profile_url         = v_url,
      profile_type        = COALESCE(_profile_type, profile_type),
      sameas_eligibility  = COALESCE(_sameas_eligibility, sameas_eligibility),
      data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
      source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
      verification_status = COALESCE(v_ver, verification_status),
      last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
      verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
    WHERE id = p.id
    RETURNING * INTO p;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The profile is not valid (platform, type and same-as value are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This entity already has a profile with that address.');
  END;

  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'authority_profile', p.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('profile', to_jsonb(p));
END $$;

-- Edits an opportunity by id. The existing rule holds: an agent cannot approve
-- an opportunity or mark it won. A title that would duplicate another open
-- opportunity of the same type is refused. Archive with
-- _opportunity_stage => 'dismissed'.
CREATE OR REPLACE FUNCTION public.fulfillment_update_authority_opportunity(
  _client_id uuid, _opportunity_id uuid,
  _title text DEFAULT NULL, _opportunity_type text DEFAULT NULL, _opportunity_target text DEFAULT NULL,
  _organization text DEFAULT NULL, _opportunity_rationale text DEFAULT NULL,
  _opportunity_deadline date DEFAULT NULL, _clear_deadline boolean DEFAULT false,
  _opportunity_stage text DEFAULT NULL, _entity_id uuid DEFAULT NULL, _clear_entity boolean DEFAULT false,
  _service_ids uuid[] DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  o public.authority_opportunities;
  v_agent boolean := public.fulfillment_caller_kind() = 'agent';
  v_title text; v_type text; v_target text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF v_agent AND _opportunity_stage IN ('approved', 'won') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can approve an opportunity or mark it won.');
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF _service_ids IS NOT NULL AND cardinality(_service_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity can be linked to at most 20 services.');
  END IF;
  IF length(COALESCE(_organization, '')) > 200 OR length(COALESCE(_opportunity_rationale, '')) > 4000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  SELECT * INTO o FROM public.authority_opportunities WHERE id = _opportunity_id AND client_id = _client_id FOR UPDATE;
  IF o.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(o.updated_at, _expected_updated_at);

  v_target := o.opportunity_target;
  IF _opportunity_target IS NOT NULL THEN
    IF btrim(_opportunity_target) = '' THEN
      v_target := NULL;
    ELSE
      v_target := public.normalize_page_url(_opportunity_target);
      IF v_target IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The target must be a full http or https URL.');
      END IF;
    END IF;
  END IF;
  v_title := COALESCE(NULLIF(btrim(_title), ''), o.title);
  v_type  := COALESCE(_opportunity_type, o.opportunity_type);
  IF (lower(v_title) <> lower(btrim(o.title)) OR v_type <> o.opportunity_type)
     AND EXISTS (SELECT 1 FROM public.authority_opportunities x
                  WHERE x.client_id = _client_id AND x.id <> o.id AND x.opportunity_type = v_type
                    AND lower(btrim(x.title)) = lower(v_title)
                    AND x.opportunity_stage NOT IN ('lost', 'dismissed')) THEN
    PERFORM public.ff_fail('CONFLICT', 'This client already has an open opportunity of that type with that title.');
  END IF;

  BEGIN
    UPDATE public.authority_opportunities SET
      title                 = v_title,
      opportunity_type      = v_type,
      opportunity_target    = v_target,
      organization          = public.ff_patch_text(_organization, organization),
      opportunity_rationale = public.ff_patch_text(_opportunity_rationale, opportunity_rationale),
      opportunity_deadline  = CASE WHEN COALESCE(_clear_deadline, false) THEN NULL ELSE COALESCE(_opportunity_deadline, opportunity_deadline) END,
      opportunity_stage     = COALESCE(_opportunity_stage, opportunity_stage),
      entity_id             = CASE WHEN COALESCE(_clear_entity, false) THEN NULL ELSE COALESCE(_entity_id, entity_id) END,
      data_source           = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
      source_url            = COALESCE(NULLIF(btrim(_source_url), ''), source_url)
    WHERE id = o.id
    RETURNING * INTO o;
    IF _service_ids IS NOT NULL THEN
      DELETE FROM public.authority_opportunity_services WHERE opportunity_id = o.id AND NOT (service_id = ANY (_service_ids));
      INSERT INTO public.authority_opportunity_services (client_id, opportunity_id, service_id)
      SELECT _client_id, o.id, s FROM unnest(_service_ids) AS s
      ON CONFLICT (opportunity_id, service_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The entity or a service was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity is not valid (type, title and stage are checked).');
  END;
  RETURN jsonb_build_object('opportunity', to_jsonb(o),
    'service_ids', COALESCE((SELECT jsonb_agg(service_id) FROM public.authority_opportunity_services WHERE opportunity_id = o.id), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------------------
-- 10. Business information (people only)
-- ---------------------------------------------------------------------------
-- A change to a client's name, address, phone or hours is an escalation item
-- in the SEO doctrine, so an agent cannot make it. This function touches an
-- explicit list of columns and nothing else:
--   clients:          brand_name, legal_name, industry, hq_city, timezone
--   client_locations: label, business_name, phone, email, address_line1,
--                     address_line2, city, state, postal_code, country,
--                     hours, hours_note
-- Billing, plan, account, sharing and integration columns of clients cannot be
-- reached through it. The existing Marketing Profile screens keep writing
-- these tables as before; this is the audited path for Fulfillment.
-- _location_id NULL means the client's primary location (created if the
-- client has no location yet).
CREATE OR REPLACE FUNCTION public.fulfillment_update_business_info(
  _client_id uuid, _reason text,
  _brand_name text DEFAULT NULL, _legal_name text DEFAULT NULL, _industry text DEFAULT NULL,
  _hq_city text DEFAULT NULL, _timezone text DEFAULT NULL,
  _location_id uuid DEFAULT NULL, _location_label text DEFAULT NULL, _business_name text DEFAULT NULL,
  _phone text DEFAULT NULL, _email text DEFAULT NULL, _address_line1 text DEFAULT NULL, _address_line2 text DEFAULT NULL,
  _city text DEFAULT NULL, _state text DEFAULT NULL, _postal_code text DEFAULT NULL, _country text DEFAULT NULL,
  _hours jsonb DEFAULT NULL, _hours_note text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL, _expected_location_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_client_fields boolean := COALESCE(_brand_name, _legal_name, _industry, _hq_city, _timezone) IS NOT NULL;
  v_location_fields boolean := COALESCE(_location_label, _business_name, _phone, _email, _address_line1, _address_line2,
                                        _city, _state, _postal_code, _country, _hours_note) IS NOT NULL OR _hours IS NOT NULL;
  v_updated timestamptz;
  v_before jsonb; v_after jsonb;
  loc public.client_locations;
  v_loc_before jsonb;
  v_loc_created boolean := false;
BEGIN
  PERFORM public.ff_require_any_module(_client_id,
    ARRAY['website', 'seo', 'aeo', 'authority', 'ai_visibility', 'local_seo', 'google_ads']);
  PERFORM public.ff_require_person('change a client''s business information');
  IF _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 5 AND 500 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Say why the business information is changing (5 to 500 characters).');
  END IF;
  IF NOT v_client_fields AND NOT v_location_fields THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Nothing to change.');
  END IF;
  IF length(COALESCE(_brand_name, '')) > 200 OR length(COALESCE(_legal_name, '')) > 200 OR length(COALESCE(_industry, '')) > 120
     OR length(COALESCE(_hq_city, '')) > 120 OR length(COALESCE(_location_label, '')) > 120 OR length(COALESCE(_business_name, '')) > 200
     OR length(COALESCE(_phone, '')) > 40 OR length(COALESCE(_email, '')) > 254 OR length(COALESCE(_address_line1, '')) > 200
     OR length(COALESCE(_address_line2, '')) > 200 OR length(COALESCE(_city, '')) > 120 OR length(COALESCE(_state, '')) > 60
     OR length(COALESCE(_postal_code, '')) > 20 OR length(COALESCE(_country, '')) > 60 OR length(COALESCE(_hours_note, '')) > 500 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;
  IF NULLIF(btrim(_timezone), '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = btrim(_timezone)) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown time zone. Use a name such as America/New_York.');
  END IF;
  IF NULLIF(btrim(_email), '') IS NOT NULL AND btrim(_email) !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The email address is not valid.');
  END IF;
  IF _hours IS NOT NULL AND (jsonb_typeof(_hours) <> 'object' OR pg_column_size(_hours) > 4096) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Hours must be an object of days, for example {"mon":[{"open":"08:00","close":"17:00"}]}.');
  END IF;

  SELECT c.updated_at,
         jsonb_build_object('brand_name', c.brand_name, 'legal_name', c.legal_name, 'industry', c.industry,
                            'hq_city', c.hq_city, 'timezone', c.timezone)
    INTO v_updated, v_before
    FROM public.clients c WHERE c.id = _client_id FOR UPDATE;
  IF v_before IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  PERFORM public.ff_check_expected(v_updated, _expected_updated_at);
  v_after := v_before;

  IF v_client_fields THEN
    v_after := jsonb_build_object(
      'brand_name', public.ff_patch_text(_brand_name, v_before ->> 'brand_name'),
      'legal_name', public.ff_patch_text(_legal_name, v_before ->> 'legal_name'),
      'industry',   public.ff_patch_text(_industry,   v_before ->> 'industry'),
      'hq_city',    public.ff_patch_text(_hq_city,    v_before ->> 'hq_city'),
      'timezone',   public.ff_patch_text(_timezone,   v_before ->> 'timezone'));
    IF v_after IS DISTINCT FROM v_before THEN
      UPDATE public.clients SET
        brand_name = v_after ->> 'brand_name',
        legal_name = v_after ->> 'legal_name',
        industry   = v_after ->> 'industry',
        hq_city    = v_after ->> 'hq_city',
        timezone   = v_after ->> 'timezone',
        updated_at = now()
      WHERE id = _client_id;
    END IF;
  END IF;

  IF v_location_fields OR _location_id IS NOT NULL THEN
    IF _location_id IS NOT NULL THEN
      SELECT * INTO loc FROM public.client_locations WHERE id = _location_id AND client_id = _client_id FOR UPDATE;
      IF loc.id IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The location was not found for this client.');
      END IF;
    ELSE
      SELECT * INTO loc FROM public.client_locations WHERE client_id = _client_id AND is_primary FOR UPDATE;
    END IF;
    BEGIN
      IF loc.id IS NULL THEN
        INSERT INTO public.client_locations (client_id, label, business_name, phone, email, address_line1, address_line2,
          city, state, postal_code, country, hours, hours_note)
        VALUES (_client_id, COALESCE(NULLIF(btrim(_location_label), ''), 'Main location'), NULLIF(btrim(_business_name), ''),
          NULLIF(btrim(_phone), ''), NULLIF(btrim(_email), ''), NULLIF(btrim(_address_line1), ''), NULLIF(btrim(_address_line2), ''),
          NULLIF(btrim(_city), ''), NULLIF(btrim(_state), ''), NULLIF(btrim(_postal_code), ''),
          COALESCE(NULLIF(btrim(_country), ''), 'US'), COALESCE(_hours, '{}'::jsonb), NULLIF(btrim(_hours_note), ''))
        RETURNING * INTO loc;
        v_loc_created := true;
      ELSE
        PERFORM public.ff_check_expected(loc.updated_at, _expected_location_updated_at);
        v_loc_before := to_jsonb(loc);
        UPDATE public.client_locations SET
          label         = COALESCE(NULLIF(btrim(_location_label), ''), label),
          business_name = public.ff_patch_text(_business_name, business_name),
          phone         = public.ff_patch_text(_phone, phone),
          email         = public.ff_patch_text(_email, email),
          address_line1 = public.ff_patch_text(_address_line1, address_line1),
          address_line2 = public.ff_patch_text(_address_line2, address_line2),
          city          = public.ff_patch_text(_city, city),
          state         = public.ff_patch_text(_state, state),
          postal_code   = public.ff_patch_text(_postal_code, postal_code),
          country       = COALESCE(NULLIF(btrim(_country), ''), country),
          hours         = COALESCE(_hours, hours),
          hours_note    = public.ff_patch_text(_hours_note, hours_note)
        WHERE id = loc.id
        RETURNING * INTO loc;
      END IF;
    EXCEPTION
      WHEN check_violation OR not_null_violation THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The location is not valid (label and hours are checked).');
    END;
  END IF;

  -- One audit entry for the decision as a whole, with the reason. (The row
  -- change on client_locations is also logged by its own trigger. clients has
  -- no audit trigger on purpose: its rows hold billing and sharing columns.)
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (_client_id, 'business_info', _client_id, 'UPDATE', auth.uid(), public.fulfillment_caller_kind(),
    jsonb_build_object('client', v_before, 'location', v_loc_before),
    jsonb_build_object('client', v_after, 'location', CASE WHEN loc.id IS NOT NULL THEN to_jsonb(loc) END,
                       'location_created', v_loc_created, 'reason', btrim(_reason)));

  RETURN jsonb_build_object(
    'client', v_after || jsonb_build_object('id', _client_id,
                'updated_at', (SELECT c.updated_at FROM public.clients c WHERE c.id = _client_id)),
    'location', CASE WHEN loc.id IS NOT NULL THEN to_jsonb(loc) END,
    'location_created', v_loc_created);
END $$;

-- ---------------------------------------------------------------------------
-- 11. Domains, tools, account links and client contacts
-- ---------------------------------------------------------------------------
-- Creates or edits a domain record. Facts only: this never changes DNS or a
-- registrar. Without _domain_id the domain name is the identity. A person who
-- makes a domain primary moves the mark; an agent is refused while another
-- primary exists. Domains have no archive state (see the notes).
CREATE OR REPLACE FUNCTION public.fulfillment_save_domain(
  _client_id uuid, _domain text DEFAULT NULL, _domain_id uuid DEFAULT NULL,
  _is_primary boolean DEFAULT NULL, _domain_registrar text DEFAULT NULL, _dns_provider text DEFAULT NULL,
  _hosting_provider text DEFAULT NULL, _domain_nameservers text[] DEFAULT NULL, _domain_auto_renewal text DEFAULT NULL,
  _expiry_date date DEFAULT NULL, _clear_expiry boolean DEFAULT false,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  d public.client_domains;
  v_ver text;
  v_domain text;
  v_ns text[];
  v_created boolean := false;
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF NULLIF(btrim(_domain), '') IS NOT NULL THEN
    -- Accept "https://www.Example.invalid/page" and keep "example.invalid".
    v_domain := lower(btrim(_domain));
    v_domain := regexp_replace(v_domain, '^[a-z]+://', '');
    v_domain := regexp_replace(v_domain, '[/?#:].*$', '');
    v_domain := regexp_replace(v_domain, '^www\.', '');
    IF v_domain !~ '^[a-z0-9.-]+\.[a-z]{2,}$' OR length(v_domain) > 253 THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The domain is not valid. Use a name such as example.invalid.');
    END IF;
  END IF;
  IF _domain_nameservers IS NOT NULL THEN
    v_ns := ARRAY(SELECT lower(btrim(x)) FROM unnest(_domain_nameservers) AS x WHERE NULLIF(btrim(x), '') IS NOT NULL);
    IF cardinality(v_ns) > 13 OR EXISTS (SELECT 1 FROM unnest(v_ns) AS x WHERE x !~ '^[a-z0-9.-]+\.[a-z]{2,}\.?$' OR length(x) > 253) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Name servers must be host names (at most 13).');
    END IF;
  END IF;
  IF length(COALESCE(_domain_registrar, '')) > 120 OR length(COALESCE(_dns_provider, '')) > 120
     OR length(COALESCE(_hosting_provider, '')) > 120 OR length(COALESCE(_data_source, '')) > 120 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  IF _domain_id IS NOT NULL THEN
    SELECT * INTO d FROM public.client_domains WHERE id = _domain_id AND client_id = _client_id FOR UPDATE;
    IF d.id IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The domain was not found for this client.');
    END IF;
    IF v_domain IS NOT NULL AND v_domain <> d.domain
       AND EXISTS (SELECT 1 FROM public.client_domains o WHERE o.client_id = _client_id AND o.id <> d.id AND o.domain = v_domain) THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has that domain.');
    END IF;
  ELSE
    IF v_domain IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A new domain record needs the domain name.');
    END IF;
    SELECT * INTO d FROM public.client_domains WHERE client_id = _client_id AND domain = v_domain FOR UPDATE;
  END IF;
  IF d.id IS NOT NULL THEN
    PERFORM public.ff_check_expected(d.updated_at, _expected_updated_at);
  END IF;

  IF COALESCE(_is_primary, false) AND (d.id IS NULL OR NOT d.is_primary)
     AND EXISTS (SELECT 1 FROM public.client_domains o
                  WHERE o.client_id = _client_id AND o.is_primary AND (d.id IS NULL OR o.id <> d.id)) THEN
    IF NOT v_person THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has a primary domain. Only a person can change which one is primary.');
    END IF;
    UPDATE public.client_domains SET is_primary = false
     WHERE client_id = _client_id AND is_primary AND (d.id IS NULL OR id <> d.id);
  END IF;

  BEGIN
    IF d.id IS NULL THEN
      INSERT INTO public.client_domains (client_id, domain, is_primary, domain_registrar, dns_provider, hosting_provider,
        domain_nameservers, domain_auto_renewal, expiry_date, data_source, source_url, first_discovered_on,
        verification_status, last_verified_at, verified_by, created_by)
      VALUES (_client_id, v_domain, COALESCE(_is_primary, false), NULLIF(btrim(_domain_registrar), ''), NULLIF(btrim(_dns_provider), ''),
        NULLIF(btrim(_hosting_provider), ''), v_ns, COALESCE(_domain_auto_renewal, 'unknown'),
        CASE WHEN COALESCE(_clear_expiry, false) THEN NULL ELSE _expiry_date END,
        NULLIF(btrim(_data_source), ''), NULLIF(btrim(_source_url), ''), CURRENT_DATE, COALESCE(v_ver, 'needs_review'),
        CASE WHEN v_ver = 'verified' THEN now() END, CASE WHEN v_ver = 'verified' THEN auth.uid() END, auth.uid())
      RETURNING * INTO d;
      v_created := true;
    ELSE
      UPDATE public.client_domains SET
        domain              = COALESCE(v_domain, domain),
        is_primary          = COALESCE(_is_primary, is_primary),
        domain_registrar    = public.ff_patch_text(_domain_registrar, domain_registrar),
        dns_provider        = public.ff_patch_text(_dns_provider, dns_provider),
        hosting_provider    = public.ff_patch_text(_hosting_provider, hosting_provider),
        domain_nameservers  = CASE WHEN _domain_nameservers IS NULL THEN domain_nameservers ELSE NULLIF(v_ns, '{}'::text[]) END,
        domain_auto_renewal = COALESCE(_domain_auto_renewal, domain_auto_renewal),
        expiry_date         = CASE WHEN COALESCE(_clear_expiry, false) THEN NULL ELSE COALESCE(_expiry_date, expiry_date) END,
        data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
        source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
      WHERE id = d.id
      RETURNING * INTO d;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The domain record is not valid (name and auto-renewal value are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has that domain, or already has a primary domain.');
  END;

  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'client_domain', d.id, v_ver, _source_url, NULL);
  END IF;
  RETURN jsonb_build_object('domain', to_jsonb(d), 'created', v_created);
END $$;

-- Says which tool accounts hold a domain (registrar, DNS, hosting). Replaces
-- the set. People only: agent accounts cannot read these links either.
-- _accounts: [{"tool_id": "...", "account_role": "registrar|dns|hosting|other"}]
CREATE OR REPLACE FUNCTION public.fulfillment_set_domain_accounts(_client_id uuid, _domain_id uuid, _accounts jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  d public.client_domains;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  PERFORM public.ff_require_person('link a domain to an account');
  IF _accounts IS NULL OR jsonb_typeof(_accounts) <> 'array' OR jsonb_array_length(_accounts) > 20
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(_accounts) AS a
                 WHERE jsonb_typeof(a) <> 'object'
                    OR COALESCE(a ->> 'tool_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    OR COALESCE(a ->> 'account_role', '') NOT IN ('registrar', 'dns', 'hosting', 'other')) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give a list of at most 20 accounts, each with a tool_id and an account_role of registrar, dns, hosting or other.');
  END IF;
  SELECT * INTO d FROM public.client_domains WHERE id = _domain_id AND client_id = _client_id FOR UPDATE;
  IF d.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The domain was not found for this client.');
  END IF;
  BEGIN
    DELETE FROM public.client_domain_accounts x
     WHERE x.client_id = _client_id AND x.domain_id = d.id
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_accounts) AS a
                        WHERE (a ->> 'tool_id')::uuid = x.tool_id AND a ->> 'account_role' = x.account_role);
    INSERT INTO public.client_domain_accounts (client_id, domain_id, tool_id, account_role)
    SELECT DISTINCT _client_id, d.id, (a ->> 'tool_id')::uuid, a ->> 'account_role' FROM jsonb_array_elements(_accounts) AS a
    ON CONFLICT (domain_id, tool_id, account_role) DO NOTHING;
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A tool was not found for this client.');
  END;
  RETURN jsonb_build_object('domain_id', d.id,
    'accounts', COALESCE((SELECT jsonb_agg(jsonb_build_object('tool_id', tool_id, 'account_role', account_role) ORDER BY account_role, tool_id)
                            FROM public.client_domain_accounts WHERE domain_id = d.id), '[]'::jsonb));
END $$;

-- Creates or edits a tool or account record. It never accepts and never
-- returns a password, key, credential note, cost or affiliate address: those
-- columns are not in its parameter list or its result. Without _tool_id the
-- tool name is the identity. Retire a tool with _tool_access_status => 'revoked'.
CREATE OR REPLACE FUNCTION public.fulfillment_save_tool(
  _client_id uuid, _name text DEFAULT NULL, _tool_id uuid DEFAULT NULL,
  _category text DEFAULT NULL, _url text DEFAULT NULL, _description text DEFAULT NULL, _owner text DEFAULT NULL,
  _tool_account_id text DEFAULT NULL, _tool_permissions text DEFAULT NULL, _tool_access_status text DEFAULT NULL,
  _website_execution_platform text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  t public.marketing_tools;
  v_ver text;
  v_name text := NULLIF(btrim(_name), '');
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF NULLIF(btrim(_url), '') IS NOT NULL AND (btrim(_url) !~* '^https?://[^[:space:]]+$' OR length(_url) > 2000) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The tool address must be a full http or https URL.');
  END IF;
  IF length(COALESCE(_name, '')) > 120 OR length(COALESCE(_category, '')) > 60 OR length(COALESCE(_description, '')) > 2000
     OR length(COALESCE(_owner, '')) > 120 OR length(COALESCE(_tool_account_id, '')) > 200
     OR length(COALESCE(_tool_permissions, '')) > 500 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  IF _tool_id IS NOT NULL THEN
    SELECT * INTO t FROM public.marketing_tools WHERE id = _tool_id AND client_id = _client_id FOR UPDATE;
    IF t.id IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The tool was not found for this client.');
    END IF;
    IF v_name IS NOT NULL AND EXISTS (SELECT 1 FROM public.marketing_tools o
                                       WHERE o.client_id = _client_id AND o.id <> t.id AND lower(btrim(o.name)) = lower(v_name)) THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has a tool with that name.');
    END IF;
  ELSE
    IF v_name IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A new tool record needs a name.');
    END IF;
    SELECT * INTO t FROM public.marketing_tools
     WHERE client_id = _client_id AND lower(btrim(name)) = lower(v_name) ORDER BY created_at LIMIT 1 FOR UPDATE;
  END IF;

  BEGIN
    IF t.id IS NULL THEN
      IF NULLIF(btrim(_category), '') IS NULL OR NULLIF(btrim(_url), '') IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'A new tool record needs a category and an address.');
      END IF;
      INSERT INTO public.marketing_tools (client_id, name, category, url, description, owner, tool_account_id, tool_permissions,
        tool_access_status, website_execution_platform, verification_status, last_verified_at, verified_by, created_by)
      VALUES (_client_id, v_name, btrim(_category), btrim(_url), NULLIF(btrim(_description), ''), NULLIF(btrim(_owner), ''),
        NULLIF(btrim(_tool_account_id), ''), NULLIF(btrim(_tool_permissions), ''), COALESCE(NULLIF(btrim(_tool_access_status), ''), 'unknown'),
        NULLIF(btrim(_website_execution_platform), ''), COALESCE(v_ver, 'needs_review'),
        CASE WHEN v_ver = 'verified' THEN now() END, CASE WHEN v_ver = 'verified' THEN auth.uid() END,
        (SELECT pr.id FROM public.profiles pr WHERE pr.id = auth.uid()))
      RETURNING * INTO t;
      v_created := true;
    ELSE
      PERFORM public.ff_check_expected(t.updated_at, _expected_updated_at);
      UPDATE public.marketing_tools SET
        name                       = COALESCE(v_name, name),
        category                   = COALESCE(NULLIF(btrim(_category), ''), category),
        url                        = COALESCE(NULLIF(btrim(_url), ''), url),
        description                = public.ff_patch_text(_description, description),
        owner                      = public.ff_patch_text(_owner, owner),
        tool_account_id            = public.ff_patch_text(_tool_account_id, tool_account_id),
        tool_permissions           = public.ff_patch_text(_tool_permissions, tool_permissions),
        tool_access_status         = public.ff_patch_text(_tool_access_status, tool_access_status),
        website_execution_platform = public.ff_patch_text(_website_execution_platform, website_execution_platform),
        verification_status        = COALESCE(v_ver, verification_status),
        last_verified_at           = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by                = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
      WHERE id = t.id
      RETURNING * INTO t;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The tool record is not valid (access status and website platform are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has a tool with that name.');
  END;

  IF v_ver IS NOT NULL THEN
    PERFORM public.ff_log_verification(_client_id, 'tool', t.id, v_ver, NULL, NULL);
  END IF;
  -- Explicit columns only. credentials_notes, cost_per_month and affiliate_url never leave.
  RETURN jsonb_build_object('created', v_created, 'tool', jsonb_build_object(
    'id', t.id, 'client_id', t.client_id, 'name', t.name, 'category', t.category, 'url', t.url, 'description', t.description,
    'owner', t.owner, 'tool_account_id', t.tool_account_id, 'tool_permissions', t.tool_permissions,
    'tool_access_status', t.tool_access_status, 'website_execution_platform', t.website_execution_platform,
    'verification_status', t.verification_status, 'last_verified_at', t.last_verified_at, 'verified_by', t.verified_by,
    'created_at', t.created_at, 'updated_at', t.updated_at));
END $$;

-- Creates or edits a person at the client. People only (personal data; agent
-- accounts cannot read contacts). Archive with _status => 'former'.
CREATE OR REPLACE FUNCTION public.fulfillment_save_client_contact(
  _client_id uuid, _full_name text DEFAULT NULL, _contact_id uuid DEFAULT NULL,
  _client_contact_role text DEFAULT NULL, _client_contact_email text DEFAULT NULL, _phone text DEFAULT NULL,
  _approval_authority text DEFAULT NULL, _is_primary boolean DEFAULT NULL, _status text DEFAULT NULL,
  _notes text DEFAULT NULL, _mark_verified boolean DEFAULT false,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  c public.client_contacts;
  v_email text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  PERFORM public.ff_require_person('add or change a client contact');
  IF length(COALESCE(_full_name, '')) > 200 OR length(COALESCE(_client_contact_role, '')) > 120
     OR length(COALESCE(_client_contact_email, '')) > 254 OR length(COALESCE(_phone, '')) > 40 OR length(COALESCE(_notes, '')) > 2000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  IF _contact_id IS NOT NULL THEN
    SELECT * INTO c FROM public.client_contacts WHERE id = _contact_id AND client_id = _client_id FOR UPDATE;
    IF c.id IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The contact was not found for this client.');
    END IF;
    PERFORM public.ff_check_expected(c.updated_at, _expected_updated_at);
  ELSIF NULLIF(btrim(_full_name), '') IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A new contact needs a name.');
  END IF;

  v_email := public.ff_patch_text(_client_contact_email, c.client_contact_email);
  IF v_email IS NOT NULL AND EXISTS (SELECT 1 FROM public.client_contacts o
       WHERE o.client_id = _client_id AND (c.id IS NULL OR o.id <> c.id) AND lower(o.client_contact_email) = lower(v_email)) THEN
    PERFORM public.ff_fail('CONFLICT', 'This client already has a contact with that email address.');
  END IF;

  BEGIN
    IF c.id IS NULL THEN
      INSERT INTO public.client_contacts (client_id, full_name, client_contact_role, client_contact_email, phone,
        approval_authority, is_primary, status, notes, last_verified_at, verified_by, created_by)
      VALUES (_client_id, btrim(_full_name), NULLIF(btrim(_client_contact_role), ''), v_email, NULLIF(btrim(_phone), ''),
        COALESCE(_approval_authority, 'none'), COALESCE(_is_primary, false), COALESCE(_status, 'active'), NULLIF(btrim(_notes), ''),
        CASE WHEN COALESCE(_mark_verified, false) THEN now() END, CASE WHEN COALESCE(_mark_verified, false) THEN auth.uid() END, auth.uid())
      RETURNING * INTO c;
      v_created := true;
    ELSE
      UPDATE public.client_contacts SET
        full_name            = COALESCE(NULLIF(btrim(_full_name), ''), full_name),
        client_contact_role  = public.ff_patch_text(_client_contact_role, client_contact_role),
        client_contact_email = v_email,
        phone                = public.ff_patch_text(_phone, phone),
        approval_authority   = COALESCE(_approval_authority, approval_authority),
        is_primary           = COALESCE(_is_primary, is_primary),
        status               = COALESCE(_status, status),
        notes                = public.ff_patch_text(_notes, notes),
        last_verified_at     = CASE WHEN COALESCE(_mark_verified, false) THEN now() ELSE last_verified_at END,
        verified_by          = CASE WHEN COALESCE(_mark_verified, false) THEN auth.uid() ELSE verified_by END
      WHERE id = c.id
      RETURNING * INTO c;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The contact is not valid (name, email, approval authority and status are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has a contact with that email address.');
  END;
  RETURN jsonb_build_object('contact', to_jsonb(c), 'created', v_created);
END $$;

-- ---------------------------------------------------------------------------
-- 12. Verification (people only) and record history
-- ---------------------------------------------------------------------------
-- Sets the verification status of one record. The record type comes from a
-- fixed list; the table name is taken from that list, never from the caller.
-- For a keyword-to-page link only "verified" and "needs_review" apply (the
-- link becomes verified or returns to proposed).
CREATE OR REPLACE FUNCTION public.fulfillment_set_verification(
  _client_id uuid, _record_type text, _record_id uuid, _verification_status text,
  _source_url text DEFAULT NULL, _note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  i record;
  v_status text;
  v_row jsonb;
  v_src text := NULLIF(btrim(_source_url), '');
BEGIN
  IF auth.uid() IS NULL OR _client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  PERFORM public.ff_require_person('set a verification status');
  SELECT * INTO i FROM public.ff_record_type_info(_record_type);
  IF i.table_name IS NULL OR NOT i.verifiable THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'This kind of record cannot be verified here.');
  END IF;
  PERFORM public.ff_require_any_module(_client_id, i.module_keys);
  IF NULLIF(btrim(_verification_status), '') IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give the verification status to set.');
  END IF;
  v_status := public.ff_verification_for_caller(_verification_status);
  PERFORM public.ff_check_source_url(_source_url);
  IF length(COALESCE(_note, '')) > 2000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The note is too long.');
  END IF;

  IF _record_type = 'keyword_target_page' THEN
    IF v_status NOT IN ('verified', 'needs_review') THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A keyword-to-page link is either verified or needs_review.');
    END IF;
    UPDATE public.keyword_target_pages AS t SET
      relation_state   = CASE WHEN v_status = 'verified' THEN 'verified' ELSE 'proposed' END,
      last_verified_at = CASE WHEN v_status = 'verified' THEN now() ELSE t.last_verified_at END,
      verified_by      = CASE WHEN v_status = 'verified' THEN auth.uid() END
    WHERE t.id = _record_id AND t.client_id = _client_id
    RETURNING to_jsonb(t) INTO v_row;
  ELSE
    -- i.table_name is one of the fixed names in ff_record_type_info.
    IF i.has_source_url THEN
      EXECUTE format(
        'UPDATE public.%I AS t SET
           verification_status = $1,
           last_verified_at    = CASE WHEN $1 = ''verified'' THEN now() ELSE t.last_verified_at END,
           verified_by         = CASE WHEN $1 = ''verified'' THEN $2 END,
           source_url          = COALESCE($5, t.source_url)
         WHERE t.id = $3 AND t.client_id = $4
         RETURNING to_jsonb(t) - ARRAY[''credentials_notes'', ''cost_per_month'', ''affiliate_url'', ''full_content'']',
        i.table_name)
        INTO v_row USING v_status, auth.uid(), _record_id, _client_id, v_src;
    ELSE
      EXECUTE format(
        'UPDATE public.%I AS t SET
           verification_status = $1,
           last_verified_at    = CASE WHEN $1 = ''verified'' THEN now() ELSE t.last_verified_at END,
           verified_by         = CASE WHEN $1 = ''verified'' THEN $2 END
         WHERE t.id = $3 AND t.client_id = $4
         RETURNING to_jsonb(t) - ARRAY[''credentials_notes'', ''cost_per_month'', ''affiliate_url'', ''full_content'']',
        i.table_name)
        INTO v_row USING v_status, auth.uid(), _record_id, _client_id;
    END IF;
  END IF;
  IF v_row IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The record was not found for this client.');
  END IF;

  PERFORM public.ff_log_verification(_client_id, _record_type, _record_id, v_status, v_src, _note);
  RETURN jsonb_build_object('record_type', _record_type, 'record', v_row,
    'verification', jsonb_build_object('verification_status', v_status, 'source_url', v_src,
      'note', NULLIF(btrim(_note), ''), 'verified_by', CASE WHEN v_status = 'verified' THEN auth.uid() END));
END $$;

-- The audit entries and verification decisions of one record, newest first.
-- People and agents assigned to the client, while the record's module is
-- active. Contacts and business information: people only. Only rows of the
-- given client are ever read, so another client's id returns nothing.
CREATE OR REPLACE FUNCTION public.fulfillment_record_history(
  _client_id uuid, _record_type text, _record_id uuid, _limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  i record;
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 50), 1), 200);
  v_hidden text[] := ARRAY['credentials_notes', 'cost_per_month', 'affiliate_url', 'full_content'];
  v_entries jsonb;
  v_verifications jsonb;
BEGIN
  IF auth.uid() IS NULL OR _client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  SELECT * INTO i FROM public.ff_record_type_info(_record_type);
  IF i.table_name IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown kind of record.');
  END IF;
  IF i.people_only AND NOT v_person THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can read this history.');
  END IF;
  PERFORM public.ff_require_any_module(_client_id, i.module_keys);
  IF _record_type = 'business_info' AND _record_id IS DISTINCT FROM _client_id THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'For business information the record id is the client id.');
  END IF;

  SELECT COALESCE(jsonb_agg(x.entry ORDER BY x.created_at DESC, x.id), '[]'::jsonb) INTO v_entries
  FROM (
    SELECT a.id, a.created_at, jsonb_build_object(
             'id', a.id, 'at', a.created_at, 'action', a.action, 'table_name', a.table_name, 'record_id', a.record_id,
             'actor_id', a.actor_id, 'actor_kind', a.actor_kind,
             'actor_label', CASE WHEN a.actor_kind = 'agent' THEN ag.label END,
             'before', a.before - v_hidden, 'after', a.after - v_hidden,
             'changed_fields', CASE WHEN a.action = 'UPDATE' AND jsonb_typeof(a.after) = 'object' AND jsonb_typeof(a.before) = 'object' THEN
               (SELECT COALESCE(jsonb_agg(k ORDER BY k), '[]'::jsonb) FROM jsonb_object_keys(a.after) AS k
                 WHERE k <> 'updated_at' AND NOT (k = ANY (v_hidden)) AND (a.before -> k) IS DISTINCT FROM (a.after -> k)) END) AS entry
      FROM public.fulfillment_audit_log a
      LEFT JOIN public.fulfillment_agents ag ON ag.user_id = a.actor_id
     WHERE a.client_id = _client_id
       AND ((a.table_name = i.table_name AND a.record_id = _record_id)
            OR (a.table_name = ANY (i.child_tables)
                AND (v_person OR a.table_name <> 'client_domain_accounts')
                AND COALESCE(a.after, a.before) ->> i.child_key = _record_id::text))
     ORDER BY a.created_at DESC, a.id
     LIMIT v_limit
  ) x;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v.id, 'at', v.created_at, 'verification_status', v.verification_status,
           'source_url', v.source_url, 'note', v.note, 'actor_id', v.actor_id, 'actor_kind', v.actor_kind)
           ORDER BY v.created_at DESC, v.id), '[]'::jsonb) INTO v_verifications
  FROM (
    SELECT * FROM public.fulfillment_verifications f
     WHERE f.client_id = _client_id AND f.record_type = _record_type AND f.record_id = _record_id
     ORDER BY f.created_at DESC, f.id LIMIT v_limit
  ) v;

  RETURN jsonb_build_object('record_type', _record_type, 'record_id', _record_id,
    'entries', v_entries, 'verifications', v_verifications);
END $$;

-- ---------------------------------------------------------------------------
-- 13. Function privileges
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fulfillment_save_website_page(uuid, text, uuid, text, text, text, text, text, text, text, text, uuid[], uuid[], text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_update_keyword(uuid, uuid, text, text, text, text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_set_keyword_target_pages(uuid, uuid, uuid[], text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_save_buyer_question(uuid, text, uuid, text, text, text, text, text, text, text, text, text, text, uuid[], uuid[], uuid[], text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_set_answer_coverage(uuid, uuid, text, integer, text, text, text, uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_update_authority_entity(uuid, uuid, text, text, text, text, boolean, text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_update_authority_profile(uuid, uuid, text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_update_authority_opportunity(uuid, uuid, text, text, text, text, text, date, boolean, text, uuid, boolean, uuid[], text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_update_business_info(uuid, text, text, text, text, text, text, uuid, text, text, text, text, text, text, text, text, text, text, jsonb, text, timestamptz, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_save_domain(uuid, text, uuid, boolean, text, text, text, text[], text, date, boolean, text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_set_domain_accounts(uuid, uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_save_tool(uuid, text, uuid, text, text, text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_save_client_contact(uuid, text, uuid, text, text, text, text, boolean, text, text, boolean, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_set_verification(uuid, text, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_history(uuid, text, uuid, integer) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fulfillment_save_website_page(uuid, text, uuid, text, text, text, text, text, text, text, text, uuid[], uuid[], text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_keyword(uuid, uuid, text, text, text, text, text, text, text, text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_set_keyword_target_pages(uuid, uuid, uuid[], text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_buyer_question(uuid, text, uuid, text, text, text, text, text, text, text, text, text, text, uuid[], uuid[], uuid[], text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_set_answer_coverage(uuid, uuid, text, integer, text, text, text, uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_authority_entity(uuid, uuid, text, text, text, text, boolean, text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_authority_profile(uuid, uuid, text, text, text, text, text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_authority_opportunity(uuid, uuid, text, text, text, text, text, date, boolean, text, uuid, boolean, uuid[], text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_business_info(uuid, text, text, text, text, text, text, uuid, text, text, text, text, text, text, text, text, text, text, jsonb, text, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_domain(uuid, text, uuid, boolean, text, text, text, text[], text, date, boolean, text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_set_domain_accounts(uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_tool(uuid, text, uuid, text, text, text, text, text, text, text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_client_contact(uuid, text, uuid, text, text, text, text, boolean, text, text, boolean, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_set_verification(uuid, text, uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_history(uuid, text, uuid, integer) TO authenticated;
