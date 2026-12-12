-- Behaviour, isolation and secrecy test for 20261213130000_fulfillment_expert_images.
--
-- Self-contained: creates synthetic clients, people, an agent account and experts INSIDE a transaction,
-- exercises the table, the bucket settings, the portal (service_role) and people (authenticated)
-- functions as each caller, and rolls back. Nothing is kept. Any failed expectation raises
-- 'FAILED: <what>'. A clean run ends by raising 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied. (No file is stored by this test: Storage objects are
-- covered by the HTTP test in docs/fulfillment/evidence/2026-12-10-phase9/api_tests.py.)

BEGIN;

UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0fb00000-0000-4000-8000-00000000000a', 'ZZ Image Test A', 'https://zz-i9a.invalid'),
  ('0fb00000-0000-4000-8000-00000000000b', 'ZZ Image Test B', 'https://zz-i9b.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0fb00000-0000-4000-8000-000000000001', 'i9-admin@test.invalid',    '{"role":"admin"}'),
  ('0fb00000-0000-4000-8000-000000000002', 'i9-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0fb00000-0000-4000-8000-000000000003', 'i9-designer@test.invalid', '{"role":"web_designer"}'),
  ('0fb00000-0000-4000-8000-000000000004', 'i9-client-a@test.invalid', '{"role":"client"}'),
  ('0fb00000-0000-4000-8000-000000000005', 'i9-agent-a@test.invalid',  '{"role":"client"}'),
  ('0fb00000-0000-4000-8000-000000000006', 'i9-fmm-b@test.invalid',    '{"role":"fmm"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0fb00000-0000-4000-8000-00000000000a'::uuid] WHERE id IN ('0fb00000-0000-4000-8000-000000000002', '0fb00000-0000-4000-8000-000000000003', '0fb00000-0000-4000-8000-000000000004');
UPDATE public.profiles SET associated_client_ids = ARRAY['0fb00000-0000-4000-8000-00000000000b'::uuid] WHERE id = '0fb00000-0000-4000-8000-000000000006';

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES ('0fb00000-0000-4000-8000-000000000005', 'zz-i9-agent-a', 'Image test agent A');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('0fb00000-0000-4000-8000-000000000005', '0fb00000-0000-4000-8000-00000000000a');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0fb00000-0000-4000-8000-00000000000a', 'authority', 'active'), ('0fb00000-0000-4000-8000-00000000000b', 'authority', 'active');

INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary, role_title) VALUES
  ('0fb00000-0000-4000-8000-0000000000a1', '0fb00000-0000-4000-8000-00000000000a', 'business', 'ZZ Test Business A', true, NULL),
  ('0fb00000-0000-4000-8000-0000000000a2', '0fb00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Ann Photo', false, 'Owner'),
  ('0fb00000-0000-4000-8000-0000000000a3', '0fb00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Bob Photo', false, NULL),
  ('0fb00000-0000-4000-8000-0000000000a4', '0fb00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Cap Photo', false, NULL),
  ('0fb00000-0000-4000-8000-0000000000a5', '0fb00000-0000-4000-8000-00000000000a', 'expert', 'ZZ Rate Photo', false, NULL),
  ('0fb00000-0000-4000-8000-0000000000b1', '0fb00000-0000-4000-8000-00000000000b', 'expert', 'ZZ Bea Photo', false, NULL);

CREATE TEMP TABLE i9_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE i9_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
CREATE TEMP TABLE i9_secrets (s text PRIMARY KEY) ON COMMIT DROP;
GRANT ALL ON i9_results, i9_out, i9_secrets TO authenticated, anon, service_role;
GRANT USAGE ON SEQUENCE i9_results_n_seq TO authenticated, anon, service_role;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO i9_results (check_name) VALUES (label);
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
  INSERT INTO i9_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM i9_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.S(_k text) RETURNS text LANGUAGE sql AS $$ SELECT v #>> '{}' FROM i9_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.secret(_s text) RETURNS void LANGUAGE sql AS $$ INSERT INTO i9_secrets (s) VALUES (_s) ON CONFLICT DO NOTHING $$;
-- Loads the active link's token and signs the expert in with the setup code (as service_role); keeps tok<name> and ses<name>.
CREATE OR REPLACE FUNCTION pg_temp.signin(_name text, _entity uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE l record; o jsonb;
BEGIN
  SELECT * INTO l FROM public.expert_portal_links WHERE entity_id = _entity AND status = 'active';
  PERFORM pg_temp.keep('tok' || _name, to_jsonb(l.token));
  PERFORM pg_temp.secret(l.token); PERFORM pg_temp.secret(l.token_hash); PERFORM pg_temp.secret(l.setup_code);
  SET LOCAL ROLE service_role;
  o := public.expert_portal_set_password(l.token, l.setup_code, 'correct horse battery 91');
  RESET ROLE;
  IF NOT COALESCE((o->>'ok')::boolean, false) THEN RAISE EXCEPTION 'FAILED: could not sign in %', _name; END IF;
  PERFORM pg_temp.keep('ses' || _name, o->'session');
  PERFORM pg_temp.secret(o->>'session');
END $$;
-- The image row, as the owner.
CREATE OR REPLACE FUNCTION pg_temp.img(_id text) RETURNS public.authority_expert_images LANGUAGE sql AS $$
  SELECT * FROM public.authority_expert_images WHERE id = _id::uuid
$$;
SELECT pg_temp.secret('correct horse battery 91');

--   A = ...0a (authority active)  B = ...0b
--   admin 001, FMM for A 002, web designer 003, client user 004, agent A 005, FMM for B 006
--   experts: A has Ann (a2), Bob (a3), Cap (a4), Rate (a5) and a business (a1); B has Bea (b1)

-- 0. Structure, bucket and privileges ---------------------------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.authority_expert_images'::regclass), 'row-level security is on for authority_expert_images');
SELECT pg_temp.ok(has_table_privilege('authenticated', 'public.authority_expert_images', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.authority_expert_images', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.authority_expert_images', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.authority_expert_images', 'DELETE')
  AND NOT has_table_privilege('anon', 'public.authority_expert_images', 'SELECT'),
  'signed-in callers can only read the table (no write grant); anon has nothing');
SELECT pg_temp.ok((SELECT count(*) FROM pg_policy WHERE polrelid = 'public.authority_expert_images'::regclass) = 1
  AND (SELECT polcmd FROM pg_policy WHERE polrelid = 'public.authority_expert_images'::regclass) = 'r',
  'the only policy is a SELECT policy (same pattern as the other authority tables)');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'expert-media' AND public = false AND file_size_limit = 10485760
  AND allowed_mime_types @> ARRAY['image/jpeg', 'image/png', 'image/webp'] AND cardinality(allowed_mime_types) = 3),
  'the expert-media bucket is private, limited to 10 MB and to jpeg, png and webp only');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
    AND (COALESCE(qual, '') || COALESCE(with_check, '')) LIKE '%expert-media%'),
  'no storage policy of any role mentions the expert-media bucket');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
    AND (COALESCE(qual, '') || COALESCE(with_check, '')) NOT LIKE '%bucket_id%'),
  'every policy on storage.objects is limited to one bucket, so none can reach expert-media for anon or authenticated');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.expert_portal_begin_image_upload(text,text,text,bigint,text)', 'public.expert_portal_get_image_path(text,text,uuid)',
    'public.expert_portal_confirm_image_upload(text,text,uuid,bigint,text,integer,integer)', 'public.expert_portal_update_image(text,text,uuid,text,text,boolean)',
    'public.expert_portal_remove_image(text,text,uuid)']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') OR NOT has_function_privilege('service_role', f, 'EXECUTE')),
  'the five portal image functions can be executed by service_role only');
