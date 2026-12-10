-- Behaviour test for 20261212100000_fulfillment_verification_rules.
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the rule as each of them, and rolls back. Any failed
-- expectation raises 'FAILED: <what>'. A clean run ends by raising
-- 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.
--
-- Note on time: a transaction has one now(). Where a record is verified and then
-- edited inside this test, last_verified_at is moved back one day first, so the
-- test looks like two separate requests (as in real use).

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f600000-0000-4000-8000-00000000000a', 'ZZ Rules Test A', 'https://zz-p6a.invalid'),
  ('0f600000-0000-4000-8000-00000000000b', 'ZZ Rules Test B', 'https://zz-p6b.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f600000-0000-4000-8000-000000000001', 'p6-admin@test.invalid',    '{"role":"admin"}'),
  ('0f600000-0000-4000-8000-000000000002', 'p6-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f600000-0000-4000-8000-000000000003', 'p6-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f600000-0000-4000-8000-000000000004', 'p6-client-a@test.invalid', '{"role":"client"}'),
  ('0f600000-0000-4000-8000-000000000005', 'p6-agent-a@test.invalid',  '{"role":"client"}'),
  ('0f600000-0000-4000-8000-000000000006', 'p6-fmm-b@test.invalid',    '{"role":"fmm"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0f600000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0f600000-0000-4000-8000-000000000002', '0f600000-0000-4000-8000-000000000003', '0f600000-0000-4000-8000-000000000004');
UPDATE public.profiles SET associated_client_ids = ARRAY['0f600000-0000-4000-8000-00000000000b'::uuid]
 WHERE id = '0f600000-0000-4000-8000-000000000006';

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0f600000-0000-4000-8000-000000000005', 'zz-p6-agent-a', 'Rules test agent A');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0f600000-0000-4000-8000-000000000005', '0f600000-0000-4000-8000-00000000000a');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state)
SELECT c, m, 'active'
  FROM unnest(ARRAY['0f600000-0000-4000-8000-00000000000a', '0f600000-0000-4000-8000-00000000000b']::uuid[]) AS c,
       unnest(ARRAY['website', 'seo', 'aeo']) AS m;

-- Verified records (inserted directly, so no trigger acts on them).
INSERT INTO public.website_pages (id, client_id, page_path, url, page_title, h1, verification_status, last_verified_at, verified_by) VALUES
  ('0f600000-0000-4000-8000-0000000000a1', '0f600000-0000-4000-8000-00000000000a', '/roofing', 'https://zz-p6a.invalid/roofing', 'Roofing', 'Roofing H1',
   'verified', now() - interval '3 days', '0f600000-0000-4000-8000-000000000001'),
  ('0f600000-0000-4000-8000-0000000000a2', '0f600000-0000-4000-8000-00000000000a', '/gutters', 'https://zz-p6a.invalid/gutters', 'Gutters', 'Gutters H1',
   'verified', now() - interval '3 days', '0f600000-0000-4000-8000-000000000001'),
  ('0f600000-0000-4000-8000-0000000000a3', '0f600000-0000-4000-8000-00000000000a', '/siding', 'https://zz-p6a.invalid/siding', 'Siding', 'Siding H1',
   'verified', now() - interval '3 days', '0f600000-0000-4000-8000-000000000001'),
  ('0f600000-0000-4000-8000-0000000000a4', '0f600000-0000-4000-8000-00000000000a', '/decks', 'https://zz-p6a.invalid/decks', 'Decks', 'Decks H1',
   'verified', now() - interval '3 days', '0f600000-0000-4000-8000-000000000001');
INSERT INTO public.buyer_questions (id, client_id, question_text, priority, verification_status, last_verified_at, verified_by) VALUES
  ('0f600000-0000-4000-8000-0000000000a5', '0f600000-0000-4000-8000-00000000000a', 'ZZ how long does a roof last?', 'low',
   'verified', now() - interval '3 days', '0f600000-0000-4000-8000-000000000001'),
  ('0f600000-0000-4000-8000-0000000000a6', '0f600000-0000-4000-8000-00000000000a', 'ZZ how much is a new gutter?', 'low',
   'verified', now() - interval '3 days', '0f600000-0000-4000-8000-000000000001');
