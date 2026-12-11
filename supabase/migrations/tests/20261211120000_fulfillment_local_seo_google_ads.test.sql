-- Behaviour and isolation test for
--   20261211120000_fulfillment_local_seo_google_ads
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the functions as each of them, and ROLLS BACK. Nothing
-- is kept. Any failed expectation raises 'FAILED: <what>'. A full pass ends
-- with the exception 'TEST RESULT: all N checks passed; rolled back', so the
-- transaction can never be committed by mistake.
--
-- The two modules are not available in the catalogue (is_available = false).
-- The test switches them on inside its own transaction only.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

UPDATE public.fulfillment_modules SET is_available = true WHERE key IN ('local_seo', 'google_ads');

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f500000-0000-4000-8000-00000000000a', 'ZZ Phase5 Test A', 'https://zz-p5a.invalid'),
  ('0f500000-0000-4000-8000-00000000000b', 'ZZ Phase5 Test B', 'https://zz-p5b.invalid');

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
  ('0f500000-0000-4000-8000-000000000005', 'zz-p5-agent-a', 'Phase 5 test agent A'),
  ('0f500000-0000-4000-8000-000000000007', 'zz-p5-agent-b', 'Phase 5 test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0f500000-0000-4000-8000-000000000005', '0f500000-0000-4000-8000-00000000000a'),
  ('0f500000-0000-4000-8000-000000000007', '0f500000-0000-4000-8000-00000000000b');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f500000-0000-4000-8000-00000000000a', 'local_seo', 'active'),
  ('0f500000-0000-4000-8000-00000000000a', 'google_ads', 'active'),
  ('0f500000-0000-4000-8000-00000000000b', 'local_seo', 'active'),
  ('0f500000-0000-4000-8000-00000000000b', 'google_ads', 'active');

INSERT INTO public.website_pages (id, client_id, page_path, url) VALUES
  ('0f500000-0000-4000-8000-0000000000a1', '0f500000-0000-4000-8000-00000000000a', '/roofing', 'https://zz-p5a.invalid/roofing'),
  ('0f500000-0000-4000-8000-0000000000b1', '0f500000-0000-4000-8000-00000000000b', '/dental',  'https://zz-p5b.invalid/dental');
INSERT INTO public.keywords (id, client_id, keyword, target_market) VALUES
  ('0f500000-0000-4000-8000-0000000000a3', '0f500000-0000-4000-8000-00000000000a', 'zz roofer concord nh', 'concord nh'),
  ('0f500000-0000-4000-8000-0000000000b3', '0f500000-0000-4000-8000-00000000000b', 'zz dentist tampa fl', 'tampa fl');
INSERT INTO public.service_areas (id, client_id, name, city, region) VALUES
  ('0f500000-0000-4000-8000-0000000000a4', '0f500000-0000-4000-8000-00000000000a', 'ZZ Concord', 'Concord', 'NH');
INSERT INTO public.maps_listings (id, client_id, is_client, listed_business_name, record_key) VALUES
  ('0f500000-0000-4000-8000-0000000000a5', '0f500000-0000-4000-8000-00000000000a', true, 'ZZ Phase5 Test A', 'zz-p5-maps-a'),
  ('0f500000-0000-4000-8000-0000000000b5', '0f500000-0000-4000-8000-00000000000b', true, 'ZZ Phase5 Test B', 'zz-p5-maps-b');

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

-- A full grid of points: every position found at the given rank, except the
-- positions listed in _missing ("row,col"), which are "not found".
CREATE OR REPLACE FUNCTION pg_temp.grid(_rows int, _cols int, _rank int, _missing text[] DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_agg(jsonb_build_object('row', r, 'col', c, 'lat', 43.2 + r * 0.01, 'lng', -71.5 + c * 0.01,
           'rank', CASE WHEN (r || ',' || c) = ANY (_missing) THEN NULL ELSE _rank END))
    FROM generate_series(0, _rows - 1) AS r, generate_series(0, _cols - 1) AS c;
$$;

SET LOCAL ROLE authenticated;

-- 0. Client B's own records, written by its own agent ---------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.keep('gB', public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000b', 'zz-p5-gbp-b-main', 'ZZ Phase5 Test B'));
SELECT pg_temp.keep('aB', public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000b', '999-888-7777', 'ZZ B Ads (synthetic)'));
SELECT pg_temp.keep('cB', public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000b', (pg_temp.got('aB')->'account'->>'id')::uuid, '7001', 'ZZ B Search'));
SELECT pg_temp.ok((pg_temp.got('gB')->>'created')::boolean AND (pg_temp.got('aB')->>'created')::boolean AND (pg_temp.got('cB')->>'created')::boolean,
  'agent B can record a profile, an account and a campaign for its own client');

-- 1. Local SEO: profiles ---------------------------------------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('g1', public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A',
  _city => 'Concord', _region => 'NH', _google_place_id => 'zz-p5-place-a', _gbp_primary_category => 'Roofing contractor',
  _gbp_additional_categories => ARRAY['General contractor'], _hours_observed => '{"mon":[{"open":"08:00","close":"17:00"}]}'::jsonb));
SELECT pg_temp.ok((pg_temp.got('g1')->>'created')::boolean, 'an assigned agent can add a profile record');
SELECT pg_temp.ok(pg_temp.got('g1')->'profile'->>'verification_status' = 'needs_review' AND pg_temp.got('g1')->'profile'->>'gbp_management_status' = 'unknown',
  'a new profile is not verified and its listing state is unknown by default');
SELECT pg_temp.keep('g1b', public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A', _phone => '(603) 555-0100'));
SELECT pg_temp.ok(NOT (pg_temp.got('g1b')->>'created')::boolean AND pg_temp.got('g1b')->'profile'->>'id' = pg_temp.got('g1')->'profile'->>'id'
  AND pg_temp.got('g1b')->'profile'->>'city' = 'Concord' AND (SELECT count(*) FROM public.gbp_profiles) = 1,
  'the same profile key updates the same row and keeps fields that were not sent');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot mark a profile verified');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A', _maps_listing_id => '0f500000-0000-4000-8000-0000000000b5')$q$) = 'INVALID_INPUT',
  'a profile cannot link another client''s maps listing');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A', _page_ids => ARRAY['0f500000-0000-4000-8000-0000000000b1'::uuid])$q$) = 'INVALID_INPUT',
  'a profile cannot link another client''s page');
SELECT pg_temp.keep('g1c', public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A',
  _maps_listing_id => '0f500000-0000-4000-8000-0000000000a5', _service_area_ids => ARRAY['0f500000-0000-4000-8000-0000000000a4'::uuid],
  _page_ids => ARRAY['0f500000-0000-4000-8000-0000000000a1'::uuid]));
