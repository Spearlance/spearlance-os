-- Behaviour and isolation test for the three Phase 4 migrations:
--   20261210180000_fulfillment_seo_workbook
--   20261210190000_fulfillment_authority_map
--   20261210200000_fulfillment_website_management
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the functions as each of them, and ROLLS BACK. Nothing
-- is kept. Any failed expectation raises.
--
-- Run against Dev only, after the three migrations are applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f400000-0000-4000-8000-00000000000a', 'ZZ Phase4 Test A', 'https://zz-p4a.invalid'),
  ('0f400000-0000-4000-8000-00000000000b', 'ZZ Phase4 Test B', 'https://zz-p4b.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f400000-0000-4000-8000-000000000001', 'p4-admin@test.invalid',    '{"role":"admin"}'),
  ('0f400000-0000-4000-8000-000000000002', 'p4-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f400000-0000-4000-8000-000000000003', 'p4-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f400000-0000-4000-8000-000000000004', 'p4-client-a@test.invalid', '{"role":"client"}'),
  ('0f400000-0000-4000-8000-000000000005', 'p4-agent-a@test.invalid',  '{"role":"client"}'),
  ('0f400000-0000-4000-8000-000000000007', 'p4-agent-b@test.invalid',  '{"role":"client"}');

UPDATE public.profiles
   SET associated_client_ids = ARRAY['0f400000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0f400000-0000-4000-8000-000000000002', '0f400000-0000-4000-8000-000000000003',
              '0f400000-0000-4000-8000-000000000004');

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0f400000-0000-4000-8000-000000000005', 'zz-p4-agent-a', 'Phase 4 test agent A'),
  ('0f400000-0000-4000-8000-000000000007', 'zz-p4-agent-b', 'Phase 4 test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0f400000-0000-4000-8000-000000000005', '0f400000-0000-4000-8000-00000000000a'),
  ('0f400000-0000-4000-8000-000000000007', '0f400000-0000-4000-8000-00000000000b');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f400000-0000-4000-8000-00000000000a', 'seo', 'active'),
  ('0f400000-0000-4000-8000-00000000000a', 'authority', 'active'),
  ('0f400000-0000-4000-8000-00000000000a', 'website', 'active'),
  ('0f400000-0000-4000-8000-00000000000b', 'seo', 'active');

INSERT INTO public.client_clickup_mappings (client_id, workspace_id, space_id, folder_id, board_url, mapping_state, verified_at)
VALUES ('0f400000-0000-4000-8000-00000000000a', '1', '2', '904', 'https://app.clickup.com/1/v/b/zz4', 'verified', now());
INSERT INTO public.client_clickup_lists (client_id, module_key, list_id) VALUES
  ('0f400000-0000-4000-8000-00000000000a', 'seo', '411');

INSERT INTO public.website_pages (id, client_id, page_path, url) VALUES
  ('0f400000-0000-4000-8000-0000000000a1', '0f400000-0000-4000-8000-00000000000a', '/roofing', 'https://zz-p4a.invalid/roofing'),
  ('0f400000-0000-4000-8000-0000000000b1', '0f400000-0000-4000-8000-00000000000b', '/dental',  'https://zz-p4b.invalid/dental');
INSERT INTO public.services (id, client_id, name) VALUES
  ('0f400000-0000-4000-8000-0000000000a2', '0f400000-0000-4000-8000-00000000000a', 'ZZ Roofing'),
  ('0f400000-0000-4000-8000-0000000000b2', '0f400000-0000-4000-8000-00000000000b', 'ZZ Dental');
INSERT INTO public.competitors (client_id, name, domain) VALUES
  ('0f400000-0000-4000-8000-00000000000a', 'ZZ Rival Roofing', 'zz-rival.invalid');
INSERT INTO public.marketing_tools (client_id, name, category, url, credentials_notes, tool_access_status) VALUES
  ('0f400000-0000-4000-8000-00000000000a', 'ZZ Registrar', 'domain', 'https://registrar.invalid', 'zz-not-a-real-secret', 'active');