INSERT INTO public.technical_seo_issues (id, client_id, issue_type, affected_url, seo_severity, issue_state, verification_status, last_verified_at, verified_by) VALUES
  ('0f600000-0000-4000-8000-0000000000a7', '0f600000-0000-4000-8000-00000000000a', 'zz_missing_h1', 'https://zz-p6a.invalid/roofing', 'low', 'open',
   'verified', now() - interval '3 days', '0f600000-0000-4000-8000-000000000001');

CREATE TEMP TABLE p6_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p6_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
GRANT ALL ON p6_results, p6_out TO authenticated, anon;
GRANT USAGE ON SEQUENCE p6_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p6_results (check_name) VALUES (label);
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
  INSERT INTO p6_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p6_out WHERE k = _k $$;

--   A = '0f600000-0000-4000-8000-00000000000a'   B = '...00b'
--   admin 001, fmm assigned to A 002, web designer (A) 003, client user (A) 004,
--   agent (A) 005, fmm assigned to B only 006

-- 0. The rules table itself ------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.fulfillment_verification_rules r
                    WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
                                       WHERE c.table_schema = 'public' AND c.table_name = r.table_name AND c.column_name = r.column_name)),
  'every column named in the rules table exists');
SELECT pg_temp.ok((SELECT count(DISTINCT t) = 17 FROM unnest(ARRAY['keywords', 'technical_seo_issues', 'website_pages', 'buyer_questions',
      'authority_entities', 'authority_entity_profiles', 'authority_memberships', 'authority_credentials', 'business_citations',
      'maps_listings', 'media_features', 'authority_projects', 'authority_reviews', 'backlinks', 'authority_opportunities',
      'client_domains', 'marketing_tools']) AS t
      WHERE public.ff_record_type_for_table(t) IS NOT NULL
        AND (SELECT table_name FROM public.ff_record_type_info(public.ff_record_type_for_table(t))) = t),
  'all 17 guarded tables map to a record type that maps back to the same table');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.fulfillment_verification_rules
                    WHERE column_name IN ('verification_status', 'verified_by', 'last_verified_at', 'client_id', 'id')),
  'the verification columns themselves and the identity columns are never listed as administrative');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(pg_temp.code($q$SELECT count(*) FROM public.fulfillment_verification_rules$q$) <> 'OK',
  'the rules table cannot be read or changed through the API, even by an admin');
RESET ROLE;

-- 1. A person verifies, then makes a substantive edit -------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('v1', public.fulfillment_set_verification('0f600000-0000-4000-8000-00000000000a', 'website_page',
  '0f600000-0000-4000-8000-0000000000a1', 'verified', 'https://zz-p6a.invalid/roofing', 'ZZ checked live'));
SELECT pg_temp.ok(pg_temp.got('v1')->'record'->>'verification_status' = 'verified', 'an account manager verifies a page');
RESET ROLE;
UPDATE public.website_pages SET last_verified_at = now() - interval '1 day' WHERE id = '0f600000-0000-4000-8000-0000000000a1';
UPDATE public.fulfillment_verifications SET created_at = now() - interval '1 day' WHERE record_id = '0f600000-0000-4000-8000-0000000000a1';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('s1', public.fulfillment_save_website_page('0f600000-0000-4000-8000-00000000000a', _page_id => '0f600000-0000-4000-8000-0000000000a1',
  _page_title => 'Roof Replacement'));
SELECT pg_temp.ok(pg_temp.got('s1')->'page'->>'verification_status' = 'needs_review' AND pg_temp.got('s1')->'page'->>'verified_by' IS NULL
  AND pg_temp.got('s1')->'page'->>'page_title' = 'Roof Replacement',
  'a substantive edit by an account manager (the page title) resets a verified page to needs_review');
