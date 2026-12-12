-- Rollback test for 20261213140000_fulfillment_expert_pitches. Run through
-- docs/fulfillment/evidence/2026-12-10-phase10/run_down_test.py, which stitches: BEFORE DOWN, the down file, AFTER DOWN.
-- Dev only. Ends by raising 'TEST RESULT: all N checks passed; rolled back', so nothing is kept.

-- ==== BEFORE DOWN ====
CREATE TEMP TABLE p10d_results (n serial, check_name text) ON COMMIT DROP;
CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p10d_results (check_name) VALUES (label);
END $$;
-- A synthetic client with an opportunity in each new stage, a task whose source is a pitch, and a published placement.
INSERT INTO public.clients (id, name, website_url) VALUES ('0fd00000-0000-4000-8000-00000000000a', 'ZZ Pitch Down Test', 'https://zz-p10d.invalid');
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('0fd00000-0000-4000-8000-00000000000a', 'authority', 'active');
INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary) VALUES
  ('0fd00000-0000-4000-8000-0000000000a2', '0fd00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Dan Down', false);
INSERT INTO public.authority_opportunities (id, client_id, opportunity_type, title, record_key, opportunity_stage, provider, outlet) VALUES
  ('0fd00000-0000-4000-8000-0000000000b1', '0fd00000-0000-4000-8000-00000000000a', 'media_feature', 'ZZ discovered', 'zz-p10d-discovered', 'discovered', 'featured', 'ZZ Outlet'),
  ('0fd00000-0000-4000-8000-0000000000b2', '0fd00000-0000-4000-8000-00000000000a', 'media_feature', 'ZZ qualified', 'zz-p10d-qualified', 'qualified', 'manual', NULL),
  ('0fd00000-0000-4000-8000-0000000000b3', '0fd00000-0000-4000-8000-00000000000a', 'media_feature', 'ZZ closed', 'zz-p10d-closed', 'closed', 'other', NULL),
  ('0fd00000-0000-4000-8000-0000000000b4', '0fd00000-0000-4000-8000-00000000000a', 'media_feature', 'ZZ proposed', 'zz-p10d-proposed', 'proposed', 'manual', NULL);
INSERT INTO public.expert_pitches (id, client_id, opportunity_id, entity_id) VALUES
  ('0fd00000-0000-4000-8000-0000000000c1', '0fd00000-0000-4000-8000-00000000000a', '0fd00000-0000-4000-8000-0000000000b1', '0fd00000-0000-4000-8000-0000000000a2');
INSERT INTO public.fulfillment_task_refs (id, client_id, module_key, title, acceptance_criteria, source_type, source_id, dedupe_key, clickup_list_id, mapping_version)
  VALUES ('0fd00000-0000-4000-8000-0000000000e1', '0fd00000-0000-4000-8000-00000000000a', 'authority', 'ZZ task', 'ok', 'expert_pitch', '0fd00000-0000-4000-8000-0000000000c1', 'zz-p10d-task-1', 'zz-list', 1);
INSERT INTO public.media_features (id, client_id, entity_id, publication, feature_url, coverage_type, pitch_id, record_key)
  VALUES ('0fd00000-0000-4000-8000-0000000000f1', '0fd00000-0000-4000-8000-00000000000a', '0fd00000-0000-4000-8000-0000000000a2', 'ZZ Pub', 'https://zz-p10d.invalid/p', 'expert_quote',
          '0fd00000-0000-4000-8000-0000000000c1', 'zz-p10d-feature');
CREATE TEMP TABLE p10d_before AS SELECT
  (SELECT count(*) FROM public.authority_entities) AS entities_all,
  (SELECT count(*) FROM public.media_features) AS features_all,
  (SELECT count(*) FROM public.authority_opportunities) AS opps_all,
  (SELECT count(*) FROM public.fulfillment_task_refs) AS tasks_all,
  (SELECT count(*) FROM public.fulfillment_audit_log) AS audit_all;
SELECT pg_temp.ok(to_regclass('public.expert_pitches') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'authority_opportunities' AND column_name = 'internal_notes'),
  'before the rollback the pitch table and the new opportunity columns exist');