INSERT INTO public.client_domains (client_id, domain, is_primary) VALUES
  ('0f400000-0000-4000-8000-00000000000a', 'zz-p4a.invalid', true);
-- From 20261211130000 on, a health report is accepted only for a site recorded
-- as an active monitored site of the client. Before that migration the table
-- does not exist and this does nothing.
DO $$
BEGIN
  IF to_regclass('public.monitored_sites') IS NOT NULL THEN
    INSERT INTO public.monitored_sites (client_id, site_url, monitoring_state)
    VALUES ('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', 'active');
  END IF;
END $$;
INSERT INTO public.client_contacts (client_id, full_name, client_contact_email, approval_authority) VALUES
  ('0f400000-0000-4000-8000-00000000000a', 'ZZ Owner', 'owner@zz-p4a.invalid', 'all');

CREATE TEMP TABLE p4_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p4_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
GRANT ALL ON p4_results, p4_out TO authenticated, anon;
GRANT USAGE ON SEQUENCE p4_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p4_results (check_name) VALUES (label);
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
  INSERT INTO p4_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p4_out WHERE k = _k $$;

SET LOCAL ROLE authenticated;

-- 1. SEO Workbook: keywords ---------------------------------------------------
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('k1', public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'Roof Repair  Concord NH', _target_market => 'Concord NH'));
SELECT pg_temp.ok((pg_temp.got('k1')->>'created')::boolean, 'an assigned agent can add a keyword');
SELECT pg_temp.ok(pg_temp.got('k1')->'keyword'->>'verification_status' = 'needs_review', 'a new keyword is not verified by default');
SELECT pg_temp.ok(pg_temp.got('k1')->'keyword'->>'keyword_normalized' = 'roof repair concord nh', 'keyword text is normalized for identity');
SELECT pg_temp.keep('k1b', public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'roof repair concord nh', _target_market => 'concord nh', _keyword_intent => 'local'));
SELECT pg_temp.ok(NOT (pg_temp.got('k1b')->>'created')::boolean AND pg_temp.got('k1b')->'keyword'->>'id' = pg_temp.got('k1')->'keyword'->>'id',
  'the same keyword in the same context updates the same row');
SELECT pg_temp.keep('k2', public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'roof repair concord nh', _device => 'mobile', _target_market => 'concord nh'));
SELECT pg_temp.ok((pg_temp.got('k2')->>'created')::boolean AND (SELECT count(*) FROM public.keywords) = 2, 'a different device is a different keyword context');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'zz kw', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot mark its own keyword verified');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'zz kw', _device => 'fridge')$q$) = 'INVALID_INPUT',
  'an unknown device is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'roof repair concord nh', _target_market => 'concord nh', _target_page_ids => ARRAY['0f400000-0000-4000-8000-0000000000b1'::uuid])$q$) = 'INVALID_INPUT',
  'a keyword cannot target another client''s page');
SELECT pg_temp.keep('k1c', public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'roof repair concord nh', _target_market => 'concord nh', _target_page_ids => ARRAY['0f400000-0000-4000-8000-0000000000a1'::uuid]));
SELECT pg_temp.ok(pg_temp.got('k1c')->'target_pages'->0->>'relation_state' = 'proposed', 'a target page set by an agent is a proposal');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.keywords (client_id, keyword) VALUES ('0f400000-0000-4000-8000-00000000000a', 'zz direct')$q$) = '42501',
  'nobody writes keywords directly; only the typed function');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000b', 'zz other client')$q$) = 'FORBIDDEN',
  'agent A cannot add a keyword for client B');
SELECT pg_temp.ok((SELECT count(*) FROM public.competitors) = 1, 'an assigned agent can read the client''s competitors while SEO is active');

SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('k1d', public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'roof repair concord nh', _target_market => 'concord nh',
  _target_page_ids => ARRAY['0f400000-0000-4000-8000-0000000000a1'::uuid], _verification_status => 'verified'));
