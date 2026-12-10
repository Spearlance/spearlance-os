-- Role and tenant isolation test for 20261210100000_fulfillment_foundation.
--
-- Self-contained: creates two synthetic clients and one synthetic user per
-- role INSIDE a transaction, exercises the tables as each user through RLS
-- (not as the service role), and ROLLS BACK. It leaves nothing behind.
-- Any failed expectation raises and aborts. The last statement returns a
-- one-row summary when everything passed.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

-- Fixtures -----------------------------------------------------------------
INSERT INTO public.clients (id, name) VALUES
  ('0f000000-0000-4000-8000-00000000000a', 'ZZ Fulfillment Test A'),
  ('0f000000-0000-4000-8000-00000000000b', 'ZZ Fulfillment Test B');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f000000-0000-4000-8000-000000000001', 'ff-admin@test.invalid',    '{"role":"admin"}'),
  ('0f000000-0000-4000-8000-000000000002', 'ff-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f000000-0000-4000-8000-000000000003', 'ff-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f000000-0000-4000-8000-000000000004', 'ff-client-a@test.invalid', '{"role":"client"}');

-- FMM, designer and client user are all assigned to client A only.
UPDATE public.profiles
   SET associated_client_ids = ARRAY['0f000000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0f000000-0000-4000-8000-000000000002',
              '0f000000-0000-4000-8000-000000000003',
              '0f000000-0000-4000-8000-000000000004');

CREATE TEMP TABLE ff_results (n serial, check_name text) ON COMMIT DROP;
GRANT ALL ON ff_results TO authenticated, anon;
GRANT USAGE ON SEQUENCE ff_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO ff_results (check_name) VALUES (label);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.act_as(uid uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    CASE WHEN uid IS NULL THEN '{"role":"anon"}'
         ELSE json_build_object('sub', uid, 'role', 'authenticated')::text END, true);
$$;

-- Denied-write probe: true when the statement is refused or changes no row.
CREATE OR REPLACE FUNCTION pg_temp.denied(stmt text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  BEGIN
    EXECUTE stmt;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n = 0;
  EXCEPTION WHEN insufficient_privilege THEN
    RETURN true;
  END;
END $$;

-- Fixture: later seeds may have switched google_ads on in this database. The
-- checks below need one unavailable module, so it is switched off for the
-- length of this transaction (it rolls back).
UPDATE public.fulfillment_modules SET is_available = false WHERE module_key = 'google_ads';

-- 1. Admin: full read, write, and the rules the triggers enforce ------------
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;

SELECT pg_temp.ok((SELECT count(*) = 7 FROM public.fulfillment_modules), 'admin reads 7 catalogue modules');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f000000-0000-4000-8000-00000000000a', 'website', 'active'),
  ('0f000000-0000-4000-8000-00000000000a', 'seo',     'configured'),
  ('0f000000-0000-4000-8000-00000000000a', 'aeo',     'paused'),
  ('0f000000-0000-4000-8000-00000000000b', 'seo',     'active'),
  ('0f000000-0000-4000-8000-00000000000b', 'aeo',     'active');
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state, effective_from) VALUES
  ('0f000000-0000-4000-8000-00000000000a', 'authority', 'active', CURRENT_DATE + 30);
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state, effective_to) VALUES
  ('0f000000-0000-4000-8000-00000000000a', 'ai_visibility', 'active', CURRENT_DATE - 1);

SELECT pg_temp.ok((SELECT count(*) = 7 FROM public.client_fulfillment_modules
                   WHERE client_id::text LIKE '0f000000-%'), 'admin inserted and reads 7 entitlement rows');
SELECT pg_temp.ok((SELECT bool_and(updated_by = '0f000000-0000-4000-8000-000000000001')
                   FROM public.client_fulfillment_modules WHERE client_id::text LIKE '0f000000-%'),
                  'updated_by is stamped from the session, not the payload');

DO $$ BEGIN
  BEGIN
    INSERT INTO public.client_fulfillment_modules (client_id, module_key, state)
    VALUES ('0f000000-0000-4000-8000-00000000000a', 'google_ads', 'active');
    RAISE EXCEPTION 'FAILED: unavailable module was activated';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
SELECT pg_temp.ok(true, 'unavailable module (google_ads) cannot be activated');
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state)
VALUES ('0f000000-0000-4000-8000-00000000000a', 'google_ads', 'configured');
SELECT pg_temp.ok(true, 'unavailable module can still be prepared as configured');

