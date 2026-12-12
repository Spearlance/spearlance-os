-- Behaviour and isolation test for 20261210160000_fulfillment_work_coordination.
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the functions as each of them, and ROLLS BACK. Nothing
-- is kept and nothing is sent to ClickUp. Any failed expectation raises.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f300000-0000-4000-8000-00000000000a', 'ZZ Work Test A', 'https://zz-wa.invalid'),
  ('0f300000-0000-4000-8000-00000000000b', 'ZZ Work Test B', 'https://zz-wb.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f300000-0000-4000-8000-000000000001', 'wc-admin@test.invalid',    '{"role":"admin"}'),
  ('0f300000-0000-4000-8000-000000000002', 'wc-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f300000-0000-4000-8000-000000000003', 'wc-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f300000-0000-4000-8000-000000000004', 'wc-client-a@test.invalid', '{"role":"client"}'),
  ('0f300000-0000-4000-8000-000000000005', 'wc-agent-1@test.invalid',  '{"role":"client"}'),
  ('0f300000-0000-4000-8000-000000000006', 'wc-agent-2@test.invalid',  '{"role":"client"}'),
  ('0f300000-0000-4000-8000-000000000007', 'wc-agent-3@test.invalid',  '{"role":"client"}');

UPDATE public.profiles
   SET associated_client_ids = ARRAY['0f300000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0f300000-0000-4000-8000-000000000002', '0f300000-0000-4000-8000-000000000003',
              '0f300000-0000-4000-8000-000000000004');

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0f300000-0000-4000-8000-000000000005', 'zz-agent-1', 'Test agent 1'),
  ('0f300000-0000-4000-8000-000000000006', 'zz-agent-2', 'Test agent 2'),
  ('0f300000-0000-4000-8000-000000000007', 'zz-agent-3', 'Test agent 3');
-- Since 20261218100000 only an agent with the verifier role records a QA result. Agent 2 is the QA agent here.
UPDATE public.fulfillment_agents SET role = 'verifier' WHERE agent_key = 'zz-agent-2';
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0f300000-0000-4000-8000-000000000005', '0f300000-0000-4000-8000-00000000000a'),
  ('0f300000-0000-4000-8000-000000000006', '0f300000-0000-4000-8000-00000000000a'),
  ('0f300000-0000-4000-8000-000000000007', '0f300000-0000-4000-8000-00000000000b');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f300000-0000-4000-8000-00000000000a', 'aeo', 'active'),
  ('0f300000-0000-4000-8000-00000000000a', 'website', 'active'),
  ('0f300000-0000-4000-8000-00000000000b', 'aeo', 'active');

INSERT INTO public.client_clickup_mappings (client_id, workspace_id, space_id, folder_id, board_url, mapping_state, verified_at)
VALUES ('0f300000-0000-4000-8000-00000000000a', '1', '2', '901', 'https://app.clickup.com/1/v/b/zz', 'verified', now());
INSERT INTO public.client_clickup_lists (client_id, module_key, list_id) VALUES
  ('0f300000-0000-4000-8000-00000000000a', 'aeo', '111');

INSERT INTO public.buyer_questions (id, client_id, question_text) VALUES
  ('0f300000-0000-4000-8000-0000000000d1', '0f300000-0000-4000-8000-00000000000a', 'ZZ how much does a roof cost?'),
  ('0f300000-0000-4000-8000-0000000000d2', '0f300000-0000-4000-8000-00000000000b', 'ZZ other client question?');

CREATE TEMP TABLE wc_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE wc_ids (k text PRIMARY KEY, v uuid) ON COMMIT DROP;
GRANT ALL ON wc_results, wc_ids TO authenticated, anon;
GRANT USAGE ON SEQUENCE wc_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO wc_results (check_name) VALUES (label);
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

