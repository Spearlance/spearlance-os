-- Behaviour, isolation and secrecy test for 20261213110000_fulfillment_expert_portal.
--
-- Self-contained: creates synthetic clients, people, agent accounts and experts INSIDE a
-- transaction, exercises the closed tables and the public (service_role) and people
-- (authenticated) functions as each caller, and rolls back. Nothing is kept. Any failed
-- expectation raises 'FAILED: <what>'. A clean run ends by raising
-- 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f900000-0000-4000-8000-00000000000a', 'ZZ Portal Test A', 'https://zz-p9a.invalid'),
  ('0f900000-0000-4000-8000-00000000000b', 'ZZ Portal Test B', 'https://zz-p9b.invalid'),
  ('0f900000-0000-4000-8000-00000000000c', 'ZZ Portal Test C', 'https://zz-p9c.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f900000-0000-4000-8000-000000000001', 'p9-admin@test.invalid',    '{"role":"admin"}'),
  ('0f900000-0000-4000-8000-000000000002', 'p9-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f900000-0000-4000-8000-000000000003', 'p9-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f900000-0000-4000-8000-000000000004', 'p9-client-a@test.invalid', '{"role":"client"}'),
  ('0f900000-0000-4000-8000-000000000005', 'p9-agent-a@test.invalid',  '{"role":"client"}'),
  ('0f900000-0000-4000-8000-000000000006', 'p9-fmm-b@test.invalid',    '{"role":"fmm"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0f900000-0000-4000-8000-00000000000a'::uuid, '0f900000-0000-4000-8000-00000000000c'::uuid] WHERE id IN ('0f900000-0000-4000-8000-000000000002', '0f900000-0000-4000-8000-000000000003', '0f900000-0000-4000-8000-000000000004');
UPDATE public.profiles SET associated_client_ids = ARRAY['0f900000-0000-4000-8000-00000000000b'::uuid] WHERE id = '0f900000-0000-4000-8000-000000000006';

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES ('0f900000-0000-4000-8000-000000000005', 'zz-p9-agent-a', 'Portal test agent A');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('0f900000-0000-4000-8000-000000000005', '0f900000-0000-4000-8000-00000000000a');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f900000-0000-4000-8000-00000000000a', 'authority', 'active'), ('0f900000-0000-4000-8000-00000000000b', 'authority', 'active'), ('0f900000-0000-4000-8000-00000000000c', 'authority', 'paused');

-- Experts are inserted through the ordinary table: the trigger must create their links.
INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary, role_title) VALUES
  ('0f900000-0000-4000-8000-0000000000a1', '0f900000-0000-4000-8000-00000000000a', 'business', 'ZZ Test Business A', true, NULL),
  ('0f900000-0000-4000-8000-0000000000a2', '0f900000-0000-4000-8000-00000000000a', 'expert', 'ZZ Ann Portal', false, 'Owner'),
  ('0f900000-0000-4000-8000-0000000000a3', '0f900000-0000-4000-8000-00000000000a', 'expert', 'ZZ Bob Portal', false, NULL),
  ('0f900000-0000-4000-8000-0000000000a4', '0f900000-0000-4000-8000-00000000000a', 'expert', 'ZZ Eve Portal', false, NULL),
  ('0f900000-0000-4000-8000-0000000000a8', '0f900000-0000-4000-8000-00000000000a', 'expert', 'ZZ Fay Portal', false, NULL),
  ('0f900000-0000-4000-8000-0000000000b1', '0f900000-0000-4000-8000-00000000000b', 'expert', 'ZZ Bea Portal', false, NULL),
  ('0f900000-0000-4000-8000-0000000000c1', '0f900000-0000-4000-8000-00000000000c', 'expert', 'ZZ Cat Portal', false, NULL);
INSERT INTO public.client_contacts (id, client_id, full_name, client_contact_role, client_contact_email, phone) VALUES
  ('0f900000-0000-4000-8000-0000000000a7', '0f900000-0000-4000-8000-00000000000a', 'ZZ Contact Ann', 'Owner', 'zz-private-contact@p9.invalid', '555-0142-ZZ');
INSERT INTO public.authority_expert_details (client_id, entity_id, short_bio, client_contact_id, verification_status, onboarding_stage)
  VALUES ('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2', 'Ann bio', '0f900000-0000-4000-8000-0000000000a7', 'verified', 'invited');
-- Records of Ann (one verified), of Bob and of Bea, written as the owner.
INSERT INTO public.authority_credentials (id, client_id, entity_id, credential_name, issuer, verification_status, evidence_url) VALUES
  ('0f900000-0000-4000-8000-0000000000d1', '0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2', 'ZZ Ann Licence', 'ZZ Board', 'verified', 'https://example.invalid/ann'),
  ('0f900000-0000-4000-8000-0000000000d2', '0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a3', 'ZZ Bob Secret Licence', 'ZZ Board', 'needs_review', NULL),
  ('0f900000-0000-4000-8000-0000000000d3', '0f900000-0000-4000-8000-00000000000b', '0f900000-0000-4000-8000-0000000000b1', 'ZZ Bea Licence', 'ZZ Board', 'needs_review', NULL);
INSERT INTO public.authority_memberships (id, client_id, entity_id, organization, verification_status) VALUES
  ('0f900000-0000-4000-8000-0000000000e1', '0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2', 'ZZ Ann Guild', 'verified'),
  ('0f900000-0000-4000-8000-0000000000e2', '0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a3', 'ZZ Bob Guild', 'needs_review');
INSERT INTO public.authority_entity_profiles (id, client_id, entity_id, platform_name, profile_url, verification_status) VALUES
  ('0f900000-0000-4000-8000-0000000000f1', '0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2', 'ZZ Ann LinkedIn', 'https://example.invalid/in/ann', 'verified'),
  ('0f900000-0000-4000-8000-0000000000f2', '0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a3', 'ZZ Bob LinkedIn', 'https://example.invalid/in/bob', 'needs_review');
INSERT INTO public.expert_permissions (client_id, entity_id, permission_type, evidence_url, scope_note) VALUES
  ('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2', 'name_and_likeness', 'https://example.invalid/evidence-secret', 'zz scope secret');
INSERT INTO public.media_features (client_id, entity_id, publication, feature_url) VALUES
  ('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2', 'ZZ Ann Gazette', 'https://example.invalid/ann-story'),
  ('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a3', 'ZZ Bob Gazette', 'https://example.invalid/bob-story');

CREATE TEMP TABLE p9_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p9_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
CREATE TEMP TABLE p9_secrets (s text PRIMARY KEY) ON COMMIT DROP;
GRANT ALL ON p9_results, p9_out, p9_secrets TO authenticated, anon, service_role;
GRANT USAGE ON SEQUENCE p9_results_n_seq TO authenticated, anon, service_role;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p9_results (check_name) VALUES (label);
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
  INSERT INTO p9_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p9_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.S(_k text) RETURNS text LANGUAGE sql AS $$ SELECT v #>> '{}' FROM p9_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.secret(_s text) RETURNS void LANGUAGE sql AS $$ INSERT INTO p9_secrets (s) VALUES (_s) ON CONFLICT DO NOTHING $$;
-- Loads the active link's token and setup code (as the owner) under a short name; registers every secret.
CREATE OR REPLACE FUNCTION pg_temp.load(_name text, _entity uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE l record;
BEGIN
  SELECT * INTO l FROM public.expert_portal_links WHERE entity_id = _entity AND status = 'active';
  PERFORM pg_temp.keep('tok' || _name, to_jsonb(l.token));
  PERFORM pg_temp.keep('setup' || _name, to_jsonb(l.setup_code));
  PERFORM pg_temp.secret(l.token);
  PERFORM pg_temp.secret(l.token_hash);
  PERFORM pg_temp.secret(l.setup_code);
END $$;

--   A = ...0a (authority active)  B = ...0b  C = ...0c (authority paused)
--   admin 001, FMM for A and C 002, web designer 003, client user 004, agent A 005, FMM for B 006
--   experts: A has Ann (a2), Bob (a3), Eve (a4), Fay (a8) and a business (a1); B has Bea (b1); C has Cat (c1)

-- 0. Structure and privileges ---------------------------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN
  ('public.expert_portal_links'::regclass, 'public.expert_portal_link_hits'::regclass, 'public.expert_portal_sessions'::regclass, 'public.expert_portal_attempts'::regclass)),
  'row-level security is on for the four closed tables');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid IN
  ('public.expert_portal_links'::regclass, 'public.expert_portal_link_hits'::regclass, 'public.expert_portal_sessions'::regclass, 'public.expert_portal_attempts'::regclass)),
  'the closed tables have no policy at all');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r, unnest(ARRAY['expert_portal_links', 'expert_portal_link_hits', 'expert_portal_sessions', 'expert_portal_attempts']) t
   WHERE has_table_privilege(r, 'public.' || t, 'SELECT') OR has_table_privilege(r, 'public.' || t, 'INSERT') OR has_table_privilege(r, 'public.' || t, 'UPDATE') OR has_table_privilege(r, 'public.' || t, 'DELETE')),
  'anon, authenticated and service_role hold no privilege on the closed tables');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid IN ('public.expert_portal_links'::regclass, 'public.expert_portal_sessions'::regclass, 'public.expert_portal_attempts'::regclass) AND NOT tgisinternal),
  'no audit trigger is attached to the closed tables, so a token can never be copied into the audit log');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.expert_portal_check(text)', 'public.expert_portal_sign_in(text,text)', 'public.expert_portal_set_password(text,text,text)', 'public.expert_portal_sign_out(text,text)',
    'public.expert_portal_submit_onboarding(text,text)', 'public.expert_portal_get_profile(text,text)', 'public.expert_portal_update_profile(text,text,jsonb)',
    'public.expert_portal_save_credential(text,text,uuid,jsonb)', 'public.expert_portal_save_membership(text,text,uuid,jsonb)', 'public.expert_portal_save_profile_url(text,text,uuid,jsonb)']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') OR NOT has_function_privilege('service_role', f, 'EXECUTE')),
  'the ten public portal functions can be executed by service_role only (not by anon or authenticated)');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ff\_portal\_%'
   AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE'))),
  'every internal ff_portal_* helper is executable by no API role');