SELECT pg_temp.ok(pg_temp.got('g1c')->'profile'->>'maps_listing_id' = '0f500000-0000-4000-8000-0000000000a5'
  AND jsonb_array_length(pg_temp.got('g1c')->'service_area_ids') = 1 AND jsonb_array_length(pg_temp.got('g1c')->'page_ids') = 1,
  'a profile links its own maps listing, service area and page');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A', _hours_observed => jsonb_build_object('note', repeat('x', 5000)))$q$) = 'INVALID_INPUT',
  'oversized hours are refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A', _gbp_management_status => 'excellent')$q$) = 'INVALID_INPUT',
  'an unknown listing state is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'short', 'ZZ X')$q$) = 'INVALID_INPUT',
  'a profile key shorter than 8 characters is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-second', 'ZZ Second', _google_place_id => 'zz-p5-place-a')$q$) = 'CONFLICT',
  'two profiles of one client cannot hold the same place id');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.gbp_profiles (client_id, record_key, business_name) VALUES ('0f500000-0000-4000-8000-00000000000a', 'zz-p5-direct', 'ZZ direct')$q$) = '42501',
  'nobody writes profiles directly; only the typed function');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000b', 'zz-p5-gbp-a-intruder', 'ZZ X')$q$) = 'FORBIDDEN',
  'agent A cannot add a profile for client B');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('g1d', public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ Phase5 Test A',
  _gbp_management_status => 'verified', _verification_status => 'verified'));
SELECT pg_temp.ok(pg_temp.got('g1d')->'profile'->>'verification_status' = 'verified' AND pg_temp.got('g1d')->'profile'->>'last_verified_at' IS NOT NULL,
  'an account manager can verify a profile');

-- 2. Local SEO: posts ------------------------------------------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('p1', public.fulfillment_upsert_gbp_post('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('g1')->'profile'->>'id')::uuid,
  'zz-p5-post-0001', 'Synthetic post: spring roof inspections are open.', _cta_type => 'learn_more', _cta_url => 'https://zz-p5a.invalid/roofing',
  _landing_page_id => '0f500000-0000-4000-8000-0000000000a1'));
SELECT pg_temp.ok((pg_temp.got('p1')->>'created')::boolean AND pg_temp.got('p1')->'post'->>'state' = 'draft', 'an agent can write a post and it starts as a draft');
SELECT pg_temp.keep('p1b', public.fulfillment_upsert_gbp_post('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('g1')->'profile'->>'id')::uuid,
  'zz-p5-post-0001', 'Synthetic post: spring roof inspections are open.'));
SELECT pg_temp.ok(NOT (pg_temp.got('p1b')->>'created')::boolean AND NOT (pg_temp.got('p1b')->>'changed')::boolean
  AND pg_temp.got('p1b')->'post'->>'id' = pg_temp.got('p1')->'post'->>'id' AND (SELECT count(*) FROM public.gbp_posts) = 1,
  'sending the same post again changes nothing');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_upsert_gbp_post('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-post-cross', 'ZZ cross client')$q$,
  pg_temp.got('gB')->'profile'->>'id')) = 'INVALID_INPUT', 'a post cannot be written on another client''s profile');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_upsert_gbp_post('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-post-page', 'ZZ cross page', _landing_page_id => '0f500000-0000-4000-8000-0000000000b1')$q$,
  pg_temp.got('g1')->'profile'->>'id')) = 'INVALID_INPUT', 'a post cannot link another client''s page');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_upsert_gbp_post('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-post-long', repeat('x', 1501))$q$,
  pg_temp.got('g1')->'profile'->>'id')) = 'INVALID_INPUT', 'a post longer than 1,500 characters is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'approved')$q$,
  pg_temp.got('p1')->'post'->>'id')) = 'FORBIDDEN', 'an agent cannot approve a post');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'published', _published_url => 'https://posts.invalid/1')$q$,
  pg_temp.got('p1')->'post'->>'id')) = 'FORBIDDEN', 'an agent cannot record a post as published');
SELECT pg_temp.keep('p1c', public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('p1')->'post'->>'id')::uuid, 'ready_for_review'));
SELECT pg_temp.ok(pg_temp.got('p1c')->'post'->>'state' = 'ready_for_review' AND pg_temp.got('p1c')->'post'->>'submitted_by' = '0f500000-0000-4000-8000-000000000005',
  'an agent can send a draft for review');
SELECT pg_temp.keep('p1d', public.fulfillment_upsert_gbp_post('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('g1')->'profile'->>'id')::uuid,
  'zz-p5-post-0001', 'Synthetic post: spring roof inspections are open. Call today.'));
SELECT pg_temp.ok((pg_temp.got('p1d')->>'changed')::boolean AND pg_temp.got('p1d')->'post'->>'state' = 'draft' AND pg_temp.got('p1d')->'post'->>'submitted_at' IS NULL,
  'editing a post that is waiting for review puts it back to draft');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'approved')$q$,
  pg_temp.got('p1')->'post'->>'id')) = 'CONFLICT', 'a draft that was not sent for review cannot be approved');
SELECT pg_temp.keep('p1e', public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('p1')->'post'->>'id')::uuid, 'ready_for_review'));
SELECT pg_temp.keep('p1f', public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('p1')->'post'->>'id')::uuid, 'approved', 'Reads well.'));
SELECT pg_temp.ok(pg_temp.got('p1f')->'post'->>'state' = 'approved' AND pg_temp.got('p1f')->'post'->>'decided_by' = '0f500000-0000-4000-8000-000000000002'
  AND pg_temp.got('p1f')->'post'->>'published_url' IS NULL, 'a person can approve a post; approving publishes nothing');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'published')$q$,
  pg_temp.got('p1')->'post'->>'id')) = 'INVALID_INPUT', 'a post cannot be recorded as published without the address of the live post');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_upsert_gbp_post('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-post-0001', 'ZZ changed after approval')$q$,
  pg_temp.got('g1')->'profile'->>'id')) = 'CONFLICT', 'an approved post cannot be edited');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'draft')$q$,
  pg_temp.got('p1')->'post'->>'id')) = 'CONFLICT', 'an agent cannot reopen an approved post');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('p1g', public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('p1')->'post'->>'id')::uuid, 'published',
  _published_url => 'https://posts.invalid/zz-p5-post-0001', _gbp_post_id => 'zz-p5-provider-post-1'));
SELECT pg_temp.ok(pg_temp.got('p1g')->'post'->>'state' = 'published' AND pg_temp.got('p1g')->'post'->>'published_url' = 'https://posts.invalid/zz-p5-post-0001'
  AND pg_temp.got('p1g')->'post'->>'published_recorded_by' = '0f500000-0000-4000-8000-000000000002' AND pg_temp.got('p1g')->'post'->>'published_date' IS NOT NULL,
  'a person can record that an approved post was published, with its address');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'draft')$q$,
  pg_temp.got('p1')->'post'->>'id')) = 'CONFLICT', 'a published post cannot be moved to another state');

