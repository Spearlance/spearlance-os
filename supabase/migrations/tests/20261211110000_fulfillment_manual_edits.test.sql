-- Behaviour and isolation test for 20261211110000_fulfillment_manual_edits.
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the functions as each of them, and rolls back. Nothing
-- is kept. Any failed expectation raises 'FAILED: <what>'. A clean run ends by
-- raising 'TEST RESULT: all N checks passed; rolled back' (so the result is
-- visible through an API that only returns the last statement) and then rolls
-- back.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f500000-0000-4000-8000-00000000000a', 'ZZ Edits Test A', 'https://zz-p5a.invalid'),
  ('0f500000-0000-4000-8000-00000000000b', 'ZZ Edits Test B', 'https://zz-p5b.invalid');
-- A value in a column the business information function must never touch.
UPDATE public.clients SET stripe_customer_id = 'cus_zz_not_real_a' WHERE id = '0f500000-0000-4000-8000-00000000000a';

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f500000-0000-4000-8000-000000000001', 'p5-admin@test.invalid',    '{"role":"admin"}'),
  ('0f500000-0000-4000-8000-000000000002', 'p5-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f500000-0000-4000-8000-000000000003', 'p5-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f500000-0000-4000-8000-000000000004', 'p5-client-a@test.invalid', '{"role":"client"}'),
  ('0f500000-0000-4000-8000-000000000005', 'p5-agent-a@test.invalid',  '{"role":"client"}'),
  ('0f500000-0000-4000-8000-000000000007', 'p5-agent-b@test.invalid',  '{"role":"client"}');

UPDATE public.profiles
   SET associated_client_ids = ARRAY['0f500000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0f500000-0000-4000-8000-000000000002', '0f500000-0000-4000-8000-000000000003',
              '0f500000-0000-4000-8000-000000000004');

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0f500000-0000-4000-8000-000000000005', 'zz-p5-agent-a', 'Edits test agent A'),
  ('0f500000-0000-4000-8000-000000000007', 'zz-p5-agent-b', 'Edits test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0f500000-0000-4000-8000-000000000005', '0f500000-0000-4000-8000-00000000000a'),
  ('0f500000-0000-4000-8000-000000000007', '0f500000-0000-4000-8000-00000000000b');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state)
SELECT c, m, 'active'
  FROM unnest(ARRAY['0f500000-0000-4000-8000-00000000000a', '0f500000-0000-4000-8000-00000000000b']::uuid[]) AS c,
       unnest(ARRAY['website', 'seo', 'aeo', 'authority']) AS m;

INSERT INTO public.website_pages (id, client_id, page_path, url) VALUES
  ('0f500000-0000-4000-8000-0000000000a1', '0f500000-0000-4000-8000-00000000000a', '/roofing', 'https://zz-p5a.invalid/roofing'),
  ('0f500000-0000-4000-8000-0000000000b1', '0f500000-0000-4000-8000-00000000000b', '/dental',  'https://zz-p5b.invalid/dental');
INSERT INTO public.services (id, client_id, name) VALUES
  ('0f500000-0000-4000-8000-0000000000a2', '0f500000-0000-4000-8000-00000000000a', 'ZZ Roofing'),
  ('0f500000-0000-4000-8000-0000000000b2', '0f500000-0000-4000-8000-00000000000b', 'ZZ Dental');
INSERT INTO public.service_areas (id, client_id, name) VALUES
  ('0f500000-0000-4000-8000-0000000000a3', '0f500000-0000-4000-8000-00000000000a', 'ZZ Concord');
INSERT INTO public.keywords (id, client_id, keyword) VALUES
  ('0f500000-0000-4000-8000-0000000000b4', '0f500000-0000-4000-8000-00000000000b', 'zz dentist');
INSERT INTO public.buyer_questions (id, client_id, question_text) VALUES
  ('0f500000-0000-4000-8000-0000000000b5', '0f500000-0000-4000-8000-00000000000b', 'ZZ does a crown hurt?');
INSERT INTO public.authority_entities (id, client_id, entity_type, name) VALUES
  ('0f500000-0000-4000-8000-0000000000b6', '0f500000-0000-4000-8000-00000000000b', 'business', 'ZZ Dental Co');
INSERT INTO public.marketing_tools (id, client_id, name, category, url, credentials_notes, tool_access_status) VALUES
  ('0f500000-0000-4000-8000-0000000000a7', '0f500000-0000-4000-8000-00000000000a', 'ZZ Registrar', 'domain', 'https://registrar.invalid', 'zz-not-a-real-secret', 'active'),
  ('0f500000-0000-4000-8000-0000000000b7', '0f500000-0000-4000-8000-00000000000b', 'ZZ Other Registrar', 'domain', 'https://registrar-b.invalid', NULL, 'active');

CREATE TEMP TABLE p5_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p5_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
GRANT ALL ON p5_results, p5_out TO authenticated, anon;
GRANT USAGE ON SEQUENCE p5_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p5_results (check_name) VALUES (label);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.act_as(uid uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Runs a statement and returns 'OK', the FF error code, or the SQLSTATE.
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

-- Keeps a function result under a name, so it is read in a later statement.
CREATE OR REPLACE FUNCTION pg_temp.keep(_k text, _v jsonb) RETURNS void LANGUAGE sql AS $$
  INSERT INTO p5_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p5_out WHERE k = _k $$;

-- Short names for the people and clients used below.
--   A = '0f500000-0000-4000-8000-00000000000a'   B = '...00b'
--   admin 001, account manager (assigned to A) 002, web designer 003,
--   client user 004, agent A 005, agent B 007

SET LOCAL ROLE authenticated;

-- 1. Website pages ---------------------------------------------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('p1', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'HTTPS://ZZ-P5A.invalid/Services/Gutters/'));
SELECT pg_temp.ok((pg_temp.got('p1')->>'created')::boolean AND pg_temp.got('p1')->'page'->>'url' = 'https://zz-p5a.invalid/Services/Gutters'
  AND pg_temp.got('p1')->'page'->>'page_path' = '/Services/Gutters' AND pg_temp.got('p1')->'page'->>'discovery_method' = 'manual',
  'a person can create a page; its address is stored normalized');
SELECT pg_temp.ok(pg_temp.got('p1')->'page'->>'verification_status' = 'needs_review' AND pg_temp.got('p1')->'page'->>'verified_by' IS NULL,
  'a page a person creates is not verified unless they say so');
SELECT pg_temp.keep('p1b', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/Services/Gutters'));
SELECT pg_temp.ok(NOT (pg_temp.got('p1b')->>'created')::boolean AND pg_temp.got('p1b')->'page'->>'id' = pg_temp.got('p1')->'page'->>'id',
  'saving the same address again updates the same page (safe to repeat)');
SELECT pg_temp.keep('p1c', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => (pg_temp.got('p1')->'page'->>'id')::uuid,
  _page_title => 'Gutter Installation', _page_type => 'service', _content_status => 'published', _index_status => 'indexed', _notes => 'ZZ staff note',
  _service_ids => ARRAY['0f500000-0000-4000-8000-0000000000a2'::uuid], _service_area_ids => ARRAY['0f500000-0000-4000-8000-0000000000a3'::uuid]));
SELECT pg_temp.ok(pg_temp.got('p1c')->'page'->>'page_title' = 'Gutter Installation' AND pg_temp.got('p1c')->'page'->>'page_type' = 'service'
  AND pg_temp.got('p1c')->'page'->>'content_status' = 'published' AND pg_temp.got('p1c')->>'notes' = 'ZZ staff note',
  'a person can edit a page by id: title, type, content state, index state and notes');
SELECT pg_temp.ok(pg_temp.got('p1c')->'services'->0->>'relation_state' = 'verified' AND pg_temp.got('p1c')->'service_areas'->0->>'relation_state' = 'verified',
  'service and service area links set by a person are verified');
