-- Behaviour test for 20261218100000_fulfillment_app_approval_loop.
--
-- Self-contained: creates a synthetic client, people, a maker agent, a QA agent
-- and records INSIDE a transaction, walks the loop (draft, QA, approval request,
-- a person approves, the change is carried out) and rolls back. Nothing is kept.
-- Any failed expectation raises 'FAILED: <what>'. A clean run ends by raising
-- 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES ('0fe00000-0000-4000-8000-00000000000a', 'ZZ Approval Loop Test A', 'https://zz-ala.invalid');
INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0fe00000-0000-4000-8000-000000000001', 'al-admin@test.invalid',  '{"role":"admin"}'),
  ('0fe00000-0000-4000-8000-000000000002', 'al-fmm@test.invalid',    '{"role":"fmm"}'),
  ('0fe00000-0000-4000-8000-000000000003', 'al-client@test.invalid', '{"role":"client"}'),
  ('0fe00000-0000-4000-8000-000000000005', 'al-maker@test.invalid',  '{"role":"client"}'),
  ('0fe00000-0000-4000-8000-000000000006', 'al-qa@test.invalid',     '{"role":"client"}');
UPDATE public.profiles SET associated_client_ids = ARRAY['0fe00000-0000-4000-8000-00000000000a'::uuid] WHERE id IN ('0fe00000-0000-4000-8000-000000000002', '0fe00000-0000-4000-8000-000000000003');
INSERT INTO public.fulfillment_agents (user_id, agent_key, label, role) VALUES
  ('0fe00000-0000-4000-8000-000000000005', 'zz-al-maker', 'Loop test maker', 'maker'),
  ('0fe00000-0000-4000-8000-000000000006', 'zz-al-qa', 'Loop test QA', 'verifier');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('0fe00000-0000-4000-8000-000000000005', '0fe00000-0000-4000-8000-00000000000a'), ('0fe00000-0000-4000-8000-000000000006', '0fe00000-0000-4000-8000-00000000000a');
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('0fe00000-0000-4000-8000-00000000000a', 'aeo', 'active');
INSERT INTO public.client_clickup_mappings (client_id, workspace_id, space_id, folder_id, board_url, mapping_state, verified_at)
VALUES ('0fe00000-0000-4000-8000-00000000000a', '1', '2', '901', 'https://app.clickup.com/1/v/b/zz', 'verified', now());
INSERT INTO public.client_clickup_lists (client_id, module_key, list_id) VALUES ('0fe00000-0000-4000-8000-00000000000a', 'aeo', '111');
INSERT INTO public.blog_posts (id, client_id, title, slug, status, updated_at) VALUES
  ('0fe0a000-0000-4000-8000-000000000001', '0fe00000-0000-4000-8000-00000000000a', 'ZZ loop post', 'zz-loop-post', 'draft', now() - interval '1 hour');
INSERT INTO public.tickets (id, client_id, title, requester_user_id) VALUES
  ('0fe0a000-0000-4000-8000-000000000011', '0fe00000-0000-4000-8000-00000000000a', 'ZZ loop ticket', '0fe00000-0000-4000-8000-000000000003');
DELETE FROM public.notifications WHERE client_id = '0fe00000-0000-4000-8000-00000000000a';

CREATE TEMP TABLE al_results (n serial PRIMARY KEY, check_name text NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE al_ids (k text PRIMARY KEY, v uuid) ON COMMIT DROP;
GRANT ALL ON al_results, al_ids TO authenticated, anon;
GRANT USAGE ON SEQUENCE al_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO al_results (check_name) VALUES (label);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.act_as(uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
CREATE OR REPLACE FUNCTION pg_temp.code(stmt text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; RETURN 'OK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FF|%' THEN RETURN split_part(SQLERRM, '|', 2); END IF;
    RETURN SQLSTATE || ' ' || SQLERRM;
  END;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.id(_k text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM al_ids WHERE k = _k $$;

SET LOCAL ROLE authenticated;

-- 1. Roles ------------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('marketing_ideas', '0fe00000-0000-4000-8000-00000000000a', '{"title":"x","content":{}}'::jsonb)$q$) = 'FORBIDDEN', 'a QA agent cannot write app records');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_read_app_records('blog_posts', '0fe00000-0000-4000-8000-00000000000a')$q$) = 'OK', 'a QA agent can read them');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.ff_app_write('blog_posts', '0fe00000-0000-4000-8000-00000000000a', '{"status":"scheduled","scheduled_for":"2027-01-01T00:00:00Z"}'::jsonb, '0fe0a000-0000-4000-8000-000000000001', NULL, true)$q$) LIKE '42501%', 'the approved-mode function is not callable by anyone directly');

