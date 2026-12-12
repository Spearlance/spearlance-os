-- Behaviour, isolation and secrecy test for 20261213150000_fulfillment_expert_interviews.
--
-- Self-contained: creates synthetic clients, people, an agent account and experts INSIDE a transaction,
-- exercises the tables, the knowledge state machine, the typed (authenticated) and portal (service_role) functions as
-- each caller, and rolls back. Nothing is kept. Any failed expectation raises 'FAILED: <what>'. A clean run ends by
-- raising 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0fe00000-0000-4000-8000-00000000000a', 'ZZ Interview Test A', 'https://zz-p11a.invalid'),
  ('0fe00000-0000-4000-8000-00000000000b', 'ZZ Interview Test B', 'https://zz-p11b.invalid'),
  ('0fe00000-0000-4000-8000-00000000000c', 'ZZ Interview Test C (no authority module)', 'https://zz-p11c.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0fe00000-0000-4000-8000-000000000001', 'p11-admin@test.invalid',    '{"role":"admin"}'),
  ('0fe00000-0000-4000-8000-000000000002', 'p11-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0fe00000-0000-4000-8000-000000000003', 'p11-designer@test.invalid', '{"role":"web_designer"}'),
  ('0fe00000-0000-4000-8000-000000000004', 'p11-client-a@test.invalid', '{"role":"client"}'),
  ('0fe00000-0000-4000-8000-000000000005', 'p11-agent-a@test.invalid',  '{"role":"client"}'),
  ('0fe00000-0000-4000-8000-000000000006', 'p11-fmm-b@test.invalid',    '{"role":"fmm"}'),
  ('0fe00000-0000-4000-8000-000000000007', 'p11-agent-b@test.invalid',  '{"role":"client"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0fe00000-0000-4000-8000-00000000000a'::uuid] WHERE id IN ('0fe00000-0000-4000-8000-000000000002', '0fe00000-0000-4000-8000-000000000003', '0fe00000-0000-4000-8000-000000000004');
UPDATE public.profiles SET associated_client_ids = ARRAY['0fe00000-0000-4000-8000-00000000000b'::uuid] WHERE id = '0fe00000-0000-4000-8000-000000000006';
UPDATE public.profiles SET name = 'Fiona FMM-A' WHERE id = '0fe00000-0000-4000-8000-000000000002';

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0fe00000-0000-4000-8000-000000000005', 'zz-p11-agent-a', 'Interview test agent A'),
  ('0fe00000-0000-4000-8000-000000000007', 'zz-p11-agent-b', 'Interview test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0fe00000-0000-4000-8000-000000000005', '0fe00000-0000-4000-8000-00000000000a'),
  ('0fe00000-0000-4000-8000-000000000007', '0fe00000-0000-4000-8000-00000000000b');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0fe00000-0000-4000-8000-00000000000a', 'authority', 'active'), ('0fe00000-0000-4000-8000-00000000000b', 'authority', 'active');

INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary, role_title) VALUES
  ('0fe00000-0000-4000-8000-0000000000a1', '0fe00000-0000-4000-8000-00000000000a', 'business', 'ZZ Test Business A', true, NULL),
  ('0fe00000-0000-4000-8000-0000000000a2', '0fe00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Ann Interview', false, 'Owner'),
  ('0fe00000-0000-4000-8000-0000000000a3', '0fe00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Bob Interview', false, NULL),
  ('0fe00000-0000-4000-8000-0000000000a8', '0fe00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Gus Interview (former)', false, NULL),
  ('0fe00000-0000-4000-8000-0000000000b1', '0fe00000-0000-4000-8000-00000000000b', 'expert', 'ZZ Bea Interview', false, NULL),
  ('0fe00000-0000-4000-8000-0000000000c1', '0fe00000-0000-4000-8000-00000000000c', 'expert', 'ZZ Cy Interview', false, NULL);
UPDATE public.authority_entities SET status = 'former' WHERE id = '0fe00000-0000-4000-8000-0000000000a8';

CREATE TEMP TABLE p11_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p11_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
CREATE TEMP TABLE p11_secrets (s text PRIMARY KEY) ON COMMIT DROP;
GRANT ALL ON p11_results, p11_out, p11_secrets TO authenticated, anon, service_role;
GRANT USAGE ON SEQUENCE p11_results_n_seq TO authenticated, anon, service_role;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p11_results (check_name) VALUES (label);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.keep(_k text, _v jsonb) RETURNS void LANGUAGE sql AS $$
  INSERT INTO p11_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p11_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.S(_k text) RETURNS text LANGUAGE sql AS $$ SELECT v #>> '{}' FROM p11_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.secret(_s text) RETURNS void LANGUAGE sql AS $$ INSERT INTO p11_secrets (s) VALUES (_s) ON CONFLICT DO NOTHING $$;
CREATE OR REPLACE FUNCTION pg_temp.U(_k text) RETURNS uuid LANGUAGE sql AS $$
  SELECT v::uuid FROM (VALUES
    ('A', '0fe00000-0000-4000-8000-00000000000a'), ('B', '0fe00000-0000-4000-8000-00000000000b'), ('C', '0fe00000-0000-4000-8000-00000000000c'),
    ('admin', '0fe00000-0000-4000-8000-000000000001'), ('fmmA', '0fe00000-0000-4000-8000-000000000002'),
    ('designer', '0fe00000-0000-4000-8000-000000000003'), ('clientuser', '0fe00000-0000-4000-8000-000000000004'),
    ('agent', '0fe00000-0000-4000-8000-000000000005'), ('fmmB', '0fe00000-0000-4000-8000-000000000006'), ('agentB', '0fe00000-0000-4000-8000-000000000007'),
    ('biz', '0fe00000-0000-4000-8000-0000000000a1'), ('Ann', '0fe00000-0000-4000-8000-0000000000a2'), ('Bob', '0fe00000-0000-4000-8000-0000000000a3'),
    ('Gus', '0fe00000-0000-4000-8000-0000000000a8'), ('Bea', '0fe00000-0000-4000-8000-0000000000b1'), ('Cy', '0fe00000-0000-4000-8000-0000000000c1')) t (k, v) WHERE k = _k
$$;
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
CREATE OR REPLACE FUNCTION pg_temp.err(j jsonb) RETURNS text LANGUAGE sql AS $$ SELECT j ->> 'err' $$;

-- Typed-function wrappers (client and expert given by name).
CREATE OR REPLACE FUNCTION pg_temp.save_iv(_who text, _client text, _ent text, _title text, _extra text DEFAULT '') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_save_expert_interview(%L, %L, _title => %L %s)', pg_temp.U(_client), pg_temp.U(_ent), _title, _extra))
$$;
CREATE OR REPLACE FUNCTION pg_temp.upd_iv(_who text, _client text, _ent text, _iv uuid, _extra text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_save_expert_interview(%L, %L, _interview_id => %L %s)', pg_temp.U(_client), pg_temp.U(_ent), _iv, _extra))
$$;
CREATE OR REPLACE FUNCTION pg_temp.get_iv(_who text, _client text, _iv uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_get_expert_interview(%L, %L)', pg_temp.U(_client), _iv))
$$;
CREATE OR REPLACE FUNCTION pg_temp.list_iv(_who text, _client text, _ent text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_list_expert_interviews(%L, %s)', pg_temp.U(_client), CASE WHEN _ent IS NULL THEN 'NULL' ELSE quote_literal(pg_temp.U(_ent)) || '::uuid' END))
$$;
CREATE OR REPLACE FUNCTION pg_temp.transcript(_who text, _client text, _iv uuid, _text text, _source text DEFAULT 'pasted') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_set_interview_transcript(%L, %L, %L, %L)', pg_temp.U(_client), _iv, _text, _source))
$$;
CREATE OR REPLACE FUNCTION pg_temp.mbegin(_who text, _client text, _iv uuid, _mime text DEFAULT 'audio/mpeg', _size bigint DEFAULT 1000000) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_begin_interview_media_upload(%L, %L, %L, %s)', pg_temp.U(_client), _iv, _mime, _size))
$$;
CREATE OR REPLACE FUNCTION pg_temp.mconfirm(_who text, _client text, _iv uuid, _size bigint DEFAULT 1000000, _mime text DEFAULT 'audio/mpeg') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_confirm_interview_media_upload(%L, %L, %s, %L)', pg_temp.U(_client), _iv, _size, _mime))
$$;
CREATE OR REPLACE FUNCTION pg_temp.purge(_who text, _client text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_purge_expired_interview_media(%L)', pg_temp.U(_client)))
$$;
CREATE OR REPLACE FUNCTION pg_temp.propose(_who text, _client text, _ent text, _items text, _iv uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_propose_knowledge_items(%L, %L, %L::jsonb, %s)', pg_temp.U(_client), pg_temp.U(_ent), _items, CASE WHEN _iv IS NULL THEN 'NULL' ELSE quote_literal(_iv) || '::uuid' END))
$$;
CREATE OR REPLACE FUNCTION pg_temp.kupd(_who text, _client text, _item uuid, _extra text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_update_knowledge_item(%L, %L %s)', pg_temp.U(_client), _item, _extra))
$$;
CREATE OR REPLACE FUNCTION pg_temp.review(_who text, _client text, _item uuid, _action text, _reason text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_review_knowledge_item(%L, %L, %L, %L)', pg_temp.U(_client), _item, _action, _reason))
$$;
CREATE OR REPLACE FUNCTION pg_temp.klist(_who text, _client text, _ent text DEFAULT NULL, _filters text DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_(pg_temp.U(_who), format('SELECT public.fulfillment_list_expert_knowledge(%L, %s, %L::jsonb)', pg_temp.U(_client), CASE WHEN _ent IS NULL THEN 'NULL' ELSE quote_literal(pg_temp.U(_ent)) || '::uuid' END, _filters))
$$;
CREATE OR REPLACE FUNCTION pg_temp.kid(_k text) RETURNS uuid LANGUAGE sql AS $$ SELECT (v ->> 'id')::uuid FROM p11_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.k(_id uuid) RETURNS public.expert_knowledge_items LANGUAGE sql AS $$ SELECT * FROM public.expert_knowledge_items WHERE id = _id $$;
CREATE OR REPLACE FUNCTION pg_temp.iv(_id uuid) RETURNS public.expert_interviews LANGUAGE sql AS $$ SELECT * FROM public.expert_interviews WHERE id = _id $$;
-- One statement proposed by the agent for an expert; returns its id (kept under _key as {"id": ...}).
CREATE OR REPLACE FUNCTION pg_temp.mk(_key text, _ent text, _text text, _extra text DEFAULT '', _iv uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE r jsonb; v uuid;
BEGIN
  r := pg_temp.propose('agent', 'A', _ent, '[{"statement": ' || to_json(_text)::text || _extra || '}]', _iv);
  v := (r -> 'created' -> 0 ->> 'id')::uuid;
  IF v IS NULL THEN RAISE EXCEPTION 'FAILED: could not create statement % (%)', _key, r; END IF;
  PERFORM pg_temp.keep(_key, jsonb_build_object('id', v));
  RETURN v;
END $$;
-- Moves a statement to a state by the legal route: team confirm, ask, expert confirm.
CREATE OR REPLACE FUNCTION pg_temp.to_state(_id uuid, _state text, _ent text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  IF _state = 'proposed' THEN RETURN; END IF;
  IF _state = 'team_rejected' THEN PERFORM pg_temp.review('admin', 'A', _id, 'reject', 'no'); RETURN; END IF;
  PERFORM pg_temp.review('admin', 'A', _id, 'confirm');
  IF _state = 'team_confirmed' THEN RETURN; END IF;
  PERFORM pg_temp.review('admin', 'A', _id, 'ask_expert');
  IF _state = 'awaiting' THEN RETURN; END IF;
  -- expert side runs as the owner with the expert marker, as the portal path does
  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  IF _state = 'usable' THEN
    PERFORM public.ff_knowledge_apply(pg_temp.U('A'), _id, 'expert_confirm', 'expert', jsonb_build_object('typed_name', 'Test Name', 'shown_text', (SELECT statement FROM public.expert_knowledge_items WHERE id = _id)));
  ELSIF _state = 'expert_rejected' THEN
    PERFORM public.ff_knowledge_apply(pg_temp.U('A'), _id, 'expert_reject', 'expert', '{"reason":"not right"}');
  END IF;
  PERFORM set_config('app.ff_actor_kind', '', true);
END $$;
-- Portal wrappers (as service_role).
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
CREATE OR REPLACE FUNCTION pg_temp.klistp(_name text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.svc(format('SELECT public.expert_portal_list_knowledge(%L, %L)', pg_temp.S('tok' || _name), pg_temp.S('ses' || _name)))
$$;
CREATE OR REPLACE FUNCTION pg_temp.kreview(_name text, _item uuid, _action text, _typed text DEFAULT NULL, _shown text DEFAULT NULL, _statement text DEFAULT NULL, _reason text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.svc(format('SELECT public.expert_portal_review_knowledge(%L, %L, %L, %L, %L, %L, %L, %L)', pg_temp.S('tok' || _name), pg_temp.S('ses' || _name), _item, _action, _typed, _shown, _statement, _reason))
$$;
CREATE OR REPLACE FUNCTION pg_temp.profp(_name text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.svc(format('SELECT public.expert_portal_get_profile(%L, %L)', pg_temp.S('tok' || _name), pg_temp.S('ses' || _name)))
$$;
CREATE OR REPLACE FUNCTION pg_temp.stmt(_id uuid) RETURNS text LANGUAGE sql AS $$ SELECT statement FROM public.expert_knowledge_items WHERE id = _id $$;
SELECT pg_temp.secret('correct horse battery 92');

--   A = ...0a (authority active)  B = ...0b (authority active)  C = ...0c (no authority module)
--   admin 001, FMM for A 002, web designer 003, client user 004, agent A 005, FMM for B 006, agent B 007
--   experts in A: Ann a2, Bob a3, Gus a8 (former); business a1.  B: Bea.  C: Cy.

-- 0. Structure and privileges ---------------------------------------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.expert_interviews'::regclass) AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.expert_knowledge_items'::regclass),
  'row-level security is on for both new tables');
SELECT pg_temp.ok(NOT has_table_privilege('authenticated', 'public.expert_interviews', 'INSERT') AND NOT has_table_privilege('authenticated', 'public.expert_interviews', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.expert_interviews', 'DELETE') AND NOT has_table_privilege('anon', 'public.expert_interviews', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.expert_knowledge_items', 'INSERT') AND NOT has_table_privilege('authenticated', 'public.expert_knowledge_items', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.expert_knowledge_items', 'DELETE') AND NOT has_table_privilege('anon', 'public.expert_knowledge_items', 'SELECT'),
  'no write grant for any API role on either table; anon cannot read them');
SELECT pg_temp.ok(NOT has_column_privilege('authenticated', 'public.expert_interviews', 'notes', 'SELECT') AND NOT has_column_privilege('authenticated', 'public.expert_interviews', 'media_path', 'SELECT')
  AND has_column_privilege('authenticated', 'public.expert_interviews', 'transcript_text', 'SELECT') AND has_column_privilege('authenticated', 'public.expert_interviews', 'title', 'SELECT'),
  'notes and the storage path cannot be read straight from the table by any API role');
SELECT pg_temp.ok((SELECT count(*) FROM pg_policy WHERE polrelid = 'public.expert_interviews'::regclass) = 1 AND (SELECT count(*) FROM pg_policy WHERE polrelid = 'public.expert_knowledge_items'::regclass) = 1
  AND (SELECT string_agg(DISTINCT polcmd::text, ',') FROM pg_policy WHERE polrelid IN ('public.expert_interviews'::regclass, 'public.expert_knowledge_items'::regclass)) = 'r',
  'each table has exactly one policy, a SELECT policy under the Authority module');
SELECT pg_temp.ok((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.expert_interviews'::regclass AND NOT tgisinternal
    AND tgname IN ('expert_interviews_audit', 'update_expert_interviews_updated_at', 'expert_interviews_expert_only')) = 3
  AND (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.expert_knowledge_items'::regclass AND NOT tgisinternal
    AND tgname IN ('expert_knowledge_items_audit', 'expert_knowledge_items_guard', 'update_expert_knowledge_items_updated_at', 'expert_knowledge_items_expert_only')) = 4,
  'audit, updated_at, expert-only and (for knowledge) guard triggers are in place');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'expert-interviews' AND NOT public AND file_size_limit = 524288000
    AND 'audio/mpeg' = ANY (allowed_mime_types) AND 'video/mp4' = ANY (allowed_mime_types) AND NOT 'image/png' = ANY (allowed_mime_types) AND NOT 'text/html' = ANY (allowed_mime_types)),
  'the bucket expert-interviews is private, 500 MB, audio and video types only');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND (qual ILIKE '%expert-interviews%' OR with_check ILIKE '%expert-interviews%')),
  'no storage policy mentions the bucket: service role and signed URLs only');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.expert_portal_list_knowledge(text,text)', 'public.expert_portal_review_knowledge(text,text,uuid,text,text,text,text,text)']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') OR NOT has_function_privilege('service_role', f, 'EXECUTE')),
  'the two portal knowledge functions can be executed by service_role only');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.ff_knowledge_apply(uuid,uuid,text,text,jsonb)', 'public.ff_knowledge_view(uuid,uuid)', 'public.ff_knowledge_check(uuid,uuid,timestamptz)', 'public.ff_knowledge_guard()',
    'public.ff_knowledge_hash(text)', 'public.ff_portal_knowledge(uuid,uuid,uuid)', 'public.ff_portal_knowledge_run(uuid,uuid,uuid,text,jsonb)', 'public.ff_portal_waiting(uuid,uuid)',
    'public.ff_interview_view(uuid,uuid,boolean)', 'public.ff_interview_log(uuid,text,uuid,text)', 'public.ff_interview_recording_allowed(uuid,uuid)',
    'public.ff_excerpt_in_transcript(uuid,uuid,text)', 'public.ff_norm_text(text)']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('service_role', f, 'EXECUTE')),
  'the internal helpers can be executed by nobody through the API');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.fulfillment_save_expert_interview(uuid,uuid,uuid,text,date,boolean,text,text,text[],text,text,timestamptz)', 'public.fulfillment_get_expert_interview(uuid,uuid)',
    'public.fulfillment_list_expert_interviews(uuid,uuid)', 'public.fulfillment_set_interview_transcript(uuid,uuid,text,text,timestamptz)',
    'public.fulfillment_begin_interview_media_upload(uuid,uuid,text,bigint)', 'public.fulfillment_confirm_interview_media_upload(uuid,uuid,bigint,text)',
    'public.fulfillment_remove_interview_media(uuid,uuid)', 'public.fulfillment_get_interview_media_path(uuid,uuid)', 'public.fulfillment_get_interview_media_pending(uuid,uuid)', 'public.fulfillment_purge_expired_interview_media(uuid)',
    'public.fulfillment_propose_knowledge_items(uuid,uuid,jsonb,uuid)', 'public.fulfillment_update_knowledge_item(uuid,uuid,text,text,text,text,text,integer,timestamptz)',
    'public.fulfillment_review_knowledge_item(uuid,uuid,text,text,timestamptz)', 'public.fulfillment_list_expert_knowledge(uuid,uuid,jsonb)',
    'public.fulfillment_save_pitch_draft(uuid,uuid,text,timestamptz,uuid[])']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE') OR NOT has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('service_role', f, 'EXECUTE')),
  'the staff and agent functions are for signed-in callers only (they check the role inside); not anon, not service_role');