SELECT pg_temp.ok(NOT (pg_temp.got('p1c')->'page' ? 'full_content'), 'the page body is not returned by the save function');

SELECT pg_temp.keep('p1d', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/gutters',
  _page_id => (pg_temp.got('p1')->'page'->>'id')::uuid));
SELECT pg_temp.ok(pg_temp.got('p1d')->'page'->>'url' = 'https://zz-p5a.invalid/gutters' AND pg_temp.got('p1d')->'page'->>'page_path' = '/gutters'
  AND pg_temp.got('p1d')->'page'->>'id' = pg_temp.got('p1')->'page'->>'id'
  AND (SELECT count(*) = 1 FROM public.website_page_aliases WHERE page_id = (pg_temp.got('p1')->'page'->>'id')::uuid
        AND alias_url = 'https://zz-p5a.invalid/Services/Gutters' AND reason = 'previous_url'),
  'correcting a page address keeps the page and records the old address as an alias');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/roofing', _page_id => %L)$q$,
  pg_temp.got('p1')->'page'->>'id')) = 'CONFLICT', 'a page address cannot be changed to one another page already has');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/Services/Gutters')$q$) = 'CONFLICT',
  'a new page cannot take an address recorded as another page''s old address');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/x', _page_type => 'spaceship')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'not a url')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/preview/x')$q$) = 'INVALID_INPUT',
  'an unknown page type, a non-URL and an editor address are refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => '0f500000-0000-4000-8000-0000000000b1', _page_title => 'zz')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => '0f500000-0000-4000-8000-0000000000a1', _service_ids => ARRAY['0f500000-0000-4000-8000-0000000000b2'::uuid])$q$) = 'INVALID_INPUT',
  'another client''s page id or service id is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => %L, _page_title => 'zz stale', _expected_updated_at => now() - interval '1 day')$q$,
  pg_temp.got('p1')->'page'->>'id')) = 'CONFLICT', 'an edit based on an out-of-date copy of the page is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => %L, _h1 => 'Gutters', _expected_updated_at => %L)$q$,
  pg_temp.got('p1')->'page'->>'id', pg_temp.got('p1d')->'page'->>'updated_at')) = 'OK', 'an edit based on the current copy of the page is accepted');

SELECT pg_temp.keep('v_p1', public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'website_page', (pg_temp.got('p1')->'page'->>'id')::uuid,
  'verified', 'https://zz-p5a.invalid/gutters', 'ZZ checked live'));
SELECT pg_temp.ok(pg_temp.got('v_p1')->'record'->>'verification_status' = 'verified' AND pg_temp.got('v_p1')->'record'->>'last_verified_at' IS NOT NULL
  AND pg_temp.got('v_p1')->'record'->>'verified_by' = '0f500000-0000-4000-8000-000000000002',
  'an account manager can verify a page; who and when are recorded');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('p1e', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => (pg_temp.got('p1')->'page'->>'id')::uuid, _h1 => 'Gutters'));
SELECT pg_temp.ok(pg_temp.got('p1e')->'page'->>'verification_status' = 'verified',
  'an agent saving the same values on a verified page changes nothing');
SELECT pg_temp.keep('p1f', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => (pg_temp.got('p1')->'page'->>'id')::uuid, _page_title => 'Gutters by an agent'));
SELECT pg_temp.ok(pg_temp.got('p1f')->'page'->>'verification_status' = 'needs_review' AND pg_temp.got('p1f')->'page'->>'verified_by' IS NULL,
  'an agent changing a verified page returns it to needs_review');
SELECT pg_temp.keep('p2', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/siding', _page_type => 'service'));
SELECT pg_temp.ok((pg_temp.got('p2')->>'created')::boolean AND pg_temp.got('p2')->'page'->>'verification_status' = 'needs_review'
  AND pg_temp.got('p2')->'page'->>'discovery_method' = 'agent', 'an agent can create a page; it is not verified');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/zz-agent', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot create a page as verified');
SELECT pg_temp.keep('p1g', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => (pg_temp.got('p1')->'page'->>'id')::uuid, _service_ids => ARRAY[]::uuid[]));
SELECT pg_temp.ok(pg_temp.got('p1g')->'services'->0->>'relation_state' = 'verified'
  AND pg_temp.got('p1g')->'links_not_removed'->'service_ids'->>0 = '0f500000-0000-4000-8000-0000000000a2',
  'an agent cannot remove a link a person set; what stayed is reported');
SELECT pg_temp.keep('p2b', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => (pg_temp.got('p2')->'page'->>'id')::uuid,
  _service_ids => ARRAY['0f500000-0000-4000-8000-0000000000a2'::uuid]));
SELECT pg_temp.ok(pg_temp.got('p2b')->'services'->0->>'relation_state' = 'proposed', 'a page link set by an agent is a proposal');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000004');
SELECT pg_temp.ok((SELECT count(*) FROM public.website_pages WHERE client_id = '0f500000-0000-4000-8000-00000000000a') >= 1
  AND (SELECT count(*) FROM public.website_page_notes) = 0, 'a client user can still read their pages but never the staff notes');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('p2c', public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => (pg_temp.got('p2')->'page'->>'id')::uuid, _content_status => 'archived'));
SELECT pg_temp.ok(pg_temp.got('p2c')->'page'->>'content_status' = 'archived' AND (SELECT count(*) FROM public.website_page_notes) = 1,
  'a page is archived by state, not deleted; staff read the page note');

-- 2. Keywords and target pages -------------------------------------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('k1', public.fulfillment_upsert_keyword('0f500000-0000-4000-8000-00000000000a', 'roof repiar concord nh', _target_market => 'concord nh'));
SELECT pg_temp.keep('k2', public.fulfillment_upsert_keyword('0f500000-0000-4000-8000-00000000000a', 'gutter cleaning concord nh', _target_market => 'concord nh'));
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('k1b', public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('k1')->'keyword'->>'id')::uuid,
  _keyword => 'Roof Repair Concord NH', _keyword_intent => 'local'));
SELECT pg_temp.ok(pg_temp.got('k1b')->'keyword'->>'keyword' = 'Roof Repair Concord NH' AND pg_temp.got('k1b')->'keyword'->>'keyword_normalized' = 'roof repair concord nh'
  AND pg_temp.got('k1b')->'keyword'->>'id' = pg_temp.got('k1')->'keyword'->>'id' AND pg_temp.got('k1b')->'keyword'->>'keyword_intent' = 'local',
  'a person can correct a keyword''s text by id; it stays the same record');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', %L, _keyword => 'Gutter  Cleaning Concord NH')$q$,
  pg_temp.got('k1')->'keyword'->>'id')) = 'CONFLICT', 'a keyword cannot be corrected into a copy of another keyword');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', %L, _status => 'paused', _expected_updated_at => now() - interval '1 day')$q$,
  pg_temp.got('k1')->'keyword'->>'id')) = 'CONFLICT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', %L, _device => 'fridge')$q$,
  pg_temp.got('k1')->'keyword'->>'id')) = 'INVALID_INPUT', 'a keyword edit from an out-of-date copy, or with an unknown device, is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', '0f500000-0000-4000-8000-0000000000b4', _keyword => 'zz stolen')$q$) = 'INVALID_INPUT',
  'another client''s keyword cannot be edited by passing its id');

SELECT pg_temp.keep('t1', public.fulfillment_set_keyword_target_pages('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('k1')->'keyword'->>'id')::uuid,
  ARRAY['0f500000-0000-4000-8000-0000000000a1'::uuid]));
