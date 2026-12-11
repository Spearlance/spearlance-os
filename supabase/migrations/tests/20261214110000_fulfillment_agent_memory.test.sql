-- Behaviour and isolation test for 20261214110000_fulfillment_agent_memory.
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the functions as each of them, and rolls back. Nothing
-- is kept. Any failed expectation raises 'FAILED: <what>'. A clean run ends by
-- raising 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0fa00000-0000-4000-8000-00000000000a', 'ZZ Memory Test A', 'https://zz-mema.invalid'),
  ('0fa00000-0000-4000-8000-00000000000b', 'ZZ Memory Test B', 'https://zz-memb.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0fa00000-0000-4000-8000-000000000001', 'mem-admin@test.invalid',   '{"role":"admin"}'),
  ('0fa00000-0000-4000-8000-000000000002', 'mem-fmm-a@test.invalid',   '{"role":"fmm"}'),
  ('0fa00000-0000-4000-8000-000000000003', 'mem-client@test.invalid',  '{"role":"client"}'),
  ('0fa00000-0000-4000-8000-000000000005', 'mem-agent-a@test.invalid', '{"role":"client"}'),
  ('0fa00000-0000-4000-8000-000000000006', 'mem-fmm-b@test.invalid',   '{"role":"fmm"}'),
  ('0fa00000-0000-4000-8000-000000000007', 'mem-agent-b@test.invalid', '{"role":"client"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0fa00000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0fa00000-0000-4000-8000-000000000002', '0fa00000-0000-4000-8000-000000000003');
UPDATE public.profiles SET associated_client_ids = ARRAY['0fa00000-0000-4000-8000-00000000000b'::uuid]
 WHERE id = '0fa00000-0000-4000-8000-000000000006';

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0fa00000-0000-4000-8000-000000000005', 'zz-mem-agent-a', 'Memory test agent A'),
  ('0fa00000-0000-4000-8000-000000000007', 'zz-mem-agent-b', 'Memory test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0fa00000-0000-4000-8000-000000000005', '0fa00000-0000-4000-8000-00000000000a'),
  ('0fa00000-0000-4000-8000-000000000007', '0fa00000-0000-4000-8000-00000000000b');

CREATE TEMP TABLE mem_results (n serial PRIMARY KEY, check_name text NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE mem_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
GRANT ALL ON mem_results, mem_out TO authenticated, anon;
GRANT USAGE ON SEQUENCE mem_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO mem_results (check_name) VALUES (label);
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
  INSERT INTO mem_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM mem_out WHERE k = _k $$;

--   A = '...00a'   B = '...00b'
--   admin 001, FMM for A 002, client user 003, agent A 005, FMM for B 006, agent B 007

SET LOCAL ROLE authenticated;

-- 1. Direct table access is closed --------------------------------------------------------------
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.agent_conversations') = '42501', 'an admin cannot read the conversations table directly');
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.agent_messages') = '42501', 'an admin cannot read the messages table directly');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.agent_feedback (kind, body, reason, proposed_by_kind) VALUES ('preference', 'direct insert attempt', 'testing', 'admin')$q$) = '42501',
  'nobody can insert feedback directly');

-- 2. Who may use agent memory -------------------------------------------------------------------
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_agent_conversations()$q$) = 'FORBIDDEN', 'a client user cannot list conversations');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_agent_feedback()$q$) = 'FORBIDDEN', 'a client user cannot list feedback');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_propose_agent_feedback('preference', 'Always use sentence case.', 'House style')$q$) = 'FORBIDDEN', 'a client user cannot propose feedback');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_agent_conversations()$q$) = '42501', 'a signed-out caller cannot call the functions');
RESET ROLE;
SET LOCAL ROLE authenticated;

-- 3. Conversations: ownership -------------------------------------------------------------------
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('c1', public.fulfillment_record_agent_conversation('zz-mem-session-0001', 'app', '  Blog   plan for A  '));
SELECT pg_temp.ok((pg_temp.got('c1') ->> 'created')::boolean AND pg_temp.got('c1') #>> '{conversation,title}' = 'Blog plan for A'
                  AND pg_temp.got('c1') #>> '{conversation,owner_user_id}' = '0fa00000-0000-4000-8000-000000000002',
  'an FMM who starts a conversation owns it; the title is tidied');