SELECT pg_temp.ok((pg_temp.got('s1')->'page'->>'last_verified_at')::timestamptz < now() - interval '12 hours',
  'the reset keeps the date a person last verified it');

-- History: verified by X, reset by edit.
SELECT pg_temp.keep('h1', public.fulfillment_record_history('0f600000-0000-4000-8000-00000000000a', 'website_page', '0f600000-0000-4000-8000-0000000000a1'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('h1')->'verifications') = 2
  AND pg_temp.got('h1')->'verifications'->0->>'verification_status' = 'needs_review'
  AND (pg_temp.got('h1')->'verifications'->0->>'note') LIKE 'Reset by edit (fmm). Changed: %page_title%'
  AND pg_temp.got('h1')->'verifications'->0->>'actor_id' = '0f600000-0000-4000-8000-000000000002'
  AND pg_temp.got('h1')->'verifications'->1->>'verification_status' = 'verified'
  AND pg_temp.got('h1')->'verifications'->1->>'note' = 'ZZ checked live',
  'history keeps the earlier verification (by whom, with its note) and adds the reset (by whom, what changed)');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h1')->'entries') e
                           WHERE e->>'action' = 'UPDATE' AND e->>'actor_kind' = 'fmm' AND e->'changed_fields' ? 'page_title'
                             AND e->'changed_fields' ? 'verification_status'),
  'the same save is in the audit trail, with the verification change listed among the changed fields');

-- An admin is treated the same way.
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('s2', public.fulfillment_save_website_page('0f600000-0000-4000-8000-00000000000a', _page_id => '0f600000-0000-4000-8000-0000000000a2',
  _h1 => 'Gutter Installation'));
SELECT pg_temp.ok(pg_temp.got('s2')->'page'->>'verification_status' = 'needs_review',
  'an admin''s substantive edit (the H1) resets a verified page too');

-- Saving the same values again changes nothing.
SELECT pg_temp.keep('s3', public.fulfillment_save_website_page('0f600000-0000-4000-8000-00000000000a', _page_id => '0f600000-0000-4000-8000-0000000000a3',
  _page_title => 'Siding', _h1 => 'Siding H1'));
SELECT pg_temp.ok(pg_temp.got('s3')->'page'->>'verification_status' = 'verified' AND pg_temp.got('s3')->'page'->>'verified_by' = '0f600000-0000-4000-8000-000000000001',
  'a person saving a verified page with the same values leaves it verified');

-- 2. Administrative changes do not reset -----------------------------------------------------------
SELECT pg_temp.keep('s4', public.fulfillment_save_website_page('0f600000-0000-4000-8000-00000000000a', _page_id => '0f600000-0000-4000-8000-0000000000a3',
  _notes => 'ZZ internal note', _data_source => 'zz_manual_review'));
SELECT pg_temp.ok(pg_temp.got('s4')->'page'->>'verification_status' = 'verified' AND pg_temp.got('s4')->>'notes' = 'ZZ internal note'
  AND pg_temp.got('s4')->'page'->>'data_source' = 'zz_manual_review',
  'adding an internal note and changing the data-source label leave a verified page verified');
RESET ROLE;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
UPDATE public.website_pages SET classification_status = 'classified', word_count = 812 WHERE id = '0f600000-0000-4000-8000-0000000000a3';
SELECT pg_temp.ok((SELECT verification_status = 'verified' FROM public.website_pages WHERE id = '0f600000-0000-4000-8000-0000000000a3'),
  'changing internal workflow and crawl bookkeeping columns by a person does not reset verification');
UPDATE public.buyer_questions SET priority = 'high' WHERE id = '0f600000-0000-4000-8000-0000000000a5';
SELECT pg_temp.ok((SELECT verification_status = 'verified' AND priority = 'high' FROM public.buyer_questions WHERE id = '0f600000-0000-4000-8000-0000000000a5'),
  'a person changing a question''s priority does not reset it');