SELECT pg_temp.ok(has_function_privilege('authenticated', 'public.fulfillment_remove_expert_image(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fulfillment_remove_expert_image(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.fulfillment_remove_expert_image(uuid,uuid)', 'EXECUTE'),
  'the staff remove function is for signed-in callers only (it checks admin or FMM inside)');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'authority_expert_images_one_main' AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%main%'),
  'a partial unique index allows at most one active main image per expert');
SELECT pg_temp.ok((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.authority_expert_images'::regclass AND NOT tgisinternal
   AND tgname IN ('authority_expert_images_audit', 'authority_expert_images_agent_edit_guard', 'update_authority_expert_images_updated_at', 'authority_expert_images_expert_only')) = 4,
  'audit, agent edit guard, updated_at and expert-only triggers are in place');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_verification_rules WHERE table_name = 'authority_expert_images') = 9,
  'nine administrative columns are registered in the verification rules');
SELECT pg_temp.ok((SELECT table_name FROM public.ff_record_type_info('expert_image')) = 'authority_expert_images'
  AND (SELECT verifiable FROM public.ff_record_type_info('expert_image'))
  AND public.ff_record_type_for_table('authority_expert_images') = 'expert_image'
  AND public.ff_record_type_for_table('authority_expert_details') = 'expert_details',
  'record type expert_image is registered and the earlier types still resolve');

