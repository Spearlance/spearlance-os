-- Behaviour, isolation and secrecy test for 20261213140000_fulfillment_expert_pitches.
--
-- Self-contained: creates synthetic clients, people, an agent account and experts INSIDE a transaction,
-- exercises the tables, the stage machine, the typed (authenticated) and portal (service_role) functions as each
-- caller, and rolls back. Nothing is kept. Any failed expectation raises 'FAILED: <what>'. A clean run ends by
-- raising 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0fc00000-0000-4000-8000-00000000000a', 'ZZ Pitch Test A', 'https://zz-p10a.invalid'),
  ('0fc00000-0000-4000-8000-00000000000b', 'ZZ Pitch Test B', 'https://zz-p10b.invalid'),
  ('0fc00000-0000-4000-8000-00000000000c', 'ZZ Pitch Test C (no authority module)', 'https://zz-p10c.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0fc00000-0000-4000-8000-000000000001', 'p10-admin@test.invalid',    '{"role":"admin"}'),
  ('0fc00000-0000-4000-8000-000000000002', 'p10-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0fc00000-0000-4000-8000-000000000003', 'p10-designer@test.invalid', '{"role":"web_designer"}'),
  ('0fc00000-0000-4000-8000-000000000004', 'p10-client-a@test.invalid', '{"role":"client"}'),
  ('0fc00000-0000-4000-8000-000000000005', 'p10-agent-a@test.invalid',  '{"role":"client"}'),
  ('0fc00000-0000-4000-8000-000000000006', 'p10-fmm-b@test.invalid',    '{"role":"fmm"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0fc00000-0000-4000-8000-00000000000a'::uuid] WHERE id IN ('0fc00000-0000-4000-8000-000000000002', '0fc00000-0000-4000-8000-000000000003', '0fc00000-0000-4000-8000-000000000004');
UPDATE public.profiles SET associated_client_ids = ARRAY['0fc00000-0000-4000-8000-00000000000b'::uuid] WHERE id = '0fc00000-0000-4000-8000-000000000006';
UPDATE public.profiles SET name = 'Fiona FMM-A' WHERE id = '0fc00000-0000-4000-8000-000000000002';

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES ('0fc00000-0000-4000-8000-000000000005', 'zz-p10-agent-a', 'Pitch test agent A');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('0fc00000-0000-4000-8000-000000000005', '0fc00000-0000-4000-8000-00000000000a');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0fc00000-0000-4000-8000-00000000000a', 'authority', 'active'), ('0fc00000-0000-4000-8000-00000000000b', 'authority', 'active');

INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary, role_title) VALUES
  ('0fc00000-0000-4000-8000-0000000000a1', '0fc00000-0000-4000-8000-00000000000a', 'business', 'ZZ Test Business A', true, NULL),
  ('0fc00000-0000-4000-8000-0000000000a2', '0fc00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Ann Pitch', false, 'Owner'),
  ('0fc00000-0000-4000-8000-0000000000a3', '0fc00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Bob Pitch', false, NULL),
  ('0fc00000-0000-4000-8000-0000000000a4', '0fc00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Cat Pitch', false, NULL),
  ('0fc00000-0000-4000-8000-0000000000a5', '0fc00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Dee Pitch', false, NULL),
  ('0fc00000-0000-4000-8000-0000000000a6', '0fc00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Eli Pitch', false, NULL),
  ('0fc00000-0000-4000-8000-0000000000a7', '0fc00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Fay Pitch', false, NULL),
  ('0fc00000-0000-4000-8000-0000000000a8', '0fc00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Gus Pitch (former)', false, NULL),
  ('0fc00000-0000-4000-8000-0000000000b1', '0fc00000-0000-4000-8000-00000000000b', 'expert', 'ZZ Bea Pitch', false, NULL),
  ('0fc00000-0000-4000-8000-0000000000c1', '0fc00000-0000-4000-8000-00000000000c', 'expert', 'ZZ Cy Pitch', false, NULL);
UPDATE public.authority_entities SET status = 'former' WHERE id = '0fc00000-0000-4000-8000-0000000000a8';

CREATE TEMP TABLE p10_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p10_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
CREATE TEMP TABLE p10_secrets (s text PRIMARY KEY) ON COMMIT DROP;
GRANT ALL ON p10_results, p10_out, p10_secrets TO authenticated, anon, service_role;
GRANT USAGE ON SEQUENCE p10_results_n_seq TO authenticated, anon, service_role;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p10_results (check_name) VALUES (label);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.keep(_k text, _v jsonb) RETURNS void LANGUAGE sql AS $$
  INSERT INTO p10_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p10_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.S(_k text) RETURNS text LANGUAGE sql AS $$ SELECT v #>> '{}' FROM p10_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.secret(_s text) RETURNS void LANGUAGE sql AS $$ INSERT INTO p10_secrets (s) VALUES (_s) ON CONFLICT DO NOTHING $$;
-- Named ids.
CREATE OR REPLACE FUNCTION pg_temp.U(_k text) RETURNS uuid LANGUAGE sql AS $$
  SELECT v::uuid FROM (VALUES
    ('A', '0fc00000-0000-4000-8000-00000000000a'), ('B', '0fc00000-0000-4000-8000-00000000000b'), ('C', '0fc00000-0000-4000-8000-00000000000c'),
    ('admin', '0fc00000-0000-4000-8000-000000000001'), ('fmmA', '0fc00000-0000-4000-8000-000000000002'),
    ('designer', '0fc00000-0000-4000-8000-000000000003'), ('clientuser', '0fc00000-0000-4000-8000-000000000004'),
    ('agent', '0fc00000-0000-4000-8000-000000000005'), ('fmmB', '0fc00000-0000-4000-8000-000000000006'),
    ('biz', '0fc00000-0000-4000-8000-0000000000a1'), ('Ann', '0fc00000-0000-4000-8000-0000000000a2'), ('Bob', '0fc00000-0000-4000-8000-0000000000a3'),
    ('Cat', '0fc00000-0000-4000-8000-0000000000a4'), ('Dee', '0fc00000-0000-4000-8000-0000000000a5'), ('Eli', '0fc00000-0000-4000-8000-0000000000a6'),
    ('Fay', '0fc00000-0000-4000-8000-0000000000a7'), ('Gus', '0fc00000-0000-4000-8000-0000000000a8'),
    ('Bea', '0fc00000-0000-4000-8000-0000000000b1'), ('Cy', '0fc00000-0000-4000-8000-0000000000c1')) t (k, v) WHERE k = _k