SELECT pg_temp.ok(pg_temp.got('t1')->'target_pages'->0->>'relation_state' = 'verified' AND pg_temp.got('t1')->'target_pages'->0->>'id' IS NOT NULL
  AND (SELECT verified_by = '0f500000-0000-4000-8000-000000000002' FROM public.keyword_target_pages WHERE id = (pg_temp.got('t1')->'target_pages'->0->>'id')::uuid),
  'a target page a person assigns is verified, and who assigned it is recorded');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_keyword_target_pages('0f500000-0000-4000-8000-00000000000a', %L, ARRAY['0f500000-0000-4000-8000-0000000000b1'::uuid])$q$,
  pg_temp.got('k1')->'keyword'->>'id')) = 'INVALID_INPUT', 'a keyword cannot target another client''s page');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('t2', public.fulfillment_set_keyword_target_pages('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('k1')->'keyword'->>'id')::uuid,
  ARRAY[(pg_temp.got('p2')->'page'->>'id')::uuid]));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('t2')->'target_pages') = 2
  AND pg_temp.got('t2')->'not_removed_page_ids'->>0 = '0f500000-0000-4000-8000-0000000000a1'
  AND (SELECT relation_state = 'verified' FROM public.keyword_target_pages WHERE keyword_id = (pg_temp.got('k1')->'keyword'->>'id')::uuid AND page_id = '0f500000-0000-4000-8000-0000000000a1')
  AND (SELECT relation_state = 'proposed' FROM public.keyword_target_pages WHERE keyword_id = (pg_temp.got('k1')->'keyword'->>'id')::uuid AND page_id = (pg_temp.got('p2')->'page'->>'id')::uuid),
  'an agent adds a proposed target page and cannot remove or downgrade the verified one');
SELECT pg_temp.keep('agent_link', (SELECT to_jsonb(l) FROM public.keyword_target_pages l
  WHERE keyword_id = (pg_temp.got('k1')->'keyword'->>'id')::uuid AND page_id = (pg_temp.got('p2')->'page'->>'id')::uuid));

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('v_link', public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword_target_page', (pg_temp.got('agent_link')->>'id')::uuid, 'verified'));
SELECT pg_temp.ok(pg_temp.got('v_link')->'record'->>'relation_state' = 'verified', 'a person can confirm an agent''s proposed target page');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword_target_page', %L, 'stale')$q$,
  pg_temp.got('agent_link')->>'id')) = 'INVALID_INPUT', 'a target page link is verified or needs review, nothing else');
SELECT pg_temp.keep('t3', public.fulfillment_set_keyword_target_pages('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('k1')->'keyword'->>'id')::uuid,
  ARRAY['0f500000-0000-4000-8000-0000000000a1'::uuid]));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('t3')->'target_pages') = 1 AND jsonb_array_length(pg_temp.got('t3')->'not_removed_page_ids') = 0,
  'a person replaces the set of target pages, which removes the others');

SELECT pg_temp.keep('v_k1', public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', (pg_temp.got('k1')->'keyword'->>'id')::uuid, 'verified', NULL, 'ZZ agreed with client'));
SELECT pg_temp.ok(pg_temp.got('v_k1')->'record'->>'verification_status' = 'verified', 'an account manager can verify a keyword');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('k1c', public.fulfillment_upsert_keyword('0f500000-0000-4000-8000-00000000000a', 'roof repair concord nh', _target_market => 'concord nh', _keyword_intent => 'commercial'));
SELECT pg_temp.ok(pg_temp.got('k1c')->'keyword'->>'verification_status' = 'needs_review' AND pg_temp.got('k1c')->'keyword'->>'verified_by' IS NULL,
  'the OLDER upsert function obeys the same rule: an agent changing a verified keyword returns it to needs_review');
SELECT pg_temp.keep('k2b', public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('k2')->'keyword'->>'id')::uuid, _status => 'candidate'));
SELECT pg_temp.ok(pg_temp.got('k2b')->'keyword'->>'status' = 'candidate' AND pg_temp.got('k2b')->'keyword'->>'verification_status' = 'needs_review',
  'an agent can edit a keyword by id; the edit is never verified');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', %L, _verification_status => 'verified')$q$,
  pg_temp.got('k2')->'keyword'->>'id')) = 'FORBIDDEN', 'an agent cannot mark a keyword verified through the edit function');

-- 3. Buyer questions and answer coverage --------------------------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('q1', public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'How much does a new roof cost in Concord?',
  _stage_key => 'provider_comparison', _priority => 'high', _evidence_type => 'heard', _evidence_note => 'ZZ sales call',
  _service_ids => ARRAY['0f500000-0000-4000-8000-0000000000a2'::uuid], _page_ids => ARRAY['0f500000-0000-4000-8000-0000000000a1'::uuid],
  _service_area_ids => ARRAY['0f500000-0000-4000-8000-0000000000a3'::uuid]));
SELECT pg_temp.ok((pg_temp.got('q1')->>'created')::boolean AND pg_temp.got('q1')->'question'->>'stage_key' = 'provider_comparison'
  AND (pg_temp.got('q1')->>'evidence_added')::boolean AND pg_temp.got('q1')->'pages'->0->>'relation_state' = 'verified'
  AND pg_temp.got('q1')->'services'->0->>'relation_state' = 'verified' AND pg_temp.got('q1')->'service_areas'->0->>'relation_state' = 'verified',
  'a person can create a buyer question with its stage, evidence and links');
SELECT pg_temp.keep('q1b', public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', '  how much does a new roof   cost in concord?',
  _evidence_type => 'heard', _evidence_note => 'ZZ sales call'));
SELECT pg_temp.ok(NOT (pg_temp.got('q1b')->>'created')::boolean AND pg_temp.got('q1b')->'question'->>'id' = pg_temp.got('q1')->'question'->>'id'
  AND NOT (pg_temp.got('q1b')->>'evidence_added')::boolean AND pg_temp.got('q1b')->'question'->>'stage_key' = 'provider_comparison'
  AND (SELECT count(*) = 1 FROM public.buyer_question_evidence WHERE question_id = (pg_temp.got('q1')->'question'->>'id')::uuid),
  'the same question again is the same record; its stage is kept and the evidence is not doubled');
SELECT pg_temp.keep('q2', public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'Do you offer roof financing?'));
SELECT pg_temp.keep('q1c', public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'How much does a roof replacement cost in Concord NH?',
  _question_id => (pg_temp.got('q1')->'question'->>'id')::uuid, _stage_key => 'purchase_decision'));
SELECT pg_temp.ok(pg_temp.got('q1c')->'question'->>'question_text' = 'How much does a roof replacement cost in Concord NH?'
  AND pg_temp.got('q1c')->'question'->>'stage_key' = 'purchase_decision' AND pg_temp.got('q1c')->'question'->>'id' = pg_temp.got('q1')->'question'->>'id',
  'a person can correct a question''s wording and stage by id');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'do you offer ROOF financing?', _question_id => %L)$q$,
  pg_temp.got('q1')->'question'->>'id')) = 'CONFLICT', 'a question cannot be reworded into a copy of another question');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'ZZ stage test?', _stage_key => 'sixth_stage')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'ZZ evidence test?', _evidence_type => 'rumour')$q$) = 'INVALID_INPUT',
  'a stage outside the five fixed stages, or an unknown evidence type, is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', _question_id => '0f500000-0000-4000-8000-0000000000b5', _topic => 'zz')$q$) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', _question_id => %L, _page_ids => ARRAY['0f500000-0000-4000-8000-0000000000b1'::uuid])$q$,
  pg_temp.got('q1')->'question'->>'id')) = 'INVALID_INPUT', 'another client''s question id or page id is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', _question_id => %L, _topic => 'zz', _expected_updated_at => now() - interval '1 day')$q$,
  pg_temp.got('q1')->'question'->>'id')) = 'CONFLICT', 'a question edit from an out-of-date copy is refused');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('q3', public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'How long does a roof last?', _stage_key => 'problem_awareness',
  _evidence_type => 'searched', _page_ids => ARRAY['0f500000-0000-4000-8000-0000000000a1'::uuid]));