SELECT pg_temp.signin('Ann', '0fb00000-0000-4000-8000-0000000000a2');
SELECT pg_temp.signin('Bob', '0fb00000-0000-4000-8000-0000000000a3');
SELECT pg_temp.signin('Cap', '0fb00000-0000-4000-8000-0000000000a4');
SELECT pg_temp.signin('Rate', '0fb00000-0000-4000-8000-0000000000a5');
SELECT pg_temp.signin('Bea', '0fb00000-0000-4000-8000-0000000000b1');
SELECT pg_temp.keep('unknown', to_jsonb(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_')));

-- 1. Begin an upload -----------------------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('b_nosess', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), NULL, 'image/jpeg', 1000, 'main'));
SELECT pg_temp.keep('b_fake', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('unknown'), 'image/jpeg', 1000, 'main'));
SELECT pg_temp.keep('b_othersess', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesBob'), 'image/jpeg', 1000, 'main'));
SELECT pg_temp.keep('b_badtok', public.expert_portal_begin_image_upload(pg_temp.S('unknown'), pg_temp.S('sesAnn'), 'image/jpeg', 1000, 'main'));
SELECT pg_temp.keep('b_gif', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/gif', 1000, 'main'));
SELECT pg_temp.keep('b_svg', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/svg+xml', 1000, 'main'));
SELECT pg_temp.keep('b_heic', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/heic', 1000, 'main'));
SELECT pg_temp.keep('b_html', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'text/html', 1000, 'main'));
SELECT pg_temp.keep('b_zero', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/png', 0, 'main'));
SELECT pg_temp.keep('b_big', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/png', 10485761, 'main'));
SELECT pg_temp.keep('b_kind', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/png', 1000, 'cover'));
SELECT pg_temp.keep('b_null', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), NULL, NULL, NULL));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('b_nosess') = '{"ok": false, "code": "unauthorized"}'::jsonb AND pg_temp.got('b_fake') = pg_temp.got('b_nosess') AND pg_temp.got('b_othersess') = pg_temp.got('b_nosess'),
  'no session, a made-up session and another expert''s session all get unauthorized');
SELECT pg_temp.ok(pg_temp.got('b_badtok') = '{"ok": false, "code": "not_found"}'::jsonb, 'an unknown link token is the generic not_found');
SELECT pg_temp.ok(pg_temp.got('b_gif') = '{"ok": false, "code": "invalid", "fields": ["mime_type"]}'::jsonb
  AND pg_temp.got('b_svg') = pg_temp.got('b_gif') AND pg_temp.got('b_heic') = pg_temp.got('b_gif') AND pg_temp.got('b_html') = pg_temp.got('b_gif'),
  'gif, svg, heic and html are refused, naming only the field');
SELECT pg_temp.ok(pg_temp.got('b_zero') = '{"ok": false, "code": "invalid", "fields": ["size_bytes"]}'::jsonb AND pg_temp.got('b_big') = pg_temp.got('b_zero'),
  'size 0 and size over 10 MB are refused');
SELECT pg_temp.ok(pg_temp.got('b_kind') = '{"ok": false, "code": "invalid", "fields": ["image_kind"]}'::jsonb
  AND pg_temp.got('b_null') = '{"ok": false, "code": "invalid", "fields": ["image_kind", "mime_type", "size_bytes"]}'::jsonb,
  'an unknown kind and missing values are refused');
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_images WHERE client_id IN ('0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-00000000000b')) = 0, 'every refusal above left no row behind (counted for this test''s own clients: Dev may hold real photos)');

SET LOCAL ROLE service_role;
SELECT pg_temp.keep('b1', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/jpeg', 2048, 'main'));
SELECT pg_temp.keep('b2', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/png', 4096, 'additional'));
SELECT pg_temp.keep('b3', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/webp', 4096, 'additional'));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('b1')->>'ok')::boolean AND pg_temp.got('b1')->>'storage_path' ~ '^0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a2/[0-9a-f-]{36}\.jpg$'
  AND pg_temp.got('b2')->>'storage_path' LIKE '%.png' AND pg_temp.got('b3')->>'storage_path' LIKE '%.webp',
  'a valid begin returns a server-chosen path client/entity/uuid.ext with the extension from the declared type');
SELECT pg_temp.ok((SELECT status = 'pending' AND verification_status = 'self_reported' AND uploaded_by_kind = 'expert' AND data_source = 'expert_portal' AND image_kind = 'main' AND created_by IS NULL AND verified_by IS NULL
                     FROM pg_temp.img(pg_temp.got('b1')->>'image_id')),
  'the new row is pending, self_reported, uploaded by the expert, with no creator and no verifier');
SELECT pg_temp.ok((SELECT storage_path = pg_temp.got('b1')->>'storage_path' FROM pg_temp.img(pg_temp.got('b1')->>'image_id')), 'the stored path is the one returned');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('prof0', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('prof0')->'profile'->'images' = '[]'::jsonb, 'a pending upload is not shown on the page');

-- 2. Path lookup and confirm ---------------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('p_own', public.expert_portal_get_image_path(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b1')->>'image_id')::uuid));
SELECT pg_temp.keep('p_other', public.expert_portal_get_image_path(pg_temp.S('tokBob'), pg_temp.S('sesBob'), (pg_temp.got('b1')->>'image_id')::uuid));
SELECT pg_temp.keep('p_bea', public.expert_portal_get_image_path(pg_temp.S('tokBea'), pg_temp.S('sesBea'), (pg_temp.got('b1')->>'image_id')::uuid));
SELECT pg_temp.keep('p_none', public.expert_portal_get_image_path(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), gen_random_uuid()));
SELECT pg_temp.keep('p_nosess', public.expert_portal_get_image_path(pg_temp.S('tokAnn'), NULL, (pg_temp.got('b1')->>'image_id')::uuid));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('p_own')->>'ok')::boolean AND pg_temp.got('p_own')->>'storage_path' = pg_temp.got('b1')->>'storage_path' AND pg_temp.got('p_own')->>'mime_type' = 'image/jpeg',
  'the path lookup works for the expert''s own pending image');
SELECT pg_temp.ok(pg_temp.got('p_other') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('p_bea') = pg_temp.got('p_other') AND pg_temp.got('p_none') = pg_temp.got('p_other'),
  'another expert (same client or another client) and an unknown id get the same generic not_found');
SELECT pg_temp.ok(pg_temp.got('p_nosess') = '{"ok": false, "code": "unauthorized"}'::jsonb, 'the path lookup needs a session');

SET LOCAL ROLE service_role;
SELECT pg_temp.keep('c_mime', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b1')->>'image_id')::uuid, 2048, 'image/png', 100, 100));
SELECT pg_temp.keep('c_size', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b1')->>'image_id')::uuid, 10485761, 'image/jpeg', 100, 100));
SELECT pg_temp.keep('c_dim', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b1')->>'image_id')::uuid, 2048, 'image/jpeg', 0, 30000));
SELECT pg_temp.keep('c_cross', public.expert_portal_confirm_image_upload(pg_temp.S('tokBob'), pg_temp.S('sesBob'), (pg_temp.got('b1')->>'image_id')::uuid, 2048, 'image/jpeg', 100, 100));
SELECT pg_temp.keep('c_nosess', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), NULL, (pg_temp.got('b1')->>'image_id')::uuid, 2048, 'image/jpeg', 100, 100));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('c_mime') = '{"ok": false, "code": "invalid", "fields": ["mime_type"]}'::jsonb, 'confirm refuses a type that differs from the declared one');
SELECT pg_temp.ok(pg_temp.got('c_size') = '{"ok": false, "code": "invalid", "fields": ["size_bytes"]}'::jsonb, 'confirm refuses a real size over 10 MB');
SELECT pg_temp.ok(pg_temp.got('c_dim') = '{"ok": false, "code": "invalid", "fields": ["height", "width"]}'::jsonb, 'confirm refuses impossible dimensions');
SELECT pg_temp.ok(pg_temp.got('c_cross') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('c_nosess') = '{"ok": false, "code": "unauthorized"}'::jsonb,
  'another expert cannot confirm the image (not_found); no session is unauthorized');
SELECT pg_temp.ok((SELECT status = 'pending' FROM pg_temp.img(pg_temp.got('b1')->>'image_id')), 'refused confirmations changed nothing: the image is still pending');

SET LOCAL ROLE service_role;
SELECT pg_temp.keep('c1', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b1')->>'image_id')::uuid, 1900, 'image/jpeg', 800, 600));
SELECT pg_temp.keep('c1_again', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b1')->>'image_id')::uuid, 1900, 'image/jpeg', 800, 600));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('c1')->>'ok')::boolean AND (SELECT status = 'active' AND size_bytes = 1900 AND width = 800 AND height = 600 AND image_kind = 'main' AND sort_order >= 1
                     FROM pg_temp.img(pg_temp.got('b1')->>'image_id')),
  'confirm records the real size and dimensions and activates the image');
SELECT pg_temp.ok(pg_temp.got('c1_again') = '{"ok": false, "code": "not_found"}'::jsonb, 'confirming an image twice is not_found (it is no longer pending)');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('c1')->'profile'->'images') = 1
  AND pg_temp.got('c1')->'profile'->'images'->0->>'kind' = 'main' AND pg_temp.got('c1')->'profile'->'images'->0->>'review' = 'awaiting_review'
  AND NOT (pg_temp.got('c1')->'profile'->'images'->0 ? 'status') AND NOT (pg_temp.got('c1')->'profile'->'images'->0 ? 'mime_type'),
  'the profile lists the active image with kind, review label, size and no internal fields');