-- ==== AFTER DOWN ====
SELECT pg_temp.ok(to_regclass('public.expert_pitches') IS NULL, 'the pitch table is gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
   AND (proname LIKE 'ff_pitch_%' OR proname IN ('fulfillment_propose_expert_match', 'fulfillment_save_pitch_draft', 'fulfillment_request_pitch_approval', 'fulfillment_approve_pitch_under_permission',
      'fulfillment_record_pitch_submission', 'fulfillment_record_pitch_outcome', 'fulfillment_withdraw_pitch', 'fulfillment_link_pitch_task', 'fulfillment_pitch_pipeline',
      'fulfillment_authority_building_summary', 'expert_portal_list_pitches', 'expert_portal_save_pitch_input', 'expert_portal_approve_pitch', 'expert_portal_decline_pitch',
      'ff_portal_pitches', 'ff_portal_pitch_run'))),
  'every pitch function is gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'media_features' AND column_name IN ('pitch_id', 'backlink_id'))
  AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'authority_opportunities'
                   AND column_name IN ('provider', 'opportunity_kind', 'outlet', 'request_summary', 'request_detail', 'internal_notes', 'source_link')),
  'the new columns are gone from media_features and authority_opportunities');
SELECT pg_temp.ok((SELECT count(*) FROM pg_proc WHERE proname IN ('fulfillment_upsert_authority_opportunity', 'fulfillment_update_authority_opportunity') AND pronamespace = 'public'::regnamespace) = 2
  AND has_function_privilege('authenticated', 'public.fulfillment_upsert_authority_opportunity(uuid,text,text,text,text,text,text,text,date,uuid,uuid[],text,text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.fulfillment_update_authority_opportunity(uuid,uuid,text,text,text,text,text,date,boolean,text,uuid,boolean,uuid[],text,text,timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fulfillment_upsert_authority_opportunity(uuid,text,text,text,text,text,text,text,date,uuid,uuid[],text,text)', 'EXECUTE'),
  'the two opportunity functions are back to their earlier signatures, with the same privileges');
SELECT pg_temp.ok((SELECT opportunity_stage FROM public.authority_opportunities WHERE id = '0fd00000-0000-4000-8000-0000000000b1') = 'proposed'
  AND (SELECT opportunity_stage FROM public.authority_opportunities WHERE id = '0fd00000-0000-4000-8000-0000000000b2') = 'proposed'
  AND (SELECT opportunity_stage FROM public.authority_opportunities WHERE id = '0fd00000-0000-4000-8000-0000000000b3') = 'dismissed'
  AND (SELECT opportunity_stage FROM public.authority_opportunities WHERE id = '0fd00000-0000-4000-8000-0000000000b4') = 'proposed',
  'discovered and qualified became proposed, closed became dismissed, proposed stayed');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'authority_opportunities_stage' AND pg_get_constraintdef(oid) LIKE '%discovered%'),
  'the earlier stage list is back');
SELECT pg_temp.ok((SELECT source_type = 'none' AND source_id IS NULL FROM public.fulfillment_task_refs WHERE id = '0fd00000-0000-4000-8000-0000000000e1')
  AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fulfillment_task_refs_source' AND pg_get_constraintdef(oid) LIKE '%expert_pitch%')
  AND pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'fulfillment_task_refs_source')) LIKE '%website_health_check%',
  'a task that pointed at a pitch lost its source, and the earlier source list is back');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.ff_record_type_info('expert_pitch')) AND public.ff_record_type_for_table('expert_pitches') IS NULL
  AND (SELECT table_name FROM public.ff_record_type_info('expert_image')) = 'authority_expert_images' AND public.ff_record_type_for_table('expert_permissions') = 'expert_permission',
  'record type expert_pitch is gone and the earlier ones still resolve');
SELECT pg_temp.ok(pg_get_functiondef('public.ff_portal_profile(uuid, uuid)'::regprocedure) NOT LIKE '%waiting_count%'
  AND pg_get_functiondef('public.ff_portal_profile(uuid, uuid)'::regprocedure) LIKE '%authority_expert_images%',
  'the portal profile is back to the images version (no waiting_count)');
SELECT pg_temp.ok(pg_get_functiondef('public.ff_agent_edit_demotes_verified()'::regprocedure) NOT LIKE '%pitch_id%', 'the agent edit guard is back to its earlier list');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_verification_rules WHERE (table_name, column_name) IN (('authority_opportunities', 'internal_notes'), ('media_features', 'pitch_id'))),
  'the verification rules of the new columns are gone');
SELECT pg_temp.ok((SELECT entities_all = (SELECT count(*) FROM public.authority_entities) AND features_all = (SELECT count(*) FROM public.media_features)
                          AND opps_all = (SELECT count(*) FROM public.authority_opportunities) AND tasks_all = (SELECT count(*) FROM public.fulfillment_task_refs)
                          AND audit_all <= (SELECT count(*) FROM public.fulfillment_audit_log) FROM p10d_before),
  'no entity, media feature, opportunity or task was lost, and the audit log kept every row');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.media_features WHERE id = '0fd00000-0000-4000-8000-0000000000f1'), 'the media feature a placement created is kept');
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p10d_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
