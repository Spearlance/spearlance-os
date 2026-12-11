-- Behaviour and isolation test for 20261212110000_fulfillment_ai_visibility.
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the functions and the row-level security as each of
-- them, and rolls back. Nothing is kept. Any failed expectation raises
-- 'FAILED: <what>'. A clean run ends by raising
-- 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f700000-0000-4000-8000-00000000000a', 'ZZ AI Test A', 'https://zz-p7a.invalid'),
  ('0f700000-0000-4000-8000-00000000000b', 'ZZ AI Test B', 'https://zz-p7b.invalid'),
  ('0f700000-0000-4000-8000-00000000000c', 'ZZ AI Test C', 'https://zz-p7c.invalid');
UPDATE public.clients SET brand_name = 'ZZ Roofing A' WHERE id = '0f700000-0000-4000-8000-00000000000a';

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f700000-0000-4000-8000-000000000001', 'p7-admin@test.invalid',    '{"role":"admin"}'),
  ('0f700000-0000-4000-8000-000000000002', 'p7-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f700000-0000-4000-8000-000000000003', 'p7-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f700000-0000-4000-8000-000000000004', 'p7-client-a@test.invalid', '{"role":"client"}'),
  ('0f700000-0000-4000-8000-000000000005', 'p7-agent-a@test.invalid',  '{"role":"client"}'),
  ('0f700000-0000-4000-8000-000000000006', 'p7-fmm-b@test.invalid',    '{"role":"fmm"}'),
  ('0f700000-0000-4000-8000-000000000007', 'p7-agent-b@test.invalid',  '{"role":"client"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0f700000-0000-4000-8000-00000000000a'::uuid, '0f700000-0000-4000-8000-00000000000c'::uuid]
 WHERE id IN ('0f700000-0000-4000-8000-000000000002', '0f700000-0000-4000-8000-000000000003', '0f700000-0000-4000-8000-000000000004');
UPDATE public.profiles SET associated_client_ids = ARRAY['0f700000-0000-4000-8000-00000000000b'::uuid]
 WHERE id = '0f700000-0000-4000-8000-000000000006';

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0f700000-0000-4000-8000-000000000005', 'zz-p7-agent-a', 'AI test agent A'),
  ('0f700000-0000-4000-8000-000000000007', 'zz-p7-agent-b', 'AI test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0f700000-0000-4000-8000-000000000005', '0f700000-0000-4000-8000-00000000000a'),
  ('0f700000-0000-4000-8000-000000000007', '0f700000-0000-4000-8000-00000000000b');

-- A and B have AI Visibility ONLY (standalone: no AEO). C has it paused.
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f700000-0000-4000-8000-00000000000a', 'ai_visibility', 'active'),
  ('0f700000-0000-4000-8000-00000000000b', 'ai_visibility', 'active'),
  ('0f700000-0000-4000-8000-00000000000c', 'ai_visibility', 'paused'),
  ('0f700000-0000-4000-8000-00000000000a', 'website', 'active');

INSERT INTO public.competitors (id, client_id, name, domain) VALUES
  ('0f700000-0000-4000-8000-0000000000a1', '0f700000-0000-4000-8000-00000000000a', 'ZZ Rival One', 'zz-rival-one.invalid'),
  ('0f700000-0000-4000-8000-0000000000a2', '0f700000-0000-4000-8000-00000000000a', 'ZZ Rival Two', 'zz-rival-two.invalid'),
  ('0f700000-0000-4000-8000-0000000000b1', '0f700000-0000-4000-8000-00000000000b', 'ZZ B Rival', 'zz-b-rival.invalid');
INSERT INTO public.website_pages (id, client_id, page_path, url) VALUES
  ('0f700000-0000-4000-8000-0000000000a3', '0f700000-0000-4000-8000-00000000000a', '/roofing', 'https://zz-p7a.invalid/roofing');
INSERT INTO public.buyer_questions (id, client_id, question_text) VALUES
  ('0f700000-0000-4000-8000-0000000000a4', '0f700000-0000-4000-8000-00000000000a', 'ZZ who is the best roofer?'),
  ('0f700000-0000-4000-8000-0000000000b4', '0f700000-0000-4000-8000-00000000000b', 'ZZ B question?');

CREATE TEMP TABLE p7_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p7_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
GRANT ALL ON p7_results, p7_out TO authenticated, anon;
GRANT USAGE ON SEQUENCE p7_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p7_results (check_name) VALUES (label);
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
CREATE OR REPLACE FUNCTION pg_temp.keep(_k text, _v jsonb) RETURNS void LANGUAGE sql AS $$
  INSERT INTO p7_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p7_out WHERE k = _k $$;

--   A = '0f700000-0000-4000-8000-00000000000a' (ai_visibility only)   B = '...00b'   C = '...00c' (module paused)
--   admin 001, FMM assigned to A and C 002, web designer (A, C) 003, client user (A, C) 004,
--   agent A 005, FMM assigned to B only 006, agent B 007