-- 2. Publishing needs QA first ----------------------------------------------------------------------
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000005');
INSERT INTO al_ids SELECT 't1', (public.fulfillment_create_task('0fe00000-0000-4000-8000-00000000000a', 'aeo', 'Publish the loop post', 'Post is scheduled', 'zz-loop-0001', NULL, 'none', NULL, 'high', 'publish')->'task'->>'id')::uuid;
INSERT INTO al_ids SELECT 't2', (public.fulfillment_create_task('0fe00000-0000-4000-8000-00000000000a', 'aeo', 'Reply on the loop ticket', 'Client has an answer', 'zz-loop-0002', NULL, 'none', NULL, 'high', 'public_reply')->'task'->>'id')::uuid;
INSERT INTO al_ids SELECT 't3', (public.fulfillment_create_task('0fe00000-0000-4000-8000-00000000000a', 'aeo', 'Standard task', 'x', 'zz-loop-0003')->'task'->>'id')::uuid;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_app_approval(pg_temp.id('t1'), 'blog_posts', '{"status":"scheduled","scheduled_for":"2027-01-01T00:00:00Z"}'::jsonb, '0fe0a000-0000-4000-8000-000000000001')$q$) = 'CONFLICT', 'a publish approval cannot be requested before QA has passed');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_app_approval(pg_temp.id('t3'), 'blog_posts', '{"status":"scheduled","scheduled_for":"2027-01-01T00:00:00Z"}'::jsonb, '0fe0a000-0000-4000-8000-000000000001')$q$) = 'INVALID_INPUT', 'a standard task cannot carry a publish approval');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_app_approval(pg_temp.id('t2'), 'blog_posts', '{"status":"scheduled","scheduled_for":"2027-01-01T00:00:00Z"}'::jsonb, '0fe0a000-0000-4000-8000-000000000001')$q$) = 'INVALID_INPUT', 'a reply task cannot carry a publish approval');

INSERT INTO al_ids SELECT 'r1', (public.fulfillment_record_execution(pg_temp.id('t1'), 'run-1', 'zz-loop-idem-1', 'succeeded', 'Drafted the post')->'receipt'->>'id')::uuid;
INSERT INTO al_ids SELECT 'q1', (public.fulfillment_submit_for_qa(pg_temp.id('t1'), pg_temp.id('r1'))->'qa_request'->>'id')::uuid;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_qa_result(pg_temp.id('q1'), true, 'self pass')$q$) IN ('FORBIDDEN', 'CONFLICT'), 'the maker cannot pass its own work');
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000006');
SELECT pg_temp.ok((public.fulfillment_record_qa_result(pg_temp.id('q1'), true, 'Checked sources and structure', '[]'::jsonb) ->> 'task_work_state') = 'awaiting_approval', 'the QA agent passes it and the task waits for approval');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_app_approval(pg_temp.id('t1'), 'blog_posts', '{"status":"scheduled","scheduled_for":"2027-01-01T00:00:00Z"}'::jsonb, '0fe0a000-0000-4000-8000-000000000001')$q$) = 'FORBIDDEN', 'a QA agent cannot request an approval');

