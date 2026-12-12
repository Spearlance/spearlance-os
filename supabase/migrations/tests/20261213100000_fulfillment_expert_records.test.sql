-- Behaviour and isolation test for 20261213100000_fulfillment_expert_records.
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the tables, functions and row-level security as each of
-- them, and rolls back. Nothing is kept, and it counts only its own rows (Dev
-- has leftover data). Any failed expectation raises 'FAILED: <what>'. A clean
-- run ends by raising 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f800000-0000-4000-8000-00000000000a', 'ZZ Expert Test A', 'https://zz-p8a.invalid'),
  ('0f800000-0000-4000-8000-00000000000b', 'ZZ Expert Test B', 'https://zz-p8b.invalid'),
  ('0f800000-0000-4000-8000-00000000000c', 'ZZ Expert Test C', 'https://zz-p8c.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f800000-0000-4000-8000-000000000001', 'p8-admin@test.invalid',    '{"role":"admin"}'),
  ('0f800000-0000-4000-8000-000000000002', 'p8-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f800000-0000-4000-8000-000000000003', 'p8-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f800000-0000-4000-8000-000000000004', 'p8-client-a@test.invalid', '{"role":"client"}'),
  ('0f800000-0000-4000-8000-000000000005', 'p8-agent-a@test.invalid',  '{"role":"client"}'),
  ('0f800000-0000-4000-8000-000000000006', 'p8-fmm-b@test.invalid',    '{"role":"fmm"}'),
  ('0f800000-0000-4000-8000-000000000007', 'p8-agent-b@test.invalid',  '{"role":"client"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0f800000-0000-4000-8000-00000000000a'::uuid, '0f800000-0000-4000-8000-00000000000c'::uuid] WHERE id IN ('0f800000-0000-4000-8000-000000000002', '0f800000-0000-4000-8000-000000000003', '0f800000-0000-4000-8000-000000000004');
UPDATE public.profiles SET associated_client_ids = ARRAY['0f800000-0000-4000-8000-00000000000b'::uuid] WHERE id = '0f800000-0000-4000-8000-000000000006';

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0f800000-0000-4000-8000-000000000005', 'zz-p8-agent-a', 'Expert test agent A'),
  ('0f800000-0000-4000-8000-000000000007', 'zz-p8-agent-b', 'Expert test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('0f800000-0000-4000-8000-000000000005', '0f800000-0000-4000-8000-00000000000a'), ('0f800000-0000-4000-8000-000000000007', '0f800000-0000-4000-8000-00000000000b');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f800000-0000-4000-8000-00000000000a', 'authority', 'active'), ('0f800000-0000-4000-8000-00000000000b', 'authority', 'active'), ('0f800000-0000-4000-8000-00000000000c', 'authority', 'paused');

INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary) VALUES
  ('0f800000-0000-4000-8000-0000000000a1', '0f800000-0000-4000-8000-00000000000a', 'business', 'ZZ Test Business A', true),
  ('0f800000-0000-4000-8000-0000000000a2', '0f800000-0000-4000-8000-00000000000a', 'expert', 'ZZ Ann Expert', false),
  ('0f800000-0000-4000-8000-0000000000a3', '0f800000-0000-4000-8000-00000000000a', 'expert', 'ZZ Bob Expert', false),
  ('0f800000-0000-4000-8000-0000000000b1', '0f800000-0000-4000-8000-00000000000b', 'expert', 'ZZ Bea Expert', false),
  ('0f800000-0000-4000-8000-0000000000b2', '0f800000-0000-4000-8000-00000000000b', 'business', 'ZZ Test Business B', true),
  ('0f800000-0000-4000-8000-0000000000c1', '0f800000-0000-4000-8000-00000000000c', 'expert', 'ZZ Cat Expert', false);
INSERT INTO public.services (id, client_id, name) VALUES
  ('0f800000-0000-4000-8000-0000000000a5', '0f800000-0000-4000-8000-00000000000a', 'ZZ Roofing'), ('0f800000-0000-4000-8000-0000000000a6', '0f800000-0000-4000-8000-00000000000a', 'ZZ Decks'), ('0f800000-0000-4000-8000-0000000000b5', '0f800000-0000-4000-8000-00000000000b', 'ZZ B Service');
INSERT INTO public.client_contacts (id, client_id, full_name, client_contact_role, client_contact_email, phone) VALUES
  ('0f800000-0000-4000-8000-0000000000a7', '0f800000-0000-4000-8000-00000000000a', 'ZZ Contact Ann', 'Owner', 'zz-private-contact@p8.invalid', '555-0142-ZZ'),
  ('0f800000-0000-4000-8000-0000000000b7', '0f800000-0000-4000-8000-00000000000b', 'ZZ Contact Bea', 'Owner', 'zz-b-contact@p8.invalid', '555-0199-ZZ');
-- Data belonging to client C (module paused) and client B, written as the owner.
INSERT INTO public.authority_expert_details (client_id, entity_id) VALUES ('0f800000-0000-4000-8000-00000000000c', '0f800000-0000-4000-8000-0000000000c1'), ('0f800000-0000-4000-8000-00000000000b', '0f800000-0000-4000-8000-0000000000b1');
INSERT INTO public.expert_permissions (client_id, entity_id, permission_type) VALUES ('0f800000-0000-4000-8000-00000000000c', '0f800000-0000-4000-8000-0000000000c1', 'name_and_likeness'), ('0f800000-0000-4000-8000-00000000000b', '0f800000-0000-4000-8000-0000000000b1', 'headshot_use');
INSERT INTO public.authority_credentials (client_id, entity_id, credential_name, issuer) VALUES ('0f800000-0000-4000-8000-00000000000b', '0f800000-0000-4000-8000-0000000000b1', 'ZZ B Licence', 'ZZ Board');

CREATE TEMP TABLE p8_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p8_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
GRANT ALL ON p8_results, p8_out TO authenticated, anon;
GRANT USAGE ON SEQUENCE p8_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p8_results (check_name) VALUES (label);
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
  INSERT INTO p8_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p8_out WHERE k = _k $$;

--   A = 0f800000-0000-4000-8000-00000000000a (authority active)  B = 0f800000-0000-4000-8000-00000000000b  C = 0f800000-0000-4000-8000-00000000000c (authority paused)
--   admin 001, FMM assigned to A and C 002, web designer (A, C) 003, client user (A, C) 004,
--   agent A 005, FMM assigned to B only 006, agent B 007
--   experts: A has Ann (a2) and Bob (a3) plus a business (a1); B has Bea (b1) and a business; C has Cat (c1)

-- 0. Structure ---------------------------------------------------------------------------------------------
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.feature_flags WHERE key = 'fulfillment_experts' AND category = 'fulfillment'),
  'the fulfillment_experts flag exists in the fulfillment category');
SELECT pg_temp.ok((SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN
  ('public.authority_expert_details'::regclass, 'public.expert_permissions'::regclass, 'public.authority_expert_services'::regclass)),
  'row-level security is on for the three new tables');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'authority_credentials' AND column_name = 'evidence_url'),
  'authority_credentials has an evidence_url column');
