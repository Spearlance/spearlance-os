-- Behaviour and isolation test for 20261217100000_fulfillment_app_write.
--
-- Self-contained: creates synthetic clients, people, an agent and records INSIDE
-- a transaction, writes as each of them, and rolls back. Nothing is kept. Any
-- failed expectation raises 'FAILED: <what>'. A clean run ends by raising
-- 'TEST RESULT: all N checks passed; rolled back'.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0fd00000-0000-4000-8000-00000000000a', 'ZZ App Write Test A', 'https://zz-awa.invalid'),
  ('0fd00000-0000-4000-8000-00000000000b', 'ZZ App Write Test B', 'https://zz-awb.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0fd00000-0000-4000-8000-000000000001', 'aw-admin@test.invalid',   '{"role":"admin"}'),
  ('0fd00000-0000-4000-8000-000000000002', 'aw-fmm-a@test.invalid',   '{"role":"fmm"}'),
  ('0fd00000-0000-4000-8000-000000000003', 'aw-client@test.invalid',  '{"role":"client"}'),
  ('0fd00000-0000-4000-8000-000000000005', 'aw-agent-a@test.invalid', '{"role":"client"}');

UPDATE public.profiles SET associated_client_ids = ARRAY['0fd00000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0fd00000-0000-4000-8000-000000000002', '0fd00000-0000-4000-8000-000000000003');

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0fd00000-0000-4000-8000-000000000005', 'zz-aw-agent-a', 'App write test agent A');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0fd00000-0000-4000-8000-000000000005', '0fd00000-0000-4000-8000-00000000000a');

INSERT INTO public.blog_posts (id, client_id, title, slug, status) VALUES
  ('0fd0a000-0000-4000-8000-000000000001', '0fd00000-0000-4000-8000-00000000000a', 'ZZ draft', 'zz-draft', 'draft'),
  ('0fd0a000-0000-4000-8000-000000000002', '0fd00000-0000-4000-8000-00000000000a', 'ZZ live', 'zz-live', 'published'),
  ('0fd0b000-0000-4000-8000-000000000001', '0fd00000-0000-4000-8000-00000000000b', 'ZZ B draft', 'zz-b-draft', 'draft');
INSERT INTO public.tickets (id, client_id, title, requester_user_id) VALUES
  ('0fd0a000-0000-4000-8000-000000000011', '0fd00000-0000-4000-8000-00000000000a', 'ZZ ticket A', '0fd00000-0000-4000-8000-000000000003'),
  ('0fd0b000-0000-4000-8000-000000000011', '0fd00000-0000-4000-8000-00000000000b', 'ZZ ticket B', '0fd00000-0000-4000-8000-000000000003');
INSERT INTO public.social_media_posts (id, client_id, topic_category, status) VALUES
  ('0fd0a000-0000-4000-8000-000000000021', '0fd00000-0000-4000-8000-00000000000a', 'tips', 'scheduled');
INSERT INTO public.leads (id, client_id, name, email) VALUES
  ('0fd0a000-0000-4000-8000-000000000031', '0fd00000-0000-4000-8000-00000000000a', 'ZZ Lead', 'zz-lead@test.invalid');
DELETE FROM public.notifications WHERE client_id IN ('0fd00000-0000-4000-8000-00000000000a', '0fd00000-0000-4000-8000-00000000000b');

CREATE TEMP TABLE aw_results (n serial PRIMARY KEY, check_name text NOT NULL) ON COMMIT DROP;
GRANT ALL ON aw_results TO authenticated, anon;
GRANT USAGE ON SEQUENCE aw_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO aw_results (check_name) VALUES (label);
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

--   A = '...00a'   B = '...00b'   admin 001, FMM for A 002, client user 003, agent A 005

SET LOCAL ROLE authenticated;