SELECT pg_temp.ok((pg_temp.got('q3')->>'created')::boolean AND pg_temp.got('q3')->'question'->>'verification_status' = 'needs_review'
  AND pg_temp.got('q3')->'pages'->0->>'relation_state' = 'proposed', 'an agent can add a question; it and its links are unverified proposals');
SELECT pg_temp.keep('c1', public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('q1')->'question'->>'id')::uuid, 'partial',
  _answer_score => 2, _rationale => 'ZZ price range missing', _answer_page_id => '0f500000-0000-4000-8000-0000000000a1'));
SELECT pg_temp.ok(pg_temp.got('c1')->'evaluation'->>'verification_status' = 'needs_review' AND pg_temp.got('c1')->'evaluation'->>'evaluator_kind' = 'agent',
  'an agent''s answer evaluation is recorded as needs_review');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', %L, 'adequate', _answer_page_id => '0f500000-0000-4000-8000-0000000000a1', _verified => true)$q$,
  pg_temp.got('q1')->'question'->>'id')) = 'FORBIDDEN', 'an agent cannot mark an answer evaluation verified');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', %L, 'adequate', _verified => true)$q$,
  pg_temp.got('q1')->'question'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', %L, 'excellent')$q$, pg_temp.got('q1')->'question'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', %L, 'partial', _answer_score => 9)$q$, pg_temp.got('q1')->'question'->>'id')) = 'INVALID_INPUT',
  'verified coverage needs the answering page; unknown coverage values and scores are refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', %L, 'adequate', _answer_page_id => '0f500000-0000-4000-8000-0000000000b1', _verified => true)$q$,
  pg_temp.got('q1')->'question'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', '0f500000-0000-4000-8000-0000000000b5', 'unanswered')$q$) = 'INVALID_INPUT',
  'coverage cannot name another client''s page or question');
SELECT pg_temp.keep('c2', public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('q1')->'question'->>'id')::uuid, 'adequate',
  _answer_score => 4, _rationale => 'ZZ read the page', _answer_page_id => '0f500000-0000-4000-8000-0000000000a1', _verified => true));
SELECT pg_temp.ok(pg_temp.got('c2')->'evaluation'->>'verification_status' = 'verified' AND pg_temp.got('c2')->'evaluation'->>'evaluator_kind' = 'fmm'
  AND (SELECT count(*) = 2 FROM public.buyer_question_evaluations WHERE question_id = (pg_temp.got('q1')->'question'->>'id')::uuid),
  'a person records verified coverage as a new evaluation; the agent''s earlier one is kept');
SELECT pg_temp.ok((SELECT coverage_state = 'adequate' AND evaluation_verification_status = 'verified' AND answer_page_id = '0f500000-0000-4000-8000-0000000000a1'
                     AND evaluator_kind = 'fmm' FROM public.buyer_question_current WHERE id = (pg_temp.got('q1')->'question'->>'id')::uuid)
  AND (SELECT relation_type = 'answers' AND relation_state = 'verified' FROM public.buyer_question_pages
        WHERE question_id = (pg_temp.got('q1')->'question'->>'id')::uuid AND page_id = '0f500000-0000-4000-8000-0000000000a1'),
  'the current view shows the verified coverage and its page, and the page is linked as the verified answer');
SELECT pg_temp.keep('c2b', public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('q1')->'question'->>'id')::uuid, 'adequate',
  _answer_score => 4, _rationale => 'ZZ read the page', _answer_page_id => '0f500000-0000-4000-8000-0000000000a1', _verified => true));
SELECT pg_temp.ok((pg_temp.got('c2b')->>'duplicate')::boolean AND (SELECT count(*) = 2 FROM public.buyer_question_evaluations WHERE question_id = (pg_temp.got('q1')->'question'->>'id')::uuid),
  'repeating the same evaluation does not add a second copy');
SELECT pg_temp.keep('c3', public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('q2')->'question'->>'id')::uuid, 'unknown', _rationale => 'ZZ withdrawn'));
SELECT pg_temp.ok((SELECT coverage_state = 'unknown' AND last_evaluated_at IS NOT NULL FROM public.buyer_question_current WHERE id = (pg_temp.got('q2')->'question'->>'id')::uuid),
  'a person can record coverage as unknown');
SELECT pg_temp.keep('q2b', public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', _question_id => (pg_temp.got('q2')->'question'->>'id')::uuid, _status => 'archived'));
SELECT pg_temp.ok(pg_temp.got('q2b')->'question'->>'status' = 'archived', 'a question is archived by state, not deleted');

-- 4. Business and expert entities, profiles, opportunities ---------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('e1', public.fulfillment_upsert_authority_entity('0f500000-0000-4000-8000-00000000000a', 'business', 'ZZ Roofng Co', _is_primary => true));
SELECT pg_temp.keep('e2', public.fulfillment_upsert_authority_entity('0f500000-0000-4000-8000-00000000000a', 'business', 'ZZ Roofing Holdings'));
SELECT pg_temp.keep('e3', public.fulfillment_upsert_authority_entity('0f500000-0000-4000-8000-00000000000a', 'expert', 'ZZ Jane Doe'));
SELECT pg_temp.keep('pr1', public.fulfillment_upsert_authority_profile('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('e1')->'entity'->>'id')::uuid, 'LinkedIn', 'https://social.invalid/zz-roofing'));
SELECT pg_temp.keep('pr2', public.fulfillment_upsert_authority_profile('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('e1')->'entity'->>'id')::uuid, 'BBB', 'https://bbb.invalid/zz-roofing'));
SELECT pg_temp.keep('o1', public.fulfillment_upsert_authority_opportunity('0f500000-0000-4000-8000-00000000000a', 'zz-opp-chamber', 'membership', 'Join the ZZ Chamber'));
SELECT pg_temp.keep('o2', public.fulfillment_upsert_authority_opportunity('0f500000-0000-4000-8000-00000000000a', 'zz-opp-builders', 'membership', 'Join the ZZ Builders Association'));
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', %L, _is_primary => true)$q$,
  pg_temp.got('e2')->'entity'->>'id')) = 'CONFLICT', 'an agent cannot change which business entity is primary');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('e1b', public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('e1')->'entity'->>'id')::uuid,
  _name => 'ZZ Roofing Co', _description => 'ZZ family roofer', _verification_status => 'verified'));
SELECT pg_temp.ok(pg_temp.got('e1b')->'entity'->>'name' = 'ZZ Roofing Co' AND pg_temp.got('e1b')->'entity'->>'id' = pg_temp.got('e1')->'entity'->>'id'
  AND pg_temp.got('e1b')->'entity'->>'verification_status' = 'verified' AND pg_temp.got('e1b')->'entity'->>'verified_by' = '0f500000-0000-4000-8000-000000000002',
  'a person can correct an entity''s name by id and verify it in the same step');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', %L, _name => 'zz roofing HOLDINGS')$q$,
  pg_temp.got('e1')->'entity'->>'id')) = 'CONFLICT', 'an entity cannot be renamed into a copy of another entity');
SELECT pg_temp.keep('e2b', public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('e2')->'entity'->>'id')::uuid, _is_primary => true));
SELECT pg_temp.ok((pg_temp.got('e2b')->'entity'->>'is_primary')::boolean
  AND (SELECT NOT is_primary FROM public.authority_entities WHERE id = (pg_temp.got('e1')->'entity'->>'id')::uuid)
  AND (SELECT count(*) = 1 FROM public.authority_entities WHERE client_id = '0f500000-0000-4000-8000-00000000000a' AND entity_type = 'business' AND is_primary),
  'a person can move the primary mark; there is still exactly one primary business');