SELECT pg_temp.ok((SELECT count(*) = 3 FROM pg_trigger WHERE tgname IN ('authority_expert_details_audit', 'expert_permissions_audit', 'authority_expert_services_audit')),
  'the three new tables are audited');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'authority_expert_details_agent_edit_guard'),
  'expert details carry the agent edit guard');

-- 1. Expert details -------------------------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('d1', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _short_bio => 'Ann builds roofs.'));
SELECT pg_temp.ok((pg_temp.got('d1')->>'created')::boolean AND pg_temp.got('d1')->'details'->>'onboarding_stage' = 'invited'
  AND pg_temp.got('d1')->'details'->>'verification_status' = 'needs_review' AND pg_temp.got('d1')->'details'->>'verified_by' IS NULL,
  'an FMM creates the details of an expert: stage invited, needs_review by default');
SELECT pg_temp.keep('d1b', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _onboarding_stage => 'intake_received', _long_bio => 'A longer story.'));
SELECT pg_temp.ok(NOT (pg_temp.got('d1b')->>'created')::boolean AND pg_temp.got('d1b')->'details'->>'id' = pg_temp.got('d1')->'details'->>'id'
  AND pg_temp.got('d1b')->'details'->>'short_bio' = 'Ann builds roofs.' AND pg_temp.got('d1b')->'details'->>'onboarding_stage' = 'intake_received',
  'saving again updates the same row and keeps what was not sent');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_details WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2') = 1, 'one details row per expert');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a1', _short_bio => 'x')$q$) = 'INVALID_INPUT',
  'details are refused for a business entity');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _short_bio => repeat('x', 601))$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _short_bio => repeat('x', 600))$q$) = 'OK',
  'a short bio over 600 characters is refused; exactly 600 is accepted');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _onboarding_stage => 'finished')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _onboarding_stage => 'ready')$q$) = 'OK',
  'an unknown onboarding stage is refused; ready is accepted');
SELECT pg_temp.keep('d2', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _headshot_url => 'HTTPS://Example.INVALID/Photos/ann.jpg/'));
SELECT pg_temp.ok(pg_temp.got('d2')->'details'->>'headshot_url' = 'https://example.invalid/Photos/ann.jpg', 'the headshot address is stored normalized');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _headshot_url => 'ftp://nope')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _headshot_url => 'not a url')$q$) = 'INVALID_INPUT',
  'a headshot address that is not a full http or https URL is refused');
SELECT pg_temp.keep('d3', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _headshot_url => '', _short_bio => '', _preferred_topics => ARRAY['  Roofing ', 'roof repair', 'Roofing', '', 'Storm damage']));
SELECT pg_temp.ok(pg_temp.got('d3')->'details'->>'headshot_url' IS NULL AND pg_temp.got('d3')->'details'->>'short_bio' IS NULL
  AND pg_temp.got('d3')->'details'->'preferred_topics' = '["Roofing","roof repair","Storm damage"]'::jsonb,
  'an empty string clears text and the headshot; topics are trimmed, de-duplicated and kept in order');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _preferred_topics => (SELECT array_agg('topic ' || g) FROM generate_series(1, 21) g))$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _preferred_topics => ARRAY[repeat('x', 101)])$q$) = 'INVALID_INPUT',
  'more than 20 topics, or a topic over 100 characters, is refused');
SELECT pg_temp.keep('d4', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _client_contact_id => '0f800000-0000-4000-8000-0000000000a7'));
SELECT pg_temp.ok(pg_temp.got('d4')->'details'->>'client_contact_id' = '0f800000-0000-4000-8000-0000000000a7', 'a person can link the expert to a client contact');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _client_contact_id => '0f800000-0000-4000-8000-0000000000b7')$q$) = 'INVALID_INPUT',
  'a contact of another client cannot be linked');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _expected_updated_at => now() - interval '1 day', _short_bio => 'late')$q$) = 'CONFLICT',
  'a stale expected_updated_at is refused as a conflict');
SELECT pg_temp.keep('d5', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _clear_client_contact => true));
SELECT pg_temp.ok(pg_temp.got('d5')->'details'->>'client_contact_id' IS NULL, 'a person can clear the contact link');

-- 1b. Agents ------------------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('d6', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _short_bio => 'Bob does decks.', _data_source => 'agent-intake'));
SELECT pg_temp.ok((pg_temp.got('d6')->>'created')::boolean AND pg_temp.got('d6')->'details'->>'verification_status' = 'needs_review'
  AND pg_temp.got('d6')->'details'->>'data_source' = 'agent-intake',
  'an agent can save expert details; the result is needs_review');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot save expert details as verified');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _client_contact_id => '0f800000-0000-4000-8000-0000000000a7')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _clear_client_contact => true)$q$) = 'FORBIDDEN',
  'an agent cannot set or clear the client contact link');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000b', '0f800000-0000-4000-8000-0000000000b1', _short_bio => 'x')$q$) = 'FORBIDDEN',
  'an agent of client A cannot write details for client B');

-- 1c. Verification and the edit rules ------------------------------------------------------------------------
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_set_verification('0f800000-0000-4000-8000-00000000000a', 'expert_details', (pg_temp.got('d6')->'details'->>'id')::uuid, 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot use the verification control on expert details');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('v1', public.fulfillment_set_verification('0f800000-0000-4000-8000-00000000000a', 'expert_details', (pg_temp.got('d6')->'details'->>'id')::uuid, 'verified', 'https://source.invalid/bob', 'Checked with Bob'));
SELECT pg_temp.ok(pg_temp.got('v1')->'record'->>'verification_status' = 'verified' AND pg_temp.got('v1')->'record'->>'verified_by' = '0f800000-0000-4000-8000-000000000002'
  AND pg_temp.got('v1')->'record'->>'source_url' = 'https://source.invalid/bob',
  'a person can verify expert details; who verified and the source are recorded');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('d7', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _short_bio => 'Bob does decks and porches.'));
SELECT pg_temp.ok(pg_temp.got('d7')->'details'->>'verification_status' = 'needs_review' AND pg_temp.got('d7')->'details'->>'verified_by' IS NULL,
  'an agent changing verified expert details returns them to needs_review');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('v2', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _verification_status => 'verified'));
SELECT pg_temp.keep('d8', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _onboarding_stage => 'interview_scheduled', _availability_notes => 'Tuesdays after 3pm'));
SELECT pg_temp.ok(pg_temp.got('d8')->'details'->>'verification_status' = 'verified',
  'a person changing the onboarding stage or availability (administrative columns) does not reset verification');
SELECT pg_temp.keep('d9', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _short_bio => 'Bob does decks, porches and pergolas.'));
SELECT pg_temp.ok(pg_temp.got('d9')->'details'->>'verification_status' = 'needs_review',
  'a person changing the short bio (substantive) resets verification to needs_review');
