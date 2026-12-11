-- Down for 20261212110000_fulfillment_ai_visibility.sql.
--
-- Lost when this runs: every AI Visibility row (platforms, prompt sets, tracked
-- questions, runs, observations, mentions, citations, monthly reports) and the
-- audit rows are kept (fulfillment_audit_log is not touched). Export first if
-- any of it matters. The Fulfillment edge function must not be offering the AI
-- Visibility operations (opsAiVisibility.ts) when this runs.
-- Existing tables (buyer_questions, competitors, website_pages) are untouched.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261212110000';

-- 1. Functions.
DROP FUNCTION IF EXISTS public.fulfillment_set_ai_report_status(uuid,uuid,text);
DROP FUNCTION IF EXISTS public.fulfillment_compute_ai_visibility_report(uuid,date,text,text,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_ai_tracked_question_status(uuid);
DROP FUNCTION IF EXISTS public.fulfillment_ai_visibility_overview(uuid,date,date,text);
DROP FUNCTION IF EXISTS public.fulfillment_ai_visibility_trend(uuid,date,date,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_record_ai_observation(uuid,text,uuid,text,date,text,timestamp with time zone,text,text,text,boolean,boolean,integer,text,text,text,jsonb,jsonb,uuid,text,text,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_ai_platform(text,text,text,text,text,text,boolean,boolean,integer,text);
DROP FUNCTION IF EXISTS public.fulfillment_record_ai_run(uuid,text,text,integer,text,numeric,text,text,timestamp with time zone,timestamp with time zone,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_ai_tracked_question(uuid,text,text,text,text,uuid,uuid,text,text,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_ai_prompt_set(uuid,text,text,text,text,text,text,text,text,text,text);
DROP FUNCTION IF EXISTS public.ff_ai_entity_shares(uuid,date,date,text);
DROP FUNCTION IF EXISTS public.ff_ai_figures(uuid,date,date,text);

-- 2. Tables (children first). Dropping a table drops its triggers and policies.
DROP TABLE IF EXISTS public.ai_visibility_reports;
DROP TABLE IF EXISTS public.ai_citations;
DROP TABLE IF EXISTS public.ai_brand_mentions;
DROP TABLE IF EXISTS public.ai_query_observations;
DROP TABLE IF EXISTS public.ai_visibility_runs;
DROP TABLE IF EXISTS public.ai_tracked_questions;
DROP TABLE IF EXISTS public.ai_prompt_sets;
DROP TABLE IF EXISTS public.ai_platforms;

-- 3. Helpers.
DROP FUNCTION IF EXISTS public.ff_ai_append_only();
DROP FUNCTION IF EXISTS public.ff_ai_host(text);
DROP FUNCTION IF EXISTS public.ff_ai_norm(text);

-- 4. The verification rule goes back to the 17 tables of 20261212100000.
DELETE FROM public.fulfillment_verification_rules WHERE table_name IN ('ai_prompt_sets', 'ai_tracked_questions');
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