SELECT pg_temp.ok((SELECT count(*) FROM pg_proc WHERE proname = 'fulfillment_save_pitch_draft' AND pronamespace = 'public'::regnamespace) = 1,
  'there is exactly one signature of fulfillment_save_pitch_draft (a second overload would make named calls ambiguous)');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.expert_knowledge_items'::regclass AND attname = 'is_usable' AND attgenerated = 's'),
  'is_usable is a generated column (it cannot be set by any writer)');
SELECT pg_temp.ok((SELECT table_name FROM public.ff_record_type_info('expert_interview')) = 'expert_interviews' AND (SELECT people_only FROM public.ff_record_type_info('expert_interview'))
  AND (SELECT table_name FROM public.ff_record_type_info('expert_knowledge_item')) = 'expert_knowledge_items' AND NOT (SELECT people_only FROM public.ff_record_type_info('expert_knowledge_item'))
  AND NOT (SELECT verifiable FROM public.ff_record_type_info('expert_interview')) AND NOT (SELECT verifiable FROM public.ff_record_type_info('expert_knowledge_item'))
  AND public.ff_record_type_for_table('expert_interviews') = 'expert_interview' AND public.ff_record_type_for_table('expert_knowledge_items') = 'expert_knowledge_item',
  'record types expert_interview (people only) and expert_knowledge_item are registered for history, not verifiable');
SELECT pg_temp.ok(public.ff_record_type_for_table('expert_pitches') = 'expert_pitch' AND public.ff_record_type_for_table('authority_expert_images') = 'expert_image'
  AND public.ff_record_type_for_table('expert_permissions') = 'expert_permission' AND (SELECT table_name FROM public.ff_record_type_info('expert_pitch')) = 'expert_pitches',
  'the earlier record types still resolve');
SELECT pg_temp.ok(pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'expert_permissions_type')) LIKE '%interview_recording%'
  AND pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'expert_permissions_type')) LIKE '%quote_without_per_pitch_approval%'
  AND pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'expert_permissions_type')) LIKE '%headshot_use%',
  'the permission types are a superset: interview_recording added, every earlier type kept');
SELECT pg_temp.ok(pg_get_functiondef('public.fulfillment_audit()'::regprocedure) LIKE '%transcript_text%' AND pg_get_functiondef('public.fulfillment_audit()'::regprocedure) LIKE '%full_content%'
  AND pg_get_functiondef('public.fulfillment_audit()'::regprocedure) LIKE '%expert%',
  'the audit function keeps its earlier hidden names and its expert actor kind, and now also hides transcript_text and media_path');

-- 1. Interviews: create, read, patch, who may and may not --------------------------------------------------------------------------------
SELECT pg_temp.keep('ivA', pg_temp.save_iv('agent', 'A', 'Ann', 'ZZ Ann on kitchens', ', _interview_date => ''2026-12-01'', _topics => ARRAY[''kitchens'', '' permits '', ''''], _format => ''video'''));
SELECT pg_temp.ok(pg_temp.got('ivA') -> 'interview' ->> 'title' = 'ZZ Ann on kitchens' AND (pg_temp.got('ivA') ->> 'created')::boolean AND pg_temp.got('ivA') -> 'interview' ->> 'created_by_kind' = 'agent'
  AND pg_temp.got('ivA') -> 'interview' -> 'topics' = '["kitchens", "permits"]'::jsonb AND pg_temp.got('ivA') -> 'interview' ->> 'format' = 'video',
  'an agent assigned to the client records an interview (topics are trimmed, empty ones dropped)');
SELECT pg_temp.ok(NOT (pg_temp.got('ivA') -> 'interview' ? 'media_path') AND NOT (pg_temp.got('ivA') -> 'interview' ? 'notes') AND NOT (pg_temp.got('ivA') -> 'interview' ? 'transcript_text'),
  'the answer never carries the storage path, the notes (for an agent) or the transcript');
SELECT pg_temp.ok(pg_temp.err(pg_temp.save_iv('agent', 'A', 'Ann', 'ZZ with notes', ', _notes => ''secret note''')) = 'FORBIDDEN', 'an agent cannot write interview notes');
SELECT pg_temp.keep('ivP', pg_temp.save_iv('admin', 'A', 'Ann', 'ZZ Ann on pricing', ', _notes => ''Call me back about the quote'', _interview_date => ''2026-11-20'''));
SELECT pg_temp.ok(pg_temp.got('ivP') -> 'interview' ->> 'notes' = 'Call me back about the quote' AND pg_temp.got('ivP') -> 'interview' ->> 'created_by_kind' = 'admin',
  'an admin can write notes and reads them back');
SELECT pg_temp.ok(NOT (pg_temp.get_iv('agent', 'A', (pg_temp.got('ivP') -> 'interview' ->> 'id')::uuid) -> 'interview' ? 'notes')
  AND pg_temp.get_iv('fmmA', 'A', (pg_temp.got('ivP') -> 'interview' ->> 'id')::uuid) -> 'interview' ->> 'notes' = 'Call me back about the quote',
  'an agent never reads the notes; an FMM does');
SELECT pg_temp.ok(pg_temp.err(pg_temp.save_iv('agentB', 'A', 'Ann', 'ZZ foreign')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.save_iv('fmmB', 'A', 'Ann', 'ZZ foreign')) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.save_iv('designer', 'A', 'Ann', 'ZZ designer')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.save_iv('clientuser', 'A', 'Ann', 'ZZ client')) = 'FORBIDDEN',
  'an agent or FMM of another client, a web designer and a client user are refused (tenant isolation)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.save_iv('admin', 'C', 'Cy', 'ZZ no module')) = 'MODULE_DISABLED', 'a client without the Authority module is refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_anon(format('SELECT public.fulfillment_save_expert_interview(%L, %L, _title => ''x'')', pg_temp.U('A'), pg_temp.U('Ann')))) IN ('SQL42501', 'SQL42883'), 'anon cannot call the function at all');