DO $$ BEGIN
  BEGIN
    INSERT INTO public.client_fulfillment_modules (client_id, module_key, state)
    VALUES ('0f000000-0000-4000-8000-00000000000a', 'local_seo', 'bogus');
    RAISE EXCEPTION 'FAILED: invalid state accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
SELECT pg_temp.ok(true, 'invalid state rejected');

SELECT pg_temp.ok(pg_temp.denied($q$DELETE FROM public.client_fulfillment_modules WHERE client_id = '0f000000-0000-4000-8000-00000000000a'$q$),
                  'admin cannot delete entitlement rows (history is preserved)');

-- has_fulfillment_module as admin
SELECT pg_temp.ok(public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'website'),            'active module is entitled');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'seo'),            'configured module is not entitled');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'aeo'),            'paused module is not entitled');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'authority'),      'module not yet effective is not entitled');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'ai_visibility'),  'module past its end date is not entitled');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'local_seo'),      'unconfigured module is not entitled');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'nonexistent'),    'unknown module key is not entitled');

-- ClickUp mapping rules
DO $$ BEGIN
  BEGIN
    INSERT INTO public.client_clickup_mappings (client_id, board_url)
    VALUES ('0f000000-0000-4000-8000-00000000000a', 'https://evil.example.com/app.clickup.com/x');
    RAISE EXCEPTION 'FAILED: non-ClickUp board URL accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.client_clickup_mappings (client_id, board_url)
    VALUES ('0f000000-0000-4000-8000-00000000000a', 'javascript:alert(1)');
    RAISE EXCEPTION 'FAILED: javascript URL accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.client_clickup_mappings (client_id, mapping_state)
    VALUES ('0f000000-0000-4000-8000-00000000000a', 'verified');
    RAISE EXCEPTION 'FAILED: mapping verified without a board URL';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
SELECT pg_temp.ok(true, 'board URL must be an app.clickup.com https URL; verified needs a URL');

INSERT INTO public.client_clickup_mappings (client_id, workspace_id, folder_id, primary_list_id, board_url)
VALUES ('0f000000-0000-4000-8000-00000000000a', 'ws1', 'f1', 'l1', 'https://app.clickup.com/ws1/v/b/abc'),
       ('0f000000-0000-4000-8000-00000000000b', 'ws1', 'f2', 'l2', 'https://app.clickup.com/ws1/v/b/def');
UPDATE public.client_clickup_mappings SET mapping_state = 'verified'
 WHERE client_id = '0f000000-0000-4000-8000-00000000000a';
SELECT pg_temp.ok((SELECT mapping_state = 'verified' AND verified_by = '0f000000-0000-4000-8000-000000000001'
                          AND verified_at IS NOT NULL AND mapping_version = 1
                   FROM public.client_clickup_mappings WHERE client_id = '0f000000-0000-4000-8000-00000000000a'),
                  'verifying stamps verified_by and verified_at');
UPDATE public.client_clickup_mappings SET primary_list_id = 'l9'
 WHERE client_id = '0f000000-0000-4000-8000-00000000000a';
SELECT pg_temp.ok((SELECT mapping_state = 'unverified' AND verified_at IS NULL AND mapping_version = 2
                   FROM public.client_clickup_mappings WHERE client_id = '0f000000-0000-4000-8000-00000000000a'),
                  'changing an identifier bumps the version and drops verification');

SELECT pg_temp.ok((SELECT count(*) >= 11 FROM public.fulfillment_audit_log WHERE client_id::text LIKE '0f000000-%'),
                  'every entitlement and mapping change is in the audit log');
SELECT pg_temp.ok((SELECT bool_and(actor_id = '0f000000-0000-4000-8000-000000000001')
                   FROM public.fulfillment_audit_log WHERE client_id::text LIKE '0f000000-%'),
                  'audit rows record the acting user');
SELECT pg_temp.ok(pg_temp.denied($q$INSERT INTO public.fulfillment_audit_log (table_name, action) VALUES ('x', 'INSERT')$q$),
                  'admin cannot write the audit log directly');
SELECT pg_temp.ok(pg_temp.denied($q$DELETE FROM public.fulfillment_audit_log$q$), 'admin cannot delete audit rows');
SELECT pg_temp.ok(pg_temp.denied($q$UPDATE public.fulfillment_modules SET is_available = true$q$),
                  'admin cannot edit the module catalogue through the API');