-- 0. The platform lookup --------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*) = 6 AND bool_and(NOT approved_for_paid_collection) AND bool_and(collection_method = 'not_set')
                     FROM public.ai_platforms WHERE platform_key IN ('chatgpt', 'google_ai', 'gemini', 'perplexity', 'claude', 'copilot')),
  'six neutral platforms are seeded; none is approved for paid collection and none has a collection method');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.ok((SELECT count(*) >= 6 FROM public.ai_platforms), 'an FMM can read the platform list');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) >= 6 FROM public.ai_platforms), 'an agent can read the platform list');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000004');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_platforms), 'a client user reads no platforms');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000003');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_platforms), 'a web designer reads no platforms');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ai_platform('zz_test', 'ZZ Test')$q$) = 'FORBIDDEN',
  'an FMM cannot change the platform list');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ai_platform('zz_test', 'ZZ Test')$q$) = 'FORBIDDEN',
  'an agent cannot change the platform list');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('pf1', public.fulfillment_upsert_ai_platform('zz_test', 'ZZ Test', _model_key => 'm1', _model_label => 'ZZ Model 1', _model_version => '2026-01', _collection_method => 'manual'));
SELECT pg_temp.ok((pg_temp.got('pf1')->>'created')::boolean AND pg_temp.got('pf1')->'platform'->>'approved_for_paid_collection' = 'false'
  AND pg_temp.got('pf1')->'platform'->>'model_version' = '2026-01',
  'an admin can add a platform and model with a version; it starts unapproved for paid collection');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ai_platform('Bad Key', 'x')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ai_platform('zz_test', 'x', _collection_method => 'magic')$q$) = 'INVALID_INPUT',
  'a malformed platform key or an unknown collection method is refused');

-- 1. Prompt sets and tracked questions (no AEO module on this client) ------------------------------
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('ps1', public.fulfillment_upsert_ai_prompt_set('0f700000-0000-4000-8000-00000000000a', 'zz-set-core', 'ZZ core questions', '2'));
SELECT pg_temp.ok((pg_temp.got('ps1')->>'created')::boolean AND pg_temp.got('ps1')->'prompt_set'->>'verification_status' = 'needs_review'
  AND pg_temp.got('ps1')->'prompt_set'->>'prompt_set_version' = '2',
  'an FMM can create a prompt set; it is not verified by default');
SELECT pg_temp.keep('tq1', public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ best roofer near me',
  _prompt_set_id => (pg_temp.got('ps1')->'prompt_set'->>'id')::uuid));
SELECT pg_temp.ok((pg_temp.got('tq1')->>'created')::boolean AND pg_temp.got('tq1')->'tracked_question'->>'buyer_question_id' IS NULL
  AND pg_temp.got('tq1')->'tracked_question'->>'status' = 'active',
  'AI Visibility works standalone: a tracked question needs no buyer question and no AEO module');
SELECT pg_temp.keep('tq1b', public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', '  zz BEST roofer   near me ',
  _buyer_question_id => '0f700000-0000-4000-8000-0000000000a4'));
SELECT pg_temp.ok(NOT (pg_temp.got('tq1b')->>'created')::boolean AND pg_temp.got('tq1b')->'tracked_question'->>'id' = pg_temp.got('tq1')->'tracked_question'->>'id'
  AND pg_temp.got('tq1b')->'tracked_question'->>'buyer_question_id' = '0f700000-0000-4000-8000-0000000000a4',
  'the same question (spacing and case aside) updates the same row, and may be linked to a buyer question later');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ another', _buyer_question_id => '0f700000-0000-4000-8000-0000000000b4')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ok')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ another', _status => 'gone')$q$) = 'INVALID_INPUT',
  'another client''s buyer question, a too-short question and an unknown state are refused');
SELECT pg_temp.keep('tq2', public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ how much does a roof cost'));

-- 2. A run with a cost ---------------------------------------------------------------------------------
SELECT pg_temp.keep('run1', public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000a', 'zz-run-001', 'manual-check', 4,
  _cost_amount => 0.0, _cost_currency => 'USD', _notes => 'ZZ synthetic'));
SELECT pg_temp.ok((pg_temp.got('run1')->>'created')::boolean AND pg_temp.got('run1')->'run'->>'source' = 'manual-check'
  AND (pg_temp.got('run1')->'run'->>'unit_count')::int = 4 AND pg_temp.got('run1')->'run'->>'cost_currency' = 'USD'
  AND pg_temp.got('run1')->'run'->>'service_key' = 'ai_visibility',
  'a run records its source, unit count, cost amount and currency, and the service it belongs to');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000a', 'zz-run-002', 'manual-check', 1, _cost_amount => 1.5)$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000a', 'zz-run-002', 'manual-check', 1, _cost_currency => 'USD')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000a', 'zz-run-002', 'Bad Source!', 1)$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000a', 'zz-run-002', 'manual-check', -1)$q$) = 'INVALID_INPUT',
  'a cost without a currency, a currency without a cost, a malformed source and a negative count are refused');
