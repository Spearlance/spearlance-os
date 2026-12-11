-- Rollback test for 20261213130000_fulfillment_expert_images. Run through
-- docs/fulfillment/evidence/2026-12-10-phase9/run_down_test.py, which stitches: BEFORE DOWN, the down file, AFTER DOWN.
-- Dev only. Ends by raising 'TEST RESULT: all N checks passed; rolled back', so nothing is kept.

-- ==== BEFORE DOWN ====
CREATE TEMP TABLE i9d_results (n serial, check_name text) ON COMMIT DROP;
CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO i9d_results (check_name) VALUES (label);
END $$;
CREATE TEMP TABLE i9d_before AS SELECT
  (SELECT count(*) FROM public.authority_entities) AS entities_all,
  (SELECT count(*) FROM public.authority_expert_details) AS details_all,
  (SELECT count(*) FROM public.expert_portal_links) AS links_all,
  (SELECT count(*) FROM public.fulfillment_audit_log) AS audit_all;
SELECT pg_temp.ok(to_regclass('public.authority_expert_images') IS NOT NULL AND EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'expert-media'),
  'before the rollback the images table and the bucket exist');

-- ==== AFTER DOWN ====
SELECT pg_temp.ok(to_regclass('public.authority_expert_images') IS NULL, 'the images table is gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
   AND proname IN ('expert_portal_begin_image_upload', 'expert_portal_get_image_path', 'expert_portal_confirm_image_upload', 'expert_portal_update_image', 'expert_portal_remove_image', 'fulfillment_remove_expert_image')),
  'the six image functions are gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'expert-media'), 'the bucket is gone (it was empty)');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.ff_record_type_info('expert_image')) AND public.ff_record_type_for_table('authority_expert_images') IS NULL,
  'record type expert_image is gone');
SELECT pg_temp.ok((SELECT table_name FROM public.ff_record_type_info('expert_details')) = 'authority_expert_details' AND public.ff_record_type_for_table('expert_permissions') = 'expert_permission',
  'the earlier record types still resolve');
SELECT pg_temp.ok(pg_get_functiondef('public.ff_portal_profile(uuid, uuid)'::regprocedure) NOT LIKE '%authority_expert_images%'
  AND pg_get_functiondef('public.fulfillment_expert_overview(uuid, uuid)'::regprocedure) NOT LIKE '%authority_expert_images%'
  AND pg_get_functiondef('public.fulfillment_expert_overview(uuid, uuid)'::regprocedure) LIKE '%has_portal_link%',
  'the portal profile and the overview are back to what they were (the overview still carries the portal fields)');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_verification_rules WHERE table_name = 'authority_expert_images'), 'the verification rules of the table are gone');
SELECT pg_temp.ok((SELECT entities_all = (SELECT count(*) FROM public.authority_entities) AND details_all = (SELECT count(*) FROM public.authority_expert_details)
                          AND links_all = (SELECT count(*) FROM public.expert_portal_links) AND audit_all <= (SELECT count(*) FROM public.fulfillment_audit_log) FROM i9d_before),
  'no entity, expert details or link was lost, and the audit log kept every row');
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM i9d_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
