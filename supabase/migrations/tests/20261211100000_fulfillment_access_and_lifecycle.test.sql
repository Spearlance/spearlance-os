-- Behaviour and isolation test for:
--   20261211090000_fulfillment_agent_access   (agent keys, rate limit)
--   20261211100000_fulfillment_task_lifecycle (edit, assign, comment, history, read-back)
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the functions as each of them, and ROLLS BACK. Nothing
-- is kept. Any failed expectation raises.
--
-- Run against Dev only, after both migrations are applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f500000-0000-4000-8000-00000000000a', 'ZZ Phase5 Test A', 'https://zz-p5a.invalid'),
  ('0f500000-0000-4000-8000-00000000000b', 'ZZ Phase5 Test B', 'https://zz-p5b.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f500000-0000-4000-8000-000000000001', 'p5-admin@test.invalid',    '{"role":"admin"}'),
  ('0f500000-0000-4000-8000-000000000002', 'p5-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f500000-0000-4000-8000-000000000003', 'p5-designer@test.invalid', '{"role":"web_designer"}'),
  ('0f500000-0000-4000-8000-000000000005', 'p5-agent-a@test.invalid',  '{"role":"client"}'),
  ('0f500000-0000-4000-8000-000000000007', 'p5-agent-b@test.invalid',  '{"role":"client"}'),
  ('0f500000-0000-4000-8000-000000000008', 'p5-agent-x@test.invalid',  '{"role":"client"}');

UPDATE public.profiles
   SET associated_client_ids = ARRAY['0f500000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0f500000-0000-4000-8000-000000000002', '0f500000-0000-4000-8000-000000000003');

INSERT INTO public.fulfillment_agents (user_id, agent_key, label, status) VALUES
  ('0f500000-0000-4000-8000-000000000005', 'zz-p5-agent-a', 'Phase 5 test agent A', 'active'),
  ('0f500000-0000-4000-8000-000000000007', 'zz-p5-agent-b', 'Phase 5 test agent B', 'active'),
  ('0f500000-0000-4000-8000-000000000008', 'zz-p5-agent-x', 'Phase 5 revoked agent', 'revoked');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0f500000-0000-4000-8000-000000000005', '0f500000-0000-4000-8000-00000000000a'),
  ('0f500000-0000-4000-8000-000000000007', '0f500000-0000-4000-8000-00000000000b');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f500000-0000-4000-8000-00000000000a', 'seo', 'active'),
  ('0f500000-0000-4000-8000-00000000000b', 'seo', 'active');
INSERT INTO public.client_clickup_mappings (client_id, workspace_id, space_id, folder_id, board_url, mapping_state, verified_at) VALUES
  ('0f500000-0000-4000-8000-00000000000a', '1', '2', '905', 'https://app.clickup.com/1/v/b/zz5a', 'verified', now()),
  ('0f500000-0000-4000-8000-00000000000b', '1', '2', '906', 'https://app.clickup.com/1/v/b/zz5b', 'verified', now());
INSERT INTO public.client_clickup_lists (client_id, module_key, list_id) VALUES
  ('0f500000-0000-4000-8000-00000000000a', 'seo', '511'),
  ('0f500000-0000-4000-8000-00000000000b', 'seo', '512');
INSERT INTO public.clickup_members (clickup_user_id, display_name, is_active) VALUES
  ('990000001', 'ZZ Pat', true), ('990000002', 'ZZ Sam', true), ('990000003', 'ZZ Gone', false);

CREATE TEMP TABLE p5_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE p5_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
GRANT ALL ON p5_results, p5_out TO authenticated, anon, service_role;
GRANT USAGE ON SEQUENCE p5_results_n_seq TO authenticated, anon, service_role;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO p5_results (check_name) VALUES (label);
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
  INSERT INTO p5_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM p5_out WHERE k = _k $$;
CREATE OR REPLACE FUNCTION pg_temp.hash(_key text) RETURNS text LANGUAGE sql AS $$ SELECT encode(sha256(convert_to(_key, 'UTF8')), 'hex') $$;