-- 1. Who may write
SELECT pg_temp.act_as('0fd00000-0000-4000-8000-000000000003');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('marketing_ideas', '0fd00000-0000-4000-8000-00000000000a', '{"title":"x","content":{}}'::jsonb, NULL, NULL)$q$) = 'FORBIDDEN', 'a client user cannot write');
SELECT pg_temp.act_as('0fd00000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('marketing_ideas', '0fd00000-0000-4000-8000-00000000000b', '{"title":"x","content":{}}'::jsonb, NULL, NULL)$q$) = 'FORBIDDEN', 'an agent cannot write for a client it does not hold');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.ff_app_write_rules()$q$) = '42501', 'the rules function is not callable directly');

-- 2. Drafts
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"title":"ZZ new post","slug":"zz-new-post","content":"<p>Body</p>","focus_keyword":"roof repair"}'::jsonb, NULL, NULL)$q$) = 'OK', 'the agent creates a blog draft');
RESET ROLE;
SELECT pg_temp.ok((SELECT status = 'draft' AND created_by = '0fd00000-0000-4000-8000-000000000005' AND client_id = '0fd00000-0000-4000-8000-00000000000a' FROM public.blog_posts WHERE slug = 'zz-new-post'), 'the new post is a draft, owned by the client, created by the agent');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"title":"t"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'a new post without a slug is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"title":"t","slug":"s","status":"published"}'::jsonb, NULL, NULL)$q$) = 'APPROVAL_REQUIRED', 'a post cannot be created as published');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"status":"scheduled"}'::jsonb, '0fd0a000-0000-4000-8000-000000000001', NULL)$q$) = 'APPROVAL_REQUIRED', 'a draft cannot be set to scheduled');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"scheduled_for":"2027-01-01T00:00:00Z"}'::jsonb, '0fd0a000-0000-4000-8000-000000000001', NULL)$q$) = 'INVALID_INPUT', 'the schedule time is not a settable field');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"duda_publish_url":"https://x.invalid","client_id":"0fd00000-0000-4000-8000-00000000000b"}'::jsonb, '0fd0a000-0000-4000-8000-000000000001', NULL)$q$) = 'INVALID_INPUT', 'publish links and the client cannot be set');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"title":"ZZ draft edited"}'::jsonb, '0fd0a000-0000-4000-8000-000000000001', NULL)$q$) = 'OK', 'the agent edits a draft');
RESET ROLE;
SELECT pg_temp.ok((SELECT title = 'ZZ draft edited' AND slug = 'zz-draft' FROM public.blog_posts WHERE id = '0fd0a000-0000-4000-8000-000000000001'), 'only the given field changed');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"title":"hijack"}'::jsonb, '0fd0a000-0000-4000-8000-000000000002', NULL)$q$) = 'APPROVAL_REQUIRED', 'a published post cannot be edited');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_posts', '0fd00000-0000-4000-8000-00000000000a', '{"title":"hijack"}'::jsonb, '0fd0b000-0000-4000-8000-000000000001', NULL)$q$) = 'INVALID_INPUT', 'a post of client B cannot be edited under client A');
RESET ROLE;
SELECT pg_temp.ok((SELECT title = 'ZZ B draft' FROM public.blog_posts WHERE id = '0fd0b000-0000-4000-8000-000000000001'), 'client B''s post is unchanged');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('blog_topics', '0fd00000-0000-4000-8000-00000000000a', '{"topic_title":"ZZ topic","status":"scheduled"}'::jsonb, NULL, NULL)$q$) = 'APPROVAL_REQUIRED', 'a topic cannot be created as scheduled');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('social_posts', '0fd00000-0000-4000-8000-00000000000a', '{"topic_category":"tips","caption_text":"Hello","status":"pending_approval"}'::jsonb, NULL, NULL)$q$) = 'OK', 'a social post can be put up for approval');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('social_posts', '0fd00000-0000-4000-8000-00000000000a', '{"topic_category":"tips","status":"scheduled"}'::jsonb, NULL, NULL)$q$) = 'APPROVAL_REQUIRED', 'a social post cannot be scheduled');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('social_posts', '0fd00000-0000-4000-8000-00000000000a', '{"caption_text":"changed"}'::jsonb, '0fd0a000-0000-4000-8000-000000000021', NULL)$q$) = 'APPROVAL_REQUIRED', 'a scheduled social post cannot be edited');