SELECT pg_temp.ok(pg_temp.err(pg_temp.save_iv('admin', 'A', 'biz', 'ZZ business')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.save_iv('admin', 'A', 'Gus', 'ZZ former')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.save_iv('admin', 'A', 'Bea', 'ZZ other client expert')) = 'INVALID_INPUT',
  'an interview belongs to an active expert of the same client (not the business, a former expert or another client''s expert)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.save_iv('admin', 'A', 'Ann', '   ')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.save_iv('admin', 'A', 'Ann', repeat('x', 301))) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.save_iv('admin', 'A', 'Ann', 'ZZ bad', ', _format => ''phone''')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.save_iv('admin', 'A', 'Ann', 'ZZ bad', ', _status => ''done''')) = 'INVALID_INPUT',
  'an empty or over-long title, an unknown format and an unknown status are refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.save_iv('admin', 'A', 'Ann', 'ZZ topics', format(', _topics => ARRAY[%s]', (SELECT string_agg(quote_literal('t' || g), ',') FROM generate_series(1, 31) g)))) = 'INVALID_INPUT',
  'more than 30 topics are refused');
SELECT pg_temp.keep('ivU', pg_temp.upd_iv('fmmA', 'A', 'Ann', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, ', _status => ''scheduled'', _interviewer_name => ''Sam Staff'''));
SELECT pg_temp.ok(pg_temp.got('ivU') -> 'interview' ->> 'status' = 'scheduled' AND pg_temp.got('ivU') -> 'interview' ->> 'interviewer_name' = 'Sam Staff'
  AND pg_temp.got('ivU') -> 'interview' ->> 'title' = 'ZZ Ann on kitchens' AND pg_temp.got('ivU') -> 'interview' ->> 'interview_date' = '2026-12-01' AND NOT (pg_temp.got('ivU') ->> 'created')::boolean,
  'an update changes only what is sent (title and date stay)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.upd_iv('fmmA', 'A', 'Ann', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, ', _title => ''x'', _expected_updated_at => ''2001-01-01T00:00:00Z''')) = 'CONFLICT',
  'an update made on an out-of-date copy is refused (CONFLICT)');
SELECT pg_temp.ok(pg_temp.upd_iv('fmmA', 'A', 'Ann', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, ', _clear_interview_date => true') -> 'interview' -> 'interview_date' = 'null'::jsonb,
  'the interview date can be cleared');
SELECT pg_temp.ok(pg_temp.err(pg_temp.upd_iv('agentB', 'A', 'Ann', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, ', _title => ''hijack''')) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.get_iv('agentB', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid)) = 'FORBIDDEN',
  'another client''s agent can neither change nor read the interview');
SELECT pg_temp.ok(pg_temp.err(pg_temp.get_iv('admin', 'A', gen_random_uuid())) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.get_iv('admin', 'B', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid)) = 'INVALID_INPUT',
  'an unknown interview, or an interview asked for under another client, is not found');

-- 2. Transcripts -------------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.keep('t1', pg_temp.transcript('agent', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, E'Q: What should owners know about permits?\nA: Always check the county rules first, and expect delays in spring.'));
SELECT pg_temp.ok(pg_temp.got('t1') -> 'interview' ->> 'transcript_status' = 'ready' AND pg_temp.got('t1') -> 'interview' ->> 'transcript_source' = 'pasted'
  AND (pg_temp.got('t1') -> 'interview' ->> 'transcript_chars')::int > 50 AND NOT (pg_temp.got('t1') -> 'interview' ? 'transcript_text'),
  'an agent sets a pasted transcript: status ready, length reported, text not repeated in the answer');
SELECT pg_temp.ok(pg_temp.get_iv('agent', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid) -> 'interview' ->> 'transcript_text' LIKE '%county rules first%',
  'an agent reads the transcript of a client it is assigned to');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.list_iv('agent', 'A') -> 'interviews') x WHERE x ? 'transcript_text') AND jsonb_array_length(pg_temp.list_iv('agent', 'A') -> 'interviews') = 2
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.list_iv('agent', 'A') -> 'interviews') x WHERE (x ->> 'transcript_chars')::int > 50),
  'the list carries lengths and status, never the transcript text');
SELECT pg_temp.ok(pg_temp.err(pg_temp.get_iv('agentB', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid)) = 'FORBIDDEN' AND pg_temp.err(pg_temp.list_iv('agentB', 'A')) = 'FORBIDDEN'
  AND (SELECT count(*) FROM pg_temp.as_(pg_temp.U('agentB'), format('SELECT jsonb_agg(transcript_text) FROM public.expert_interviews WHERE client_id = %L', pg_temp.U('A'))) x WHERE x::text <> 'null') = 0,
  'an agent that is not assigned to the client reads no transcript, through the function or the table');
SELECT pg_temp.ok(pg_temp.as_(pg_temp.U('agent'), format('SELECT jsonb_agg(transcript_text) FROM public.expert_interviews WHERE client_id = %L', pg_temp.U('A')))::text LIKE '%county rules%',
  'an assigned agent reads the transcript through the table under the Authority module policy');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT jsonb_agg(notes) FROM public.expert_interviews WHERE client_id = %L', pg_temp.U('A')))) = 'SQL42501',
  'reading notes straight from the table is refused for everyone');
SELECT pg_temp.ok(pg_temp.err(pg_temp.transcript('agent', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, '   ')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.transcript('agent', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, 'hello', 'dictated')) = 'INVALID_INPUT',
  'an empty transcript and an unknown source are refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.transcript('agent', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, repeat('a', 500001))) = 'INVALID_INPUT',
  'a transcript of 500,001 characters is refused');
SELECT pg_temp.ok(pg_temp.transcript('admin', 'A', (pg_temp.got('ivP') -> 'interview' ->> 'id')::uuid, repeat('word ', 99999) || 'xxxxx', 'uploaded_file') -> 'interview' ->> 'transcript_chars' = '500000',
  'a transcript of exactly 500,000 characters is accepted (source uploaded_file)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.transcript('admin', 'A', (pg_temp.got('ivP') -> 'interview' ->> 'id')::uuid, 'text', 'pasted')) IS NULL
  AND (pg_temp.iv((pg_temp.got('ivP') -> 'interview' ->> 'id')::uuid)).transcript_text = 'text' AND (pg_temp.iv((pg_temp.got('ivP') -> 'interview' ->> 'id')::uuid)).transcript_source = 'pasted',
  'setting a transcript again replaces it');
SELECT pg_temp.ok(pg_temp.err(pg_temp.transcript('agentB', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, 'x')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.transcript('designer', 'A', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, 'x')) = 'FORBIDDEN',
  'an agent of another client and a web designer cannot set a transcript');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_interviews' AND (COALESCE(before::text, '') || COALESCE(after::text, '')) LIKE '%county rules first%')
  AND NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_interviews' AND (before ? 'transcript_text' OR after ? 'transcript_text'))
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_interviews' AND after ->> 'event' LIKE 'transcript set (%'),
  'the transcript text is never copied into the audit log; a named event records that it was set and how long it was');
SELECT pg_temp.ok(pg_temp.code($c$UPDATE public.expert_interviews SET transcript_status = 'ready', transcript_text = NULL WHERE client_id = '0fe00000-0000-4000-8000-00000000000a'$c$) <> 'OK'
  AND pg_temp.code($c$UPDATE public.expert_interviews SET transcript_text = '' WHERE client_id = '0fe00000-0000-4000-8000-00000000000a'$c$) <> 'OK',
  'the table itself refuses a ready transcript without text and an empty transcript');

-- 3. Recordings: permission, upload, expiry and purge ----------------------------------------------------------------------------------------
SELECT pg_temp.keep('ivM', pg_temp.save_iv('admin', 'A', 'Ann', 'ZZ Ann recorded call', ', _interview_date => (CURRENT_DATE - 10)'));
SELECT pg_temp.keep('ivN', pg_temp.save_iv('admin', 'A', 'Bob', 'ZZ Bob recorded call'));
SELECT pg_temp.ok(pg_temp.err(pg_temp.mbegin('agent', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)) = 'FORBIDDEN', 'an agent cannot store a recording (people only)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.mbegin('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)) = 'APPROVAL_REQUIRED'
  AND pg_temp.err(pg_temp.mbegin('admin', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)) = 'APPROVAL_REQUIRED',
  'without an active interview_recording permission a person cannot store a recording either');
SELECT pg_temp.ok(pg_temp.err(pg_temp.transcript('admin', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 'Pasted notes need no permission')) IS NULL,
  'pasted notes and transcripts need no recording permission');