-- =============================================================================
-- 1. Agent keys
-- =============================================================================
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000005', 'zz key')$q$) = 'FORBIDDEN', 'an account manager cannot issue an agent key');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000005', 'zz key')$q$) = 'FORBIDDEN', 'an agent cannot issue itself a key');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('key1', public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000005', 'ZZ test key', 30));
SELECT pg_temp.ok(pg_temp.got('key1')->>'key' ~ '^slos_[0-9a-f]{64}$', 'an admin can issue a key, in the expected format');
SELECT pg_temp.ok((SELECT key_prefix FROM public.fulfillment_agent_keys WHERE id = (pg_temp.got('key1')->>'key_id')::uuid) = left(pg_temp.got('key1')->>'key', 13),
  'only a short prefix is kept for display');
SELECT pg_temp.ok(pg_temp.code('SELECT key_hash FROM public.fulfillment_agent_keys') = '42501', 'the stored hash cannot be read through the API, even by an admin');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000008', 'zz key')$q$) = 'INVALID_INPUT', 'a revoked agent cannot be given a key');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000002', 'zz key')$q$) = 'INVALID_INPUT', 'a person who is not an agent cannot be given a key');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000005', 'zz key', 400)$q$) = 'INVALID_INPUT', 'a key cannot last longer than a year');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000005', '  ')$q$) = 'INVALID_INPUT', 'a key needs a label');
SELECT pg_temp.ok(pg_temp.code($q$SELECT * FROM public.fulfillment_resolve_agent_key('x')$q$) = '42501', 'a signed-in user cannot run the key check');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_audit_log WHERE table_name = 'fulfillment_agent_keys' AND action = 'INSERT'
                    AND record_id = (pg_temp.got('key1')->>'key_id')::uuid AND NOT (after ? 'key') AND NOT (after ? 'key_hash')) = 1,
  'issuing a key is audited without the key or its hash');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_agent_keys) = 1, 'an agent sees its own key record');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_agent_keys) = 0, 'another agent does not see it');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_agent_keys) = 0, 'an account manager does not see agent keys');

RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.ok((SELECT agent_user_id FROM public.fulfillment_resolve_agent_key(pg_temp.hash(pg_temp.got('key1')->>'key'))) = '0f500000-0000-4000-8000-000000000005',
  'the service resolves a good key to its agent');
SELECT pg_temp.ok((SELECT agent_email FROM public.fulfillment_resolve_agent_key(pg_temp.hash(pg_temp.got('key1')->>'key'))) = 'p5-agent-a@test.invalid',
  'and to that agent''s sign-in address');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_resolve_agent_key(pg_temp.hash('slos_' || repeat('0', 64)))) = 0, 'an unknown key resolves to nothing');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_resolve_agent_key(pg_temp.got('key1')->>'key')) = 0, 'the raw key is not accepted in place of its hash');
RESET ROLE;
SELECT pg_temp.ok((SELECT last_used_at IS NOT NULL FROM public.fulfillment_agent_keys WHERE id = (pg_temp.got('key1')->>'key_id')::uuid), 'use of a key is recorded');

-- Expired key
UPDATE public.fulfillment_agent_keys SET created_at = now() - interval '3 days', expires_at = now() - interval '1 day'
 WHERE id = (pg_temp.got('key1')->>'key_id')::uuid;
SET LOCAL ROLE service_role;
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_resolve_agent_key(pg_temp.hash(pg_temp.got('key1')->>'key'))) = 0, 'an expired key resolves to nothing');
RESET ROLE;
UPDATE public.fulfillment_agent_keys SET expires_at = now() + interval '10 days' WHERE id = (pg_temp.got('key1')->>'key_id')::uuid;

-- Revoked agent
UPDATE public.fulfillment_agents SET status = 'revoked' WHERE user_id = '0f500000-0000-4000-8000-000000000005';
SET LOCAL ROLE service_role;
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_resolve_agent_key(pg_temp.hash(pg_temp.got('key1')->>'key'))) = 0, 'revoking the agent stops its keys at once');
RESET ROLE;
UPDATE public.fulfillment_agents SET status = 'active' WHERE user_id = '0f500000-0000-4000-8000-000000000005';