$$;
-- Run a statement (a SELECT returning jsonb) as a signed-in user. A refusal returns {"err": code, "msg": text}.
CREATE OR REPLACE FUNCTION pg_temp.as_(_uid uuid, _stmt text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    EXECUTE _stmt INTO r;
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    IF SQLERRM LIKE 'FF|%' THEN RETURN jsonb_build_object('err', split_part(SQLERRM, '|', 2), 'msg', split_part(SQLERRM, '|', 3)); END IF;
    RETURN jsonb_build_object('err', 'SQL' || SQLSTATE, 'msg', SQLERRM);
  END;
  EXECUTE 'RESET ROLE';
  RETURN r;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_anon(_stmt text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    EXECUTE _stmt INTO r;
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    RETURN jsonb_build_object('err', 'SQL' || SQLSTATE, 'msg', SQLERRM);
  END;
  EXECUTE 'RESET ROLE';
  RETURN r;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.svc(_stmt text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    EXECUTE _stmt INTO r;
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    RETURN jsonb_build_object('err', 'SQL' || SQLSTATE, 'msg', SQLERRM);
  END;
  EXECUTE 'RESET ROLE';
  RETURN r;
END $$;
-- Run a statement as the owner; returns OK, the FF code or the SQLSTATE.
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
-- The error code of an as_ result, or NULL when it worked.
CREATE OR REPLACE FUNCTION pg_temp.err(j jsonb) RETURNS text LANGUAGE sql AS $$ SELECT j ->> 'err' $$;
-- Typed-function wrappers (client given by name).
CREATE OR REPLACE FUNCTION pg_temp.propose(_who text, _client text, _opp uuid, _ent text, _score integer, _why text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_propose_expert_match(%L, %L, %L, %s, %L)', pg_temp.U(_client), _opp, pg_temp.U(_ent), COALESCE(_score::text, 'NULL'), _why))
$$;
CREATE OR REPLACE FUNCTION pg_temp.draft(_who text, _client text, _pitch uuid, _text text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L)', pg_temp.U(_client), _pitch, _text))
$$;
CREATE OR REPLACE FUNCTION pg_temp.request(_who text, _client text, _pitch uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_request_pitch_approval(%L, %L)', pg_temp.U(_client), _pitch))
$$;
CREATE OR REPLACE FUNCTION pg_temp.permapprove(_who text, _client text, _pitch uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_approve_pitch_under_permission(%L, %L)', pg_temp.U(_client), _pitch))
$$;
CREATE OR REPLACE FUNCTION pg_temp.submit(_who text, _client text, _pitch uuid, _channel text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_record_pitch_submission(%L, %L, %L, %L)', pg_temp.U(_client), _pitch, _channel, 'SUB-' || _pitch::text))
$$;
CREATE OR REPLACE FUNCTION pg_temp.outcome(_who text, _client text, _pitch uuid, _outcome text, _url text DEFAULT NULL, _cover text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_record_pitch_outcome(%L, %L, %L, %L, NULL, %L)', pg_temp.U(_client), _pitch, _outcome, _url, _cover))
$$;
CREATE OR REPLACE FUNCTION pg_temp.withdraw(_who text, _client text, _pitch uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_withdraw_pitch(%L, %L, %L)', pg_temp.U(_client), _pitch, 'not needed'))
$$;
CREATE OR REPLACE FUNCTION pg_temp.pipeline(_who text, _client text, _filters text DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_pitch_pipeline(%L, %L::jsonb)', pg_temp.U(_client), _filters))
$$;
CREATE OR REPLACE FUNCTION pg_temp.pid(_k text) RETURNS uuid LANGUAGE sql AS $$ SELECT (v -> 'pitch' ->> 'id')::uuid FROM p10_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.pit(_id uuid) RETURNS public.expert_pitches LANGUAGE sql AS $$ SELECT * FROM public.expert_pitches WHERE id = _id $$;
-- Portal wrappers (as service_role). tokX / sesX are kept by signin().
CREATE OR REPLACE FUNCTION pg_temp.signin(_name text, _entity uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE l record; o jsonb;
BEGIN
  SELECT * INTO l FROM public.expert_portal_links WHERE entity_id = _entity AND status = 'active';
  PERFORM pg_temp.keep('tok' || _name, to_jsonb(l.token));
  PERFORM pg_temp.secret(l.token); PERFORM pg_temp.secret(l.token_hash); PERFORM pg_temp.secret(l.setup_code);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL ROLE service_role;
  o := public.expert_portal_set_password(l.token, l.setup_code, 'correct horse battery 92');
  RESET ROLE;
  IF NOT COALESCE((o->>'ok')::boolean, false) THEN RAISE EXCEPTION 'FAILED: could not sign in %', _name; END IF;
  PERFORM pg_temp.keep('ses' || _name, o->'session');
  PERFORM pg_temp.secret(o->>'session');
END $$;
CREATE OR REPLACE FUNCTION pg_temp.plist(_name text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.svc(format('SELECT public.expert_portal_list_pitches(%L, %L)', pg_temp.S('tok' || _name), pg_temp.S('ses' || _name)))
$$;
CREATE OR REPLACE FUNCTION pg_temp.pinput(_name text, _pitch uuid, _patch text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.svc(format('SELECT public.expert_portal_save_pitch_input(%L, %L, %L, %L::jsonb)', pg_temp.S('tok' || _name), pg_temp.S('ses' || _name), _pitch, _patch))
$$;
CREATE OR REPLACE FUNCTION pg_temp.papprove(_name text, _pitch uuid, _typed text, _shown text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.svc(format('SELECT public.expert_portal_approve_pitch(%L, %L, %L, %L, %L)', pg_temp.S('tok' || _name), pg_temp.S('ses' || _name), _pitch, _typed, _shown))
$$;
CREATE OR REPLACE FUNCTION pg_temp.pdecline(_name text, _pitch uuid, _reason text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.svc(format('SELECT public.expert_portal_decline_pitch(%L, %L, %L, %L)', pg_temp.S('tok' || _name), pg_temp.S('ses' || _name), _pitch, _reason))
$$;
-- A fresh opportunity (owner insert) for client A and a pitch of one expert moved to a stage by the legal route.
CREATE OR REPLACE FUNCTION pg_temp.opp(_key text, _client text DEFAULT 'A', _deadline date DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  INSERT INTO public.authority_opportunities (client_id, opportunity_type, title, record_key, opportunity_deadline, opportunity_kind, outlet, provider)
  VALUES (pg_temp.U(_client), 'media_feature', 'ZZ ' || _key, 'zz-p10-' || _key, _deadline, 'media_query', 'ZZ Outlet ' || _key, 'manual') RETURNING id INTO v;
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.make(_stage text, _key text, _ent text DEFAULT 'Ann') RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE o uuid := pg_temp.opp(_key); p uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);   -- no signed-in user: the engine is driven by the owner here
  INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id) VALUES (pg_temp.U('A'), o, pg_temp.U(_ent)) RETURNING id INTO p;
  IF _stage = 'matched' THEN RETURN p; END IF;
  PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'save_draft', 'agent', ('{"draft_text":"Text for ' || _key || '"}')::jsonb);
  IF _stage = 'drafting' THEN RETURN p; END IF;
  IF _stage = 'withdrawn' THEN PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'withdraw', 'admin', '{}'); RETURN p; END IF;
  PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'request_approval', 'agent');
  IF _stage = 'awaiting_approval' THEN RETURN p; END IF;
  IF _stage = 'declined' THEN PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'decline_expert', 'expert', '{}'); RETURN p; END IF;
  PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'approve_expert', 'expert', ('{"typed_name":"Test Name","shown_text":"Text for ' || _key || '"}')::jsonb);
  IF _stage = 'approved' THEN RETURN p; END IF;
  PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'submit', 'agent', '{"submission_channel":"email"}');
  IF _stage = 'submitted' THEN RETURN p; END IF;
  IF _stage = 'expired' THEN PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'outcome', 'agent', '{"outcome":"expired"}'); RETURN p; END IF;
  PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'outcome', 'agent', '{"outcome":"selected"}');
  IF _stage = 'selected' THEN RETURN p; END IF;
  PERFORM public.ff_pitch_apply(pg_temp.U('A'), p, 'outcome', 'agent', ('{"outcome":"published","placement_url":"https://zz-p10.invalid/m/' || _key || '"}')::jsonb);
  RETURN p;
END $$;
SELECT pg_temp.secret('correct horse battery 92');

--   A = ...0a (authority active)  B = ...0b (authority active)  C = ...0c (no authority module)
--   admin 001, FMM for A 002, web designer 003, client user 004, agent A 005, FMM for B 006
--   experts in A: Ann a2, Bob a3, Cat a4, Dee a5, Eli a6, Fay a7, Gus a8 (former); business a1.  B: Bea.  C: Cy.

-- 0. Structure and privileges ---------------------------------------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.expert_pitches'::regclass), 'row-level security is on for expert_pitches');
SELECT pg_temp.ok(has_table_privilege('authenticated', 'public.expert_pitches', 'SELECT'), 'signed-in callers can read expert_pitches (rows are filtered by the policy)');
SELECT pg_temp.ok(NOT has_table_privilege('authenticated', 'public.expert_pitches', 'INSERT') AND NOT has_table_privilege('authenticated', 'public.expert_pitches', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.expert_pitches', 'DELETE') AND NOT has_table_privilege('anon', 'public.expert_pitches', 'SELECT'),
  'no write grant for any API role on expert_pitches; anon cannot read it');
SELECT pg_temp.ok((SELECT count(*) FROM pg_policy WHERE polrelid = 'public.expert_pitches'::regclass) = 1
  AND (SELECT polcmd FROM pg_policy WHERE polrelid = 'public.expert_pitches'::regclass) = 'r',
  'the only policy is a SELECT policy under the Authority module (same pattern as the other authority tables)');
SELECT pg_temp.ok((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.expert_pitches'::regclass AND NOT tgisinternal
   AND tgname IN ('expert_pitches_audit', 'expert_pitches_guard', 'update_expert_pitches_updated_at', 'expert_pitches_expert_only')) = 4,
  'audit, stage guard, updated_at and expert-only triggers are in place');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.expert_portal_list_pitches(text,text)', 'public.expert_portal_save_pitch_input(text,text,uuid,jsonb)',
    'public.expert_portal_approve_pitch(text,text,uuid,text,text)', 'public.expert_portal_decline_pitch(text,text,uuid,text)']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') OR NOT has_function_privilege('service_role', f, 'EXECUTE')),
  'the four portal pitch functions can be executed by service_role only');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.ff_pitch_apply(uuid,uuid,text,text,jsonb)', 'public.ff_pitch_view(uuid,uuid)', 'public.ff_pitch_log(uuid,uuid,text,text)', 'public.ff_pitch_caller(uuid)',
    'public.ff_pitch_check(uuid,uuid,timestamptz)', 'public.ff_portal_pitches(uuid,uuid,uuid)', 'public.ff_portal_pitch_run(uuid,uuid,uuid,text,jsonb)',
    'public.ff_pitch_hash(text)', 'public.ff_pitch_stage_allowed(text,text)', 'public.ff_pitch_guard()']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('service_role', f, 'EXECUTE')),
  'the internal helpers (apply, view, log, caller, check, portal view and run, hash, transition table, guard) can be executed by nobody through the API');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.fulfillment_propose_expert_match(uuid,uuid,uuid,integer,text)', 'public.fulfillment_save_pitch_draft(uuid,uuid,text,timestamptz,uuid[])',
    'public.fulfillment_request_pitch_approval(uuid,uuid,timestamptz)', 'public.fulfillment_approve_pitch_under_permission(uuid,uuid,timestamptz)',
    'public.fulfillment_record_pitch_submission(uuid,uuid,text,text,timestamptz)', 'public.fulfillment_record_pitch_outcome(uuid,uuid,text,text,date,text,text)',
    'public.fulfillment_withdraw_pitch(uuid,uuid,text)', 'public.fulfillment_link_pitch_task(uuid,uuid,uuid)', 'public.fulfillment_pitch_pipeline(uuid,jsonb)',
    'public.fulfillment_authority_building_summary(uuid,date,date)']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE') OR NOT has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('service_role', f, 'EXECUTE')),
  'the staff and agent functions are for signed-in callers only (they check the role inside); not anon, not service_role');
SELECT pg_temp.ok((SELECT count(*) FROM pg_proc WHERE proname IN ('fulfillment_upsert_authority_opportunity', 'fulfillment_update_authority_opportunity') AND pronamespace = 'public'::regnamespace) = 2,
  'there is exactly one signature of each opportunity function (a second overload would make named calls ambiguous)');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'authority_opportunities_provider_result' AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%provider_result_id IS NOT NULL%'),
  'a partial unique index covers (client, provider, provider result id) where the id is not null');
SELECT pg_temp.ok((SELECT table_name FROM public.ff_record_type_info('expert_pitch')) = 'expert_pitches'
  AND NOT (SELECT verifiable FROM public.ff_record_type_info('expert_pitch'))
  AND public.ff_record_type_for_table('expert_pitches') = 'expert_pitch'
  AND public.ff_record_type_for_table('authority_expert_images') = 'expert_image' AND public.ff_record_type_for_table('expert_permissions') = 'expert_permission'
  AND (SELECT table_name FROM public.ff_record_type_info('expert_image')) = 'authority_expert_images',
  'record type expert_pitch is registered for history (not verifiable) and the earlier types still resolve');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'media_features' AND column_name = 'pitch_id')
  AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'media_features' AND column_name = 'backlink_id')
  AND (SELECT count(*) FROM pg_constraint WHERE conname IN ('media_features_pitch_fk', 'media_features_backlink_fk')) = 2,
  'media_features has pitch_id and backlink_id with composite foreign keys');
SELECT pg_temp.ok(public.ff_source_exists('0fc00000-0000-4000-8000-00000000000a', 'expert_pitch', gen_random_uuid()) = false
  AND public.ff_source_exists('0fc00000-0000-4000-8000-00000000000a', 'authority_opportunity', gen_random_uuid()) = false
  AND pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'fulfillment_task_refs_source')) LIKE '%expert_pitch%'
  AND pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'fulfillment_task_refs_source')) LIKE '%website_health_check%',
  'tasks accept the source type expert_pitch and still accept the earlier ones');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_verification_rules WHERE (table_name, column_name) IN
    (('authority_opportunities', 'internal_notes'), ('authority_opportunities', 'provider'), ('media_features', 'pitch_id'), ('media_features', 'backlink_id'))) = 4,
  'the new administrative columns are registered in the verification rules');

-- 1. The transition table -------------------------------------------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*) FROM unnest(ARRAY['matched', 'drafting', 'awaiting_approval', 'approved', 'submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn']) f,
                           unnest(ARRAY['matched', 'drafting', 'awaiting_approval', 'approved', 'submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn']) t
                    WHERE public.ff_pitch_stage_allowed(f, t)) = 14,
  'exactly 14 of the 100 stage pairs are allowed');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY['published', 'declined', 'expired', 'withdrawn']) f,
                       unnest(ARRAY['matched', 'drafting', 'awaiting_approval', 'approved', 'submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn']) t
                    WHERE public.ff_pitch_stage_allowed(f, t)),
  'published, declined, expired and withdrawn are terminal: nothing leaves them');
SELECT pg_temp.ok(NOT public.ff_pitch_stage_allowed('matched', 'awaiting_approval') AND NOT public.ff_pitch_stage_allowed('drafting', 'approved')
  AND NOT public.ff_pitch_stage_allowed('awaiting_approval', 'submitted') AND NOT public.ff_pitch_stage_allowed('approved', 'selected')
  AND NOT public.ff_pitch_stage_allowed('submitted', 'published') AND NOT public.ff_pitch_stage_allowed('matched', 'approved'),
  'no stage can be skipped');
SELECT pg_temp.ok((SELECT array_agg(f || '>' || t ORDER BY f, t) FROM unnest(ARRAY['matched', 'drafting', 'awaiting_approval', 'approved', 'submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn']) f,
                       unnest(ARRAY['matched', 'drafting', 'awaiting_approval', 'approved', 'submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn']) t
                    WHERE public.ff_pitch_stage_allowed(f, t) AND f > t AND (f, t) NOT IN (('approved', 'awaiting_approval'), ('submitted', 'selected'), ('submitted', 'declined'), ('submitted', 'expired'),
                      ('selected', 'published'), ('awaiting_approval', 'approved'), ('awaiting_approval', 'declined'), ('awaiting_approval', 'withdrawn'), ('matched', 'withdrawn'),
                      ('matched', 'drafting'), ('drafting', 'withdrawn'), ('drafting', 'awaiting_approval'), ('approved', 'withdrawn'), ('approved', 'submitted'))) IS NULL
  AND (SELECT count(*) FROM (VALUES ('approved', 'awaiting_approval')) v (f, t) WHERE public.ff_pitch_stage_allowed(f, t)) = 1,
  'the only backward move is approved to awaiting_approval (the approval-voiding rule)');

-- 2. Opportunities: new fields, widened lists, provider ids ---------------------------------------------------------------------------
SELECT pg_temp.keep('o1', pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-featured-1', 'media_feature', 'ZZ Featured query on rising costs',
  _provider => 'featured', _provider_result_id => 'FEAT-1001', _opportunity_kind => 'media_query', _outlet => 'ZZ Builders Review', _request_summary => 'A reporter wants a contractor on rising material costs.',
  _request_detail => 'Long detail of the request. Includes questions.', _internal_notes => 'ZZINTERNAL-MARKER do not show', _source_link => 'HTTPS://ZZ-Outlet.invalid/Query/1',
  _opportunity_deadline => (CURRENT_DATE + 10), _opportunity_stage => 'discovered')$f$, pg_temp.U('A'))));