-- 3. Local SEO: rank runs --------------------------------------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('r1', public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2081, -71.5376,
  'zz-grid-collector', pg_temp.grid(3, 3, 4, ARRAY['0,0', '2,2']), _keyword_id => '0f500000-0000-4000-8000-0000000000a3',
  _grid_spacing_m => 1600, _gbp_profile_id => (pg_temp.got('g1')->'profile'->>'id')::uuid));
SELECT pg_temp.ok((pg_temp.got('r1')->>'created')::boolean AND (pg_temp.got('r1')->'run'->>'points_recorded')::int = 9
  AND (pg_temp.got('r1')->'run'->>'points_found')::int = 7 AND (pg_temp.got('r1')->'run'->>'average_position')::numeric = 4
  AND (pg_temp.got('r1')->'run'->>'best_position')::int = 4 AND pg_temp.got('r1')->'run'->>'keyword' = 'zz roofer concord nh',
  'an agent can record a rank run; found points and the average are worked out from the points');
SELECT pg_temp.ok((SELECT count(*) FROM public.local_rank_grid_points WHERE maps_position IS NULL) = 2, 'a point where the business was not found is kept with no position');
SELECT pg_temp.keep('r1b', public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2081, -71.5376,
  'zz-grid-collector', pg_temp.grid(3, 3, 2), _keyword_id => '0f500000-0000-4000-8000-0000000000a3', _grid_spacing_m => 1600));
SELECT pg_temp.ok(NOT (pg_temp.got('r1b')->>'created')::boolean AND pg_temp.got('r1b')->'run'->>'id' = pg_temp.got('r1')->'run'->>'id'
  AND (SELECT count(*) FROM public.local_rank_runs) = 1 AND (SELECT count(*) FROM public.local_rank_grid_points) = 9
  AND (SELECT count(*) FROM public.local_rank_grid_points WHERE maps_position = 2) = 9 AND (pg_temp.got('r1b')->'run'->>'points_found')::int = 9,
  'the same run again replaces its points instead of adding a second run');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2, -71.5, 'zz-grid-collector', pg_temp.grid(3, 3, 1), _keyword_id => '0f500000-0000-4000-8000-0000000000b3')$q$) = 'INVALID_INPUT',
  'a rank run cannot use another client''s keyword');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2, -71.5, 'zz-grid-collector', pg_temp.grid(3, 3, 1), _keyword => 'zz cross profile', _gbp_profile_id => %L)$q$,
  pg_temp.got('gB')->'profile'->>'id')) = 'INVALID_INPUT', 'a rank run cannot point at another client''s profile');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 15, 15, 43.2, -71.5, 'zz-grid-collector',
  (SELECT jsonb_agg(jsonb_build_object('row', i / 15, 'col', i % 15, 'lat', 43.2, 'lng', -71.5, 'rank', 1)) FROM generate_series(0, 225) AS i), _keyword => 'zz cap')$q$) = 'INVALID_INPUT',
  'a run of more than 225 points is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 15, 15, 43.2, -71.5, 'zz-grid-collector', pg_temp.grid(15, 15, 1), _keyword => 'zz cap')$q$) = 'OK',
  'a full 15 by 15 grid of exactly 225 points is accepted');
SELECT pg_temp.ok((SELECT count(*) FROM public.local_rank_grid_points) = 9 + 225 AND (SELECT count(*) FROM public.local_rank_runs) = 2,
  'the full grid kept all 225 points, and the refused runs kept nothing');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 2, 2, 43.2, -71.5, 'zz-grid-collector', pg_temp.grid(3, 3, 1), _keyword => 'zz too many')$q$) = 'INVALID_INPUT',
  'more points than the grid has positions are refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2, -71.5, 'zz-grid-collector',
  '[{"row":0,"col":0,"lat":43.2,"lng":-71.5,"rank":1},{"row":0,"col":0,"lat":43.2,"lng":-71.5,"rank":2}]'::jsonb, _keyword => 'zz dup')$q$) = 'INVALID_INPUT',
  'two points at the same grid position are refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2, -71.5, 'zz-grid-collector',
  '[{"row":3,"col":0,"lat":43.2,"lng":-71.5,"rank":1}]'::jsonb, _keyword => 'zz outside')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2, -71.5, 'zz-grid-collector',
  '[{"row":0,"col":0,"lat":43.2,"lng":-71.5,"rank":0}]'::jsonb, _keyword => 'zz rank zero')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2, -71.5, 'zz-grid-collector',
  '[{"row":0,"col":0,"lat":43.2,"lng":-71.5,"rank":1,"note":"x"}]'::jsonb, _keyword => 'zz extra field')$q$) = 'INVALID_INPUT',
  'a point outside the grid, a rank of zero and an unknown point field are refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE + 5, 3, 3, 43.2, -71.5, 'zz-grid-collector', pg_temp.grid(3, 3, 1), _keyword => 'zz future')$q$) = 'INVALID_INPUT',
  'a rank run dated in the future is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 2, 3, 3, 43.2, -71.5, 'zz-grid-collector', pg_temp.grid(3, 3, 1), _keyword => 'zz verified', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot mark a rank run verified');
SELECT pg_temp.keep('r2', public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE - 1, 3, 3, 43.2081, -71.5376,
  'zz-grid-collector', pg_temp.grid(3, 3, 5), _keyword_id => '0f500000-0000-4000-8000-0000000000a3', _grid_spacing_m => 1600));
SELECT pg_temp.ok((pg_temp.got('r2')->>'created')::boolean AND pg_temp.got('r2')->'run'->>'grid_key' = pg_temp.got('r1')->'run'->>'grid_key',
  'the same keyword and grid on another day is a new run: history is kept');

-- 4. Local SEO: monthly figures --------------------------------------------------
SELECT pg_temp.keep('m1', public.fulfillment_record_gbp_metrics('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('g1')->'profile'->>'id')::uuid,
  (date_trunc('month', CURRENT_DATE) - interval '1 month')::date, _gbp_calls => 14, _gbp_website_clicks => 60, _review_count => 38, _average_rating => 4.7));
SELECT pg_temp.ok((pg_temp.got('m1')->>'created')::boolean AND (pg_temp.got('m1')->'report'->>'gbp_calls')::int = 14
  AND pg_temp.got('m1')->'report'->>'gbp_direction_requests' IS NULL, 'an agent can record a month of figures; a figure not sent stays empty, not zero');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_gbp_metrics('0f500000-0000-4000-8000-00000000000a', %L, (date_trunc('month', CURRENT_DATE) - interval '1 month')::date + 14, _gbp_calls => 1)$q$,
  pg_temp.got('g1')->'profile'->>'id')) = 'INVALID_INPUT', 'a reporting month that is not the first day of a month is refused');