SELECT pg_temp.keep('d10', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _short_bio => 'Bob does decks, porches and pergolas, always.', _verification_status => 'verified'));
SELECT pg_temp.ok(pg_temp.got('d10')->'details'->>'verification_status' = 'verified' AND pg_temp.got('d10')->'details'->>'verified_by' = '0f800000-0000-4000-8000-000000000002',
  'a person who edits and re-verifies in the same save keeps the record verified');
SELECT pg_temp.keep('h1', public.fulfillment_record_history('0f800000-0000-4000-8000-00000000000a', 'expert_details', (pg_temp.got('d6')->'details'->>'id')::uuid));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('h1')->'entries') >= 5 AND jsonb_array_length(pg_temp.got('h1')->'verifications') >= 3
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h1')->'entries') e WHERE e->>'actor_kind' = 'agent')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h1')->'verifications') e WHERE e->>'note' LIKE 'Reset by edit%'),
  'the history of expert details shows every change, who made it, and the resets');

-- 2. Tenant isolation and module gating --------------------------------------------------------------------------
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000b', '0f800000-0000-4000-8000-0000000000b1', _short_bio => 'x')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN',
  'an FMM of client A can neither write to nor read experts of client B through the functions');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000b1', _short_bio => 'x')$q$) = 'INVALID_INPUT',
  'an expert of client B cannot be reached through client A''s id');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000b1')$q$) = 'INVALID_INPUT',
  'the overview refuses an expert id of another client');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000c', '0f800000-0000-4000-8000-0000000000c1', _short_bio => 'x')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000c')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000c', '0f800000-0000-4000-8000-0000000000c1', 'headshot_use')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000c', '0f800000-0000-4000-8000-0000000000c1', ARRAY[]::uuid[])$q$) = 'MODULE_DISABLED',
  'with the Authority module paused every expert function is refused');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_details WHERE client_id = '0f800000-0000-4000-8000-00000000000b') = 0
  AND (SELECT count(*) FROM public.expert_permissions WHERE client_id = '0f800000-0000-4000-8000-00000000000b') = 0
  AND (SELECT count(*) FROM public.authority_expert_details WHERE client_id = '0f800000-0000-4000-8000-00000000000c') = 0
  AND (SELECT count(*) FROM public.expert_permissions WHERE client_id = '0f800000-0000-4000-8000-00000000000c') = 0
  AND (SELECT count(*) FROM public.authority_expert_details WHERE client_id = '0f800000-0000-4000-8000-00000000000a') = 2,
  'an FMM reads only their own client''s details and permissions; a paused module reads none');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000006');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_details) = 1 AND (SELECT count(*) FROM public.expert_permissions) = 1
  AND (SELECT count(*) FROM public.authority_expert_details WHERE client_id <> '0f800000-0000-4000-8000-00000000000b') = 0,
  'an FMM of client B reads only client B''s expert records');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_details WHERE client_id = '0f800000-0000-4000-8000-00000000000a') = 0
  AND pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _short_bio => 'x')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', ARRAY[]::uuid[])$q$) = 'FORBIDDEN',
  'an agent of client B reads and writes nothing of client A');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_details WHERE client_id = '0f800000-0000-4000-8000-00000000000a') = 2
  AND (SELECT count(*) FROM public.expert_permissions WHERE client_id = '0f800000-0000-4000-8000-00000000000a') = 0,
  'an agent of client A reads its client''s details');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000004');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_details) = 0 AND (SELECT count(*) FROM public.expert_permissions) = 0
  AND (SELECT count(*) FROM public.authority_expert_services) = 0 AND pg_temp.code($q$SELECT public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a')$q$) = 'FORBIDDEN',
  'a client user reads no expert records and cannot call the overview');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000003');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_details) = 0 AND (SELECT count(*) FROM public.expert_permissions) = 0
  AND pg_temp.code($q$SELECT public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', _short_bio => 'x')$q$) = 'FORBIDDEN',
  'a web designer reads and writes no expert records');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_details (client_id, entity_id) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3')$q$) = '42501'
  AND pg_temp.code($q$UPDATE public.authority_expert_details SET short_bio = 'hacked'$q$) = '42501'
  AND pg_temp.code($q$DELETE FROM public.authority_expert_details$q$) = '42501'
  AND pg_temp.code($q$INSERT INTO public.expert_permissions (client_id, entity_id, permission_type) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use')$q$) = '42501'
  AND pg_temp.code($q$UPDATE public.expert_permissions SET status = 'revoked'$q$) = '42501'
  AND pg_temp.code($q$DELETE FROM public.expert_permissions$q$) = '42501'
  AND pg_temp.code($q$INSERT INTO public.authority_expert_services (client_id, entity_id, service_id) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', '0f800000-0000-4000-8000-0000000000a5')$q$) = '42501'
  AND pg_temp.code($q$DELETE FROM public.authority_expert_services$q$) = '42501',
  'even an admin has no direct write path to the three new tables');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.ok(pg_temp.code($q$SELECT count(*) FROM public.authority_expert_details$q$) = '42501'
  AND pg_temp.code($q$SELECT count(*) FROM public.expert_permissions$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use')$q$) = '42501',
  'anonymous callers read none of the tables and run none of the functions');
RESET ROLE;

-- 2b. Database-level guards (as the owner) ---------------------------------------------------------------------------
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_details (client_id, entity_id) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a1')$q$) = '23514',
  'the table itself refuses details for a business entity');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_details (client_id, entity_id) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2')$q$) = '23505',
  'the table itself allows one details row per expert');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.expert_permissions (client_id, entity_id, permission_type) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a1', 'headshot_use')$q$) = '23514'
  AND pg_temp.code($q$INSERT INTO public.authority_expert_services (client_id, entity_id, service_id) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a1', '0f800000-0000-4000-8000-0000000000a5')$q$) = '23514',
  'permissions and service links are refused for a business entity');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_details (client_id, entity_id) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000b1')$q$) IN ('23503', '23514'),
  'a details row cannot point at another client''s expert (composite key)');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.authority_expert_details SET client_contact_id = '0f800000-0000-4000-8000-0000000000b7' WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2'$q$) = '23503',
  'the contact link cannot point at another client''s contact (composite key)');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.authority_entities SET entity_type = 'business' WHERE id = '0f800000-0000-4000-8000-0000000000a2'$q$) = '23514',
  'an expert that has expert records cannot be turned into a business');