SELECT pg_temp.ok(has_function_privilege('authenticated', 'public.fulfillment_get_expert_portal_link(uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.fulfillment_regenerate_expert_portal_link(uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.fulfillment_revoke_expert_portal_link(uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.fulfillment_reset_expert_portal_password(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fulfillment_get_expert_portal_link(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.fulfillment_get_expert_portal_link(uuid,uuid)', 'EXECUTE'),
  'the four people functions are for signed-in callers only (each checks admin or FMM inside)');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'expert_portal_links_one_active' AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%status%'),
  'a partial unique index allows one active link per expert');

-- 1. Auto-create, token shape, backfill ---------------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*) FROM public.expert_portal_links WHERE status = 'active' AND entity_id IN
  ('0f900000-0000-4000-8000-0000000000a2', '0f900000-0000-4000-8000-0000000000a3', '0f900000-0000-4000-8000-0000000000a4', '0f900000-0000-4000-8000-0000000000a8', '0f900000-0000-4000-8000-0000000000b1', '0f900000-0000-4000-8000-0000000000c1')) = 6
  AND NOT EXISTS (SELECT 1 FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a1'),
  'inserting an expert creates exactly one active link; a business gets none');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.expert_portal_links WHERE status = 'active' AND
  (length(token) < 43 OR token !~ '^[A-Za-z0-9_-]+$' OR token_hash <> encode(sha256(convert_to(token, 'UTF8')), 'hex') OR setup_code !~ '^[A-HJ-KM-NP-Z2-9]{10}$' OR (password_hash IS NOT NULL AND password_set_at IS NULL))),
  'every active link has a 43+ character URL-safe token, its SHA-256 hash, a 10-character setup code from the unambiguous alphabet and no password hash without a set date (a link whose expert already chose a password, like seeded Dev data, is allowed)');
SELECT pg_temp.ok((SELECT count(DISTINCT token) = count(*) FROM public.expert_portal_links WHERE status = 'active'),
  'tokens are unique');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.authority_entities x WHERE x.entity_type = 'expert'
   AND NOT EXISTS (SELECT 1 FROM public.expert_portal_links l WHERE l.entity_id = x.id AND l.status = 'active')),
  'the backfill and the trigger together left no expert without an active link');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.expert_portal_links (client_id, entity_id, token, token_hash) VALUES ('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2', repeat('a', 43), repeat('b', 64))$q$) = '23505',
  'a second active link for the same expert is refused by the database');