SELECT pg_temp.keep('m1b', public.fulfillment_record_gbp_metrics('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('g1')->'profile'->>'id')::uuid,
  (date_trunc('month', CURRENT_DATE) - interval '1 month')::date, _gbp_website_clicks => 75, _gbp_direction_requests => 9));
SELECT pg_temp.ok(NOT (pg_temp.got('m1b')->>'created')::boolean AND pg_temp.got('m1b')->'report'->>'id' = pg_temp.got('m1')->'report'->>'id'
  AND (pg_temp.got('m1b')->'report'->>'gbp_website_clicks')::int = 75 AND (pg_temp.got('m1b')->'report'->>'gbp_calls')::int = 14
  AND (SELECT count(*) FROM public.gbp_metric_reports) = 1, 'the same month again updates the same row: sent figures replace, others are kept');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_gbp_metrics('0f500000-0000-4000-8000-00000000000a', %L, (date_trunc('month', CURRENT_DATE) - interval '1 month')::date, _gbp_calls => 1)$q$,
  pg_temp.got('gB')->'profile'->>'id')) = 'INVALID_INPUT', 'figures cannot be recorded against another client''s profile');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_gbp_metrics('0f500000-0000-4000-8000-00000000000a', %L, (date_trunc('month', CURRENT_DATE) - interval '2 month')::date, _gbp_calls => -1)$q$,
  pg_temp.got('g1')->'profile'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_gbp_metrics('0f500000-0000-4000-8000-00000000000a', %L, (date_trunc('month', CURRENT_DATE) - interval '2 month')::date, _average_rating => 5.5)$q$,
  pg_temp.got('g1')->'profile'->>'id')) = 'INVALID_INPUT', 'a negative figure and a rating above 5 are refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_gbp_metrics('0f500000-0000-4000-8000-00000000000a', %L, (date_trunc('month', CURRENT_DATE) + interval '1 month')::date, _gbp_calls => 1)$q$,
  pg_temp.got('g1')->'profile'->>'id')) = 'INVALID_INPUT', 'a month in the future is refused');

-- 5. Google Ads: account and campaigns -------------------------------------------
SELECT pg_temp.keep('a1', public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '123-456-7890', 'ZZ A Ads (synthetic)', _access_state => 'requested'));
SELECT pg_temp.ok((pg_temp.got('a1')->>'created')::boolean AND pg_temp.got('a1')->'account'->>'customer_id' = '1234567890'
  AND pg_temp.got('a1')->'account'->>'verification_status' = 'needs_review', 'an agent can record an account; the customer id is stored as digits only');
SELECT pg_temp.keep('a1b', public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '1234567890', 'ZZ A Ads (synthetic)', _time_zone => 'America/New_York'));
SELECT pg_temp.ok(NOT (pg_temp.got('a1b')->>'created')::boolean AND pg_temp.got('a1b')->'account'->>'id' = pg_temp.got('a1')->'account'->>'id'
  AND pg_temp.got('a1b')->'account'->>'access_state' = 'requested' AND (SELECT count(*) FROM public.ads_accounts) = 1,
  'the same customer id, with or without dashes, updates the same account');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', 'ABC-456-7890', 'ZZ X')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '123456789', 'ZZ X')$q$) = 'INVALID_INPUT',
  'a customer id that is not ten digits is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '1234567890', 'ZZ A Ads (synthetic)', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot mark an account verified');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '1234567890', 'ZZ A Ads (synthetic)', _access_state => 'managed')$q$) = 'FORBIDDEN',
  'an agent cannot record that access to an account was given');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.ads_accounts (client_id, customer_id, account_name) VALUES ('0f500000-0000-4000-8000-00000000000a', '1111111111', 'ZZ direct')$q$) = '42501',
  'nobody writes accounts directly; only the typed function');

SELECT pg_temp.keep('c1', public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, '5001', 'ZZ Roofing Search',
  _google_ads_campaign_type => 'search', _google_ads_campaign_status => 'enabled', _campaign_daily_budget => 40, _campaign_bid_strategy => 'maximize_conversions',
  _landing_page_ids => ARRAY['0f500000-0000-4000-8000-0000000000a1'::uuid]));
SELECT pg_temp.ok((pg_temp.got('c1')->>'created')::boolean AND jsonb_array_length(pg_temp.got('c1')->'landing_page_ids') = 1
  AND pg_temp.got('c1')->'campaign'->>'budget_currency' = 'USD', 'an agent can record a campaign with its landing page');
SELECT pg_temp.keep('c1b', public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, '5001', 'ZZ Roofing Search',
  _google_ads_campaign_status => 'paused'));
SELECT pg_temp.ok(NOT (pg_temp.got('c1b')->>'created')::boolean AND pg_temp.got('c1b')->'campaign'->>'id' = pg_temp.got('c1')->'campaign'->>'id'
  AND pg_temp.got('c1b')->'campaign'->>'google_ads_campaign_status' = 'paused' AND (pg_temp.got('c1b')->'campaign'->>'campaign_daily_budget')::numeric = 40
  AND jsonb_array_length(pg_temp.got('c1b')->'landing_page_ids') = 1 AND (SELECT count(*) FROM public.ads_campaigns) = 1,
  'the same campaign id updates the same campaign and keeps what was not sent');
SELECT pg_temp.keep('c2', public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, '5002', 'ZZ Remodel PMax',
  _google_ads_campaign_type => 'performance_max', _google_ads_campaign_status => 'enabled'));
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', %L, '5003', 'ZZ X', _landing_page_ids => ARRAY['0f500000-0000-4000-8000-0000000000b1'::uuid])$q$,
  pg_temp.got('a1')->'account'->>'id')) = 'INVALID_INPUT', 'a campaign cannot link another client''s page');
SELECT pg_temp.ok((SELECT count(*) FROM public.ads_campaigns) = 2, 'the refused campaign was not kept');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', %L, '5003', 'ZZ X')$q$,
  pg_temp.got('aB')->'account'->>'id')) = 'INVALID_INPUT', 'a campaign cannot be recorded under another client''s account');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', %L, 'camp-1', 'ZZ X')$q$,
  pg_temp.got('a1')->'account'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', %L, '5003', 'ZZ X', _google_ads_campaign_status => 'live')$q$,
  pg_temp.got('a1')->'account'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', %L, '5003', 'ZZ X', _campaign_daily_budget => -5)$q$,
  pg_temp.got('a1')->'account'->>'id')) = 'INVALID_INPUT', 'a campaign id that is not digits, an unknown status and a negative budget are refused');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('a1c', public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '1234567890', 'ZZ A Ads (synthetic)', _access_state => 'read_only', _verification_status => 'verified'));