CREATE OR REPLACE FUNCTION pg_temp.id(_k text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM wc_ids WHERE k = _k $$;

SET LOCAL ROLE authenticated;

-- 1. Who counts as a fulfillment caller ---------------------------------------
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(public.fulfillment_caller_kind() = 'agent', 'an active agent account is recognised as an agent');
SELECT pg_temp.ok((SELECT array_agg(name) FROM public.fulfillment_list_clients()) = ARRAY['ZZ Work Test A'], 'agent 1 is offered only its assigned client');
SELECT pg_temp.ok((SELECT count(*) FROM public.clients) = 0, 'an agent cannot read the clients table itself (billing fields stay private)');
SELECT pg_temp.ok((SELECT count(*) FROM public.buyer_questions) = 1, 'agent 1 reads only its client''s buyer questions');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_agents) = 1, 'an agent sees only its own account row');
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000004');
SELECT pg_temp.ok(public.fulfillment_caller_kind() IS NULL, 'a client user is not a fulfillment caller');
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(public.fulfillment_caller_kind() IS NULL, 'a web designer is not a fulfillment caller');

-- 2. Creating a task ----------------------------------------------------------
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000005');
INSERT INTO wc_ids SELECT 't1', (public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo',
  'Answer the roof cost question', 'Page answers the question with a price range', 'zz-dedupe-0001', NULL,
  'buyer_question', '0f300000-0000-4000-8000-0000000000d1')->'task'->>'id')::uuid;
SELECT pg_temp.ok(pg_temp.id('t1') IS NOT NULL, 'agent 1 creates a task for its client');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_outbox WHERE task_ref_id = pg_temp.id('t1') AND kind = 'create_task' AND state = 'pending') = 1,
  'the task and its outbox row are written together');
SELECT pg_temp.ok((SELECT clickup_list_id = '111' AND clickup_folder_id = '901' AND sync_state = 'pending' FROM public.fulfillment_task_refs WHERE id = pg_temp.id('t1')),
  'the task is pinned to the mapped list and folder');
SELECT pg_temp.ok((public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo', 'Different title', 'x', 'zz-dedupe-0001')->>'duplicate')::boolean
  AND (public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo', 'Different title', 'x', 'zz-dedupe-0001')->'task'->>'id')::uuid = pg_temp.id('t1'),
  'duplicate: the same key returns the same task');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_task_refs) = 1 AND (SELECT count(*) FROM public.fulfillment_outbox) = 1,
  'duplicate: no second task and no second outbox row');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000b', 'aeo', 'T', 'A', 'zz-dedupe-0002')$q$) = 'FORBIDDEN',
  'cross-client: agent 1 cannot create a task for another client');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-0000000000ff', 'aeo', 'T', 'A', 'zz-dedupe-0002')$q$) = 'FORBIDDEN',
  'a client that does not exist gives the same answer as one that is off limits');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'website', 'T', 'A', 'zz-dedupe-0003')$q$) = 'MAPPING_MISSING',
  'wrong board guard: no list mapped for the module means no task');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'seo', 'T', 'A', 'zz-dedupe-0004')$q$) = 'MODULE_DISABLED',
  'a module that is not active refuses tasks');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo', 'T', 'A', 'zz-dedupe-0005', NULL, 'buyer_question', '0f300000-0000-4000-8000-0000000000d2')$q$) = 'INVALID_INPUT',
  'cross-client: a task cannot point at another client''s record');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo', 'T', 'A', 'zz-dedupe-0006', NULL, 'none', NULL, 'high', NULL)$q$) = 'INVALID_INPUT',
  'high-risk work must name the action it covers');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.fulfillment_task_refs (client_id, module_key, title, acceptance_criteria, dedupe_key, clickup_list_id, mapping_version)
  VALUES ('0f300000-0000-4000-8000-00000000000a', 'aeo', 'T', 'A', 'zz-direct-0001', '111', 1)$q$) = '42501', 'no direct insert into task references');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.fulfillment_task_refs SET work_state = 'complete'$q$) = '42501', 'no direct update of task state');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.fulfillment_outbox SET state = 'confirmed'$q$) = '42501', 'no direct update of the outbox');