-- Revoked key
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format('SELECT public.fulfillment_revoke_agent_key(%L)', pg_temp.got('key1')->>'key_id')) = 'FORBIDDEN', 'an account manager cannot revoke a key');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('rev1', public.fulfillment_revoke_agent_key((pg_temp.got('key1')->>'key_id')::uuid));
SELECT pg_temp.ok(pg_temp.got('rev1')->>'revoked_at' IS NOT NULL, 'an admin can revoke a key');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_revoke_agent_key(gen_random_uuid())$q$) = 'INVALID_INPUT', 'revoking an unknown key is refused');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_resolve_agent_key(pg_temp.hash(pg_temp.got('key1')->>'key'))) = 0, 'a revoked key resolves to nothing');
RESET ROLE;

-- Five usable keys at most
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000001');
SELECT public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000007', 'zz k' || g) FROM generate_series(1, 5) g;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_issue_agent_key('0f500000-0000-4000-8000-000000000007', 'zz k6')$q$) = 'CONFLICT', 'an agent can hold at most five usable keys');
SELECT pg_temp.ok((SELECT count(DISTINCT key_prefix) FROM public.fulfillment_agent_keys WHERE agent_user_id = '0f500000-0000-4000-8000-000000000007') = 5, 'each issued key is different');

-- =============================================================================
-- 2. Rate limit and entry
-- =============================================================================
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000003');
SELECT pg_temp.keep('e_wd', public.fulfillment_enter());
SELECT pg_temp.ok(pg_temp.got('e_wd')->>'kind' IS NULL AND NOT (pg_temp.got('e_wd')->>'allowed')::boolean, 'a web designer gets no Fulfillment entry');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000008');
SELECT pg_temp.keep('e_x', public.fulfillment_enter());
SELECT pg_temp.ok(pg_temp.got('e_x')->>'kind' IS NULL, 'a revoked agent gets no entry');

SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('e1', public.fulfillment_enter());
SELECT pg_temp.ok(pg_temp.got('e1')->>'kind' = 'agent' AND (pg_temp.got('e1')->>'allowed')::boolean AND (pg_temp.got('e1')->>'limit_per_minute')::int = 120
  AND (pg_temp.got('e1')->>'remaining')::int = 119, 'an agent is let in and counted against 120 a minute');
SELECT pg_temp.ok((pg_temp.got('e1')->>'enabled')::boolean = (SELECT enabled FROM public.feature_flags WHERE key = 'fulfillment'), 'entry reports whether Fulfillment is switched on');
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.fulfillment_rate_windows') = '42501', 'the counters cannot be read or changed by a caller');
RESET ROLE;
UPDATE public.fulfillment_rate_windows SET request_count = 120 WHERE subject_id = '0f500000-0000-4000-8000-000000000005';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('e2', public.fulfillment_enter());
SELECT pg_temp.ok(NOT (pg_temp.got('e2')->>'allowed')::boolean AND (pg_temp.got('e2')->>'retry_after_seconds')::int BETWEEN 1 AND 60, 'request 121 in a minute is refused with a wait time');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.keep('e3', public.fulfillment_enter());
SELECT pg_temp.ok((pg_temp.got('e3')->>'allowed')::boolean, 'one agent reaching its limit does not affect another');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('e4', public.fulfillment_enter());
SELECT pg_temp.ok(pg_temp.got('e4')->>'kind' = 'fmm' AND (pg_temp.got('e4')->>'limit_per_minute')::int = 300, 'a person has a limit of 300 a minute');
RESET ROLE;
INSERT INTO public.fulfillment_rate_windows VALUES ('0f500000-0000-4000-8000-000000000002', date_trunc('minute', now()) - interval '30 minutes', 7);
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT public.fulfillment_enter();
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_rate_windows WHERE subject_id = '0f500000-0000-4000-8000-000000000002') = 1, 'old counters are cleaned up as the caller goes');
SET LOCAL ROLE anon;
SELECT pg_temp.ok(pg_temp.code('SELECT public.fulfillment_enter()') = '42501', 'anonymous callers cannot enter');
RESET ROLE;