UPDATE public.technical_seo_issues SET notes = 'ZZ looked at it' WHERE id = '0f600000-0000-4000-8000-0000000000a7';
SELECT pg_temp.ok((SELECT verification_status = 'verified' FROM public.technical_seo_issues WHERE id = '0f600000-0000-4000-8000-0000000000a7'),
  'a person adding an internal note to a technical issue does not reset it');
UPDATE public.buyer_questions SET question_text = 'ZZ how long will a roof last?' WHERE id = '0f600000-0000-4000-8000-0000000000a5';
SELECT pg_temp.ok((SELECT verification_status = 'needs_review' FROM public.buyer_questions WHERE id = '0f600000-0000-4000-8000-0000000000a5'),
  'changing the question wording (substantive) resets it, even when the priority was also changed earlier');
UPDATE public.technical_seo_issues SET issue_state = 'resolved', resolved_on = CURRENT_DATE WHERE id = '0f600000-0000-4000-8000-0000000000a7';
SELECT pg_temp.ok((SELECT verification_status = 'needs_review' FROM public.technical_seo_issues WHERE id = '0f600000-0000-4000-8000-0000000000a7'),
  'a field that is not listed as administrative (the issue state) counts as substantive');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.fulfillment_verifications WHERE record_id = '0f600000-0000-4000-8000-0000000000a3'),
  'an administrative change writes no verification row');

-- 3. Re-verifying in the same save as the edit keeps it verified ---------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('s5', public.fulfillment_save_website_page('0f600000-0000-4000-8000-00000000000a', _page_id => '0f600000-0000-4000-8000-0000000000a4',
  _page_title => 'Deck Building', _verification_status => 'verified', _source_url => 'https://zz-p6a.invalid/decks'));
SELECT pg_temp.ok(pg_temp.got('s5')->'page'->>'verification_status' = 'verified' AND pg_temp.got('s5')->'page'->>'verified_by' = '0f600000-0000-4000-8000-000000000002'
  AND pg_temp.got('s5')->'page'->>'page_title' = 'Deck Building'
  AND (pg_temp.got('s5')->'page'->>'last_verified_at')::timestamptz >= now() - interval '1 minute',
  'a person who edits and verifies in the same save keeps the page verified, with the new date and name');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) = 1 AND bool_and(verification_status = 'verified') FROM public.fulfillment_verifications
                    WHERE record_id = '0f600000-0000-4000-8000-0000000000a4'),
  'that save leaves exactly one verification row, the verified one, and no reset row');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');

-- 4. The agent rule is unchanged ----------------------------------------------------------------------
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('a1', public.fulfillment_save_website_page('0f600000-0000-4000-8000-00000000000a', _page_id => '0f600000-0000-4000-8000-0000000000a3',
  _page_title => 'Siding'));
SELECT pg_temp.ok(pg_temp.got('a1')->'page'->>'verification_status' = 'verified',
  'an agent saving the same values changes nothing');
SELECT pg_temp.keep('a2', public.fulfillment_save_website_page('0f600000-0000-4000-8000-00000000000a', _page_id => '0f600000-0000-4000-8000-0000000000a3',
  _page_title => 'Siding Installation'));
SELECT pg_temp.ok(pg_temp.got('a2')->'page'->>'verification_status' = 'needs_review' AND pg_temp.got('a2')->'page'->>'verified_by' IS NULL,
  'an agent changing a verified page (substantive) returns it to needs_review');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) = 1 AND bool_and(actor_kind = 'agent' AND note LIKE 'Reset by edit (agent)%') FROM public.fulfillment_verifications
                    WHERE record_id = '0f600000-0000-4000-8000-0000000000a3'),
  'the agent''s reset is recorded in the verification history too');