INSERT INTO public.authority_entities (id, client_id, entity_type, name) VALUES ('0f900000-0000-4000-8000-0000000000a5', '0f900000-0000-4000-8000-00000000000a', 'business', 'ZZ Dan Portal');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a5'), 'a second business entity gets no link');
UPDATE public.authority_entities SET entity_type = 'expert' WHERE id = '0f900000-0000-4000-8000-0000000000a5';
SELECT pg_temp.ok((SELECT count(*) FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a5' AND status = 'active') = 1, 'turning a business into an expert creates the link');
UPDATE public.authority_entities SET entity_type = 'business' WHERE id = '0f900000-0000-4000-8000-0000000000a5';
SELECT pg_temp.ok((SELECT count(*) FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a5' AND status = 'active') = 0
  AND EXISTS (SELECT 1 FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a5' AND status = 'revoked' AND token IS NULL AND setup_code IS NULL AND revoked_at IS NOT NULL),
  'an entity that stops being an expert loses its link: revoked, token and setup code wiped');

SELECT pg_temp.load('Ann', '0f900000-0000-4000-8000-0000000000a2');
SELECT pg_temp.load('Bob', '0f900000-0000-4000-8000-0000000000a3');
SELECT pg_temp.load('Eve', '0f900000-0000-4000-8000-0000000000a4');
SELECT pg_temp.load('Fay', '0f900000-0000-4000-8000-0000000000a8');
SELECT pg_temp.load('Bea', '0f900000-0000-4000-8000-0000000000b1');
SELECT pg_temp.load('Cat', '0f900000-0000-4000-8000-0000000000c1');
SELECT pg_temp.keep('unknown', to_jsonb(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_')));

-- 2. The token alone reveals nothing ----------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('chk', public.expert_portal_check(pg_temp.S('tokAnn')));
SELECT pg_temp.keep('chk_unknown', public.expert_portal_check(pg_temp.S('unknown')));
SELECT pg_temp.keep('chk_short', public.expert_portal_check('short'));
SELECT pg_temp.keep('chk_null', public.expert_portal_check(NULL));
SELECT pg_temp.ok(pg_temp.got('chk') = '{"ok": true, "state": "setup_required"}'::jsonb, 'a valid link with no password yet says only that setup is required');
SELECT pg_temp.ok(pg_temp.got('chk')::text !~* 'zz|ann|portal' , 'the check answer holds no name');
SELECT pg_temp.ok(pg_temp.got('chk_unknown') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('chk_short') = pg_temp.got('chk_unknown') AND pg_temp.got('chk_null') = pg_temp.got('chk_unknown'),
  'unknown, malformed and missing tokens all get the same not_found answer');
SELECT pg_temp.keep('gp0', public.expert_portal_get_profile(pg_temp.S('tokAnn'), NULL));
SELECT pg_temp.keep('gp1', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('unknown')));
SELECT pg_temp.ok(pg_temp.got('gp0') = '{"ok": false, "code": "unauthorized"}'::jsonb AND pg_temp.got('gp1') = pg_temp.got('gp0'),
  'with the token but no session (or a made-up one) nothing is returned, only unauthorized');
SELECT pg_temp.keep('us0', public.expert_portal_update_profile(pg_temp.S('tokAnn'), NULL, '{"short_bio":"x"}'));
SELECT pg_temp.keep('us1', public.expert_portal_save_credential(pg_temp.S('tokAnn'), NULL, NULL, '{"credential_name":"ZZ Sneaky","issuer":"x"}'));
SELECT pg_temp.keep('us2', public.expert_portal_save_membership(pg_temp.S('tokAnn'), NULL, NULL, '{"organization":"ZZ Sneaky"}'));
SELECT pg_temp.keep('us3', public.expert_portal_save_profile_url(pg_temp.S('tokAnn'), NULL, NULL, '{"platform_name":"ZZ Sneaky","profile_url":"https://example.invalid/x"}'));
SELECT pg_temp.keep('us4', public.expert_portal_submit_onboarding(pg_temp.S('tokAnn'), NULL));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('us0') = pg_temp.got('gp0') AND pg_temp.got('us1') = pg_temp.got('gp0') AND pg_temp.got('us2') = pg_temp.got('gp0')
  AND pg_temp.got('us3') = pg_temp.got('gp0') AND pg_temp.got('us4') = pg_temp.got('gp0'),
  'every data action (update, three saves, submit) is refused without a session');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.authority_credentials WHERE credential_name = 'ZZ Sneaky')
  AND NOT EXISTS (SELECT 1 FROM public.authority_memberships WHERE organization = 'ZZ Sneaky')
  AND NOT EXISTS (SELECT 1 FROM public.authority_entity_profiles WHERE platform_name = 'ZZ Sneaky')
  AND (SELECT short_bio FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2') = 'Ann bio',
  'the refused data actions wrote nothing');

-- 3. First-time setup: setup code and password ------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('si_none', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'anything at all 123'));
SELECT pg_temp.keep('sp_wrong', public.expert_portal_set_password(pg_temp.S('tokAnn'), 'WRONGCODE2', 'a long enough passphrase 1'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('si_none') = '{"ok": false, "code": "invalid_credentials"}'::jsonb AND pg_temp.got('sp_wrong') = pg_temp.got('si_none'),
  'signing in before a password exists, and a wrong setup code, give the same generic invalid_credentials');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('sp_short', public.expert_portal_set_password(pg_temp.S('tokAnn'), pg_temp.S('setupAnn'), 'short pw 1'));
SELECT pg_temp.keep('sp_name', public.expert_portal_set_password(pg_temp.S('tokAnn'), pg_temp.S('setupAnn'), 'my portal secret phrase 7'));
SELECT pg_temp.keep('sp_nameFull', public.expert_portal_set_password(pg_temp.S('tokAnn'), pg_temp.S('setupAnn'), 'zz-ann-portal-is-great'));
SELECT pg_temp.keep('sp_long', public.expert_portal_set_password(pg_temp.S('tokAnn'), pg_temp.S('setupAnn'), repeat('x', 201)));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('sp_short') = '{"ok": false, "code": "invalid", "fields": ["password"]}'::jsonb AND pg_temp.got('sp_long') = pg_temp.got('sp_short'),
  'a password under 12 or over 200 characters is refused (field name only)');
SELECT pg_temp.ok(pg_temp.got('sp_name') = pg_temp.got('sp_short') AND pg_temp.got('sp_nameFull') = pg_temp.got('sp_short'),
  'a password that contains the expert''s name (whole name or a name word of 4+ letters) is refused');
SELECT pg_temp.ok((SELECT setup_code IS NOT NULL AND password_hash IS NULL FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND status = 'active'),
  'refused passwords do not consume the setup code');
SELECT pg_temp.ok((SELECT count(*) FROM public.expert_portal_attempts a JOIN public.expert_portal_links l ON l.id = a.link_id WHERE l.entity_id = '0f900000-0000-4000-8000-0000000000a2') = 2,
  'only the wrong-credential attempts were counted as failures (2), not the rule refusals');
SELECT pg_temp.secret('correct horse battery 91');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('sp_ok', public.expert_portal_set_password(' ' || lower(pg_temp.S('tokAnn') ) , lower(pg_temp.S('setupAnn')), 'correct horse battery 91'));
SELECT pg_temp.keep('sp_ok2', public.expert_portal_set_password(pg_temp.S('tokAnn'), ' ' || lower(pg_temp.S('setupAnn')) || ' ', 'correct horse battery 91'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('sp_ok') = '{"ok": false, "code": "not_found"}'::jsonb, 'a token with the wrong case or spaces is simply not found (tokens are exact)');
SELECT pg_temp.ok((pg_temp.got('sp_ok2')->>'ok')::boolean AND length(pg_temp.got('sp_ok2')->>'session') = 43 AND pg_temp.got('sp_ok2')->>'expires_at' IS NOT NULL,
  'the right setup code (any case, spaces trimmed) and a good password sign the expert in: a 43-character session token');
SELECT pg_temp.secret(pg_temp.got('sp_ok2')->>'session');
SELECT pg_temp.keep('sesAnn', pg_temp.got('sp_ok2')->'session');
SELECT pg_temp.ok(NOT (pg_temp.got('sp_ok2') ? 'password' OR pg_temp.got('sp_ok2')::text ~* 'hash|setup|crypt|\$2'),
  'the setup answer carries no password, hash or setup code');
SELECT pg_temp.ok((SELECT setup_code IS NULL AND password_hash LIKE '$2a$12$%' AND password_set_at IS NOT NULL AND last_signin_at IS NOT NULL
                     AND NOT (password_hash = 'correct horse battery 91')
                     AND NOT (l::text LIKE '%correct horse battery 91%')
                    FROM public.expert_portal_links l WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND status = 'active'),
  'the setup code is consumed (null); the password is stored only as a bcrypt cost-12 hash, never in the clear');
SELECT pg_temp.ok((SELECT s.token_hash = encode(sha256(convert_to(pg_temp.S('sesAnn'), 'UTF8')), 'hex') AND NOT (s::text LIKE '%' || pg_temp.S('sesAnn') || '%') AND s.expires_at > now() + interval '11 hours 59 minutes' AND s.expires_at <= now() + interval '12 hours'
                    FROM public.expert_portal_sessions s JOIN public.expert_portal_links l ON l.id = s.link_id WHERE l.entity_id = '0f900000-0000-4000-8000-0000000000a2' AND s.revoked_at IS NULL),
  'the session is stored only as its SHA-256 hash and lasts 12 hours');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('sp_again', public.expert_portal_set_password(pg_temp.S('tokAnn'), pg_temp.S('setupAnn'), 'another good passphrase 22'));
SELECT pg_temp.keep('si_bad', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'not the password at all 1'));
SELECT pg_temp.keep('si_ok', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'correct horse battery 91'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('sp_again') = '{"ok": false, "code": "invalid_credentials"}'::jsonb, 'the setup code works once: used again it is an ordinary wrong credential');
SELECT pg_temp.ok(pg_temp.got('si_bad') = pg_temp.got('sp_again') AND (pg_temp.got('si_ok')->>'ok')::boolean AND pg_temp.got('si_ok')->>'session' <> pg_temp.S('sesAnn'),
  'a wrong password is the same generic answer; the right password signs in with a fresh session');
SELECT pg_temp.secret(pg_temp.got('si_ok')->>'session');
SELECT pg_temp.keep('sesAnn2', pg_temp.got('si_ok')->'session');

-- 4. Sessions ---------------------------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('prof', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
SELECT pg_temp.keep('prof_bob', public.expert_portal_get_profile(pg_temp.S('tokBob'), pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('prof')->>'ok')::boolean AND pg_temp.got('prof')->'profile'->'expert'->>'name' = 'ZZ Ann Portal' AND pg_temp.got('prof')->'profile'->>'business_name' = 'ZZ Portal Test A',
  'with the token and a live session the expert sees their own profile and the client''s business name');
SELECT pg_temp.ok(pg_temp.got('prof_bob') = '{"ok": false, "code": "unauthorized"}'::jsonb, 'a session of one expert does not work with another expert''s link');
UPDATE public.expert_portal_sessions SET expires_at = now() - interval '1 minute' WHERE token_hash = encode(sha256(convert_to(pg_temp.S('sesAnn'), 'UTF8')), 'hex');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('exp', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
SELECT pg_temp.keep('live', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn2')));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('exp') = '{"ok": false, "code": "unauthorized"}'::jsonb AND (pg_temp.got('live')->>'ok')::boolean, 'an expired session is refused; another live session still works');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('so', public.expert_portal_sign_out(pg_temp.S('tokAnn'), pg_temp.S('sesAnn2')));
SELECT pg_temp.keep('after_so', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn2')));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('so') = '{"ok": true}'::jsonb AND pg_temp.got('after_so') = '{"ok": false, "code": "unauthorized"}'::jsonb, 'sign_out revokes the session at once');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('si_ok3', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'correct horse battery 91'));
RESET ROLE;
SELECT pg_temp.secret(pg_temp.got('si_ok3')->>'session');
SELECT pg_temp.keep('sesAnn', pg_temp.got('si_ok3')->'session');

-- 5. What the expert may see ------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('prof', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(pg_temp.got('prof')->'profile') k)
  = ARRAY['approvals', 'business_name', 'credentials', 'details', 'expert', 'images', 'media_features', 'memberships', 'onboarding_submitted', 'permissions', 'profile_links', 'waiting_count', 'waiting_knowledge', 'waiting_pitches'],
  'the profile has exactly the agreed sections (images were added in 20261213130000, waiting_count in 20261213140000, waiting_pitches and waiting_knowledge in 20261213150000)');
SELECT pg_temp.ok((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(pg_temp.got('prof')->'profile'->'details') k) = ARRAY['availability_notes', 'headshot_url', 'long_bio', 'preferred_topics', 'review', 'short_bio'],
  'the details carry bios, headshot, topics, availability and a plain review label: no onboarding stage, contact or verification fields');
SELECT pg_temp.ok(pg_temp.got('prof')->'profile'->>'onboarding_submitted' = 'false' AND jsonb_array_length(pg_temp.got('prof')->'profile'->'approvals') = 0, 'onboarding is not submitted yet; approvals is an empty list');
SELECT pg_temp.ok(pg_temp.got('prof')::text !~* 'zz bob|bob|zz bea|zz-private-contact|555-0142|ZZ Contact|ZZ Test Business|evidence-secret|zz scope secret|client_id|entity_id|verification_status|verified_by|client_contact',
  'nothing about any other expert, any other client, a contact, the business entity, permission evidence or scope, or verification internals appears');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('prof')->'profile'->'credentials') = 1 AND jsonb_array_length(pg_temp.got('prof')->'profile'->'memberships') = 1
  AND jsonb_array_length(pg_temp.got('prof')->'profile'->'profile_links') = 1 AND jsonb_array_length(pg_temp.got('prof')->'profile'->'media_features') = 1
  AND jsonb_array_length(pg_temp.got('prof')->'profile'->'permissions') = 1,
  'only Ann''s own credentials, memberships, profile links, media features and permissions are listed');
SELECT pg_temp.ok((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(pg_temp.got('prof')->'profile'->'permissions'->0) k) = ARRAY['expires_on', 'granted_on', 'permission_type', 'status']
  AND pg_temp.got('prof')->'profile'->'permissions'->0->>'status' = 'in_force',
  'a permission shows type, status and dates only');
SELECT pg_temp.ok(pg_temp.got('prof')->'profile'->'credentials'->0->>'review' = 'confirmed' AND pg_temp.got('prof')->'profile'->'memberships'->0->>'review' = 'confirmed'
  AND pg_temp.got('prof')->'profile'->'details'->>'review' = 'confirmed' AND pg_temp.got('prof')->'profile'->'expert'->>'review' = 'awaiting_review',
  'verified records read "confirmed", the others "awaiting_review"');

-- 6. Writes through the link ------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('w1', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'),
  '{"role_title":"  Founder ","short_bio":"I build roofs.","long_bio":"Longer story.","headshot_url":"HTTPS://Example.INVALID/Photos/ann.jpg/#frag","preferred_topics":["  Roofing ","roof repair","Roofing","","Storm damage"],"availability_notes":"Weekdays"}'));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('w1')->>'ok')::boolean AND pg_temp.got('w1')->'profile'->'details'->>'short_bio' = 'I build roofs.' AND pg_temp.got('w1')->'profile'->'expert'->>'role_title' = 'Founder'
  AND pg_temp.got('w1')->'profile'->'details'->>'headshot_url' = 'https://example.invalid/Photos/ann.jpg'
  AND pg_temp.got('w1')->'profile'->'details'->'preferred_topics' = '["Roofing","roof repair","Storm damage"]'::jsonb,
  'the expert updates role title, bios, headshot (normalized), topics (trimmed, de-duplicated) and availability');
