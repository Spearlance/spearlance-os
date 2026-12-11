-- Isolation, uniqueness and "one record, many views" test for
-- 20261210140000_fulfillment_canonical_data.
--
-- Self-contained: creates two synthetic clients and one synthetic user per
-- role INSIDE a transaction, exercises the tables as each user through RLS,
-- and ROLLS BACK. It leaves nothing behind. Any failed expectation raises and
-- aborts. The last statement returns a one-row summary when everything passed.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

-- Fixtures (created as the migration owner, bypassing RLS) -----------------
INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f000000-0000-4000-8000-00000000000a', 'ZZ Canonical Test A', 'https://zz-a.invalid'),
  ('0f000000-0000-4000-8000-00000000000b', 'ZZ Canonical Test B', 'https://zz-b.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f000000-0000-4000-8000-000000000001', 'cd-admin@test.invalid',    '{"role":"admin"}'),
  ('0f000000-0000-4000-8000-000000000002', 'cd-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f000000-0000-4000-8000-000000000003', 'cd-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f000000-0000-4000-8000-000000000004', 'cd-client-a@test.invalid', '{"role":"client"}');

UPDATE public.profiles
   SET associated_client_ids = ARRAY['0f000000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0f000000-0000-4000-8000-000000000002',
              '0f000000-0000-4000-8000-000000000003',
              '0f000000-0000-4000-8000-000000000004');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f000000-0000-4000-8000-00000000000a', 'aeo', 'active'),
  ('0f000000-0000-4000-8000-00000000000b', 'aeo', 'active');

CREATE TEMP TABLE cd_results (n serial, check_name text) ON COMMIT DROP;
GRANT ALL ON cd_results TO authenticated, anon;
GRANT USAGE ON SEQUENCE cd_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO cd_results (check_name) VALUES (label);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.act_as(uid uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    CASE WHEN uid IS NULL THEN '{"role":"anon"}'
         ELSE json_build_object('sub', uid, 'role', 'authenticated')::text END, true);
$$;