-- =============================================================================
-- 3. Task lifecycle
-- =============================================================================
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('t1', public.fulfillment_create_task('0f500000-0000-4000-8000-00000000000a', 'seo', 'ZZ fix title tag', 'Title has the keyword', 'zz-p5-task-0001'));
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.keep('tb', public.fulfillment_create_task('0f500000-0000-4000-8000-00000000000b', 'seo', 'ZZ other client task', 'x', 'zz-p5-task-000b'));

-- Edit
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_task(%L, 'Hijack')$q$, pg_temp.got('t1')->'task'->>'id')) = 'FORBIDDEN', 'an agent cannot edit another client''s task');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_task(%L, 'Hijack')$q$, pg_temp.got('t1')->'task'->>'id')) = 'FORBIDDEN', 'a web designer cannot edit a task');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('u1', public.fulfillment_update_task((pg_temp.got('t1')->'task'->>'id')::uuid, 'ZZ fix title tag and H1', _due_date => CURRENT_DATE + 7));
SELECT pg_temp.ok((pg_temp.got('u1')->>'changed')::boolean AND pg_temp.got('u1')->'task'->>'title' = 'ZZ fix title tag and H1'
  AND (pg_temp.got('u1')->'task'->>'revision')::int = 1 AND (pg_temp.got('u1')->'task'->>'due_date')::date = CURRENT_DATE + 7, 'the assigned agent can edit title and due date');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_outbox WHERE task_ref_id = (pg_temp.got('t1')->'task'->>'id')::uuid AND kind = 'update_task' AND state = 'pending') = 1,
  'an edit is queued for ClickUp');
SELECT pg_temp.keep('u2', public.fulfillment_update_task((pg_temp.got('t1')->'task'->>'id')::uuid, 'ZZ fix title tag and H1'));
SELECT pg_temp.ok(NOT (pg_temp.got('u2')->>'changed')::boolean AND (pg_temp.got('u2')->'task'->>'revision')::int = 1
  AND (SELECT count(*) FROM public.fulfillment_outbox WHERE task_ref_id = (pg_temp.got('t1')->'task'->>'id')::uuid AND kind = 'update_task') = 1,
  'an edit that changes nothing queues nothing');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_task(%L, 'Stale edit', _expected_revision => 0)$q$, pg_temp.got('t1')->'task'->>'id')) = 'CONFLICT',
  'an edit based on an old copy is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_task(%L, '   ')$q$, pg_temp.got('t1')->'task'->>'id')) = 'INVALID_INPUT', 'an empty title is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_task(%L, _due_date => CURRENT_DATE, _clear_due_date => true)$q$, pg_temp.got('t1')->'task'->>'id')) = 'INVALID_INPUT',
  'setting and clearing the due date together is refused');
SELECT pg_temp.keep('u3', public.fulfillment_update_task((pg_temp.got('t1')->'task'->>'id')::uuid, _clear_due_date => true, _expected_revision => 1));
SELECT pg_temp.ok(pg_temp.got('u3')->'task'->>'due_date' IS NULL AND (pg_temp.got('u3')->'task'->>'revision')::int = 2, 'the due date can be cleared');
SELECT pg_temp.ok(pg_temp.got('u3')->'task'->>'clickup_list_id' = '511' AND pg_temp.got('u3')->'task'->>'module_key' = 'seo', 'an edit cannot move the task to another list or module');