-- 3. One main image ----------------------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('c2', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b2')->>'image_id')::uuid, 3000, 'image/png', 400, 400));
SELECT pg_temp.keep('c3', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b3')->>'image_id')::uuid, 3000, 'image/webp', 400, 400));
SELECT pg_temp.keep('b4', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/jpeg', 5000, 'main'));
SELECT pg_temp.keep('c4', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b4')->>'image_id')::uuid, 4900, 'image/jpeg', 1200, 800));
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.authority_expert_images WHERE entity_id = '0fb00000-0000-4000-8000-0000000000a2' AND status = 'active' AND image_kind = 'main') = 1
  AND (SELECT id::text FROM public.authority_expert_images WHERE entity_id = '0fb00000-0000-4000-8000-0000000000a2' AND status = 'active' AND image_kind = 'main') = pg_temp.got('b4')->>'image_id'
  AND (SELECT image_kind FROM pg_temp.img(pg_temp.got('b1')->>'image_id')) = 'additional',
  'confirming a new main photo demotes the previous main to additional: exactly one active main');
SELECT pg_temp.ok(pg_temp.got('c4')->'profile'->'images'->0->>'id' = pg_temp.got('b4')->>'image_id' AND jsonb_array_length(pg_temp.got('c4')->'profile'->'images') = 4,
  'the main photo is listed first, then the others (4 active)');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status)
  VALUES ('0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a2', '0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a2/0fb00000-0000-4000-8000-0000000000f1.jpg', 'main', 'image/jpeg', 100, 'active')$q$) = '23505',
  'the database itself refuses a second active main image');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status)
  VALUES ('0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a2', '../../etc/passwd.jpg', 'additional', 'image/jpeg', 100, 'active')$q$) = '23514',
  'the database refuses a storage path that is not client/entity/uuid.ext');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status)
  VALUES ('0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a1', '0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a1/0fb00000-0000-4000-8000-0000000000f2.jpg', 'additional', 'image/jpeg', 100, 'active')$q$) <> 'OK',
  'an image cannot belong to a business entity (experts only)');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status)
  VALUES ('0fb00000-0000-4000-8000-00000000000b', '0fb00000-0000-4000-8000-0000000000a2', '0fb00000-0000-4000-8000-00000000000b/0fb00000-0000-4000-8000-0000000000a2/0fb00000-0000-4000-8000-0000000000f3.jpg', 'additional', 'image/jpeg', 100, 'active')$q$) <> 'OK',
  'an image cannot name another client''s expert (composite foreign key)');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status)
  VALUES ('0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a2', '0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a2/0fb00000-0000-4000-8000-0000000000f4.gif', 'additional', 'image/gif', 100, 'active')$q$) = '23514',
  'the database refuses gif by mime type and by extension');

-- 4. Caption, alternative text, make main --------------------------------------------------------------------------------------------
SELECT pg_temp.keep('id_main', to_jsonb(pg_temp.got('b4')->>'image_id'));
SELECT pg_temp.keep('id_png', to_jsonb(pg_temp.got('b2')->>'image_id'));
UPDATE public.authority_expert_images SET verification_status = 'verified', verified_by = '0fb00000-0000-4000-8000-000000000001', last_verified_at = now() WHERE id = (pg_temp.got('b2')->>'image_id')::uuid;
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('u1', public.expert_portal_update_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b2')->>'image_id')::uuid, '  On a job site  ', 'A roofer on a ladder', NULL));
SELECT pg_temp.keep('u_long', public.expert_portal_update_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b2')->>'image_id')::uuid, repeat('x', 301), NULL, NULL));
SELECT pg_temp.keep('u_long2', public.expert_portal_update_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b2')->>'image_id')::uuid, NULL, repeat('y', 301), NULL));
SELECT pg_temp.keep('u_cross', public.expert_portal_update_image(pg_temp.S('tokBob'), pg_temp.S('sesBob'), (pg_temp.got('b2')->>'image_id')::uuid, 'hijack', NULL, true));
SELECT pg_temp.keep('u_pending', public.expert_portal_update_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), gen_random_uuid(), 'x', NULL, NULL));
SELECT pg_temp.keep('u_nosess', public.expert_portal_update_image(pg_temp.S('tokAnn'), NULL, (pg_temp.got('b2')->>'image_id')::uuid, 'x', NULL, NULL));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('u1')->>'ok')::boolean AND (SELECT caption = 'On a job site' AND alt_text = 'A roofer on a ladder' FROM pg_temp.img(pg_temp.got('b2')->>'image_id')),
  'caption and alternative text are saved (trimmed)');
SELECT pg_temp.ok((SELECT verification_status = 'self_reported' AND verified_by IS NULL AND data_source = 'expert_portal' FROM pg_temp.img(pg_temp.got('b2')->>'image_id')),
  'an expert''s edit to a verified image un-verifies it (self_reported, no verifier)');
SELECT pg_temp.ok(pg_temp.got('u_long') = '{"ok": false, "code": "invalid", "fields": ["caption"]}'::jsonb AND pg_temp.got('u_long2') = '{"ok": false, "code": "invalid", "fields": ["alt_text"]}'::jsonb,
  'a caption or alternative text over 300 characters is refused');
