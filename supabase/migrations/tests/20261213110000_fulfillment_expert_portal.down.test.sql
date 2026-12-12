-- Test for supabase/migrations/down/20261213110000_fulfillment_expert_portal.down.sql
--
-- Not run on its own. docs/fulfillment/evidence/2026-12-10-phase8/run_down_test.py builds one
-- script from: BEGIN; <section BEFORE>; <the down file>; <section AFTER>; and it is run on Dev.
-- It ends by raising 'TEST RESULT: ... rolled back', so nothing is kept.

-- ==== BEFORE DOWN ====
CREATE TEMP TABLE p9d_before AS SELECT
  (SELECT count(*) FROM public.authority_entities) AS entities_all,
  (SELECT count(*) FROM public.authority_credentials) AS credentials_all,
  (SELECT count(*) FROM public.fulfillment_audit_log) AS audit_all;

-- ==== AFTER DOWN ====
CREATE TEMP TABLE p9d_results (n serial, check_name text) ON COMMIT DROP;
CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p9d_results (check_name) VALUES (label);
END $$;
SELECT pg_temp.ok(to_regclass('public.expert_portal_links') IS NULL AND to_regclass('public.expert_portal_sessions') IS NULL
  AND to_regclass('public.expert_portal_attempts') IS NULL AND to_regclass('public.expert_portal_link_hits') IS NULL, 'the four closed tables are gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND (proname LIKE 'expert\_portal\_%' OR proname LIKE 'ff\_portal\_%' OR proname LIKE '%expert\_portal\_link%' OR proname = 'fulfillment_reset_expert_portal_password')),
  'every portal function is gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'authority_entities_portal_link'), 'the entity trigger is gone');
SELECT pg_temp.ok(pg_get_functiondef('public.fulfillment_audit()'::regprocedure) NOT LIKE '%ff_actor_kind%', 'the audit function is back to what it was (no expert actor kind)');
SELECT pg_temp.ok(pg_get_functiondef('public.fulfillment_expert_overview(uuid, uuid)'::regprocedure) NOT LIKE '%portal%', 'the overview is back to what it was');
SELECT pg_temp.ok((SELECT entities_all = (SELECT count(*) FROM public.authority_entities) AND credentials_all = (SELECT count(*) FROM public.authority_credentials) FROM p9d_before),
  'no entity or credential was lost');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'authority_expert_details_audit') AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'authority_credentials_audit'),
  'the audit triggers of the expert records are still in place');
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p9d_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