-- 3. Widened value lists --------------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_profile('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'Author page', 'https://author.invalid/ann', 'author_bio')$q$) = 'OK'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_profile('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'Official bio', 'https://official.invalid/ann', 'official_bio')$q$) = 'OK'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_profile('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'Podcast', 'https://pod.invalid/ann', 'podcast_profile')$q$) = 'OK'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_profile('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'Platform', 'https://platform.invalid/ann', 'expert_platform')$q$) = 'OK',
  'the four new profile types are accepted');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_profile('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'Social', 'https://social.invalid/ann', 'social')$q$) = 'OK'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_profile('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'Junk', 'https://junk.invalid/ann', 'junk_type')$q$) = 'INVALID_INPUT',
  'the original profile types still work and junk is still refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Daily', 'https://daily.invalid/a', '0f800000-0000-4000-8000-0000000000a2', 'earned_editorial')$q$) = 'OK'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Daily', 'https://daily.invalid/b', '0f800000-0000-4000-8000-0000000000a2', 'expert_quote')$q$) = 'OK',
  'the two new coverage types are accepted');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Daily', 'https://daily.invalid/c', '0f800000-0000-4000-8000-0000000000a2', 'podcast')$q$) = 'OK'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Daily', 'https://daily.invalid/d', '0f800000-0000-4000-8000-0000000000a2', 'rumour')$q$) = 'INVALID_INPUT',
  'the original coverage types still work and junk is still refused');

-- 4. Credentials -------------------------------------------------------------------------------------------------------
SELECT pg_temp.keep('c1', public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Master Roofer', 'ZZ Roofing Board',
  _credential_type => 'licence', _credential_number => 'MR-1', _issued_date => DATE '2020-03-01', _evidence_url => 'HTTPS://Lookup.INVALID/MR-1/'));
SELECT pg_temp.ok((pg_temp.got('c1')->>'created')::boolean AND pg_temp.got('c1')->'credential'->>'verification_status' = 'needs_review'
  AND pg_temp.got('c1')->'credential'->>'evidence_url' = 'https://lookup.invalid/MR-1' AND pg_temp.got('c1')->'credential'->>'credential_id' = 'MR-1',
  'a credential is created needs_review with a normalized evidence address');
SELECT pg_temp.keep('c1b', public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', '  zz master ROOFER ', 'zz roofing board', _issued_date => DATE '2020-03-01', _credential_status => 'active'));
SELECT pg_temp.ok(NOT (pg_temp.got('c1b')->>'created')::boolean AND pg_temp.got('c1b')->'credential'->>'id' = pg_temp.got('c1')->'credential'->>'id'
  AND pg_temp.got('c1b')->'credential'->>'credential_status' = 'active' AND pg_temp.got('c1b')->'credential'->>'evidence_url' = 'https://lookup.invalid/MR-1',
  'the same credential (spacing and case aside) updates the same row and keeps the evidence');
SELECT pg_temp.keep('c2', public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Award', 'ZZ Trade Press', _credential_type => 'award', _record_key => 'zz-cred-award-1'));
SELECT pg_temp.keep('c2b', public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Award (renamed)', 'ZZ Trade Press', _credential_type => 'award', _record_key => 'zz-cred-award-1'));
SELECT pg_temp.ok(pg_temp.got('c2b')->'credential'->>'id' = pg_temp.got('c2')->'credential'->>'id' AND NOT (pg_temp.got('c2b')->>'created')::boolean
  AND pg_temp.got('c2b')->'credential'->>'credential_name' = 'ZZ Award (renamed)',
  'a credential upsert with the same record_key updates the same row');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_credentials WHERE client_id = '0f800000-0000-4000-8000-00000000000a') = 2, 'two credentials exist for client A after the upserts');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Bad', 'ZZ Board', _evidence_url => 'not a url')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Bad', 'ZZ Board', _issued_date => DATE '2021-01-01', _expiry_date => DATE '2020-01-01')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Bad', 'ZZ Board', _credential_type => 'trophy')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Bad', 'ZZ Board', _credential_status => 'maybe')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', '   ', 'ZZ Board')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000b1', 'ZZ Bad', 'ZZ Board')$q$) = 'INVALID_INPUT',
  'a bad evidence address, dates in the wrong order, an unknown type or status, a blank name and another client''s expert are all refused');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_credentials WHERE client_id = '0f800000-0000-4000-8000-00000000000a') = 2, 'refused credentials left no rows');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('c3', public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ZZ Safety Card', 'ZZ Safety Council', _data_source => 'agent-research'));
SELECT pg_temp.ok((pg_temp.got('c3')->>'created')::boolean AND pg_temp.got('c3')->'credential'->>'verification_status' = 'needs_review',
  'an agent can add a credential; it is needs_review');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ZZ Safety Card', 'ZZ Safety Council', _verification_status => 'verified')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('c3')->'credential'->>'id')::uuid, _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot mark a credential verified');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('c4', public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('c1')->'credential'->>'id')::uuid, _credential_status => 'expired', _expiry_date => DATE '2024-01-01'));
SELECT pg_temp.ok(pg_temp.got('c4')->'credential'->>'credential_status' = 'expired' AND pg_temp.got('c4')->'credential'->>'expiry_date' = '2024-01-01',
  'a credential can be corrected by id');
SELECT pg_temp.keep('c5', public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('c1')->'credential'->>'id')::uuid, _clear_expiry_date => true, _evidence_url => ''));
SELECT pg_temp.ok(pg_temp.got('c5')->'credential'->>'expiry_date' IS NULL AND pg_temp.got('c5')->'credential'->>'evidence_url' IS NULL,
  'an expiry date and the evidence address can be cleared');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('c2')->'credential'->>'id')::uuid, _credential_name => 'ZZ Master Roofer', _issuer => 'ZZ Roofing Board', _issued_date => DATE '2020-03-01')$q$) = 'CONFLICT',
  'renaming a credential onto another one of the same expert is a conflict');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('c1')->'credential'->>'id')::uuid, _credential_name => 'x', _expected_updated_at => now() - interval '1 day')$q$) = 'CONFLICT'
  AND pg_temp.code($q$SELECT public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000ee', _credential_name => 'x')$q$) = 'INVALID_INPUT',
  'a stale version is a conflict; an unknown id is refused');
SELECT pg_temp.keep('c6', public.fulfillment_set_verification('0f800000-0000-4000-8000-00000000000a', 'authority_credential', (pg_temp.got('c1')->'credential'->>'id')::uuid, 'verified', 'https://lookup.invalid/MR-1'));
SELECT pg_temp.ok(pg_temp.got('c6')->'record'->>'verification_status' = 'verified', 'the existing verification control still verifies a credential');
SELECT pg_temp.keep('c7', public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('c1')->'credential'->>'id')::uuid, _evidence_url => 'https://other.invalid/proof'));
SELECT pg_temp.ok(pg_temp.got('c7')->'credential'->>'verification_status' = 'needs_review',
  'a person changing the evidence address of a verified credential resets it to needs_review');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('c1')->'credential'->>'id')::uuid, _credential_name => 'x')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_update_authority_credential('0f800000-0000-4000-8000-00000000000b', (pg_temp.got('c1')->'credential'->>'id')::uuid, _credential_name => 'x')$q$) = 'INVALID_INPUT',
  'an FMM of client B cannot edit client A''s credential, by client id or by guessing the id under their own');