SELECT pg_temp.ok(pg_temp.got('k1d')->'target_pages'->0->>'relation_state' = 'verified' AND pg_temp.got('k1d')->'keyword'->>'verification_status' = 'verified'
  AND pg_temp.got('k1d')->'keyword'->>'last_verified_at' IS NOT NULL, 'an account manager can verify the keyword and its target page');

SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.keywords) = 0 AND (SELECT count(*) FROM public.keyword_target_pages) = 0
  AND (SELECT count(*) FROM public.competitors) = 0, 'agent B sees none of client A''s keywords, links or competitors');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'zz kw')$q$) = 'FORBIDDEN', 'agent B cannot write to client A');
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000004');
SELECT pg_temp.ok((SELECT count(*) FROM public.keywords) = 0 AND (SELECT count(*) FROM public.technical_seo_issues) = 0, 'a client user reads nothing from the workbook tables');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'zz kw')$q$) = 'FORBIDDEN', 'a client user cannot add keywords');
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'zz kw')$q$) = 'FORBIDDEN', 'a web designer cannot add keywords');

-- 2. SEO Workbook: technical issues -------------------------------------------
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('i1', public.fulfillment_upsert_technical_issue('0f400000-0000-4000-8000-00000000000a', 'missing_h1', 'HTTPS://ZZ-P4A.invalid/roofing/', _seo_severity => 'high'));
SELECT pg_temp.ok((pg_temp.got('i1')->>'created')::boolean AND pg_temp.got('i1')->'issue'->>'affected_url' = 'https://zz-p4a.invalid/roofing',
  'an issue is stored against the normalized address');
SELECT pg_temp.ok(pg_temp.got('i1')->'page_ids'->>0 = '0f400000-0000-4000-8000-0000000000a1', 'an issue is linked to the canonical page with that address');
SELECT pg_temp.keep('i1b', public.fulfillment_upsert_technical_issue('0f400000-0000-4000-8000-00000000000a', 'missing_h1', 'https://zz-p4a.invalid/roofing', _issue_state => 'resolved'));
SELECT pg_temp.ok(NOT (pg_temp.got('i1b')->>'created')::boolean AND pg_temp.got('i1b')->'issue'->>'resolved_on' IS NOT NULL, 'resolving an issue updates the same row and dates it');
SELECT pg_temp.keep('i1c', public.fulfillment_upsert_technical_issue('0f400000-0000-4000-8000-00000000000a', 'missing_h1', 'https://zz-p4a.invalid/roofing', _issue_state => 'open'));
SELECT pg_temp.ok(pg_temp.got('i1c')->'issue'->>'issue_state' = 'regressed' AND pg_temp.got('i1c')->'issue'->>'resolved_on' IS NULL, 'a resolved issue reported open again is marked regressed');
SELECT pg_temp.keep('i2', public.fulfillment_upsert_technical_issue('0f400000-0000-4000-8000-00000000000a', 'slow_server'));
SELECT pg_temp.ok(pg_temp.got('i2')->'issue'->>'affected_url' = '' AND jsonb_array_length(pg_temp.got('i2')->'page_ids') = 0, 'an issue with no address is site-wide');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_technical_issue('0f400000-0000-4000-8000-00000000000a', 'missing_h1', 'not a url')$q$) = 'INVALID_INPUT', 'a malformed address is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_technical_issue('0f400000-0000-4000-8000-00000000000a', 'Bad Type!')$q$) = 'INVALID_INPUT', 'a malformed issue type is refused');

-- 3. Authority Map --------------------------------------------------------------
SELECT pg_temp.keep('e1', public.fulfillment_upsert_authority_entity('0f400000-0000-4000-8000-00000000000a', 'business', 'ZZ Roofing Co', _is_primary => true));
SELECT pg_temp.ok((pg_temp.got('e1')->>'created')::boolean, 'an assigned agent can add the business entity');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_entity('0f400000-0000-4000-8000-00000000000a', 'business', 'ZZ Second Co', _is_primary => true)$q$) = 'CONFLICT',
  'a client has one primary business entity');