SELECT pg_temp.ok((SELECT d.data_source = 'expert_portal' AND d.verification_status = 'self_reported' AND d.verified_by IS NULL AND d.created_by IS NULL FROM public.authority_expert_details d WHERE d.entity_id = '0f900000-0000-4000-8000-0000000000a2')
  AND (SELECT e.data_source = 'expert_portal' AND e.verification_status = 'self_reported' AND e.verified_by IS NULL FROM public.authority_entities e WHERE e.id = '0f900000-0000-4000-8000-0000000000a2'),
  'the touched details and entity rows say expert_portal and self_reported, with no verifier: an expert''s edit to a verified record un-verifies it');
SELECT pg_temp.ok((SELECT onboarding_stage = 'invited' AND client_contact_id = '0f900000-0000-4000-8000-0000000000a7' FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2'),
  'the update did not touch the onboarding stage or the contact link');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('w_unk', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '{"short_bio":"fine","onboarding_stage":"ready","client_contact_id":null,"verification_status":"verified","verified_by":"x","data_source":"x","name":"Renamed"}'));
SELECT pg_temp.keep('w_hs', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '{"headshot_url":"javascript:alert(1)"}'));
SELECT pg_temp.keep('w_hs2', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '{"headshot_url":"https://u:p@example.invalid/x.jpg"}'));
SELECT pg_temp.keep('w_hs3', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '{"headshot_url":"https://exa mple.invalid/x.jpg"}'));
SELECT pg_temp.keep('w_len', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), jsonb_build_object('short_bio', repeat('x', 601), 'availability_notes', repeat('y', 2001))));
SELECT pg_temp.keep('w_top', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), jsonb_build_object('preferred_topics', (SELECT jsonb_agg('t' || g) FROM generate_series(1, 21) g))));
SELECT pg_temp.keep('w_top2', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), jsonb_build_object('preferred_topics', jsonb_build_array(repeat('z', 101)))));
SELECT pg_temp.keep('w_type', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '{"short_bio":123}'));
SELECT pg_temp.keep('w_empty', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '{}'));
SELECT pg_temp.keep('w_600', public.expert_portal_update_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), jsonb_build_object('short_bio', repeat('x', 600))));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('w_unk')->>'code' = 'invalid' AND pg_temp.got('w_unk')->'fields' = '["client_contact_id","data_source","name","onboarding_stage","verification_status","verified_by"]'::jsonb,
  'arbitrary columns (stage, contact, verification, source, name) are refused by name, and nothing is applied');
SELECT pg_temp.ok((SELECT short_bio = repeat('x', 600) AND onboarding_stage = 'invited' FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2')
  AND (SELECT name = 'ZZ Ann Portal' FROM public.authority_entities WHERE id = '0f900000-0000-4000-8000-0000000000a2'),
  'a refused update leaves every column as it was');
SELECT pg_temp.ok(pg_temp.got('w_hs')->'fields' = '["headshot_url"]'::jsonb AND pg_temp.got('w_hs2')->'fields' = '["headshot_url"]'::jsonb AND pg_temp.got('w_hs3')->'fields' = '["headshot_url"]'::jsonb,
  'javascript: addresses, addresses with a user name and password, and addresses with spaces are refused');
SELECT pg_temp.ok(pg_temp.got('w_len')->'fields' = '["availability_notes","short_bio"]'::jsonb AND pg_temp.got('w_top')->'fields' = '["preferred_topics"]'::jsonb
  AND pg_temp.got('w_top2')->'fields' = '["preferred_topics"]'::jsonb AND pg_temp.got('w_type')->'fields' = '["short_bio"]'::jsonb AND pg_temp.got('w_empty')->>'code' = 'invalid'
  AND (pg_temp.got('w_600')->>'ok')::boolean,
  'length limits match the table (600-character short bio ok, 601 refused, 21 topics, 101-character topic, wrong type, empty patch)');
-- Re-verify as staff, then the expert edits a credential.
UPDATE public.authority_credentials SET verification_status = 'verified', verified_by = '0f900000-0000-4000-8000-000000000001', last_verified_at = now() WHERE id = '0f900000-0000-4000-8000-0000000000d1';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('c_new', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL,
  '{"credential_name":"  ZZ New Cert ","issuer":"ZZ Issuer","credential_type":"certification","credential_number":"N-1","credential_status":"active","issued_date":"2024-01-31","expiry_date":"2026-01-31","evidence_url":"HTTPS://Example.INVALID/Cert/"}'));
SELECT pg_temp.keep('c_edit', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '0f900000-0000-4000-8000-0000000000d1', '{"credential_status":"expired"}'));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('c_new')->>'ok')::boolean AND (SELECT credential_name = 'ZZ New Cert' AND data_source = 'expert_portal' AND verification_status = 'self_reported' AND verified_by IS NULL AND created_by IS NULL
                     AND evidence_url = 'https://example.invalid/Cert' AND credential_id = 'N-1' AND issued_date = DATE '2024-01-31'
                    FROM public.authority_credentials WHERE id = (pg_temp.got('c_new')->>'saved_id')::uuid AND entity_id = '0f900000-0000-4000-8000-0000000000a2'),
  'a new credential is created for the expert: expert_portal, self_reported, no verifier, no creator, address normalized');
SELECT pg_temp.ok((SELECT credential_status = 'expired' AND verification_status = 'self_reported' AND verified_by IS NULL AND data_source = 'expert_portal' AND credential_name = 'ZZ Ann Licence'
                    FROM public.authority_credentials WHERE id = '0f900000-0000-4000-8000-0000000000d1'),
  'marking a credential expired works, and an edit to a verified credential un-verifies it');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('c_bad1', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"credential_name":"x"}'));
SELECT pg_temp.keep('c_bad2', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"credential_name":"x","issuer":"y","credential_type":"magic","verification_status":"verified","entity_id":"0f900000-0000-4000-8000-0000000000a3","client_id":"0f900000-0000-4000-8000-00000000000b"}'));
SELECT pg_temp.keep('c_bad3', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"credential_name":"x","issuer":"y","issued_date":"2025-02-30","expiry_date":"soon"}'));
SELECT pg_temp.keep('c_bad4', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"credential_name":"x","issuer":"y","issued_date":"2025-01-01","expiry_date":"2024-01-01"}'));
SELECT pg_temp.keep('c_dup', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"credential_name":"zz new cert","issuer":"zz issuer","issued_date":"2024-01-31"}'));
SELECT pg_temp.keep('c_bobs', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '0f900000-0000-4000-8000-0000000000d2', '{"credential_name":"Hijacked"}'));
SELECT pg_temp.keep('c_beas', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '0f900000-0000-4000-8000-0000000000d3', '{"credential_name":"Hijacked"}'));
SELECT pg_temp.keep('c_none', public.expert_portal_save_credential(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), gen_random_uuid(), '{"credential_name":"Hijacked"}'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('c_bad1')->'fields' = '["issuer"]'::jsonb AND pg_temp.got('c_bad2')->'fields' = '["client_id","credential_type","entity_id","verification_status"]'::jsonb
  AND pg_temp.got('c_bad3')->'fields' = '["expiry_date","issued_date"]'::jsonb AND pg_temp.got('c_bad4')->'fields' = '["expiry_date"]'::jsonb AND pg_temp.got('c_dup')->'fields' = '["credential_name"]'::jsonb,
  'credentials are validated on the server: required fields, enums, unknown columns, impossible dates, expiry before issue, duplicates');