-- 3. Tickets: internal notes only, and the client is not notified
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('ticket_messages', '0fd00000-0000-4000-8000-00000000000a', '{"body_richtext":"Draft reply for a person to send."}'::jsonb, NULL, '0fd0a000-0000-4000-8000-000000000011')$q$) = 'OK', 'the agent adds a note to a ticket');
RESET ROLE;
SELECT pg_temp.ok((SELECT bool_and(is_internal_note) AND count(*) = 1 FROM public.ticket_messages WHERE ticket_id = '0fd0a000-0000-4000-8000-000000000011'), 'the note is internal');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('ticket_messages', '0fd00000-0000-4000-8000-00000000000a', '{"body_richtext":"x","is_internal_note":false}'::jsonb, NULL, '0fd0a000-0000-4000-8000-000000000011')$q$) = 'INVALID_INPUT', 'a note cannot be made visible to the client');
RESET ROLE;
SELECT pg_temp.ok((SELECT first_response_at IS NULL FROM public.tickets WHERE id = '0fd0a000-0000-4000-8000-000000000011'), 'the ticket is not marked as answered');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('ticket_messages', '0fd00000-0000-4000-8000-00000000000a', '{"body_richtext":"x"}'::jsonb, NULL, '0fd0b000-0000-4000-8000-000000000011')$q$) = 'INVALID_INPUT', 'a note cannot be added to a ticket of client B');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('ticket_messages', '0fd00000-0000-4000-8000-00000000000a', '{"body_richtext":"x"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'a note needs its ticket');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('tickets', '0fd00000-0000-4000-8000-00000000000a', '{"status":"resolved"}'::jsonb, '0fd0a000-0000-4000-8000-000000000011', NULL)$q$) = 'INVALID_INPUT', 'a ticket status cannot be changed here');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('tickets', '0fd00000-0000-4000-8000-00000000000a', '{"priority":"high"}'::jsonb, '0fd0a000-0000-4000-8000-000000000011', NULL)$q$) = 'OK', 'a ticket priority can be changed');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('tickets', '0fd00000-0000-4000-8000-00000000000a', '{"title":"new ticket"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'tickets cannot be created here');

-- 4. Other areas
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('leads', '0fd00000-0000-4000-8000-00000000000a', '{"status":"contacted","next_action":"Call back Tuesday"}'::jsonb, '0fd0a000-0000-4000-8000-000000000031', NULL)$q$) = 'OK', 'a lead is updated');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('leads', '0fd00000-0000-4000-8000-00000000000a', '{"email":"other@test.invalid"}'::jsonb, '0fd0a000-0000-4000-8000-000000000031', NULL)$q$) = 'INVALID_INPUT', 'a lead''s contact details cannot be changed');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('leads', '0fd00000-0000-4000-8000-00000000000a', '{"status":"bogus"}'::jsonb, '0fd0a000-0000-4000-8000-000000000031', NULL)$q$) = 'APPROVAL_REQUIRED', 'an unknown status is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('meetings', '0fd00000-0000-4000-8000-00000000000a', '{"date_time":"2026-12-01T15:00:00Z","summary":"Kickoff","decisions":["Go"],"next_steps":["Send plan"]}'::jsonb, NULL, NULL)$q$) = 'OK', 'a meeting record is created');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('meetings', '0fd00000-0000-4000-8000-00000000000a', '{"date_time":"not a date","summary":"x"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'a value of the wrong type is refused cleanly');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('quarterly_goals', '0fd00000-0000-4000-8000-00000000000a', '{"quarter":9,"year":2027,"goal_text":"x"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'a value the table rejects is refused cleanly');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('brand_voice', '0fd00000-0000-4000-8000-00000000000a', '{"tone":"Plain and direct"}'::jsonb, NULL, NULL)$q$) = 'OK', 'brand voice is created when there is none');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('brand_voice', '0fd00000-0000-4000-8000-00000000000a', '{"words_to_avoid":"synergy"}'::jsonb, NULL, NULL)$q$) = 'OK', 'brand voice is edited when it exists');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) = 1 AND min(tone) = 'Plain and direct' AND min(words_to_avoid) = 'synergy' FROM public.client_brand_voice WHERE client_id = '0fd00000-0000-4000-8000-00000000000a'), 'there is still one brand voice row, with both values');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('website_builds', '0fd00000-0000-4000-8000-00000000000a', '{"name":"ZZ build","status":"launched"}'::jsonb, NULL, NULL)$q$) = 'APPROVAL_REQUIRED', 'a build cannot be marked launched');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('tasks', '0fd00000-0000-4000-8000-00000000000a', '{"title":"x"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'the old task board cannot be written');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('marketing_tools', '0fd00000-0000-4000-8000-00000000000a', '{"name":"x"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'tool logins cannot be written');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('profiles', '0fd00000-0000-4000-8000-00000000000a', '{"role":"admin"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'accounts cannot be written');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_write_app_record('sop_articles', '0fd00000-0000-4000-8000-00000000000a', '{"title":"x"}'::jsonb, NULL, NULL)$q$) = 'INVALID_INPUT', 'the knowledge base cannot be written');

-- 5. Audit and notifications
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_audit_log WHERE client_id = '0fd00000-0000-4000-8000-00000000000a' AND actor_id = '0fd00000-0000-4000-8000-000000000005' AND actor_kind = 'agent') = 9, 'each of the nine successful writes is in the audit log, and no refused one is');
SELECT pg_temp.ok((SELECT before ->> 'title' = 'ZZ draft' AND after ->> 'title' = 'ZZ draft edited' FROM public.fulfillment_audit_log WHERE record_id = '0fd0a000-0000-4000-8000-000000000001' AND action = 'UPDATE'), 'the audit entry holds before and after');
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.notifications WHERE user_id = '0fd00000-0000-4000-8000-000000000003' AND client_id = '0fd00000-0000-4000-8000-00000000000a'), 'the client user received no notification from any of it');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM aw_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