SELECT pg_temp.ok(pg_temp.got('o1') -> 'opportunity' ->> 'provider' = 'featured' AND pg_temp.got('o1') -> 'opportunity' ->> 'provider_result_id' = 'FEAT-1001'
  AND pg_temp.got('o1') -> 'opportunity' ->> 'opportunity_kind' = 'media_query' AND pg_temp.got('o1') -> 'opportunity' ->> 'outlet' = 'ZZ Builders Review'
  AND pg_temp.got('o1') -> 'opportunity' ->> 'opportunity_stage' = 'discovered' AND pg_temp.got('o1') -> 'opportunity' ->> 'internal_notes' = 'ZZINTERNAL-MARKER do not show',
  'an opportunity is saved with provider, provider id, kind, outlet, summary, detail, internal notes and the new stage discovered');
SELECT pg_temp.ok(pg_temp.got('o1') -> 'opportunity' ->> 'source_link' = public.normalize_page_url('https://zz-outlet.invalid/Query/1') AND pg_temp.got('o1') -> 'opportunity' ->> 'source_link' LIKE 'https://zz-outlet.invalid/%',
  'the learn-more link is normalized (lower-case host)');
SELECT pg_temp.keep('o1b', pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-featured-DUP', 'media_feature', 'ZZ Same provider id',
  _provider => 'featured', _provider_result_id => 'FEAT-1001')$f$, pg_temp.U('A'))));
SELECT pg_temp.ok(pg_temp.err(pg_temp.got('o1b')) = 'CONFLICT', 'the same provider and provider id twice for one client is a CONFLICT (partial unique index)');
SELECT pg_temp.ok(pg_temp.as_(pg_temp.U('fmmB'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-featured-B', 'media_feature', 'ZZ Same id other client',
  _provider => 'featured', _provider_result_id => 'FEAT-1001')$f$, pg_temp.U('B'))) -> 'created' = 'true'::jsonb,
  'the same provider id for ANOTHER client is fine (the index is per client)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-bad-provider', 'media_feature', 'ZZ bad', _provider => 'twitter')$f$, pg_temp.U('A')))) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-bad-kind', 'media_feature', 'ZZ bad', _opportunity_kind => 'tweet')$f$, pg_temp.U('A')))) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-bad-link', 'media_feature', 'ZZ bad', _source_link => 'javascript:alert(1)')$f$, pg_temp.U('A')))) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-long', 'media_feature', 'ZZ bad', _request_summary => repeat('x', 1001))$f$, pg_temp.U('A')))) = 'INVALID_INPUT',
  'unknown provider, unknown kind, a non-http learn-more link and an over-long summary are refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-agent-won', 'media_feature', 'ZZ agent won', _opportunity_stage => 'won')$f$, pg_temp.U('A')))) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-agent-approved', 'media_feature', 'ZZ agent approved', _opportunity_stage => 'approved')$f$, pg_temp.U('A')))) = 'FORBIDDEN',
  'an agent still cannot set an opportunity to won or approved');
SELECT pg_temp.keep('o2', pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-agent-q', 'media_feature', 'ZZ agent qualified', _opportunity_stage => 'qualified', _provider => 'manual', _opportunity_kind => 'podcast')$f$, pg_temp.U('A'))));
SELECT pg_temp.ok(pg_temp.got('o2') -> 'opportunity' ->> 'opportunity_stage' = 'qualified', 'an agent can record the new stage qualified');
SELECT pg_temp.keep('o2u', pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.fulfillment_update_authority_opportunity(%L, %L, _opportunity_stage => 'closed', _outlet => 'ZZ Podcast', _internal_notes => 'agent note', _source_link => 'https://zz-podcast.invalid/ep')$f$,
  pg_temp.U('A'), (pg_temp.got('o2') -> 'opportunity' ->> 'id')::uuid)));
SELECT pg_temp.ok(pg_temp.got('o2u') -> 'opportunity' ->> 'opportunity_stage' = 'closed' AND pg_temp.got('o2u') -> 'opportunity' ->> 'outlet' = 'ZZ Podcast', 'update accepts the new fields and the stage closed');
SELECT pg_temp.keep('o2c', pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_update_authority_opportunity(%L, %L, _outlet => '', _source_link => '')$f$,
  pg_temp.U('A'), (pg_temp.got('o2') -> 'opportunity' ->> 'id')::uuid)));
SELECT pg_temp.ok(pg_temp.got('o2c') -> 'opportunity' ->> 'outlet' IS NULL AND pg_temp.got('o2c') -> 'opportunity' ->> 'source_link' IS NULL, 'an empty string clears the outlet and the learn-more link');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.fulfillment_update_authority_opportunity(%L, %L, _opportunity_stage => 'won')$f$,
  pg_temp.U('A'), (pg_temp.got('o2') -> 'opportunity' ->> 'id')::uuid))) = 'FORBIDDEN', 'an agent cannot set an existing opportunity to won through update either');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_opportunities WHERE opportunity_stage IN ('proposed', 'approved', 'in_progress', 'won', 'lost', 'dismissed')) >= 0
  AND NOT EXISTS (SELECT 1 FROM public.authority_opportunities WHERE provider NOT IN ('featured', 'manual', 'review_mining', 'other')), 'every existing opportunity still satisfies the widened lists and carries a provider');
SELECT pg_temp.ok(pg_temp.code($c$INSERT INTO public.authority_opportunities (client_id, opportunity_type, title, record_key, opportunity_stage) VALUES ('0fc00000-0000-4000-8000-00000000000a', 'other', 'x', 'zz-p10-junk-stage', 'banana')$c$) <> 'OK',
  'a junk opportunity stage is still refused');

-- 3. Match, draft, request approval, the expert's page -------------------------------------------------------------------------------
SELECT pg_temp.signin('Ann', '0fc00000-0000-4000-8000-0000000000a2');
SELECT pg_temp.signin('Bob', '0fc00000-0000-4000-8000-0000000000a3');
SELECT pg_temp.signin('Bea', '0fc00000-0000-4000-8000-0000000000b1');
SELECT pg_temp.keep('unknown', to_jsonb(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_')));

SELECT pg_temp.keep('m1', pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Ann', 87, 'Ann has run 120 re-roofs; ZZ-WHY-VISIBLE'));
SELECT pg_temp.ok(pg_temp.err(pg_temp.got('m1')) IS NULL AND pg_temp.got('m1') ->> 'created' = 'true' AND pg_temp.got('m1') -> 'pitch' ->> 'stage' = 'matched'
  AND (pg_temp.got('m1') -> 'pitch' ->> 'match_score')::int = 87 AND pg_temp.got('m1') -> 'pitch' ->> 'expert_name' = 'ZZ Ann Pitch',
  'an agent proposes a match: a matched pitch is created with the score and the expert''s name');
SELECT pg_temp.ok(NOT (pg_temp.got('m1') -> 'pitch') ? 'approved_text_hash', 'the staff view never carries the stored hash itself');
SELECT pg_temp.keep('m1b', pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Ann', 90, NULL));
SELECT pg_temp.ok(pg_temp.got('m1b') ->> 'created' = 'false' AND pg_temp.pid('m1b') = pg_temp.pid('m1') AND (pg_temp.got('m1b') -> 'pitch' ->> 'match_score')::int = 90
  AND pg_temp.got('m1b') -> 'pitch' ->> 'match_rationale' LIKE '%ZZ-WHY-VISIBLE%', 'proposing the same match again updates it (one pitch per opportunity and expert) and keeps the rationale');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Ann', 101, 'x')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Ann', -1, 'x')) = 'INVALID_INPUT', 'a score outside 0 to 100 is refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'biz', 50, 'x')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Gus', 50, 'x')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Bea', 50, 'x')) = 'INVALID_INPUT',
  'the business, a former expert and another client''s expert cannot be matched');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('agent', 'A', (pg_temp.got('o2') -> 'opportunity' ->> 'id')::uuid, 'Ann', 50, 'x')) = 'INVALID_INPUT',
  'nobody can be matched to a closed opportunity');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('agent', 'A', gen_random_uuid(), 'Ann', 50, 'x')) = 'INVALID_INPUT', 'an unknown opportunity is refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.request('agent', 'A', pg_temp.pid('m1'))) = 'INVALID_INPUT', 'approval cannot be requested for a pitch that has no draft (matched, no skipping)');

SELECT pg_temp.keep('pl0', pg_temp.plist('Ann'));
SELECT pg_temp.ok((pg_temp.got('pl0') ->> 'ok')::boolean AND jsonb_array_length(pg_temp.got('pl0') -> 'pitches') = 1
  AND pg_temp.got('pl0') -> 'pitches' -> 0 ->> 'stage' = 'preparing' AND pg_temp.got('pl0') -> 'pitches' -> 0 -> 'draft_text' = 'null'::jsonb
  AND (pg_temp.got('pl0') ->> 'waiting_count')::int = 0, 'the expert sees a pitch being prepared ("preparing") without any draft text and no waiting count');

SELECT pg_temp.keep('d1', pg_temp.draft('agent', 'A', pg_temp.pid('m1'), 'Draft v1: re-roofs in New Hampshire winters.'));
SELECT pg_temp.ok(pg_temp.got('d1') -> 'pitch' ->> 'stage' = 'drafting' AND pg_temp.got('d1') ->> 'changed' = 'true' AND pg_temp.got('d1') -> 'pitch' ->> 'draft_last_edited_by' = 'agent',
  'saving a first draft moves matched to drafting');
SELECT pg_temp.ok(pg_temp.draft('agent', 'A', pg_temp.pid('m1'), 'Draft v1: re-roofs in New Hampshire winters.') ->> 'changed' = 'false', 'saving identical text again changes nothing');
SELECT pg_temp.ok(pg_temp.err(pg_temp.draft('agent', 'A', pg_temp.pid('m1'), '   ')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.draft('agent', 'A', pg_temp.pid('m1'), repeat('x', 10001))) = 'INVALID_INPUT',
  'empty text and text over 10,000 characters are refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.fulfillment_save_pitch_draft(%L, %L, 'x', '2001-01-01T00:00:00Z')$f$, pg_temp.U('A'), pg_temp.pid('m1')))) = 'CONFLICT',
  'a stale expected_updated_at is a CONFLICT');
SELECT pg_temp.keep('r1', pg_temp.request('agent', 'A', pg_temp.pid('m1')));
SELECT pg_temp.ok(pg_temp.got('r1') -> 'pitch' ->> 'stage' = 'awaiting_approval' AND pg_temp.got('r1') ->> 'changed' = 'true', 'drafting to awaiting_approval: approval requested');
SELECT pg_temp.ok(pg_temp.request('agent', 'A', pg_temp.pid('m1')) ->> 'changed' = 'false', 'asking again changes nothing');
SELECT pg_temp.keep('pl1', pg_temp.plist('Ann'));
SELECT pg_temp.ok(pg_temp.got('pl1') -> 'pitches' -> 0 ->> 'stage' = 'needs_approval' AND pg_temp.got('pl1') -> 'pitches' -> 0 ->> 'draft_text' LIKE 'Draft v1%'
  AND pg_temp.got('pl1') -> 'pitches' -> 0 ->> 'outlet' = 'ZZ Builders Review' AND pg_temp.got('pl1') -> 'pitches' -> 0 ->> 'kind' = 'media_query'
  AND pg_temp.got('pl1') -> 'pitches' -> 0 ->> 'match_rationale' LIKE '%ZZ-WHY-VISIBLE%' AND pg_temp.got('pl1') -> 'pitches' -> 0 ->> 'source_link' LIKE 'https://zz-outlet.invalid/%'
  AND pg_temp.got('pl1') -> 'pitches' -> 0 ->> 'request_summary' LIKE 'A reporter%' AND (pg_temp.got('pl1') ->> 'waiting_count')::int = 1,
  'the expert now sees it as needing approval, with the wording, outlet, kind, summary, rationale and link, and a waiting count of 1');
SELECT pg_temp.ok(pg_temp.got('pl1')::text NOT LIKE '%ZZINTERNAL%' AND NOT (pg_temp.got('pl1') -> 'pitches' -> 0) ? 'match_score' AND NOT (pg_temp.got('pl1') -> 'pitches' -> 0) ? 'internal_notes'
  AND pg_temp.got('pl1')::text NOT LIKE '%Fiona%' AND pg_temp.got('pl1')::text NOT LIKE '%approved_text_hash%' AND pg_temp.got('pl1')::text NOT LIKE '%match_score%',
  'the expert never sees internal notes, the match score, staff names or the stored hash');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.plist('Bob') -> 'pitches') = 0 AND jsonb_array_length(pg_temp.plist('Bea') -> 'pitches') = 0
  AND (pg_temp.plist('Bob') ->> 'waiting_count')::int = 0, 'another expert of the same client and an expert of another client see none of Ann''s pitches');