SELECT pg_temp.ok(pg_temp.got('a1c')->'account'->>'access_state' = 'read_only' AND pg_temp.got('a1c')->'account'->>'verification_status' = 'verified',
  'an account manager can record that read access was given and verify the account');

-- 6. Google Ads: daily figures ---------------------------------------------------
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('d1', public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, CURRENT_DATE - 1, 'zz-ads-collector',
  jsonb_build_array(
    jsonb_build_object('campaign_id', pg_temp.got('c1')->'campaign'->>'id', 'impressions', 1000, 'clicks', 50, 'cost', 61.25, 'conversions', 3, 'conversion_value', 900),
    jsonb_build_object('campaign_id', pg_temp.got('c2')->'campaign'->>'id', 'impressions', 400, 'clicks', 12, 'cost', 20))));
SELECT pg_temp.ok((pg_temp.got('d1')->>'rows_recorded')::int = 2 AND (pg_temp.got('d1')->>'created')::int = 2 AND (pg_temp.got('d1')->>'replaced')::int = 0
  AND (SELECT count(*) FROM public.ads_metric_snapshots) = 2
  AND (SELECT ads_conversions IS NULL FROM public.ads_metric_snapshots WHERE ads_impressions = 400),
  'an agent can record a day of campaign figures; conversions not sent stay empty');
SELECT pg_temp.keep('d1b', public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, CURRENT_DATE - 1, 'zz-ads-collector',
  jsonb_build_array(
    jsonb_build_object('campaign_id', pg_temp.got('c1')->'campaign'->>'id', 'impressions', 1100, 'clicks', 55, 'cost', 70.5),
    jsonb_build_object('campaign_id', pg_temp.got('c2')->'campaign'->>'id', 'impressions', 410, 'clicks', 13, 'cost', 21))));
SELECT pg_temp.ok((pg_temp.got('d1b')->>'created')::int = 0 AND (pg_temp.got('d1b')->>'replaced')::int = 2 AND (SELECT count(*) FROM public.ads_metric_snapshots) = 2
  AND (SELECT sum(ads_spend) FROM public.ads_metric_snapshots) = 91.5 AND (SELECT sum(ads_impressions) FROM public.ads_metric_snapshots) = 1510
  AND (SELECT count(*) FROM public.ads_metric_snapshots WHERE ads_conversions IS NOT NULL) = 0 AND (SELECT min(reports) FROM public.ads_metric_snapshots) = 2,
  'a second report for the same day replaces the first instead of adding to it');
SELECT pg_temp.keep('d2', public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, CURRENT_DATE - 2, 'zz-ads-collector',
  jsonb_build_array(jsonb_build_object('campaign_id', pg_temp.got('c1')->'campaign'->>'id', 'impressions', 900, 'clicks', 40, 'cost', 55))));
SELECT pg_temp.ok((pg_temp.got('d2')->>'created')::int = 1 AND (SELECT count(*) FROM public.ads_metric_snapshots) = 3, 'another day is a new row: history is kept');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE - 1, 'zz-ads-collector', jsonb_build_array(jsonb_build_object('campaign_id', %L, 'impressions', 1, 'clicks', 1, 'cost', 1)))$q$,
  pg_temp.got('a1')->'account'->>'id', pg_temp.got('cB')->'campaign'->>'id')) = 'INVALID_INPUT', 'figures cannot be recorded for another client''s campaign');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE - 1, 'zz-ads-collector',
  (SELECT jsonb_agg(jsonb_build_object('campaign_id', gen_random_uuid(), 'impressions', 1, 'clicks', 1, 'cost', 1)) FROM generate_series(1, 201)))$q$,
  pg_temp.got('a1')->'account'->>'id')) = 'INVALID_INPUT', 'more than 200 rows for a day are refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', %1$L, CURRENT_DATE - 1, 'zz-ads-collector',
  jsonb_build_array(jsonb_build_object('campaign_id', %2$L, 'impressions', 1, 'clicks', 1, 'cost', 1), jsonb_build_object('campaign_id', %2$L, 'impressions', 2, 'clicks', 1, 'cost', 1)))$q$,
  pg_temp.got('a1')->'account'->>'id', pg_temp.got('c1')->'campaign'->>'id')) = 'INVALID_INPUT', 'the same campaign twice in one report is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE - 1, 'zz-ads-collector', jsonb_build_array(jsonb_build_object('campaign_id', %L, 'impressions', 1, 'clicks', 1, 'cost', -1)))$q$,
  pg_temp.got('a1')->'account'->>'id', pg_temp.got('c1')->'campaign'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE + 5, 'zz-ads-collector', jsonb_build_array(jsonb_build_object('campaign_id', %L, 'impressions', 1, 'clicks', 1, 'cost', 1)))$q$,
  pg_temp.got('a1')->'account'->>'id', pg_temp.got('c1')->'campaign'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE - 1, 'zz-ads-collector', jsonb_build_array(jsonb_build_object('campaign_id', %L, 'impressions', 1.5, 'clicks', 1, 'cost', 1)))$q$,
  pg_temp.got('a1')->'account'->>'id', pg_temp.got('c1')->'campaign'->>'id')) = 'INVALID_INPUT',
  'a negative cost, a future date and a fractional impression count are refused');
SELECT pg_temp.ok((SELECT count(*) FROM public.ads_metric_snapshots) = 3, 'refused reports left no rows behind');

-- 7. Google Ads: change proposals ------------------------------------------------
SELECT pg_temp.keep('x1', public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, 'zz-p5-change-0001', 'budget',
  'Raise the roofing search budget', 'Synthetic rationale: the campaign is limited by budget on most days.',
  '{"daily_budget": 55, "currency": "USD"}'::jsonb, '{"daily_budget": 40, "currency": "USD"}'::jsonb,
  ARRAY[(pg_temp.got('c1')->'campaign'->>'id')::uuid], false));
SELECT pg_temp.ok((pg_temp.got('x1')->>'created')::boolean AND pg_temp.got('x1')->'proposal'->>'state' = 'proposed'
  AND pg_temp.got('x1')->'proposal'->>'proposed_by_kind' = 'agent' AND jsonb_array_length(pg_temp.got('x1')->'campaign_ids') = 1,
  'an agent can propose an ads change; it starts as proposed');
SELECT pg_temp.ok((pg_temp.got('x1')->'proposal'->>'requires_spend_approval')::boolean,
  'a budget change is flagged for spend approval even when the caller says it does not affect spend');
SELECT pg_temp.keep('x1b', public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, 'zz-p5-change-0001', 'budget',
  'A different title', 'Synthetic rationale: sent again with other words.', '{"daily_budget": 999}'::jsonb));
