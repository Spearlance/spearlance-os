-- Behaviour and isolation test for 20261215100000_fulfillment_site_edit_log.
--
-- Self-contained: creates synthetic clients, people, agents and sites INSIDE a
-- transaction, exercises the functions as each of them, and rolls back. Nothing
-- is kept. Any failed expectation raises 'FAILED: <what>'. A clean run ends by
-- raising 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0fb00000-0000-4000-8000-00000000000a', 'ZZ Edit Log Test A', 'https://zz-ela.invalid'),
  ('0fb00000-0000-4000-8000-00000000000b', 'ZZ Edit Log Test B', 'https://zz-elb.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0fb00000-0000-4000-8000-000000000001', 'el-admin@test.invalid',   '{"role":"admin"}'),
  ('0fb00000-0000-4000-8000-000000000002', 'el-fmm-a@test.invalid',   '{"role":"fmm"}'),
  ('0fb00000-0000-4000-8000-000000000003', 'el-client@test.invalid',  '{"role":"client"}'),
  ('0fb00000-0000-4000-8000-000000000005', 'el-agent-a@test.invalid', '{"role":"client"}'),
  ('0fb00000-0000-4000-8000-000000000007', 'el-agent-b@test.invalid', '{"role":"client"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0fb00000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0fb00000-0000-4000-8000-000000000002', '0fb00000-0000-4000-8000-000000000003');

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0fb00000-0000-4000-8000-000000000005', 'zz-el-agent-a', 'Edit log test agent A'),
  ('0fb00000-0000-4000-8000-000000000007', 'zz-el-agent-b', 'Edit log test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0fb00000-0000-4000-8000-000000000005', '0fb00000-0000-4000-8000-00000000000a'),
  ('0fb00000-0000-4000-8000-000000000007', '0fb00000-0000-4000-8000-00000000000b');

INSERT INTO public.monitored_sites (client_id, site_url, platform, platform_site_id, monitoring_state) VALUES
  ('0fb00000-0000-4000-8000-00000000000a', 'https://zz-ela.invalid/', 'duda', 'zzela001', 'active'),
  ('0fb00000-0000-4000-8000-00000000000a', 'https://zz-ela-old.invalid/', 'duda', 'zzela002', 'paused'),
  ('0fb00000-0000-4000-8000-00000000000b', 'https://zz-elb.invalid/', 'duda', 'zzelb001', 'active');

CREATE TEMP TABLE el_results (n serial PRIMARY KEY, check_name text NOT NULL) ON COMMIT DROP;
GRANT ALL ON el_results TO authenticated, anon;
GRANT USAGE ON SEQUENCE el_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO el_results (check_name) VALUES (label);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.act_as(uid uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
CREATE OR REPLACE FUNCTION pg_temp.code(stmt text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
    RETURN 'OK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FF|%' THEN RETURN split_part(SQLERRM, '|', 2); END IF;
    RETURN SQLSTATE;
  END;
END $$;

--   A = '...00a' (site zzela001 active, zzela002 paused)   B = '...00b' (site zzelb001)
--   admin 001, FMM for A 002, client user 003, agent A 005, agent B 007
--   edit keys: 0fb0e000-...-0001 and so on

SET LOCAL ROLE authenticated;

-- 1. Direct table access is closed --------------------------------------------------------------
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.site_edit_log') = '42501', 'an admin cannot read the log table directly');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.site_edit_log (client_id, site_id, edit_key, phase, operation, summary, actor_id, actor_kind)
  VALUES ('0fb00000-0000-4000-8000-00000000000a', 'zzela001', gen_random_uuid(), 'intent', 'update', 'direct insert', '0fb00000-0000-4000-8000-000000000001', 'admin')$q$) = '42501',
  'nobody can insert a log row directly');