SELECT pg_temp.keep('prof1', pg_temp.svc(format('SELECT public.expert_portal_get_profile(%L, %L)', pg_temp.S('tokAnn'), pg_temp.S('sesAnn'))));
SELECT pg_temp.ok((pg_temp.got('prof1') -> 'profile' ->> 'waiting_count')::int = 1 AND pg_temp.got('prof1') -> 'profile' ? 'images' AND pg_temp.got('prof1') -> 'profile' ? 'permissions'
  AND pg_temp.got('prof1') -> 'profile' -> 'approvals' = '[]'::jsonb, 'the profile carries waiting_count and everything it carried before');
SELECT pg_temp.ok(pg_temp.plist('Ann') ->> 'ok' = 'true' AND pg_temp.svc(format('SELECT public.expert_portal_list_pitches(%L, NULL)', pg_temp.S('tokAnn'))) = '{"ok": false, "code": "unauthorized"}'::jsonb
  AND pg_temp.svc(format('SELECT public.expert_portal_list_pitches(%L, %L)', pg_temp.S('unknown'), pg_temp.S('sesAnn'))) = '{"ok": false, "code": "not_found"}'::jsonb
  AND pg_temp.svc(format('SELECT public.expert_portal_list_pitches(%L, %L)', pg_temp.S('tokAnn'), pg_temp.S('sesBob'))) = '{"ok": false, "code": "unauthorized"}'::jsonb,
  'listing needs a link AND a session: none, a made-up link, and another expert''s session are refused the usual way');

-- 4. The expert's own input and approval ---------------------------------------------------------------------------------------------
SELECT pg_temp.keep('in1', pg_temp.pinput('Ann', pg_temp.pid('m1'), '{"expert_input": "My own notes: I would add a line about attic insulation."}'));
SELECT pg_temp.ok((pg_temp.got('in1') ->> 'ok')::boolean AND pg_temp.got('in1') -> 'pitch' ->> 'expert_input' LIKE 'My own notes%' AND (pg_temp.pit(pg_temp.pid('m1'))).expert_input LIKE 'My own notes%',
  'the expert saves their own notes');
SELECT pg_temp.keep('in2', pg_temp.pinput('Ann', pg_temp.pid('m1'), '{"draft_text": "Draft v1 edited by Ann."}'));
SELECT pg_temp.ok((pg_temp.got('in2') ->> 'ok')::boolean AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'awaiting_approval' AND (pg_temp.pit(pg_temp.pid('m1'))).draft_text = 'Draft v1 edited by Ann.'
  AND (pg_temp.pit(pg_temp.pid('m1'))).draft_last_edited_by = 'expert', 'the expert edits the wording while it waits: it stays awaiting approval and is marked as edited by the expert');
SELECT pg_temp.ok(pg_temp.pinput('Ann', pg_temp.pid('m1'), '{"draft_text": ""}') = '{"ok": false, "code": "invalid", "fields": ["draft_text"]}'::jsonb
  AND pg_temp.pinput('Ann', pg_temp.pid('m1'), jsonb_build_object('expert_input', repeat('x', 10001))::text) = '{"ok": false, "code": "invalid", "fields": ["expert_input"]}'::jsonb
  AND pg_temp.pinput('Ann', pg_temp.pid('m1'), '{"match_score": 1}') = '{"ok": false, "code": "invalid", "fields": ["match_score"]}'::jsonb
  AND pg_temp.pinput('Ann', pg_temp.pid('m1'), '{}') = '{"ok": false, "code": "invalid", "fields": ["patch"]}'::jsonb,
  'empty wording, over-long notes, an unknown field (match_score) and an empty patch are refused by name');
SELECT pg_temp.ok(pg_temp.pinput('Bob', pg_temp.pid('m1'), '{"expert_input": "hijack"}') = '{"ok": false, "code": "not_found"}'::jsonb
  AND pg_temp.pinput('Bea', pg_temp.pid('m1'), '{"expert_input": "hijack"}') = '{"ok": false, "code": "not_found"}'::jsonb
  AND pg_temp.papprove('Bob', pg_temp.pid('m1'), 'Bob Pitch', 'Draft v1 edited by Ann.') = '{"ok": false, "code": "not_found"}'::jsonb
  AND pg_temp.pdecline('Bea', pg_temp.pid('m1'), 'no') = '{"ok": false, "code": "not_found"}'::jsonb
  AND pg_temp.papprove('Ann', gen_random_uuid(), 'Ann Pitch', 'x') = '{"ok": false, "code": "not_found"}'::jsonb
  AND (pg_temp.pit(pg_temp.pid('m1'))).expert_input LIKE 'My own notes%' AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'awaiting_approval',
  'another expert''s pitch id (same client, another client, or unknown) is the generic not_found for save, approve and decline, and changes nothing');
SELECT pg_temp.keep('d2', pg_temp.draft('agent', 'A', pg_temp.pid('m1'), 'Draft v2: the agent''s later wording.'));
SELECT pg_temp.ok(pg_temp.got('d2') -> 'pitch' ->> 'stage' = 'awaiting_approval' AND pg_temp.got('d2') -> 'pitch' ->> 'draft_last_edited_by' = 'agent',
  'a staff edit of the wording while awaiting keeps it awaiting');
SELECT pg_temp.ok(pg_temp.papprove('Ann', pg_temp.pid('m1'), 'Ann Pitch', 'Draft v1 edited by Ann.') = '{"ok": false, "code": "changed"}'::jsonb
  AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'awaiting_approval', 'approving text that is no longer the current wording is refused ("changed") and approves nothing');
SELECT pg_temp.ok(pg_temp.papprove('Ann', pg_temp.pid('m1'), 'A', 'Draft v2: the agent''s later wording.') = '{"ok": false, "code": "invalid", "fields": ["typed_name"]}'::jsonb
  AND pg_temp.papprove('Ann', pg_temp.pid('m1'), '   ', 'Draft v2: the agent''s later wording.') = '{"ok": false, "code": "invalid", "fields": ["typed_name"]}'::jsonb
  AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'awaiting_approval', 'a typed name is required (one letter and spaces are not enough)');
SELECT pg_temp.keep('ap1', pg_temp.papprove('Ann', pg_temp.pid('m1'), 'Ann Pitch', 'Draft v2: the agent''s later wording.'));
SELECT pg_temp.ok((pg_temp.got('ap1') ->> 'ok')::boolean AND pg_temp.got('ap1') -> 'pitch' ->> 'stage' = 'approved' AND (pg_temp.got('ap1') ->> 'waiting_count')::int = 0
  AND (pg_temp.pit(pg_temp.pid('m1'))).approved_via = 'expert_portal' AND (pg_temp.pit(pg_temp.pid('m1'))).approved_name = 'Ann Pitch' AND (pg_temp.pit(pg_temp.pid('m1'))).approved_by IS NULL
  AND (pg_temp.pit(pg_temp.pid('m1'))).approved_text_hash = encode(sha256(convert_to('Draft v2: the agent''s later wording.', 'UTF8')), 'hex')
  AND (pg_temp.pit(pg_temp.pid('m1'))).approved_at IS NOT NULL, 'the expert approves: stage approved, via expert_portal, with the typed name and the hash of exactly that wording');
SELECT pg_temp.ok((pg_temp.papprove('Ann', pg_temp.pid('m1'), 'Ann Pitch', 'Draft v2: the agent''s later wording.') ->> 'ok')::boolean AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'approved',
  'approving twice is harmless');
SELECT pg_temp.ok(pg_temp.pinput('Ann', pg_temp.pid('m1'), '{"draft_text": "Sneaky change after approving"}') = '{"ok": false, "code": "invalid", "fields": ["draft_text"]}'::jsonb
  AND pg_temp.pinput('Ann', pg_temp.pid('m1'), '{"expert_input": "late note"}') = '{"ok": false, "code": "invalid", "fields": ["expert_input"]}'::jsonb
  AND (pg_temp.pit(pg_temp.pid('m1'))).draft_text LIKE 'Draft v2%', 'after approving, the expert can no longer edit the wording or the notes through the page');
SELECT pg_temp.ok(pg_temp.err(pg_temp.submit('agent', 'A', pg_temp.pid('m1'), 'bogus')) = 'INVALID_INPUT', 'a submission channel outside featured, email, form, other is refused');

-- 5. Text change voids the approval; submission needs the matching hash ---------------------------------------------------------------
SELECT pg_temp.keep('d3', pg_temp.draft('agent', 'A', pg_temp.pid('m1'), 'Draft v3: changed after approval.'));
SELECT pg_temp.ok((pg_temp.got('d3') ->> 'approval_voided')::boolean AND pg_temp.got('d3') -> 'pitch' ->> 'stage' = 'awaiting_approval'
  AND (pg_temp.pit(pg_temp.pid('m1'))).approved_at IS NULL AND (pg_temp.pit(pg_temp.pid('m1'))).approved_text_hash IS NULL AND (pg_temp.pit(pg_temp.pid('m1'))).approved_name IS NULL
  AND (pg_temp.pit(pg_temp.pid('m1'))).approved_via IS NULL AND (pg_temp.pit(pg_temp.pid('m1'))).approved_by IS NULL,
  'changing the wording of an approved pitch voids the approval and returns it to awaiting approval, clearing every approval field');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_pitches' AND record_id = pg_temp.pid('m1') AND after ->> 'event' = 'approval voided: text changed' AND actor_kind = 'agent'),
  'the voiding is audited as "approval voided: text changed" by the agent');
SELECT pg_temp.ok(pg_temp.err(pg_temp.submit('agent', 'A', pg_temp.pid('m1'), 'email')) = 'APPROVAL_REQUIRED' AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'awaiting_approval',
  'after the change the pitch cannot be submitted: it needs the expert''s approval again');
SELECT pg_temp.ok((pg_temp.papprove('Ann', pg_temp.pid('m1'), 'Ann Pitch', 'Draft v3: changed after approval.') ->> 'ok')::boolean
  AND (pg_temp.pit(pg_temp.pid('m1'))).approved_text_hash = public.ff_pitch_hash('Draft v3: changed after approval.'), 'the expert approves the new wording');
SELECT pg_temp.ok(pg_temp.draft('admin', 'A', pg_temp.pid('m1'), 'Draft v3: changed after approval.') ->> 'changed' = 'false' AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'approved',
  'saving the same wording again does not void anything');

-- A direct write to the table cannot get around the rules (owner connection, no API role).
SELECT pg_temp.keep('tamper_stage', to_jsonb(pg_temp.code($c$UPDATE public.expert_pitches SET stage = 'selected' WHERE id = '$c$ || pg_temp.pid('m1') || $c$'$c$)));
SELECT pg_temp.ok(pg_temp.S('tamper_stage') <> 'OK' AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'approved', 'a direct update that skips a stage is refused by the table itself');
SELECT pg_temp.ok(pg_temp.code($c$UPDATE public.expert_pitches SET approved_name = 'Someone Else' WHERE id = '$c$ || pg_temp.pid('m1') || $c$'$c$) <> 'OK'
  AND pg_temp.code($c$UPDATE public.expert_pitches SET approved_text_hash = repeat('a', 64) WHERE id = '$c$ || pg_temp.pid('m1') || $c$'$c$) <> 'OK'
  AND (pg_temp.pit(pg_temp.pid('m1'))).approved_name = 'Ann Pitch', 'the approval fields cannot be edited on their own');
SELECT pg_temp.ok(pg_temp.code($c$UPDATE public.expert_pitches SET client_id = '0fc00000-0000-4000-8000-00000000000b' WHERE id = '$c$ || pg_temp.pid('m1') || $c$'$c$) <> 'OK'
  AND pg_temp.code($c$UPDATE public.expert_pitches SET entity_id = '0fc00000-0000-4000-8000-0000000000a3' WHERE id = '$c$ || pg_temp.pid('m1') || $c$'$c$) <> 'OK',
  'a pitch cannot be moved to another client or expert');
