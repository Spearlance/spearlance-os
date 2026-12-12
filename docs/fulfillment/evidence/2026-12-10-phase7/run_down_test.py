"""Builds one script from the down migration and its test, and prints it to stdout:

    BEGIN; <section BEFORE DOWN>; <the down file>; <section AFTER DOWN>; ROLLBACK;

Usage (Dev only):
    python run_down_test.py > down_test.sql
    bash .claude/tmp/devsql.sh -f down_test.sql

The test ends with a RAISE, so the whole transaction is rolled back and the migration stays applied.
"""
import os

root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
tests = open(os.path.join(root, "supabase/migrations/tests/20261213100000_fulfillment_expert_records.down.test.sql"), encoding="utf-8").read()
down = open(os.path.join(root, "supabase/migrations/down/20261213100000_fulfillment_expert_records.down.sql"), encoding="utf-8").read()
before = tests.split("-- ==== BEFORE DOWN ====")[1].split("-- ==== AFTER DOWN ====")[0]
after = tests.split("-- ==== AFTER DOWN ====")[1]
print("BEGIN;\n" + before + "\n" + down + "\n" + after + "\nROLLBACK;")