SELECT pg_temp.ok(pg_temp.got('u_cross') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('u_pending') = pg_temp.got('u_cross') AND pg_temp.got('u_nosess') = '{"ok": false, "code": "unauthorized"}'::jsonb
  AND (SELECT caption = 'On a job site' AND image_kind = 'additional' FROM pg_temp.img(pg_temp.got('b2')->>'image_id')),
  'another expert''s edit and an unknown image are not_found and change nothing');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('u2', public.expert_portal_update_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b2')->>'image_id')::uuid, '', NULL, true));
SELECT pg_temp.keep('u3', public.expert_portal_update_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b2')->>'image_id')::uuid, NULL, NULL, true));
RESET ROLE;
SELECT pg_temp.ok((SELECT image_kind = 'main' AND caption IS NULL AND alt_text = 'A roofer on a ladder' FROM pg_temp.img(pg_temp.got('b2')->>'image_id'))
  AND (SELECT image_kind = 'additional' FROM pg_temp.img(pg_temp.got('b4')->>'image_id'))
  AND (SELECT count(*) FROM public.authority_expert_images WHERE entity_id = '0fb00000-0000-4000-8000-0000000000a2' AND status = 'active' AND image_kind = 'main') = 1,
  'make main swaps the main photo (the old one becomes additional), an empty caption clears it, and there is still exactly one main');
SELECT pg_temp.ok((pg_temp.got('u3')->>'ok')::boolean AND (SELECT count(*) FROM public.authority_expert_images WHERE entity_id = '0fb00000-0000-4000-8000-0000000000a2' AND status = 'active' AND image_kind = 'main') = 1,
  'make main on the photo that is already main changes nothing');

-- 5. Remove (soft delete) ------------------------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('r_cross', public.expert_portal_remove_image(pg_temp.S('tokBob'), pg_temp.S('sesBob'), (pg_temp.got('b3')->>'image_id')::uuid));
SELECT pg_temp.keep('r_nosess', public.expert_portal_remove_image(pg_temp.S('tokAnn'), NULL, (pg_temp.got('b3')->>'image_id')::uuid));
SELECT pg_temp.keep('r1', public.expert_portal_remove_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b3')->>'image_id')::uuid));
SELECT pg_temp.keep('r1_again', public.expert_portal_remove_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b3')->>'image_id')::uuid));
SELECT pg_temp.keep('u_removed', public.expert_portal_update_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b3')->>'image_id')::uuid, 'back from the dead', NULL, NULL));
SELECT pg_temp.keep('b5', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/png', 900, 'additional'));
SELECT pg_temp.keep('r_pending', public.expert_portal_remove_image(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b5')->>'image_id')::uuid));
SELECT pg_temp.keep('c_removed', public.expert_portal_confirm_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b5')->>'image_id')::uuid, 900, 'image/png', 10, 10));
SELECT pg_temp.keep('prof1', public.expert_portal_get_profile(pg_temp.S('tokAnn'), pg_temp.S('sesAnn')));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('r_cross') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('r_nosess') = '{"ok": false, "code": "unauthorized"}'::jsonb
  AND (SELECT count(*) FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_images' AND record_id = (pg_temp.got('b3')->>'image_id')::uuid AND (after->>'status') = 'removed') = 1,
  'another expert cannot remove the image (not_found) and no session is unauthorized; only the owner''s own removal is in the audit log');
SELECT pg_temp.ok((pg_temp.got('r1')->>'ok')::boolean AND pg_temp.got('r1')->>'storage_path' = pg_temp.got('b3')->>'storage_path'
  AND (SELECT status = 'removed' FROM pg_temp.img(pg_temp.got('b3')->>'image_id')),
  'remove is a soft delete: the row stays with status removed and the path goes to the Edge Function');
SELECT pg_temp.ok(pg_temp.got('r1_again') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('u_removed') = pg_temp.got('r1_again'),
  'a removed image cannot be removed again or edited (not_found)');
SELECT pg_temp.ok((pg_temp.got('r_pending')->>'ok')::boolean AND pg_temp.got('c_removed') = '{"ok": false, "code": "not_found"}'::jsonb,
  'a pending upload can be removed, and then it can no longer be confirmed');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('prof1')->'profile'->'images') = 3
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('prof1')->'profile'->'images') e WHERE e->>'id' = pg_temp.got('b3')->>'image_id'),
  'removed and pending images are not on the page (3 active remain)');

-- 6. Caps: 20 photos, 20 uploads per hour, stale pending uploads ----------------------------------------------------------------------
INSERT INTO public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status, uploaded_by_kind, created_at)
SELECT '0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a4',
       '0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a4/0fb00000-0000-4000-8000-0000000001' || lpad(g::text, 2, '0') || '.jpg',
       'additional', 'image/jpeg', 100, 'active', 'admin', now() - interval '3 hours'
FROM generate_series(1, 20) g;
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('cap1', public.expert_portal_begin_image_upload(pg_temp.S('tokCap'), pg_temp.S('sesCap'), 'image/jpeg', 100, 'additional'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('cap1') = '{"ok": false, "code": "invalid", "fields": ["images"]}'::jsonb, 'with 20 active photos a 21st upload is refused (field images)');
UPDATE public.authority_expert_images SET status = 'removed' WHERE storage_path LIKE '%0fb00000-0000-4000-8000-000000000101.jpg';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('cap2', public.expert_portal_begin_image_upload(pg_temp.S('tokCap'), pg_temp.S('sesCap'), 'image/jpeg', 100, 'additional'));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('cap2')->>'ok')::boolean, 'after one is removed a new upload is allowed again');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('cap3', public.expert_portal_begin_image_upload(pg_temp.S('tokCap'), pg_temp.S('sesCap'), 'image/jpeg', 100, 'additional'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('cap3') = pg_temp.got('cap1'), 'a pending upload counts towards the 20 (19 active + 1 pending)');
UPDATE public.authority_expert_images SET status = 'pending' WHERE storage_path LIKE '%0fb00000-0000-4000-8000-000000000102.jpg';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('cap4', public.expert_portal_confirm_image_upload(pg_temp.S('tokCap'), pg_temp.S('sesCap'), (pg_temp.got('cap2')->>'image_id')::uuid, 100, 'image/jpeg', 10, 10));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('cap4')->>'ok')::boolean, 'the pending upload can be confirmed while the active count is under 20');

-- Rate: 20 uploads inside the last hour are the limit (rows from 2 hours ago do not count).
INSERT INTO public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status, uploaded_by_kind, created_at)
SELECT '0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a5',
       '0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a5/0fb00000-0000-4000-8000-0000000002' || lpad(g::text, 2, '0') || '.png',
       'additional', 'image/png', 100, 'removed', 'expert', now() - interval '10 minutes'
FROM generate_series(1, 20) g;
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('rate1', public.expert_portal_begin_image_upload(pg_temp.S('tokRate'), pg_temp.S('sesRate'), 'image/png', 100, 'additional'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('rate1') = '{"ok": false, "code": "rate_limited"}'::jsonb, 'after 20 uploads in an hour (even ones since removed) the 21st is rate_limited');
UPDATE public.authority_expert_images SET created_at = now() - interval '2 hours' WHERE entity_id = '0fb00000-0000-4000-8000-0000000000a5';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('rate2', public.expert_portal_begin_image_upload(pg_temp.S('tokRate'), pg_temp.S('sesRate'), 'image/png', 100, 'additional'));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('rate2')->>'ok')::boolean, 'uploads older than an hour no longer count: the limit is a rolling hour');