SELECT pg_temp.ok(pg_temp.code($c$INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, stage, approved_at, approved_via, approved_text_hash, approved_name, draft_text)
  VALUES ('0fc00000-0000-4000-8000-00000000000a', '$c$ || (pg_temp.got('o1') -> 'opportunity' ->> 'id') || $c$', '0fc00000-0000-4000-8000-0000000000a3', 'approved', now(), 'expert_portal', repeat('a', 64), 'X Y', 'text')$c$) <> 'OK',
  'a pitch cannot be inserted as already approved');
SELECT pg_temp.ok(pg_temp.code($c$INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id) VALUES ('0fc00000-0000-4000-8000-00000000000a', '$c$ || (pg_temp.got('o1') -> 'opportunity' ->> 'id') || $c$', '0fc00000-0000-4000-8000-0000000000a1')$c$) <> 'OK',
  'a pitch cannot be made for the business entity (experts only)');
SELECT pg_temp.ok(pg_temp.code($c$INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id) VALUES ('0fc00000-0000-4000-8000-00000000000b', '$c$ || (pg_temp.got('o1') -> 'opportunity' ->> 'id') || $c$', '0fc00000-0000-4000-8000-0000000000b1')$c$) <> 'OK',
  'a pitch cannot join client B''s expert to client A''s opportunity (tenant foreign key)');
SELECT pg_temp.ok(pg_temp.code($c$INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score) VALUES ('0fc00000-0000-4000-8000-00000000000a', '$c$ || (pg_temp.got('o1') -> 'opportunity' ->> 'id') || $c$', '0fc00000-0000-4000-8000-0000000000a3', 150)$c$) <> 'OK',
  'a match score of 150 is refused by the table');
-- Every illegal stage pair is refused by the table itself, from every stage.
DO $$
DECLARE s text; t text; p uuid; bad integer := 0; tried integer := 0; r text; k integer := 0;
BEGIN
  FOREACH s IN ARRAY ARRAY['matched', 'drafting', 'awaiting_approval', 'approved', 'submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn'] LOOP
    k := k + 1;
    p := pg_temp.make(s, 'ill' || k);
    FOREACH t IN ARRAY ARRAY['matched', 'drafting', 'awaiting_approval', 'approved', 'submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn'] LOOP
      IF t <> s AND NOT public.ff_pitch_stage_allowed(s, t) THEN
        tried := tried + 1;
        r := pg_temp.code(format('UPDATE public.expert_pitches SET stage = %L WHERE id = %L', t, p));
        IF r = 'OK' THEN bad := bad + 1; RAISE NOTICE 'illegal pair accepted: % -> %', s, t; END IF;
      END IF;
    END LOOP;
    IF (SELECT stage FROM public.expert_pitches WHERE id = p) <> s THEN bad := bad + 1; END IF;
  END LOOP;
  PERFORM pg_temp.keep('illegal_pairs', jsonb_build_object('tried', tried, 'accepted', bad));
END $$;
SELECT pg_temp.ok((pg_temp.got('illegal_pairs') ->> 'tried')::int = 76 AND (pg_temp.got('illegal_pairs') ->> 'accepted')::int = 0,
  'all 76 illegal stage pairs, tried from a pitch in each of the ten stages, are refused by the table and leave the stage unchanged');

-- 6. Submission, outcome, publication ------------------------------------------------------------------------------------------------
SELECT pg_temp.keep('s1', pg_temp.submit('agent', 'A', pg_temp.pid('m1'), 'featured'));
SELECT pg_temp.ok(pg_temp.got('s1') -> 'pitch' ->> 'stage' = 'submitted' AND pg_temp.got('s1') -> 'pitch' ->> 'submitted_by_kind' = 'agent' AND pg_temp.got('s1') -> 'pitch' ->> 'submission_channel' = 'featured'
  AND pg_temp.got('s1') -> 'pitch' ->> 'provider_submission_id' LIKE 'SUB-%' AND pg_temp.got('s1') -> 'pitch' ->> 'submitted_at' IS NOT NULL AND (pg_temp.got('s1') -> 'pitch' ->> 'approval_valid')::boolean,
  'an agent records the submission of an approved pitch: submitted, with kind, channel, provider id and time');
SELECT pg_temp.ok(pg_temp.submit('agent', 'A', pg_temp.pid('m1'), 'featured') ->> 'changed' = 'false', 'recording the submission again changes nothing');
SELECT pg_temp.ok(pg_temp.err(pg_temp.draft('agent', 'A', pg_temp.pid('m1'), 'Edit after submitting')) = 'INVALID_INPUT'
  AND pg_temp.code($c$UPDATE public.expert_pitches SET draft_text = 'direct edit' WHERE id = '$c$ || pg_temp.pid('m1') || $c$'$c$) <> 'OK'
  AND (pg_temp.pit(pg_temp.pid('m1'))).draft_text LIKE 'Draft v3%', 'once submitted the wording is frozen, through the function and directly');
SELECT pg_temp.ok(pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'published', 'https://zz-p10.invalid/story')) = 'INVALID_INPUT' AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'submitted',
  'a submitted pitch cannot jump to published (selected comes first)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'maybe')) = 'INVALID_INPUT', 'an unknown outcome is refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.withdraw('admin', 'A', pg_temp.pid('m1'))) = 'INVALID_INPUT', 'a submitted pitch cannot be withdrawn');
SELECT pg_temp.ok(pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'selected') -> 'pitch' ->> 'stage' = 'selected' AND (pg_temp.pit(pg_temp.pid('m1'))).outcome_recorded_at IS NOT NULL,
  'submitted to selected');
SELECT pg_temp.ok(pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'published')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'published', 'not a url')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'published', 'javascript:alert(1)')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'published', 'https://zz-p10.invalid/story', 'press_release')) = 'INVALID_INPUT'
  AND (pg_temp.pit(pg_temp.pid('m1'))).stage = 'selected' AND (SELECT count(*) FROM public.media_features WHERE client_id = pg_temp.U('A') AND pitch_id = pg_temp.pid('m1')) = 0,
  'publishing needs a real http(s) address and a coverage type of expert_quote or earned_editorial; refusals create nothing');
SELECT pg_temp.keep('pub1', pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'published', 'https://ZZ-P10.invalid/Story/Roofs'));
SELECT pg_temp.ok(pg_temp.got('pub1') -> 'pitch' ->> 'stage' = 'published' AND pg_temp.got('pub1') -> 'media_feature' ->> 'feature_url' = public.normalize_page_url('https://zz-p10.invalid/Story/Roofs')
  AND pg_temp.got('pub1') -> 'media_feature' ->> 'verification_status' = 'provider_reported' AND pg_temp.got('pub1') -> 'media_feature' ->> 'coverage_type' = 'expert_quote'
  AND pg_temp.got('pub1') -> 'media_feature' ->> 'data_source' = 'featured' AND pg_temp.got('pub1') -> 'media_feature' ->> 'entity_id' = pg_temp.U('Ann')::text
  AND pg_temp.got('pub1') -> 'media_feature' ->> 'pitch_id' = pg_temp.pid('m1')::text AND pg_temp.got('pub1') -> 'media_feature' ->> 'publication' = 'ZZ Builders Review',
  'publishing creates a media feature: outlet as publication, the placement address, expert, coverage expert_quote, data source = the provider, and "provider_reported" when an agent records it');
SELECT pg_temp.ok((pg_temp.pit(pg_temp.pid('m1'))).media_feature_id = (pg_temp.got('pub1') -> 'media_feature' ->> 'id')::uuid AND (pg_temp.pit(pg_temp.pid('m1'))).placement_url = pg_temp.got('pub1') -> 'media_feature' ->> 'feature_url'
  AND (SELECT opportunity_stage FROM public.authority_opportunities WHERE id = (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid) = 'won',
  'the pitch points at the media feature and the opportunity moves to won');
SELECT pg_temp.ok(pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'published', 'https://zz-p10.invalid/Story/Roofs') ->> 'changed' = 'false'
  AND pg_temp.outcome('agent', 'A', pg_temp.pid('m1'), 'published', 'https://zz-p10.invalid/other-address') ->> 'changed' = 'false'
  AND (SELECT count(*) FROM public.media_features WHERE client_id = pg_temp.U('A') AND pitch_id = pg_temp.pid('m1')) = 1
  AND (SELECT count(*) FROM public.media_features WHERE client_id = pg_temp.U('A') AND publication = 'ZZ Builders Review') = 1,
  'recording published again (even with another address) is idempotent: exactly one media feature');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.media_features WHERE client_id = pg_temp.U('A') AND pitch_id IS NOT NULL AND verification_status = 'verified'), 'a placement is never "verified" by being recorded');
SELECT pg_temp.keep('plp', pg_temp.plist('Ann'));
SELECT pg_temp.ok((SELECT x ->> 'stage' = 'published' AND x ->> 'placement_url' LIKE 'https://zz-p10.invalid/%' AND x ->> 'approved_name' = 'Ann Pitch'
    FROM jsonb_array_elements(pg_temp.got('plp') -> 'pitches') x WHERE x ->> 'id' = pg_temp.pid('m1')::text), 'the expert sees the published pitch with a link to the placement and their own typed name');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.fulfillment_set_verification(%L, 'media_feature', %L, 'verified')$f$, pg_temp.U('A'), (pg_temp.got('pub1') -> 'media_feature' ->> 'id')::uuid))) IS NOT NULL
  AND (pg_temp.as_(pg_temp.U('fmmA'), format($f$SELECT public.fulfillment_set_verification(%L, 'media_feature', %L, 'verified')$f$, pg_temp.U('A'), (pg_temp.got('pub1') -> 'media_feature' ->> 'id')::uuid)) ->> 'err') IS NULL,
  'an agent cannot verify the placement, a person can (with the existing control)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('fmmA'), format($f$SELECT public.fulfillment_set_verification(%L, 'expert_pitch', %L, 'verified')$f$, pg_temp.U('A'), pg_temp.pid('m1')))) IS NOT NULL,
  'a pitch itself is not verifiable (history only)');