-- True when the statement is refused (privilege, RLS, constraint) or changes no row.
CREATE OR REPLACE FUNCTION pg_temp.denied(stmt text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  BEGIN
    EXECUTE stmt;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n = 0;
  EXCEPTION WHEN insufficient_privilege THEN
    RETURN true;
  END;
END $$;

-- True when the statement violates a constraint (unique, check or foreign key).
CREATE OR REPLACE FUNCTION pg_temp.violates(stmt text) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
    RETURN false;
  EXCEPTION WHEN unique_violation OR check_violation OR foreign_key_violation THEN
    RETURN true;
  END;
END $$;

-- 1. URL identity rule -------------------------------------------------------
SELECT pg_temp.ok(public.normalize_page_url('HTTPS://Example.COM:443/Roofing/?a=1#top') = 'https://example.com/Roofing?a=1',
                  'url rule: lower host, drop default port, trailing slash and fragment, keep query and path case');
SELECT pg_temp.ok(public.normalize_page_url('https://example.com') = 'https://example.com/', 'url rule: root gets a slash');
SELECT pg_temp.ok(public.normalize_page_url('https://www.example.com/a') <> public.normalize_page_url('https://example.com/a'),
                  'url rule: a different host stays a different page');
SELECT pg_temp.ok(public.normalize_page_url('not a url') IS NULL, 'url rule: non-URL is rejected');

-- 2. Canonical data (as owner) ----------------------------------------------
INSERT INTO public.website_pages (id, client_id, page_path, page_title, url, verification_status, data_source) VALUES
  ('0f000000-0000-4000-8000-0000000000a1', '0f000000-0000-4000-8000-00000000000a', '/roofing', 'Roofing', 'https://zz-a.invalid/roofing', 'verified', 'test'),
  ('0f000000-0000-4000-8000-0000000000a2', '0f000000-0000-4000-8000-00000000000a', '/faq',     'FAQ',     'https://zz-a.invalid/faq',     'verified', 'test'),
  ('0f000000-0000-4000-8000-0000000000b1', '0f000000-0000-4000-8000-00000000000b', '/roofing', 'Roofing', 'https://zz-b.invalid/roofing', 'verified', 'test');

SELECT pg_temp.ok(pg_temp.violates($q$INSERT INTO public.website_pages (client_id, page_path, url)
  VALUES ('0f000000-0000-4000-8000-00000000000a', '/roofing-2', 'https://zz-a.invalid/roofing')$q$),
  'same client cannot hold two pages with one URL');
SELECT pg_temp.ok(pg_temp.violates($q$INSERT INTO public.website_pages (client_id, page_path, url)
  VALUES ('0f000000-0000-4000-8000-00000000000a', '/x', 'https://zz-a.invalid/x/')$q$),
  'a non-normalized URL is refused');

INSERT INTO public.services (id, client_id, name, slug, status, target_page_id) VALUES
  ('0f000000-0000-4000-8000-0000000000c1', '0f000000-0000-4000-8000-00000000000a', 'Roof Replacement', 'roof-replacement', 'active', '0f000000-0000-4000-8000-0000000000a1'),
  ('0f000000-0000-4000-8000-0000000000c2', '0f000000-0000-4000-8000-00000000000b', 'Roof Replacement', 'roof-replacement', 'active', NULL);

SELECT pg_temp.ok(pg_temp.violates($q$UPDATE public.services SET target_page_id = '0f000000-0000-4000-8000-0000000000b1'
  WHERE id = '0f000000-0000-4000-8000-0000000000c1'$q$), 'a service cannot point at another client''s page');
SELECT pg_temp.ok(pg_temp.violates($q$INSERT INTO public.services (client_id, name, slug)
  VALUES ('0f000000-0000-4000-8000-00000000000a', 'Other', 'roof-replacement')$q$), 'service slug is unique per client');

INSERT INTO public.service_areas (id, client_id, name, market_type, region, city) VALUES
  ('0f000000-0000-4000-8000-0000000000d1', '0f000000-0000-4000-8000-00000000000a', 'Concord', 'city', 'NH', 'Concord'),
  ('0f000000-0000-4000-8000-0000000000d2', '0f000000-0000-4000-8000-00000000000b', 'Concord', 'city', 'NH', 'Concord');
SELECT pg_temp.ok(pg_temp.violates($q$INSERT INTO public.service_areas (client_id, name, market_type, region, city)
  VALUES ('0f000000-0000-4000-8000-00000000000a', 'CONCORD', 'city', 'nh', 'concord')$q$),
  'the same market cannot be added twice for a client (case-insensitive)');

INSERT INTO public.buyer_questions (id, client_id, question_text, stage_key, intent) VALUES
  ('0f000000-0000-4000-8000-0000000000e1', '0f000000-0000-4000-8000-00000000000a', 'How much does a new roof cost?', 'purchase_decision', 'commercial'),
  ('0f000000-0000-4000-8000-0000000000e2', '0f000000-0000-4000-8000-00000000000a', 'How long does a roof last?',     'problem_awareness', 'informational'),
  ('0f000000-0000-4000-8000-0000000000e3', '0f000000-0000-4000-8000-00000000000a', 'Do I need a permit?',            NULL,                NULL),
  ('0f000000-0000-4000-8000-0000000000e4', '0f000000-0000-4000-8000-00000000000b', 'How much does a new roof cost?', 'purchase_decision', 'commercial');

SELECT pg_temp.ok(pg_temp.violates($q$INSERT INTO public.buyer_questions (client_id, question_text, intent)
  VALUES ('0f000000-0000-4000-8000-00000000000a', '  how much   does a NEW roof cost? ', 'commercial')$q$),
  'the same question (case and spacing aside) cannot be added twice');
SELECT pg_temp.ok(pg_temp.violates($q$INSERT INTO public.buyer_questions (client_id, question_text, stage_key)
  VALUES ('0f000000-0000-4000-8000-00000000000a', 'Other?', 'made_up_stage')$q$), 'only the five fixed stages are accepted');

-- One page related to two questions, one service and one market.
INSERT INTO public.buyer_question_pages (client_id, question_id, page_id, relation_type) VALUES
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e1', '0f000000-0000-4000-8000-0000000000a1', 'answers'),
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e2', '0f000000-0000-4000-8000-0000000000a1', 'partially_answers');
INSERT INTO public.website_page_services (client_id, page_id, service_id) VALUES
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000a1', '0f000000-0000-4000-8000-0000000000c1');
INSERT INTO public.website_page_service_areas (client_id, page_id, service_area_id) VALUES
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000a1', '0f000000-0000-4000-8000-0000000000d1');
INSERT INTO public.buyer_question_services (client_id, question_id, service_id) VALUES
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e1', '0f000000-0000-4000-8000-0000000000c1');
INSERT INTO public.buyer_question_service_areas (client_id, question_id, service_area_id) VALUES
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e1', '0f000000-0000-4000-8000-0000000000d1');

SELECT pg_temp.ok(pg_temp.violates($q$INSERT INTO public.buyer_question_pages (client_id, question_id, page_id)
  VALUES ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e1', '0f000000-0000-4000-8000-0000000000b1')$q$),
  'a question cannot be linked to another client''s page');
SELECT pg_temp.ok(pg_temp.violates($q$INSERT INTO public.buyer_question_services (client_id, question_id, service_id)
  VALUES ('0f000000-0000-4000-8000-00000000000b', '0f000000-0000-4000-8000-0000000000e1', '0f000000-0000-4000-8000-0000000000c2')$q$),
  'a relation row cannot claim a client that does not own both ends');

-- Evidence and evaluations: dated facts.
INSERT INTO public.buyer_question_evidence (client_id, question_id, evidence_type, observed_on) VALUES
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e1', 'inferred', CURRENT_DATE - 30),
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e1', 'heard',    CURRENT_DATE - 10),
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e2', 'searched', CURRENT_DATE - 5);
INSERT INTO public.buyer_question_evaluations (client_id, question_id, evaluated_at, coverage, answer_score) VALUES
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e1', now() - interval '20 days', 'unanswered', 0),
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e1', now() - interval '2 days',  'partial',    2),
  ('0f000000-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000e2', now() - interval '1 day',   'unanswered', 0);

SELECT pg_temp.ok((SELECT coverage_state = 'partial' AND answer_score = 2 AND strongest_evidence_type = 'heard' AND evidence_count = 2
                   FROM public.buyer_question_current WHERE id = '0f000000-0000-4000-8000-0000000000e1'),
                  'current state = latest evaluation and strongest evidence; history is kept');
SELECT pg_temp.ok((SELECT count(*) = 2 FROM public.buyer_question_evaluations WHERE question_id = '0f000000-0000-4000-8000-0000000000e1'),
                  'earlier evaluation is still there');
SELECT pg_temp.ok((SELECT coverage_state = 'unanswered' FROM public.buyer_question_current WHERE id = '0f000000-0000-4000-8000-0000000000e2'),
                  'evaluated and unanswered = confirmed gap');
SELECT pg_temp.ok((SELECT coverage_state = 'unknown' AND evidence_count = 0 AND strongest_evidence_type IS NULL
                   FROM public.buyer_question_current WHERE id = '0f000000-0000-4000-8000-0000000000e3'),
                  'never evaluated = unknown, not a gap');

-- One page update shows in every view, with no copies.
UPDATE public.website_pages SET page_title = 'Roofing (renamed once)' WHERE id = '0f000000-0000-4000-8000-0000000000a1';
SELECT pg_temp.ok(
  (SELECT count(*) = 2 AND bool_and(p.page_title = 'Roofing (renamed once)')
     FROM public.buyer_question_pages r JOIN public.website_pages p ON p.id = r.page_id
    WHERE r.page_id = '0f000000-0000-4000-8000-0000000000a1')
  AND (SELECT p.page_title = 'Roofing (renamed once)' FROM public.website_page_services r JOIN public.website_pages p ON p.id = r.page_id
        WHERE r.service_id = '0f000000-0000-4000-8000-0000000000c1')
  AND (SELECT p.page_title = 'Roofing (renamed once)' FROM public.website_page_service_areas r JOIN public.website_pages p ON p.id = r.page_id
        WHERE r.service_area_id = '0f000000-0000-4000-8000-0000000000d1')
  AND (SELECT p.page_title = 'Roofing (renamed once)' FROM public.services s JOIN public.website_pages p ON p.id = s.target_page_id
        WHERE s.id = '0f000000-0000-4000-8000-0000000000c1')
  AND (SELECT count(*) = 1 FROM public.website_pages WHERE client_id = '0f000000-0000-4000-8000-00000000000a' AND page_path = '/roofing'),
  'one page edit appears through both questions, the service, the market and the service target; one row only');

-- 3. FMM assigned to client A ----------------------------------------------
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;

SELECT pg_temp.ok((SELECT count(*) = 3 FROM public.buyer_questions), 'fmm reads only client A questions (3)');
SELECT pg_temp.ok((SELECT count(*) = 3 FROM public.buyer_question_current), 'fmm reads only client A rows through the view');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.buyer_questions WHERE client_id = '0f000000-0000-4000-8000-00000000000b'), 'fmm cannot read client B questions');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.service_areas), 'fmm reads only client A service areas');
SELECT pg_temp.ok((SELECT count(*) = 3 FROM public.buyer_question_evidence) AND (SELECT count(*) = 3 FROM public.buyer_question_evaluations), 'fmm reads client A evidence and evaluations');
SELECT pg_temp.ok((SELECT count(*) = 2 FROM public.buyer_question_pages) AND (SELECT count(*) = 1 FROM public.website_page_services)
                  AND (SELECT count(*) = 1 FROM public.website_page_service_areas), 'fmm reads client A relations');