UPDATE public.buyer_questions SET verification_status = 'verified', verified_by = '0f600000-0000-4000-8000-000000000001', last_verified_at = now() - interval '2 days'
 WHERE id = '0f600000-0000-4000-8000-0000000000a6';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('a3', public.fulfillment_save_buyer_question('0f600000-0000-4000-8000-00000000000a', _question_id => '0f600000-0000-4000-8000-0000000000a6',
  _priority => 'high'));
SELECT pg_temp.ok(pg_temp.got('a3')->'question'->>'verification_status' = 'needs_review',
  'the administrative list is for people only: an agent changing even a priority still resets a verified question');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_website_page('0f600000-0000-4000-8000-00000000000a', 'https://zz-p6a.invalid/zz-agent', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent still cannot mark anything verified');

-- 5. Business name, address and phone ----------------------------------------------------------------------
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f600000-0000-4000-8000-00000000000a', 'ZZ account manager fix',
  _brand_name => 'ZZ Roofing', _business_name => 'ZZ Roofing', _address_line1 => '1 ZZ Main St', _city => 'Concord', _state => 'NH', _phone => '(603) 555-0100')$q$) = 'OK',
  'an FMM with access to the client can change business name, address and phone');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f600000-0000-4000-8000-00000000000a', 'ZZ no access',
  _phone => '(603) 555-0111')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f600000-0000-4000-8000-00000000000b', 'ZZ own client',
  _phone => '(603) 555-0122')$q$) = 'OK',
  'an FMM without access to client A is refused for A, and can change client B, whom they are assigned to');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000004');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f600000-0000-4000-8000-00000000000a', 'ZZ client user',
  _phone => '(603) 555-0133')$q$) = 'FORBIDDEN',
  'a client user cannot change business information, even for their own client');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f600000-0000-4000-8000-00000000000a', 'ZZ designer',
  _phone => '(603) 555-0144')$q$) = 'FORBIDDEN',
  'a web designer cannot change business information');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f600000-0000-4000-8000-00000000000a', 'ZZ agent',
  _phone => '(603) 555-0155')$q$) = 'FORBIDDEN',
  'an agent still cannot change business information');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f600000-0000-4000-8000-00000000000a', 'ZZ admin fix',
  _business_name => 'ZZ Roofing LLC')$q$) = 'OK'
  AND pg_temp.code($q$SELECT public.fulfillment_update_business_info('0f600000-0000-4000-8000-00000000000a', 'x', _phone => '1')$q$) = 'INVALID_INPUT',
  'an admin can change it; a reason of fewer than 5 characters is refused');
RESET ROLE;
SELECT pg_temp.ok((SELECT phone = '(603) 555-0100' FROM public.client_locations WHERE client_id = '0f600000-0000-4000-8000-00000000000a' AND is_primary),
  'the refused attempts changed nothing');

-- 6. Everything is audited -----------------------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*) = 2 FROM public.fulfillment_audit_log
                    WHERE client_id = '0f600000-0000-4000-8000-00000000000a' AND table_name = 'business_info' AND action = 'UPDATE'
                      AND after ->> 'reason' IN ('ZZ account manager fix', 'ZZ admin fix')
                      AND actor_kind = CASE WHEN after ->> 'reason' = 'ZZ admin fix' THEN 'admin' ELSE 'fmm' END),
  'each business information change is audited with the actor''s role and the reason');
SELECT pg_temp.ok((SELECT count(*) >= 3 FROM public.fulfillment_audit_log
                    WHERE table_name = 'website_pages' AND action = 'UPDATE' AND record_id IN
                      ('0f600000-0000-4000-8000-0000000000a1', '0f600000-0000-4000-8000-0000000000a2', '0f600000-0000-4000-8000-0000000000a3')),
  'the page edits and resets are in the audit log');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.fulfillment_audit_log
                    WHERE table_name = 'client_locations' AND client_id = '0f600000-0000-4000-8000-00000000000b' AND actor_kind = 'fmm'),
  'the location change made by the second FMM is audited under their role');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM p6_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