-- A person records a placement: needs_review. A verified feature already at that address is linked, not duplicated or demoted.
SELECT pg_temp.keep('mB', pg_temp.propose('fmmA', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Bob', 55, 'Bob knows gutters'));
SELECT pg_temp.draft('fmmA', 'A', pg_temp.pid('mB'), 'Bob''s pitch text');
SELECT pg_temp.request('fmmA', 'A', pg_temp.pid('mB'));
SELECT pg_temp.papprove('Bob', pg_temp.pid('mB'), 'Bob Pitch', 'Bob''s pitch text');
SELECT pg_temp.submit('fmmA', 'A', pg_temp.pid('mB'), 'email');
SELECT pg_temp.outcome('fmmA', 'A', pg_temp.pid('mB'), 'selected');
INSERT INTO public.media_features (client_id, entity_id, publication, feature_url, coverage_type, verification_status, verified_by, last_verified_at, record_key)
  VALUES ('0fc00000-0000-4000-8000-00000000000a', '0fc00000-0000-4000-8000-0000000000a3', 'Existing publication', 'https://zz-p10.invalid/bob-story', 'feature', 'verified', '0fc00000-0000-4000-8000-000000000001', now(), 'zz-p10-existing-feature');
SELECT pg_temp.keep('pubB', pg_temp.outcome('agent', 'A', pg_temp.pid('mB'), 'published', 'https://zz-p10.invalid/bob-story', 'earned_editorial'));
SELECT pg_temp.ok(pg_temp.got('pubB') -> 'media_feature' ->> 'record_key' = 'zz-p10-existing-feature' AND pg_temp.got('pubB') -> 'media_feature' ->> 'pitch_id' = pg_temp.pid('mB')::text
  AND pg_temp.got('pubB') -> 'media_feature' ->> 'verification_status' = 'verified' AND pg_temp.got('pubB') -> 'media_feature' ->> 'publication' = 'Existing publication'
  AND (SELECT count(*) FROM public.media_features WHERE client_id = pg_temp.U('A') AND feature_url = public.normalize_page_url('https://zz-p10.invalid/bob-story')) = 1,
  'a verified media feature already at that address is linked to the pitch, not duplicated, and an agent linking it does not demote it');
SELECT pg_temp.keep('mC1', pg_temp.propose('fmmA', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Fay', 40, 'Fay does flashing'));
SELECT pg_temp.draft('fmmA', 'A', pg_temp.pid('mC1'), 'Fay''s pitch'); SELECT pg_temp.request('fmmA', 'A', pg_temp.pid('mC1'));
SELECT pg_temp.ok(pg_temp.pid('mC1') IS NOT NULL, 'a third pitch for the same opportunity is allowed for another expert');
-- Another pitch trying to claim a feature already tied to a pitch is a CONFLICT
SELECT pg_temp.keep('mDup', to_jsonb(pg_temp.make('selected', 'dup1', 'Ann')));
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.fulfillment_record_pitch_outcome(%L, %L, 'published', 'https://zz-p10.invalid/Story/Roofs')$f$, pg_temp.U('A'), (pg_temp.got('mDup') #>> '{}')::uuid))) = 'CONFLICT',
  'a placement already recorded for another pitch of the same expert cannot be claimed by this one (CONFLICT)');
SELECT pg_temp.keep('pubStaff', pg_temp.outcome('admin', 'A', (pg_temp.got('mDup') #>> '{}')::uuid, 'published', 'https://zz-p10.invalid/by-staff'));
SELECT pg_temp.ok(pg_temp.got('pubStaff') -> 'media_feature' ->> 'verification_status' = 'needs_review' AND pg_temp.got('pubStaff') -> 'media_feature' ->> 'data_source' = 'manual',
  'a person recording a placement saves it as needs_review (never verified), with the opportunity''s provider as data source');
INSERT INTO public.backlinks (id, client_id, linking_url, destination_url, referring_domain)
  VALUES ('0fc00000-0000-4000-8000-0000000000d1', '0fc00000-0000-4000-8000-00000000000a', 'https://zz-p10.invalid/by-staff', 'https://zz-p10a.invalid/', 'zz-p10.invalid');
INSERT INTO public.backlinks (id, client_id, linking_url, destination_url, referring_domain)
  VALUES ('0fc00000-0000-4000-8000-0000000000d2', '0fc00000-0000-4000-8000-00000000000b', 'https://zz-p10.invalid/b-link', 'https://zz-p10b.invalid/', 'zz-p10.invalid');
UPDATE public.media_features SET backlink_id = '0fc00000-0000-4000-8000-0000000000d1' WHERE id = (pg_temp.got('pubStaff') -> 'media_feature' ->> 'id')::uuid;
SELECT pg_temp.ok((SELECT backlink_id FROM public.media_features WHERE id = (pg_temp.got('pubStaff') -> 'media_feature' ->> 'id')::uuid) = '0fc00000-0000-4000-8000-0000000000d1'
  AND pg_temp.code($c$UPDATE public.media_features SET backlink_id = '0fc00000-0000-4000-8000-0000000000d2' WHERE id = '$c$ || (pg_temp.got('pubStaff') -> 'media_feature' ->> 'id') || $c$'$c$) <> 'OK',
  'a media feature can point at a backlink of the same client; another client''s backlink is refused');

-- 7. Declines, expiry, withdrawal -----------------------------------------------------------------------------------------------------
SELECT pg_temp.keep('o3', pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_upsert_authority_opportunity(%L, 'zz-p10-opp-overdue', 'media_feature', 'ZZ Overdue podcast query',
  _opportunity_kind => 'podcast', _outlet => 'ZZ Podcast Hour', _opportunity_deadline => (CURRENT_DATE - 2), _request_summary => 'A podcast host wants a guest.')$f$, pg_temp.U('A'))));
SELECT pg_temp.keep('m3', pg_temp.propose('agent', 'A', (pg_temp.got('o3') -> 'opportunity' ->> 'id')::uuid, 'Ann', 70, 'Fits'));
SELECT pg_temp.draft('agent', 'A', pg_temp.pid('m3'), 'Podcast draft'); SELECT pg_temp.request('agent', 'A', pg_temp.pid('m3'));
SELECT pg_temp.keep('pipe_od', pg_temp.pipeline('agent', 'A', '{"only_overdue": true}'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('pipe_od') -> 'opportunities') = 1
  AND (pg_temp.got('pipe_od') -> 'opportunities' -> 0 -> 'pitches' -> 0 ->> 'is_overdue')::boolean AND (pg_temp.got('pipe_od') -> 'opportunities' -> 0 -> 'pitches' -> 0 ->> 'days_until_deadline')::int = -2
  AND pg_temp.got('pipe_od') -> 'opportunities' -> 0 -> 'pitches' -> 0 ->> 'stage' = 'awaiting_approval', 'an unsubmitted pitch past its deadline reads as overdue and its stage is NOT changed (no scheduler)');
SELECT pg_temp.ok(pg_temp.got('pipe_od') -> 'opportunities' -> 0 ->> 'internal_notes' IS NULL AND (SELECT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.pipeline('agent', 'A') -> 'opportunities') x WHERE x ->> 'internal_notes' LIKE 'ZZINTERNAL%')) IS FALSE,
  'staff and agents see internal notes in the pipeline (the expert never does)');
SELECT pg_temp.ok(pg_temp.pdecline('Ann', pg_temp.pid('m3'), 'I am travelling that week.') ->> 'ok' = 'true'
  AND (pg_temp.pit(pg_temp.pid('m3'))).stage = 'declined' AND (pg_temp.pit(pg_temp.pid('m3'))).declined_by = 'expert' AND (pg_temp.pit(pg_temp.pid('m3'))).decline_reason = 'I am travelling that week.'
  AND (pg_temp.pit(pg_temp.pid('m3'))).declined_at IS NOT NULL, 'the expert declines with a reason: declined by the expert');
SELECT pg_temp.ok(pg_temp.pdecline('Ann', pg_temp.pid('m3'), 'again') ->> 'ok' = 'true' AND (pg_temp.pit(pg_temp.pid('m3'))).decline_reason = 'I am travelling that week.', 'declining twice changes nothing');
SELECT pg_temp.ok(pg_temp.err(pg_temp.submit('agent', 'A', pg_temp.pid('m3'), 'email')) = 'APPROVAL_REQUIRED', 'a declined pitch cannot be submitted');
SELECT pg_temp.ok(pg_temp.papprove('Ann', pg_temp.pid('m3'), 'Ann Pitch', 'Podcast draft') = '{"ok": false, "code": "invalid", "fields": ["pitch"]}'::jsonb, 'a declined pitch cannot be approved afterwards');
SELECT pg_temp.keep('mD', to_jsonb(pg_temp.make('awaiting_approval', 'declopt', 'Ann')));
SELECT pg_temp.ok(pg_temp.pdecline('Ann', (pg_temp.got('mD') #>> '{}')::uuid, NULL) ->> 'ok' = 'true' AND (pg_temp.pit((pg_temp.got('mD') #>> '{}')::uuid)).decline_reason IS NULL,
  'the reason for declining is optional');
SELECT pg_temp.ok(pg_temp.pdecline('Ann', pg_temp.make('drafting', 'declonprep'), 'x') = '{"ok": false, "code": "invalid", "fields": ["pitch"]}'::jsonb
  AND pg_temp.papprove('Ann', pg_temp.make('drafting', 'apponprep'), 'Ann Pitch', 'Text for apponprep') = '{"ok": false, "code": "invalid", "fields": ["pitch"]}'::jsonb,
  'the expert can neither approve nor decline a pitch that is still being prepared');
SELECT pg_temp.keep('outd', pg_temp.outcome('agent', 'A', pg_temp.make('submitted', 'outlet-no'), 'declined'));
SELECT pg_temp.ok(pg_temp.got('outd') -> 'pitch' ->> 'stage' = 'declined' AND pg_temp.got('outd') -> 'pitch' ->> 'declined_by' = 'outlet', 'the outlet declining a submitted pitch is recorded as declined by the outlet');
SELECT pg_temp.ok(pg_temp.outcome('agent', 'A', pg_temp.make('submitted', 'lapse'), 'expired') -> 'pitch' ->> 'stage' = 'expired', 'a submitted pitch can expire');
SELECT pg_temp.ok(pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.make('approved', 'early-sel'), 'selected')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.make('awaiting_approval', 'early-exp'), 'expired')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.outcome('agent', 'A', pg_temp.make('drafting', 'early-dec'), 'declined')) = 'INVALID_INPUT',
  'outcomes cannot be recorded before the pitch is submitted');
SELECT pg_temp.ok(pg_temp.err(pg_temp.withdraw('agent', 'A', pg_temp.make('drafting', 'wd1'))) = 'FORBIDDEN', 'an agent cannot withdraw a pitch');
SELECT pg_temp.keep('wdp', to_jsonb(pg_temp.make('awaiting_approval', 'wd2', 'Fay')));
SELECT pg_temp.ok(pg_temp.withdraw('fmmA', 'A', (pg_temp.got('wdp') #>> '{}')::uuid) -> 'pitch' ->> 'stage' = 'withdrawn' AND (pg_temp.pit((pg_temp.got('wdp') #>> '{}')::uuid)).withdrawn_reason = 'not needed',
  'an FMM withdraws a pitch before submission, with a reason');
SELECT pg_temp.ok(pg_temp.withdraw('fmmA', 'A', (pg_temp.got('wdp') #>> '{}')::uuid) ->> 'changed' = 'false', 'withdrawing twice changes nothing');
SELECT pg_temp.ok(pg_temp.err(pg_temp.draft('admin', 'A', (pg_temp.got('wdp') #>> '{}')::uuid, 'after withdrawal')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.request('admin', 'A', (pg_temp.got('wdp') #>> '{}')::uuid)) = 'INVALID_INPUT', 'a withdrawn pitch is finished');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.ff_portal_pitches(pg_temp.U('A'), pg_temp.U('Fay'))) x WHERE x ->> 'id' = pg_temp.got('wdp') #>> '{}')
  AND jsonb_array_length(public.ff_portal_pitches(pg_temp.U('A'), pg_temp.U('Fay'))) >= 1, 'a withdrawn pitch is hidden from the expert (their other pitches still show)');
SELECT pg_temp.keep('wd3', pg_temp.withdraw('admin', 'A', pg_temp.make('approved', 'wd3')));
SELECT pg_temp.ok(pg_temp.got('wd3') -> 'pitch' ->> 'stage' = 'withdrawn' AND (pg_temp.got('wd3') -> 'pitch' ->> 'approved_at') IS NOT NULL,
  'an approved pitch can be withdrawn before it is submitted (the approval stays on record)');

-- 8. Standing permission: the only way staff approve, people only -------------------------------------------------------------------
SELECT pg_temp.keep('mCat', pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Cat', 60, 'Cat'));
SELECT pg_temp.draft('agent', 'A', pg_temp.pid('mCat'), 'Cat''s quote'); SELECT pg_temp.request('agent', 'A', pg_temp.pid('mCat'));
SELECT pg_temp.ok(pg_temp.err(pg_temp.permapprove('agent', 'A', pg_temp.pid('mCat'))) = 'FORBIDDEN', 'an agent can never approve under a standing permission');
SELECT pg_temp.ok(pg_temp.err(pg_temp.permapprove('admin', 'A', pg_temp.pid('mCat'))) = 'APPROVAL_REQUIRED' AND (pg_temp.pit(pg_temp.pid('mCat'))).stage = 'awaiting_approval',
  'without a recorded standing permission even an admin cannot approve for the expert');
SELECT pg_temp.keep('permCat', pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_record_expert_permission(%L, %L, 'quote_without_per_pitch_approval', 'signed_form', 'ZZ standing permission')$f$, pg_temp.U('A'), pg_temp.U('Cat'))));
SELECT pg_temp.ok(pg_temp.err(pg_temp.permapprove('agent', 'A', pg_temp.pid('mCat'))) = 'FORBIDDEN' AND (pg_temp.pit(pg_temp.pid('mCat'))).stage = 'awaiting_approval',
  'an agent still cannot approve even when the permission is active');
SELECT pg_temp.ok(pg_temp.err(pg_temp.permapprove('fmmB', 'A', pg_temp.pid('mCat'))) = 'FORBIDDEN' AND pg_temp.err(pg_temp.permapprove('clientuser', 'A', pg_temp.pid('mCat'))) IS NOT NULL
  AND pg_temp.err(pg_temp.permapprove('designer', 'A', pg_temp.pid('mCat'))) IS NOT NULL AND (pg_temp.pit(pg_temp.pid('mCat'))).stage = 'awaiting_approval',
  'an FMM of another client, a client user and a web designer cannot approve either');
SELECT pg_temp.ok(pg_temp.as_anon(format('SELECT public.fulfillment_approve_pitch_under_permission(%L, %L)', pg_temp.U('A'), pg_temp.pid('mCat'))) ->> 'err' = 'SQL42501', 'anon cannot call the approval function at all');
SELECT pg_temp.keep('apCat', pg_temp.permapprove('fmmA', 'A', pg_temp.pid('mCat')));
SELECT pg_temp.ok(pg_temp.got('apCat') -> 'pitch' ->> 'stage' = 'approved' AND pg_temp.got('apCat') -> 'pitch' ->> 'approved_via' = 'standing_permission'
  AND (pg_temp.pit(pg_temp.pid('mCat'))).approved_by = pg_temp.U('fmmA') AND (pg_temp.pit(pg_temp.pid('mCat'))).approval_permission_id = (pg_temp.got('permCat') -> 'permission' ->> 'id')::uuid
  AND (pg_temp.pit(pg_temp.pid('mCat'))).approved_name IS NULL AND (pg_temp.got('apCat') -> 'pitch' ->> 'approval_valid')::boolean
  AND pg_temp.got('apCat') -> 'pitch' ->> 'approved_by_name' = 'Fiona FMM-A', 'an FMM approves under the active permission: via standing_permission, by that person, naming the permission');
SELECT pg_temp.ok(pg_temp.permapprove('fmmA', 'A', pg_temp.pid('mCat')) ->> 'changed' = 'false', 'approving again under the permission changes nothing');
SELECT pg_temp.ok(pg_temp.submit('agent', 'A', pg_temp.pid('mCat'), 'form') -> 'pitch' ->> 'stage' = 'submitted', 'an agent can submit a pitch approved under an active standing permission');
-- An expired permission
SELECT pg_temp.keep('mDee', pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Dee', 60, 'Dee'));
SELECT pg_temp.draft('agent', 'A', pg_temp.pid('mDee'), 'Dee''s quote'); SELECT pg_temp.request('agent', 'A', pg_temp.pid('mDee'));
SELECT pg_temp.keep('permDee', pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_record_expert_permission(%L, %L, 'quote_without_per_pitch_approval', 'email', NULL, (CURRENT_DATE - 30), (CURRENT_DATE - 1))$f$, pg_temp.U('A'), pg_temp.U('Dee'))));
SELECT pg_temp.ok(pg_temp.err(pg_temp.permapprove('admin', 'A', pg_temp.pid('mDee'))) = 'APPROVAL_REQUIRED' AND (pg_temp.pit(pg_temp.pid('mDee'))).stage = 'awaiting_approval',
  'an expired standing permission does not allow approval');
-- A permission of another type does not count
SELECT pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_record_expert_permission(%L, %L, 'name_and_likeness', 'email')$f$, pg_temp.U('A'), pg_temp.U('Dee')));
SELECT pg_temp.ok(pg_temp.err(pg_temp.permapprove('admin', 'A', pg_temp.pid('mDee'))) = 'APPROVAL_REQUIRED', 'only quote_without_per_pitch_approval counts (name and likeness is not enough)');
-- A revoked permission
SELECT pg_temp.keep('mEli', pg_temp.propose('agent', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Eli', 60, 'Eli'));
SELECT pg_temp.draft('agent', 'A', pg_temp.pid('mEli'), 'Eli''s quote'); SELECT pg_temp.request('agent', 'A', pg_temp.pid('mEli'));
SELECT pg_temp.keep('permEli', pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_record_expert_permission(%L, %L, 'quote_without_per_pitch_approval', 'signed_form')$f$, pg_temp.U('A'), pg_temp.U('Eli'))));
SELECT pg_temp.permapprove('fmmA', 'A', pg_temp.pid('mEli'));
SELECT pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_revoke_expert_permission(%L, %L, 'withdrawn by the expert')$f$, pg_temp.U('A'), (pg_temp.got('permEli') -> 'permission' ->> 'id')::uuid));
SELECT pg_temp.keep('subEli', pg_temp.submit('agent', 'A', pg_temp.pid('mEli'), 'email'));
SELECT pg_temp.ok(pg_temp.err(pg_temp.got('subEli')) = 'APPROVAL_REQUIRED' AND (pg_temp.pit(pg_temp.pid('mEli'))).stage = 'approved',
  'a revoked permission blocks the submission of a pitch approved under it');
SELECT pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_record_expert_permission(%L, %L, 'quote_without_per_pitch_approval', 'signed_form')$f$, pg_temp.U('A'), pg_temp.U('Eli')));
SELECT pg_temp.ok(pg_temp.submit('agent', 'A', pg_temp.pid('mEli'), 'email') -> 'pitch' ->> 'stage' = 'submitted', 'granting the permission again lets the submission through');
-- A permission that ends before submission
SELECT pg_temp.keep('mEli2', to_jsonb(pg_temp.make('awaiting_approval', 'permexp', 'Fay')));
SELECT pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.fulfillment_record_expert_permission(%L, %L, 'quote_without_per_pitch_approval', 'signed_form')$f$, pg_temp.U('A'), pg_temp.U('Fay')));
SELECT pg_temp.permapprove('admin', 'A', (pg_temp.got('mEli2') #>> '{}')::uuid);
UPDATE public.expert_permissions SET granted_on = CURRENT_DATE - 30, expires_on = CURRENT_DATE - 1 WHERE entity_id = pg_temp.U('Fay') AND permission_type = 'quote_without_per_pitch_approval';
SELECT pg_temp.ok(pg_temp.err(pg_temp.submit('agent', 'A', (pg_temp.got('mEli2') #>> '{}')::uuid, 'email')) = 'APPROVAL_REQUIRED', 'a permission that expires before submission blocks the submission');

-- Agents cannot approve by ANY path
SELECT pg_temp.ok(pg_temp.code($c$SELECT public.ff_pitch_apply('0fc00000-0000-4000-8000-00000000000a', '$c$ || pg_temp.make('awaiting_approval', 'agent-app') || $c$', 'approve_expert', 'agent', '{"typed_name":"Agent Smith","shown_text":"Text for agent-app"}')$c$) = 'FORBIDDEN'
  AND pg_temp.code($c$SELECT public.ff_pitch_apply('0fc00000-0000-4000-8000-00000000000a', '$c$ || pg_temp.make('awaiting_approval', 'agent-app2') || $c$', 'approve_permission', 'agent', '{}')$c$) = 'FORBIDDEN'
  AND pg_temp.code($c$SELECT public.ff_pitch_apply('0fc00000-0000-4000-8000-00000000000a', '$c$ || pg_temp.make('awaiting_approval', 'agent-app3') || $c$', 'decline_expert', 'agent', '{}')$c$) = 'FORBIDDEN'
  AND pg_temp.code($c$SELECT public.ff_pitch_apply('0fc00000-0000-4000-8000-00000000000a', '$c$ || pg_temp.make('awaiting_approval', 'agent-app4') || $c$', 'save_input', 'agent', '{"expert_input":"x"}')$c$) = 'FORBIDDEN'
  AND pg_temp.code($c$SELECT public.ff_pitch_apply('0fc00000-0000-4000-8000-00000000000a', '$c$ || pg_temp.make('drafting', 'agent-wd') || $c$', 'withdraw', 'agent', '{}')$c$) = 'FORBIDDEN',
  'the internal engine refuses approve, standing-permission approve, decline, the expert''s notes and withdraw for an agent (a second line of defence)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$SELECT public.ff_pitch_apply(%L, %L, 'approve_expert', 'expert', '{}')$f$, pg_temp.U('A'), pg_temp.pid('mDee')))) = 'SQL42501'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format($f$SELECT public.ff_pitch_apply(%L, %L, 'approve_expert', 'expert', '{}')$f$, pg_temp.U('A'), pg_temp.pid('mDee')))) = 'SQL42501'
  AND pg_temp.err(pg_temp.svc(format($f$SELECT public.ff_pitch_apply(%L, %L, 'approve_expert', 'expert', '{}')$f$, pg_temp.U('A'), pg_temp.pid('mDee')))) = 'SQL42501',
  'no API role (agent, admin or service_role) can call the engine directly');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$SELECT to_jsonb(count(*)) FROM (SELECT 1 FROM public.expert_pitches WHERE false) x$f$))) IS NULL
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format($f$WITH u AS (UPDATE public.expert_pitches SET stage = 'approved' WHERE id = %L RETURNING 1) SELECT to_jsonb(count(*)) FROM u$f$, pg_temp.pid('mDee')))) = 'SQL42501'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format($f$WITH u AS (UPDATE public.expert_pitches SET stage = 'approved' WHERE id = %L RETURNING 1) SELECT to_jsonb(count(*)) FROM u$f$, pg_temp.pid('mDee')))) = 'SQL42501',
  'neither an agent nor an admin can write the table directly');