SELECT pg_temp.keep('e3b', public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('e3')->'entity'->>'id')::uuid,
  _role_title => 'Owner', _status => 'retired'));
SELECT pg_temp.ok(pg_temp.got('e3b')->'entity'->>'role_title' = 'Owner' AND pg_temp.got('e3b')->'entity'->>'status' = 'retired',
  'an expert''s role can be edited and the expert retired (archived by state)');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', '0f500000-0000-4000-8000-0000000000b6', _name => 'zz stolen')$q$) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', %L, _description => 'zz', _expected_updated_at => now() - interval '1 day')$q$,
  pg_temp.got('e1')->'entity'->>'id')) = 'CONFLICT', 'another client''s entity id, or an out-of-date copy, is refused');

SELECT pg_temp.keep('pr1b', public.fulfillment_update_authority_profile('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('pr1')->'profile'->>'id')::uuid,
  _profile_url => 'HTTPS://Social.invalid/company/zz-roofing/', _profile_type => 'social', _sameas_eligibility => 'eligible'));
SELECT pg_temp.ok(pg_temp.got('pr1b')->'profile'->>'profile_url' = 'https://social.invalid/company/zz-roofing' AND pg_temp.got('pr1b')->'profile'->>'sameas_eligibility' = 'eligible',
  'a person can correct a profile''s address by id');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_authority_profile('0f500000-0000-4000-8000-00000000000a', %L, _profile_url => 'https://bbb.invalid/zz-roofing')$q$,
  pg_temp.got('pr1')->'profile'->>'id')) = 'CONFLICT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_authority_profile('0f500000-0000-4000-8000-00000000000a', %L, _profile_url => 'zz nonsense')$q$,
  pg_temp.got('pr1')->'profile'->>'id')) = 'INVALID_INPUT', 'a profile address that collides with another profile, or is not a URL, is refused');

SELECT pg_temp.keep('o1b', public.fulfillment_update_authority_opportunity('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('o1')->'opportunity'->>'id')::uuid,
  _title => 'Join the ZZ Chamber of Commerce', _organization => 'ZZ Chamber', _opportunity_target => 'https://chamber.invalid/join/',
  _opportunity_rationale => 'ZZ local trust', _opportunity_deadline => DATE '2027-03-01', _opportunity_stage => 'approved'));
SELECT pg_temp.ok(pg_temp.got('o1b')->'opportunity'->>'title' = 'Join the ZZ Chamber of Commerce' AND pg_temp.got('o1b')->'opportunity'->>'opportunity_stage' = 'approved'
  AND pg_temp.got('o1b')->'opportunity'->>'opportunity_target' = 'https://chamber.invalid/join' AND pg_temp.got('o1b')->'opportunity'->>'opportunity_deadline' = '2027-03-01',
  'a person can edit an opportunity by id and approve it');
SELECT pg_temp.keep('o1c', public.fulfillment_update_authority_opportunity('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('o1')->'opportunity'->>'id')::uuid, _clear_deadline => true));
SELECT pg_temp.ok(pg_temp.got('o1c')->'opportunity'->>'opportunity_deadline' IS NULL AND pg_temp.got('o1c')->'opportunity'->>'organization' = 'ZZ Chamber',
  'a deadline can be cleared without touching the other fields');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_authority_opportunity('0f500000-0000-4000-8000-00000000000a', %L, _title => 'join the zz builders association')$q$,
  pg_temp.got('o1')->'opportunity'->>'id')) = 'CONFLICT', 'an opportunity cannot be retitled into a copy of another open opportunity');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_authority_opportunity('0f500000-0000-4000-8000-00000000000a', %L, _opportunity_stage => 'won')$q$,
  pg_temp.got('o2')->'opportunity'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_authority_opportunity('0f500000-0000-4000-8000-00000000000a', %L, _opportunity_stage => 'approved')$q$,
  pg_temp.got('o2')->'opportunity'->>'id')) = 'FORBIDDEN', 'an agent still cannot approve an opportunity or mark it won');
SELECT pg_temp.keep('o2b', public.fulfillment_update_authority_opportunity('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('o2')->'opportunity'->>'id')::uuid, _opportunity_stage => 'dismissed'));
SELECT pg_temp.ok(pg_temp.got('o2b')->'opportunity'->>'opportunity_stage' = 'dismissed', 'an opportunity is dismissed (archived by stage), not deleted');
SELECT pg_temp.keep('e1c', public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('e1')->'entity'->>'id')::uuid, _description => 'ZZ rewritten by an agent'));
SELECT pg_temp.ok(pg_temp.got('e1c')->'entity'->>'verification_status' = 'needs_review' AND pg_temp.got('e1c')->'entity'->>'verified_by' IS NULL,
  'an agent changing a verified entity returns it to needs_review');

-- 5. Business information (people only) -----------------------------------------------
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ agent tried', _phone => '(603) 555-0100')$q$) = 'FORBIDDEN',
  'an agent cannot change business information');
RESET ROLE;
SELECT pg_temp.keep('client_before', (SELECT to_jsonb(c) - ARRAY['brand_name', 'legal_name', 'industry', 'hq_city', 'timezone', 'updated_at'] FROM public.clients c WHERE c.id = '0f500000-0000-4000-8000-00000000000a'));
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('b1', public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ client moved office',
  _brand_name => 'ZZ Roofing', _legal_name => 'ZZ Roofing LLC', _timezone => 'America/New_York',
  _business_name => 'ZZ Roofing', _phone => '(603) 555-0100', _address_line1 => '1 ZZ Main St', _city => 'Concord', _state => 'NH', _postal_code => '03301',
  _hours => '{"mon":[{"open":"08:00","close":"17:00"}]}'::jsonb));
SELECT pg_temp.ok(pg_temp.got('b1')->'client'->>'brand_name' = 'ZZ Roofing' AND pg_temp.got('b1')->'client'->>'timezone' = 'America/New_York'
  AND (pg_temp.got('b1')->>'location_created')::boolean AND pg_temp.got('b1')->'location'->>'phone_digits' = '6035550100'
  AND (pg_temp.got('b1')->'location'->>'is_primary')::boolean,
  'an account manager can set the business name, time zone and the primary location''s address, phone and hours');
RESET ROLE;
SELECT pg_temp.ok((SELECT to_jsonb(c) - ARRAY['brand_name', 'legal_name', 'industry', 'hq_city', 'timezone', 'updated_at'] FROM public.clients c
                    WHERE c.id = '0f500000-0000-4000-8000-00000000000a') = pg_temp.got('client_before')
  AND (SELECT stripe_customer_id = 'cus_zz_not_real_a' AND name = 'ZZ Edits Test A' AND website_url = 'https://zz-p5a.invalid' FROM public.clients WHERE id = '0f500000-0000-4000-8000-00000000000a'),
  'no client column outside the allowed five was touched (billing, account name and website are as before)');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.fulfillment_audit_log
                    WHERE client_id = '0f500000-0000-4000-8000-00000000000a' AND table_name = 'business_info' AND actor_kind = 'fmm'
                      AND actor_id = '0f500000-0000-4000-8000-000000000002' AND after ->> 'reason' = 'ZZ client moved office'
                      AND before -> 'client' ->> 'brand_name' IS NULL AND after -> 'client' ->> 'brand_name' = 'ZZ Roofing')
  AND (SELECT count(*) = 0 FROM public.fulfillment_audit_log WHERE client_id = '0f500000-0000-4000-8000-00000000000a' AND (before::text || after::text) LIKE '%cus_zz_not_real_a%'),
  'the change is audited with who, their role, the reason and before/after, and no billing value is copied into the log');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('b2', public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ correction', _legal_name => '', _phone => '603-555-0199'));
SELECT pg_temp.ok(pg_temp.got('b2')->'client'->>'legal_name' IS NULL AND pg_temp.got('b2')->'client'->>'brand_name' = 'ZZ Roofing'
  AND pg_temp.got('b2')->'location'->>'phone' = '603-555-0199' AND NOT (pg_temp.got('b2')->>'location_created')::boolean
  AND pg_temp.got('b2')->'location'->>'city' = 'Concord' AND (SELECT count(*) = 1 FROM public.client_locations WHERE client_id = '0f500000-0000-4000-8000-00000000000a'),
  'an empty value clears a field; fields that were not sent are kept; the same location is edited');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', '', _phone => '1')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ reason', _timezone => 'Mars/Olympus')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ reason', _hours => '[]'::jsonb)$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ reason')$q$) = 'INVALID_INPUT',
  'a missing reason, an unknown time zone, malformed hours or an empty change is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000b', 'ZZ wrong client', _phone => '1')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ stale copy', _phone => '2', _expected_location_updated_at => now() - interval '1 day')$q$) = 'CONFLICT',
  'an account manager cannot change a client they are not assigned to; an out-of-date copy is refused');