-- Assign
SELECT pg_temp.keep('a1', public.fulfillment_assign_task((pg_temp.got('t1')->'task'->>'id')::uuid, ARRAY['990000002', '990000001', '990000002']));
SELECT pg_temp.ok((pg_temp.got('a1')->>'changed')::boolean AND pg_temp.got('a1')->'task'->'assignee_ids' = '["990000001","990000002"]'::jsonb, 'a task can be assigned to listed members; duplicates collapse');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_assign_task(%L, ARRAY['990000003'])$q$, pg_temp.got('t1')->'task'->>'id')) = 'INVALID_INPUT', 'an inactive member cannot be assigned');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_assign_task(%L, ARRAY['123'])$q$, pg_temp.got('t1')->'task'->>'id')) = 'INVALID_INPUT', 'someone not on the list cannot be assigned');
SELECT pg_temp.keep('a2', public.fulfillment_assign_task((pg_temp.got('t1')->'task'->>'id')::uuid, ARRAY['990000001', '990000002']));
SELECT pg_temp.ok(NOT (pg_temp.got('a2')->>'changed')::boolean, 'the same assignment again changes nothing');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_outbox WHERE task_ref_id = (pg_temp.got('t1')->'task'->>'id')::uuid AND kind = 'set_assignees') = 1, 'one assignment, one queued change');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_assign_task(%L, ARRAY['990000001'])$q$, pg_temp.got('tb')->'task'->>'id')) = 'FORBIDDEN', 'an agent cannot assign another client''s task');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.clickup_members (clickup_user_id, display_name) VALUES ('990000009', 'ZZ Me')$q$) = '42501', 'an agent cannot add itself to the member list');
SELECT pg_temp.ok((SELECT count(*) FROM public.clickup_members WHERE clickup_user_id LIKE '99000000%') = 3, 'an agent can read the member list');

-- Comment
SELECT pg_temp.keep('c1', public.fulfillment_add_task_comment((pg_temp.got('t1')->'task'->>'id')::uuid, '  Draft is ready.  ', 'zz-p5-comment-0001'));
SELECT pg_temp.ok(NOT (pg_temp.got('c1')->>'duplicate')::boolean AND pg_temp.got('c1')->'comment'->>'body' = 'Draft is ready.'
  AND pg_temp.got('c1')->'comment'->>'author_kind' = 'agent' AND pg_temp.got('c1')->'comment'->>'author_label' = 'Phase 5 test agent A'
  AND pg_temp.got('c1')->'comment'->>'sync_state' = 'pending', 'an agent can comment; the comment names the agent');
SELECT pg_temp.keep('c1b', public.fulfillment_add_task_comment((pg_temp.got('t1')->'task'->>'id')::uuid, 'Draft is ready (retry).', 'zz-p5-comment-0001'));
SELECT pg_temp.ok((pg_temp.got('c1b')->>'duplicate')::boolean AND pg_temp.got('c1b')->'comment'->>'id' = pg_temp.got('c1')->'comment'->>'id'
  AND (SELECT count(*) FROM public.fulfillment_outbox WHERE kind = 'add_comment' AND task_ref_id = (pg_temp.got('t1')->'task'->>'id')::uuid) = 1,
  'replay: the same comment key gives the same comment and one queued send');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_add_task_comment(%L, '', 'zz-p5-comment-0002')$q$, pg_temp.got('t1')->'task'->>'id')) = 'INVALID_INPUT', 'an empty comment is refused');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_add_task_comment(%L, 'x', 'short')$q$, pg_temp.got('t1')->'task'->>'id')) = 'INVALID_INPUT', 'a comment needs a proper idempotency key');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_add_task_comment(%L, 'x', 'zz-p5-comment-0003')$q$, pg_temp.got('tb')->'task'->>'id')) = 'FORBIDDEN', 'an agent cannot comment on another client''s task');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.fulfillment_task_comments SET body = 'changed'$q$) = '42501' AND pg_temp.code($q$DELETE FROM public.fulfillment_task_comments$q$) = '42501',
  'comments cannot be edited or deleted');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_task_comments) = 0, 'another client''s agent cannot read the comments');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('c2', public.fulfillment_add_task_comment((pg_temp.got('t1')->'task'->>'id')::uuid, 'Please add the city.', 'zz-p5-comment-0004'));
SELECT pg_temp.ok(pg_temp.got('c2')->'comment'->>'author_kind' = 'fmm' AND pg_temp.got('c2')->'comment'->>'author_label' = 'Account manager', 'the account manager can comment too');