-- 5. Memberships ---------------------------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('m1', public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Builders Association', 'member', 'active'));
SELECT pg_temp.keep('m1b', public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', ' zz builders ASSOCIATION ', 'member', 'lapsed'));
SELECT pg_temp.ok((pg_temp.got('m1')->>'created')::boolean AND NOT (pg_temp.got('m1b')->>'created')::boolean
  AND pg_temp.got('m1')->'membership'->>'id' = pg_temp.got('m1b')->'membership'->>'id' AND pg_temp.got('m1b')->'membership'->>'membership_status' = 'lapsed',
  'a membership upsert is idempotent on organization and relationship, ignoring case and spacing');
SELECT pg_temp.keep('m2', public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Builders Association', 'board'));
SELECT pg_temp.ok((pg_temp.got('m2')->>'created')::boolean AND pg_temp.got('m2')->'membership'->>'id' <> pg_temp.got('m1')->'membership'->>'id',
  'the same organization with a different relationship is a separate membership');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_authority_membership('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('m2')->'membership'->>'id')::uuid, _relationship_type => 'member')$q$) = 'CONFLICT',
  'moving a membership onto another with the same organization and relationship is a conflict');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Bad', 'cousin')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Bad', 'member', 'sort of')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000b1', 'ZZ Bad')$q$) = 'INVALID_INPUT',
  'an unknown relationship or status, and another client''s expert, are refused');
SELECT pg_temp.keep('m3', public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ZZ Chamber', 'member', _record_key => 'zz-mem-chamber'));
SELECT pg_temp.keep('m3b', public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ZZ Chamber of Commerce', 'member', _record_key => 'zz-mem-chamber'));
SELECT pg_temp.ok(pg_temp.got('m3b')->'membership'->>'id' = pg_temp.got('m3')->'membership'->>'id' AND pg_temp.got('m3b')->'membership'->>'organization' = 'ZZ Chamber of Commerce',
  'a membership upsert with the same record_key updates the same row');
SELECT pg_temp.keep('m4', public.fulfillment_update_authority_membership('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('m1')->'membership'->>'id')::uuid, _membership_status => 'active', _source_url => 'https://assoc.invalid/ann'));
SELECT pg_temp.ok(pg_temp.got('m4')->'membership'->>'membership_status' = 'active' AND pg_temp.got('m4')->'membership'->>'source_url' = 'https://assoc.invalid/ann',
  'a membership can be corrected by id');
SELECT pg_temp.keep('m5', public.fulfillment_set_verification('0f800000-0000-4000-8000-00000000000a', 'authority_membership', (pg_temp.got('m1')->'membership'->>'id')::uuid, 'verified'));
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('m6', public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Builders Association', 'member', 'pending'));
SELECT pg_temp.ok(pg_temp.got('m6')->'membership'->>'verification_status' = 'needs_review'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_authority_membership('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ZZ Other', 'member', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent''s change to a verified membership resets it, and an agent cannot store one as verified');

-- 6. Media features ---------------------------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('f1', public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Home Magazine', 'https://mag.invalid/ann-profile/', '0f800000-0000-4000-8000-0000000000a2', 'interview',
  _published_date => DATE '2026-10-01', _service_ids => ARRAY['0f800000-0000-4000-8000-0000000000a5']::uuid[]));
SELECT pg_temp.ok((pg_temp.got('f1')->>'created')::boolean AND pg_temp.got('f1')->'media_feature'->>'feature_url' = 'https://mag.invalid/ann-profile'
  AND pg_temp.got('f1')->'service_ids' = '["0f800000-0000-4000-8000-0000000000a5"]'::jsonb AND pg_temp.got('f1')->'media_feature'->>'verification_status' = 'needs_review',
  'a media feature is created with its services; the address is normalized; needs_review');
SELECT pg_temp.keep('f1b', public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Home Magazine', 'HTTPS://MAG.invalid/ann-profile', '0f800000-0000-4000-8000-0000000000a2', 'expert_quote', _service_ids => ARRAY['0f800000-0000-4000-8000-0000000000a6']::uuid[]));
SELECT pg_temp.ok(NOT (pg_temp.got('f1b')->>'created')::boolean AND pg_temp.got('f1b')->'media_feature'->>'id' = pg_temp.got('f1')->'media_feature'->>'id'
  AND pg_temp.got('f1b')->'service_ids' = '["0f800000-0000-4000-8000-0000000000a6"]'::jsonb AND pg_temp.got('f1b')->'media_feature'->>'coverage_type' = 'expert_quote',
  'the same address for the same expert updates the same feature and replaces its services');
SELECT pg_temp.keep('f1c', public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Home Magazine', 'https://mag.invalid/ann-profile', '0f800000-0000-4000-8000-0000000000a2'));
SELECT pg_temp.ok(pg_temp.got('f1c')->'service_ids' = '["0f800000-0000-4000-8000-0000000000a6"]'::jsonb, 'leaving service ids out keeps the existing services');
SELECT pg_temp.ok((SELECT count(*) FROM public.media_features WHERE client_id = '0f800000-0000-4000-8000-00000000000a' AND publication = 'ZZ Home Magazine') = 1, 'one media feature row for that address');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Sneaky', 'https://sneaky.invalid/x', '0f800000-0000-4000-8000-0000000000a2', 'mention', _service_ids => ARRAY['0f800000-0000-4000-8000-0000000000b5']::uuid[])$q$) = 'INVALID_INPUT'
  AND (SELECT count(*) FROM public.media_features WHERE client_id = '0f800000-0000-4000-8000-00000000000a' AND publication = 'ZZ Sneaky') = 0,
  'a service of another client is refused and no partial feature is left behind');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Bad', 'no url')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Bad', 'https://bad.invalid/x', '0f800000-0000-4000-8000-0000000000b1')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', '  ', 'https://bad.invalid/y')$q$) = 'INVALID_INPUT',
  'a bad address, another client''s expert and a blank publication are refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Many', 'https://many.invalid/x', '0f800000-0000-4000-8000-0000000000a2', 'mention', _service_ids => (SELECT array_agg(gen_random_uuid()) FROM generate_series(1, 21)))$q$) = 'INVALID_INPUT',
  'more than 20 linked services are refused');
SELECT pg_temp.keep('f2', public.fulfillment_update_media_feature('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('f1')->'media_feature'->>'id')::uuid, _clear_published_date => true, _clear_entity => true, _mentioned_entity => 'ZZ Test Business A'));
SELECT pg_temp.ok(pg_temp.got('f2')->'media_feature'->>'published_date' IS NULL AND pg_temp.got('f2')->'media_feature'->>'entity_id' IS NULL
  AND pg_temp.got('f2')->'media_feature'->>'mentioned_entity' = 'ZZ Test Business A',
  'a media feature can be corrected by id: date and expert can be cleared');
SELECT pg_temp.keep('f3', public.fulfillment_update_media_feature('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('f1')->'media_feature'->>'id')::uuid, _entity_id => '0f800000-0000-4000-8000-0000000000a2', _service_ids => ARRAY[]::uuid[]));
SELECT pg_temp.ok(pg_temp.got('f3')->'service_ids' = '[]'::jsonb AND pg_temp.got('f3')->'media_feature'->>'entity_id' = '0f800000-0000-4000-8000-0000000000a2',
  'an empty service list clears the links; the expert can be set again');
SELECT pg_temp.keep('f4', public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Other Mag', 'https://othermag.invalid/x', '0f800000-0000-4000-8000-0000000000a2'));
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_media_feature('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('f4')->'media_feature'->>'id')::uuid, _feature_url => 'https://mag.invalid/ann-profile')$q$) = 'CONFLICT',
  'moving a feature onto an address already recorded for that expert is a conflict');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_media_feature('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('f4')->'media_feature'->>'id')::uuid, _expected_updated_at => now() - interval '1 day', _publication => 'x')$q$) = 'CONFLICT',
  'a stale version is a conflict');
SELECT pg_temp.keep('f5', public.fulfillment_set_verification('0f800000-0000-4000-8000-00000000000a', 'media_feature', (pg_temp.got('f4')->'media_feature'->>'id')::uuid, 'verified'));
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('f6', public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Other Mag', 'https://othermag.invalid/x', '0f800000-0000-4000-8000-0000000000a2', 'press_release'));
SELECT pg_temp.ok(pg_temp.got('f6')->'media_feature'->>'verification_status' = 'needs_review'
  AND pg_temp.code($q$SELECT public.fulfillment_upsert_media_feature('0f800000-0000-4000-8000-00000000000a', 'ZZ Z', 'https://z.invalid/x', '0f800000-0000-4000-8000-0000000000a2', 'mention', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent''s change to a verified media feature resets it, and an agent cannot store one as verified');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_media_feature('0f800000-0000-4000-8000-00000000000b', (pg_temp.got('f4')->'media_feature'->>'id')::uuid, _publication => 'x')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_update_media_feature('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('f4')->'media_feature'->>'id')::uuid, _publication => 'x')$q$) = 'FORBIDDEN',
  'client B''s FMM cannot edit client A''s media feature');

-- 7. Services an expert speaks to ----------------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('s1', public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', ARRAY['0f800000-0000-4000-8000-0000000000a5', '0f800000-0000-4000-8000-0000000000a6']::uuid[]));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('s1')->'service_ids') = 2, 'an expert can be linked to services');
SELECT pg_temp.keep('s2', public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', ARRAY['0f800000-0000-4000-8000-0000000000a6']::uuid[]));
SELECT pg_temp.ok(pg_temp.got('s2')->'service_ids' = '["0f800000-0000-4000-8000-0000000000a6"]'::jsonb AND (SELECT count(*) FROM public.authority_expert_services WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2') = 1,
  'setting the services again makes the list exactly what was sent');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', ARRAY['0f800000-0000-4000-8000-0000000000b5']::uuid[])$q$) = 'INVALID_INPUT'
  AND (SELECT count(*) FROM public.authority_expert_services WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2') = 1
  AND pg_temp.code($q$SELECT public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a1', ARRAY['0f800000-0000-4000-8000-0000000000a5']::uuid[])$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', NULL)$q$) = 'INVALID_INPUT',
  'another client''s service, a business entity and a missing list are refused and change nothing');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', ARRAY['0f800000-0000-4000-8000-0000000000a5']::uuid[])$q$) = 'OK',
  'an agent can set an expert''s services');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('s3', public.fulfillment_set_expert_services('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', ARRAY[]::uuid[]));
SELECT pg_temp.ok(pg_temp.got('s3')->'service_ids' = '[]'::jsonb, 'an empty list clears an expert''s services');

-- 8. Permissions (people only) -----------------------------------------------------------------------------------------------------
SELECT pg_temp.keep('p1', public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'name_and_likeness', 'signed_form', 'Name and photo on the website only', CURRENT_DATE - 30, NULL, false, 'https://forms.invalid/ann-signed'));
SELECT pg_temp.ok((pg_temp.got('p1')->>'created')::boolean AND pg_temp.got('p1')->'permission'->>'status' = 'granted'
  AND (pg_temp.got('p1')->'permission'->>'is_active')::boolean AND pg_temp.got('p1')->'permission'->>'recorded_by' = '0f800000-0000-4000-8000-000000000002'
  AND pg_temp.got('p1')->'permission'->>'evidence_type' = 'signed_form',
  'an FMM records a permission: granted, active, with its evidence and who recorded it');
SELECT pg_temp.keep('p1b', public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'name_and_likeness', 'email', _expires_on => DATE '2099-12-31'));
SELECT pg_temp.ok(NOT (pg_temp.got('p1b')->>'created')::boolean AND pg_temp.got('p1b')->'permission'->>'id' = pg_temp.got('p1')->'permission'->>'id'
  AND pg_temp.got('p1b')->'permission'->>'expires_on' = '2099-12-31' AND pg_temp.got('p1b')->'permission'->>'scope_note' = 'Name and photo on the website only'
  AND (SELECT count(*) FROM public.expert_permissions WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2' AND permission_type = 'name_and_likeness' AND status = 'granted') = 1,
  'recording the same permission again renews the one active grant and keeps what was not sent');
SELECT pg_temp.keep('p1c', public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'name_and_likeness', _clear_expires_on => true));
SELECT pg_temp.ok(pg_temp.got('p1c')->'permission'->>'expires_on' IS NULL, 'the end date can be cleared');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use', 'carrier_pigeon')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'mind_reading')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use', 'email', _evidence_url => 'nope')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use', 'email', _granted_on => CURRENT_DATE - 20, _expires_on => CURRENT_DATE - 40)$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use', 'email', _granted_on => CURRENT_DATE + 3)$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a1', 'headshot_use')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000b1', 'headshot_use')$q$) = 'INVALID_INPUT',
  'an unknown evidence or permission type, a bad evidence address, an end date before the start, a future grant date, a business and another client''s expert are refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'topics_off_limits', 'email')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'other', 'email')$q$) = 'INVALID_INPUT',
  'topics_off_limits and other need a scope note');
SELECT pg_temp.keep('p2', public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'topics_off_limits', 'recorded_statement', 'No politics, no pricing talk'));
SELECT pg_temp.ok((pg_temp.got('p2')->>'created')::boolean, 'a topics_off_limits permission with a scope note is recorded');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'topics_off_limits', _scope_note => '')$q$) = 'INVALID_INPUT'
  AND (SELECT scope_note FROM public.expert_permissions WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2' AND permission_type = 'topics_off_limits') = 'No politics, no pricing talk',
  'clearing the scope note of a topics_off_limits permission is refused and the note is kept');