SELECT pg_temp.ok(pg_temp.code($q$SELECT * FROM public.fulfillment_outbox_claim(5)$q$) = '42501', 'worker functions are closed to signed-in callers');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('0f300000-0000-4000-8000-000000000005', '0f300000-0000-4000-8000-00000000000b')$q$) = '42501',
  'an agent cannot assign itself another client');

SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo', 'T', 'A', 'zz-dedupe-0007')$q$) = 'FORBIDDEN', 'a web designer cannot create tasks');
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000004');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo', 'T', 'A', 'zz-dedupe-0008')$q$) = 'FORBIDDEN', 'a client user cannot create tasks');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_task_refs) = 0, 'a client user sees no tasks');

-- 3. Receipts -----------------------------------------------------------------
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_task_refs) = 0, 'cross-client: agent 3 cannot see client A''s task');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_execution(%L, 'run-x', 'zz-idem-x001', 'succeeded', 'x')$q$, pg_temp.id('t1'))) = 'FORBIDDEN',
  'cross-client: agent 3 cannot record work on client A''s task');

SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000005');
INSERT INTO wc_ids SELECT 'r1', (public.fulfillment_record_execution(pg_temp.id('t1'), 'run-1', 'zz-idem-0001', 'succeeded', 'Drafted the answer')->'receipt'->>'id')::uuid;
SELECT pg_temp.ok((public.fulfillment_record_execution(pg_temp.id('t1'), 'run-1', 'zz-idem-0001', 'succeeded', 'Drafted again')->>'duplicate')::boolean, 'replay: the same receipt key is reported as a duplicate');
SELECT pg_temp.ok((SELECT count(*) FROM public.execution_receipts) = 1, 'replay: the same receipt key is stored once');
SELECT pg_temp.ok((SELECT actor_kind = 'agent' AND summary = 'Drafted the answer' FROM public.execution_receipts WHERE id = pg_temp.id('r1')), 'the receipt names who did the work and keeps the first summary');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.execution_receipts SET summary = 'edited'$q$) = '42501', 'receipts cannot be edited');
SELECT pg_temp.ok(pg_temp.code($q$DELETE FROM public.execution_receipts$q$) = '42501', 'receipts cannot be deleted');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_record_execution(%L, 'run-1', 'zz-idem-0002', 'nonsense', 'x')$q$, pg_temp.id('t1'))) = 'INVALID_INPUT', 'an unknown result value is refused');

-- 4. QA: maker and verifier are different accounts ------------------------------
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_submit_for_qa(pg_temp.id('t1'), gen_random_uuid())$q$) = 'INVALID_INPUT', 'QA needs a receipt from this task');
INSERT INTO wc_ids SELECT 'q1', (public.fulfillment_submit_for_qa(pg_temp.id('t1'), pg_temp.id('r1'))->'qa_request'->>'id')::uuid;
SELECT pg_temp.ok((public.fulfillment_submit_for_qa(pg_temp.id('t1'), pg_temp.id('r1'))->>'duplicate')::boolean, 'submitting twice returns the open QA request');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_qa_result(pg_temp.id('q1'), true, 'looks fine to me')$q$) = 'FORBIDDEN', 'the maker cannot pass its own work: a maker agent records no QA results');
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_qa_result(pg_temp.id('q1'), true, 'x')$q$) = 'FORBIDDEN', 'cross-client: agent 3 cannot decide client A''s QA');
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_qa_result(pg_temp.id('q1'), false, '   ')$q$) = 'INVALID_INPUT', 'a QA result needs notes');
SELECT pg_temp.ok(public.fulfillment_record_qa_result(pg_temp.id('q1'), false, 'No price range on the page', '[{"check":"price range","passed":false}]')->>'task_work_state' = 'qa_failed',
  'failed QA: the task goes back, it is not closed');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_outbox WHERE kind = 'close_task') = 0, 'failed QA: nothing is queued to close the ClickUp task');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_qa_result(pg_temp.id('q1'), true, 'changed my mind')$q$) = 'CONFLICT', 'a decided QA request cannot be decided again');

SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000005');
INSERT INTO wc_ids SELECT 'r2', (public.fulfillment_record_execution(pg_temp.id('t1'), 'run-2', 'zz-idem-0003', 'succeeded', 'Added the price range')->'receipt'->>'id')::uuid;
INSERT INTO wc_ids SELECT 'q2', (public.fulfillment_submit_for_qa(pg_temp.id('t1'), pg_temp.id('r2'))->'qa_request'->>'id')::uuid;
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(public.fulfillment_record_qa_result(pg_temp.id('q2'), true, 'Price range present', '[{"check":"price range","passed":true}]')->>'task_work_state' = 'complete',
  'passed QA by a second account completes standard work');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_outbox WHERE kind = 'close_task' AND task_ref_id = pg_temp.id('t1')) = 1, 'completion queues exactly one ClickUp close');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_execution(pg_temp.id('t1'), 'run-3', 'zz-idem-0004', 'succeeded', 'late')$q$) = 'CONFLICT', 'no work is recorded on a closed task');

-- 5. High-risk work and approvals ---------------------------------------------
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000005');
INSERT INTO wc_ids SELECT 't2', (public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo', 'Publish the roof cost page', 'Page is live',
  'zz-dedupe-0010', NULL, 'none', NULL, 'high', 'publish')->'task'->>'id')::uuid;
INSERT INTO wc_ids SELECT 'r3', (public.fulfillment_record_execution(pg_temp.id('t2'), 'run-4', 'zz-idem-0010', 'succeeded', 'Draft ready to publish')->'receipt'->>'id')::uuid;
INSERT INTO wc_ids SELECT 'q3', (public.fulfillment_submit_for_qa(pg_temp.id('t2'), pg_temp.id('r3'))->'qa_request'->>'id')::uuid;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_check_approval(pg_temp.id('t2'), 'publish', 'https://zz-wa.invalid/roof-cost', '{"v":1}')$q$) = 'APPROVAL_REQUIRED',
  'no approval yet: the action is refused');
INSERT INTO wc_ids SELECT 'a1', (public.fulfillment_request_approval(pg_temp.id('t2'), 'publish', 'https://zz-wa.invalid/roof-cost', '{"v":1}', 60)->'approval'->>'id')::uuid;
INSERT INTO wc_ids SELECT 'a2', (public.fulfillment_request_approval(pg_temp.id('t2'), 'publish', 'https://zz-wa.invalid/roof-cost', '{"v":1}', 60)->'approval'->>'id')::uuid;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_request_approval(pg_temp.id('t2'), 'delete_everything', 'x', '{}', 60)$q$) = 'INVALID_INPUT', 'an unknown action scope is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_decide_approval(pg_temp.id('a1'), true)$q$) IN ('FORBIDDEN', 'CONFLICT'), 'an agent cannot approve its own request');

SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(public.fulfillment_record_qa_result(pg_temp.id('q3'), true, 'Draft checked')->>'task_work_state' = 'awaiting_approval',
  'passing QA does not complete high-risk work; it waits for a person');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_decide_approval(pg_temp.id('a1'), true)$q$) = 'FORBIDDEN', 'another agent cannot approve either');

RESET ROLE;
UPDATE public.approval_records SET expires_at = now() - interval '1 minute' WHERE id = pg_temp.id('a1');
SET LOCAL ROLE authenticated;

SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_decide_approval(pg_temp.id('a1'), true)$q$) = 'CONFLICT', 'expired approval: a request past its expiry cannot be approved');
SELECT pg_temp.ok((SELECT work_state FROM public.fulfillment_task_refs WHERE id = pg_temp.id('t2')) = 'awaiting_approval', 'expired approval: the task is still waiting');
INSERT INTO wc_ids SELECT 'a3', (public.fulfillment_request_approval(pg_temp.id('t2'), 'publish', 'https://zz-wa.invalid/roof-cost', '{"v":1}', 60)->'approval'->>'id')::uuid;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_decide_approval(pg_temp.id('a3'), true)$q$) = 'CONFLICT', 'a person cannot approve their own request');
SELECT pg_temp.ok(public.fulfillment_decide_approval(pg_temp.id('a2'), true, 'Reviewed with the client')->>'task_work_state' = 'complete',
  'the assigned manager approves and the task completes');