-- Stale pending uploads are retired by the next begin and their paths handed back for deletion.
INSERT INTO public.authority_expert_images (id, client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status, uploaded_by_kind, created_at)
VALUES ('0fb00000-0000-4000-8000-0000000003a1', '0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a3',
        '0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a3/0fb00000-0000-4000-8000-0000000003a1.jpg', 'additional', 'image/jpeg', 100, 'pending', 'expert', now() - interval '2 hours');
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('st_confirm', public.expert_portal_confirm_image_upload(pg_temp.S('tokBob'), pg_temp.S('sesBob'), '0fb00000-0000-4000-8000-0000000003a1', 100, 'image/jpeg', 10, 10));
SELECT pg_temp.keep('st_begin', public.expert_portal_begin_image_upload(pg_temp.S('tokBob'), pg_temp.S('sesBob'), 'image/jpeg', 100, 'additional'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('st_confirm') = '{"ok": false, "code": "not_found"}'::jsonb, 'a pending upload older than an hour can no longer be confirmed');
SELECT pg_temp.ok((pg_temp.got('st_begin')->>'ok')::boolean AND pg_temp.got('st_begin')->'stale_paths' = '["0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a3/0fb00000-0000-4000-8000-0000000003a1.jpg"]'::jsonb
  AND (SELECT status = 'removed' FROM pg_temp.img('0fb00000-0000-4000-8000-0000000003a1')),
  'the next begin retires the stale pending row and returns its path for deletion');

-- 7. Tenant isolation, module gating, flag --------------------------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('bea_prof', public.expert_portal_get_profile(pg_temp.S('tokBea'), pg_temp.S('sesBea')));
SELECT pg_temp.keep('bea_b', public.expert_portal_begin_image_upload(pg_temp.S('tokBea'), pg_temp.S('sesBea'), 'image/jpeg', 100, 'main'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('bea_prof')->'profile'->'images' = '[]'::jsonb AND (pg_temp.got('bea_b')->>'ok')::boolean
  AND pg_temp.got('bea_b')->>'storage_path' LIKE '0fb00000-0000-4000-8000-00000000000b/0fb00000-0000-4000-8000-0000000000b1/%',
  'another client''s expert sees none of Ann''s images and her path is under her own client and expert');
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '0fb00000-0000-4000-8000-00000000000b' AND module_key = 'authority';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('mod_b', public.expert_portal_begin_image_upload(pg_temp.S('tokBea'), pg_temp.S('sesBea'), 'image/jpeg', 100, 'main'));
SELECT pg_temp.keep('mod_u', public.expert_portal_update_image(pg_temp.S('tokBea'), pg_temp.S('sesBea'), (pg_temp.got('bea_b')->>'image_id')::uuid, 'x', NULL, NULL));
SELECT pg_temp.keep('mod_r', public.expert_portal_remove_image(pg_temp.S('tokBea'), pg_temp.S('sesBea'), (pg_temp.got('bea_b')->>'image_id')::uuid));
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'active' WHERE client_id = '0fb00000-0000-4000-8000-00000000000b' AND module_key = 'authority';
SELECT pg_temp.ok(pg_temp.got('mod_b') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('mod_u') = pg_temp.got('mod_b') AND pg_temp.got('mod_r') = pg_temp.got('mod_b'),
  'with the client''s Authority module paused, begin, update and remove are the generic not_found');
UPDATE public.feature_flags SET enabled = false WHERE key = 'fulfillment_experts';
SET LOCAL ROLE service_role;
SELECT pg_temp.keep('flag_b', public.expert_portal_begin_image_upload(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), 'image/jpeg', 100, 'main'));
SELECT pg_temp.keep('flag_p', public.expert_portal_get_image_path(pg_temp.S('tokAnn'), pg_temp.S('sesAnn'), (pg_temp.got('b4')->>'image_id')::uuid));
RESET ROLE;
UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';
SELECT pg_temp.ok(pg_temp.got('flag_b') = '{"ok": false, "code": "not_found"}'::jsonb AND pg_temp.got('flag_p') = pg_temp.got('flag_b'), 'with the feature flag off the image functions are the generic not_found');

-- 8. Who can read the table, who cannot write ----------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('adm_n', to_jsonb((SELECT count(*) FROM public.authority_expert_images WHERE status = 'active')));
RESET ROLE;
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('fmma_n', to_jsonb((SELECT count(*) FROM public.authority_expert_images WHERE client_id = '0fb00000-0000-4000-8000-00000000000a')));
SELECT pg_temp.keep('fmma_b', to_jsonb((SELECT count(*) FROM public.authority_expert_images WHERE client_id = '0fb00000-0000-4000-8000-00000000000b')));
RESET ROLE;
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000006');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('fmmb_a', to_jsonb((SELECT count(*) FROM public.authority_expert_images WHERE client_id = '0fb00000-0000-4000-8000-00000000000a')));
SELECT pg_temp.keep('fmmb_b', to_jsonb((SELECT count(*) FROM public.authority_expert_images WHERE client_id = '0fb00000-0000-4000-8000-00000000000b')));
RESET ROLE;
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000005');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('ag_a', to_jsonb((SELECT count(*) FROM public.authority_expert_images WHERE client_id = '0fb00000-0000-4000-8000-00000000000a')));
SELECT pg_temp.keep('ag_b', to_jsonb((SELECT count(*) FROM public.authority_expert_images WHERE client_id = '0fb00000-0000-4000-8000-00000000000b')));
RESET ROLE;
SELECT pg_temp.ok((pg_temp.got('adm_n')->>0)::int >= 20, 'an admin reads the images');
SELECT pg_temp.ok((pg_temp.got('fmma_n')->>0)::int > 0 AND pg_temp.got('fmma_b') = '0'::jsonb, 'an FMM reads their own client''s images and none of another client''s');
SELECT pg_temp.ok(pg_temp.got('fmmb_a') = '0'::jsonb AND (pg_temp.got('fmmb_b')->>0)::int >= 0, 'an FMM of another client cannot read client A''s images');
SELECT pg_temp.ok((pg_temp.got('ag_a')->>0)::int > 0 AND pg_temp.got('ag_b') = '0'::jsonb, 'an agent assigned to client A reads A''s images (read-only) and none of B''s');
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000004');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('cl_n', to_jsonb((SELECT count(*) FROM public.authority_expert_images)));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('cl_n') = '0'::jsonb, 'a client user reads no images');
SET LOCAL ROLE anon;
SELECT pg_temp.keep('anon_sel', to_jsonb(pg_temp.code($q$SELECT count(*) FROM public.authority_expert_images$q$)));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('anon_sel') = '"42501"'::jsonb, 'anon cannot select the table (permission denied)');
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('w_ins', to_jsonb(pg_temp.code($q$INSERT INTO public.authority_expert_images (client_id, entity_id, storage_path, mime_type, size_bytes) VALUES ('0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a2', '0fb00000-0000-4000-8000-00000000000a/0fb00000-0000-4000-8000-0000000000a2/0fb00000-0000-4000-8000-0000000000f9.jpg', 'image/jpeg', 1)$q$)));
SELECT pg_temp.keep('w_upd', to_jsonb(pg_temp.code($q$UPDATE public.authority_expert_images SET caption = 'x'$q$)));
SELECT pg_temp.keep('w_del', to_jsonb(pg_temp.code($q$DELETE FROM public.authority_expert_images$q$)));
SELECT pg_temp.keep('w_fn', to_jsonb(pg_temp.code(format($q$SELECT public.expert_portal_begin_image_upload(%L, %L, 'image/jpeg', 100, 'main')$q$, pg_temp.S('tokAnn'), pg_temp.S('sesAnn')))));
SELECT pg_temp.keep('w_fn2', to_jsonb(pg_temp.code(format($q$SELECT public.expert_portal_remove_image(%L, %L, gen_random_uuid())$q$, pg_temp.S('tokAnn'), pg_temp.S('sesAnn')))));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('w_ins') = '"42501"'::jsonb AND pg_temp.got('w_upd') = '"42501"'::jsonb AND pg_temp.got('w_del') = '"42501"'::jsonb,
  'even an admin session cannot insert, update or delete the table directly (no write grant)');