SELECT pg_temp.keep('p3', public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use', 'email', _granted_on => CURRENT_DATE - 400, _expires_on => CURRENT_DATE - 200));
SELECT pg_temp.ok(NOT (pg_temp.got('p3')->'permission'->>'is_active')::boolean AND (pg_temp.got('p3')->'permission'->>'is_expired')::boolean
  AND pg_temp.got('p3')->'permission'->>'status' = 'granted',
  'a grant past its end date is stored as granted but reads as expired and not active');
SELECT pg_temp.ok(public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'name_and_likeness')
  AND NOT public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use')
  AND public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use', CURRENT_DATE - 300)
  AND NOT public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use', CURRENT_DATE - 401)
  AND NOT public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'ghostwritten_byline')
  AND NOT public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'name_and_likeness')
  AND NOT public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'headshot_use', CURRENT_DATE - 199),
  'has_permission: active yes; expired no; valid inside its dates; not before it started; other type, other expert and after the end date no');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'name_and_likeness')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_revoke_expert_permission('0f800000-0000-4000-8000-00000000000a', (SELECT id FROM public.expert_permissions WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2' AND permission_type = 'topics_off_limits'))$q$) = 'FORBIDDEN',
  'an agent can neither record nor revoke a permission');
SELECT pg_temp.ok(public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'name_and_likeness')
  AND (SELECT count(*) FROM public.expert_permissions WHERE client_id = '0f800000-0000-4000-8000-00000000000a') = 3,
  'an agent can read what is permitted');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(NOT public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2', 'name_and_likeness')
  AND pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'name_and_likeness')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_revoke_expert_permission('0f800000-0000-4000-8000-00000000000a', (SELECT id FROM public.expert_permissions WHERE client_id = '0f800000-0000-4000-8000-00000000000b' LIMIT 1))$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_revoke_expert_permission('0f800000-0000-4000-8000-00000000000b', (pg_temp.got('p1')->'permission'->>'id')::uuid)$q$) = 'INVALID_INPUT',
  'an FMM of client B cannot see, record, or revoke client A''s permissions');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000004');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'name_and_likeness')$q$) = 'FORBIDDEN',
  'a client user cannot record a permission');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('p4', public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ghostwritten_byline', 'signed_form'));
SELECT pg_temp.ok((pg_temp.got('p4')->>'created')::boolean, 'an admin can record a permission');
SELECT pg_temp.keep('r1', public.fulfillment_revoke_expert_permission('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('p4')->'permission'->>'id')::uuid, 'Bob changed his mind'));
SELECT pg_temp.ok(pg_temp.got('r1')->'permission'->>'status' = 'revoked' AND pg_temp.got('r1')->'permission'->>'revoked_by' = '0f800000-0000-4000-8000-000000000001'
  AND pg_temp.got('r1')->'permission'->>'revoked_at' IS NOT NULL AND pg_temp.got('r1')->'permission'->>'revoked_reason' = 'Bob changed his mind'
  AND NOT (pg_temp.got('r1')->'permission'->>'is_active')::boolean AND NOT (pg_temp.got('r1')->>'already_revoked')::boolean,
  'a person can revoke a permission; who, when and why are recorded');
SELECT pg_temp.keep('r2', public.fulfillment_revoke_expert_permission('0f800000-0000-4000-8000-00000000000a', (pg_temp.got('p4')->'permission'->>'id')::uuid));
SELECT pg_temp.ok((pg_temp.got('r2')->>'already_revoked')::boolean AND pg_temp.got('r2')->'permission'->>'revoked_reason' = 'Bob changed his mind',
  'revoking twice changes nothing');
SELECT pg_temp.ok(NOT public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ghostwritten_byline'), 'a revoked permission is not in force');
SELECT pg_temp.keep('p5', public.fulfillment_record_expert_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ghostwritten_byline', 'email'));
SELECT pg_temp.ok((pg_temp.got('p5')->>'created')::boolean AND pg_temp.got('p5')->'permission'->>'id' <> pg_temp.got('p4')->'permission'->>'id'
  AND public.fulfillment_expert_has_permission('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ghostwritten_byline')
  AND (SELECT count(*) FROM public.expert_permissions WHERE entity_id = '0f800000-0000-4000-8000-0000000000a3' AND permission_type = 'ghostwritten_byline') = 2,
  'after a revocation the permission can be granted again as a new row; the revoked one is kept');
RESET ROLE;
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.expert_permissions (client_id, entity_id, permission_type, status) VALUES ('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', 'ghostwritten_byline', 'granted')$q$) = '23505'
  AND pg_temp.code($q$UPDATE public.expert_permissions SET status = 'revoked' WHERE entity_id = '0f800000-0000-4000-8000-0000000000a3' AND permission_type = 'ghostwritten_byline' AND status = 'granted'$q$) = '23514',
  'the table allows one active grant per expert and type, and a revoked row needs its revoked_at');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('h2', public.fulfillment_record_history('0f800000-0000-4000-8000-00000000000a', 'expert_permission', (pg_temp.got('p1')->'permission'->>'id')::uuid));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('h2')->'entries') >= 3,
  'the history of a permission shows when it was recorded, renewed and changed');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_set_verification('0f800000-0000-4000-8000-00000000000a', 'expert_permission', (pg_temp.got('p1')->'permission'->>'id')::uuid, 'verified')$q$) = 'INVALID_INPUT',
  'a permission is not a verifiable record');