SELECT pg_temp.keep('e2', public.fulfillment_upsert_authority_entity('0f400000-0000-4000-8000-00000000000a', 'expert', 'ZZ Jane Roofer', _role_title => 'Owner'));
SELECT pg_temp.keep('pr1', public.fulfillment_upsert_authority_profile('0f400000-0000-4000-8000-00000000000a', (pg_temp.got('e1')->'entity'->>'id')::uuid,
  'LinkedIn', 'HTTPS://www.linkedin.com/company/zz-roofing/', 'social'));
SELECT pg_temp.ok(pg_temp.got('pr1')->'profile'->>'profile_url' = 'https://www.linkedin.com/company/zz-roofing', 'a profile address is normalized');
SELECT pg_temp.keep('pr1b', public.fulfillment_upsert_authority_profile('0f400000-0000-4000-8000-00000000000a', (pg_temp.got('e1')->'entity'->>'id')::uuid,
  'LinkedIn', 'https://www.linkedin.com/company/zz-roofing', _sameas_eligibility => 'eligible'));
SELECT pg_temp.ok(NOT (pg_temp.got('pr1b')->>'created')::boolean AND (SELECT count(*) FROM public.authority_entity_profiles) = 1, 'the same profile again updates the same row');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_profile('0f400000-0000-4000-8000-00000000000a', gen_random_uuid(), 'X', 'https://x.invalid/zz')$q$) = 'INVALID_INPUT',
  'a profile needs an entity of the same client');
SELECT pg_temp.keep('o1', public.fulfillment_upsert_authority_opportunity('0f400000-0000-4000-8000-00000000000a', 'zz-opp-chamber-0001', 'membership', 'Join the ZZ chamber',
  _organization => 'ZZ Chamber', _opportunity_target => 'https://chamber.invalid/join', _service_ids => ARRAY['0f400000-0000-4000-8000-0000000000a2'::uuid]));
SELECT pg_temp.ok(pg_temp.got('o1')->'opportunity'->>'opportunity_stage' = 'proposed' AND jsonb_array_length(pg_temp.got('o1')->'service_ids') = 1, 'an agent can propose an opportunity linked to a service');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_opportunity('0f400000-0000-4000-8000-00000000000a', 'zz-opp-chamber-0001', 'membership', 'Join the ZZ chamber', _opportunity_stage => 'won')$q$) = 'FORBIDDEN',
  'an agent cannot mark an opportunity won');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_opportunity('0f400000-0000-4000-8000-00000000000a', 'zz-opp-chamber-0001', 'membership', 'Join the ZZ chamber', _opportunity_stage => 'approved')$q$) = 'FORBIDDEN',
  'an agent cannot approve an opportunity');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_opportunity('0f400000-0000-4000-8000-00000000000a', 'zz-opp-other-0002', 'backlink', 'ZZ link', _service_ids => ARRAY['0f400000-0000-4000-8000-0000000000b2'::uuid])$q$) = 'INVALID_INPUT',
  'an opportunity cannot be linked to another client''s service');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_opportunity('0f400000-0000-4000-8000-00000000000a', 'short', 'backlink', 'ZZ link')$q$) = 'INVALID_INPUT', 'an opportunity needs a stable key');
SELECT pg_temp.keep('g1', public.fulfillment_authority_graph('0f400000-0000-4000-8000-00000000000a'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('g1')->'nodes') = 4 AND pg_temp.got('g1')->>'root_id' = pg_temp.got('e1')->'entity'->>'id',
  'the graph holds the business, the expert, the profile and the opportunity, centred on the business');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('g1')->'edges') e WHERE e->>'relation' = 'could_earn' AND e->>'state' = 'proposed') = 1
  AND (SELECT count(*) FROM jsonb_array_elements(pg_temp.got('g1')->'edges') e WHERE e->>'relation' = 'has_profile' AND e->>'state' = 'unverified') = 1
  AND (SELECT count(*) FROM jsonb_array_elements(pg_temp.got('g1')->'edges') e WHERE e->>'relation' = 'has_expert') = 1,
  'graph edges are typed, and a proposal is told apart from an unverified record');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_opportunities (client_id, opportunity_type, title, record_key) VALUES ('0f400000-0000-4000-8000-00000000000a', 'other', 'zz', 'zz-direct-0001')$q$) = '42501',
  'nobody writes authority tables directly');

SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('o1b', public.fulfillment_upsert_authority_opportunity('0f400000-0000-4000-8000-00000000000a', 'zz-opp-chamber-0001', 'membership', 'Join the ZZ chamber', _opportunity_stage => 'approved'));
SELECT pg_temp.ok(pg_temp.got('o1b')->'opportunity'->>'opportunity_stage' = 'approved' AND jsonb_array_length(pg_temp.got('o1b')->'service_ids') = 1,
  'an account manager can approve the opportunity; its service links are kept');
SELECT pg_temp.keep('pr1c', public.fulfillment_upsert_authority_profile('0f400000-0000-4000-8000-00000000000a', (pg_temp.got('e1')->'entity'->>'id')::uuid,
  'LinkedIn', 'https://www.linkedin.com/company/zz-roofing', _verification_status => 'verified'));
SELECT pg_temp.keep('g2', public.fulfillment_authority_graph('0f400000-0000-4000-8000-00000000000a'));
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('g2')->'edges') e WHERE e->>'relation' = 'has_profile' AND e->>'state' = 'verified') = 1,
  'once a person verifies the profile the graph shows it as verified');

SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000007');
SELECT pg_temp.keep('g3', public.fulfillment_authority_graph('0f400000-0000-4000-8000-00000000000a'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('g3')->'nodes') = 0 AND pg_temp.got('g3')->>'root_id' IS NULL AND (pg_temp.got('g3')->'totals'->>'backlinks')::int = 0,
  'agent B gets an empty graph for client A');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_entity('0f400000-0000-4000-8000-00000000000b', 'business', 'ZZ Dental Co')$q$) = 'MODULE_DISABLED',
  'authority writes are refused for a client without the Authority module');

-- 4. Website Management and the Daily Health Log -------------------------------
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('h1', public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://ZZ-P4A.invalid', CURRENT_DATE, 'duda-daily-monitor',
  '{"reachability":"fail","domain_expiry":"pass"}'::jsonb, '{"http_status":503,"response_time_ms":9100,"domain_expires_on":"2027-06-01"}'::jsonb,
  '[{"check":"reachability","detail":"HTTP 503"}]'::jsonb));
SELECT pg_temp.ok((pg_temp.got('h1')->>'created')::boolean AND pg_temp.got('h1')->'health_check'->>'overall_status' = 'fail'
  AND (pg_temp.got('h1')->'health_check'->>'checks_tested')::int = 2 AND (pg_temp.got('h1')->>'needs_attention')::boolean,
  'a failing check makes the day fail and is flagged for attention');
SELECT pg_temp.ok(pg_temp.got('h1')->'health_check'->>'tls' = 'unknown' AND pg_temp.got('h1')->'health_check'->>'sitemap' = 'unknown', 'checks that were not run stay unknown');
SELECT pg_temp.ok(pg_temp.got('h1')->'health_check'->>'site_url' = 'https://zz-p4a.invalid/' AND pg_temp.got('h1')->'health_check'->>'domain_id' IS NOT NULL,
  'the record is stored against the normalized site and linked to its domain');
SELECT pg_temp.ok((SELECT expiry_date FROM public.client_domains WHERE domain = 'zz-p4a.invalid') = DATE '2027-06-01', 'a measured domain expiry date updates the domain record');
SELECT pg_temp.keep('h1b', public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"reachability":"unknown","tls":"pass"}'::jsonb));
SELECT pg_temp.ok(NOT (pg_temp.got('h1b')->>'created')::boolean AND (SELECT count(*) FROM public.website_health_checks) = 1
  AND (pg_temp.got('h1b')->'health_check'->>'reports')::int = 2, 'a second report on the same day updates the one row for that site and day');
