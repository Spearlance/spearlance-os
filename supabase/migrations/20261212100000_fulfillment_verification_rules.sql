-- Fulfillment Phase 6, Part A: what an edit does to a verified record.
--
-- Owner decisions (2026-12-10):
--   1. A substantive edit to a verified record resets it to needs_review. The
--      earlier verification rows stay, and the reset is recorded as one more row
--      in fulfillment_verifications, so a record's history reads: verified by X
--      on a date, reset by edit on a later date.
--   2. An administrative change (one that does not affect the accuracy of what
--      the record says) does not reset verification.
--   3. Admins and FMMs with access to the client may edit business name, address
--      and phone. (No change needed here: fulfillment_update_business_info
--      already allows exactly that and refuses agents. This migration only adds
--      tests for it.)
--
-- Where the rule lives: ONE table, fulfillment_verification_rules, lists the
-- administrative columns of each guarded table. Every other column is
-- substantive. A column that is not listed is therefore treated as substantive,
-- which is the conservative answer for anything unclear.
--
-- What does not change: when an AGENT changes a verified record in any column
-- other than housekeeping, the record still returns to needs_review. The
-- administrative list is applied to people only. (Agents also now leave a row in
-- fulfillment_verifications when that happens.)
--
-- A person who re-verifies in the same save as their edit (the save functions'
-- _verification_status => 'verified') keeps the record verified: that save moves
-- last_verified_at, which the trigger reads as "checked again just now".
--
-- Pre-existing objects changed: ff_agent_edit_demotes_verified() is replaced
-- (same name, same triggers). Nothing else. No column, table or policy is
-- removed.
--
-- Applied to Dev only. Production needs a separate approval.
-- Down: supabase/migrations/down/20261212100000_fulfillment_verification_rules.down.sql
-- Test: supabase/migrations/tests/20261212100000_fulfillment_verification_rules.test.sql

-- ---------------------------------------------------------------------------
-- 1. The one list
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_verification_rules (
  table_name   text NOT NULL,
  column_name  text NOT NULL,
  change_class text NOT NULL DEFAULT 'administrative',
  reason       text NOT NULL,
  PRIMARY KEY (table_name, column_name),
  CONSTRAINT fulfillment_verification_rules_class CHECK (change_class = 'administrative'),
  CONSTRAINT fulfillment_verification_rules_reason CHECK (length(btrim(reason)) BETWEEN 3 AND 300)
);
COMMENT ON TABLE public.fulfillment_verification_rules IS
  'Columns whose change does NOT reset verification, per guarded table. Every column not listed here is substantive. People only; agents reset on any change. See docs/fulfillment/VERIFICATION-RULES.md.';

REVOKE ALL ON public.fulfillment_verification_rules FROM PUBLIC, anon, authenticated;
ALTER TABLE public.fulfillment_verification_rules ENABLE ROW LEVEL SECURITY;
-- No policy: closed. The trigger below reads it as SECURITY DEFINER.

-- Provenance and bookkeeping that exist on the guarded tables.
INSERT INTO public.fulfillment_verification_rules (table_name, column_name, reason)
SELECT t.table_name, c.column_name,
       CASE c.column_name
         WHEN 'record_key'           THEN 'Internal key used to match imported records; says nothing about the business.'
         WHEN 'data_source'          THEN 'Label of where the record came from; not a claim about the business.'
         WHEN 'first_discovered_on'  THEN 'Date we first saw the record; bookkeeping.'
         WHEN 'provider_result_id'   THEN 'Identifier at a data provider; bookkeeping.'
         WHEN 'created_by'           THEN 'Who created the row; bookkeeping.'
         WHEN 'created_at'           THEN 'When the row was created; bookkeeping.'
       END
  FROM (VALUES ('keywords'), ('technical_seo_issues'), ('website_pages'), ('buyer_questions'), ('authority_entities'),
               ('authority_entity_profiles'), ('authority_memberships'), ('authority_credentials'), ('business_citations'),
               ('maps_listings'), ('media_features'), ('authority_projects'), ('authority_reviews'), ('backlinks'),
               ('authority_opportunities'), ('client_domains'), ('marketing_tools')) AS t (table_name)
  JOIN information_schema.columns c
    ON c.table_schema = 'public' AND c.table_name = t.table_name
   AND c.column_name IN ('record_key', 'data_source', 'first_discovered_on', 'provider_result_id', 'created_by', 'created_at')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- Fields that are bookkeeping about the record itself.