-- 2. FMM assigned to client A only ------------------------------------------
RESET ROLE;
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;

SELECT pg_temp.ok((SELECT count(*) = 7 FROM public.fulfillment_modules), 'fmm reads the catalogue');
SELECT pg_temp.ok((SELECT count(*) = 6 FROM public.client_fulfillment_modules
                   WHERE client_id = '0f000000-0000-4000-8000-00000000000a'), 'fmm reads assigned client A');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.client_fulfillment_modules
                   WHERE client_id = '0f000000-0000-4000-8000-00000000000b'), 'fmm cannot read unassigned client B');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.client_clickup_mappings), 'fmm reads only client A mapping');
SELECT pg_temp.ok(public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'website'), 'fmm: entitled for assigned client');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000b', 'seo'), 'fmm: not entitled for unassigned client even though it is active');
SELECT pg_temp.ok(pg_temp.denied($q$INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('0f000000-0000-4000-8000-00000000000a', 'local_seo', 'configured')$q$), 'fmm cannot add a module');
SELECT pg_temp.ok(pg_temp.denied($q$UPDATE public.client_fulfillment_modules SET state = 'active' WHERE client_id = '0f000000-0000-4000-8000-00000000000a'$q$), 'fmm cannot change a module');
SELECT pg_temp.ok(pg_temp.denied($q$UPDATE public.client_clickup_mappings SET board_url = 'https://app.clickup.com/x'$q$), 'fmm cannot change a mapping');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.fulfillment_audit_log), 'fmm cannot read the audit log');

-- 3. Web designer assigned to client A (D1: excluded) -------------------------
RESET ROLE;
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000003');
SET LOCAL ROLE authenticated;

SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.fulfillment_modules), 'designer cannot read the catalogue');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.client_fulfillment_modules), 'designer cannot read entitlements');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.client_clickup_mappings), 'designer cannot read mappings');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'website'), 'designer is never entitled');
SELECT pg_temp.ok(pg_temp.denied($q$INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('0f000000-0000-4000-8000-00000000000a', 'local_seo', 'configured')$q$), 'designer cannot write');

-- 4. Client user of client A --------------------------------------------------
RESET ROLE;
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000004');
SET LOCAL ROLE authenticated;

SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.fulfillment_modules), 'client user cannot read the catalogue');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.client_fulfillment_modules), 'client user cannot read own client entitlements');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.client_clickup_mappings), 'client user cannot read mappings');
SELECT pg_temp.ok(NOT public.has_fulfillment_module('0f000000-0000-4000-8000-00000000000a', 'website'), 'client user is never entitled');
SELECT pg_temp.ok(pg_temp.denied($q$UPDATE public.client_fulfillment_modules SET state = 'active'$q$), 'client user cannot write');
SELECT pg_temp.ok(pg_temp.denied($q$INSERT INTO public.client_clickup_mappings (client_id) VALUES ('0f000000-0000-4000-8000-00000000000a')$q$), 'client user cannot add a mapping');

-- 5. Anonymous (public key only) ---------------------------------------------
RESET ROLE;
SELECT pg_temp.act_as(NULL);
SET LOCAL ROLE anon;

SELECT pg_temp.ok(pg_temp.denied($q$SELECT 1 FROM public.fulfillment_modules$q$)
                  AND NOT has_table_privilege('anon', 'public.fulfillment_modules', 'SELECT'), 'anon has no grant on the catalogue');
SELECT pg_temp.ok(NOT has_table_privilege('anon', 'public.client_fulfillment_modules', 'SELECT,INSERT,UPDATE,DELETE'), 'anon has no grant on entitlements');
SELECT pg_temp.ok(NOT has_table_privilege('anon', 'public.client_clickup_mappings', 'SELECT,INSERT,UPDATE,DELETE'), 'anon has no grant on mappings');
SELECT pg_temp.ok(NOT has_table_privilege('anon', 'public.fulfillment_audit_log', 'SELECT,INSERT,UPDATE,DELETE'), 'anon has no grant on the audit log');
SELECT pg_temp.ok(NOT has_function_privilege('anon', 'public.has_fulfillment_module(uuid, text)', 'EXECUTE'), 'anon cannot call has_fulfillment_module');

RESET ROLE;
SELECT count(*) AS checks_passed, 'ALL PASSED' AS result FROM ff_results;

ROLLBACK;