SELECT pg_temp.keep('permAnn', pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_record_expert_permission(%L, %L, ''interview_recording'', ''email'')', pg_temp.U('A'), pg_temp.U('Ann'))));
SELECT pg_temp.ok(pg_temp.got('permAnn') -> 'permission' ->> 'permission_type' = 'interview_recording' AND (pg_temp.got('permAnn') -> 'permission' ->> 'is_active')::boolean,
  'interview_recording can be recorded as a permission and is active');
SELECT pg_temp.ok(pg_temp.err(pg_temp.mbegin('fmmB', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)) = 'FORBIDDEN' AND pg_temp.err(pg_temp.mbegin('designer', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)) = 'FORBIDDEN',
  'an FMM of another client and a web designer cannot store a recording');
SELECT pg_temp.ok(pg_temp.err(pg_temp.mbegin('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 'image/png')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.mbegin('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 'audio/mpeg', 0)) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.mbegin('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 'audio/mpeg', 524288001)) = 'INVALID_INPUT',
  'only audio and video types, between 1 byte and 500 MB, are accepted');
SELECT pg_temp.keep('mb1', pg_temp.mbegin('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 'audio/mp4'));
SELECT pg_temp.ok(pg_temp.got('mb1') ->> 'storage_path' ~ '^0fe00000-0000-4000-8000-00000000000a/0fe00000-0000-4000-8000-0000000000a2/[0-9a-f-]{36}\.m4a$',
  'with the permission, begin returns a server-chosen path client/expert/uuid.ext');
SELECT pg_temp.ok((pg_temp.get_iv('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid) -> 'interview' ->> 'media_pending')::boolean
  AND NOT (pg_temp.get_iv('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid) -> 'interview' ->> 'has_media')::boolean
  AND pg_temp.get_iv('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)::text NOT LIKE '%' || (pg_temp.got('mb1') ->> 'storage_path') || '%',
  'the interview shows the upload as pending and no answer contains the storage path');
SELECT pg_temp.ok(pg_temp.err(pg_temp.mconfirm('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 1000000, 'audio/mpeg')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.mconfirm('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 0, 'audio/mp4')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.mconfirm('agent', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 1000, 'audio/mp4')) = 'FORBIDDEN',
  'confirming with another type or an empty file is refused, and an agent cannot confirm');
SELECT pg_temp.keep('mc1', pg_temp.mconfirm('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid, 4200000, 'audio/mp4'));
SELECT pg_temp.ok((pg_temp.got('mc1') -> 'interview' ->> 'has_media')::boolean AND (pg_temp.iv((pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)).media_delete_after = CURRENT_DATE - 10 + 90
  AND (pg_temp.iv((pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)).media_bytes = 4200000 AND pg_temp.got('mc1') -> 'interview' ->> 'days_until_media_deleted' = '80',
  'after confirming, deletion is due 90 days after the interview date (80 days from today for a call 10 days ago)');
SELECT pg_temp.ok((pg_temp.iv((pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)).transcript_status = 'ready',
  'a recording uploaded to an interview that already has a transcript leaves the transcript ready');
SELECT pg_temp.ok(pg_temp.err(pg_temp.mbegin('fmmA', 'A', (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)) = 'CONFLICT',
  'a second recording for the same interview is refused until the first is removed');
SELECT pg_temp.keep('mb2', pg_temp.mbegin('admin', 'A', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid));
SELECT pg_temp.ok(pg_temp.err(pg_temp.mbegin('admin', 'A', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)) = 'APPROVAL_REQUIRED',
  'Bob has no recording permission, so nothing is stored for his interview');
SELECT pg_temp.keep('permBob', pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_record_expert_permission(%L, %L, ''interview_recording'', ''email'')', pg_temp.U('A'), pg_temp.U('Bob'))));
SELECT pg_temp.keep('mb2', pg_temp.mbegin('admin', 'A', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid, 'video/mp4', 9000000));
SELECT pg_temp.ok(pg_temp.got('mb2') ->> 'storage_path' LIKE '%.mp4', 'with Bob''s permission recorded, a video upload starts');
SELECT pg_temp.keep('mb3', pg_temp.mbegin('admin', 'A', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid, 'audio/wav', 9000000));
SELECT pg_temp.ok(pg_temp.got('mb3') ->> 'stale_path' = pg_temp.got('mb2') ->> 'storage_path' AND pg_temp.got('mb3') ->> 'storage_path' LIKE '%.wav',
  'starting again before confirming replaces the pending upload and reports the stale path so the file can be deleted');
SELECT pg_temp.ok(pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_get_interview_media_pending(%L, %L)', pg_temp.U('A'), (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)) ->> 'storage_path' = pg_temp.got('mb3') ->> 'storage_path'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_get_interview_media_pending(%L, %L)', pg_temp.U('A'), (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid))) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_get_interview_media_pending(%L, %L)', pg_temp.U('A'), (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid))) = 'INVALID_INPUT',
  'the pending upload can be looked up by a person (for the API check of the stored file); an agent cannot, and an interview with nothing pending answers not found');
SELECT pg_temp.keep('mc2', pg_temp.mconfirm('admin', 'A', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid, 9000000, 'audio/wav'));
SELECT pg_temp.ok((pg_temp.iv((pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)).transcript_status = 'awaiting_transcription' AND (pg_temp.iv((pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)).transcript_text IS NULL
  AND (pg_temp.iv((pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)).media_delete_after = CURRENT_DATE + 90,
  'a recording with no transcript is stored as awaiting_transcription, with nothing transcribed, due 90 days from today when there is no interview date');
SELECT pg_temp.ok((pg_temp.mconfirm('admin', 'A', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid, 9000000, 'audio/wav') -> 'changed')::boolean = false, 'confirming twice changes nothing');
SELECT pg_temp.ok(pg_temp.upd_iv('admin', 'A', 'Bob', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid, ', _interview_date => (CURRENT_DATE - 30)') IS NOT NULL
  AND (pg_temp.iv((pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)).media_delete_after = CURRENT_DATE - 30 + 90,
  'moving the interview date moves the deletion date');
SELECT pg_temp.keep('mlink', pg_temp.as_(pg_temp.U('fmmA'), format('SELECT public.fulfillment_get_interview_media_path(%L, %L)', pg_temp.U('A'), (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)));
SELECT pg_temp.ok(pg_temp.got('mlink') ->> 'storage_path' = (SELECT media_path FROM public.expert_interviews WHERE id = (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_get_interview_media_path(%L, %L)', pg_temp.U('A'), (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid))) = 'FORBIDDEN'
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_interviews' AND after ->> 'event' = 'recording link created'),
  'a person can get a listening link (audited); an agent cannot');
-- Expiry: nothing is purged before its date.
SELECT pg_temp.ok((pg_temp.purge('fmmA', 'A') ->> 'purged')::int = 0, 'nothing is purged while no recording is past its date');
UPDATE public.expert_interviews SET media_delete_after = CURRENT_DATE - 1 WHERE id = (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid;
SELECT pg_temp.ok(pg_temp.err(pg_temp.purge('agent', 'A')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.purge('designer', 'A')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.purge('fmmB', 'A')) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.purge('admin', 'C')) = 'MODULE_DISABLED',
  'purging is for people of the client with the Authority module only (not an agent, designer, another client''s FMM)');
SELECT pg_temp.keep('purged', pg_temp.purge('fmmA', 'A'));
SELECT pg_temp.ok((pg_temp.got('purged') ->> 'purged')::int = 1 AND pg_temp.got('purged') -> 'storage_paths' ->> 0 = pg_temp.got('mb3') ->> 'storage_path',
  'only the expired recording is purged, and its path is returned so the stored file can be deleted');
SELECT pg_temp.ok((pg_temp.iv((pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)).media_path IS NOT NULL AND (pg_temp.iv((pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)).media_purged_at IS NULL,
  'a recording that is not yet due is left alone');
SELECT pg_temp.ok((pg_temp.iv((pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)).media_path IS NULL AND (pg_temp.iv((pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)).media_purged_at IS NOT NULL
  AND (pg_temp.iv((pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)).transcript_status = 'none',
  'the purged interview has no path, a purge time, and is no longer awaiting a transcription');
SELECT pg_temp.ok((pg_temp.purge('fmmA', 'A') ->> 'purged')::int = 0, 'purging again changes nothing');
SELECT pg_temp.ok((pg_temp.iv((pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)).transcript_text = 'Pasted notes need no permission', 'purging recordings never touches a transcript');
SELECT pg_temp.ok(NOT (pg_temp.get_iv('fmmA', 'A', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid) -> 'interview' ->> 'has_media')::boolean
  AND pg_temp.err(pg_temp.as_(pg_temp.U('fmmA'), format('SELECT public.fulfillment_get_interview_media_path(%L, %L)', pg_temp.U('A'), (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid))) = 'INVALID_INPUT',
  'after the purge there is nothing to listen to');
-- Another client's expired recording is untouched by A's purge.
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('0fe00000-0000-4000-8000-00000000000b', 'seo', 'active') ON CONFLICT DO NOTHING;
SELECT pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_record_expert_permission(%L, %L, ''interview_recording'', ''email'')', pg_temp.U('B'), pg_temp.U('Bea')));
SELECT pg_temp.keep('ivB', pg_temp.save_iv('admin', 'B', 'Bea', 'ZZ Bea recorded call', ', _interview_date => (CURRENT_DATE - 200)'));
SELECT pg_temp.mbegin('admin', 'B', (pg_temp.got('ivB') -> 'interview' ->> 'id')::uuid);
SELECT pg_temp.mconfirm('admin', 'B', (pg_temp.got('ivB') -> 'interview' ->> 'id')::uuid);
SELECT pg_temp.ok((pg_temp.purge('fmmA', 'A') ->> 'purged')::int = 0 AND (pg_temp.iv((pg_temp.got('ivB') -> 'interview' ->> 'id')::uuid)).media_path IS NOT NULL,
  'a purge for client A never touches client B''s expired recording');
SELECT pg_temp.ok((pg_temp.purge('admin', 'B') ->> 'purged')::int = 1, 'client B''s own purge removes it');
SELECT pg_temp.keep('rm1', pg_temp.as_(pg_temp.U('fmmA'), format('SELECT public.fulfillment_remove_interview_media(%L, %L)', pg_temp.U('A'), (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)));
SELECT pg_temp.ok(pg_temp.got('rm1') ->> 'storage_path' = pg_temp.got('mb1') ->> 'storage_path' AND (pg_temp.iv((pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)).media_path IS NULL
  AND (pg_temp.iv((pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid)).media_purged_at IS NOT NULL
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_remove_interview_media(%L, %L)', pg_temp.U('A'), (pg_temp.got('ivM') -> 'interview' ->> 'id')::uuid))) = 'FORBIDDEN',
  'a person can remove a recording at once (path returned for deletion); an agent cannot');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_interviews' AND (before ? 'media_path' OR after ? 'media_path'))
  AND NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_interviews' AND (COALESCE(before::text, '') || COALESCE(after::text, '')) LIKE '%' || (pg_temp.got('mb3') ->> 'storage_path') || '%'),
  'the storage path of a recording is not copied into the audit log either');
SELECT pg_temp.ok(pg_temp.code($c$UPDATE public.expert_interviews SET media_path = NULL, media_uploaded_at = now(), media_delete_after = CURRENT_DATE, media_purged_at = NULL WHERE client_id = '0fe00000-0000-4000-8000-00000000000a'$c$) <> 'OK'
  AND pg_temp.code($c$UPDATE public.expert_interviews SET media_path = 'not/a/valid/path.mp3', media_mime = 'audio/mpeg' WHERE client_id = '0fe00000-0000-4000-8000-00000000000a'$c$) <> 'OK'
  AND pg_temp.code($c$UPDATE public.expert_interviews SET media_mime = 'image/png' WHERE client_id = '0fe00000-0000-4000-8000-00000000000a'$c$) <> 'OK',
  'the table refuses an upload time without dates, a malformed path and a non-audio type');
-- The permission can be revoked; later uploads are refused.
SELECT pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_revoke_expert_permission(%L, %L)', pg_temp.U('A'), (pg_temp.got('permBob') -> 'permission' ->> 'id')::uuid));
SELECT pg_temp.ok(pg_temp.err(pg_temp.mbegin('admin', 'A', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid)) = 'APPROVAL_REQUIRED',
  'once the permission is revoked, new recordings are refused again');

-- 4. Proposing knowledge -----------------------------------------------------------------------------------------------------------------
SELECT pg_temp.keep('p1', pg_temp.propose('agent', 'A', 'Ann', '[
  {"statement": "Always check county rules before pulling a permit.", "topic": "permits", "item_type": "fact", "source_excerpt": "Always check the county rules first", "source_offset": 55},
  {"statement": "Spring brings permit delays.", "item_type": "opinion", "source_excerpt": "expect delays in spring"},
  {"statement": "Kitchens are the most requested remodel.", "item_type": "statistic", "sensitivity": "ask_first"}]', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('p1') -> 'created') = 3 AND jsonb_array_length(pg_temp.got('p1') -> 'skipped') = 0
  AND pg_temp.got('p1') -> 'created' -> 0 ->> 'team_status' = 'proposed' AND pg_temp.got('p1') -> 'created' -> 0 ->> 'expert_status' = 'not_asked'
  AND pg_temp.got('p1') -> 'created' -> 0 ->> 'proposed_by_kind' = 'agent' AND (pg_temp.got('p1') -> 'created' -> 0 ->> 'is_usable')::boolean = false
  AND pg_temp.got('p1') -> 'created' -> 2 ->> 'sensitivity' = 'ask_first' AND pg_temp.got('p1') -> 'created' -> 0 ->> 'interview_title' = 'ZZ Ann on kitchens',
  'an agent proposes three statements from a transcript: proposed, not asked, not usable, with their source');
SELECT pg_temp.ok(NOT (pg_temp.got('p1') -> 'created' -> 0 ? 'statement_hash'), 'the hash is not returned');
SELECT pg_temp.keep('p2', pg_temp.propose('agent', 'A', 'Ann', '[{"statement": "  always CHECK county rules   before pulling a permit. "}, {"statement": "A brand new statement."}]', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('p2') -> 'existing') = 1 AND jsonb_array_length(pg_temp.got('p2') -> 'created') = 1
  AND pg_temp.got('p2') -> 'existing' -> 0 ->> 'id' = pg_temp.got('p1') -> 'created' -> 0 ->> 'id',
  'the same statement again (whitespace and case ignored) is not added twice; it comes back as existing');
SELECT pg_temp.keep('p3', pg_temp.propose('agent', 'A', 'Ann', '[{"statement": ""}, {"statement": "x", "item_type": "rumour"}, {"statement": "y", "sensitivity": "secret"},
  {"statement": "From nowhere", "source_excerpt": "this passage is not in the transcript"}, {"statement": "z", "source_offset": -4}, 5, {"statement": "Fine one"}]', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('p3') -> 'created') = 1 AND jsonb_array_length(pg_temp.got('p3') -> 'skipped') = 6
  AND (SELECT array_agg(x ->> 'reason' ORDER BY (x ->> 'index')::int) FROM jsonb_array_elements(pg_temp.got('p3') -> 'skipped') x)
      = ARRAY['empty_statement', 'bad_item_type', 'bad_sensitivity', 'excerpt_not_in_transcript', 'bad_offset', 'not_an_object'],
  'invalid statements are skipped with a reason (empty, type, sensitivity, passage not in the transcript, offset, not an object); the valid one is added');
SELECT pg_temp.keep('p4', pg_temp.propose('agent', 'A', 'Bob', '[{"statement": "Bob says plumbing matters.", "source_excerpt": "anything"}]', (pg_temp.got('ivN') -> 'interview' ->> 'id')::uuid));
SELECT pg_temp.ok(pg_temp.got('p4') -> 'skipped' -> 0 ->> 'reason' = 'no_transcript', 'a passage cannot be checked against an interview that has no transcript: skipped (no_transcript)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('agent', 'A', 'Bob', '[{"statement": "Wrong expert"}]', (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid)) = 'INVALID_INPUT',
  'an interview of another expert is refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('agent', 'A', 'Ann', '[]')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.propose('agent', 'A', 'Ann', '{"statement": "x"}')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.propose('agent', 'A', 'Ann', (SELECT jsonb_agg(jsonb_build_object('statement', 'bulk ' || g))::text FROM generate_series(1, 51) g))) = 'INVALID_INPUT',
  'an empty batch, a non-array and 51 statements are refused as a whole');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('agent', 'A', 'biz', '[{"statement": "x"}]')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.propose('agent', 'A', 'Gus', '[{"statement": "x"}]')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.propose('agent', 'A', 'Bea', '[{"statement": "x"}]')) = 'INVALID_INPUT',
  'statements belong to an active expert of the same client');
SELECT pg_temp.ok(pg_temp.err(pg_temp.propose('agentB', 'A', 'Ann', '[{"statement": "x"}]')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.propose('designer', 'A', 'Ann', '[{"statement": "x"}]')) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.propose('admin', 'C', 'Cy', '[{"statement": "x"}]')) = 'MODULE_DISABLED',
  'another client''s agent and a web designer cannot propose; a client without the module is refused');
SELECT pg_temp.keep('p5', pg_temp.propose('admin', 'A', 'Ann', '[{"statement": "A person proposed this one.", "sensitivity": "never"}]'));
SELECT pg_temp.ok(pg_temp.got('p5') -> 'created' -> 0 ->> 'proposed_by_kind' = 'admin' AND pg_temp.got('p5') -> 'created' -> 0 ->> 'sensitivity' = 'never' AND pg_temp.got('p5') -> 'created' -> 0 -> 'interview_id' = 'null'::jsonb,
  'a person can propose a statement with no interview, marked never to use');
SELECT pg_temp.keep('c1', jsonb_build_object('id', pg_temp.got('p1') -> 'created' -> 0 ->> 'id'));
SELECT pg_temp.keep('c2', jsonb_build_object('id', pg_temp.got('p1') -> 'created' -> 1 ->> 'id'));
SELECT pg_temp.keep('c3', jsonb_build_object('id', pg_temp.got('p1') -> 'created' -> 2 ->> 'id'));
SELECT pg_temp.keep('cn', jsonb_build_object('id', pg_temp.got('p5') -> 'created' -> 0 ->> 'id'));
SELECT pg_temp.ok(pg_temp.code($c$INSERT INTO public.expert_knowledge_items (client_id, entity_id, statement, statement_hash, proposed_by_kind, team_status) VALUES ('0fe00000-0000-4000-8000-00000000000a', '0fe00000-0000-4000-8000-0000000000a2', 'direct insert', 'x', 'agent', 'confirmed')$c$) <> 'OK'
  AND pg_temp.code($c$INSERT INTO public.expert_knowledge_items (client_id, entity_id, statement, statement_hash, proposed_by_kind, expert_status) VALUES ('0fe00000-0000-4000-8000-00000000000a', '0fe00000-0000-4000-8000-0000000000a2', 'direct insert', 'x', 'agent', 'confirmed')$c$) <> 'OK'
  AND pg_temp.code($c$INSERT INTO public.expert_knowledge_items (client_id, entity_id, statement, statement_hash, proposed_by_kind) VALUES ('0fe00000-0000-4000-8000-00000000000a', '0fe00000-0000-4000-8000-0000000000a1', 'on the business', 'x', 'agent')$c$) <> 'OK',
  'the table refuses a statement that starts confirmed (either side) and a statement about the business entity');
SELECT pg_temp.ok(pg_temp.code($c$INSERT INTO public.expert_knowledge_items (client_id, entity_id, statement, statement_hash, proposed_by_kind) VALUES ('0fe00000-0000-4000-8000-00000000000a', '0fe00000-0000-4000-8000-0000000000a2', 'ALWAYS check county rules before pulling a permit.', 'x', 'agent')$c$) = '23505',
  'the unique constraint stops the same statement even when written straight to the table (hash is computed by the guard)');

-- 5. The transition matrix -----------------------------------------------------------------------------------------------------------------
-- 5a. An agent can never confirm, reject or ask the expert.
SELECT pg_temp.ok(pg_temp.err(pg_temp.review('agent', 'A', pg_temp.kid('c1'), 'confirm')) = 'FORBIDDEN', 'an agent cannot confirm a statement');
SELECT pg_temp.ok(pg_temp.err(pg_temp.review('agent', 'A', pg_temp.kid('c1'), 'reject')) = 'FORBIDDEN', 'an agent cannot reject a statement');
SELECT pg_temp.ok(pg_temp.err(pg_temp.review('agent', 'A', pg_temp.kid('c1'), 'ask_expert')) = 'FORBIDDEN', 'an agent cannot ask the expert');
SELECT pg_temp.ok(pg_temp.err(pg_temp.review('designer', 'A', pg_temp.kid('c1'), 'confirm')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.review('clientuser', 'A', pg_temp.kid('c1'), 'confirm')) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.review('fmmB', 'A', pg_temp.kid('c1'), 'confirm')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.review('agentB', 'A', pg_temp.kid('c1'), 'confirm')) = 'FORBIDDEN',
  'a web designer, a client user, another client''s FMM and another client''s agent cannot confirm either');
SELECT pg_temp.ok(pg_temp.err(pg_temp.review('admin', 'A', pg_temp.kid('c1'), 'approve')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.review('admin', 'A', gen_random_uuid(), 'confirm')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.review('admin', 'B', pg_temp.kid('c1'), 'confirm')) = 'INVALID_INPUT',
  'an unknown action, an unknown statement and a statement asked about under another client are refused');
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c1'))).team_status = 'proposed' AND (pg_temp.k(pg_temp.kid('c1'))).expert_status = 'not_asked' AND NOT (pg_temp.k(pg_temp.kid('c1'))).is_usable,
  'after all of that the statement is still proposed and not asked');
-- 5b. Asking before the team confirmed.
SELECT pg_temp.ok(pg_temp.err(pg_temp.review('admin', 'A', pg_temp.kid('c1'), 'ask_expert')) = 'INVALID_INPUT', 'the expert cannot be asked about a statement the team has not confirmed');
-- 5c. Team confirm.
SELECT pg_temp.keep('r1', pg_temp.review('fmmA', 'A', pg_temp.kid('c1'), 'confirm'));
SELECT pg_temp.ok((pg_temp.got('r1') ->> 'changed')::boolean AND pg_temp.got('r1') -> 'item' ->> 'team_status' = 'confirmed' AND (pg_temp.k(pg_temp.kid('c1'))).team_confirmed_by = pg_temp.U('fmmA')
  AND (pg_temp.k(pg_temp.kid('c1'))).team_confirmed_at IS NOT NULL AND pg_temp.got('r1') -> 'item' ->> 'team_confirmed_by_name' = 'Fiona FMM-A' AND NOT (pg_temp.k(pg_temp.kid('c1'))).is_usable,
  'an FMM confirms: who and when are recorded, and the statement is still not usable (the expert has not confirmed)');
SELECT pg_temp.ok(NOT (pg_temp.review('admin', 'A', pg_temp.kid('c1'), 'confirm') ->> 'changed')::boolean, 'confirming twice changes nothing');
SELECT pg_temp.keep('r2', pg_temp.review('admin', 'A', pg_temp.kid('c2'), 'confirm'));
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c2'))).team_confirmed_by = pg_temp.U('admin'), 'an admin confirms too');
-- 5d. Ask the expert.
SELECT pg_temp.keep('r3', pg_temp.review('fmmA', 'A', pg_temp.kid('c1'), 'ask_expert'));
SELECT pg_temp.ok((pg_temp.got('r3') ->> 'changed')::boolean AND pg_temp.got('r3') -> 'item' ->> 'expert_status' = 'awaiting' AND (pg_temp.k(pg_temp.kid('c1'))).expert_asked_at IS NOT NULL,
  'asking the expert moves the statement to awaiting');
SELECT pg_temp.ok(NOT (pg_temp.review('fmmA', 'A', pg_temp.kid('c1'), 'ask_expert') ->> 'changed')::boolean, 'asking again changes nothing');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('c2'), 'ask_expert');
-- 5e. Never-use statements are never put to the expert.
SELECT pg_temp.review('admin', 'A', pg_temp.kid('cn'), 'confirm');
SELECT pg_temp.ok(pg_temp.err(pg_temp.review('admin', 'A', pg_temp.kid('cn'), 'ask_expert')) = 'INVALID_INPUT', 'a statement marked never to use cannot be put to the expert');
-- 5f. The expert's side, through the portal.
SELECT pg_temp.signin('Ann', pg_temp.U('Ann'));
SELECT pg_temp.keep('pl1', pg_temp.klistp('Ann'));
SELECT pg_temp.ok((pg_temp.got('pl1') ->> 'ok')::boolean AND jsonb_array_length(pg_temp.got('pl1') -> 'items') = 2
  AND (SELECT array_agg(x ->> 'id' ORDER BY x ->> 'id') FROM jsonb_array_elements(pg_temp.got('pl1') -> 'items') x) = (SELECT array_agg(i::text ORDER BY i::text) FROM unnest(ARRAY[pg_temp.kid('c1'), pg_temp.kid('c2')]) i),
  'the expert sees exactly the two statements put to them (not the unconfirmed, not the never-use one)');
SELECT pg_temp.ok((SELECT bool_and(x ->> 'state' = 'needs_you') FROM jsonb_array_elements(pg_temp.got('pl1') -> 'items') x)
  AND pg_temp.got('pl1') -> 'items' -> 0 ->> 'interview_title' = 'ZZ Ann on kitchens' AND pg_temp.got('pl1') -> 'items' -> 0 ->> 'source_excerpt' IS NOT NULL,
  'each statement says it needs the expert, with the interview it came from and the passage');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('pl1') -> 'items') x, jsonb_object_keys(x) k
    WHERE k IN ('team_status', 'expert_status', 'sensitivity', 'proposed_by_kind', 'statement_hash', 'team_confirmed_by', 'notes', 'client_id', 'entity_id', 'interview_id', 'data_source', 'created_by', 'is_usable', 'last_edited_by_kind')),
  'the expert''s answer carries none of the internal fields (status columns, sensitivity, who proposed it, hash, ids of people, notes)');
SELECT pg_temp.ok(pg_temp.got('pl1') ->> 'waiting_count' = '2' AND pg_temp.got('pl1') ->> 'waiting_knowledge' = '2' AND pg_temp.got('pl1') ->> 'waiting_pitches' = '0',
  'the waiting count sums pitches and statements and shows both parts');
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', 'Ann Interview', 'a different text') ->> 'code' = 'changed'
  AND pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', 'A', pg_temp.stmt(pg_temp.kid('c1'))) -> 'fields' ->> 0 = 'typed_name'
  AND pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', NULL, pg_temp.stmt(pg_temp.kid('c1'))) -> 'fields' ->> 0 = 'typed_name'
  AND pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', 'Ann Interview', NULL) -> 'fields' ->> 0 = 'shown_text'
  AND (pg_temp.k(pg_temp.kid('c1'))).expert_status = 'awaiting',
  'confirming needs the exact wording that was shown (409 changed otherwise) and a typed name; nothing is confirmed by a refused call');
SELECT pg_temp.keep('e1', pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', 'Ann Interview', pg_temp.stmt(pg_temp.kid('c1'))));
SELECT pg_temp.ok((pg_temp.got('e1') ->> 'ok')::boolean AND pg_temp.got('e1') -> 'item' ->> 'state' = 'confirmed' AND pg_temp.got('e1') ->> 'waiting_count' = '1'
  AND (pg_temp.k(pg_temp.kid('c1'))).expert_confirmed_name = 'Ann Interview' AND (pg_temp.k(pg_temp.kid('c1'))).expert_confirmed_at IS NOT NULL
  AND (pg_temp.k(pg_temp.kid('c1'))).is_usable,
  'the expert confirms with their typed name: the statement is now usable (both sides confirmed) and the waiting count drops');
SELECT pg_temp.ok(NOT (pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', 'Ann Interview', pg_temp.stmt(pg_temp.kid('c1'))) ? 'code') AND (pg_temp.k(pg_temp.kid('c1'))).is_usable,
  'confirming again is harmless');
SELECT pg_temp.ok(pg_temp.klist('agent', 'A', 'Ann', '{"usable_only": true}') -> 'items' -> 0 ->> 'id' = pg_temp.kid('c1')::text AND jsonb_array_length(pg_temp.klist('agent', 'A', 'Ann', '{"usable_only": true}') -> 'items') = 1,
  'the usable-only list contains exactly the statement both sides confirmed');
-- Correct the wording
SELECT pg_temp.keep('e2', pg_temp.kreview('Ann', pg_temp.kid('c2'), 'correct', 'Ann Interview', pg_temp.stmt(pg_temp.kid('c2')), 'Spring brings permit delays of two to four weeks.'));
SELECT pg_temp.ok((pg_temp.got('e2') ->> 'ok')::boolean AND (pg_temp.k(pg_temp.kid('c2'))).statement = 'Spring brings permit delays of two to four weeks.'
  AND (pg_temp.k(pg_temp.kid('c2'))).team_status = 'proposed' AND (pg_temp.k(pg_temp.kid('c2'))).team_confirmed_at IS NULL AND (pg_temp.k(pg_temp.kid('c2'))).expert_status = 'confirmed'
  AND (pg_temp.k(pg_temp.kid('c2'))).expert_confirmed_name = 'Ann Interview' AND NOT (pg_temp.k(pg_temp.kid('c2'))).is_usable AND (pg_temp.k(pg_temp.kid('c2'))).last_edited_by_kind = 'expert',
  'correcting the wording: the expert''s own words are confirmed by them, the team''s confirmation is cleared, not usable until the team confirms');
SELECT pg_temp.ok((pg_temp.got('e2') -> 'item' ->> 'team_review_pending')::boolean AND pg_temp.got('e2') -> 'item' ->> 'state' = 'confirmed',
  'the expert is told our team still has to check the corrected wording');
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('c2'), 'correct', 'Ann Interview', pg_temp.stmt(pg_temp.kid('c2')), pg_temp.stmt(pg_temp.kid('c2'))) -> 'fields' ->> 0 = 'statement',
  'a "correction" with the same words is refused');
SELECT pg_temp.keep('r4', pg_temp.review('fmmA', 'A', pg_temp.kid('c2'), 'confirm'));
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c2'))).is_usable AND (pg_temp.k(pg_temp.kid('c2'))).team_confirmed_by = pg_temp.U('fmmA'),
  'the team confirms the expert''s corrected wording and the statement becomes usable');
-- Reject
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('c3'), 'reject', NULL, NULL, NULL, 'x') ->> 'code' = 'not_found', 'a statement not yet put to the expert is not found by them');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('c3'), 'confirm');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('c3'), 'ask_expert');
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('c3'), 'reject', NULL, NULL, NULL, repeat('r', 2001)) -> 'fields' ->> 0 = 'reason', 'a reason over 2,000 characters is refused');
SELECT pg_temp.keep('e3', pg_temp.kreview('Ann', pg_temp.kid('c3'), 'reject', NULL, NULL, NULL, 'We do not publish that figure'));
SELECT pg_temp.ok((pg_temp.got('e3') ->> 'ok')::boolean AND pg_temp.got('e3') -> 'item' ->> 'state' = 'not_right' AND (pg_temp.k(pg_temp.kid('c3'))).expert_status = 'rejected'
  AND (pg_temp.k(pg_temp.kid('c3'))).rejected_by = 'expert' AND (pg_temp.k(pg_temp.kid('c3'))).reject_reason = 'We do not publish that figure' AND NOT (pg_temp.k(pg_temp.kid('c3'))).is_usable,
  'the expert rejects with a reason: not usable, and the staff can see why');
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('c3'), 'confirm', 'Ann Interview', pg_temp.stmt(pg_temp.kid('c3'))) -> 'fields' ->> 0 = 'item', 'a rejected statement cannot simply be confirmed afterwards by the expert');
SELECT pg_temp.ok(NOT (pg_temp.kreview('Ann', pg_temp.kid('c3'), 'reject') ? 'code'), 'rejecting twice is harmless');
SELECT pg_temp.ok(pg_temp.klist('admin', 'A', 'Ann') -> 'items' @> jsonb_build_array(jsonb_build_object('id', pg_temp.kid('c3'), 'reject_reason', 'We do not publish that figure')),
  'staff see the expert''s reason in the list');
-- Expert withdraws a confirmation.
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('c1'), 'reject', NULL, NULL, NULL, 'On reflection no') ->> 'ok' = 'true' AND NOT (pg_temp.k(pg_temp.kid('c1'))).is_usable
  AND (pg_temp.k(pg_temp.kid('c1'))).expert_confirmed_at IS NULL AND (pg_temp.k(pg_temp.kid('c1'))).expert_confirmed_name IS NULL,
  'the expert can later say a confirmed statement is not right: it stops being usable and the confirmation is cleared');
-- Re-ask
SELECT pg_temp.ok((pg_temp.review('admin', 'A', pg_temp.kid('c1'), 'ask_expert') ->> 'changed')::boolean AND (pg_temp.k(pg_temp.kid('c1'))).expert_status = 'awaiting' AND (pg_temp.k(pg_temp.kid('c1'))).reject_reason IS NULL,
  'a person can ask again after the expert said no; the old reason is cleared');
SELECT pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', 'Ann Interview', pg_temp.stmt(pg_temp.kid('c1')));
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c1'))).is_usable, 'confirmed again: usable');
-- 5g. Editing the words clears everything.
SELECT pg_temp.keep('u1', pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _statement => ''Always check the county rules before pulling a permit, and keep copies.'''));
SELECT pg_temp.ok((pg_temp.got('u1') ->> 'changed')::boolean AND (pg_temp.k(pg_temp.kid('c1'))).team_status = 'proposed' AND (pg_temp.k(pg_temp.kid('c1'))).expert_status = 'not_asked'
  AND (pg_temp.k(pg_temp.kid('c1'))).team_confirmed_at IS NULL AND (pg_temp.k(pg_temp.kid('c1'))).expert_confirmed_at IS NULL AND (pg_temp.k(pg_temp.kid('c1'))).expert_confirmed_name IS NULL
  AND NOT (pg_temp.k(pg_temp.kid('c1'))).is_usable AND (pg_temp.k(pg_temp.kid('c1'))).last_edited_by_kind = 'agent',
  'an edit of the words (even by an agent) clears both confirmations: back to proposed and not asked, no longer usable');
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', 'Ann Interview', 'x') ->> 'code' = 'not_found', 'after the edit the expert no longer sees the statement until it is asked again');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('c1'), 'confirm');
SELECT pg_temp.keep('u2', pg_temp.kupd('fmmA', 'A', pg_temp.kid('c1'), ', _topic => ''record keeping'', _item_type => ''process'''));
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c1'))).team_status = 'confirmed' AND (pg_temp.k(pg_temp.kid('c1'))).topic = 'record keeping' AND (pg_temp.k(pg_temp.kid('c1'))).item_type = 'process',
  'editing only the topic or type keeps the team''s confirmation');
SELECT pg_temp.ok(NOT (pg_temp.kupd('fmmA', 'A', pg_temp.kid('c1'), ', _topic => ''record keeping''') ->> 'changed')::boolean, 'saving the same values changes nothing');
SELECT pg_temp.keep('u3', pg_temp.kupd('admin', 'A', pg_temp.kid('c1'), ', _statement => ''  Always check the county rules before pulling a permit, and keep copies.  '''));
SELECT pg_temp.ok(NOT (pg_temp.got('u3') ->> 'changed')::boolean AND (pg_temp.k(pg_temp.kid('c1'))).team_status = 'confirmed', 'the same words again (only spaces differ) change nothing and keep the confirmation');
SELECT pg_temp.keep('u4', pg_temp.kupd('admin', 'A', pg_temp.kid('c1'), ', _statement => ''Always check county rules before pulling a permit and keep copies.'''));
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c1'))).team_status = 'proposed' AND (pg_temp.k(pg_temp.kid('c1'))).last_edited_by_kind = 'admin', 'a person''s edit of the words clears the team''s confirmation as well');
SELECT pg_temp.ok(pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _statement => ''Spring brings permit delays of two to four weeks.''')) = 'CONFLICT',
  'an edit that makes the words equal to another statement of the same expert is refused (CONFLICT)');
SELECT pg_temp.ok(pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _statement => ''''')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _item_type => ''gossip''')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _statement => ' || quote_literal(repeat('s', 4001)))) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _sensitivity => ''maybe''')) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _source_excerpt => ''not in the transcript at all''')) = 'INVALID_INPUT',
  'an empty or over-long statement, an unknown type, an unknown sensitivity and a passage not in the transcript are refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.kupd('agentB', 'A', pg_temp.kid('c1'), ', _topic => ''x''')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.kupd('designer', 'A', pg_temp.kid('c1'), ', _topic => ''x''')) = 'FORBIDDEN'
  AND pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _topic => ''x'', _expected_updated_at => ''2001-01-01T00:00:00Z''')) = 'CONFLICT',
  'another client''s agent and a web designer cannot edit; an out-of-date copy is refused');
-- 5h. Sensitivity: an agent can only tighten.
SELECT pg_temp.ok(pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('cn'), ', _sensitivity => ''public''')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.kupd('agent', 'A', pg_temp.kid('c2'), ', _sensitivity => ''public''')) IS NULL,
  'an agent cannot loosen sensitivity from never to public, but may keep or tighten (public stays public)');