SELECT pg_temp.ok((public.fulfillment_check_approval(pg_temp.id('t2'), 'publish', 'https://zz-wa.invalid/roof-cost', '{"v":1}')->>'approved')::boolean,
  'the approved action, target and payload now pass the check');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_check_approval(pg_temp.id('t2'), 'publish', 'https://zz-wa.invalid/roof-cost', '{"v":2}')$q$) = 'APPROVAL_REQUIRED',
  'a changed payload is not covered by the approval');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_check_approval(pg_temp.id('t2'), 'publish', 'https://zz-wa.invalid/other', '{"v":1}')$q$) = 'APPROVAL_REQUIRED',
  'a different target is not covered by the approval');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_check_approval(pg_temp.id('t2'), 'spend', 'https://zz-wa.invalid/roof-cost', '{"v":1}')$q$) = 'APPROVAL_REQUIRED',
  'a different kind of action is not covered by the approval');

RESET ROLE;
UPDATE public.approval_records SET expires_at = now() - interval '1 minute' WHERE id = pg_temp.id('a2');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_check_approval(pg_temp.id('t2'), 'publish', 'https://zz-wa.invalid/roof-cost', '{"v":1}')$q$) = 'APPROVAL_REQUIRED',
  'expired approval: an approval stops working once it expires');