SELECT pg_temp.ok(public.fulfillment_agent_session_access('zz-mem-session-0001') = 'owner', 'the owner is told the session is theirs');
SELECT pg_temp.ok(public.fulfillment_agent_session_access('zz-mem-session-none') = 'unclaimed', 'an unknown session is unclaimed');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_agent_conversation('short')$q$) = 'INVALID_INPUT', 'a session key that is too short is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_agent_conversation('zz-mem-session-0009', 'app', 'x', '0fa00000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN',
  'an FMM cannot tag a conversation with a client they do not hold');

SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(public.fulfillment_agent_session_access('zz-mem-session-0001') = 'other', 'another FMM is told the session belongs to someone else');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_agent_conversation('zz-mem-session-0001', 'app', 'Mine now')$q$) = 'FORBIDDEN', 'another FMM cannot take the conversation over');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_get_agent_conversation('zz-mem-session-0001')$q$) = 'FORBIDDEN', 'another FMM cannot read it');
SELECT pg_temp.ok(public.fulfillment_list_agent_conversations() -> 'conversations' = '[]'::jsonb, 'another FMM does not see it in their list');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_agent_conversations('all')$q$) = 'FORBIDDEN', 'an FMM cannot list every conversation');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_append_agent_messages('zz-mem-session-0001', '[{"key":"m1","role":"user","content":"hello"}]')$q$) = 'FORBIDDEN',
  'an FMM cannot write messages');

-- 4. Messages: the agent records, in order, once --------------------------------------------------
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('a1', public.fulfillment_append_agent_messages('zz-mem-session-0001',
  '[{"key":"m1","role":"user","content":"What pages does the roofing client have about gutters?"},
    {"key":"m2","role":"assistant","content":"There are two gutter pages: installation and repair.","tool_refs":[{"tool":"list_website_pages"}]},
    {"key":"m3","role":"assistant","content":"   "}]'));
SELECT pg_temp.ok((pg_temp.got('a1') ->> 'appended')::int = 2 AND (pg_temp.got('a1') ->> 'skipped')::int = 1 AND (pg_temp.got('a1') ->> 'message_count')::int = 2,
  'an agent appends messages; an empty one is skipped');
SELECT pg_temp.keep('a2', public.fulfillment_append_agent_messages('zz-mem-session-0001',
  '[{"key":"m1","role":"user","content":"What pages does the roofing client have about gutters?"},
    {"key":"m4","role":"user","content":"Draft a zebra-striped downspout article outline."}]'));
SELECT pg_temp.ok((pg_temp.got('a2') ->> 'appended')::int = 1 AND (pg_temp.got('a2') ->> 'skipped')::int = 1 AND (pg_temp.got('a2') ->> 'message_count')::int = 3,
  'sending a message again adds nothing');
SELECT pg_temp.keep('g1', public.fulfillment_get_agent_conversation('zz-mem-session-0001'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('g1') -> 'messages') = 3
                  AND pg_temp.got('g1') #>> '{messages,0,seq}' = '1' AND pg_temp.got('g1') #>> '{messages,2,seq}' = '3'
                  AND pg_temp.got('g1') #>> '{messages,1,tool_refs,0,tool}' = 'list_website_pages'
                  AND pg_temp.got('g1') #>> '{conversation,owner_user_id}' = '0fa00000-0000-4000-8000-000000000002'
                  AND pg_temp.got('g1') #>> '{conversation,agent_user_id}' = '0fa00000-0000-4000-8000-000000000005',
  'the recording agent reads the messages back in order; the owner is unchanged');
SELECT pg_temp.ok(jsonb_array_length(public.fulfillment_get_agent_conversation('zz-mem-session-0001', 2) -> 'messages') = 1, 'messages can be read after a position');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_append_agent_messages('zz-mem-session-0001', '[{"key":"x","role":"robot","content":"hi"}]')$q$) = 'INVALID_INPUT', 'an unknown role is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_append_agent_messages('zz-mem-session-0001', '[]')$q$) = 'INVALID_INPUT', 'an empty batch is refused');
SELECT pg_temp.keep('s1', public.fulfillment_search_agent_messages('zebra downspout'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('s1') -> 'matches') = 1 AND pg_temp.got('s1') #>> '{matches,0,session_key}' = 'zz-mem-session-0001',
  'the recording agent finds a message by its words');

SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_append_agent_messages('zz-mem-session-0001', '[{"key":"z","role":"assistant","content":"intruding"}]')$q$) = 'FORBIDDEN',
  'a second agent cannot write into the conversation');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_get_agent_conversation('zz-mem-session-0001')$q$) = 'FORBIDDEN', 'a second agent cannot read it');