SELECT pg_temp.ok(pg_temp.got('c_bobs') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('c_beas') = pg_temp.got('c_bobs') AND pg_temp.got('c_none') = pg_temp.got('c_bobs'),
  'editing another expert''s credential, another client''s credential, or one that does not exist gets the same not_found');
SELECT pg_temp.ok((SELECT credential_name FROM public.authority_credentials WHERE id = '0f900000-0000-4000-8000-0000000000d2') = 'ZZ Bob Secret Licence'
  AND (SELECT credential_name FROM public.authority_credentials WHERE id = '0f900000-0000-4000-8000-0000000000d3') = 'ZZ Bea Licence',
  'the cross-record edits changed nothing');

DELETE FROM public.expert_portal_link_hits; -- the rate limit has its own checks below
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('m_new', public.expert_portal_save_membership(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"organization":" ZZ Chamber ","relationship_type":"board","membership_status":"active"}'));
SELECT pg_temp.keep('m_edit', public.expert_portal_save_membership(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '0f900000-0000-4000-8000-0000000000e1', '{"membership_status":"lapsed"}'));
SELECT pg_temp.keep('m_dup', public.expert_portal_save_membership(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"organization":"zz chamber","relationship_type":"board"}'));
SELECT pg_temp.keep('m_bad', public.expert_portal_save_membership(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"organization":"","membership_status":"gone","entity_id":"x"}'));
SELECT pg_temp.keep('m_bobs', public.expert_portal_save_membership(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '0f900000-0000-4000-8000-0000000000e2', '{"membership_status":"lapsed"}'));
SELECT pg_temp.keep('p_new', public.expert_portal_save_profile_url(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"platform_name":"ZZ Podcast","profile_type":"podcast_profile","profile_url":"HTTPS://Example.INVALID/Pod/"}'));
SELECT pg_temp.keep('p_edit', public.expert_portal_save_profile_url(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '0f900000-0000-4000-8000-0000000000f1', '{"profile_url":"https://example.invalid/in/ann-new"}'));
SELECT pg_temp.keep('p_dup', public.expert_portal_save_profile_url(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"platform_name":"Dup","profile_url":"https://example.invalid/Pod"}'));
SELECT pg_temp.keep('p_bad', public.expert_portal_save_profile_url(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, '{"platform_name":"Bad","profile_url":"data:text/html,x","profile_type":"nope"}'));
SELECT pg_temp.keep('p_bobs', public.expert_portal_save_profile_url(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), '0f900000-0000-4000-8000-0000000000f2', '{"platform_name":"Hijacked"}'));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('m_new')->>'ok')::boolean AND (SELECT organization = 'ZZ Chamber' AND relationship_type = 'board' AND data_source = 'expert_portal' AND verification_status = 'self_reported' AND created_by IS NULL
                    FROM public.authority_memberships WHERE id = (pg_temp.got('m_new')->>'saved_id')::uuid),
  'a new membership is created as self_reported from expert_portal');
SELECT pg_temp.ok((SELECT membership_status = 'lapsed' AND verification_status = 'self_reported' AND verified_by IS NULL FROM public.authority_memberships WHERE id = '0f900000-0000-4000-8000-0000000000e1'),
  'a membership can be marked lapsed, and the edit un-verifies a verified membership');
SELECT pg_temp.ok(pg_temp.got('m_dup')->'fields' = '["organization"]'::jsonb AND pg_temp.got('m_bad')->'fields' = '["entity_id","membership_status","organization"]'::jsonb
  AND pg_temp.got('m_bobs') = '{"ok": false, "code": "not_found"}'::jsonb
  AND (SELECT membership_status FROM public.authority_memberships WHERE id = '0f900000-0000-4000-8000-0000000000e2') = 'unknown',
  'memberships: duplicates and bad values refused; another expert''s membership is not_found and unchanged');
SELECT pg_temp.ok((pg_temp.got('p_new')->>'ok')::boolean AND (SELECT profile_url = 'https://example.invalid/Pod' AND profile_type = 'podcast_profile' AND data_source = 'expert_portal' AND verification_status = 'self_reported'
                    FROM public.authority_entity_profiles WHERE id = (pg_temp.got('p_new')->>'saved_id')::uuid)
  AND (SELECT verification_status = 'self_reported' AND verified_by IS NULL AND profile_url = 'https://example.invalid/in/ann-new' FROM public.authority_entity_profiles WHERE id = '0f900000-0000-4000-8000-0000000000f1'),
  'profile links: created normalized as self_reported; editing a verified one un-verifies it');
SELECT pg_temp.ok(pg_temp.got('p_dup')->'fields' = '["profile_url"]'::jsonb AND pg_temp.got('p_bad')->'fields' = '["profile_type","profile_url"]'::jsonb
  AND pg_temp.got('p_bobs') = '{"ok": false, "code": "not_found"}'::jsonb
  AND (SELECT platform_name FROM public.authority_entity_profiles WHERE id = '0f900000-0000-4000-8000-0000000000f2') = 'ZZ Bob LinkedIn',
  'profile links: duplicates and non-http addresses refused; another expert''s link is not_found and unchanged');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.authority_credentials WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND verification_status = 'verified')
  AND NOT EXISTS (SELECT 1 FROM public.authority_memberships WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND verification_status = 'verified')
  AND NOT EXISTS (SELECT 1 FROM public.authority_entity_profiles WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND verification_status = 'verified')
  AND NOT EXISTS (SELECT 1 FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND verification_status = 'verified'),
  'after the expert''s edits nothing of Ann''s remains or became verified');

-- 7. Onboarding submit ------------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('ob1', public.expert_portal_submit_onboarding(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('ob1')->>'ok')::boolean AND pg_temp.got('ob1')->'profile'->>'onboarding_submitted' = 'true'
  AND (SELECT onboarding_stage FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2') = 'intake_received',
  'submit for review moves the stage invited -> intake_received');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_details' AND action = 'UPDATE' AND actor_kind = 'expert' AND after->>'onboarding_stage' = 'intake_received' AND before->>'onboarding_stage' = 'invited')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_portal_links' AND after->>'event' = 'onboarding_submitted' AND actor_kind = 'expert'),
  'the stage change and a submit event are in the audit log with actor kind expert');
UPDATE public.authority_expert_details SET onboarding_stage = 'interviewed' WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('ob2', public.expert_portal_submit_onboarding(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok((SELECT onboarding_stage FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2') = 'interviewed',
  'submitting again never moves the stage backwards (interviewed stays interviewed)');
UPDATE public.authority_expert_details SET onboarding_stage = 'paused' WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('ob3', public.expert_portal_submit_onboarding(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok((SELECT onboarding_stage FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2') = 'paused',
  'submit moves only invited: a paused expert stays paused');

-- 8. Audit and history: expert actor, no secrets -------------------------------------------------------------------------------
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_credentials' AND actor_kind = 'expert' AND actor_id IS NULL AND after->>'data_source' = 'expert_portal')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_memberships' AND actor_kind = 'expert')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_entity_profiles' AND actor_kind = 'expert')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_details' AND actor_kind = 'expert')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_entities' AND actor_kind = 'expert' AND action = 'UPDATE'),
  'every kind of write through the link is audited with actor kind expert and no user id');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE actor_kind = 'expert' AND actor_id IS NOT NULL), 'no audit row of kind expert names a user');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_audit_log WHERE client_id = '0f900000-0000-4000-8000-00000000000a' AND table_name = 'expert_portal_links' AND after->>'event' = 'created') >= 4,
  'link creation is an audit event');
-- a normal person's write is still labelled as before, and the expert marker does not leak
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('fmm_cred', public.fulfillment_upsert_authority_credential('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a3', 'ZZ FMM Cert', 'ZZ Issuer'));
RESET ROLE;
SELECT pg_temp.ok((SELECT actor_kind FROM public.fulfillment_audit_log WHERE table_name = 'authority_credentials' AND record_id = (pg_temp.got('fmm_cred')->'credential'->>'id')::uuid ORDER BY created_at DESC, id DESC LIMIT 1) = 'fmm'
  AND current_setting('app.ff_actor_kind', true) IN ('', NULL), 'a person''s write is still audited as fmm, and the expert marker is cleared after every portal call');