-- 3. Requesting ---------------------------------------------------------------------------------------
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_app_approval(pg_temp.id('t1'), 'blog_posts', '{"status":"published"}'::jsonb, '0fe0a000-0000-4000-8000-000000000001')$q$) IN ('APPROVAL_REQUIRED', 'INVALID_INPUT'), 'only the listed action can be requested: not a direct publish');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_app_approval(pg_temp.id('t1'), 'blog_posts', '{"status":"scheduled","scheduled_for":"2027-01-01T00:00:00Z","title":"swap"}'::jsonb, '0fe0a000-0000-4000-8000-000000000001')$q$) = 'INVALID_INPUT', 'an approval cannot smuggle in other field changes');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_app_approval(pg_temp.id('t1'), 'leads', '{"status":"won"}'::jsonb, gen_random_uuid())$q$) = 'INVALID_INPUT', 'an area with no approved action is refused');
INSERT INTO al_ids SELECT 'a1', (public.fulfillment_request_app_approval(pg_temp.id('t1'), 'blog_posts', '{"status":"scheduled","scheduled_for":"2027-01-01T00:00:00Z"}'::jsonb, '0fe0a000-0000-4000-8000-000000000001')->'approval'->>'id')::uuid;
RESET ROLE;
SELECT pg_temp.ok((SELECT status = 'draft' AND scheduled_for IS NULL FROM public.blog_posts WHERE id = '0fe0a000-0000-4000-8000-000000000001'), 'asking changes nothing: the post is still a draft');
SELECT pg_temp.ok((SELECT state = 'pending' AND payload #>> '{values,status}' = 'scheduled' AND executed_at IS NULL FROM public.approval_records WHERE id = pg_temp.id('a1')), 'the request stores the exact change');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_decide_approval(pg_temp.id('a1'), true)$q$) = 'FORBIDDEN', 'an agent cannot approve');

-- 4. A person approves and it is carried out --------------------------------------------------------
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000002');
SELECT pg_temp.ok((public.fulfillment_decide_approval(pg_temp.id('a1'), true, 'Looks good') ->> 'carried_out')::boolean, 'the manager approves and the change is carried out');
RESET ROLE;
SELECT pg_temp.ok((SELECT status = 'scheduled' AND scheduled_for = '2027-01-01T00:00:00Z' AND title = 'ZZ loop post' FROM public.blog_posts WHERE id = '0fe0a000-0000-4000-8000-000000000001'), 'the post is scheduled for the approved time and nothing else changed');
SELECT pg_temp.ok((SELECT state = 'approved' AND executed_at IS NOT NULL AND decided_by = '0fe00000-0000-4000-8000-000000000002' FROM public.approval_records WHERE id = pg_temp.id('a1')), 'the approval records who approved and that it was carried out');
SELECT pg_temp.ok((SELECT work_state = 'complete' FROM public.fulfillment_task_refs WHERE id = pg_temp.id('t1')), 'the task is complete');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.fulfillment_audit_log WHERE record_id = '0fe0a000-0000-4000-8000-000000000001' AND actor_id = '0fe00000-0000-4000-8000-000000000002' AND after ->> 'status' = 'scheduled'), 'the audit log names the person as the one who scheduled it');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_decide_approval(pg_temp.id('a1'), true)$q$) = 'CONFLICT', 'an approval cannot be used twice');

-- 5. Ticket reply: no QA needed, approval still needed ----------------------------------------------
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000005');
INSERT INTO al_ids SELECT 'a2', (public.fulfillment_request_app_approval(pg_temp.id('t2'), 'ticket_messages', '{"body_richtext":"We have added the event. Please check it on your side."}'::jsonb, NULL, '0fe0a000-0000-4000-8000-000000000011')->'approval'->>'id')::uuid;
INSERT INTO al_ids SELECT 'a3', (public.fulfillment_request_app_approval(pg_temp.id('t2'), 'tickets', '{"status":"resolved"}'::jsonb, '0fe0a000-0000-4000-8000-000000000011')->'approval'->>'id')::uuid;
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.ticket_messages WHERE ticket_id = '0fe0a000-0000-4000-8000-000000000011') AND (SELECT count(*) = 0 FROM public.notifications WHERE user_id = '0fe00000-0000-4000-8000-000000000003'), 'asking sends nothing to the client');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000001');
SELECT pg_temp.ok((public.fulfillment_decide_approval(pg_temp.id('a3'), false, 'Not yet') ->> 'carried_out')::boolean IS FALSE, 'a rejection carries nothing out');
SELECT pg_temp.ok((public.fulfillment_decide_approval(pg_temp.id('a2'), true) ->> 'carried_out')::boolean, 'an admin approves the reply');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) = 1 AND bool_and(NOT is_internal_note) AND min(author_user_id::text) = '0fe00000-0000-4000-8000-000000000001' FROM public.ticket_messages WHERE ticket_id = '0fe0a000-0000-4000-8000-000000000011'), 'the reply is on the ticket, visible to the client, in the approver''s name');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.notifications WHERE user_id = '0fe00000-0000-4000-8000-000000000003' AND type = 'ticket_message'), 'the client is notified once');
SELECT pg_temp.ok((SELECT status = 'open' FROM public.tickets WHERE id = '0fe0a000-0000-4000-8000-000000000011'), 'the rejected status change did not happen');