INSERT INTO public.fulfillment_verification_rules (table_name, column_name, reason) VALUES
  ('buyer_questions',      'priority',              'Our own ranking of which question to work on first.'),
  ('buyer_questions',      'source_lineage',        'Where the question came from in earlier imports; bookkeeping.'),
  ('website_pages',        'classification_status', 'Whether we have classified the page yet; internal workflow.'),
  ('website_pages',        'discovery_method',      'How the page was found; provenance.'),
  ('website_pages',        'last_crawled_at',       'Crawl bookkeeping; the crawler writes it.'),
  ('website_pages',        'word_count',            'Crawl bookkeeping; the crawler writes it.'),
  ('technical_seo_issues', 'notes',                 'Internal working notes.'),
  ('backlinks',            'review_flag',           'Internal flag that a person should look at the link.'),
  ('marketing_tools',      'logo_url',              'Picture shown next to the tool; cosmetic.')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Record type for a table (the reverse of ff_record_type_info)
-- ---------------------------------------------------------------------------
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
  END;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_for_table(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The trigger function: agents and people
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ff_agent_edit_demotes_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  -- Housekeeping for everyone. updated_at and the verification columns are
  -- bookkeeping; the two generated columns are not yet computed in a BEFORE trigger.
  v_skip text[] := ARRAY['updated_at', 'last_verified_at', 'verification_status', 'verified_by',
                         'keyword_normalized', 'normalized_question'];
  v_kind text;
  v_admin text[];
  v_changed text[];
BEGIN
  -- Nested so the cheap checks come first: most writes stop at the first line.
  IF OLD.verification_status = 'verified' AND NEW.verification_status = 'verified' THEN
    v_kind := public.fulfillment_caller_kind();
    IF v_kind = 'agent' THEN
      -- Unchanged rule: any change beyond housekeeping, including internal fields.
      v_changed := ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW)) AS k
                          WHERE NOT (k = ANY (v_skip)) AND (to_jsonb(NEW) -> k) IS DISTINCT FROM (to_jsonb(OLD) -> k)
                          ORDER BY k);
    ELSIF v_kind IN ('admin', 'fmm') THEN
      -- A save that moves last_verified_at is a person re-verifying: leave it verified.
      IF NEW.last_verified_at IS NOT DISTINCT FROM OLD.last_verified_at THEN
        v_admin := ARRAY(SELECT r.column_name FROM public.fulfillment_verification_rules r WHERE r.table_name = TG_TABLE_NAME);
        v_changed := ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW)) AS k
                            WHERE NOT (k = ANY (v_skip)) AND NOT (k = ANY (v_admin))
                              AND (to_jsonb(NEW) -> k) IS DISTINCT FROM (to_jsonb(OLD) -> k)
                            ORDER BY k);
      END IF;
    END IF;
    IF COALESCE(cardinality(v_changed), 0) > 0 THEN
      NEW.verification_status := 'needs_review';
      NEW.verified_by := NULL;
      -- last_verified_at is kept: it still says when a person last checked it.
      PERFORM public.ff_log_verification(NEW.client_id, public.ff_record_type_for_table(TG_TABLE_NAME), NEW.id, 'needs_review', NULL,
        'Reset by edit (' || v_kind || '). Changed: ' || array_to_string(v_changed, ', '));
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ff_agent_edit_demotes_verified() FROM PUBLIC, anon, authenticated;