SELECT pg_temp.ok(pg_temp.kupd('admin', 'A', pg_temp.kid('cn'), ', _sensitivity => ''ask_first''') -> 'item' ->> 'sensitivity' = 'ask_first', 'a person can loosen sensitivity');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('c1'), 'confirm');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('c1'), 'ask_expert');
SELECT pg_temp.keep('u5', pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _sensitivity => ''never'''));
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c1'))).sensitivity = 'never' AND (pg_temp.k(pg_temp.kid('c1'))).expert_status = 'not_asked' AND (pg_temp.k(pg_temp.kid('c1'))).team_status = 'confirmed',
  'tightening a statement to never use while it waits for the expert withdraws the question');
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('c1'), 'reject') ->> 'code' = 'not_found', 'and the expert no longer sees it');
-- 5i. Never-use statements are never usable, even when both sides confirmed before the restriction.
SELECT pg_temp.kupd('admin', 'A', pg_temp.kid('c1'), ', _sensitivity => ''ask_first''');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('c1'), 'ask_expert');
SELECT pg_temp.kreview('Ann', pg_temp.kid('c1'), 'confirm', 'Ann Interview', pg_temp.stmt(pg_temp.kid('c1')));
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c1'))).is_usable, 'an ask-first statement confirmed by both sides is usable');
SELECT pg_temp.kupd('agent', 'A', pg_temp.kid('c1'), ', _sensitivity => ''never''');
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('c1'))).expert_status = 'confirmed' AND (pg_temp.k(pg_temp.kid('c1'))).team_status = 'confirmed' AND NOT (pg_temp.k(pg_temp.kid('c1'))).is_usable,
  'making a both-confirmed statement never-use makes it unusable at once');