-- 9. The overview --------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('o1', public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('o1')->'experts') = 2
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('o1')->'experts') e WHERE e->'entity'->>'entity_type' <> 'expert')
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('o1')->'experts') e WHERE e->'entity'->>'client_id' <> '0f800000-0000-4000-8000-00000000000a'),
  'the overview lists the client''s experts only (no business, no other client)');
SELECT pg_temp.keep('o2', public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a2'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('o2')->'experts') = 1
  AND (pg_temp.got('o2')->'experts'->0->'counts'->>'credentials')::int = 2
  AND (pg_temp.got('o2')->'experts'->0->'counts'->>'memberships')::int = 2
  AND (pg_temp.got('o2')->'experts'->0->'counts'->>'permissions')::int = 3
  AND (pg_temp.got('o2')->'experts'->0->'counts'->>'permissions_active')::int = 2
  AND (pg_temp.got('o2')->'experts'->0->'counts'->>'services')::int = 1
  AND (pg_temp.got('o2')->'experts'->0->'counts'->>'media_features')::int >= 5
  AND (pg_temp.got('o2')->'experts'->0->'counts'->>'profiles')::int = 5,
  'the overview counts credentials, memberships, permissions (total and in force), services, media features and profiles');
SELECT pg_temp.ok((pg_temp.got('o2')->'experts'->0->'details'->>'short_bio') IS NULL AND pg_temp.got('o2')->'experts'->0->'details'->>'onboarding_stage' = 'ready'
  AND jsonb_array_length(pg_temp.got('o2')->'experts'->0->'services') = 1 AND pg_temp.got('o2')->'experts'->0->'services'->0->>'name' = 'ZZ Decks',
  'the overview carries the details and the services with their names');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('o2')->'experts'->0->'permissions') p
    WHERE p->>'permission_type' = 'headshot_use' AND (p->>'is_expired')::boolean AND NOT (p->>'is_active')::boolean)
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('o2')->'experts'->0->'permissions') p
    WHERE p->>'permission_type' = 'name_and_likeness' AND (p->>'is_active')::boolean AND NOT (p->>'is_expired')::boolean),
  'each permission in the overview says whether it is active or expired');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a1')$q$) = 'INVALID_INPUT',
  'the overview refuses the business entity as an expert');