SELECT pg_temp.ok(public.fulfillment_search_agent_messages('zebra downspout') -> 'matches' = '[]'::jsonb, 'a second agent finds nothing in it');
SELECT pg_temp.ok(public.fulfillment_list_agent_conversations() -> 'conversations' = '[]'::jsonb, 'a second agent does not see it listed');

SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(jsonb_array_length(public.fulfillment_list_agent_conversations() -> 'conversations') = 1
                  AND jsonb_array_length(public.fulfillment_search_agent_messages('gutter pages') -> 'matches') >= 1,
  'the owner lists and searches their conversation');
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(jsonb_array_length(public.fulfillment_list_agent_conversations('all') -> 'conversations') >= 1
                  AND public.fulfillment_list_agent_conversations('mine') -> 'conversations' = '[]'::jsonb
                  AND jsonb_array_length(public.fulfillment_get_agent_conversation('zz-mem-session-0001') -> 'messages') = 3,
  'an admin can list and read every conversation; "mine" is only their own');
RESET ROLE;
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.agent_messages SET content = 'edited'$q$) = 'CONFLICT', 'messages cannot be edited, even by the database owner');
SET LOCAL ROLE authenticated;

-- 5. Feedback: an agent proposes, a person approves ---------------------------------------------
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('f1', public.fulfillment_propose_agent_feedback('correction', 'Never call the owner "the CEO" in blog copy for client A.', 'The owner asked for this on a call',
  '0fa00000-0000-4000-8000-00000000000a', 'zz-mem-session-0001'));
SELECT pg_temp.ok(pg_temp.got('f1') #>> '{feedback,state}' = 'proposed' AND (pg_temp.got('f1') ->> 'created')::boolean
                  AND pg_temp.got('f1') #>> '{feedback,proposed_by_kind}' = 'agent' AND pg_temp.got('f1') #>> '{feedback,decided_by}' IS NULL,
  'feedback from an agent is only proposed');
SELECT pg_temp.ok((public.fulfillment_propose_agent_feedback('correction', 'never call the owner  "the CEO" in blog copy for client A.', 'Same thing again',
  '0fa00000-0000-4000-8000-00000000000a') ->> 'created')::boolean = false, 'the same feedback is not stored twice');
SELECT pg_temp.keep('f2', public.fulfillment_propose_agent_feedback('preference', 'Use sentence case for every heading.', 'Agency style'));
SELECT pg_temp.ok(pg_temp.got('f2') #>> '{feedback,state}' = 'proposed' AND pg_temp.got('f2') #>> '{feedback,client_id}' IS NULL, 'an agent can propose agency-wide feedback');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_propose_agent_feedback('preference', 'Feedback for the other client.', 'testing', '0fa00000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN',
  'an agent cannot propose feedback for a client it is not assigned');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_agent_feedback(%L, 'approve')$q$, pg_temp.got('f1') #>> '{feedback,id}')) = 'FORBIDDEN',
  'an agent cannot approve feedback');
SELECT pg_temp.ok(public.fulfillment_list_agent_feedback('0fa00000-0000-4000-8000-00000000000a') -> 'feedback' = '[]'::jsonb, 'proposed feedback is not recalled as approved');
SELECT pg_temp.ok(jsonb_array_length(public.fulfillment_list_agent_feedback('0fa00000-0000-4000-8000-00000000000a', 'proposed') -> 'feedback') = 2, 'an agent sees its own proposals');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_agent_feedback(NULL, 'rejected')$q$) = 'FORBIDDEN', 'an agent cannot list rejected feedback');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_propose_agent_feedback('preference', 'short', 'ok ok')$q$) = 'INVALID_INPUT', 'feedback that is too short is refused');

SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(public.fulfillment_list_agent_feedback(NULL, 'proposed') -> 'feedback' = '[]'::jsonb, 'another agent does not see those proposals');

SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000006');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_agent_feedback(%L, 'approve')$q$, pg_temp.got('f1') #>> '{feedback,id}')) = 'FORBIDDEN',
  'an FMM for another client cannot approve it');
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_agent_feedback(%L, 'approve')$q$, pg_temp.got('f2') #>> '{feedback,id}')) = 'FORBIDDEN',
  'an FMM cannot approve agency-wide feedback');