SELECT pg_temp.keep('h_biz', public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'business_info', '0f500000-0000-4000-8000-00000000000a'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('h_biz')->'entries') >= 3
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h_biz')->'entries') e WHERE e->>'table_name' = 'client_locations' AND e->>'actor_kind' = 'fmm'),
  'the business information history shows the decision and the location row changes');

-- 6. Domains, tools, account links, contacts ----------------------------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('d1', public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', 'https://www.ZZ-P5A.invalid/contact', _domain_registrar => 'ZZ Registrar Inc'));
SELECT pg_temp.ok((pg_temp.got('d1')->>'created')::boolean AND pg_temp.got('d1')->'domain'->>'domain' = 'zz-p5a.invalid'
  AND pg_temp.got('d1')->'domain'->>'verification_status' = 'needs_review', 'an agent can record a domain; the name is cleaned and it is not verified');
SELECT pg_temp.keep('d1b', public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', 'zz-p5a.invalid', _dns_provider => 'ZZ DNS'));
SELECT pg_temp.ok(NOT (pg_temp.got('d1b')->>'created')::boolean AND pg_temp.got('d1b')->'domain'->>'id' = pg_temp.got('d1')->'domain'->>'id'
  AND pg_temp.got('d1b')->'domain'->>'domain_registrar' = 'ZZ Registrar Inc', 'saving the same domain again updates the same record');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('d1c', public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', _domain_id => (pg_temp.got('d1')->'domain'->>'id')::uuid,
  _is_primary => true, _domain_auto_renewal => 'on', _expiry_date => DATE '2028-01-15', _domain_nameservers => ARRAY['NS1.zz-dns.invalid', 'ns2.zz-dns.invalid'],
  _verification_status => 'verified', _source_url => 'https://registrar.invalid/zz'));
SELECT pg_temp.ok((pg_temp.got('d1c')->'domain'->>'is_primary')::boolean AND pg_temp.got('d1c')->'domain'->>'expiry_date' = '2028-01-15'
  AND pg_temp.got('d1c')->'domain'->'domain_nameservers'->>0 = 'ns1.zz-dns.invalid' AND pg_temp.got('d1c')->'domain'->>'verification_status' = 'verified',
  'a person can edit a domain by id and verify it');
SELECT pg_temp.keep('d2', public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', 'zz-p5a-old.invalid'));
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', 'zz-p5a.invalid', _domain_id => %L)$q$,
  pg_temp.got('d2')->'domain'->>'id')) = 'CONFLICT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', 'not a domain')$q$) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', _domain_id => %L, _dns_provider => 'zz', _expected_updated_at => now() - interval '1 day')$q$,
  pg_temp.got('d2')->'domain'->>'id')) = 'CONFLICT', 'a domain cannot be renamed onto another one; a bad name or an out-of-date copy is refused');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', _domain_id => %L, _is_primary => true)$q$,
  pg_temp.got('d2')->'domain'->>'id')) = 'CONFLICT', 'an agent cannot change which domain is primary');
SELECT pg_temp.keep('d1d', public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', _domain_id => (pg_temp.got('d1')->'domain'->>'id')::uuid, _hosting_provider => 'ZZ Host'));
SELECT pg_temp.ok(pg_temp.got('d1d')->'domain'->>'verification_status' = 'needs_review', 'an agent changing a verified domain returns it to needs_review');

SELECT pg_temp.keep('tool_agent', public.fulfillment_save_tool('0f500000-0000-4000-8000-00000000000a', 'ZZ Analytics', _category => 'analytics', _url => 'https://analytics.invalid',
  _tool_account_id => 'zz-acct-42', _tool_access_status => 'pending'));
SELECT pg_temp.ok((pg_temp.got('tool_agent')->>'created')::boolean AND pg_temp.got('tool_agent')->'tool'->>'verification_status' = 'needs_review'
  AND pg_temp.got('tool_agent')->'tool'->>'tool_account_id' = 'zz-acct-42', 'an agent can record a tool account; it is not verified');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_domain_accounts('0f500000-0000-4000-8000-00000000000a', %L, '[]'::jsonb)$q$, pg_temp.got('d1')->'domain'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_client_contact('0f500000-0000-4000-8000-00000000000a', 'ZZ Agent Made')$q$) = 'FORBIDDEN',
  'an agent cannot link a domain to an account or add a client contact');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('tool1', public.fulfillment_save_tool('0f500000-0000-4000-8000-00000000000a', _tool_id => '0f500000-0000-4000-8000-0000000000a7',
  _owner => 'ZZ Client owns it', _tool_permissions => 'ZZ admin', _website_execution_platform => 'duda', _verification_status => 'verified'));
SELECT pg_temp.ok(pg_temp.got('tool1')->'tool'->>'owner' = 'ZZ Client owns it' AND pg_temp.got('tool1')->'tool'->>'verification_status' = 'verified'
  AND NOT (pg_temp.got('tool1')->'tool' ? 'credentials_notes') AND NOT (pg_temp.got('tool1')->'tool' ? 'cost_per_month')
  AND pg_temp.got('tool1')::text NOT LIKE '%zz-not-a-real-secret%', 'a person can edit a tool by id; the result never carries credentials or cost');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_tool('0f500000-0000-4000-8000-00000000000a', _tool_id => '0f500000-0000-4000-8000-0000000000a7', _name => 'zz analytics')$q$) = 'CONFLICT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_tool('0f500000-0000-4000-8000-00000000000a', _tool_id => '0f500000-0000-4000-8000-0000000000b7', _owner => 'zz')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_tool('0f500000-0000-4000-8000-00000000000a', 'ZZ New Tool')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_tool('0f500000-0000-4000-8000-00000000000a', _tool_id => '0f500000-0000-4000-8000-0000000000a7', _tool_access_status => 'maybe')$q$) = 'INVALID_INPUT',
  'a tool cannot take another tool''s name; another client''s tool, a tool with no address, or an unknown access status is refused');
SELECT pg_temp.keep('da1', public.fulfillment_set_domain_accounts('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('d1')->'domain'->>'id')::uuid,
  '[{"tool_id":"0f500000-0000-4000-8000-0000000000a7","account_role":"registrar"}]'::jsonb));