-- 6. A record changed after the request is not what was reviewed -------------------------------------
INSERT INTO public.social_media_posts (id, client_id, topic_category, status, updated_at) VALUES ('0fe0a000-0000-4000-8000-000000000021', '0fe00000-0000-4000-8000-00000000000a', 'tips', 'pending_approval', now() - interval '1 hour');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000005');
INSERT INTO al_ids SELECT 't4', (public.fulfillment_create_task('0fe00000-0000-4000-8000-00000000000a', 'aeo', 'Approve the social post', 'x', 'zz-loop-0004', NULL, 'none', NULL, 'high', 'publish')->'task'->>'id')::uuid;
INSERT INTO al_ids SELECT 'r4', (public.fulfillment_record_execution(pg_temp.id('t4'), 'run-4', 'zz-loop-idem-4', 'succeeded', 'Drafted')->'receipt'->>'id')::uuid;
INSERT INTO al_ids SELECT 'q4', (public.fulfillment_submit_for_qa(pg_temp.id('t4'), pg_temp.id('r4'))->'qa_request'->>'id')::uuid;
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_qa_result(pg_temp.id('q4'), true, 'ok', '[]'::jsonb)$q$) = 'OK', 'QA passes the social post');
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000005');
INSERT INTO al_ids SELECT 'a4', (public.fulfillment_request_app_approval(pg_temp.id('t4'), 'social_posts', '{"status":"approved"}'::jsonb, '0fe0a000-0000-4000-8000-000000000021')->'approval'->>'id')::uuid;
RESET ROLE;
-- Everything in this test shares one clock reading, so move the request and the QA pass into the past, then edit the post.
UPDATE public.approval_records SET created_at = now() - interval '10 minutes' WHERE id = pg_temp.id('a4');
UPDATE public.fulfillment_qa_requests SET decided_at = now() - interval '20 minutes' WHERE id = pg_temp.id('q4');
UPDATE public.social_media_posts SET caption_text = 'changed after review' WHERE id = '0fe0a000-0000-4000-8000-000000000021';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_decide_approval(pg_temp.id('a4'), true)$q$) = 'CONFLICT', 'approving a record that changed after the request is refused');
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_app_approval(pg_temp.id('t4'), 'social_posts', '{"status":"approved"}'::jsonb, '0fe0a000-0000-4000-8000-000000000021')$q$) = 'CONFLICT', 'and a new request needs QA again because the record changed after QA');

-- 7. The two new areas ------------------------------------------------------------------------------
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('sop_articles', NULL, '{"title":"ZZ SOP","slug":"zz-sop-loop","category":"internal","content":"Steps"}'::jsonb)$q$) = 'OK', 'an agent drafts a knowledge base article');
RESET ROLE;
SELECT pg_temp.ok((SELECT is_published IS FALSE FROM public.support_articles WHERE slug = 'zz-sop-loop'), 'the article is unpublished');
UPDATE public.support_articles SET is_published = true WHERE slug = 'zz-sop-loop';
INSERT INTO al_ids SELECT 's1', id FROM public.support_articles WHERE slug = 'zz-sop-loop';
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('sop_articles', NULL, '{"content":"changed"}'::jsonb, pg_temp.id('s1'))$q$) = 'APPROVAL_REQUIRED', 'a published article cannot be edited');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('sop_articles', NULL, '{"title":"x","slug":"zz-sop-2","category":"c","content":"c","is_published":true}'::jsonb)$q$) = 'INVALID_INPUT', 'an article cannot be created published');
SELECT pg_temp.act_as('0fe00000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('sop_articles', NULL, '{"title":"x","slug":"zz-sop-3","category":"c","content":"c"}'::jsonb)$q$) = 'FORBIDDEN', 'a manager does not write the knowledge base through this');

RESET ROLE;
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM al_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