SELECT pg_temp.keep('o3', public.fulfillment_save_expert_details('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3', _client_contact_id => '0f800000-0000-4000-8000-0000000000a7'));
SELECT pg_temp.keep('o4', public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3'));
SELECT pg_temp.ok(pg_temp.got('o4')->'experts'->0->'details'->>'client_contact_id' = '0f800000-0000-4000-8000-0000000000a7'
  AND pg_temp.got('o4')->'experts'->0->'details'->>'client_contact_name' = 'ZZ Contact Ann'
  AND position('zz-private-contact@p8.invalid' IN pg_temp.got('o4')::text) = 0 AND position('555-0142-ZZ' IN pg_temp.got('o4')::text) = 0,
  'a person sees the contact id and name, and never the contact''s email or phone');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('o5', public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a', '0f800000-0000-4000-8000-0000000000a3'));
SELECT pg_temp.ok(pg_temp.got('o5')->'experts'->0->'details'->>'client_contact_id' = '0f800000-0000-4000-8000-0000000000a7'
  AND NOT (pg_temp.got('o5')->'experts'->0->'details' ? 'client_contact_name')
  AND position('ZZ Contact Ann' IN pg_temp.got('o5')::text) = 0
  AND position('zz-private-contact@p8.invalid' IN pg_temp.got('o5')::text) = 0 AND position('555-0142-ZZ' IN pg_temp.got('o5')::text) = 0,
  'an agent sees only the contact id: not the name, email or phone');
SELECT pg_temp.keep('o6', public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000a'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('o6')->'experts') = 2, 'an agent can read the overview of its client');
SELECT pg_temp.act_as('0f800000-0000-4000-8000-000000000006');
SELECT pg_temp.keep('o7', public.fulfillment_expert_overview('0f800000-0000-4000-8000-00000000000b'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('o7')->'experts') = 1 AND position('ZZ Ann Expert' IN pg_temp.got('o7')::text) = 0
  AND position('ZZ Contact Ann' IN pg_temp.got('o7')::text) = 0,
  'client B''s overview holds only client B''s expert');

-- 10. Verification registry ------------------------------------------------------------------------------------------------------------
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_verification_rules WHERE table_name = 'authority_expert_details') = 7
  AND NOT EXISTS (SELECT 1 FROM public.fulfillment_verification_rules WHERE table_name IN ('expert_permissions', 'authority_expert_services'))
  AND NOT EXISTS (SELECT 1 FROM public.fulfillment_verification_rules WHERE table_name = 'authority_expert_details' AND column_name IN ('short_bio', 'long_bio', 'headshot_url', 'preferred_topics')),
  'the administrative columns of expert details are listed; the bios, headshot and topics are not');
SELECT pg_temp.ok(public.ff_record_type_for_table('authority_expert_details') = 'expert_details' AND public.ff_record_type_for_table('expert_permissions') = 'expert_permission'
  AND public.ff_record_type_for_table('keywords') = 'keyword' AND public.ff_record_type_for_table('marketing_tools') = 'tool'
  AND public.ff_record_type_for_table('ai_prompt_sets') = 'ai_prompt_set' AND public.ff_record_type_for_table('authority_credentials') = 'authority_credential'
  AND public.ff_record_type_for_table('media_features') = 'media_feature' AND public.ff_record_type_for_table('authority_memberships') = 'authority_membership',
  'ff_record_type_for_table covers the new tables and still every earlier one');
SELECT pg_temp.ok((SELECT count(*) FROM (VALUES ('keyword'), ('keyword_target_page'), ('technical_seo_issue'), ('website_page'), ('buyer_question'), ('authority_entity'),
    ('authority_profile'), ('authority_membership'), ('authority_credential'), ('business_citation'), ('maps_listing'), ('media_feature'), ('authority_project'),
    ('authority_review'), ('backlink'), ('authority_opportunity'), ('client_domain'), ('tool'), ('client_contact'), ('business_info')) v (t)
    WHERE EXISTS (SELECT 1 FROM public.ff_record_type_info(v.t))) = 20
  AND (SELECT verifiable FROM public.ff_record_type_info('expert_details')) AND NOT (SELECT verifiable FROM public.ff_record_type_info('expert_permission'))
  AND (SELECT people_only FROM public.ff_record_type_info('business_info')),
  'ff_record_type_info still holds all 20 earlier record types and adds expert details (verifiable) and permissions (history only)');

-- 11. Cascades -----------------------------------------------------------------------------------------------------------------------
DELETE FROM public.client_contacts WHERE id = '0f800000-0000-4000-8000-0000000000a7';
SELECT pg_temp.ok((SELECT client_contact_id IS NULL FROM public.authority_expert_details WHERE entity_id = '0f800000-0000-4000-8000-0000000000a3'),
  'deleting a client contact clears the expert''s contact link and keeps the details');
DELETE FROM public.authority_entities WHERE id = '0f800000-0000-4000-8000-0000000000a2';
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.authority_expert_details WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2')
  AND NOT EXISTS (SELECT 1 FROM public.expert_permissions WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2')
  AND NOT EXISTS (SELECT 1 FROM public.authority_expert_services WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2')
  AND NOT EXISTS (SELECT 1 FROM public.authority_credentials WHERE entity_id = '0f800000-0000-4000-8000-0000000000a2'),
  'deleting an expert removes its details, permissions, service links and credentials');

-- 12. Audit ----------------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*) >= 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_details' AND client_id = '0f800000-0000-4000-8000-00000000000a' AND actor_kind = 'agent')
  AND (SELECT count(*) >= 4 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_details' AND client_id = '0f800000-0000-4000-8000-00000000000a' AND actor_kind = 'fmm'),
  'changes to expert details are in the audit log with the kind of actor');
SELECT pg_temp.ok((SELECT count(*) >= 4 FROM public.fulfillment_audit_log WHERE table_name = 'expert_permissions' AND client_id = '0f800000-0000-4000-8000-00000000000a' AND actor_kind IN ('fmm', 'admin'))
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'expert_permissions' AND action = 'UPDATE' AND after->>'status' = 'revoked' AND actor_kind = 'admin'),
  'recording, renewing and revoking permissions are in the audit log, including who revoked');
SELECT pg_temp.ok((SELECT count(*) >= 2 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_services' AND client_id = '0f800000-0000-4000-8000-00000000000a')
  AND (SELECT count(*) >= 2 FROM public.fulfillment_audit_log WHERE table_name = 'authority_credentials' AND client_id = '0f800000-0000-4000-8000-00000000000a' AND actor_kind IN ('fmm', 'agent')),
  'service links and credential changes are in the audit log');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p8_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