SELECT pg_temp.ok(pg_temp.got('da1')->'accounts'->0->>'account_role' = 'registrar', 'a person can say which account holds a domain');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_domain_accounts('0f500000-0000-4000-8000-00000000000a', %L, '[{"tool_id":"0f500000-0000-4000-8000-0000000000b7","account_role":"dns"}]'::jsonb)$q$,
  pg_temp.got('d1')->'domain'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_domain_accounts('0f500000-0000-4000-8000-00000000000a', %L, '[{"tool_id":"x","account_role":"owner"}]'::jsonb)$q$,
  pg_temp.got('d1')->'domain'->>'id')) = 'INVALID_INPUT', 'a domain cannot be linked to another client''s tool or with a made-up role');

SELECT pg_temp.keep('ct1', public.fulfillment_save_client_contact('0f500000-0000-4000-8000-00000000000a', 'ZZ Owner', _client_contact_email => 'Owner@zz-p5a.invalid',
  _approval_authority => 'all', _is_primary => true, _mark_verified => true));
SELECT pg_temp.ok((pg_temp.got('ct1')->>'created')::boolean AND pg_temp.got('ct1')->'contact'->>'approval_authority' = 'all'
  AND pg_temp.got('ct1')->'contact'->>'verified_by' = '0f500000-0000-4000-8000-000000000002', 'a person can add a client contact');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_client_contact('0f500000-0000-4000-8000-00000000000a', 'ZZ Twin', _client_contact_email => 'owner@ZZ-P5A.invalid')$q$) = 'CONFLICT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_client_contact('0f500000-0000-4000-8000-00000000000a', 'ZZ Bad', _client_contact_email => 'not-an-email')$q$) = 'INVALID_INPUT',
  'a second contact with the same email, or a malformed email, is refused');
SELECT pg_temp.keep('ct1b', public.fulfillment_save_client_contact('0f500000-0000-4000-8000-00000000000a', _contact_id => (pg_temp.got('ct1')->'contact'->>'id')::uuid,
  _client_contact_role => 'Owner', _status => 'former'));
SELECT pg_temp.ok(pg_temp.got('ct1b')->'contact'->>'status' = 'former' AND pg_temp.got('ct1b')->'contact'->>'client_contact_role' = 'Owner'
  AND pg_temp.got('ct1b')->'contact'->>'full_name' = 'ZZ Owner', 'a contact is edited by id and archived by state');
RESET ROLE;
SELECT pg_temp.ok((SELECT credentials_notes = 'zz-not-a-real-secret' FROM public.marketing_tools WHERE id = '0f500000-0000-4000-8000-0000000000a7')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'marketing_tools' AND record_id = '0f500000-0000-4000-8000-0000000000a7')
  AND (SELECT count(*) = 0 FROM public.fulfillment_audit_log WHERE COALESCE(before::text, '') || COALESCE(after::text, '') LIKE '%zz-not-a-real-secret%'),
  'editing a tool leaves its credentials note untouched, and the note is never copied into the audit log');
SET LOCAL ROLE authenticated;

-- 7. Verification: people only, fixed record types, one client -----------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', %L, 'verified')$q$, pg_temp.got('k2')->'keyword'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', %L, 'needs_review')$q$, pg_temp.got('k2')->'keyword'->>'id')) = 'FORBIDDEN'
  AND (SELECT verification_status = 'needs_review' FROM public.keywords WHERE id = (pg_temp.got('k2')->'keyword'->>'id')::uuid),
  'an agent cannot set a verification status at all');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'invoice', %L, 'verified')$q$, pg_temp.got('k2')->'keyword'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keywords; DROP TABLE public.keywords', %L, 'verified')$q$, pg_temp.got('k2')->'keyword'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'client_contact', %L, 'verified')$q$, pg_temp.got('ct1')->'contact'->>'id')) = 'INVALID_INPUT',
  'a record type outside the fixed list is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', %L, 'certain')$q$, pg_temp.got('k2')->'keyword'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', %L, 'verified', 'ftp://zz.invalid/x')$q$, pg_temp.got('k2')->'keyword'->>'id')) = 'INVALID_INPUT',
  'an unknown status or a source that is not a web address is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', '0f500000-0000-4000-8000-0000000000b4', 'verified')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'authority_entity', '0f500000-0000-4000-8000-0000000000b6', 'verified')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'tool', '0f500000-0000-4000-8000-0000000000b7', 'verified')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000b', 'keyword', '0f500000-0000-4000-8000-0000000000b4', 'verified')$q$) = 'FORBIDDEN',
  'another client''s record cannot be verified, with either client id');
SELECT pg_temp.keep('v_many', jsonb_build_object(
  'question', public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'buyer_question', (pg_temp.got('q3')->'question'->>'id')::uuid, 'verified'),
  'profile',  public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'authority_profile', (pg_temp.got('pr2')->'profile'->>'id')::uuid, 'verified', 'https://bbb.invalid/zz-roofing'),
  'opportunity', public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'authority_opportunity', (pg_temp.got('o1')->'opportunity'->>'id')::uuid, 'self_reported'),
  'domain',   public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'client_domain', (pg_temp.got('d2')->'domain'->>'id')::uuid, 'not_found', NULL, 'ZZ whois shows nothing'),
  'tool',     public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'tool', (pg_temp.got('tool_agent')->'tool'->>'id')::uuid, 'verified')));
SELECT pg_temp.ok(pg_temp.got('v_many')->'question'->'record'->>'verification_status' = 'verified'
  AND pg_temp.got('v_many')->'profile'->'record'->>'source_url' = 'https://bbb.invalid/zz-roofing'
  AND pg_temp.got('v_many')->'opportunity'->'record'->>'verification_status' = 'self_reported' AND pg_temp.got('v_many')->'opportunity'->'record'->>'verified_by' IS NULL
  AND pg_temp.got('v_many')->'domain'->'record'->>'verification_status' = 'not_found'
  AND pg_temp.got('v_many')->'tool'->'record'->>'verification_status' = 'verified' AND NOT (pg_temp.got('v_many')->'tool'->'record' ? 'credentials_notes'),
  'an account manager can set the status of a question, profile, opportunity, domain and tool');
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.fulfillment_verifications') = '42501', 'verification notes cannot be read from their table directly');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('v_admin', public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000b', 'keyword', '0f500000-0000-4000-8000-0000000000b4', 'verified'));
SELECT pg_temp.ok(pg_temp.got('v_admin')->'record'->>'verified_by' = '0f500000-0000-4000-8000-000000000001', 'an admin can verify a record of any client');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('q3b', public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', _question_id => (pg_temp.got('q3')->'question'->>'id')::uuid, _topic => 'ZZ lifespan'));
SELECT pg_temp.ok(pg_temp.got('q3b')->'question'->>'verification_status' = 'needs_review', 'an agent changing a verified question returns it to needs_review');
SELECT pg_temp.keep('pr2b', public.fulfillment_upsert_authority_profile('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('e1')->'entity'->>'id')::uuid, 'Better Business Bureau', 'https://bbb.invalid/zz-roofing'));
SELECT pg_temp.ok(pg_temp.got('pr2b')->'profile'->>'verification_status' = 'needs_review', 'the older profile upsert also returns a verified profile to needs_review when an agent changes it');

-- 8. Audit and history --------------------------------------------------------------------
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'keywords' AND record_id = (pg_temp.got('k1')->'keyword'->>'id')::uuid
                     AND action = 'UPDATE' AND actor_kind = 'fmm' AND actor_id = '0f500000-0000-4000-8000-000000000002' AND before ->> 'keyword' = 'roof repiar concord nh' AND after ->> 'keyword' = 'Roof Repair Concord NH')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'keywords' AND record_id = (pg_temp.got('k1')->'keyword'->>'id')::uuid
                     AND actor_kind = 'agent' AND actor_id = '0f500000-0000-4000-8000-000000000005')
  AND (SELECT keyword = 'zz dentist' FROM public.keywords WHERE id = '0f500000-0000-4000-8000-0000000000b4')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'keywords' AND record_id = '0f500000-0000-4000-8000-0000000000b4' AND actor_kind = 'admin')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'keywords' AND record_id = '0f500000-0000-4000-8000-0000000000b4' AND action = 'INSERT' AND actor_kind = 'system'),
  'every write is audited with the actor and the actor''s kind (admin, fmm, agent, system) and before/after');