SELECT set_config('request.jwt.claims', '', true);
INSERT INTO public.authority_credentials (id, client_id, entity_id, credential_name, issuer) VALUES ('0f900000-0000-4000-8000-0000000000d9', '0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a3', 'ZZ System Cert', 'ZZ');
SELECT pg_temp.ok((SELECT actor_kind FROM public.fulfillment_audit_log WHERE record_id = '0f900000-0000-4000-8000-0000000000d9') = 'system', 'a write with no user and no marker is still audited as system');
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('hist', public.fulfillment_record_history('0f900000-0000-4000-8000-00000000000a', 'authority_credential', (pg_temp.got('c_new')->>'saved_id')::uuid));
RESET ROLE;
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('hist')->'entries') e WHERE e->>'actor_kind' = 'expert'),
  'the record history shown to staff includes the change as made by the expert');

-- 9. Lockout --------------------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('lk1', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'wrong password one 1'));
SELECT pg_temp.keep('lk2', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'wrong password two 2'));
SELECT pg_temp.keep('lk3', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'wrong password three 3'));
SELECT pg_temp.keep('lk4', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'wrong password four 4'));
SELECT pg_temp.keep('lk5', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'wrong password five 5'));
SELECT pg_temp.keep('lk6', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'correct horse battery 91'));
SELECT pg_temp.keep('lk7', public.expert_portal_set_password(pg_temp.S('tokAnn'), pg_temp.S('setupAnn'), 'yet another passphrase 33'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('lk1') = '{"ok": false, "code": "invalid_credentials"}'::jsonb AND pg_temp.got('lk5') = pg_temp.got('lk1'),
  'the first five wrong passwords each get the generic invalid_credentials');
SELECT pg_temp.ok(pg_temp.got('lk6') = '{"ok": false, "code": "locked"}'::jsonb AND pg_temp.got('lk7') = pg_temp.got('lk6'),
  'after five failures sign-in is locked: even the right password, or a setup attempt, gets "locked" with no further detail');
SELECT pg_temp.ok((SELECT locked_until > now() + interval '14 minutes' AND locked_until <= now() + interval '15 minutes' FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND status = 'active'),
  'the lock lasts 15 minutes');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_portal_links' AND after->>'event' = 'sign_in_failed')
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_portal_links' AND after->>'event' = 'sign_in_locked'),
  'failed attempts and the lockout are recorded as events');
-- data actions on an existing session keep working while sign-in is locked
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('lk_data', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('lk_data')->>'ok')::boolean, 'the lock stops sign-in only; a session already in use keeps working until it ends');
-- staff see it
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('view_locked', public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('view_locked')->'link'->>'locked_until' IS NOT NULL AND (pg_temp.got('view_locked')->'link'->>'failed_attempts')::int = 0
  AND (pg_temp.got('view_locked')->'link'->>'password_set')::boolean AND pg_temp.got('view_locked')->'link'->>'last_signin_at' IS NOT NULL AND pg_temp.got('view_locked')->'link'->>'setup_code' IS NULL,
  'staff see "locked until", last sign-in, that a password is set, and no setup code once it is consumed');