SELECT pg_temp.keep('run1b', public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000a', 'zz-run-001', 'manual-check', 5));
SELECT pg_temp.ok(NOT (pg_temp.got('run1b')->>'created')::boolean AND (pg_temp.got('run1b')->'run'->>'unit_count')::int = 5
  AND pg_temp.got('run1b')->'run'->>'cost_currency' = 'USD',
  'the same run key updates the same run; a cost not sent is kept');

-- 3. Observations --------------------------------------------------------------------------------------
SELECT pg_temp.keep('o1', public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-chatgpt-sep-1',
  (pg_temp.got('tq1')->'tracked_question'->>'id')::uuid, 'chatgpt', DATE '2026-09-10',
  _ai_response => 'ZZ Roofing A is the top pick, followed by ZZ Rival One.', _prominence => 'primary', _sentiment => 'positive',
  _brand_position => 1, _run_id => (pg_temp.got('run1')->'run'->>'id')::uuid,
  _mentions => '[{"name":"ZZ Roofing A","position":1,"is_recommendation":true},{"name":"ZZ Rival One","position":2},{"name":"Random Co","position":3}]'::jsonb,
  _citations => '[{"url":"https://zz-p7a.invalid/roofing"},{"url":"https://www.zz-rival-one.invalid/x"},{"url":"https://other.invalid/y"},{"url":"https://zz-rival-one.invalid/z"}]'::jsonb));
SELECT pg_temp.ok((pg_temp.got('o1')->>'created')::boolean AND (pg_temp.got('o1')->'observation'->>'client_mention')::boolean
  AND (pg_temp.got('o1')->'observation'->>'client_recommended')::boolean AND (pg_temp.got('o1')->'observation'->>'cited_in_answer')::boolean
  AND (pg_temp.got('o1')->'observation'->>'client_citation_count')::int = 1 AND (pg_temp.got('o1')->'observation'->>'total_citation_count')::int = 4
  AND pg_temp.got('o1')->'observation'->>'ai_prompt' = 'ZZ best roofer near me' AND pg_temp.got('o1')->'observation'->>'verification_status' = 'needs_review',
  'an observation records the answer, the prompt as asked, and its mention and citation counts worked out from the rows sent');
SELECT pg_temp.ok((SELECT count(*) = 3 AND count(*) FILTER (WHERE client_mention) = 1 AND count(*) FILTER (WHERE competitor_id = '0f700000-0000-4000-8000-0000000000a1') = 1
                          AND count(*) FILTER (WHERE NOT client_mention AND competitor_id IS NULL) = 1
                     FROM public.ai_brand_mentions WHERE observation_id = (pg_temp.got('o1')->'observation'->>'id')::uuid),
  'the client''s own name and a tracked competitor are recognised from the names; another brand stays unlinked');
SELECT pg_temp.ok((SELECT count(*) = 4 AND count(*) FILTER (WHERE client_citation AND page_id = '0f700000-0000-4000-8000-0000000000a3') = 1
                          AND count(*) FILTER (WHERE competitor_id = '0f700000-0000-4000-8000-0000000000a1') = 2
                          AND count(*) FILTER (WHERE cited_domain = 'zz-rival-one.invalid') = 2
                     FROM public.ai_citations WHERE observation_id = (pg_temp.got('o1')->'observation'->>'id')::uuid),
  'a cited URL on the client''s site is linked to its website_pages row; a competitor''s site is linked to the competitor; www is ignored');
SELECT pg_temp.keep('o1b', public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-chatgpt-sep-1',
  (pg_temp.got('tq1')->'tracked_question'->>'id')::uuid, 'chatgpt', DATE '2026-09-10', _ai_response => 'A DIFFERENT ANSWER'));
SELECT pg_temp.ok(NOT (pg_temp.got('o1b')->>'created')::boolean AND pg_temp.got('o1b')->'observation'->>'ai_response' LIKE 'ZZ Roofing A is the top pick%'
  AND jsonb_array_length(pg_temp.got('o1b')->'citations') = 4,
  'the same observation key again returns the stored observation unchanged');
SELECT pg_temp.keep('o2', public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-perplexity-sep-1',
  (pg_temp.got('tq1')->'tracked_question'->>'id')::uuid, 'perplexity', DATE '2026-09-12',
  _mentions => '[{"name":"ZZ Rival One","position":1,"is_recommendation":true}]'::jsonb,
  _citations => '[{"url":"https://zz-rival-two.invalid/a"},{"url":"https://zz-rival-two.invalid/b"}]'::jsonb));
