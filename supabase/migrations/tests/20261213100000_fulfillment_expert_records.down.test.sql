-- Test for supabase/migrations/down/20261213100000_fulfillment_expert_records.down.sql
--
-- Not run on its own. docs/fulfillment/evidence/2026-12-10-phase7/run_down_test.py builds one
-- script from: BEGIN; <section BEFORE>; <the down file>; <section AFTER>; and it is run on Dev.
-- The script ends by raising 'TEST RESULT: ... rolled back', so nothing is kept: the down
-- migration is proven to apply cleanly to Dev's current data and is then rolled back.

-- ==== BEFORE DOWN ====
CREATE TEMP TABLE p8d_before AS SELECT
  (SELECT count(*) FROM public.authority_entity_profiles) AS profiles_all,
  (SELECT count(*) FROM public.media_features) AS media_all,
  (SELECT count(*) FROM public.authority_credentials) AS credentials_all,
  (SELECT count(*) FROM public.authority_memberships) AS memberships_all,
  (SELECT count(*) FROM public.authority_entities) AS entities_all,
  (SELECT count(*) FROM public.fulfillment_audit_log) AS audit_all,
  (SELECT count(*) FROM public.fulfillment_verifications) AS verifications_all;

-- ==== AFTER DOWN ====
CREATE TEMP TABLE p8d_results (n serial, check_name text) ON COMMIT DROP;
CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p8d_results (check_name) VALUES (label);
END $$;

SELECT pg_temp.ok(to_regclass('public.authority_expert_details') IS NULL AND to_regclass('public.expert_permissions') IS NULL
  AND to_regclass('public.authority_expert_services') IS NULL, 'the three new tables are gone');
SELECT pg_temp.ok((SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN (
  'fulfillment_expert_overview', 'fulfillment_expert_has_permission', 'fulfillment_save_expert_details', 'fulfillment_upsert_authority_credential',
  'fulfillment_update_authority_credential', 'fulfillment_upsert_authority_membership', 'fulfillment_update_authority_membership',
  'fulfillment_upsert_media_feature', 'fulfillment_update_media_feature', 'fulfillment_set_expert_services',
  'fulfillment_record_expert_permission', 'fulfillment_revoke_expert_permission', 'ff_patch_url', 'ff_require_expert_entity',
  'ff_keep_expert_entity_type')) = 0, 'all fifteen new functions are gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.feature_flags WHERE key = 'fulfillment_experts'), 'the flag row is gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'authority_credentials' AND column_name = 'evidence_url'),
  'authority_credentials.evidence_url is gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'authority_entities_keep_expert_type')
  AND NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname IN ('authority_credentials_client_record_key', 'authority_memberships_client_record_key', 'media_features_client_record_key')),
  'the entity-type trigger and the three record_key indexes are gone');
SELECT pg_temp.ok((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'authority_entity_profiles_type') NOT LIKE '%author_bio%'
  AND (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'media_features_type') NOT LIKE '%expert_quote%'
  AND (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'authority_entity_profiles_type') LIKE '%review_site%'
  AND (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'media_features_type') LIKE '%press_release%',
  'both value lists are back to their original members');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_entity_profiles) = (SELECT profiles_all FROM p8d_before)
  AND (SELECT count(*) FROM public.media_features) = (SELECT media_all FROM p8d_before)
  AND (SELECT count(*) FROM public.authority_credentials) = (SELECT credentials_all FROM p8d_before)
  AND (SELECT count(*) FROM public.authority_memberships) = (SELECT memberships_all FROM p8d_before)
  AND (SELECT count(*) FROM public.authority_entities) = (SELECT entities_all FROM p8d_before),
  'no profile, media feature, credential, membership or entity row was lost');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_audit_log) >= (SELECT audit_all FROM p8d_before)
  AND (SELECT count(*) FROM public.fulfillment_verifications) >= (SELECT verifications_all FROM p8d_before),
  'the audit log and the verification history are kept');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.ff_record_type_info('expert_details')) AND NOT EXISTS (SELECT 1 FROM public.ff_record_type_info('expert_permission'))
  AND (SELECT count(*) FROM (VALUES ('keyword'), ('keyword_target_page'), ('technical_seo_issue'), ('website_page'), ('buyer_question'), ('authority_entity'),
    ('authority_profile'), ('authority_membership'), ('authority_credential'), ('business_citation'), ('maps_listing'), ('media_feature'), ('authority_project'),
    ('authority_review'), ('backlink'), ('authority_opportunity'), ('client_domain'), ('tool'), ('client_contact'), ('business_info')) v (t)
    WHERE EXISTS (SELECT 1 FROM public.ff_record_type_info(v.t))) = 20,
  'ff_record_type_info is back to the 20 earlier record types');
SELECT pg_temp.ok(public.ff_record_type_for_table('authority_expert_details') IS NULL AND public.ff_record_type_for_table('expert_permissions') IS NULL
  AND public.ff_record_type_for_table('ai_prompt_sets') = 'ai_prompt_set' AND public.ff_record_type_for_table('keywords') = 'keyword',
  'ff_record_type_for_table is back to the earlier list (AI Visibility types kept)');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_verification_rules WHERE table_name = 'authority_expert_details')
  AND (SELECT count(*) FROM public.fulfillment_verification_rules WHERE table_name = 'authority_credentials') > 0,
  'the expert details rules are gone and the earlier rules are untouched');
SELECT pg_temp.ok(to_regprocedure('public.fulfillment_upsert_authority_profile(uuid,uuid,text,text,text,text,text,text,text)') IS NOT NULL
  AND to_regprocedure('public.fulfillment_set_verification(uuid,text,uuid,text,text,text)') IS NOT NULL
  AND to_regprocedure('public.fulfillment_record_history(uuid,text,uuid,integer)') IS NOT NULL
  AND to_regprocedure('public.ff_agent_edit_demotes_verified()') IS NOT NULL
  AND to_regprocedure('public.fulfillment_authority_graph(uuid)') IS NOT NULL,
  'the earlier functions are all still there');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'authority_credentials_agent_edit_guard')
  AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'media_features_audit'),
  'the earlier guard and audit triggers on credentials and media features are still there');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p8d_results;
  RAISE EXCEPTION 'TEST RESULT: down migration applied cleanly; all % checks passed; rolled back', n;
END $$;