-- unlock after the window
UPDATE public.expert_portal_links SET locked_until = now() - interval '1 minute' WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND status = 'active';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('unlock', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'correct horse battery 91'));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('unlock')->>'ok')::boolean, 'once the 15 minutes pass sign-in works again');
SELECT pg_temp.secret(pg_temp.got('unlock')->>'session');
SELECT pg_temp.keep('sesAnn', pg_temp.got('unlock')->'session');
-- failures older than 15 minutes do not count: Bob
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('bob_set', public.expert_portal_set_password(pg_temp.S('tokBob'), pg_temp.S('setupBob'), 'bobs strong secret phrase 44'));
SELECT pg_temp.secret('bobs strong secret phrase 44');
SELECT public.expert_portal_sign_in(pg_temp.S('tokBob'), 'nope nope nope nope 1');
SELECT public.expert_portal_sign_in(pg_temp.S('tokBob'), 'nope nope nope nope 2');
SELECT public.expert_portal_sign_in(pg_temp.S('tokBob'), 'nope nope nope nope 3');
SELECT public.expert_portal_sign_in(pg_temp.S('tokBob'), 'nope nope nope nope 4');
RESET ROLE;
UPDATE public.expert_portal_attempts SET at = now() - interval '20 minutes' WHERE link_id = (SELECT id FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a3' AND status = 'active');
SET LOCAL ROLE service_role;
SELECT public.expert_portal_sign_in(pg_temp.S('tokBob'), 'nope nope nope nope 5');
SELECT pg_temp.keep('bob_6', public.expert_portal_sign_in(pg_temp.S('tokBob'), 'nope nope nope nope 6'));
SELECT pg_temp.keep('bob_ok', public.expert_portal_sign_in(pg_temp.S('tokBob'), 'bobs strong secret phrase 44'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('bob_6')->>'code' = 'invalid_credentials' AND (pg_temp.got('bob_ok')->>'ok')::boolean,
  'failures older than 15 minutes do not count toward the lock (4 old + 2 new: still not locked)');
SELECT pg_temp.secret(pg_temp.got('bob_ok')->>'session');
SELECT pg_temp.keep('sesBob', pg_temp.got('bob_ok')->'session');
-- wrong setup codes lock too: Eve
SET LOCAL ROLE service_role;
SELECT public.expert_portal_set_password(pg_temp.S('tokEve'), 'AAAAAAAAAA', 'eve long secret phrase 55');
SELECT public.expert_portal_set_password(pg_temp.S('tokEve'), 'AAAAAAAAAB', 'eve long secret phrase 55');
SELECT public.expert_portal_set_password(pg_temp.S('tokEve'), 'AAAAAAAAAC', 'eve long secret phrase 55');
SELECT public.expert_portal_set_password(pg_temp.S('tokEve'), 'AAAAAAAAAD', 'eve long secret phrase 55');
SELECT public.expert_portal_set_password(pg_temp.S('tokEve'), 'AAAAAAAAAE', 'eve long secret phrase 55');
SELECT pg_temp.keep('eve_lock', public.expert_portal_set_password(pg_temp.S('tokEve'), pg_temp.S('setupEve'), 'eve long secret phrase 55'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('eve_lock') = '{"ok": false, "code": "locked"}'::jsonb
  AND (SELECT password_hash IS NULL AND setup_code IS NOT NULL FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a4' AND status = 'active'),
  'five wrong setup codes lock the link as well; the right code is then refused too and stays unused');

-- 10. Rate limits --------------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('fay_set', public.expert_portal_set_password(pg_temp.S('tokFay'), pg_temp.S('setupFay'), 'fay long secret phrase 66'));
RESET ROLE;
SELECT pg_temp.secret('fay long secret phrase 66');
SELECT pg_temp.secret(pg_temp.got('fay_set')->>'session');
SELECT pg_temp.keep('sesFay', pg_temp.got('fay_set')->'session');
DELETE FROM public.expert_portal_link_hits WHERE link_id = (SELECT id FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a8' AND status = 'active');
UPDATE public.expert_portal_links SET use_count = 0 WHERE entity_id = '0f900000-0000-4000-8000-0000000000a8' AND status = 'active';
SET LOCAL ROLE service_role;
DO $$
DECLARE i integer; r jsonb;
BEGIN
  FOR i IN 1..120 LOOP
    r := public.expert_portal_get_profile(pg_temp.S('tokFay'), pg_temp.S('sesFay'));
    IF NOT (r->>'ok')::boolean THEN RAISE EXCEPTION 'FAILED: read % was refused early: %', i, r; END IF;
  END LOOP;
END $$;
SELECT pg_temp.keep('rl_read', public.expert_portal_get_profile(pg_temp.S('tokFay'), pg_temp.S('sesFay')));
SELECT pg_temp.keep('rl_check', public.expert_portal_check(pg_temp.S('tokFay')));
DO $$
DECLARE i integer; r jsonb;
BEGIN
  FOR i IN 1..30 LOOP
    r := public.expert_portal_update_profile(pg_temp.S('tokFay'), pg_temp.S('sesFay'), jsonb_build_object('availability_notes', 'n' || i));
    IF NOT (r->>'ok')::boolean THEN RAISE EXCEPTION 'FAILED: write % was refused early: %', i, r; END IF;
  END LOOP;
END $$;
SELECT pg_temp.keep('rl_write', public.expert_portal_update_profile(pg_temp.S('tokFay'), pg_temp.S('sesFay'), '{"availability_notes":"over"}'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('rl_read') = '{"ok": false, "code": "rate_limited"}'::jsonb AND pg_temp.got('rl_check') = pg_temp.got('rl_read'),
  'the 121st read in an hour is rate_limited (sign-in checks count as reads)');
SELECT pg_temp.ok(pg_temp.got('rl_write') = '{"ok": false, "code": "rate_limited"}'::jsonb
  AND (SELECT availability_notes FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a8') = 'n30',
  'the 31st write in an hour is rate_limited and writes nothing; reads and writes are counted separately');
SELECT pg_temp.ok((SELECT use_count = 150 AND last_used_at > now() - interval '1 minute' FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a8' AND status = 'active'),
  'use_count and last_used_at are updated for every counted use (120 reads + 30 writes)');
UPDATE public.expert_portal_link_hits SET at = now() - interval '61 minutes' WHERE link_id = (SELECT id FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a8' AND status = 'active');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('rl_after', public.expert_portal_get_profile(pg_temp.S('tokFay'), pg_temp.S('sesFay')));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('rl_after')->>'ok')::boolean, 'the limit is a rolling hour: use older than an hour no longer counts');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'ff_portal_resolve' AND prosrc ILIKE '%v_reads >= 120%' AND prosrc ILIKE '%v_writes >= 30%'),
  'the limits live in the database resolver (120 reads, 30 writes), not in the Edge Function');

-- 11. When a link stops working: all the same answer ---------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('ref_c', public.expert_portal_check(pg_temp.S('unknown')));
SELECT pg_temp.keep('ref_g', public.expert_portal_get_profile(pg_temp.S('unknown'), pg_temp.S('sesBob')));
RESET ROLE;
-- Bob is the subject: link live, then each reason in turn.
UPDATE public.authority_entities SET status = 'former' WHERE id = '0f900000-0000-4000-8000-0000000000a3';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('r1c', public.expert_portal_check(pg_temp.S('tokBob'))); SELECT pg_temp.keep('r1g', public.expert_portal_get_profile(pg_temp.S('tokBob'), pg_temp.S('sesBob')));
RESET ROLE;
UPDATE public.authority_entities SET status = 'active' WHERE id = '0f900000-0000-4000-8000-0000000000a3';
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '0f900000-0000-4000-8000-00000000000a' AND module_key = 'authority';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('r2c', public.expert_portal_check(pg_temp.S('tokBob'))); SELECT pg_temp.keep('r2g', public.expert_portal_get_profile(pg_temp.S('tokBob'), pg_temp.S('sesBob')));
SELECT pg_temp.keep('r2s', public.expert_portal_sign_in(pg_temp.S('tokBob'), 'bobs strong secret phrase 44'));
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'active', effective_to = CURRENT_DATE - 1 WHERE client_id = '0f900000-0000-4000-8000-00000000000a' AND module_key = 'authority';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('r3c', public.expert_portal_check(pg_temp.S('tokBob'))); SELECT pg_temp.keep('r3g', public.expert_portal_get_profile(pg_temp.S('tokBob'), pg_temp.S('sesBob')));
RESET ROLE;
UPDATE public.client_fulfillment_modules SET effective_to = NULL, effective_from = CURRENT_DATE + 3 WHERE client_id = '0f900000-0000-4000-8000-00000000000a' AND module_key = 'authority';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('r3d', public.expert_portal_check(pg_temp.S('tokBob')));
RESET ROLE;
UPDATE public.client_fulfillment_modules SET effective_from = NULL WHERE client_id = '0f900000-0000-4000-8000-00000000000a' AND module_key = 'authority';
UPDATE public.feature_flags SET enabled = false WHERE key = 'fulfillment_experts';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('r4c', public.expert_portal_check(pg_temp.S('tokBob'))); SELECT pg_temp.keep('r4g', public.expert_portal_get_profile(pg_temp.S('tokBob'), pg_temp.S('sesBob')));
RESET ROLE;
UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';
SELECT pg_temp.ok(pg_temp.got('r1c') = pg_temp.got('ref_c') AND pg_temp.got('r1g') = pg_temp.got('ref_c'), 'an inactive (former) expert behaves exactly like an unknown token');
SELECT pg_temp.ok(pg_temp.got('r2c') = pg_temp.got('ref_c') AND pg_temp.got('r2g') = pg_temp.got('ref_c') AND pg_temp.got('r2s') = pg_temp.got('ref_c'),
  'a paused authority module behaves exactly like an unknown token, including a valid session and sign-in');
SELECT pg_temp.ok(pg_temp.got('r3c') = pg_temp.got('ref_c') AND pg_temp.got('r3g') = pg_temp.got('ref_c') AND pg_temp.got('r3d') = pg_temp.got('ref_c'),
  'a module whose effective dates have ended, or not yet begun, behaves exactly like an unknown token');
SELECT pg_temp.ok(pg_temp.got('r4c') = pg_temp.got('ref_c') AND pg_temp.got('r4g') = pg_temp.got('ref_c'), 'the feature flag turned off behaves exactly like an unknown token');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('r5', public.expert_portal_check(pg_temp.S('tokBob')));
SELECT pg_temp.keep('r5c', public.expert_portal_check(pg_temp.S('tokCat')));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('r5')->>'ok' = 'true' AND pg_temp.got('r5c') = pg_temp.got('ref_c'), 'with everything restored the link works again; a link of a client whose module is paused (Cat) does not');

-- 12. People surface: who can read the link and the setup code ---------------------------------------------------------------
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('adm_get', public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a4'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('adm_get')->'link'->>'token' = pg_temp.S('tokEve') AND pg_temp.got('adm_get')->'link'->>'setup_code' = pg_temp.S('setupEve')
  AND NOT (pg_temp.got('adm_get')->'link'->>'password_set')::boolean AND pg_temp.got('adm_get')->'link'->>'locked_until' IS NOT NULL,
  'an admin reads the link, the unconsumed setup code, "password not set" and the lock');
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('fmm_get', public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a8'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('fmm_get')->'link'->>'token' = pg_temp.S('tokFay') AND (pg_temp.got('fmm_get')->'link'->>'use_count')::int >= 150 AND (pg_temp.got('fmm_get')->'link'->>'password_set')::boolean,
  'an FMM assigned to the client reads the link, its use count and the password status');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000b', '0f900000-0000-4000-8000-0000000000b1')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a1')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000b1')$q$) = 'INVALID_INPUT',
  'an FMM cannot read a link of a client they do not hold (b via fmm-a), nor of a business or another client''s expert');
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_reset_expert_portal_password('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'FORBIDDEN',
  'the FMM of another client is refused');
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000004');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'FORBIDDEN',
  'a client user is refused');
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'FORBIDDEN',
  'a web designer is refused');
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'FORBIDDEN',
  'AN AGENT assigned to the client cannot read the link or the setup code');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_regenerate_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_revoke_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_reset_expert_portal_password('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'FORBIDDEN',
  'an agent cannot regenerate, revoke or reset either');
SELECT pg_temp.ok(pg_temp.code($q$SELECT 1 FROM public.expert_portal_links$q$) = '42501' AND pg_temp.code($q$SELECT 1 FROM public.expert_portal_sessions$q$) = '42501'
  AND pg_temp.code($q$SELECT 1 FROM public.expert_portal_attempts$q$) = '42501' AND pg_temp.code($q$SELECT 1 FROM public.expert_portal_link_hits$q$) = '42501',
  'an agent (any signed-in caller) cannot read any of the four closed tables');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.expert_portal_check('x')$q$) = '42501' AND pg_temp.code($q$SELECT public.expert_portal_get_profile('x', 'y')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.ff_portal_profile('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.ff_portal_link_view(NULL)$q$) = '42501',
  'a signed-in caller cannot call the public functions or the internal helpers directly');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.ok(pg_temp.code($q$SELECT 1 FROM public.expert_portal_links$q$) = '42501' AND pg_temp.code($q$SELECT public.expert_portal_check('x')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = '42501',
  'anon cannot read the table nor call the public or people functions');
RESET ROLE;
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000005');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('ag_over', public.fulfillment_expert_overview('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2'));
SELECT pg_temp.keep('ag_hist', public.fulfillment_record_history('0f900000-0000-4000-8000-00000000000a', 'authority_credential', (pg_temp.got('c_new')->>'saved_id')::uuid));
SELECT pg_temp.keep('ag_audit', to_jsonb((SELECT count(*) FROM public.fulfillment_audit_log)));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('ag_over')->'experts'->0->>'has_portal_link')::boolean AND pg_temp.got('ag_over')->'experts'->0->>'portal_last_used_at' IS NOT NULL,
  'the overview an agent reads says whether a link exists and when it was last used');
SELECT pg_temp.ok(pg_temp.got('ag_audit') = '0'::jsonb, 'an agent cannot read the audit log');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p9_secrets s WHERE pg_temp.got('ag_over')::text LIKE '%' || s.s || '%' OR pg_temp.got('ag_hist')::text LIKE '%' || s.s || '%')
  AND pg_temp.got('ag_over')::text !~* 'token|setup_code|password|session|crypt|\$2a',
  'neither the overview nor the record history an agent can read contains any secret (token, hash, setup code, password, session) or such a field');