SELECT pg_temp.ok(pg_temp.got('h1b')->'health_check'->>'reachability' = 'fail' AND pg_temp.got('h1b')->'health_check'->>'tls' = 'pass'
  AND (pg_temp.got('h1b')->'health_check'->>'http_status')::int = 503, 'an unknown result never erases a tested one; new results are added');
SELECT pg_temp.keep('h2', public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', CURRENT_DATE - 1, 'duda-daily-monitor', '{}'::jsonb));
SELECT pg_temp.ok(pg_temp.got('h2')->'health_check'->>'overall_status' = 'unknown' AND NOT (pg_temp.got('h2')->>'needs_attention')::boolean, 'a day with nothing tested is unknown, not a pass');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"uptime":"pass"}'::jsonb)$q$) = 'INVALID_INPUT', 'an unknown check name is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"tls":"fine"}'::jsonb)$q$) = 'INVALID_INPUT', 'an unknown result value is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/some/page', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb)$q$) = 'INVALID_INPUT', 'the site must be a site root');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', CURRENT_DATE + 30, 'duda-daily-monitor', '{}'::jsonb)$q$) = 'INVALID_INPUT', 'a far-off date is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb, '{"http_status":"abc"}'::jsonb)$q$) = 'INVALID_INPUT', 'a malformed measurement is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000b', 'https://zz-p4b.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb)$q$) = 'FORBIDDEN', 'agent A cannot record health for client B');

SELECT pg_temp.ok((SELECT count(*) FROM public.client_contacts) = 0, 'an agent cannot read client contacts');
SELECT pg_temp.ok((SELECT count(*) FROM public.marketing_tools) = 0, 'an agent cannot read the tools table directly');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_list_tools('0f400000-0000-4000-8000-00000000000a')) = 1
  AND NOT (SELECT to_jsonb(t) ? 'credentials_notes' FROM public.fulfillment_list_tools('0f400000-0000-4000-8000-00000000000a') t LIMIT 1),
  'an agent gets the tool list without credential notes');
SELECT pg_temp.ok(pg_temp.code($q$SELECT * FROM public.fulfillment_list_tools('0f400000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN', 'agent A cannot list client B''s tools');
SELECT pg_temp.ok((SELECT count(*) FROM public.client_domains) = 1, 'an assigned agent can read the client''s domains');
SELECT pg_temp.ok((SELECT count(*) FROM public.automation_routines WHERE routine_key = 'duda-daily-monitor') = 1, 'a fulfillment caller can read the routine register');
SELECT pg_temp.keep('r1', public.fulfillment_report_routine_run('duda-daily-monitor', true, 'ZZ test run'));
SELECT pg_temp.ok(pg_temp.got('r1')->'routine'->>'routine_run_status' = 'ok' AND pg_temp.got('r1')->'routine'->>'state' = 'active'
  AND pg_temp.got('r1')->'routine'->>'routine_last_successful_run' IS NOT NULL, 'an active routine can report a run; its state is not changed');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_report_routine_run('website-health-daily', true)$q$) = 'CONFLICT', 'a routine that is only proposed cannot report runs');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-no-such-routine', true)$q$) = 'INVALID_INPUT', 'an unregistered routine is refused');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.automation_routines SET state = 'active' WHERE routine_key = 'website-health-daily'$q$) = '42501', 'nobody can activate a routine by writing the register');

SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000002');
SELECT pg_temp.ok((SELECT count(*) FROM public.client_contacts) = 1 AND (SELECT count(*) FROM public.website_health_checks) = 2, 'the account manager reads contacts and the health log');
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000004');
SELECT pg_temp.ok((SELECT count(*) FROM public.website_health_checks) = 0 AND (SELECT count(*) FROM public.client_domains) = 0
  AND (SELECT count(*) FROM public.client_contacts) = 0 AND (SELECT count(*) FROM public.automation_routines) = 0
  AND (SELECT count(*) FROM public.authority_entities) = 0, 'a client user reads none of the new tables');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_report_routine_run('duda-daily-monitor', true)$q$) = 'FORBIDDEN', 'a client user cannot report routine runs');
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.website_health_checks) = 0 AND (SELECT count(*) FROM public.client_domains) = 0, 'agent B sees none of client A''s health records or domains');

-- 5. Tasks can point at the new records ---------------------------------------
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_create_task('0f400000-0000-4000-8000-00000000000a', 'seo', 'ZZ fix H1', 'H1 present', 'zz-p4-task-0001', NULL, 'technical_seo_issue', %L)$q$,
  pg_temp.got('i1')->'issue'->>'id')) = 'OK', 'a task can point at a technical issue of the same client');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f400000-0000-4000-8000-00000000000a', 'seo', 'ZZ page', 'Done', 'zz-p4-task-0002', NULL, 'website_page', '0f400000-0000-4000-8000-0000000000a1')$q$) = 'OK',
  'the original task source types still work');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f400000-0000-4000-8000-00000000000a', 'seo', 'ZZ bad', 'Done', 'zz-p4-task-0003', NULL, 'keyword', gen_random_uuid())$q$) = 'INVALID_INPUT',
  'a task cannot point at a record that is not this client''s');

-- 6. Tenant keys, anonymous access, and pausing a module ------------------------
RESET ROLE;
SELECT pg_temp.ok(pg_temp.code(format($q$INSERT INTO public.serp_snapshots (client_id, keyword, snapshot_date, keyword_id) VALUES ('0f400000-0000-4000-8000-00000000000b', 'zz', CURRENT_DATE, %L)$q$,
  pg_temp.got('k1')->'keyword'->>'id')) = '23503', 'a ranking row cannot point at another client''s keyword, even for the service role');
SELECT pg_temp.ok(pg_temp.code(format($q$INSERT INTO public.authority_opportunity_services (client_id, opportunity_id, service_id) VALUES ('0f400000-0000-4000-8000-00000000000a', %L, '0f400000-0000-4000-8000-0000000000b2')$q$,
  pg_temp.got('o1')->'opportunity'->>'id')) = '23503', 'a join row cannot mix two clients, even for the service role');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.website_health_checks (client_id, site_url, check_date, collector, tls) VALUES ('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', CURRENT_DATE - 3, 'zz-test', 'maybe')$q$) = '23514',
  'a health result outside pass, warn, fail, unknown is refused by the table itself');
SET LOCAL ROLE anon;
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.keywords') = '42501' AND pg_temp.code('SELECT count(*) FROM public.authority_entities') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.website_health_checks') = '42501' AND pg_temp.code('SELECT count(*) FROM public.client_contacts') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.automation_routines') = '42501', 'anonymous callers cannot read any of the new tables');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_authority_graph('0f400000-0000-4000-8000-00000000000a')$q$) = '42501', 'anonymous callers cannot run the graph function');
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'paused'
 WHERE client_id = '0f400000-0000-4000-8000-00000000000a' AND module_key IN ('seo', 'authority', 'website');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f400000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) FROM public.keywords) = 0 AND (SELECT count(*) FROM public.authority_entities) = 0
  AND (SELECT count(*) FROM public.website_health_checks) = 0, 'pausing the modules hides their records');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_keyword('0f400000-0000-4000-8000-00000000000a', 'zz kw')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_entity('0f400000-0000-4000-8000-00000000000a', 'expert', 'ZZ X')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f400000-0000-4000-8000-00000000000a', 'https://zz-p4a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb)$q$) = 'MODULE_DISABLED',
  'pausing the modules refuses their writes');

RESET ROLE;
SELECT count(*) AS checks_passed, 'all Phase 4 module checks passed; nothing kept' AS result FROM p4_results;
ROLLBACK;
