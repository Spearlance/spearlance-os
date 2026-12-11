-- Down for 20261211110000_fulfillment_manual_edits.sql.
--
-- Lost when this runs: staff page notes (website_page_notes), the verification
-- decisions with their notes (fulfillment_verifications), who verified each
-- record (verified_by), the actor kind on audit rows, the answering page and
-- verification status on answer evaluations, and the verification status of
-- tools. Export first if any of it matters. Audit rows already written stay
-- (including the 'business_info' rows), without their actor kind.
--
-- This script stops if any answer evaluation was recorded with coverage
-- 'unknown': the earlier rule does not allow that value. Decide what those
-- rows should become before running it.
--
-- The Fulfillment edge function must not be offering the edit operations
-- (opsEdits.ts) when this runs: they call functions that are removed here.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261211110000';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.buyer_question_evaluations WHERE coverage = 'unknown') THEN
    RAISE EXCEPTION 'Answer evaluations with coverage "unknown" exist. Change or remove them first.';
  END IF;
END $$;

-- 1. The edit functions.
DROP FUNCTION IF EXISTS public.fulfillment_record_history(uuid,text,uuid,integer);
DROP FUNCTION IF EXISTS public.fulfillment_save_buyer_question(uuid,text,uuid,text,text,text,text,text,text,text,text,text,text,uuid[],uuid[],uuid[],text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_save_client_contact(uuid,text,uuid,text,text,text,text,boolean,text,text,boolean,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_save_domain(uuid,text,uuid,boolean,text,text,text,text[],text,date,boolean,text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_save_tool(uuid,text,uuid,text,text,text,text,text,text,text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_save_website_page(uuid,text,uuid,text,text,text,text,text,text,text,text,uuid[],uuid[],text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_set_answer_coverage(uuid,uuid,text,integer,text,text,text,uuid,boolean,text);
DROP FUNCTION IF EXISTS public.fulfillment_set_domain_accounts(uuid,uuid,jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_set_keyword_target_pages(uuid,uuid,uuid[],text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_set_verification(uuid,text,uuid,text,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_update_authority_entity(uuid,uuid,text,text,text,text,boolean,text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_update_authority_opportunity(uuid,uuid,text,text,text,text,text,date,boolean,text,uuid,boolean,uuid[],text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_update_authority_profile(uuid,uuid,text,text,text,text,text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_update_business_info(uuid,text,text,text,text,text,text,uuid,text,text,text,text,text,text,text,text,text,text,jsonb,text,timestamp with time zone,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_update_keyword(uuid,uuid,text,text,text,text,text,text,text,text,text,text,timestamp with time zone);

-- 2. Triggers added by this migration (the audit triggers Phases 1 to 4 put on
--    other tables are not touched).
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
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_audit', t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['keywords', 'technical_seo_issues', 'website_pages', 'buyer_questions',
    'authority_entities', 'authority_entity_profiles', 'authority_memberships', 'authority_credentials',
    'business_citations', 'maps_listings', 'media_features', 'authority_projects', 'authority_reviews', 'backlinks',
    'authority_opportunities', 'client_domains', 'marketing_tools'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_agent_edit_guard', t);
    END IF;
  END LOOP;
END $$;
DROP FUNCTION IF EXISTS public.ff_agent_edit_demotes_verified();
DROP FUNCTION IF EXISTS public.fulfillment_audit_existing_table();

-- 3. Internal helpers.
DROP FUNCTION IF EXISTS public.ff_check_expected(timestamp with time zone,timestamp with time zone);
DROP FUNCTION IF EXISTS public.ff_check_source_url(text);
DROP FUNCTION IF EXISTS public.ff_log_verification(uuid,text,uuid,text,text,text);
DROP FUNCTION IF EXISTS public.ff_patch_text(text,text);
DROP FUNCTION IF EXISTS public.ff_record_type_info(text);
DROP FUNCTION IF EXISTS public.ff_replace_links(text,uuid,uuid,uuid[],text);
DROP FUNCTION IF EXISTS public.ff_require_any_module(uuid,text[]);
DROP FUNCTION IF EXISTS public.ff_require_person(text);

-- 4. The audit trigger function, as Phase 1 wrote it.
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
REVOKE ALL ON FUNCTION public.fulfillment_audit() FROM PUBLIC, anon, authenticated;

-- 5. The current-question view, as Phase 2 wrote it. A view cannot lose
--    columns in place, so it is dropped and made again with its grants.
DROP VIEW IF EXISTS public.buyer_question_current;
CREATE VIEW public.buyer_question_current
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
  ev.last_observed_on
FROM public.buyer_questions q
LEFT JOIN LATERAL (
  SELECT x.coverage, x.answer_score, x.rationale, x.current_answer, x.recommended_answer,
         x.evaluated_at, x.method, x.method_version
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
REVOKE ALL ON public.buyer_question_current FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.buyer_question_current TO authenticated;

-- 6. New tables.
DROP TABLE IF EXISTS public.website_page_notes;
DROP TABLE IF EXISTS public.fulfillment_verifications;

-- 7. Columns and constraints.
ALTER TABLE public.buyer_question_evaluations
  DROP CONSTRAINT IF EXISTS buyer_question_evaluations_answer_page_fk,
  DROP CONSTRAINT IF EXISTS buyer_question_evaluations_verification_status,
  DROP CONSTRAINT IF EXISTS buyer_question_evaluations_evaluator_kind,
  DROP CONSTRAINT IF EXISTS buyer_question_evaluations_coverage,
  DROP COLUMN IF EXISTS verification_status,
  DROP COLUMN IF EXISTS answer_page_id,
  DROP COLUMN IF EXISTS evaluator_kind;
ALTER TABLE public.buyer_question_evaluations ADD CONSTRAINT buyer_question_evaluations_coverage
  CHECK (coverage IN ('unanswered', 'partial', 'adequate', 'needs_review'));

ALTER TABLE public.marketing_tools
  DROP CONSTRAINT IF EXISTS marketing_tools_verification_status,
  DROP COLUMN IF EXISTS verification_status;

DROP INDEX IF EXISTS public.keyword_target_pages_id_key;
ALTER TABLE public.keyword_target_pages
  DROP COLUMN IF EXISTS id,
  DROP COLUMN IF EXISTS last_verified_at;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['keywords', 'keyword_target_pages', 'technical_seo_issues', 'website_pages', 'buyer_questions',
    'authority_entities', 'authority_entity_profiles', 'authority_memberships', 'authority_credentials',
    'business_citations', 'maps_listings', 'media_features', 'authority_projects', 'authority_reviews', 'backlinks',
    'authority_opportunities', 'client_domains', 'marketing_tools', 'client_contacts'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I DROP COLUMN IF EXISTS verified_by', t);
    END IF;
  END LOOP;
END $$;

DROP INDEX IF EXISTS public.idx_fulfillment_audit_log_record;
ALTER TABLE public.fulfillment_audit_log DROP COLUMN IF EXISTS actor_kind;
