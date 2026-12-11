"""Builds one script from the down migration and its test, and prints it to stdout:

    BEGIN; <section BEFORE DOWN>; <the down file>; <section AFTER DOWN>; ROLLBACK;

Usage (Dev only):
    python run_down_test.py > down_test.sql                 # this migration alone
    python run_down_test.py chain > chain_test.sql          # interviews, pitches, images, portal and expert records, in that order
    bash .claude/tmp/devsql.sh -f down_test.sql

Both tests end with a RAISE, so the whole transaction is rolled back and the migrations stay applied.
The chain checks that each down file leaves the database ready for the next one (the order is documented in
docs/fulfillment/VERIFIED-EXPERTS.md): interviews (150000), pitches (140000), images (130000), portal (110000), expert records (100000).
"""
import os
import sys

root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))


def rd(path):
    return open(os.path.join(root, path), encoding="utf-8").read()


tests = rd("supabase/migrations/tests/20261213150000_fulfillment_expert_interviews.down.test.sql")
before = tests.split("-- ==== BEFORE DOWN ====")[1].split("-- ==== AFTER DOWN ====")[0]
after = tests.split("-- ==== AFTER DOWN ====")[1]

if len(sys.argv) > 1 and sys.argv[1] == "chain":
    names = ["20261213150000_fulfillment_expert_interviews", "20261213140000_fulfillment_expert_pitches", "20261213130000_fulfillment_expert_images",
             "20261213110000_fulfillment_expert_portal", "20261213100000_fulfillment_expert_records"]
    downs = "\n".join(f"-- ---- {n} ----\n" + rd(f"supabase/migrations/down/{n}.down.sql") for n in names)
    final = """
SELECT pg_temp.ok(to_regclass('public.expert_interviews') IS NULL AND to_regclass('public.expert_knowledge_items') IS NULL AND NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'expert-interviews'),
  'the chain removed the interview and knowledge tables and the recordings bucket');
SELECT pg_temp.ok(to_regclass('public.expert_pitches') IS NULL AND to_regclass('public.authority_expert_images') IS NULL
  AND to_regclass('public.expert_portal_links') IS NULL AND to_regclass('public.expert_permissions') IS NULL
  AND to_regclass('public.authority_expert_details') IS NULL, 'the chain removed the pitch, image, portal and expert-record tables');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND (proname LIKE 'expert_portal_%' OR proname LIKE 'ff_pitch_%' OR proname LIKE 'fulfillment_%pitch%')),
  'no portal or pitch function is left');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'expert-media') OR EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'expert-media'),
  'the photos bucket is gone, or kept because it still holds files (never orphaned)');
SELECT pg_temp.ok((SELECT count(*) FROM pg_proc WHERE proname IN ('fulfillment_upsert_authority_opportunity', 'fulfillment_update_authority_opportunity') AND pronamespace = 'public'::regnamespace) = 2,
  'the earlier opportunity functions are back, one signature each');
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p11d_results;
  RAISE EXCEPTION 'TEST RESULT: down migration chain applied cleanly; all % checks passed; rolled back', n;
END $$;
"""
    print("BEGIN;\n" + before + "\n" + downs + "\n" + final + "\nROLLBACK;")
else:
    down = rd("supabase/migrations/down/20261213150000_fulfillment_expert_interviews.down.sql")
    print("BEGIN;\n" + before + "\n" + down + "\n" + after + "\nROLLBACK;")