SELECT pg_temp.ok(pg_temp.got('w_fn') = '"42501"'::jsonb AND pg_temp.got('w_fn2') = '"42501"'::jsonb, 'a signed-in caller cannot call the portal image functions');
SET LOCAL ROLE anon;
SELECT pg_temp.keep('anon_fn', to_jsonb(pg_temp.code(format($q$SELECT public.expert_portal_begin_image_upload(%L, %L, 'image/jpeg', 100, 'main')$q$, pg_temp.S('tokAnn'), pg_temp.S('sesAnn')))));
SELECT pg_temp.keep('anon_fn2', to_jsonb(pg_temp.code(format($q$SELECT public.expert_portal_get_image_path(%L, %L, gen_random_uuid())$q$, pg_temp.S('tokAnn'), pg_temp.S('sesAnn')))));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('anon_fn') = '"42501"'::jsonb AND pg_temp.got('anon_fn2') = '"42501"'::jsonb, 'anon cannot call the portal image functions either');

-- 9. People remove, verification, agents --------------------------------------------------------------------------------------------
SELECT pg_temp.keep('staff_img', to_jsonb((SELECT id FROM public.authority_expert_images WHERE entity_id = '0fb00000-0000-4000-8000-0000000000a2' AND status = 'active' AND image_kind = 'additional' LIMIT 1)));
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000005');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('ag_rm', to_jsonb(pg_temp.code(format($q$SELECT public.fulfillment_remove_expert_image('0fb00000-0000-4000-8000-00000000000a', %L)$q$, pg_temp.S('staff_img')))));
SELECT pg_temp.keep('ag_ver', to_jsonb(pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0fb00000-0000-4000-8000-00000000000a', 'expert_image', %L, 'verified')$q$, pg_temp.S('staff_img')))));
SELECT pg_temp.keep('ag_ver2', to_jsonb(pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0fb00000-0000-4000-8000-00000000000a', 'expert_image', %L, 'needs_review')$q$, pg_temp.S('staff_img')))));
SELECT pg_temp.keep('ag_hist', public.fulfillment_record_history('0fb00000-0000-4000-8000-00000000000a', 'expert_image', pg_temp.S('staff_img')::uuid));
SELECT pg_temp.keep('ag_over', public.fulfillment_expert_overview('0fb00000-0000-4000-8000-00000000000a', '0fb00000-0000-4000-8000-0000000000a2'));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('ag_rm') = '"FORBIDDEN"'::jsonb, 'an agent cannot remove an expert''s photo');
SELECT pg_temp.ok(pg_temp.got('ag_ver') = '"FORBIDDEN"'::jsonb AND pg_temp.got('ag_ver2') = '"FORBIDDEN"'::jsonb, 'an agent cannot verify (or change the verification of) a photo');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('ag_over')->'experts'->0->'images') = 3 AND (pg_temp.got('ag_over')->'experts'->0->'counts'->>'images')::int = 3
  AND pg_temp.got('ag_over')->'experts'->0->'images'->0->>'image_kind' = 'main',
  'the overview an agent reads lists the 3 active images (main first) and counts them');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('ag_hist')->'entries') >= 1, 'an agent can read an image''s history');
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000003');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('wd_rm', to_jsonb(pg_temp.code(format($q$SELECT public.fulfillment_remove_expert_image('0fb00000-0000-4000-8000-00000000000a', %L)$q$, pg_temp.S('staff_img')))));
RESET ROLE;
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000006');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('fmmb_rm', to_jsonb(pg_temp.code(format($q$SELECT public.fulfillment_remove_expert_image('0fb00000-0000-4000-8000-00000000000a', %L)$q$, pg_temp.S('staff_img')))));
SELECT pg_temp.keep('fmmb_ver', to_jsonb(pg_temp.code(format($q$SELECT public.fulfillment_set_verification('0fb00000-0000-4000-8000-00000000000a', 'expert_image', %L, 'verified')$q$, pg_temp.S('staff_img')))));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('wd_rm') = '"FORBIDDEN"'::jsonb AND pg_temp.got('fmmb_rm') = '"FORBIDDEN"'::jsonb AND pg_temp.got('fmmb_ver') = '"FORBIDDEN"'::jsonb,
  'a web designer and an FMM of another client are refused (remove and verify)');
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('fmm_ver', public.fulfillment_set_verification('0fb00000-0000-4000-8000-00000000000a', 'expert_image', pg_temp.S('staff_img')::uuid, 'verified', NULL, 'Looks like the owner'));
SELECT pg_temp.keep('fmm_hist', public.fulfillment_record_history('0fb00000-0000-4000-8000-00000000000a', 'expert_image', pg_temp.S('staff_img')::uuid));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('fmm_ver')->'verification'->>'verification_status' = 'verified' AND (SELECT verification_status = 'verified' AND verified_by = '0fb00000-0000-4000-8000-000000000002' AND last_verified_at IS NOT NULL FROM pg_temp.img(pg_temp.S('staff_img'))),
  'an FMM of the client can verify a photo; the verifier and time are recorded');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('fmm_hist')->'verifications') >= 1, 'the verification shows in the photo''s history');