-- 13. Staff actions: reset, regenerate, revoke -------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('reset', public.fulfillment_reset_expert_portal_password('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2'));
RESET ROLE;
SELECT pg_temp.secret(pg_temp.got('reset')->'link'->>'setup_code');
SELECT pg_temp.ok(pg_temp.got('reset')->'link'->>'token' = pg_temp.S('tokAnn') AND pg_temp.got('reset')->'link'->>'setup_code' <> pg_temp.S('setupAnn')
  AND pg_temp.got('reset')->'link'->>'setup_code' ~ '^[A-HJ-KM-NP-Z2-9]{10}$' AND NOT (pg_temp.got('reset')->'link'->>'password_set')::boolean AND pg_temp.got('reset')->'link'->>'locked_until' IS NULL,
  'reset keeps the same link, clears the password and the lock, and issues a new setup code');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('rs_old', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
SELECT pg_temp.keep('rs_pw', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'correct horse battery 91'));
SELECT pg_temp.keep('rs_chk', public.expert_portal_check(pg_temp.S('tokAnn')));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('rs_old') = '{"ok": false, "code": "unauthorized"}'::jsonb AND pg_temp.got('rs_pw')->>'code' = 'invalid_credentials' AND pg_temp.got('rs_chk')->>'state' = 'setup_required',
  'after a reset every session has ended, the old password no longer works and the link asks for setup again');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('rs_new', public.expert_portal_set_password(pg_temp.S('tokAnn'), pg_temp.got('reset')->'link'->>'setup_code', 'a brand new passphrase 77'));
RESET ROLE;
SELECT pg_temp.secret('a brand new passphrase 77'); SELECT pg_temp.secret(pg_temp.got('rs_new')->>'session');
SELECT pg_temp.keep('sesAnn', pg_temp.got('rs_new')->'session');
SELECT pg_temp.ok((pg_temp.got('rs_new')->>'ok')::boolean, 'the new setup code lets the expert choose a new password');
-- regenerate
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('regen', public.fulfillment_regenerate_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2'));
RESET ROLE;
SELECT pg_temp.secret(pg_temp.got('regen')->'link'->>'token'); SELECT pg_temp.secret(pg_temp.got('regen')->'link'->>'setup_code');
SELECT pg_temp.ok(pg_temp.got('regen')->'link'->>'token' <> pg_temp.S('tokAnn') AND length(pg_temp.got('regen')->'link'->>'token') = 43 AND NOT (pg_temp.got('regen')->'link'->>'password_set')::boolean
  AND pg_temp.got('regen')->'link'->>'setup_code' IS NOT NULL
  AND (SELECT count(*) FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND status = 'active') = 1
  AND (SELECT count(*) FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND status = 'revoked') = 1,
  'regenerate revokes the old link and creates one new active link with a new token, no password and a new setup code');
SELECT pg_temp.ok((SELECT token IS NULL AND setup_code IS NULL AND password_hash IS NULL FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND status = 'revoked')
  AND NOT EXISTS (SELECT 1 FROM public.expert_portal_sessions s JOIN public.expert_portal_links l ON l.id = s.link_id WHERE l.status = 'revoked' AND l.entity_id = '0f900000-0000-4000-8000-0000000000a2' AND s.revoked_at IS NULL),
  'the revoked link keeps no token, setup code or password hash, and none of its sessions is live');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('rg_old_c', public.expert_portal_check(pg_temp.S('tokAnn')));
SELECT pg_temp.keep('rg_old_g', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
SELECT pg_temp.keep('rg_old_s', public.expert_portal_sign_in(pg_temp.S('tokAnn'), 'a brand new passphrase 77'));
SELECT pg_temp.keep('rg_new_c', public.expert_portal_check(pg_temp.got('regen')->'link'->>'token'));
SELECT pg_temp.keep('rg_new_g', public.expert_portal_get_profile(pg_temp.got('regen')->'link'->>'token', pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('rg_old_c') = pg_temp.got('ref_c') AND pg_temp.got('rg_old_g') = pg_temp.got('ref_c') AND pg_temp.got('rg_old_s') = pg_temp.got('ref_c'),
  'the old (revoked) token behaves exactly like an unknown one for check, data and sign-in');
SELECT pg_temp.ok(pg_temp.got('rg_new_c')->>'state' = 'setup_required' AND pg_temp.got('rg_new_g') = '{"ok": false, "code": "unauthorized"}'::jsonb,
  'the new link asks for setup, and the old session does not carry over');
-- revoke
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('rv', public.fulfillment_revoke_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2'));
SELECT pg_temp.keep('rv2', public.fulfillment_revoke_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2'));
SELECT pg_temp.keep('rv_get', public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2'));
SELECT pg_temp.keep('rv_reset', to_jsonb(pg_temp.code($q$SELECT public.fulfillment_reset_expert_portal_password('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$)));
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('rv_c', public.expert_portal_check(pg_temp.got('regen')->'link'->>'token'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('rv') = '{"revoked": true}'::jsonb AND pg_temp.got('rv2') = '{"revoked": false}'::jsonb AND pg_temp.got('rv_get') = '{"link": null}'::jsonb AND pg_temp.S('rv_reset') = 'INVALID_INPUT'
  AND pg_temp.got('rv_c') = pg_temp.got('ref_c'),
  'revoke is people-only and idempotent; afterwards there is no active link and the token is not found');
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('regen2', public.fulfillment_regenerate_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2'));
RESET ROLE;
SELECT pg_temp.secret(pg_temp.got('regen2')->'link'->>'token'); SELECT pg_temp.secret(pg_temp.got('regen2')->'link'->>'setup_code');
SELECT pg_temp.ok((SELECT count(*) FROM public.expert_portal_links WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2' AND status = 'active') = 1, 'regenerate after a revoke gives the expert exactly one active link again');
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000002');
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '0f900000-0000-4000-8000-00000000000a' AND module_key = 'authority';
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_get_expert_portal_link('0f900000-0000-4000-8000-00000000000a', '0f900000-0000-4000-8000-0000000000a2')$q$) = 'MODULE_DISABLED',
  'staff cannot read a link while the client''s Authority module is paused');
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'active' WHERE client_id = '0f900000-0000-4000-8000-00000000000a' AND module_key = 'authority';

-- 14. Nothing secret anywhere it should not be --------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f900000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('adm_over', public.fulfillment_expert_overview('0f900000-0000-4000-8000-00000000000a'));
SELECT pg_temp.keep('adm_hist_e', public.fulfillment_record_history('0f900000-0000-4000-8000-00000000000a', 'expert_details', (SELECT id FROM public.authority_expert_details WHERE entity_id = '0f900000-0000-4000-8000-0000000000a2')));
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM p9_secrets) >= 20, 'the scan below covers every token, hash, setup code, password and session this test produced');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p9_secrets s JOIN public.fulfillment_audit_log a ON (COALESCE(a.before::text, '') || COALESCE(a.after::text, '')) LIKE '%' || s.s || '%'),
  'no token, token hash, setup code, password or session token appears anywhere in the audit log');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.fulfillment_audit_log a WHERE a.table_name LIKE 'expert_portal%' AND (a.before IS NOT NULL OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(a.after) k) <> ARRAY['entity_id', 'event'])),
  'every link event in the audit log carries only an event name and the expert id');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p9_secrets s WHERE pg_temp.got('adm_over')::text LIKE '%' || s.s || '%' OR pg_temp.got('adm_hist_e')::text LIKE '%' || s.s || '%')
  AND pg_temp.got('adm_over')::text !~* 'token|setup_code|password_hash|session',
  'not even the overview or record history an admin reads contains a secret');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p9_secrets s WHERE pg_temp.got('prof')::text LIKE '%' || s.s || '%' OR pg_temp.got('w1')::text LIKE '%' || s.s || '%' OR pg_temp.got('ob1')::text LIKE '%' || s.s || '%'
                                OR pg_temp.got('c_new')::text LIKE '%' || s.s || '%' OR pg_temp.got('chk')::text LIKE '%' || s.s || '%'),
  'no public answer (check, profile, update, save, submit) contains a secret');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM p9_secrets s JOIN public.expert_portal_sessions x ON x.token_hash = s.s),
  'no session token is stored in the clear (only hashes are in the sessions table)');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.expert_portal_links l WHERE l.password_hash IS NOT NULL AND l.password_hash !~ '^\$2a\$12\$.{53}$'),
  'every stored password hash is a bcrypt cost-12 hash');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p9_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