-- Worker: claim and settle (service role)
RESET ROLE;
SET LOCAL ROLE service_role;
CREATE TEMP TABLE p5_claim ON COMMIT DROP AS SELECT * FROM public.fulfillment_outbox_claim(50);
SELECT pg_temp.ok((SELECT kind FROM p5_claim WHERE (task ->> 'id') = pg_temp.got('t1')->'task'->>'id' ORDER BY (task ->> 'outbox_created_at')::timestamptz, kind LIMIT 1) = 'create_task'
  OR (SELECT count(*) FROM p5_claim WHERE kind = 'create_task' AND (task ->> 'id') = pg_temp.got('t1')->'task'->>'id') = 1, 'the worker is handed the create row');
SELECT pg_temp.ok((SELECT task -> 'comment' ->> 'body' FROM p5_claim WHERE kind = 'add_comment' AND task -> 'comment' ->> 'id' = pg_temp.got('c1')->'comment'->>'id') = 'Draft is ready.',
  'a comment row carries the comment to send');
SELECT pg_temp.ok((SELECT bool_and(task -> 'comment' = 'null'::jsonb OR task -> 'comment' IS NULL) FROM p5_claim WHERE kind <> 'add_comment'), 'other rows carry no comment');
SELECT pg_temp.ok((SELECT task ->> 'title' FROM p5_claim WHERE kind = 'update_task' AND (task ->> 'id') = pg_temp.got('t1')->'task'->>'id' LIMIT 1) = 'ZZ fix title tag and H1',
  'an edit row carries the task as it stands now');
SELECT public.fulfillment_outbox_settle(outbox_id, 'confirmed', 'zzcu-' || left(task ->> 'id', 8), 'https://app.clickup.com/t/zz') FROM p5_claim WHERE kind = 'create_task';
SELECT public.fulfillment_outbox_settle(outbox_id, 'confirmed') FROM p5_claim WHERE kind IN ('update_task', 'set_assignees');
SELECT public.fulfillment_outbox_settle(outbox_id, 'confirmed', '90000000001') FROM p5_claim WHERE kind = 'add_comment' AND task -> 'comment' ->> 'id' = pg_temp.got('c1')->'comment'->>'id';
SELECT public.fulfillment_outbox_settle(outbox_id, 'dead', NULL, NULL, 'zz refused') FROM p5_claim WHERE kind = 'add_comment' AND task -> 'comment' ->> 'id' = pg_temp.got('c2')->'comment'->>'id';
RESET ROLE;
SELECT pg_temp.ok((SELECT sync_state || ':' || clickup_comment_id FROM public.fulfillment_task_comments WHERE id = (pg_temp.got('c1')->'comment'->>'id')::uuid) = 'confirmed:90000000001',
  'a confirmed comment stores its ClickUp id');
SELECT pg_temp.ok((SELECT sync_state FROM public.fulfillment_task_comments WHERE id = (pg_temp.got('c2')->'comment'->>'id')::uuid) = 'dead', 'a comment that cannot be sent is marked so');
SELECT pg_temp.ok((SELECT clickup_task_id IS NOT NULL AND sync_state = 'confirmed' FROM public.fulfillment_task_refs WHERE id = (pg_temp.got('t1')->'task'->>'id')::uuid),
  'the create still confirms as before');

-- Read-back (service role)
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_task_readback(%L, 'x', 'open', '{}', NULL, '[]')$q$, pg_temp.got('t1')->'task'->>'id')) = '42501'
  AND pg_temp.code('SELECT * FROM public.fulfillment_tasks_to_refresh(5)') = '42501' AND pg_temp.code('SELECT * FROM public.fulfillment_outbox_claim(1)') = '42501',
  'a caller cannot run the worker functions');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_tasks_to_refresh(50) r WHERE r.task_ref_id IN ((pg_temp.got('t1')->'task'->>'id')::uuid, (pg_temp.got('tb')->'task'->>'id')::uuid)) = 2,
  'tasks that reached ClickUp are listed for read-back');
SELECT pg_temp.keep('rb1', public.fulfillment_task_readback((pg_temp.got('t1')->'task'->>'id')::uuid, 'in review', 'custom', ARRAY['990000002', 'not-a-number'], CURRENT_DATE + 3,
  jsonb_build_array(
    jsonb_build_object('id', '90000000002', 'text', 'Looks good, publish Friday.', 'author', 'ZZ Pat', 'at', now()::text),
    jsonb_build_object('id', '90000000003', 'text', '   ', 'author', 'ZZ Pat'),
    jsonb_build_object('id', 'bad id!', 'text', 'ignored'))));