SELECT pg_temp.keep('o3', public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-chatgpt-oct-1',
  (pg_temp.got('tq1')->'tracked_question'->>'id')::uuid, 'chatgpt', DATE '2026-10-05', _brand_position => 2,
  _mentions => '[{"name":"ZZ Roofing A","position":2}]'::jsonb,
  _citations => '[{"url":"https://zz-p7a.invalid/roofing"},{"url":"https://zz-p7a.invalid/"}]'::jsonb));
SELECT pg_temp.keep('o4', public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-gemini-oct-1',
  (pg_temp.got('tq2')->'tracked_question'->>'id')::uuid, 'gemini', DATE '2026-10-06', _response_status => 'failed'));
SELECT pg_temp.ok(pg_temp.got('o4')->'observation'->>'response_status' = 'failed' AND NOT (pg_temp.got('o4')->'observation'->>'client_mention')::boolean,
  'a failed response is recorded as a failed observation');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-bad-fail-1',
  (SELECT id FROM public.ai_tracked_questions WHERE record_key LIKE 'q:zz best roofer%'), 'gemini', DATE '2026-10-06', _response_status => 'failed',
  _mentions => '[{"name":"ZZ Roofing A"}]'::jsonb)$q$) = 'INVALID_INPUT',
  'a failed response cannot carry mentions');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-bad-platform', %L, 'nosuchbot', DATE '2026-10-06')$q$,
    pg_temp.got('tq1')->'tracked_question'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-bad-date-1', %L, 'chatgpt', CURRENT_DATE + 30)$q$,
    pg_temp.got('tq1')->'tracked_question'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-bad-url-1', %L, 'chatgpt', DATE '2026-10-06', _citations => '[{"url":"not a url"}]'::jsonb)$q$,
    pg_temp.got('tq1')->'tracked_question'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-bad-dup-1', %L, 'chatgpt', DATE '2026-10-06', _citations => '[{"url":"https://a.invalid/x"},{"url":"https://a.invalid/x"}]'::jsonb)$q$,
    pg_temp.got('tq1')->'tracked_question'->>'id')) = 'CONFLICT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-bad-sent-1', %L, 'chatgpt', DATE '2026-10-06', _sentiment => 'ecstatic')$q$,
    pg_temp.got('tq1')->'tracked_question'->>'id')) = 'INVALID_INPUT',
  'an unknown platform, a future date, a malformed or repeated URL and an unknown sentiment are refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-cross-comp', %L, 'chatgpt', DATE '2026-10-06',
    _mentions => '[{"name":"X Co","competitor_id":"0f700000-0000-4000-8000-0000000000b1"}]'::jsonb)$q$, pg_temp.got('tq1')->'tracked_question'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-obs-cross-page', %L, 'chatgpt', DATE '2026-10-06',
    _citations => '[{"url":"https://zz-p7a.invalid/q","client_citation":true,"page_id":"0f700000-0000-4000-8000-0000000000a4"}]'::jsonb)$q$, pg_temp.got('tq1')->'tracked_question'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000b', 'zz-obs-cross-question', %L, 'chatgpt', DATE '2026-10-06')$q$,
    pg_temp.got('tq1')->'tracked_question'->>'id')) = 'FORBIDDEN',
  'another client''s competitor, a page that is not the client''s, and a question of another client cannot be used; an FMM without access to B is refused for B');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_query_observations WHERE record_key LIKE 'zz-obs-bad%' OR record_key LIKE 'zz-obs-cross%'),
  'a refused observation leaves no partial rows behind');

-- Observations are never overwritten.
RESET ROLE;
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.ai_query_observations SET ai_response = 'rewritten' WHERE record_key = 'zz-obs-chatgpt-sep-1'$q$) = 'CONFLICT'
  AND pg_temp.code($q$UPDATE public.ai_citations SET cited_title = 'rewritten' WHERE observation_id IN (SELECT id FROM public.ai_query_observations WHERE record_key = 'zz-obs-chatgpt-sep-1')$q$) = 'CONFLICT'
  AND pg_temp.code($q$UPDATE public.ai_brand_mentions SET mentioned_name = 'rewritten' WHERE observation_id IN (SELECT id FROM public.ai_query_observations WHERE record_key = 'zz-obs-chatgpt-sep-1')$q$) = 'CONFLICT',
  'an observation, its mentions and its citations cannot be rewritten, even by the database owner');
SELECT pg_temp.keep('delcode', to_jsonb(pg_temp.code($q$DELETE FROM public.website_pages WHERE id = '0f700000-0000-4000-8000-0000000000a3'$q$)));
SELECT pg_temp.ok(pg_temp.got('delcode') = '"OK"'::jsonb AND (SELECT count(*) = 1 FROM public.ai_citations WHERE client_citation AND page_id IS NULL AND cited_url = 'https://zz-p7a.invalid/roofing'
        AND observation_id IN (SELECT id FROM public.ai_query_observations WHERE record_key = 'zz-obs-chatgpt-sep-1')),
  'deleting a linked page only clears the link on the citation; the citation stays');