-- 5j. Team rejection.
SELECT pg_temp.keep('t5', jsonb_build_object('id', pg_temp.mk('t5', 'Ann', 'Rejected by the team before asking.')));
SELECT pg_temp.keep('t6', jsonb_build_object('id', pg_temp.mk('t6', 'Ann', 'Rejected by the team while awaiting.')));
SELECT pg_temp.review('admin', 'A', pg_temp.kid('t6'), 'confirm');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('t6'), 'ask_expert');
SELECT pg_temp.ok((pg_temp.review('fmmA', 'A', pg_temp.kid('t5'), 'reject', 'Not what he said') ->> 'changed')::boolean AND (pg_temp.k(pg_temp.kid('t5'))).team_status = 'rejected' AND (pg_temp.k(pg_temp.kid('t5'))).rejected_by = 'team'
  AND (pg_temp.k(pg_temp.kid('t5'))).reject_reason = 'Not what he said' AND NOT (pg_temp.k(pg_temp.kid('t5'))).is_usable,
  'the team rejects a proposed statement with a reason');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('t6'), 'reject');
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('t6'))).team_status = 'rejected' AND (pg_temp.k(pg_temp.kid('t6'))).expert_status = 'not_asked', 'rejecting a statement that waits for the expert withdraws the question');
SELECT pg_temp.ok(pg_temp.kreview('Ann', pg_temp.kid('t6'), 'reject') ->> 'code' = 'not_found', 'a statement the team rejected is not found by the expert');
SELECT pg_temp.ok(pg_temp.err(pg_temp.review('admin', 'A', pg_temp.kid('t5'), 'confirm')) = 'INVALID_INPUT' AND pg_temp.err(pg_temp.review('admin', 'A', pg_temp.kid('t5'), 'ask_expert')) = 'INVALID_INPUT',
  'a rejected statement can be neither confirmed nor put to the expert');
SELECT pg_temp.ok(NOT (pg_temp.review('admin', 'A', pg_temp.kid('t5'), 'reject') ->> 'changed')::boolean, 'rejecting twice changes nothing');
SELECT pg_temp.kupd('admin', 'A', pg_temp.kid('t5'), ', _statement => ''Rejected by the team, rewritten.''');
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('t5'))).team_status = 'proposed' AND (pg_temp.k(pg_temp.kid('t5'))).reject_reason IS NULL AND (pg_temp.k(pg_temp.kid('t5'))).rejected_by IS NULL,
  'a rejected statement is reopened by rewriting its words (rejection and reason cleared)');
-- A confirmed statement can be rejected by the team.
SELECT pg_temp.review('admin', 'A', pg_temp.kid('t5'), 'confirm');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('t5'), 'reject', 'changed our mind');
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('t5'))).team_status = 'rejected' AND (pg_temp.k(pg_temp.kid('t5'))).team_confirmed_at IS NULL, 'a confirmed statement can still be rejected by the team (its confirmation is cleared)');
-- 5k. Direct writes to the table: the guard holds for whoever writes (here the owner, with no signed-in person).
SELECT pg_temp.keep('g1', jsonb_build_object('id', pg_temp.mk('g1', 'Bob', 'Guard test statement.')));
SELECT pg_temp.ok(pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET team_status = 'confirmed', team_confirmed_at = now() WHERE id = %L$c$, pg_temp.kid('g1'))) = 'FORBIDDEN',
  'writing team_status = confirmed straight to the table is refused when the writer is not a person on the team');
SELECT pg_temp.ok(pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET expert_status = 'awaiting' WHERE id = %L$c$, pg_temp.kid('g1'))) IN ('FORBIDDEN', 'P0001'),
  'writing expert_status = awaiting straight to the table is refused');
SELECT pg_temp.ok(pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET expert_status = 'confirmed', expert_confirmed_at = now(), expert_confirmed_name = 'Forged Name' WHERE id = %L$c$, pg_temp.kid('g1'))) <> 'OK',
  'writing an expert confirmation straight to the table is refused');
SELECT pg_temp.ok(pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET team_confirmed_at = now() WHERE id = %L$c$, pg_temp.kid('g1'))) <> 'OK'
  AND pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET entity_id = %L WHERE id = %L$c$, pg_temp.U('Ann'), pg_temp.kid('g1'))) <> 'OK'
  AND pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET client_id = %L WHERE id = %L$c$, pg_temp.U('B'), pg_temp.kid('g1'))) <> 'OK',
  'a confirmation time cannot be edited on its own, and a statement cannot be moved to another expert or client');
