-- Rollback test for 20261213150000_fulfillment_expert_interviews. Run through
-- docs/fulfillment/evidence/2026-12-11-phase11/run_down_test.py, which stitches: BEFORE DOWN, the down file, AFTER DOWN.
-- Dev only. Ends by raising 'TEST RESULT: all N checks passed; rolled back', so nothing is kept.

-- ==== BEFORE DOWN ====
CREATE TEMP TABLE p11d_results (n serial, check_name text) ON COMMIT DROP;
CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p11d_results (check_name) VALUES (label);
END $$;
-- A synthetic client with an expert, a recording permission, an interview with a transcript, statements and a pitch that relies on one.
INSERT INTO public.clients (id, name, website_url) VALUES ('0ff00000-0000-4000-8000-00000000000a', 'ZZ Interview Down Test', 'https://zz-p11d.invalid');
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('0ff00000-0000-4000-8000-00000000000a', 'authority', 'active');
INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary) VALUES
  ('0ff00000-0000-4000-8000-0000000000a2', '0ff00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Dan Down', false),
  ('0ff00000-0000-4000-8000-0000000000a3', '0ff00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Eve Down', false);
INSERT INTO public.expert_permissions (id, client_id, entity_id, permission_type, status, granted_on) VALUES
  ('0ff00000-0000-4000-8000-0000000000e1', '0ff00000-0000-4000-8000-00000000000a', '0ff00000-0000-4000-8000-0000000000a2', 'interview_recording', 'granted', CURRENT_DATE - 1),
  ('0ff00000-0000-4000-8000-0000000000e2', '0ff00000-0000-4000-8000-00000000000a', '0ff00000-0000-4000-8000-0000000000a3', 'interview_recording', 'granted', CURRENT_DATE - 1),
  ('0ff00000-0000-4000-8000-0000000000e3', '0ff00000-0000-4000-8000-00000000000a', '0ff00000-0000-4000-8000-0000000000a3', 'other', 'granted', CURRENT_DATE - 1);
UPDATE public.expert_permissions SET scope_note = 'Anything else' WHERE id = '0ff00000-0000-4000-8000-0000000000e3';
INSERT INTO public.expert_interviews (id, client_id, entity_id, title, transcript_text, transcript_source, transcript_status)
  VALUES ('0ff00000-0000-4000-8000-0000000000b1', '0ff00000-0000-4000-8000-00000000000a', '0ff00000-0000-4000-8000-0000000000a2', 'ZZ Down interview', 'We talked about rollbacks.', 'pasted', 'ready');
INSERT INTO public.expert_knowledge_items (id, client_id, entity_id, interview_id, statement, statement_hash, proposed_by_kind)
  VALUES ('0ff00000-0000-4000-8000-0000000000c1', '0ff00000-0000-4000-8000-00000000000a', '0ff00000-0000-4000-8000-0000000000a2', '0ff00000-0000-4000-8000-0000000000b1', 'Rollbacks should be tested.', 'x', 'agent');
INSERT INTO public.authority_opportunities (id, client_id, opportunity_type, title, record_key, provider, outlet)
  VALUES ('0ff00000-0000-4000-8000-0000000000d1', '0ff00000-0000-4000-8000-00000000000a', 'media_feature', 'ZZ opp', 'zz-p11d-opp', 'manual', 'ZZ Outlet');
INSERT INTO public.expert_pitches (id, client_id, opportunity_id, entity_id, knowledge_item_ids)
  VALUES ('0ff00000-0000-4000-8000-0000000000f1', '0ff00000-0000-4000-8000-00000000000a', '0ff00000-0000-4000-8000-0000000000d1', '0ff00000-0000-4000-8000-0000000000a2', ARRAY['0ff00000-0000-4000-8000-0000000000c1'::uuid]);
CREATE TEMP TABLE p11d_before AS SELECT
  (SELECT count(*) FROM public.authority_entities) AS entities_all,
  (SELECT count(*) FROM public.expert_pitches) AS pitches_all,
  (SELECT count(*) FROM public.authority_opportunities) AS opps_all,
  (SELECT count(*) FROM public.fulfillment_audit_log) AS audit_all,
  (SELECT count(*) FROM public.expert_permissions WHERE permission_type <> 'interview_recording') AS perms_other;
SELECT pg_temp.ok(to_regclass('public.expert_interviews') IS NOT NULL AND to_regclass('public.expert_knowledge_items') IS NOT NULL
  AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'expert_pitches' AND column_name = 'knowledge_item_ids')
  AND EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'expert-interviews'),
  'before the rollback the two tables, the pitch column and the bucket exist');