SELECT pg_temp.ok(NOT (pg_temp.got('x1b')->>'created')::boolean AND pg_temp.got('x1b')->'proposal'->>'id' = pg_temp.got('x1')->'proposal'->>'id'
  AND pg_temp.got('x1b')->'proposal'->'ads_change_after'->>'daily_budget' = '55' AND (SELECT count(*) FROM public.ads_change_proposals) = 1,
  'the same proposal key again returns the existing proposal unchanged');
SELECT pg_temp.keep('x2', public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, 'zz-p5-change-0002', 'negative_keyword',
  'Add negative keyword "jobs"', 'Synthetic rationale: job-seeker searches are wasting clicks.', '{"negative_keywords": ["jobs"]}'::jsonb));
SELECT pg_temp.ok(NOT (pg_temp.got('x2')->'proposal'->>'requires_spend_approval')::boolean, 'a negative keyword is not flagged for spend approval');
SELECT pg_temp.keep('x3', public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, 'zz-p5-change-0003', 'status',
  'Enable the PMax campaign', 'Synthetic rationale: creative assets are ready.', '{"status": "enabled"}'::jsonb));
SELECT pg_temp.keep('x4', public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, 'zz-p5-change-0004', 'status',
  'Pause the PMax campaign', 'Synthetic rationale: landing page is being rebuilt.', '{"status": "paused"}'::jsonb));
SELECT pg_temp.ok((pg_temp.got('x3')->'proposal'->>'requires_spend_approval')::boolean AND NOT (pg_temp.got('x4')->'proposal'->>'requires_spend_approval')::boolean,
  'enabling a campaign is flagged for spend approval; pausing one is not');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', %L, true, 'ok', true)$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'FORBIDDEN', 'an agent cannot approve an ads change');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', %L, false)$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'FORBIDDEN', 'an agent cannot reject an ads change');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ads_change_applied('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE, 'Synthetic: changed in the account.')$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'FORBIDDEN', 'an agent cannot record an ads change as applied');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-change-cross', 'budget', 'ZZ cross', 'Synthetic rationale text.', '{"daily_budget": 1}'::jsonb, NULL, ARRAY[%L::uuid])$q$,
  pg_temp.got('a1')->'account'->>'id', pg_temp.got('cB')->'campaign'->>'id')) = 'INVALID_INPUT', 'a proposal cannot name another client''s campaign');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-change-cross2', 'budget', 'ZZ cross', 'Synthetic rationale text.', '{"daily_budget": 1}'::jsonb)$q$,
  pg_temp.got('aB')->'account'->>'id')) = 'INVALID_INPUT', 'a proposal cannot be made on another client''s account');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-change-bad1', 'teleport', 'ZZ bad type', 'Synthetic rationale text.', '{"a": 1}'::jsonb)$q$,
  pg_temp.got('a1')->'account'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-change-bad2', 'budget', 'ZZ no after', 'Synthetic rationale text.', '{}'::jsonb)$q$,
  pg_temp.got('a1')->'account'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-change-bad3', 'budget', 'ZZ big', 'Synthetic rationale text.', jsonb_build_object('x', repeat('y', 5000)))$q$,
  pg_temp.got('a1')->'account'->>'id')) = 'INVALID_INPUT',
  'an unknown change type, an empty change and an oversized change are refused');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ads_change_applied('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE, 'Synthetic: changed in the account.')$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'CONFLICT', 'a change that was not approved cannot be recorded as applied, even by a person');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', %L, true, 'ok')$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'APPROVAL_REQUIRED', 'a change flagged for spend cannot be approved without confirming the spend');
SELECT pg_temp.keep('x1c', public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('x1')->'proposal'->>'id')::uuid, true, 'Budget increase agreed with the client.', true));
SELECT pg_temp.ok(pg_temp.got('x1c')->'proposal'->>'state' = 'approved' AND pg_temp.got('x1c')->'proposal'->>'decided_by' = '0f500000-0000-4000-8000-000000000002'
  AND (pg_temp.got('x1c')->'proposal'->>'spend_confirmed')::boolean AND pg_temp.got('x1c')->'proposal'->>'applied_recorded_at' IS NULL,
  'a person can approve an ads change with the spend confirmed; approving applies nothing');
SELECT pg_temp.keep('x1d', public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('x1')->'proposal'->>'id')::uuid, true, 'again', true));
SELECT pg_temp.ok(NOT (pg_temp.got('x1d')->>'changed')::boolean AND pg_temp.got('x1d')->'proposal'->>'decision_note' = 'Budget increase agreed with the client.',
  'approving an approved change again changes nothing');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', %L, false, 'changed my mind')$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'CONFLICT', 'an approved change cannot then be rejected');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ads_change_applied('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE, 'short')$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ads_change_applied('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE + 9, 'Synthetic: changed in the account.')$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'INVALID_INPUT', 'recording a change as applied needs real evidence notes and a date that is not in the future');
SELECT pg_temp.keep('x1e', public.fulfillment_record_ads_change_applied('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('x1')->'proposal'->>'id')::uuid, CURRENT_DATE,
  'Synthetic: daily budget set to 55 in the account by the account manager.', 'https://evidence.invalid/zz-p5-change-0001'));
SELECT pg_temp.ok(pg_temp.got('x1e')->'proposal'->>'state' = 'applied' AND pg_temp.got('x1e')->'proposal'->>'applied_recorded_by' = '0f500000-0000-4000-8000-000000000002'
  AND pg_temp.got('x1e')->'proposal'->>'completion_date' = CURRENT_DATE::text, 'a person can record that an approved change was applied, with who and when');
SELECT pg_temp.keep('x1f', public.fulfillment_record_ads_change_applied('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('x1')->'proposal'->>'id')::uuid, CURRENT_DATE,
  'Synthetic: recorded a second time by mistake.'));
SELECT pg_temp.ok(NOT (pg_temp.got('x1f')->>'changed')::boolean AND pg_temp.got('x1f')->'proposal'->>'evidence_notes' LIKE 'Synthetic: daily budget set to 55%',
  'recording an applied change again changes nothing');
SELECT pg_temp.keep('x2b', public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('x2')->'proposal'->>'id')::uuid, false, 'Not this month.'));
SELECT pg_temp.ok(pg_temp.got('x2b')->'proposal'->>'state' = 'rejected', 'a person can reject an ads change');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_ads_change_applied('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE, 'Synthetic: changed in the account.')$q$,
  pg_temp.got('x2')->'proposal'->>'id')) = 'CONFLICT', 'a rejected change cannot be recorded as applied');
-- A person's own proposal: someone else must approve it.
SELECT pg_temp.keep('x5', public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('a1')->'account'->>'id')::uuid, 'zz-p5-change-0005', 'creative',
  'Refresh the headline', 'Synthetic rationale: the current headline mentions last season.', '{"headline": "Synthetic headline"}'::jsonb));