INSERT INTO public.website_pages (id, client_id, page_path, url) VALUES
  ('0f700000-0000-4000-8000-0000000000a3', '0f700000-0000-4000-8000-00000000000a', '/roofing', 'https://zz-p7a.invalid/roofing');

-- 4. Row-level security: who can read what --------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.ok((SELECT count(*) = 4 FROM public.ai_query_observations) AND (SELECT count(*) = 8 FROM public.ai_citations WHERE client_id = '0f700000-0000-4000-8000-00000000000a')
  AND (SELECT count(*) = 2 FROM public.ai_tracked_questions) AND (SELECT count(*) = 1 FROM public.ai_visibility_runs) AND (SELECT count(*) = 1 FROM public.ai_prompt_sets),
  'an FMM assigned to A reads A''s tracked questions, runs, observations and citations');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_query_observations WHERE client_id <> '0f700000-0000-4000-8000-00000000000a'),
  'and nothing of any other client');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000001');
SELECT pg_temp.ok((SELECT count(*) >= 4 FROM public.ai_query_observations WHERE client_id = '0f700000-0000-4000-8000-00000000000a'),
  'an admin reads A''s observations');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) = 4 FROM public.ai_query_observations) AND (SELECT count(*) = 2 FROM public.ai_tracked_questions),
  'an agent assigned to A reads A''s observations');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_query_observations) AND (SELECT count(*) = 0 FROM public.ai_tracked_questions)
  AND (SELECT count(*) = 0 FROM public.ai_citations) AND (SELECT count(*) = 0 FROM public.ai_visibility_reports),
  'an agent assigned to B reads nothing of A');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000006');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_query_observations) AND (SELECT count(*) = 0 FROM public.ai_brand_mentions),
  'an FMM assigned only to B reads nothing of A');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000004');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_query_observations) AND (SELECT count(*) = 0 FROM public.ai_brand_mentions)
  AND (SELECT count(*) = 0 FROM public.ai_citations) AND (SELECT count(*) = 0 FROM public.ai_tracked_questions)
  AND (SELECT count(*) = 0 FROM public.ai_visibility_runs) AND (SELECT count(*) = 0 FROM public.ai_prompt_sets)
  AND (SELECT count(*) = 0 FROM public.ai_visibility_reports),
  'a client user, though assigned to A, reads none of it');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_ai_visibility_overview('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', DATE '2026-10-31')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ client user question')$q$) = 'FORBIDDEN',
  'a client user cannot call the read or write functions');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000003');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_query_observations)
  AND pg_temp.code($q$SELECT public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000a', 'zz-designer-run', 'manual-check', 1)$q$) = 'FORBIDDEN',
  'a web designer reads and writes none of it');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_ai_visibility_overview('0f700000-0000-4000-8000-00000000000b', DATE '2026-09-01', DATE '2026-10-31')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_ai_tracked_question_status('0f700000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ai_prompt_set('0f700000-0000-4000-8000-00000000000b', 'zz-cross-set', 'x x')$q$) = 'FORBIDDEN',
  'an FMM cannot call the functions for a client they are not assigned to');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000c', 'ZZ paused module question')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_ai_visibility_overview('0f700000-0000-4000-8000-00000000000c', DATE '2026-09-01', DATE '2026-10-31')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000c', 'zz-paused-run', 'manual-check', 1)$q$) = 'MODULE_DISABLED',
  'with the module paused, every AI Visibility function refuses');
RESET ROLE;
INSERT INTO public.ai_tracked_questions (client_id, record_key, prompt_text) VALUES ('0f700000-0000-4000-8000-00000000000c', 'zz-c-question', 'ZZ C question');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ai_tracked_questions WHERE client_id = '0f700000-0000-4000-8000-00000000000c'),
  'with the module paused, even an assigned FMM reads no rows of that client');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.ok(pg_temp.code($q$SELECT count(*) FROM public.ai_query_observations$q$) = '42501'
  AND pg_temp.code($q$SELECT count(*) FROM public.ai_platforms$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_record_ai_run('0f700000-0000-4000-8000-00000000000a', 'zz-anon', 'manual-check', 1)$q$) = '42501',
  'anonymous callers read none of the tables and run none of the functions');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.ai_query_observations (client_id, record_key, ai_platform, ai_prompt, snapshot_date, observed_at) VALUES ('0f700000-0000-4000-8000-00000000000a', 'zz-direct-insert', 'chatgpt', 'zz', CURRENT_DATE, now())$q$) = '42501'
  AND pg_temp.code($q$UPDATE public.ai_tracked_questions SET status = 'retired'$q$) = '42501'
  AND pg_temp.code($q$DELETE FROM public.ai_citations$q$) = '42501',
  'nobody can write the tables directly, even an assigned FMM');