SELECT pg_temp.keep('d1', public.fulfillment_decide_agent_feedback((pg_temp.got('f1') #>> '{feedback,id}')::uuid, 'approve', 'Confirmed with the owner'));
SELECT pg_temp.ok(pg_temp.got('d1') #>> '{feedback,state}' = 'approved' AND pg_temp.got('d1') #>> '{feedback,decided_by}' = '0fa00000-0000-4000-8000-000000000002',
  'the client''s FMM approves client feedback, in their own name');
SELECT pg_temp.ok(pg_temp.code(format($q$SELECT public.fulfillment_decide_agent_feedback(%L, 'approve')$q$, pg_temp.got('f1') #>> '{feedback,id}')) = 'CONFLICT', 'approved feedback cannot be approved again');
SELECT pg_temp.ok(public.fulfillment_propose_agent_feedback('preference', 'Client A prefers short paragraphs.', 'Said in the kickoff', '0fa00000-0000-4000-8000-00000000000a') #>> '{feedback,state}' = 'approved',
  'client feedback entered by that client''s FMM is approved at once');
SELECT pg_temp.ok(public.fulfillment_propose_agent_feedback('preference', 'Agency-wide idea from an FMM.', 'A suggestion') #>> '{feedback,state}' = 'proposed',
  'agency-wide feedback entered by an FMM still waits for an admin');

SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(public.fulfillment_decide_agent_feedback((pg_temp.got('f2') #>> '{feedback,id}')::uuid, 'approve') #>> '{feedback,state}' = 'approved', 'an admin approves agency-wide feedback');
SELECT pg_temp.ok(jsonb_array_length(public.fulfillment_list_agent_feedback(NULL, 'proposed', 50, true, true) -> 'feedback') >= 1, 'an admin can list proposals across every client');

-- 6. Recall and isolation -----------------------------------------------------------------------
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('l1', public.fulfillment_list_agent_feedback('0fa00000-0000-4000-8000-00000000000a'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('l1') -> 'feedback') = 3, 'agent A recalls client A feedback plus agency-wide feedback');
SELECT pg_temp.ok(jsonb_array_length(public.fulfillment_list_agent_feedback('0fa00000-0000-4000-8000-00000000000a', 'approved', 50, false) -> 'feedback') = 2, 'agency-wide feedback can be left out');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_agent_feedback('0fa00000-0000-4000-8000-00000000000b')$q$) = 'FORBIDDEN', 'agent A cannot recall client B feedback');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_list_agent_feedback(NULL, 'approved', 50, true, true)$q$) = 'FORBIDDEN', 'an agent cannot list feedback for every client');
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000007');
SELECT pg_temp.keep('l2', public.fulfillment_list_agent_feedback('0fa00000-0000-4000-8000-00000000000b'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('l2') -> 'feedback') = 1 AND pg_temp.got('l2') #>> '{feedback,0,client_id}' IS NULL,
  'agent B, working on client B, gets agency-wide feedback and none of client A''s');
SELECT pg_temp.ok(jsonb_array_length(public.fulfillment_list_agent_feedback() -> 'feedback') = 1, 'with no client named, only agency-wide feedback is returned');

-- 7. Retiring, and the audit log ----------------------------------------------------------------
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(public.fulfillment_decide_agent_feedback((pg_temp.got('f2') #>> '{feedback,id}')::uuid, 'retire', 'Superseded') #>> '{feedback,state}' = 'retired', 'an admin retires approved feedback');
SELECT pg_temp.act_as('0fa00000-0000-4000-8000-000000000007');
SELECT pg_temp.ok(public.fulfillment_list_agent_feedback() -> 'feedback' = '[]'::jsonb, 'retired feedback is no longer recalled');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) >= 3 FROM public.fulfillment_audit_log WHERE table_name = 'agent_feedback' AND record_id = (pg_temp.got('f2') #>> '{feedback,id}')::uuid)
                  AND (SELECT bool_or(actor_kind = 'agent') AND bool_or(actor_kind = 'admin') FROM public.fulfillment_audit_log WHERE table_name = 'agent_feedback' AND record_id = (pg_temp.got('f2') #>> '{feedback,id}')::uuid),
  'proposing, approving and retiring feedback are in the audit log with who did each');
DELETE FROM public.clients WHERE id = '0fa00000-0000-4000-8000-00000000000a';
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.agent_feedback WHERE body LIKE '%client A%' OR body LIKE 'Client A%')
                  AND (SELECT count(*) = 1 FROM public.agent_conversations WHERE session_key = 'zz-mem-session-0001'),
  'deleting a client deletes its feedback (it never becomes agency-wide) and keeps the conversation');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM mem_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