SELECT pg_temp.ok(pg_temp.got('x5')->'proposal'->>'proposed_by_kind' = 'fmm'
  AND pg_temp.code(format($q$SELECT public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', %L, true)$q$, pg_temp.got('x5')->'proposal'->>'id')) = 'CONFLICT',
  'a person cannot approve their own proposal');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('x5b', public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('x5')->'proposal'->>'id')::uuid, true));
SELECT pg_temp.ok(pg_temp.got('x5b')->'proposal'->>'state' = 'approved' AND NOT (pg_temp.got('x5b')->'proposal'->>'spend_confirmed')::boolean,
  'an admin can approve it; a change not flagged for spend needs no spend confirmation');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_cancel_ads_change('0f500000-0000-4000-8000-00000000000a', %L)$q$,
  pg_temp.got('x5')->'proposal'->>'id')) = 'FORBIDDEN', 'an agent cannot cancel a proposal it did not make');
SELECT pg_temp.keep('x3b', public.fulfillment_cancel_ads_change('0f500000-0000-4000-8000-00000000000a', (pg_temp.got('x3')->'proposal'->>'id')::uuid, 'No longer needed.'));
SELECT pg_temp.ok(pg_temp.got('x3b')->'proposal'->>'state' = 'cancelled' AND pg_temp.got('x3b')->'proposal'->>'cancelled_by' = '0f500000-0000-4000-8000-000000000005',
  'an agent can cancel its own proposal before it is decided');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_cancel_ads_change('0f500000-0000-4000-8000-00000000000a', %L)$q$,
  pg_temp.got('x1')->'proposal'->>'id')) = 'CONFLICT', 'an applied change cannot be cancelled');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.ads_change_proposals SET state = 'approved'$q$) = '42501'
  AND pg_temp.code($q$DELETE FROM public.ads_change_proposals$q$) = '42501', 'nobody changes or deletes proposals directly');

-- 8. Reading: isolation between clients and roles ---------------------------------
SELECT pg_temp.ok((SELECT count(*) FROM public.gbp_profiles) = 1 AND (SELECT count(*) FROM public.ads_accounts) = 1
  AND (SELECT count(*) FROM public.ads_campaigns) = 2 AND (SELECT count(*) FROM public.gbp_posts) = 1,
  'agent A reads client A''s records and none of client B''s');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.gbp_profiles WHERE client_id = '0f500000-0000-4000-8000-00000000000a') = 0
  AND (SELECT count(*) FROM public.gbp_profiles) = 1 AND (SELECT count(*) FROM public.gbp_posts) = 0
  AND (SELECT count(*) FROM public.gbp_profile_pages) = 0 AND (SELECT count(*) FROM public.gbp_profile_service_areas) = 0
  AND (SELECT count(*) FROM public.local_rank_runs) = 0 AND (SELECT count(*) FROM public.local_rank_grid_points) = 0
  AND (SELECT count(*) FROM public.gbp_metric_reports) = 0, 'agent B sees none of client A''s Local SEO records');
SELECT pg_temp.ok((SELECT count(*) FROM public.ads_accounts WHERE client_id = '0f500000-0000-4000-8000-00000000000a') = 0
  AND (SELECT count(*) FROM public.ads_accounts) = 1 AND (SELECT count(*) FROM public.ads_campaigns) = 1
  AND (SELECT count(*) FROM public.ads_campaign_pages) = 0 AND (SELECT count(*) FROM public.ads_metric_snapshots) = 0
  AND (SELECT count(*) FROM public.ads_change_proposals) = 0 AND (SELECT count(*) FROM public.ads_change_proposal_campaigns) = 0,
  'agent B sees none of client A''s Google Ads records');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ hijack')$q$) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'draft')$q$, pg_temp.got('p1')->'post'->>'id')) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '1234567890', 'ZZ hijack')$q$) = 'FORBIDDEN'
  AND pg_temp.code(format($q$SELECT public.fulfillment_cancel_ads_change('0f500000-0000-4000-8000-00000000000a', %L)$q$, pg_temp.got('x4')->'proposal'->>'id')) = 'FORBIDDEN',
  'agent B cannot write to client A');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000b', %L, 'draft')$q$, pg_temp.got('p1')->'post'->>'id')) = 'INVALID_INPUT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_cancel_ads_change('0f500000-0000-4000-8000-00000000000b', %L)$q$, pg_temp.got('x4')->'proposal'->>'id')) = 'INVALID_INPUT',
  'agent B cannot reach client A''s post or proposal by naming its own client');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000004');
SELECT pg_temp.ok((SELECT count(*) FROM public.gbp_profiles) = 0 AND (SELECT count(*) FROM public.ads_accounts) = 0 AND (SELECT count(*) FROM public.ads_change_proposals) = 0,
  'a client user reads nothing from the new tables');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ X')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '1234567890', 'ZZ X')$q$) = 'FORBIDDEN',
  'a client user cannot write');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000003');
SELECT pg_temp.ok((SELECT count(*) FROM public.gbp_profiles) = 0 AND (SELECT count(*) FROM public.ads_campaigns) = 0
  AND pg_temp.code(format($q$SELECT public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', %L, true)$q$, pg_temp.got('x4')->'proposal'->>'id')) = 'FORBIDDEN',
  'a web designer reads nothing and cannot decide an ads change');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000001');
SELECT pg_temp.ok((SELECT count(*) FROM public.gbp_profiles WHERE client_id IN ('0f500000-0000-4000-8000-00000000000a', '0f500000-0000-4000-8000-00000000000b')) = 2
  AND (SELECT count(*) FROM public.ads_accounts WHERE client_id IN ('0f500000-0000-4000-8000-00000000000a', '0f500000-0000-4000-8000-00000000000b')) = 2,
  'an admin reads both clients');

-- 9. Tenant keys, table rules, anonymous access, audit, and pausing a module ------
RESET ROLE;
SELECT pg_temp.ok(pg_temp.code(format($q$INSERT INTO public.gbp_profile_pages (client_id, gbp_profile_id, page_id) VALUES ('0f500000-0000-4000-8000-00000000000a', %L, '0f500000-0000-4000-8000-0000000000b1')$q$,
  pg_temp.got('g1')->'profile'->>'id')) = '23503'
  AND pg_temp.code(format($q$INSERT INTO public.ads_campaign_pages (client_id, campaign_id, page_id) VALUES ('0f500000-0000-4000-8000-00000000000b', %L, '0f500000-0000-4000-8000-0000000000b1')$q$,
  pg_temp.got('c1')->'campaign'->>'id')) = '23503', 'a join row cannot mix two clients, even for the service role');
SELECT pg_temp.ok(pg_temp.code(format($q$INSERT INTO public.gbp_metric_reports (client_id, gbp_profile_id, reporting_month, gbp_calls) VALUES ('0f500000-0000-4000-8000-00000000000a', %L, DATE '2026-03-15', 1)$q$,
  pg_temp.got('g1')->'profile'->>'id')) = '23514', 'a mid-month reporting date is refused by the table itself');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.ads_accounts (client_id, customer_id, account_name) VALUES ('0f500000-0000-4000-8000-00000000000a', '123-456-7891', 'ZZ dashes')$q$) = '23514',
  'a customer id with dashes is refused by the table itself');