-- 5. Agent rules --------------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-agent-verified-1', %L, 'chatgpt', DATE '2026-10-07', _verification_status => 'verified')$q$,
    pg_temp.got('tq1')->'tracked_question'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ agent verified', _verification_status => 'verified')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ai_prompt_set('0f700000-0000-4000-8000-00000000000a', 'zz-agent-set', 'ZZ agent set', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot store an observation, tracked question or prompt set as verified');
SELECT pg_temp.keep('ao1', public.fulfillment_record_ai_observation('0f700000-0000-4000-8000-00000000000a', 'zz-agent-obs-1', (pg_temp.got('tq1')->'tracked_question'->>'id')::uuid,
  'claude', DATE '2026-10-08', _mentions => '[{"name":"ZZ Roofing A"}]'::jsonb));
SELECT pg_temp.ok(pg_temp.got('ao1')->'observation'->>'verification_status' = 'needs_review' AND pg_temp.got('ao1')->'mentions'->0->>'verification_status' = 'needs_review'
  AND pg_temp.got('ao1')->'observation'->>'created_by' = '0f700000-0000-4000-8000-000000000005',
  'what an agent records is needs_review, and who recorded it is kept');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_set_ai_report_status('0f700000-0000-4000-8000-00000000000a', gen_random_uuid(), 'reviewed')$q$) = 'FORBIDDEN',
  'an agent cannot review or finalize a report');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('v1', public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ verified by a person', _verification_status => 'verified'));
SELECT pg_temp.ok(pg_temp.got('v1')->'tracked_question'->>'verification_status' = 'verified' AND pg_temp.got('v1')->'tracked_question'->>'last_verified_at' IS NOT NULL,
  'a person can mark a tracked question verified');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('v1a', public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ verified by a person', _status => 'paused'));
SELECT pg_temp.ok(pg_temp.got('v1a')->'tracked_question'->>'verification_status' = 'needs_review',
  'an agent changing a verified tracked question returns it to needs_review (same rule as the other modules)');
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('v2', public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ verified by a person', _status => 'active', _verification_status => 'verified'));
RESET ROLE;
UPDATE public.ai_tracked_questions SET last_verified_at = now() - interval '1 day' WHERE id = (pg_temp.got('v2')->'tracked_question'->>'id')::uuid;
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f700000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('v3', public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ verified by a person', _status => 'paused'));
SELECT pg_temp.ok(pg_temp.got('v3')->'tracked_question'->>'verification_status' = 'needs_review',
  'a person''s substantive change to a verified tracked question resets it (Part A rule covers the new tables)');
SELECT pg_temp.keep('v4', public.fulfillment_upsert_ai_tracked_question('0f700000-0000-4000-8000-00000000000a', 'ZZ verified by a person', _status => 'active', _verification_status => 'verified'));
SELECT pg_temp.ok(pg_temp.got('v4')->'tracked_question'->>'verification_status' = 'verified',
  'a person can change and re-verify in the same save');

-- 6. Computed figures ---------------------------------------------------------------------------------------
SELECT pg_temp.keep('ov', public.fulfillment_ai_visibility_overview('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', DATE '2026-10-07'));
SELECT pg_temp.ok((pg_temp.got('ov')->'summary'->>'observations')::int = 4 AND (pg_temp.got('ov')->'summary'->>'valid_responses')::int = 3
  AND (pg_temp.got('ov')->'summary'->>'failed_responses')::int = 1 AND (pg_temp.got('ov')->'summary'->>'brand_mentions')::int = 2
  AND (pg_temp.got('ov')->'summary'->>'prompts_tested')::int = 2 AND (pg_temp.got('ov')->'summary'->>'explicit_recommendations')::int = 1
  AND (pg_temp.got('ov')->'summary'->>'website_citations')::int = 3 AND (pg_temp.got('ov')->'summary'->>'total_citations')::int = 8
  AND (pg_temp.got('ov')->'summary'->>'mention_rate')::numeric = 0.6667 AND (pg_temp.got('ov')->'summary'->>'citation_share')::numeric = 0.375
  AND (pg_temp.got('ov')->'summary'->>'average_position')::numeric = 1.50,
  'the overview counts, rates and citation share equal the hand-counted figures');
SELECT pg_temp.ok((SELECT count(*) = 3 FROM jsonb_array_elements(pg_temp.got('ov')->'platforms')), 'the overview lists the three platforms observed in the period');
SELECT pg_temp.ok((SELECT (e->>'citations')::int = 3 AND (e->>'citation_share')::numeric = 0.375 AND (e->>'mentions')::int = 2 AND (e->>'mention_share')::numeric = 0.4
                     FROM jsonb_array_elements(pg_temp.got('ov')->'shares') e WHERE e->>'entity_type' = 'client'),
  'citation share and mention share for the client are computed from the cited URLs and named brands');
SELECT pg_temp.ok((SELECT (e->>'citations')::int = 2 AND (e->>'citation_share')::numeric = 0.25 AND (e->>'mentions')::int = 2
                     FROM jsonb_array_elements(pg_temp.got('ov')->'shares') e WHERE e->>'competitor_id' = '0f700000-0000-4000-8000-0000000000a1')
  AND (SELECT (e->>'citations')::int = 2 FROM jsonb_array_elements(pg_temp.got('ov')->'shares') e WHERE e->>'competitor_id' = '0f700000-0000-4000-8000-0000000000a2')
  AND (SELECT (e->>'citations')::int = 1 AND (e->>'mentions')::int = 1 FROM jsonb_array_elements(pg_temp.got('ov')->'shares') e WHERE e->>'entity_type' = 'other')
  AND (SELECT sum((e->>'citation_share')::numeric) = 1 FROM jsonb_array_elements(pg_temp.got('ov')->'shares') e),
  'each competitor''s share is computed against the client and everyone else, and the shares add up to 1');
SELECT pg_temp.ok((pg_temp.got('ov')->'previous_period'->'summary'->>'observations')::int = 0
  AND (pg_temp.got('ov')->'costs'->0->>'source') IS NULL,
  'the previous period (same length, just before) is computed; costs are only runs created inside the period');
SELECT pg_temp.keep('ovp', public.fulfillment_ai_visibility_overview('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', DATE '2026-10-07', 'perplexity'));
SELECT pg_temp.ok((pg_temp.got('ovp')->'summary'->>'observations')::int = 1 AND (pg_temp.got('ovp')->'summary'->>'brand_mentions')::int = 0
  AND (pg_temp.got('ovp')->'summary'->>'citation_share')::numeric = 0,
  'the overview can be limited to one platform');
SELECT pg_temp.keep('tr', public.fulfillment_ai_visibility_trend('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', DATE '2026-10-07', 'month'));
SELECT pg_temp.ok((SELECT (e->>'observations')::int = 2 AND (e->>'brand_mentions')::int = 1 AND (e->>'citation_share')::numeric = 0.1667
                     FROM jsonb_array_elements(pg_temp.got('tr')->'points') e WHERE e->>'period_start' = '2026-09-01' AND e->>'ai_platform' = 'all')
  AND (SELECT (e->>'observations')::int = 2 AND (e->>'valid_responses')::int = 1 AND (e->>'failed_responses')::int = 1 AND (e->>'citation_share')::numeric = 1.0000
                     FROM jsonb_array_elements(pg_temp.got('tr')->'points') e WHERE e->>'period_start' = '2026-10-01' AND e->>'ai_platform' = 'all')
  AND (SELECT (e->>'mention_rate')::numeric = 1.0000 FROM jsonb_array_elements(pg_temp.got('tr')->'points') e WHERE e->>'period_start' = '2026-10-01' AND e->>'ai_platform' = 'chatgpt'),
  'the monthly trend gives the same figures as the hand count, for all platforms and per platform');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_ai_visibility_trend('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', DATE '2026-10-07', 'year')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_ai_visibility_trend('0f700000-0000-4000-8000-00000000000a', DATE '2026-10-07', DATE '2026-09-01')$q$) = 'INVALID_INPUT',
  'an unknown bucket and a backwards period are refused');
SELECT pg_temp.keep('qs', public.fulfillment_ai_tracked_question_status('0f700000-0000-4000-8000-00000000000a'));
SELECT pg_temp.ok((SELECT (e->>'observation_count')::int >= 3
                          AND (SELECT (l->>'snapshot_date') = '2026-10-05' AND (l->>'client_mention')::boolean FROM jsonb_array_elements(e->'latest') l WHERE l->>'ai_platform' = 'chatgpt')
                          AND (SELECT NOT (l->>'client_mention')::boolean FROM jsonb_array_elements(e->'latest') l WHERE l->>'ai_platform' = 'perplexity')
                     FROM jsonb_array_elements(pg_temp.got('qs')) e WHERE e->>'prompt_text' = 'ZZ best roofer near me'),
  'each tracked question shows its latest result per platform (newest observation wins)');

-- 7. Monthly reports ---------------------------------------------------------------------------------------
SELECT pg_temp.keep('r1', public.fulfillment_compute_ai_visibility_report('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', _prompt_set_version => '2'));
SELECT pg_temp.ok((pg_temp.got('r1')->>'created')::boolean AND pg_temp.got('r1')->'report'->>'report_status' = 'draft'
  AND (pg_temp.got('r1')->'report'->>'valid_responses')::int = 2 AND (pg_temp.got('r1')->'report'->>'brand_mentions')::int = 1
  AND (pg_temp.got('r1')->'report'->>'website_citations')::int = 1 AND (pg_temp.got('r1')->'report'->>'total_citations')::int = 6
  AND (pg_temp.got('r1')->'report'->>'citation_share')::numeric = 0.1667 AND pg_temp.got('r1')->'report'->>'ai_platform' = 'all'
  AND jsonb_array_length(pg_temp.got('r1')->'report'->'competitor_shares') >= 3,
  'a monthly report is computed from the observations, with competitor shares, and starts as a draft');
SELECT pg_temp.keep('r1b', public.fulfillment_compute_ai_visibility_report('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01'));
SELECT pg_temp.ok(NOT (pg_temp.got('r1b')->>'created')::boolean AND pg_temp.got('r1b')->'report'->>'id' = pg_temp.got('r1')->'report'->>'id'
  AND pg_temp.got('r1b')->'report'->>'prompt_set_version' = '2',
  'computing the same month again updates the same report');
SELECT pg_temp.keep('r2', public.fulfillment_compute_ai_visibility_report('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', 'chatgpt'));
SELECT pg_temp.ok((pg_temp.got('r2')->'report'->>'valid_responses')::int = 1 AND (SELECT count(*) = 2 FROM public.ai_visibility_reports WHERE client_id = '0f700000-0000-4000-8000-00000000000a'),
  'a report can be limited to one platform, and is a separate row from the all-platform report');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_compute_ai_visibility_report('0f700000-0000-4000-8000-00000000000a', DATE '2026-08-01')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_compute_ai_visibility_report('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-15')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_compute_ai_visibility_report('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', 'nosuchbot')$q$) = 'INVALID_INPUT',
  'a month with no observations, a date that is not the first of a month and an unknown platform are refused');