-- 2. Who may write ------------------------------------------------------------------------------
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzela001', '0fb0e000-0000-4000-8000-000000000001', 'intent', 'update', 'Update 1 element', NULL, 'page-1', 'home', 'agent_pre_edit_1', '{"changes":[{"path":"data.content","before":"a","after":"b"}]}'::jsonb, 'zz-el-session', 'dev')$q$) = 'OK',
  'an agent records an intent for an active site of its own client');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzela001', '0fb0e000-0000-4000-8000-000000000001', 'intent', 'update', 'Update 1 element again')$q$) = 'CONFLICT',
  'the same intent cannot be recorded twice');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzela001', '0fb0e000-0000-4000-8000-000000000001', 'result', 'update', 'Update 1 element', 'applied')$q$) = 'OK',
  'the agent records the result of its own intent');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzela001', '0fb0e000-0000-4000-8000-000000000002', 'result', 'update', 'No intent', 'applied')$q$) = 'CONFLICT',
  'a result without an intent is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzela001', '0fb0e000-0000-4000-8000-000000000003', 'intent', 'update', 'With outcome', 'applied')$q$) = 'INVALID_INPUT',
  'an intent cannot carry an outcome');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzela002', '0fb0e000-0000-4000-8000-000000000004', 'intent', 'update', 'Paused site')$q$) = 'FORBIDDEN',
  'a site that is not active is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzelb001', '0fb0e000-0000-4000-8000-000000000005', 'intent', 'update', 'Other client site')$q$) = 'FORBIDDEN',
  'a site of another client is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000b', 'zzelb001', '0fb0e000-0000-4000-8000-000000000006', 'intent', 'update', 'Other client')$q$) = 'FORBIDDEN',
  'an agent cannot record for a client it does not hold');

SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzela001', '0fb0e000-0000-4000-8000-000000000001', 'result', 'update', 'Someone else result', 'failed')$q$) = 'FORBIDDEN',
  'another agent cannot record against client A at all');

SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_edit('0fb00000-0000-4000-8000-00000000000a', 'zzela001', '0fb0e000-0000-4000-8000-000000000007', 'intent', 'update', 'Manager write')$q$) = 'FORBIDDEN',
  'a fulfillment manager cannot write log rows');
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_site_edits('0fb00000-0000-4000-8000-00000000000a')$q$) = 'FORBIDDEN', 'a client user cannot read the log');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_site_edits('0fb00000-0000-4000-8000-00000000000a')$q$) = '42501', 'a signed-out caller cannot call the functions');
RESET ROLE;
SET LOCAL ROLE authenticated;

-- 3. Reading ------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000002');
SELECT pg_temp.ok((SELECT jsonb_array_length(public.fulfillment_list_site_edits('0fb00000-0000-4000-8000-00000000000a') -> 'edits') = 2), 'the manager of client A reads both rows');
SELECT pg_temp.ok((SELECT (public.fulfillment_list_site_edits('0fb00000-0000-4000-8000-00000000000a') #> '{edits,0}') ? 'details') IS FALSE, 'details are left out unless asked for');
SELECT pg_temp.ok((SELECT public.fulfillment_list_site_edits('0fb00000-0000-4000-8000-00000000000a', NULL, 50, NULL, true) #>> '{edits,1,details,changes,0,after}') = 'b', 'details carry the before and after values');
SELECT pg_temp.ok((SELECT public.fulfillment_list_site_edits('0fb00000-0000-4000-8000-00000000000a') #>> '{edits,0,actor_name}') = 'Edit log test agent A', 'the entry names the agent');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_site_edits('0fb00000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN', 'the manager of A cannot read client B');
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_site_edits('0fb00000-0000-4000-8000-00000000000a')$q$) = 'FORBIDDEN', 'agent B cannot read client A');

-- 4. Nothing changes a row, whoever asks --------------------------------------------------------
RESET ROLE;
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.site_edit_log SET summary = 'tampered' WHERE site_id = 'zzela001'$q$) = 'CONFLICT', 'the database owner cannot update a row');
SELECT pg_temp.ok(pg_temp.code($q$DELETE FROM public.site_edit_log WHERE site_id = 'zzela001'$q$) = 'CONFLICT', 'the database owner cannot delete a row');
SELECT pg_temp.ok(pg_temp.code('TRUNCATE public.site_edit_log') = 'CONFLICT', 'the database owner cannot truncate the log');
DELETE FROM public.clients WHERE id = '0fb00000-0000-4000-8000-00000000000a';
SELECT pg_temp.ok((SELECT count(*) = 2 FROM public.site_edit_log WHERE client_id = '0fb00000-0000-4000-8000-00000000000a'), 'deleting the client leaves its log rows in place');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM el_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