SELECT pg_temp.ok((SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'website_pages' AND actor_kind = 'fmm')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'buyer_question_evaluations' AND actor_kind = 'agent')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'authority_opportunities' AND actor_kind = 'fmm')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'client_domains' AND actor_kind = 'agent')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'client_contacts' AND actor_kind = 'fmm')
  AND (SELECT count(*) > 0 FROM public.fulfillment_audit_log WHERE table_name = 'keyword_target_pages' AND action = 'DELETE' AND actor_kind = 'fmm'),
  'pages, evaluations, opportunities, domains, contacts and link removals all leave audit rows');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('h_k1', public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'keyword', (pg_temp.got('k1')->'keyword'->>'id')::uuid));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('h_k1')->'entries') >= 4
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h_k1')->'entries') e WHERE e->>'actor_kind' = 'fmm' AND e->'changed_fields' ? 'keyword')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h_k1')->'entries') e WHERE e->>'actor_kind' = 'agent' AND e->>'actor_label' = 'Edits test agent A')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h_k1')->'entries') e WHERE e->>'table_name' = 'keyword_target_pages')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h_k1')->'verifications') v WHERE v->>'note' = 'ZZ agreed with client'),
  'the client''s agent can read a keyword''s history: who changed what, its links and the verification note');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'payroll', '0f500000-0000-4000-8000-0000000000a1')$q$) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'client_contact', %L)$q$, pg_temp.got('ct1')->'contact'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'business_info', '0f500000-0000-4000-8000-00000000000a')$q$) = 'FORBIDDEN',
  'history refuses an unknown record type, and an agent cannot read contact or business information history');
SELECT pg_temp.keep('h_tool', public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'tool', '0f500000-0000-4000-8000-0000000000a7'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('h_tool')->'entries') >= 1 AND pg_temp.got('h_tool')::text NOT LIKE '%zz-not-a-real-secret%'
  AND pg_temp.got('h_tool')::text NOT LIKE '%credentials_notes%', 'a tool''s history never shows its credentials note');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'keyword', %L)$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'FORBIDDEN',
  'another client''s agent cannot read the history');
SELECT pg_temp.keep('h_cross', public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000b', 'keyword', (pg_temp.got('k1')->'keyword'->>'id')::uuid));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('h_cross')->'entries') = 0 AND jsonb_array_length(pg_temp.got('h_cross')->'verifications') = 0,
  'asking for client A''s record under client B returns nothing');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/zz-b')$q$) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', %L, _status => 'paused')$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', %L, _description => 'zz')$q$, pg_temp.got('e1')->'entity'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', 'zz-b-try.invalid')$q$) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000b', %L, _status => 'paused')$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'INVALID_INPUT',
  'agent B cannot write to client A, by naming client A or by naming its own client with A''s record id');

-- 9. Roles with no Fulfillment access, direct writes, anonymous callers ----------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/zz-d')$q$) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', %L, 'verified')$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ designer', _phone => '1')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_tool('0f500000-0000-4000-8000-00000000000a', 'ZZ Designer Tool', _category => 'x', _url => 'https://x.invalid')$q$) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'keyword', %L)$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'FORBIDDEN',
  'a web designer assigned to the client can use none of these functions');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000004');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'ZZ client question?')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ client', _phone => '1')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'website_page', '0f500000-0000-4000-8000-0000000000a1')$q$) = 'FORBIDDEN',
  'a client user can use none of these functions');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.website_page_notes (client_id, page_id, notes) VALUES ('0f500000-0000-4000-8000-00000000000a', '0f500000-0000-4000-8000-0000000000a1', 'zz')$q$) = '42501'
  AND pg_temp.code($q$UPDATE public.keywords SET verification_status = 'verified'$q$) = '42501'
  AND pg_temp.code($q$UPDATE public.client_domains SET is_primary = true$q$) = '42501'
  AND pg_temp.code($q$INSERT INTO public.fulfillment_verifications (client_id, record_type, record_id, verification_status, actor_kind) VALUES ('0f500000-0000-4000-8000-00000000000a', 'keyword', gen_random_uuid(), 'verified', 'fmm')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.ff_replace_links('keyword_pages', '0f500000-0000-4000-8000-00000000000a', gen_random_uuid(), ARRAY[]::uuid[], NULL)$q$) = '42501',
  'nobody writes these tables or calls the internal helpers directly; only the typed functions');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', 'https://zz-p5a.invalid/zz-anon')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', '0f500000-0000-4000-8000-0000000000b4', 'verified')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ anon', _phone => '1')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'keyword', '0f500000-0000-4000-8000-0000000000b4')$q$) = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.website_page_notes') = '42501' AND pg_temp.code('SELECT count(*) FROM public.fulfillment_verifications') = '42501',
  'anonymous callers can run none of the functions and read neither new table');
RESET ROLE;

-- 10. A module that is off refuses its edits ---------------------------------------------------
UPDATE public.client_fulfillment_modules SET state = 'paused'
 WHERE client_id = '0f500000-0000-4000-8000-00000000000a' AND module_key IN ('seo', 'authority');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_keyword('0f500000-0000-4000-8000-00000000000a', %L, _status => 'paused')$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_keyword_target_pages('0f500000-0000-4000-8000-00000000000a', %L, ARRAY[]::uuid[])$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0f500000-0000-4000-8000-00000000000a', 'keyword', %L, 'verified')$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_history('0f500000-0000-4000-8000-00000000000a', 'keyword', %L)$q$, pg_temp.got('k1')->'keyword'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_authority_entity('0f500000-0000-4000-8000-00000000000a', %L, _description => 'zz')$q$, pg_temp.got('e1')->'entity'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_update_authority_opportunity('0f500000-0000-4000-8000-00000000000a', %L, _organization => 'zz')$q$, pg_temp.got('o1')->'opportunity'->>'id')) = 'MODULE_DISABLED',
  'with SEO and Authority paused, their edits, verification and history are refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => %L, _h1 => 'Gutters again')$q$, pg_temp.got('p1')->'page'->>'id')) = 'OK'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ still allowed', _hq_city => 'Concord')$q$) = 'OK',
  'a shared record (a page, business information) stays editable while another of its modules is active');
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '0f500000-0000-4000-8000-00000000000a';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_save_website_page('0f500000-0000-4000-8000-00000000000a', _page_id => %L, _h1 => 'zz')$q$, pg_temp.got('p1')->'page'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_save_buyer_question('0f500000-0000-4000-8000-00000000000a', 'ZZ paused?')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_answer_coverage('0f500000-0000-4000-8000-00000000000a', %L, 'unanswered')$q$, pg_temp.got('q1')->'question'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f500000-0000-4000-8000-00000000000a', 'ZZ paused', _phone => '1')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_save_domain('0f500000-0000-4000-8000-00000000000a', 'zz-paused.invalid')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_save_tool('0f500000-0000-4000-8000-00000000000a', _tool_id => '0f500000-0000-4000-8000-0000000000a7', _owner => 'zz')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_save_client_contact('0f500000-0000-4000-8000-00000000000a', 'ZZ Paused')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_domain_accounts('0f500000-0000-4000-8000-00000000000a', %L, '[]'::jsonb)$q$, pg_temp.got('d1')->'domain'->>'id')) = 'MODULE_DISABLED',
  'with every module paused, every edit function refuses');

RESET ROLE;
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p5_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