-- ==== AFTER DOWN ====
SELECT pg_temp.ok(to_regclass('public.expert_interviews') IS NULL AND to_regclass('public.expert_knowledge_items') IS NULL, 'the interview and knowledge tables are gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
   AND proname IN ('expert_portal_list_knowledge', 'expert_portal_review_knowledge', 'ff_portal_knowledge_run', 'ff_portal_knowledge', 'ff_portal_waiting',
      'fulfillment_save_expert_interview', 'fulfillment_get_expert_interview', 'fulfillment_list_expert_interviews', 'fulfillment_set_interview_transcript',
      'fulfillment_begin_interview_media_upload', 'fulfillment_confirm_interview_media_upload', 'fulfillment_remove_interview_media', 'fulfillment_get_interview_media_path', 'fulfillment_get_interview_media_pending',
      'fulfillment_purge_expired_interview_media', 'fulfillment_propose_knowledge_items', 'fulfillment_update_knowledge_item', 'fulfillment_review_knowledge_item',
      'fulfillment_list_expert_knowledge', 'ff_knowledge_apply', 'ff_knowledge_view', 'ff_knowledge_check', 'ff_knowledge_guard', 'ff_knowledge_hash', 'ff_interview_view',
      'ff_interview_log', 'ff_interview_recording_allowed', 'ff_excerpt_in_transcript', 'ff_norm_text')),
  'every function this migration added is gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'expert_pitches' AND column_name = 'knowledge_item_ids')
  AND to_regclass('public.expert_pitches') IS NOT NULL, 'the pitch column is gone and the pitch table is untouched');
SELECT pg_temp.ok((SELECT count(*) FROM pg_proc WHERE proname = 'fulfillment_save_pitch_draft' AND pronamespace = 'public'::regnamespace) = 1
  AND has_function_privilege('authenticated', 'public.fulfillment_save_pitch_draft(uuid,uuid,text,timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fulfillment_save_pitch_draft(uuid,uuid,text,timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.fulfillment_save_pitch_draft(uuid,uuid,text,timestamptz)', 'EXECUTE'),
  'the pitch draft function is back to its four-argument signature with the same privileges');
SELECT pg_temp.ok(pg_get_functiondef('public.ff_pitch_view(uuid, uuid)'::regprocedure) NOT LIKE '%unverified_knowledge_count%'
  AND pg_get_functiondef('public.ff_portal_profile(uuid, uuid)'::regprocedure) NOT LIKE '%waiting_knowledge%'
  AND pg_get_functiondef('public.ff_portal_profile(uuid, uuid)'::regprocedure) LIKE '%waiting_count%'
  AND pg_get_functiondef('public.ff_portal_pitch_run(uuid, uuid, uuid, text, jsonb)'::regprocedure) NOT LIKE '%ff_portal_waiting%'
  AND pg_get_functiondef('public.expert_portal_list_pitches(text, text)'::regprocedure) NOT LIKE '%ff_portal_waiting%',
  'the pitch view and the portal functions are back to the pitches version (waiting count of pitches only)');
SELECT pg_temp.ok(pg_get_functiondef('public.fulfillment_audit()'::regprocedure) NOT LIKE '%transcript_text%' AND pg_get_functiondef('public.fulfillment_audit()'::regprocedure) LIKE '%full_content%'
  AND pg_get_functiondef('public.fulfillment_audit()'::regprocedure) LIKE '%expert%', 'the audit function is back to the portal version');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.ff_record_type_info('expert_interview')) AND NOT EXISTS (SELECT 1 FROM public.ff_record_type_info('expert_knowledge_item'))
  AND public.ff_record_type_for_table('expert_interviews') IS NULL AND public.ff_record_type_for_table('expert_knowledge_items') IS NULL
  AND (SELECT table_name FROM public.ff_record_type_info('expert_pitch')) = 'expert_pitches' AND (SELECT table_name FROM public.ff_record_type_info('expert_image')) = 'authority_expert_images'
  AND public.ff_record_type_for_table('expert_pitches') = 'expert_pitch',
  'the two new record types are gone and the earlier ones still resolve');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'expert_permissions_type' AND pg_get_constraintdef(oid) LIKE '%interview_recording%')
  AND pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'expert_permissions_type')) LIKE '%headshot_use%',
  'the earlier permission type list is back');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.expert_permissions WHERE permission_type = 'interview_recording')
  AND (SELECT permission_type FROM public.expert_permissions WHERE id = '0ff00000-0000-4000-8000-0000000000e1') = 'other'
  AND (SELECT scope_note FROM public.expert_permissions WHERE id = '0ff00000-0000-4000-8000-0000000000e1') LIKE '%interview recording%'
  AND NOT EXISTS (SELECT 1 FROM public.expert_permissions WHERE id = '0ff00000-0000-4000-8000-0000000000e2'),
  'a recording permission became "other" with a note, or was removed where the expert already had an active "other" permission');
SELECT pg_temp.ok(pg_get_functiondef('public.fulfillment_record_expert_permission(uuid,uuid,text,text,text,date,date,boolean,text,text)'::regprocedure) NOT LIKE '%interview_recording%',
  'the permission function is back to the earlier list of types');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'expert-interviews'), 'the (empty) recordings bucket is gone');
SELECT pg_temp.ok((SELECT entities_all = (SELECT count(*) FROM public.authority_entities) AND pitches_all = (SELECT count(*) FROM public.expert_pitches)
                          AND opps_all = (SELECT count(*) FROM public.authority_opportunities) AND audit_all <= (SELECT count(*) FROM public.fulfillment_audit_log)
                          AND perms_other + 1 = (SELECT count(*) FROM public.expert_permissions WHERE permission_type <> 'interview_recording') FROM p11d_before),
  'no entity, pitch or opportunity was lost, and the audit log kept every row');
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p11d_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