SELECT pg_temp.ok(pg_temp.code($c$UPDATE public.expert_pitches SET stage = 'approved', approved_at = now(), approved_via = 'expert_portal', approved_name = 'Forged Name', approved_text_hash = public.ff_pitch_hash(draft_text) WHERE id = '$c$ || pg_temp.pid('mDee') || $c$'$c$) <> 'OK'
  AND pg_temp.code($c$UPDATE public.expert_pitches SET stage = 'approved', approved_at = now(), approved_via = 'standing_permission', approved_text_hash = public.ff_pitch_hash(draft_text), approval_permission_id = '$c$ || (pg_temp.got('permDee') -> 'permission' ->> 'id') || $c$' WHERE id = '$c$ || pg_temp.pid('mDee') || $c$'$c$) <> 'OK'
  AND (pg_temp.pit(pg_temp.pid('mDee'))).stage = 'awaiting_approval',
  'even a direct write cannot make a pitch approved without the expert''s own approval or a person under an active permission');

-- 9. Isolation and gating --------------------------------------------------------------------------------------------------------------
SELECT pg_temp.ok(pg_temp.err(pg_temp.pipeline('fmmB', 'A')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.pipeline('clientuser', 'B')) IS NOT NULL AND pg_temp.err(pg_temp.pipeline('designer', 'B')) IS NOT NULL,
  'an FMM of another client, a client user and a web designer cannot read the pipeline');
SELECT pg_temp.ok(pg_temp.err(pg_temp.draft('fmmB', 'A', pg_temp.pid('m1'), 'x')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.request('fmmB', 'A', pg_temp.pid('m1'))) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.submit('fmmB', 'A', pg_temp.pid('m1'), 'email')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.outcome('fmmB', 'A', pg_temp.pid('m1'), 'selected')) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.withdraw('fmmB', 'A', pg_temp.pid('m1'))) = 'FORBIDDEN' AND pg_temp.err(pg_temp.propose('fmmB', 'A', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'Ann', 1, 'x')) = 'FORBIDDEN',
  'every typed function refuses an FMM of another client');
SELECT pg_temp.ok(pg_temp.err(pg_temp.draft('fmmB', 'B', pg_temp.pid('m1'), 'x')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.submit('fmmB', 'B', pg_temp.pid('m1'), 'email')) = 'INVALID_INPUT',
  'client A''s pitch id with client B''s id is "not found for this client", not a leak');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('admin', 'C', gen_random_uuid(), 'Cy', 50, 'x')) = 'MODULE_DISABLED' AND pg_temp.err(pg_temp.pipeline('admin', 'C')) = 'MODULE_DISABLED'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_authority_building_summary(%L)', pg_temp.U('C')))) = 'MODULE_DISABLED',
  'a client without the Authority module gets MODULE_DISABLED from propose, pipeline and summary');
SELECT pg_temp.ok(pg_temp.as_anon(format('SELECT public.fulfillment_pitch_pipeline(%L)', pg_temp.U('A'))) ->> 'err' = 'SQL42501'
  AND pg_temp.as_anon(format('SELECT public.expert_portal_list_pitches(%L, %L)', pg_temp.S('tokAnn'), pg_temp.S('sesAnn'))) ->> 'err' = 'SQL42501'
  AND pg_temp.as_(pg_temp.U('admin'), format('SELECT public.expert_portal_list_pitches(%L, %L)', pg_temp.S('tokAnn'), pg_temp.S('sesAnn'))) ->> 'err' = 'SQL42501'
  AND pg_temp.svc(format('SELECT public.fulfillment_pitch_pipeline(%L)', pg_temp.U('A'))) ->> 'err' = 'SQL42501',
  'anon cannot call the pipeline or the portal functions; signed-in users cannot call the portal functions; service_role cannot call the staff functions');
