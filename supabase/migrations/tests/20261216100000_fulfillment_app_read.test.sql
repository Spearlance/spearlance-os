-- Behaviour and isolation test for 20261216100000_fulfillment_app_read.
--
-- Self-contained: creates synthetic clients, people, an agent and records INSIDE
-- a transaction, reads as each of them, and rolls back. Nothing is kept. Any
-- failed expectation raises 'FAILED: <what>'. A clean run ends by raising
-- 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0fc00000-0000-4000-8000-00000000000a', 'ZZ App Read Test A', 'https://zz-ara.invalid'),
  ('0fc00000-0000-4000-8000-00000000000b', 'ZZ App Read Test B', 'https://zz-arb.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0fc00000-0000-4000-8000-000000000001', 'ar-admin@test.invalid',   '{"role":"admin"}'),
  ('0fc00000-0000-4000-8000-000000000002', 'ar-fmm-a@test.invalid',   '{"role":"fmm"}'),
  ('0fc00000-0000-4000-8000-000000000003', 'ar-client@test.invalid',  '{"role":"client"}'),
  ('0fc00000-0000-4000-8000-000000000005', 'ar-agent-a@test.invalid', '{"role":"client"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0fc00000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0fc00000-0000-4000-8000-000000000002', '0fc00000-0000-4000-8000-000000000003');

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0fc00000-0000-4000-8000-000000000005', 'zz-ar-agent-a', 'App read test agent A');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0fc00000-0000-4000-8000-000000000005', '0fc00000-0000-4000-8000-00000000000a');

INSERT INTO public.tasks (id, client_id, title, description, status, creator_user_id) VALUES
  ('0fc0a000-0000-4000-8000-000000000001', '0fc00000-0000-4000-8000-00000000000a', 'ZZ A task one', repeat('long description ', 100), 'to_do', '0fc00000-0000-4000-8000-000000000001'),
  ('0fc0a000-0000-4000-8000-000000000002', '0fc00000-0000-4000-8000-00000000000a', 'ZZ A task 100% done_x', 'short', 'to_do', '0fc00000-0000-4000-8000-000000000001'),
  ('0fc0b000-0000-4000-8000-000000000001', '0fc00000-0000-4000-8000-00000000000b', 'ZZ B task secret-of-b', 'b only', 'to_do', '0fc00000-0000-4000-8000-000000000001');
INSERT INTO public.task_comments (task_id, user_id, body) VALUES
  ('0fc0a000-0000-4000-8000-000000000001', '0fc00000-0000-4000-8000-000000000001', 'comment on A one'),
  ('0fc0b000-0000-4000-8000-000000000001', '0fc00000-0000-4000-8000-000000000001', 'comment on B');
INSERT INTO public.marketing_tools (client_id, name, category, url, credentials_notes, cost_per_month) VALUES
  ('0fc00000-0000-4000-8000-00000000000a', 'ZZ Tool', 'other', 'https://zz-tool.invalid', 'login: placeholder', 99);

CREATE TEMP TABLE ar_results (n serial PRIMARY KEY, check_name text NOT NULL) ON COMMIT DROP;
GRANT ALL ON ar_results TO authenticated, anon;
GRANT USAGE ON SEQUENCE ar_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO ar_results (check_name) VALUES (label);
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

--   A = '...00a' (two tasks, one comment, one tool)   B = '...00b' (one task, one comment)
--   admin 001, FMM for A 002, client user 003, agent A 005

-- 1. The trimming helper (run as owner; callers cannot call it) -------------------------------
SELECT pg_temp.ok(public.ff_app_trim('{"title":"t","credentials_notes":"x","qa_credential_ref":"y","api_token":"z","ai_embedding":[1],"ip_address":"1.2.3.4","cost_per_month":5}'::jsonb, NULL, 300) = '{"title":"t"}'::jsonb,
  'credential, token, embedding, network and cost fields are removed');
SELECT pg_temp.ok(public.ff_app_trim('{"a":1,"b":2}'::jsonb, ARRAY['b'], 300) = '{"b":2}'::jsonb, 'only the named fields are kept in a list');
SELECT pg_temp.ok(length(public.ff_app_trim(jsonb_build_object('d', repeat('x', 5000)), NULL, 300) ->> 'd') < 400, 'long values are shortened');
SELECT pg_temp.ok((SELECT bool_and(to_regclass('public.' || (v.value ->> 't')) IS NOT NULL) FROM jsonb_each(public.ff_app_areas()) v), 'every area in the registry names a real table');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM jsonb_each(public.ff_app_areas()) v
  WHERE v.value ->> 't' IN ('profiles','user_roles','billing_plans','subscription_pricing','fulfillment_agent_keys','temp_passwords','magic_link_requests','client_webhook_tokens','analytics_workspace_keys','marketing_tools','client_domain_accounts','client_contacts','admin_audit_logs','late_profiles','ga4_configs','dataforseo_configs','clarity_configs')),
  'accounts, billing, keys, credentials and contacts tables are not in the registry');