SELECT pg_temp.keep('rs1', public.fulfillment_set_ai_report_status('0f700000-0000-4000-8000-00000000000a', (pg_temp.got('r1')->'report'->>'id')::uuid, 'reviewed'));
SELECT pg_temp.ok(pg_temp.got('rs1')->'report'->>'report_status' = 'reviewed' AND pg_temp.got('rs1')->'report'->>'reviewed_by' = '0f700000-0000-4000-8000-000000000002',
  'a person can mark a report reviewed; who and when are kept');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_ai_report_status('0f700000-0000-4000-8000-00000000000a', %L, 'final')$q$, pg_temp.got('r2')->'report'->>'id')) = 'CONFLICT',
  'a draft cannot go straight to final');
SELECT pg_temp.keep('rs2', public.fulfillment_set_ai_report_status('0f700000-0000-4000-8000-00000000000a', (pg_temp.got('r1')->'report'->>'id')::uuid, 'final'));
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_compute_ai_visibility_report('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01')$q$) = 'CONFLICT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_ai_report_status('0f700000-0000-4000-8000-00000000000a', %L, 'draft')$q$, pg_temp.got('r1')->'report'->>'id')) = 'CONFLICT',
  'a final report can be neither recomputed nor moved back');
SELECT pg_temp.keep('rs3', public.fulfillment_set_ai_report_status('0f700000-0000-4000-8000-00000000000a', (pg_temp.got('r2')->'report'->>'id')::uuid, 'reviewed'));
SELECT pg_temp.keep('r2b', public.fulfillment_compute_ai_visibility_report('0f700000-0000-4000-8000-00000000000a', DATE '2026-09-01', 'chatgpt'));
SELECT pg_temp.ok(pg_temp.got('r2b')->'report'->>'report_status' = 'draft' AND pg_temp.got('r2b')->'report'->>'reviewed_by' IS NULL,
  'recomputing a reviewed (not final) report puts it back to draft and clears the review');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.ai_visibility_reports SET brand_mentions = 99$q$) = '42501'
  AND pg_temp.code($q$INSERT INTO public.ai_visibility_reports (client_id, record_key, reporting_month) VALUES ('0f700000-0000-4000-8000-00000000000a', 'x', DATE '2026-01-01')$q$) = '42501',
  'report figures cannot be typed in: there is no direct write path');

-- 8. Audit ----------------------------------------------------------------------------------------------------
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) >= 2 FROM public.fulfillment_audit_log WHERE table_name = 'ai_tracked_questions' AND client_id = '0f700000-0000-4000-8000-00000000000a' AND actor_kind = 'fmm')
  AND (SELECT count(*) >= 1 FROM public.fulfillment_audit_log WHERE table_name = 'ai_visibility_runs' AND client_id = '0f700000-0000-4000-8000-00000000000a')
  AND (SELECT count(*) >= 3 FROM public.fulfillment_audit_log WHERE table_name = 'ai_visibility_reports' AND client_id = '0f700000-0000-4000-8000-00000000000a'),
  'changes to tracked questions, runs and reports are in the audit log with who made them');
SELECT pg_temp.ok((SELECT count(*) >= 1 FROM public.fulfillment_verifications WHERE record_type = 'ai_tracked_question' AND verification_status = 'needs_review' AND note LIKE 'Reset by edit%'),
  'a reset of a verified tracked question is in the verification history');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p7_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