-- An agent's edit to a verified image returns it to needs_review (the existing guard, now on this table).
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000005');
UPDATE public.authority_expert_images SET caption = 'agent wrote this' WHERE id = pg_temp.S('staff_img')::uuid;
SELECT pg_temp.ok((SELECT verification_status = 'needs_review' AND verified_by IS NULL FROM pg_temp.img(pg_temp.S('staff_img'))), 'an agent''s change to a verified image returns it to needs_review');
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('fmm_rm', public.fulfillment_remove_expert_image('0fb00000-0000-4000-8000-00000000000a', pg_temp.S('staff_img')::uuid));
SELECT pg_temp.keep('fmm_rm_again', to_jsonb(pg_temp.code(format($q$SELECT public.fulfillment_remove_expert_image('0fb00000-0000-4000-8000-00000000000a', %L)$q$, pg_temp.S('staff_img')))));
SELECT pg_temp.keep('fmm_rm_other', to_jsonb(pg_temp.code(format($q$SELECT public.fulfillment_remove_expert_image('0fb00000-0000-4000-8000-00000000000a', %L)$q$, pg_temp.got('bea_b')->>'image_id'))));
RESET ROLE;
SELECT pg_temp.ok(pg_temp.got('fmm_rm')->>'storage_path' IS NOT NULL AND (SELECT status = 'removed' FROM pg_temp.img(pg_temp.S('staff_img'))),
  'an FMM of the client can remove a photo (soft delete, path returned for the stored file)');
SELECT pg_temp.ok(pg_temp.got('fmm_rm_again') = '"INVALID_INPUT"'::jsonb AND pg_temp.got('fmm_rm_other') = '"INVALID_INPUT"'::jsonb,
  'removing a removed photo, or another client''s photo through this client, is refused');
SELECT pg_temp.act_as('0fb00000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.keep('adm_over', public.fulfillment_expert_overview('0fb00000-0000-4000-8000-00000000000a'));
RESET ROLE;
SELECT pg_temp.ok((SELECT bool_and((e->'counts'->>'images')::int = jsonb_array_length(e->'images')) FROM jsonb_array_elements(pg_temp.got('adm_over')->'experts') e),
  'for every expert the overview''s image count equals the number of images listed');

-- 10. Audit: who did what, and no secret anywhere -------------------------------------------------------------------------------------
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_images' AND record_id = (pg_temp.got('b1')->>'image_id')::uuid AND action = 'INSERT' AND actor_kind = 'expert' AND actor_id IS NULL)
  AND EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_images' AND record_id = (pg_temp.got('b1')->>'image_id')::uuid AND action = 'UPDATE' AND actor_kind = 'expert' AND actor_id IS NULL),
  'the expert''s upload and confirmation are audited with actor kind expert and no user id');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_images' AND record_id = (pg_temp.got('b3')->>'image_id')::uuid AND action = 'UPDATE' AND actor_kind = 'expert' AND (after->>'status') = 'removed'),
  'the expert''s removal is audited as an update to status removed');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_images' AND record_id = pg_temp.S('staff_img')::uuid AND actor_kind = 'fmm' AND (after->>'status') = 'removed'
    AND actor_id = '0fb00000-0000-4000-8000-000000000002'),
  'a person''s removal is audited with their own id and kind');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.fulfillment_audit_log WHERE table_name = 'authority_expert_images' AND actor_kind = 'agent' AND actor_id = '0fb00000-0000-4000-8000-000000000005'),
  'the agent''s change is audited as an agent');
SELECT pg_temp.ok((SELECT count(*) FROM i9_secrets) >= 12, 'the scan below covers every token, hash, setup code, password and session this test produced');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM i9_secrets s JOIN public.fulfillment_audit_log a ON (COALESCE(a.before::text, '') || COALESCE(a.after::text, '')) LIKE '%' || s.s || '%'),
  'no token, token hash, setup code, password or session token appears anywhere in the audit log');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM i9_secrets s WHERE pg_temp.got('adm_over')::text LIKE '%' || s.s || '%' OR pg_temp.got('ag_over')::text LIKE '%' || s.s || '%'
    OR pg_temp.got('ag_hist')::text LIKE '%' || s.s || '%' OR pg_temp.got('fmm_hist')::text LIKE '%' || s.s || '%' OR pg_temp.got('prof1')::text LIKE '%' || s.s || '%' OR pg_temp.got('c4')::text LIKE '%' || s.s || '%'),
  'no answer a person, an agent or the expert gets (overview, history, profile, confirm) contains a secret');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM i9_secrets s WHERE pg_temp.got('b1')::text LIKE '%' || s.s || '%' OR pg_temp.got('u1')::text LIKE '%' || s.s || '%' OR pg_temp.got('r1')::text LIKE '%' || s.s || '%'),
  'neither the begin, update nor remove answers contain a secret');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM i9_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