SELECT pg_temp.ok((pg_temp.got('rb1')->>'new_comments')::int = 1, 'read-back stores a ClickUp comment and skips empty or malformed ones');
SELECT pg_temp.keep('rb2', public.fulfillment_task_readback((pg_temp.got('t1')->'task'->>'id')::uuid, 'in review', 'custom', ARRAY['990000002'], CURRENT_DATE + 3,
  jsonb_build_array(jsonb_build_object('id', '90000000002', 'text', 'Looks good, publish Friday.', 'author', 'ZZ Pat'))));
SELECT pg_temp.ok((pg_temp.got('rb2')->>'new_comments')::int = 0, 'reading back twice does not duplicate a comment');
RESET ROLE;
SELECT pg_temp.ok((SELECT cached_status = 'in review' AND assignee_ids = ARRAY['990000002'] AND due_date = CURRENT_DATE + 3 AND clickup_synced_at IS NOT NULL AND work_state = 'open'
                     FROM public.fulfillment_task_refs WHERE id = (pg_temp.got('t1')->'task'->>'id')::uuid),
  'read-back takes status, assignees and due date from ClickUp and leaves the work state alone');
-- An unsent local edit is not overwritten by ClickUp's older copy.
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT public.fulfillment_assign_task((pg_temp.got('t1')->'task'->>'id')::uuid, ARRAY['990000001']);
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.fulfillment_task_readback((pg_temp.got('t1')->'task'->>'id')::uuid, 'in review', 'custom', ARRAY['990000002'], NULL, '[]'::jsonb);
RESET ROLE;
SELECT pg_temp.ok((SELECT assignee_ids = ARRAY['990000001'] AND due_date = CURRENT_DATE + 3 FROM public.fulfillment_task_refs WHERE id = (pg_temp.got('t1')->'task'->>'id')::uuid),
  'an assignment not yet sent to ClickUp is not overwritten by a read-back');

-- History
-- This whole test runs in one transaction, so every event carries the same
-- now(). Move the creation record back a minute so the order can be checked.
UPDATE public.fulfillment_audit_log SET created_at = created_at - interval '1 minute'
 WHERE table_name = 'fulfillment_task_refs' AND action = 'INSERT' AND record_id = (pg_temp.got('t1')->'task'->>'id')::uuid;
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('h1', public.fulfillment_task_history((pg_temp.got('t1')->'task'->>'id')::uuid));
SELECT pg_temp.ok(pg_temp.got('h1')->'events'->0->>'event' = 'task_created' AND pg_temp.got('h1')->'events'->0->>'actor_kind' = 'agent'
  AND pg_temp.got('h1')->'events'->0->>'actor_label' = 'Phase 5 test agent A', 'history starts with who created the task');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('h1')->'events') e WHERE e->>'event' = 'comment') = 3, 'history holds both local comments and the ClickUp one');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('h1')->'events') e WHERE e->>'event' = 'comment' AND e->'detail'->>'origin' = 'clickup' AND e->>'actor_kind' = 'system') = 1,
  'the ClickUp comment is marked as coming from ClickUp');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('h1')->'events') e WHERE e->>'event' = 'task_changed' AND e->'detail' ? 'title') = 1
  AND (SELECT e->'detail'->'title'->>'from' FROM jsonb_array_elements(pg_temp.got('h1')->'events') e WHERE e->>'event' = 'task_changed' AND e->'detail' ? 'title') = 'ZZ fix title tag',
  'history shows the title edit with the old and new value');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('h1')->'events') e WHERE e->>'event' = 'task_changed' AND e->'detail' ? 'assignee_ids') >= 2, 'history shows assignment changes');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('h1')->'events') e WHERE e->>'event' = 'clickup_sync' AND e->'detail'->>'state' = 'dead' AND e->'detail'->>'last_error' = 'zz refused') = 1,
  'history shows a failed send to ClickUp');