SELECT pg_temp.ok(pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET is_usable = true WHERE id = %L$c$, pg_temp.kid('g1'))) <> 'OK', 'is_usable cannot be written');
SELECT pg_temp.ok(pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET team_status = 'rejected' WHERE id = %L$c$, pg_temp.kid('g1'))) = 'FORBIDDEN',
  'even a rejection written straight to the table needs a person on the team');
SELECT pg_temp.ok(pg_temp.as_(pg_temp.U('admin'), format($q$UPDATE public.expert_knowledge_items SET team_status = 'confirmed' WHERE id = %L RETURNING to_jsonb(1)$q$, pg_temp.kid('g1'))) ->> 'err' = 'SQL42501'
  AND pg_temp.as_(pg_temp.U('agent'), format($q$UPDATE public.expert_knowledge_items SET statement = 'hijack' WHERE id = %L RETURNING to_jsonb(1)$q$, pg_temp.kid('g1'))) ->> 'err' = 'SQL42501',
  'neither an admin nor an agent can write the table through the API: permission denied');
SELECT pg_temp.ok(pg_temp.code(format($c$UPDATE public.expert_knowledge_items SET interview_id = %L WHERE id = %L$c$, (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid, pg_temp.kid('g1'))) <> 'OK',
  'a statement of one expert cannot be attached to another expert''s interview');
-- The one allowed table-level route to a team confirmation is a person on the team: simulate the person with a JWT subject.
SELECT pg_temp.ok((SELECT count(*) FROM pg_temp.as_(pg_temp.U('admin'), format('SELECT public.ff_knowledge_apply(%L, %L, ''team_confirm'', ''admin'')', pg_temp.U('A'), pg_temp.kid('g1'))) x WHERE x ->> 'err' IS NULL) = 0,
  'the internal engine cannot be called through the API at all');

-- 6. Pitches rely on statements ---------------------------------------------------------------------------------------------------------------
INSERT INTO public.authority_opportunities (id, client_id, opportunity_type, title, record_key, opportunity_kind, outlet, provider)
  VALUES ('0fe00000-0000-4000-8000-0000000000d1', '0fe00000-0000-4000-8000-00000000000a', 'media_feature', 'ZZ opp 1', 'zz-p11-opp1', 'media_query', 'ZZ Outlet', 'manual'),
         ('0fe00000-0000-4000-8000-0000000000d2', '0fe00000-0000-4000-8000-00000000000a', 'media_feature', 'ZZ opp 2', 'zz-p11-opp2', 'media_query', 'ZZ Outlet', 'manual');
SELECT pg_temp.keep('pp', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_propose_expert_match(%L, %L, %L)', pg_temp.U('A'), '0fe00000-0000-4000-8000-0000000000d1', pg_temp.U('Ann'))));
SELECT pg_temp.keep('pitch', jsonb_build_object('id', pg_temp.got('pp') -> 'pitch' ->> 'id'));
SELECT pg_temp.keep('pd0', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L)', pg_temp.U('A'), pg_temp.kid('pitch'), 'Plain draft, old four-argument call.')));
SELECT pg_temp.ok(pg_temp.got('pd0') -> 'pitch' ->> 'stage' = 'drafting' AND pg_temp.got('pd0') -> 'pitch' ->> 'unverified_knowledge_count' = '0' AND pg_temp.got('pd0') -> 'pitch' -> 'knowledge_items' = '[]'::jsonb,
  'the earlier way of saving a draft still works and reports no statements and no unverified count');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L, NULL, ARRAY[%L]::uuid[])', pg_temp.U('A'), pg_temp.kid('pitch'), 'Draft with a foreign statement.', pg_temp.kid('g1')))) = 'INVALID_INPUT',
  'a statement of another expert cannot be linked to the pitch');
SELECT pg_temp.keep('pd1', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L, NULL, ARRAY[%L, %L]::uuid[])', pg_temp.U('A'), pg_temp.kid('pitch'), 'Draft relying on two statements.', pg_temp.kid('c2'), pg_temp.kid('c3'))));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('pd1') -> 'pitch' -> 'knowledge_items') = 2 AND pg_temp.got('pd1') -> 'pitch' ->> 'unverified_knowledge_count' = '1'
  AND (SELECT bool_or((x ->> 'is_usable')::boolean) FROM jsonb_array_elements(pg_temp.got('pd1') -> 'pitch' -> 'knowledge_items') x WHERE x ->> 'id' = pg_temp.kid('c2')::text),
  'the pitch lists the statements it relies on and counts the ones not confirmed by both (c2 usable, c3 rejected by the expert)');
SELECT pg_temp.keep('reqappr', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_request_pitch_approval(%L, %L)', pg_temp.U('A'), pg_temp.kid('pitch'))));
SELECT pg_temp.ok(pg_temp.err(pg_temp.got('reqappr')) IS NULL AND pg_temp.got('reqappr') -> 'pitch' ->> 'stage' = 'awaiting_approval' AND pg_temp.got('reqappr') -> 'pitch' ->> 'unverified_knowledge_count' = '1',
  'asking the expert to approve is NOT blocked by an unusable statement');
SELECT pg_temp.keep('pipe', pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_pitch_pipeline(%L, %L::jsonb)', pg_temp.U('A'), format('{"pitch_id": "%s"}', pg_temp.kid('pitch')))));
SELECT pg_temp.ok(pg_temp.got('pipe') -> 'opportunities' -> 0 -> 'pitches' -> 0 ->> 'unverified_knowledge_count' = '1',
  'the pipeline shows the unverified count to staff');
SELECT pg_temp.keep('pd2', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L, NULL, ARRAY[%L]::uuid[])', pg_temp.U('A'), pg_temp.kid('pitch'), 'Draft relying on two statements.', pg_temp.kid('c2'))));
SELECT pg_temp.ok(pg_temp.got('pd2') -> 'pitch' ->> 'unverified_knowledge_count' = '0' AND pg_temp.got('pd2') -> 'pitch' ->> 'stage' = 'awaiting_approval' AND jsonb_array_length(pg_temp.got('pd2') -> 'pitch' -> 'knowledge_items') = 1,
  'changing only the linked statements keeps the stage and the wording; the count is now zero');
SELECT pg_temp.keep('pd3', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L)', pg_temp.U('A'), pg_temp.kid('pitch'), 'Draft relying on two statements.')));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('pd3') -> 'pitch' -> 'knowledge_items') = 1, 'leaving the statements out of a save keeps the list');
SELECT pg_temp.keep('pd4', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L, NULL, ARRAY[]::uuid[])', pg_temp.U('A'), pg_temp.kid('pitch'), 'Draft relying on two statements.')));
SELECT pg_temp.ok(pg_temp.got('pd4') -> 'pitch' -> 'knowledge_item_ids' = 'null'::jsonb AND pg_temp.got('pd4') -> 'pitch' ->> 'unverified_knowledge_count' = '0', 'an empty list clears the statements');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L, NULL, ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 51)))', pg_temp.U('A'), pg_temp.kid('pitch'), 'x'))) = 'INVALID_INPUT'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L, NULL, ARRAY[%L]::uuid[])', pg_temp.U('A'), pg_temp.kid('pitch'), 'x', gen_random_uuid()))) = 'INVALID_INPUT',
  'more than 50 statements, and an unknown statement, are refused');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agentB'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L, NULL, ARRAY[%L]::uuid[])', pg_temp.U('A'), pg_temp.kid('pitch'), 'x', pg_temp.kid('c2')))) = 'FORBIDDEN',
  'another client''s agent cannot link statements');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.svc(format('SELECT public.expert_portal_list_pitches(%L, %L)', pg_temp.S('tokAnn'), pg_temp.S('sesAnn'))) -> 'pitches') x, jsonb_object_keys(x) k WHERE k LIKE '%knowledge%'),
  'the expert''s pitch list never mentions which statements a pitch relies on');
-- A submitted pitch cannot change its statements.
SELECT pg_temp.ok(pg_temp.svc(format('SELECT public.expert_portal_approve_pitch(%L, %L, %L, ''Ann Interview'', ''Draft relying on two statements.'')', pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), pg_temp.kid('pitch'))) ->> 'ok' = 'true',
  'the expert can approve the pitch as before');
SELECT pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_record_pitch_submission(%L, %L, ''email'')', pg_temp.U('A'), pg_temp.kid('pitch')));
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L, NULL, ARRAY[%L]::uuid[])', pg_temp.U('A'), pg_temp.kid('pitch'), 'Draft relying on two statements.', pg_temp.kid('c2')))) = 'INVALID_INPUT',
  'once the pitch is submitted its statements (and wording) can no longer be changed');

-- 7. The expert's page: scope, secrecy, waiting counts ----------------------------------------------------------------------------------------
SELECT pg_temp.signin('Bob', pg_temp.U('Bob'));
SELECT pg_temp.review('admin', 'A', pg_temp.kid('g1'), 'confirm');
SELECT pg_temp.review('admin', 'A', pg_temp.kid('g1'), 'ask_expert');
SELECT pg_temp.keep('plb', pg_temp.klistp('Bob'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('plb') -> 'items') = 1 AND pg_temp.got('plb') -> 'items' -> 0 ->> 'id' = pg_temp.kid('g1')::text,
  'Bob sees only Bob''s statement, and none of Ann''s');
SELECT pg_temp.ok(pg_temp.kreview('Bob', pg_temp.kid('c2'), 'reject') ->> 'code' = 'not_found' AND pg_temp.kreview('Bob', pg_temp.kid('c2'), 'confirm', 'Bob Interview', pg_temp.stmt(pg_temp.kid('c2'))) ->> 'code' = 'not_found'
  AND pg_temp.kreview('Bob', pg_temp.kid('c2'), 'correct', 'Bob Interview', pg_temp.stmt(pg_temp.kid('c2')), 'Bob rewrites Ann.') ->> 'code' = 'not_found'
  AND (pg_temp.k(pg_temp.kid('c2'))).expert_status = 'confirmed' AND pg_temp.stmt(pg_temp.kid('c2')) = 'Spring brings permit delays of two to four weeks.',
  'Bob cannot confirm, reject or correct Ann''s statement: the generic not found, and nothing changed');
SELECT pg_temp.ok(pg_temp.kreview('Bob', gen_random_uuid(), 'reject') ->> 'code' = 'not_found', 'an unknown statement is the same not found');
SELECT pg_temp.ok(pg_temp.svc(format('SELECT public.expert_portal_list_knowledge(%L, %L)', pg_temp.S('tokBob'), pg_temp.S('sesAnn'))) ->> 'code' IS NOT NULL
  AND (pg_temp.svc(format('SELECT public.expert_portal_list_knowledge(%L, %L)', pg_temp.S('tokBob'), pg_temp.S('sesAnn'))) ->> 'ok') IS DISTINCT FROM 'true'
  AND (pg_temp.svc(format('SELECT public.expert_portal_list_knowledge(%L, NULL)', pg_temp.S('tokBob'))) ->> 'ok') IS DISTINCT FROM 'true',
  'Ann''s session does not open Bob''s link, and no session is not enough');
SELECT pg_temp.ok(pg_temp.kreview('Bob', pg_temp.kid('g1'), 'wipe') -> 'fields' ->> 0 = 'action' AND pg_temp.kreview('Bob', pg_temp.kid('g1'), 'confirm', repeat('n', 201), 'x') -> 'fields' ->> 0 = 'typed_name',
  'an unknown action and an over-long typed name are refused by field name');
SELECT pg_temp.ok((pg_temp.k(pg_temp.kid('g1'))).expert_status = 'awaiting', 'after all those refused calls Bob''s statement is untouched');
SELECT pg_temp.keep('profb', pg_temp.profp('Bob'));
SELECT pg_temp.ok(pg_temp.got('profb') -> 'profile' ->> 'waiting_count' = '1' AND pg_temp.got('profb') -> 'profile' ->> 'waiting_knowledge' = '1' AND pg_temp.got('profb') -> 'profile' ->> 'waiting_pitches' = '0',
  'the profile''s waiting count includes the statement waiting for Bob, with both parts shown');
INSERT INTO public.expert_pitches (id, client_id, opportunity_id, entity_id) VALUES ('0fe00000-0000-4000-8000-0000000000f1', '0fe00000-0000-4000-8000-00000000000a', '0fe00000-0000-4000-8000-0000000000d2', pg_temp.U('Bob'));
SELECT pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_save_pitch_draft(%L, %L, %L)', pg_temp.U('A'), '0fe00000-0000-4000-8000-0000000000f1', 'Bob pitch text'));
SELECT pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_request_pitch_approval(%L, %L)', pg_temp.U('A'), '0fe00000-0000-4000-8000-0000000000f1'));
SELECT pg_temp.ok(pg_temp.profp('Bob') -> 'profile' ->> 'waiting_count' = '2' AND pg_temp.profp('Bob') -> 'profile' ->> 'waiting_pitches' = '1' AND pg_temp.profp('Bob') -> 'profile' ->> 'waiting_knowledge' = '1',
  'one pitch and one statement waiting make a waiting count of 2 (1 + 1)');