SELECT pg_temp.ok(pg_temp.as_(pg_temp.U('fmmA'), 'SELECT to_jsonb(count(*)) FROM public.expert_pitches') ->> 0 IS NOT NULL
  AND (pg_temp.as_(pg_temp.U('fmmA'), 'SELECT to_jsonb(count(*)) FROM public.expert_pitches') #>> '{}')::int > 0
  AND (pg_temp.as_(pg_temp.U('fmmB'), 'SELECT to_jsonb(count(*)) FROM public.expert_pitches') #>> '{}')::int = 0
  AND (pg_temp.as_(pg_temp.U('clientuser'), 'SELECT to_jsonb(count(*)) FROM public.expert_pitches') #>> '{}')::int = 0,
  'row-level security: FMM of A reads A''s pitches; FMM of B and a client user read none');
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '0fc00000-0000-4000-8000-00000000000a' AND module_key = 'authority';
SELECT pg_temp.ok(pg_temp.err(pg_temp.pipeline('admin', 'A')) = 'MODULE_DISABLED' AND pg_temp.err(pg_temp.draft('admin', 'A', pg_temp.pid('m1'), 'x')) = 'MODULE_DISABLED'
  AND (pg_temp.as_(pg_temp.U('fmmA'), 'SELECT to_jsonb(count(*)) FROM public.expert_pitches') #>> '{}')::int = 0
  AND pg_temp.plist('Ann') = '{"ok": false, "code": "not_found"}'::jsonb
  AND pg_temp.papprove('Ann', pg_temp.pid('mDee'), 'Ann Pitch', 'x') = '{"ok": false, "code": "not_found"}'::jsonb,
  'with the Authority module paused: staff functions say MODULE_DISABLED, rows are hidden, and the expert''s page is the generic not_found');
UPDATE public.client_fulfillment_modules SET state = 'active' WHERE client_id = '0fc00000-0000-4000-8000-00000000000a' AND module_key = 'authority';
UPDATE public.feature_flags SET enabled = false WHERE key = 'fulfillment_experts';
SELECT pg_temp.ok(pg_temp.plist('Ann') = '{"ok": false, "code": "not_found"}'::jsonb, 'with the experts flag off the expert''s pitch list is the generic not_found');
UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';
SELECT pg_temp.ok((pg_temp.plist('Ann') ->> 'ok')::boolean, 'everything is back when the module and flag are restored');

-- 10. Pipeline, filters, counts, summary -----------------------------------------------------------------------------------------------
SELECT pg_temp.keep('pipe', pg_temp.pipeline('fmmA', 'A'));
SELECT pg_temp.ok(jsonb_typeof(pg_temp.got('pipe') -> 'opportunities') = 'array' AND (SELECT count(*) FROM jsonb_array_elements(pg_temp.got('pipe') -> 'opportunities')) >= 3
  AND (pg_temp.got('pipe') -> 'counts_by_stage' ->> 'published')::int >= 2 AND (pg_temp.got('pipe') -> 'counts_by_stage' ->> 'awaiting_approval')::int >= 1,
  'the pipeline lists opportunities with their pitches and counts by stage');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('pipe') -> 'opportunities') x, jsonb_array_elements(x -> 'pitches') p) = (SELECT count(*) FROM public.expert_pitches WHERE client_id = pg_temp.U('A'))
  AND (SELECT sum(value::int) FROM jsonb_each_text(pg_temp.got('pipe') -> 'counts_by_stage')) = (SELECT count(*) FROM public.expert_pitches WHERE client_id = pg_temp.U('A')),
  'every pitch of the client appears once and the stage counts add up');
SELECT pg_temp.ok(pg_temp.pipeline('agent', 'A', '{"provider": "featured"}') -> 'opportunities' -> 0 ->> 'provider_result_id' = 'FEAT-1001'
  AND jsonb_array_length(pg_temp.pipeline('agent', 'A', '{"provider": "featured"}') -> 'opportunities') = 1, 'the provider filter works');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.pipeline('agent', 'A', format('{"entity_id": "%s"}', pg_temp.U('Cat'))) -> 'opportunities') x, jsonb_array_elements(x -> 'pitches') p) = 1
  AND (SELECT count(*) FROM jsonb_array_elements(pg_temp.pipeline('agent', 'A', '{"stages": ["published"]}') -> 'opportunities') x, jsonb_array_elements(x -> 'pitches') p WHERE p ->> 'stage' <> 'published') = 0,
  'the expert and stage filters work');
SELECT pg_temp.make('awaiting_approval', 'od1', 'Bob');
UPDATE public.authority_opportunities SET opportunity_deadline = CURRENT_DATE - 3 WHERE record_key = 'zz-p10-od1';
SELECT pg_temp.make('submitted', 'od2', 'Bob');
UPDATE public.authority_opportunities SET opportunity_deadline = CURRENT_DATE - 3 WHERE record_key = 'zz-p10-od2';
SELECT pg_temp.ok((SELECT count(*) >= 1 AND bool_and((p ->> 'stage') IN ('matched', 'drafting', 'awaiting_approval', 'approved')) FROM jsonb_array_elements(pg_temp.pipeline('agent', 'A', '{"only_overdue": true}') -> 'opportunities') x, jsonb_array_elements(x -> 'pitches') p)
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.pipeline('agent', 'A', '{"only_overdue": true}') -> 'opportunities') x WHERE x ->> 'record_key' = 'zz-p10-od2'),
  'only_overdue returns only unsubmitted pitches past their deadline (a submitted pitch past its deadline is not overdue)');
SELECT pg_temp.keep('one', pg_temp.pipeline('agent', 'A', format('{"pitch_id": "%s"}', pg_temp.pid('m1'))));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('one') -> 'opportunities') = 1 AND pg_temp.got('one') -> 'opportunities' -> 0 -> 'pitches' -> 0 ->> 'id' = pg_temp.pid('m1')::text
  AND pg_temp.got('one') -> 'opportunities' -> 0 -> 'pitches' -> 0 ->> 'expert_name' = 'ZZ Ann Pitch', 'one pitch can be fetched by id (get_pitch)');
SELECT pg_temp.keep('sum', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_authority_building_summary(%L)', pg_temp.U('A'))));
SELECT pg_temp.ok((pg_temp.got('sum') ->> 'opportunities_recorded')::int >= 4 AND (pg_temp.got('sum') ->> 'submissions')::int >= 3 AND (pg_temp.got('sum') ->> 'placements')::int >= 2
  AND (pg_temp.got('sum') -> 'approvals' ->> 'under_standing_permission')::int >= 2 AND (pg_temp.got('sum') -> 'approvals' ->> 'by_expert')::int >= 2
  AND (pg_temp.got('sum') ->> 'placements_verified')::int = 2 AND pg_temp.got('sum') -> 'pitches_by_stage' ? 'published'
  AND (pg_temp.got('sum') ->> 'selection_rate')::numeric BETWEEN 0 AND 1 AND (pg_temp.got('sum') ->> 'overdue_now')::int >= 1 AND (pg_temp.got('sum') ->> 'waiting_for_expert_now')::int >= 1,
  'the summary counts opportunities, approvals (by expert and under permission), submissions, placements, verified placements, the selection rate, overdue and waiting');
SELECT pg_temp.ok((pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_authority_building_summary(%L, ''2001-01-01'', ''2001-02-01'')', pg_temp.U('A'))) ->> 'opportunities_recorded')::int = 0
  AND pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_authority_building_summary(%L, ''2001-01-01'', ''2001-02-01'')', pg_temp.U('A'))) -> 'selection_rate' = 'null'::jsonb
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_authority_building_summary(%L, ''2002-01-01'', ''2001-02-01'')', pg_temp.U('A')))) = 'INVALID_INPUT',
  'an empty range gives zero counts and no selection rate; a reversed range is refused');

-- 11. Tasks, history, audit and secrets -----------------------------------------------------------------------------------------------
INSERT INTO public.fulfillment_task_refs (id, client_id, module_key, title, acceptance_criteria, source_type, source_id, dedupe_key, clickup_list_id, mapping_version)
  VALUES ('0fc00000-0000-4000-8000-0000000000e1', '0fc00000-0000-4000-8000-00000000000a', 'authority', 'ZZ approval task', 'Expert approves', 'expert_pitch', pg_temp.pid('mDee'), 'zz-p10-task-dee', 'zz-list', 1),
         ('0fc00000-0000-4000-8000-0000000000e2', '0fc00000-0000-4000-8000-00000000000a', 'authority', 'ZZ other task', 'Other', 'authority_opportunity', (pg_temp.got('o1') -> 'opportunity' ->> 'id')::uuid, 'zz-p10-task-other', 'zz-list', 1);
SELECT pg_temp.ok(pg_temp.code($c$INSERT INTO public.fulfillment_task_refs (client_id, module_key, title, acceptance_criteria, source_type, source_id, dedupe_key, clickup_list_id, mapping_version) VALUES ('0fc00000-0000-4000-8000-00000000000a', 'authority', 't', 'a', 'expert_pitch', NULL, 'zz-p10-task-bad', 'l', 1)$c$) <> 'OK',
  'a pitch task still needs its source id (source_type and source_id go together)');
SELECT pg_temp.ok(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_link_pitch_task(%L, %L, %L)', pg_temp.U('A'), pg_temp.pid('mDee'), '0fc00000-0000-4000-8000-0000000000e1')) -> 'pitch' ->> 'task_ref_id' = '0fc00000-0000-4000-8000-0000000000e1'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_link_pitch_task(%L, %L, %L)', pg_temp.U('A'), pg_temp.pid('mDee'), '0fc00000-0000-4000-8000-0000000000e2'))) = 'INVALID_INPUT',
  'a pitch can be linked to the task created for it, and not to any other task');
SELECT pg_temp.keep('hist', pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_record_history(%L, ''expert_pitch'', %L)', pg_temp.U('A'), pg_temp.pid('m1'))));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('hist') -> 'entries') >= 10 AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('hist') -> 'entries') e WHERE e ->> 'actor_kind' = 'expert')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('hist') -> 'entries') e WHERE e ->> 'actor_kind' = 'agent'), 'the record history of a pitch shows the expert''s and the agent''s changes');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_pitches' AND actor_kind = 'expert' AND actor_id IS NULL AND after ->> 'stage' = 'approved')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_pitches' AND actor_kind = 'fmm' AND actor_id = pg_temp.U('fmmA') AND after ->> 'approved_via' = 'standing_permission')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_pitches' AND actor_kind = 'agent' AND actor_id = pg_temp.U('agent') AND after ->> 'stage' = 'submitted')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_pitches' AND actor_kind = 'admin' AND after ->> 'stage' = 'withdrawn'),
  'audit rows carry the right actor kind: expert (no user id) for approval, FMM with their id for the standing-permission approval, agent for submission, admin for a withdrawal');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_pitches' AND actor_kind = 'agent' AND after ->> 'stage' = 'approved'),
  'no audit row shows an agent moving a pitch to approved');
SELECT pg_temp.ok((SELECT count(*) FROM p10_secrets) >= 8, 'the scan below covers every token, hash, setup code, password and session this test produced');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p10_secrets s JOIN public.fulfillment_audit_log a ON (COALESCE(a.before::text, '') || COALESCE(a.after::text, '')) LIKE '%' || s.s || '%'),
  'no token, hash, setup code, password or session appears anywhere in the audit log');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p10_secrets s WHERE pg_temp.got('pl1')::text LIKE '%' || s.s || '%' OR pg_temp.got('plp')::text LIKE '%' || s.s || '%' OR pg_temp.got('ap1')::text LIKE '%' || s.s || '%'
    OR pg_temp.got('pipe')::text LIKE '%' || s.s || '%' OR pg_temp.got('hist')::text LIKE '%' || s.s || '%'),
  'no answer the expert or staff get about pitches contains a secret');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_portal_links' AND (after::text LIKE '%approved%' OR after::text LIKE '%draft%')), 'pitch text never lands in the link audit entries');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p10_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