SET LOCAL ROLE authenticated;

-- 2. Who may read ---------------------------------------------------------------------------------
SELECT pg_temp.act_as('0fc00000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_app_areas('0fc00000-0000-4000-8000-00000000000a')$q$) = 'FORBIDDEN', 'a client user cannot list areas');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a')$q$) = 'FORBIDDEN', 'a client user cannot read records');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('sop_articles')$q$) = 'FORBIDDEN', 'a client user cannot read the knowledge base this way');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.ff_app_areas()$q$) = '42501', 'the registry function is not callable directly');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a')$q$) = '42501', 'a signed-out caller cannot call the functions');
RESET ROLE;
SET LOCAL ROLE authenticated;

-- 3. An agent reads its own client and nothing else ---------------------------------------------
SELECT pg_temp.act_as('0fc00000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT (public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a') ->> 'returned')::int = 2), 'the agent reads both tasks of client A');
SELECT pg_temp.ok((SELECT public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a')::text NOT LIKE '%secret-of-b%'), 'no row of client B appears');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN', 'the agent cannot read client B');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a', '0fc0b000-0000-4000-8000-000000000001')$q$) = 'INVALID_INPUT', 'a record of client B cannot be fetched by id under client A');
SELECT pg_temp.ok((SELECT (public.fulfillment_read_app_records('task_comments', '0fc00000-0000-4000-8000-00000000000a') ->> 'returned')::int = 1), 'comments are scoped through their task');
SELECT pg_temp.ok((SELECT (public.fulfillment_read_app_records('task_comments', '0fc00000-0000-4000-8000-00000000000a', NULL, '0fc0b000-0000-4000-8000-000000000001') ->> 'returned')::int = 0), 'a parent in client B returns nothing under client A');
SELECT pg_temp.ok((SELECT NOT (public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a') #> '{records,0}') ? 'description'), 'a list leaves out fields that are not in the short set');
SELECT pg_temp.ok((SELECT length(public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a', '0fc0a000-0000-4000-8000-000000000001') #>> '{records,0,description}') > 1000), 'one record by id returns the whole description');
SELECT pg_temp.ok((SELECT (public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a', NULL, NULL, '100% done_x') ->> 'returned')::int = 1), 'search matches text literally, including % and _');
SELECT pg_temp.ok((SELECT (public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a', NULL, NULL, '1__% d') ->> 'returned')::int = 0), 'search does not treat % and _ as wildcards');
SELECT pg_temp.ok((SELECT (public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a', NULL, NULL, NULL, 1) ->> 'returned')::int = 1), 'the limit is applied');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('marketing_tools', '0fc00000-0000-4000-8000-00000000000a')$q$) = 'INVALID_INPUT', 'the tools table, which holds credential notes, is not an area');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('profiles', '0fc00000-0000-4000-8000-00000000000a')$q$) = 'INVALID_INPUT', 'accounts are not an area');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('tasks x; DROP TABLE tasks', '0fc00000-0000-4000-8000-00000000000a')$q$) = 'INVALID_INPUT', 'an area name is only ever looked up, never run');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('tasks')$q$) = 'FORBIDDEN', 'a client area cannot be read without a client');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a', NULL, '0fc0a000-0000-4000-8000-000000000001')$q$) = 'INVALID_INPUT', 'parent_id is refused on an area that has no parent');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('sop_articles')$q$) = 'OK', 'the agent reads the published knowledge base without a client');
SELECT pg_temp.ok((SELECT (a ->> 'records')::int = 2 FROM jsonb_array_elements(public.fulfillment_list_app_areas('0fc00000-0000-4000-8000-00000000000a') -> 'areas') a WHERE a ->> 'area' = 'tasks'), 'the area list counts client A''s tasks');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_app_areas('0fc00000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN', 'the agent cannot list areas for client B');

-- 4. People ---------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0fc00000-0000-4000-8000-000000000002');
SELECT pg_temp.ok((SELECT (public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000a') ->> 'returned')::int = 2), 'the manager of A reads A');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN', 'the manager of A cannot read B');
SELECT pg_temp.act_as('0fc00000-0000-4000-8000-000000000001');
SELECT pg_temp.ok((SELECT (public.fulfillment_read_app_records('tasks', '0fc00000-0000-4000-8000-00000000000b') ->> 'returned')::int = 1), 'an admin reads any client');

RESET ROLE;
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM ar_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