SELECT pg_temp.ok(pg_temp.svc(format('SELECT public.expert_portal_list_pitches(%L, %L)', pg_temp.S('tokBob'), pg_temp.S('sesBob'))) ->> 'waiting_count' = '2'
  AND pg_temp.svc(format('SELECT public.expert_portal_list_pitches(%L, %L)', pg_temp.S('tokBob'), pg_temp.S('sesBob'))) ->> 'waiting_knowledge' = '1',
  'the pitch list answers the same total and the parts');
SELECT pg_temp.keep('dec', pg_temp.svc(format('SELECT public.expert_portal_decline_pitch(%L, %L, %L, ''no thanks'')', pg_temp.S('tokBob'), pg_temp.S('sesBob'), '0fe00000-0000-4000-8000-0000000000f1')));
SELECT pg_temp.ok(pg_temp.got('dec') ->> 'waiting_count' = '1' AND pg_temp.got('dec') ->> 'waiting_knowledge' = '1', 'declining the pitch leaves the statement counted');
SELECT pg_temp.ok(pg_temp.kreview('Bob', pg_temp.kid('g1'), 'confirm', 'Bob Interview', pg_temp.stmt(pg_temp.kid('g1'))) ->> 'waiting_count' = '0', 'confirming the statement brings the count to 0');
SELECT pg_temp.ok(pg_temp.err(pg_temp.svc(format('SELECT public.expert_portal_review_knowledge(%L, %L, %L, ''confirm'', ''Bob'', ''x'')', pg_temp.S('tokBob'), pg_temp.S('sesBob'), pg_temp.kid('g1')))) IS NULL, 'the portal function accepts the documented call shape');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('admin'), format('SELECT public.expert_portal_list_knowledge(%L, %L)', pg_temp.S('tokBob'), pg_temp.S('sesBob')))) = 'SQL42501'
  AND pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.expert_portal_review_knowledge(%L, %L, %L, ''confirm'', ''Bob Interview'', ''x'')', pg_temp.S('tokBob'), pg_temp.S('sesBob'), pg_temp.kid('g1')))) = 'SQL42501'
  AND pg_temp.err(pg_temp.as_anon(format('SELECT public.expert_portal_list_knowledge(%L, %L)', pg_temp.S('tokBob'), pg_temp.S('sesBob')))) = 'SQL42501',
  'signed-in staff, agents and anonymous callers cannot call the portal functions, even with a valid link and session');
-- What the expert may never see.
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p11_secrets s WHERE pg_temp.got('pl1')::text LIKE '%' || s.s || '%' OR pg_temp.got('plb')::text LIKE '%' || s.s || '%' OR pg_temp.got('profb')::text LIKE '%' || s.s || '%'),
  'no secret appears in what the expert is given');
SELECT pg_temp.ok(pg_temp.got('pl1')::text NOT LIKE '%Call me back about the quote%' AND pg_temp.got('pl1')::text NOT LIKE '%Not what he said%' AND pg_temp.got('plb')::text NOT LIKE '%A person proposed this one%',
  'neither our notes, nor the team''s reasons, nor a never-use statement reach the expert');
SELECT pg_temp.ok(pg_temp.klistp('Ann') -> 'items' @> jsonb_build_array(jsonb_build_object('id', pg_temp.kid('c3'), 'state', 'not_right', 'reject_reason', 'We do not publish that figure')),
  'the expert still sees what they rejected, with their own reason');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.klistp('Ann') -> 'items') x WHERE (x ->> 'id') IN (pg_temp.kid('t5')::text, pg_temp.kid('t6')::text, pg_temp.kid('cn')::text)),
  'team-rejected and never-use statements are not in the expert''s list');
-- Link revoked or module paused or flag off.
UPDATE public.feature_flags SET enabled = false WHERE key = 'fulfillment_experts';
SELECT pg_temp.ok(pg_temp.klistp('Ann') ->> 'code' = 'not_found' AND pg_temp.kreview('Ann', pg_temp.kid('c2'), 'reject') ->> 'code' = 'not_found',
  'with the feature switched off the expert''s page answers not found (reads and writes)');
UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = pg_temp.U('A') AND module_key = 'authority';
SELECT pg_temp.ok(pg_temp.klistp('Ann') ->> 'code' = 'not_found', 'with the Authority module paused the page answers not found');
SELECT pg_temp.ok(pg_temp.err(pg_temp.save_iv('admin', 'A', 'Ann', 'ZZ paused')) = 'MODULE_DISABLED' AND pg_temp.err(pg_temp.klist('admin', 'A')) = 'MODULE_DISABLED'
  AND pg_temp.err(pg_temp.propose('admin', 'A', 'Ann', '[{"statement": "paused one"}]')) = 'MODULE_DISABLED' AND pg_temp.err(pg_temp.review('admin', 'A', pg_temp.kid('c2'), 'confirm')) = 'MODULE_DISABLED',
  'with the module paused every typed function is refused (MODULE_DISABLED)');
UPDATE public.client_fulfillment_modules SET state = 'active' WHERE client_id = pg_temp.U('A') AND module_key = 'authority';
SELECT pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_revoke_expert_portal_link(%L, %L)', pg_temp.U('A'), pg_temp.U('Bob')));
SELECT pg_temp.ok(pg_temp.klistp('Bob') ->> 'code' = 'not_found', 'a revoked link answers not found');

-- 8. Lists, filters, counts, tenants --------------------------------------------------------------------------------------------------------
SELECT pg_temp.keep('kl', pg_temp.klist('agent', 'A', 'Ann'));
SELECT pg_temp.ok((pg_temp.got('kl') -> 'counts' ->> 'total')::int = (SELECT count(*) FROM public.expert_knowledge_items WHERE entity_id = pg_temp.U('Ann'))
  AND (pg_temp.got('kl') -> 'counts' ->> 'usable')::int = (SELECT count(*) FROM public.expert_knowledge_items WHERE entity_id = pg_temp.U('Ann') AND is_usable)
  AND (pg_temp.got('kl') -> 'counts' ->> 'rejected')::int = (SELECT count(*) FROM public.expert_knowledge_items WHERE entity_id = pg_temp.U('Ann') AND (team_status = 'rejected' OR expert_status = 'rejected'))
  AND (pg_temp.got('kl') -> 'counts' ->> 'proposed')::int = (SELECT count(*) FROM public.expert_knowledge_items WHERE entity_id = pg_temp.U('Ann') AND team_status = 'proposed'),
  'the counts (total, usable, rejected, proposed) match the rows');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.klist('agent', 'A', 'Ann', format('{"interview_id": "%s"}', (pg_temp.got('ivA') -> 'interview' ->> 'id'))) -> 'items') >= 4
  AND jsonb_array_length(pg_temp.klist('agent', 'A', 'Bob', format('{"interview_id": "%s"}', (pg_temp.got('ivA') -> 'interview' ->> 'id'))) -> 'items') = 0
  AND (SELECT bool_and(x ->> 'team_status' = 'rejected') FROM jsonb_array_elements(pg_temp.klist('agent', 'A', 'Ann', '{"team_status": "rejected"}') -> 'items') x)
  AND (SELECT bool_and(x ->> 'item_type' = 'statistic') FROM jsonb_array_elements(pg_temp.klist('agent', 'A', 'Ann', '{"item_type": "statistic"}') -> 'items') x)
  AND jsonb_array_length(pg_temp.klist('agent', 'A', NULL, '{"topic": "record keeping"}') -> 'items') = 1,
  'the interview, team status, type and topic filters work, and the expert argument narrows the list');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.klist('agent', 'A') -> 'items') x WHERE x ->> 'client_id' <> pg_temp.U('A')::text) AND pg_temp.err(pg_temp.klist('agentB', 'A')) = 'FORBIDDEN'
  AND jsonb_array_length(pg_temp.klist('agentB', 'B') -> 'items') = 0 AND pg_temp.err(pg_temp.klist('designer', 'A')) = 'FORBIDDEN' AND pg_temp.err(pg_temp.klist('clientuser', 'A')) = 'FORBIDDEN',
  'a client''s list holds only that client''s statements, and agents, designers and client users of other clients are refused');
SELECT pg_temp.ok(pg_temp.as_(pg_temp.U('agentB'), 'SELECT count(*)::text::jsonb FROM public.expert_knowledge_items')::text = '0' AND pg_temp.as_(pg_temp.U('agentB'), 'SELECT count(*)::text::jsonb FROM public.expert_interviews')::text = '1',
  'row-level security: client B''s agent sees none of client A''s statements, and only client B''s one interview');
SELECT pg_temp.ok(pg_temp.as_(pg_temp.U('designer'), 'SELECT count(*)::text::jsonb FROM public.expert_knowledge_items')::text = '0' AND pg_temp.as_(pg_temp.U('clientuser'), 'SELECT count(*)::text::jsonb FROM public.expert_interviews')::text = '0'
  AND pg_temp.as_anon('SELECT count(*)::text::jsonb FROM public.expert_interviews') ->> 'err' = 'SQL42501',
  'a web designer and a client user read nothing from either table; anon is refused');
SELECT pg_temp.ok(pg_temp.klist('agentB', 'B') ->> 'err' IS NULL AND pg_temp.err(pg_temp.klist('agent', 'B')) = 'FORBIDDEN', 'an agent holds only its own client');

-- 9. History, audit and secrets ----------------------------------------------------------------------------------------------------------------
SELECT pg_temp.keep('hist', pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_record_history(%L, ''expert_knowledge_item'', %L)', pg_temp.U('A'), pg_temp.kid('c1'))));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('hist') -> 'entries') >= 6 AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('hist') -> 'entries') e WHERE e ->> 'actor_kind' = 'expert')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('hist') -> 'entries') e WHERE e ->> 'actor_kind' = 'agent') AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('hist') -> 'entries') e WHERE e ->> 'actor_kind' = 'admin'),
  'the history of a statement shows the expert''s, the agent''s and the admin''s changes');
SELECT pg_temp.ok(pg_temp.err(pg_temp.as_(pg_temp.U('agent'), format('SELECT public.fulfillment_record_history(%L, ''expert_interview'', %L)', pg_temp.U('A'), (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid))) = 'FORBIDDEN'
  AND jsonb_array_length(pg_temp.as_(pg_temp.U('admin'), format('SELECT public.fulfillment_record_history(%L, ''expert_interview'', %L)', pg_temp.U('A'), (pg_temp.got('ivA') -> 'interview' ->> 'id')::uuid)) -> 'entries') >= 3,
  'the history of an interview (which holds notes) is for people only');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_knowledge_items' AND actor_kind = 'expert' AND actor_id IS NULL AND after ->> 'expert_status' = 'confirmed')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_knowledge_items' AND actor_kind = 'fmm' AND actor_id = pg_temp.U('fmmA') AND after ->> 'team_status' = 'confirmed')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_knowledge_items' AND actor_kind = 'agent' AND actor_id = pg_temp.U('agent') AND before IS NULL),
  'audit rows carry the right actor kind: expert (no user id) for their confirmation, the FMM with their id for the team''s, the agent for proposals');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_knowledge_items' AND actor_kind = 'agent' AND before IS NOT NULL
    AND ((after ->> 'team_status' = 'confirmed' AND before ->> 'team_status' IS DISTINCT FROM 'confirmed')
      OR (after ->> 'expert_status' IN ('confirmed', 'awaiting') AND before ->> 'expert_status' IS DISTINCT FROM after ->> 'expert_status'))),
  'no audit row shows an agent moving a statement to confirmed or awaiting');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p11_secrets s JOIN public.fulfillment_audit_log a ON (COALESCE(a.before::text, '') || COALESCE(a.after::text, '')) LIKE '%' || s.s || '%'),
  'no token, hash, setup code, password or session appears anywhere in the audit log');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p11_secrets s WHERE pg_temp.got('kl')::text LIKE '%' || s.s || '%' OR pg_temp.got('hist')::text LIKE '%' || s.s || '%' OR pg_temp.got('pipe')::text LIKE '%' || s.s || '%'
    OR pg_temp.got('p1')::text LIKE '%' || s.s || '%' OR pg_temp.got('mlink')::text LIKE '%' || s.s || '%'),
  'no answer staff or agents get about interviews and statements contains a secret');
SELECT pg_temp.ok(pg_temp.got('kl')::text NOT LIKE '%' || (pg_temp.got('mb1') ->> 'storage_path') || '%' AND pg_temp.got('hist')::text NOT LIKE '%' || (pg_temp.got('mb3') ->> 'storage_path') || '%'
  AND pg_temp.list_iv('admin', 'A')::text NOT LIKE '%' || (pg_temp.got('mb3') ->> 'storage_path') || '%',
  'no list or history shows a storage path');
SELECT pg_temp.ok((SELECT count(*) FROM p11_secrets) >= 4, 'the secret scans above cover every token, hash, setup code, password and session this test produced');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_portal_links' AND (after::text LIKE '%county%' OR after::text LIKE '%permit%')),
  'statement text never lands in the link audit entries');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p11_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