-- 6. Outbox worker transitions (service side) ----------------------------------
RESET ROLE;
SELECT set_config('request.jwt.claims', NULL, true);
INSERT INTO wc_ids SELECT 'o1', id FROM public.fulfillment_outbox WHERE task_ref_id = pg_temp.id('t1') AND kind = 'create_task';
INSERT INTO wc_ids SELECT 'o2', id FROM public.fulfillment_outbox WHERE task_ref_id = pg_temp.id('t2') AND kind = 'create_task';
-- Fixture: outbox rows that were already waiting in this database before the
-- test are parked for the length of this transaction (it rolls back), so the
-- worker checks below count only the rows this test created.
UPDATE public.fulfillment_outbox SET next_attempt_at = now() + interval '1 day'
 WHERE task_ref_id NOT IN (SELECT id FROM public.fulfillment_task_refs
                            WHERE client_id IN ('0f300000-0000-4000-8000-00000000000a', '0f300000-0000-4000-8000-00000000000b'));
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_outbox_claim(50)) = 4, 'the worker claims every due row');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_outbox_claim(50)) = 0, 'a claimed row is not handed out twice');
SELECT pg_temp.ok(public.fulfillment_outbox_settle(pg_temp.id('o1'), 'blocked', NULL, NULL, 'ClickUp not configured') = 'pending', 'blocked: the row stays pending');
SELECT pg_temp.ok((SELECT attempts = 0 AND last_error = 'ClickUp not configured' FROM public.fulfillment_outbox WHERE id = pg_temp.id('o1')), 'blocked: nothing was sent, no attempt is used');
SELECT pg_temp.ok(public.fulfillment_outbox_settle(pg_temp.id('o1'), 'reconcile', NULL, NULL, 'timeout') = 'reconciling', 'timeout: the row moves to reconciling, it is not re-sent blindly');
SELECT pg_temp.ok(public.fulfillment_outbox_settle(pg_temp.id('o1'), 'confirmed', '86zztask1', 'https://app.clickup.com/t/86zztask1') = 'confirmed', 'confirmed: the row is settled');
SELECT pg_temp.ok((SELECT sync_state = 'confirmed' AND clickup_task_id = '86zztask1' FROM public.fulfillment_task_refs WHERE id = pg_temp.id('t1')), 'confirmed: the ClickUp id is stored on the task');
SELECT pg_temp.ok(public.fulfillment_outbox_settle(pg_temp.id('o1'), 'dead', NULL, NULL, 'late failure') = 'confirmed', 'replay: a late result for a confirmed row is ignored');
SELECT pg_temp.ok((SELECT sync_state FROM public.fulfillment_task_refs WHERE id = pg_temp.id('t1')) = 'confirmed', 'replay: a confirmed row cannot be changed again');
SELECT public.fulfillment_outbox_settle(pg_temp.id('o2'), 'retry', NULL, NULL, 'HTTP 500') FROM generate_series(1, 4);
SELECT pg_temp.ok((SELECT state = 'pending' AND attempts = 4 AND next_attempt_at > now() FROM public.fulfillment_outbox WHERE id = pg_temp.id('o2')), 'retry: failures back off and stay pending');
SELECT pg_temp.ok(public.fulfillment_outbox_settle(pg_temp.id('o2'), 'retry', NULL, NULL, 'HTTP 500') = 'dead', 'retry: after the last attempt the row is dead');
SELECT pg_temp.ok((SELECT sync_state FROM public.fulfillment_task_refs WHERE id = pg_temp.id('t2')) = 'dead', 'retry: the task shows that it never reached ClickUp');
SELECT pg_temp.ok(public.fulfillment_clickup_event('wh1:h1', 'wh1', 'taskStatusUpdated', '86zztask1'), 'webhook: a new event is recorded');
SELECT pg_temp.ok(NOT public.fulfillment_clickup_event('wh1:h1', 'wh1', 'taskStatusUpdated', '86zztask1'), 'webhook replay: the same event is ignored');
SELECT pg_temp.ok(public.fulfillment_cache_task_status('86zztask1', 'in review', 'custom', 'wh1:h1'), 'webhook: the status is stored for a known task');
SELECT pg_temp.ok((SELECT cached_status = 'in review' AND work_state = 'complete' FROM public.fulfillment_task_refs WHERE id = pg_temp.id('t1')), 'webhook: status is cached for display only and does not change the work state');
SELECT pg_temp.ok(NOT public.fulfillment_cache_task_status('86unknown', 'x', 'open'), 'webhook: an unknown task changes nothing');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.client_clickup_lists (client_id, module_key, list_id) VALUES ('0f300000-0000-4000-8000-00000000000b', 'aeo', '111')$q$) = '23505',
  'wrong board guard: one ClickUp list cannot be mapped to two clients');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.client_clickup_lists (client_id, module_key, list_id) VALUES ('0f300000-0000-4000-8000-00000000000a', 'seo', '111')$q$) = 'OK',
  'one client may use the same list for two modules');

-- 7. Pausing a module and revoking an agent ------------------------------------
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '0f300000-0000-4000-8000-00000000000a' AND module_key = 'aeo';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_execution(pg_temp.id('t2'), 'run-9', 'zz-idem-0090', 'succeeded', 'x')$q$) = 'MODULE_DISABLED', 'a paused module refuses new work on its tasks');
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'active' WHERE client_id = '0f300000-0000-4000-8000-00000000000a' AND module_key = 'aeo';
UPDATE public.fulfillment_agents SET status = 'revoked', revoked_at = now() WHERE user_id = '0f300000-0000-4000-8000-000000000005';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(public.fulfillment_caller_kind() IS NULL, 'revoked: the agent is no longer a fulfillment caller');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_list_clients()) = 0 AND (SELECT count(*) FROM public.fulfillment_task_refs) = 0
  AND (SELECT count(*) FROM public.buyer_questions) = 0, 'revoked: the agent sees no clients, tasks or questions');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_create_task('0f300000-0000-4000-8000-00000000000a', 'aeo', 'T', 'A', 'zz-dedupe-0099')$q$) = 'FORBIDDEN', 'revoked: the agent cannot create tasks');
SELECT pg_temp.act_as('0f300000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(public.fulfillment_caller_kind() = 'agent', 'revoking one agent leaves the others working');

RESET ROLE;
SELECT count(*) AS checks_passed, 'all work coordination checks passed; nothing kept' AS result FROM wc_results;
ROLLBACK;