SELECT pg_temp.ok((SELECT bool_and((e->>'at') IS NOT NULL) FROM jsonb_array_elements(pg_temp.got('h1')->'events') e)
  AND (SELECT array_agg(e->>'at' ORDER BY o) = array_agg(e->>'at' ORDER BY (e->>'at')::timestamptz, o) FROM jsonb_array_elements(pg_temp.got('h1')->'events') WITH ORDINALITY AS x(e, o)),
  'history is in time order');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(pg_temp.code(format('SELECT public.fulfillment_task_history(%L)', pg_temp.got('t1')->'task'->>'id')) = 'FORBIDDEN', 'another client''s agent cannot read the history');
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format('SELECT public.fulfillment_task_history(%L)', pg_temp.got('t1')->'task'->>'id')) = 'OK', 'the account manager can read the history');

-- QA, completion and the locked end state still behave
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('r1', public.fulfillment_record_execution((pg_temp.got('t1')->'task'->>'id')::uuid, 'run-1', 'zz-p5-idem-0001', 'succeeded', 'Changed the title tag'));
SELECT pg_temp.keep('q1', public.fulfillment_submit_for_qa((pg_temp.got('t1')->'task'->>'id')::uuid, (pg_temp.got('r1')->'receipt'->>'id')::uuid));
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000002');
SELECT public.fulfillment_record_qa_result((pg_temp.got('q1')->'qa_request'->>'id')::uuid, true, 'Checked', '[]'::jsonb);
SELECT pg_temp.ok((SELECT work_state FROM public.fulfillment_task_refs WHERE id = (pg_temp.got('t1')->'task'->>'id')::uuid) = 'complete', 'QA by a different account still completes the task');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_task(%L, 'After the fact')$q$, pg_temp.got('t1')->'task'->>'id')) = 'CONFLICT'
  AND pg_temp.code(format($q$SELECT public.fulfillment_assign_task(%L, ARRAY['990000002'])$q$, pg_temp.got('t1')->'task'->>'id')) = 'CONFLICT',
  'a finished task cannot be edited or reassigned');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_add_task_comment(%L, 'Follow-up note', 'zz-p5-comment-0009')$q$, pg_temp.got('t1')->'task'->>'id')) = 'OK', 'a finished task can still take a comment');
SELECT pg_temp.keep('h2', public.fulfillment_task_history((pg_temp.got('t1')->'task'->>'id')::uuid));
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_array_elements(pg_temp.got('h2')->'events') e WHERE e->>'event' IN ('execution_recorded', 'qa_requested', 'qa_passed')) = 3,
  'history shows execution, QA request and QA pass');
SELECT pg_temp.ok((SELECT e->>'actor_kind' FROM jsonb_array_elements(pg_temp.got('h2')->'events') e WHERE e->>'event' = 'qa_passed') = 'fmm', 'history names the kind of account that passed QA');

-- Module off, anonymous
RESET ROLE;
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '0f500000-0000-4000-8000-00000000000b' AND module_key = 'seo';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f500000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_update_task(%L, 'x')$q$, pg_temp.got('tb')->'task'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format($q$SELECT public.fulfillment_add_task_comment(%L, 'x', 'zz-p5-comment-00b1')$q$, pg_temp.got('tb')->'task'->>'id')) = 'MODULE_DISABLED'
  AND pg_temp.code(format('SELECT public.fulfillment_task_history(%L)', pg_temp.got('tb')->'task'->>'id')) = 'MODULE_DISABLED', 'a paused module refuses edits, comments and history');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.fulfillment_task_comments') = '42501' AND pg_temp.code('SELECT count(*) FROM public.clickup_members') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.fulfillment_agent_keys') = '42501', 'anonymous callers cannot read the new tables');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_add_task_comment(gen_random_uuid(), 'x', 'zz-p5-comment-anon')$q$) = '42501', 'anonymous callers cannot run the task functions');

RESET ROLE;
SELECT count(*) AS checks_passed, 'all Phase 5 access and lifecycle checks passed; nothing kept' AS result FROM p5_results;
ROLLBACK;