SELECT pg_temp.ok(pg_temp.code(format($q$UPDATE public.gbp_posts SET state = 'published', published_url = NULL WHERE id = %L$q$, pg_temp.got('p1')->'post'->>'id')) = '23514'
  AND pg_temp.code(format($q$UPDATE public.ads_change_proposals SET state = 'applied' WHERE id = %L$q$, pg_temp.got('x4')->'proposal'->>'id')) = '23514',
  'the tables themselves refuse a published post with no address and an applied change with no record of who and when');
SELECT pg_temp.ok(pg_temp.code(format($q$UPDATE public.ads_change_proposals SET requires_spend_approval = false WHERE id = %L$q$, pg_temp.got('x1')->'proposal'->>'id')) = '23514',
  'the table itself refuses a budget change that is not flagged for spend approval');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_audit_log WHERE table_name = 'ads_change_proposals' AND record_id = (pg_temp.got('x1')->'proposal'->>'id')::uuid) = 3
  AND (SELECT count(*) FROM public.fulfillment_audit_log WHERE table_name = 'gbp_posts' AND record_id = (pg_temp.got('p1')->'post'->>'id')::uuid) >= 5,
  'every change to a proposal and a post is in the audit log');
SET LOCAL ROLE anon;
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.gbp_profiles') = '42501' AND pg_temp.code('SELECT count(*) FROM public.gbp_posts') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.gbp_profile_pages') = '42501' AND pg_temp.code('SELECT count(*) FROM public.gbp_profile_service_areas') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.local_rank_runs') = '42501' AND pg_temp.code('SELECT count(*) FROM public.local_rank_grid_points') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.gbp_metric_reports') = '42501', 'anonymous callers cannot read any Local SEO table');
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.ads_accounts') = '42501' AND pg_temp.code('SELECT count(*) FROM public.ads_campaigns') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.ads_campaign_pages') = '42501' AND pg_temp.code('SELECT count(*) FROM public.ads_metric_snapshots') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.ads_change_proposals') = '42501' AND pg_temp.code('SELECT count(*) FROM public.ads_change_proposal_campaigns') = '42501',
  'anonymous callers cannot read any Google Ads table');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-anon', 'ZZ anon')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '1234567890', 'ZZ anon')$q$) = '42501'
  AND pg_temp.code(format($q$SELECT public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', %L, true, 'x', true)$q$, pg_temp.got('x4')->'proposal'->>'id')) = '42501'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'approved')$q$, pg_temp.got('p1')->'post'->>'id')) = '42501',
  'anonymous callers cannot run the write functions');
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'paused'
 WHERE client_id = '0f500000-0000-4000-8000-00000000000a' AND module_key = 'google_ads';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) FROM public.ads_accounts) = 0 AND (SELECT count(*) FROM public.ads_metric_snapshots) = 0 AND (SELECT count(*) FROM public.ads_change_proposals) = 0
  AND (SELECT count(*) FROM public.gbp_profiles) = 1, 'pausing Google Ads hides its records and leaves Local SEO readable');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_ads_account('0f500000-0000-4000-8000-00000000000a', '1234567890', 'ZZ X')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_upsert_ads_campaign('0f500000-0000-4000-8000-00000000000a', %L, '5001', 'ZZ X')$q$, pg_temp.got('a1')->'account'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ads_metrics('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE, 'zz-ads-collector', '[]'::jsonb)$q$, pg_temp.got('a1')->'account'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_propose_ads_change('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-change-off', 'budget', 'ZZ off', 'Synthetic rationale text.', '{"a": 1}'::jsonb)$q$, pg_temp.got('a1')->'account'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_cancel_ads_change('0f500000-0000-4000-8000-00000000000a', %L)$q$, pg_temp.got('x4')->'proposal'->>'id')) = 'MODULE_DISABLED',
  'pausing Google Ads refuses every Google Ads write by an agent');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_ads_change('0f500000-0000-4000-8000-00000000000a', %L, true)$q$, pg_temp.got('x4')->'proposal'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_ads_change_applied('0f500000-0000-4000-8000-00000000000a', %L, CURRENT_DATE, 'Synthetic: changed in the account.')$q$, pg_temp.got('x5')->'proposal'->>'id')) = 'MODULE_DISABLED',
  'while Google Ads is paused even an admin cannot approve a change or record one as applied');
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'paused'
 WHERE client_id = '0f500000-0000-4000-8000-00000000000a' AND module_key = 'local_seo';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) FROM public.gbp_profiles) = 0 AND (SELECT count(*) FROM public.gbp_posts) = 0 AND (SELECT count(*) FROM public.local_rank_runs) = 0
  AND (SELECT count(*) FROM public.local_rank_grid_points) = 0 AND (SELECT count(*) FROM public.gbp_metric_reports) = 0, 'pausing Local SEO hides its records');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ X')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_upsert_gbp_post('0f500000-0000-4000-8000-00000000000a', %L, 'zz-p5-post-off', 'ZZ off')$q$, pg_temp.got('g1')->'profile'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_set_gbp_post_state('0f500000-0000-4000-8000-00000000000a', %L, 'draft')$q$, pg_temp.got('p1')->'post'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_record_local_rank_run('0f500000-0000-4000-8000-00000000000a', CURRENT_DATE, 3, 3, 43.2, -71.5, 'zz-grid-collector', '[]'::jsonb, _keyword => 'zz off')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_record_gbp_metrics('0f500000-0000-4000-8000-00000000000a', %L, DATE '2026-01-01', _gbp_calls => 1)$q$, pg_temp.got('g1')->'profile'->>'id')) = 'MODULE_DISABLED',
  'pausing Local SEO refuses every Local SEO write');

-- 10. The catalogue switch: an unavailable module cannot be active ---------------
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'active'
 WHERE client_id = '0f500000-0000-4000-8000-00000000000a' AND module_key = 'local_seo';
UPDATE public.fulfillment_modules SET is_available = false WHERE key = 'local_seo';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) FROM public.gbp_profiles) = 0
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_gbp_profile('0f500000-0000-4000-8000-00000000000a', 'zz-p5-gbp-a-main', 'ZZ X')$q$) = 'MODULE_DISABLED',
  'while the catalogue marks a module unavailable, nothing reads or writes it even if a client row says active');

RESET ROLE;
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p5_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