SELECT pg_temp.ok((SELECT count(*) = 5 FROM public.buyer_journey_stages), 'fmm reads the five stages');
SELECT pg_temp.ok(pg_temp.denied($q$INSERT INTO public.buyer_questions (client_id, question_text) VALUES ('0f000000-0000-4000-8000-00000000000a', 'x?')$q$), 'fmm cannot insert questions (read-only in this phase)');
SELECT pg_temp.ok(pg_temp.denied($q$UPDATE public.buyer_questions SET topic = 'x'$q$), 'fmm cannot update questions');
SELECT pg_temp.ok(pg_temp.denied($q$DELETE FROM public.buyer_question_evaluations$q$), 'fmm cannot delete evaluations');
SELECT pg_temp.ok(pg_temp.denied($q$INSERT INTO public.service_areas (client_id, name) VALUES ('0f000000-0000-4000-8000-00000000000a', 'x')$q$), 'fmm cannot insert service areas');
SELECT pg_temp.ok(pg_temp.denied($q$INSERT INTO public.buyer_journey_stages (key, label, sort_order) VALUES ('x', 'x', 9)$q$), 'fmm cannot add a stage');

-- Module switched off: AEO records disappear, shared records stay.
RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
UPDATE public.client_fulfillment_modules SET state = 'paused'
 WHERE client_id = '0f000000-0000-4000-8000-00000000000a' AND module_key = 'aeo';
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.buyer_questions) AND (SELECT count(*) = 0 FROM public.buyer_question_current)
                  AND (SELECT count(*) = 0 FROM public.buyer_question_evidence) AND (SELECT count(*) = 0 FROM public.buyer_question_pages),
                  'paused AEO module: fmm reads no buyer question records');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.service_areas), 'paused AEO module: shared service areas still readable');
RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
UPDATE public.client_fulfillment_modules SET state = 'active'
 WHERE client_id = '0f000000-0000-4000-8000-00000000000a' AND module_key = 'aeo';

-- 4. Admin -------------------------------------------------------------------
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok((SELECT count(*) = 4 FROM public.buyer_questions WHERE client_id::text LIKE '0f000000-%'), 'admin reads both clients');
SELECT pg_temp.ok(pg_temp.denied($q$INSERT INTO public.buyer_questions (client_id, question_text) VALUES ('0f000000-0000-4000-8000-00000000000a', 'y?')$q$), 'admin cannot write directly either (no write path yet)');

-- 5. Web designer and client user: nothing -----------------------------------
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000003');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.buyer_questions) AND (SELECT count(*) = 0 FROM public.buyer_question_current)
                  AND (SELECT count(*) = 0 FROM public.service_areas) AND (SELECT count(*) = 0 FROM public.buyer_question_pages)
                  AND (SELECT count(*) = 0 FROM public.website_page_services) AND (SELECT count(*) = 0 FROM public.buyer_journey_stages),
                  'web designer reads none of the new records');
SELECT pg_temp.act_as('0f000000-0000-4000-8000-000000000004');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.buyer_questions) AND (SELECT count(*) = 0 FROM public.buyer_question_evaluations)
                  AND (SELECT count(*) = 0 FROM public.service_areas) AND (SELECT count(*) = 0 FROM public.buyer_journey_stages),
                  'client user reads none of the new records');

-- 6. Anonymous: no privilege at all ------------------------------------------
RESET ROLE;
SELECT pg_temp.act_as(NULL);
SET LOCAL ROLE anon;
DO $$
DECLARE t text; refused int := 0;
BEGIN
  FOREACH t IN ARRAY ARRAY['website_page_aliases','service_slug_aliases','service_areas','website_page_services',
    'website_page_service_areas','buyer_journey_stages','buyer_questions','buyer_question_evidence',
    'buyer_question_evaluations','buyer_question_pages','buyer_question_services','buyer_question_service_areas',
    'buyer_question_current'] LOOP
    BEGIN
      EXECUTE format('SELECT 1 FROM public.%I LIMIT 1', t);
    EXCEPTION WHEN insufficient_privilege THEN
      refused := refused + 1;
    END;
  END LOOP;
  PERFORM pg_temp.ok(refused = 13, 'anonymous is refused on all 13 new tables and the view');
END $$;

RESET ROLE;
SELECT count(*) AS checks_passed, 'all passed; rolling back' AS result FROM cd_results;

ROLLBACK;
