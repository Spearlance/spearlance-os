-- Down for 20261213100000_fulfillment_expert_records.sql.
--
-- Lost when this runs: every expert details row, expert permission and expert
-- service link, and the evidence_url of every credential. The audit rows and
-- verification history are kept (fulfillment_audit_log and fulfillment_verifications
-- are not touched). Export first if any of it matters. The Fulfillment edge
-- functions must not be offering the expert operations (opsExperts.ts) when this runs.
--
-- The one rewrite: a profile whose type is one of the four added values becomes
-- 'other', and a media feature whose coverage is one of the two added values becomes
-- 'other', so the original lists can be restored. Nothing else in existing tables is changed.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261213100000';
-- Afterwards: delete from public.feature_flags where key = 'fulfillment_experts';  (done below)

-- 1. Functions.
DROP FUNCTION IF EXISTS public.fulfillment_revoke_expert_permission(uuid,uuid,text);
DROP FUNCTION IF EXISTS public.fulfillment_record_expert_permission(uuid,uuid,text,text,text,date,date,boolean,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_set_expert_services(uuid,uuid,uuid[]);
DROP FUNCTION IF EXISTS public.fulfillment_update_media_feature(uuid,uuid,text,text,text,text,date,boolean,uuid,boolean,uuid[],text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_media_feature(uuid,text,text,uuid,text,text,date,uuid[],text,text,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_update_authority_membership(uuid,uuid,text,text,text,text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_authority_membership(uuid,uuid,text,text,text,text,text,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_update_authority_credential(uuid,uuid,text,text,text,text,text,date,boolean,date,boolean,text,text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_authority_credential(uuid,uuid,text,text,text,text,text,date,date,text,text,text,text,text);
DROP FUNCTION IF EXISTS public.fulfillment_save_expert_details(uuid,uuid,text,text,text,text,uuid,boolean,text[],text,text,text,text,timestamp with time zone);
DROP FUNCTION IF EXISTS public.fulfillment_expert_overview(uuid,uuid);
DROP FUNCTION IF EXISTS public.fulfillment_expert_has_permission(uuid,uuid,text,date);

-- 2. Triggers on existing tables, then the new tables (dropping a table drops its triggers and policies).
DROP TRIGGER IF EXISTS authority_entities_keep_expert_type ON public.authority_entities;
DROP TABLE IF EXISTS public.authority_expert_services;
DROP TABLE IF EXISTS public.expert_permissions;
DROP TABLE IF EXISTS public.authority_expert_details;
DROP FUNCTION IF EXISTS public.ff_keep_expert_entity_type();
DROP FUNCTION IF EXISTS public.ff_require_expert_entity();
DROP FUNCTION IF EXISTS public.ff_patch_url(text,text,text);

-- 3. Verification rules and record types go back to the previous lists.
DELETE FROM public.fulfillment_verification_rules WHERE table_name = 'authority_expert_details';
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
REVOKE ALL ON FUNCTION public.ff_record_type_info(text) FROM PUBLIC, anon, authenticated;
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
  END;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_for_table(text) FROM PUBLIC, anon, authenticated;

-- 4. Existing tables: the three record_key indexes, the two lists, the new column.
DROP INDEX IF EXISTS public.authority_credentials_client_record_key;
DROP INDEX IF EXISTS public.authority_memberships_client_record_key;
DROP INDEX IF EXISTS public.media_features_client_record_key;

ALTER TABLE public.authority_entity_profiles DROP CONSTRAINT IF EXISTS authority_entity_profiles_type;
UPDATE public.authority_entity_profiles SET profile_type = 'other'
 WHERE profile_type IN ('author_bio', 'official_bio', 'podcast_profile', 'expert_platform');
ALTER TABLE public.authority_entity_profiles ADD CONSTRAINT authority_entity_profiles_type CHECK (profile_type IN
  ('social', 'directory', 'professional', 'licensing', 'knowledge_base', 'review_site', 'other'));

ALTER TABLE public.media_features DROP CONSTRAINT IF EXISTS media_features_type;
UPDATE public.media_features SET coverage_type = 'other' WHERE coverage_type IN ('earned_editorial', 'expert_quote');
ALTER TABLE public.media_features ADD CONSTRAINT media_features_type CHECK (coverage_type IN
  ('feature', 'mention', 'interview', 'guest_post', 'press_release', 'podcast', 'other'));

ALTER TABLE public.authority_credentials DROP CONSTRAINT IF EXISTS authority_credentials_evidence_url;
ALTER TABLE public.authority_credentials DROP COLUMN IF EXISTS evidence_url;

-- 5. The flag.
DELETE FROM public.feature_flags WHERE key = 'fulfillment_experts';
