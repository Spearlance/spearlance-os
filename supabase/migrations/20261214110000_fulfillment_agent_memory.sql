-- Agent memory: conversations, messages and feedback (gaps G3 and G4 in
-- docs/fulfillment/SPEARLANCE-AGENT-EVE.md). Approved by Garrett on 2026-12-11.
--
-- Three tables:
--   agent_conversations  one row per agent session (the eve session id is the key)
--   agent_messages       what was said, in order; append-only; searchable
--   agent_feedback       corrections, approved examples, rejected approaches and
--                        preferences. An agent proposes; only a person approves.
--
-- Rules:
--   * No table is readable or writable directly. Everything goes through the
--     functions below, which check the caller (admin, FMM or an active agent).
--   * A conversation belongs to the person who started it. An FMM sees only
--     their own; an admin sees all; an agent sees the ones it recorded.
--   * Feedback applies agency-wide (client_id NULL) or to one client. Client
--     feedback is only returned to a caller who can access that client, so one
--     client's feedback never reaches work for another.
--   * An agent can never approve feedback. Agency-wide feedback needs an admin;
--     an FMM can decide feedback for a client they hold.
--   * Changes to feedback are written to the Fulfillment audit log.
--
-- Depends on: fulfillment_caller_kind, can_access_fulfillment, ff_fail,
-- ff_require_person, fulfillment_audit, update_updated_at_column.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agent_conversations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_key       text NOT NULL UNIQUE CHECK (length(session_key) BETWEEN 8 AND 200),
  channel           text NOT NULL DEFAULT 'app' CHECK (channel IN ('app', 'slack', 'terminal', 'other')),
  title             text CHECK (title IS NULL OR length(title) <= 200),
  client_id         uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  owner_user_id     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  agent_user_id     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  slack_channel_id  text CHECK (slack_channel_id IS NULL OR length(slack_channel_id) <= 64),
  slack_thread_ts   text CHECK (slack_thread_ts IS NULL OR length(slack_thread_ts) <= 64),
  message_count     integer NOT NULL DEFAULT 0,
  last_message_at   timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_conversations_owner_idx ON public.agent_conversations (owner_user_id, last_message_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS agent_conversations_agent_idx ON public.agent_conversations (agent_user_id, last_message_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS agent_conversations_client_idx ON public.agent_conversations (client_id) WHERE client_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.agent_messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES public.agent_conversations(id) ON DELETE CASCADE,
  seq              integer NOT NULL,
  message_key      text NOT NULL CHECK (length(message_key) BETWEEN 1 AND 200),
  role             text NOT NULL CHECK (role IN ('user', 'assistant', 'tool', 'system')),
  content          text NOT NULL CHECK (length(content) <= 60000),
  tool_refs        jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  search           tsvector GENERATED ALWAYS AS (to_tsvector('english', left(content, 20000))) STORED,
  UNIQUE (conversation_id, message_key),
  UNIQUE (conversation_id, seq)
);
CREATE INDEX IF NOT EXISTS agent_messages_search_idx ON public.agent_messages USING gin (search);

CREATE TABLE IF NOT EXISTS public.agent_feedback (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('correction', 'approved_example', 'rejected_approach', 'preference')),
  body              text NOT NULL CHECK (length(body) BETWEEN 10 AND 4000),
  reason            text NOT NULL CHECK (length(reason) BETWEEN 5 AND 1000),
  state             text NOT NULL DEFAULT 'proposed' CHECK (state IN ('proposed', 'approved', 'rejected', 'retired')),
  proposed_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  proposed_by_kind  text NOT NULL CHECK (proposed_by_kind IN ('admin', 'fmm', 'agent')),
  conversation_id   uuid REFERENCES public.agent_conversations(id) ON DELETE SET NULL,
  decided_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at        timestamptz,
  decision_note     text CHECK (decision_note IS NULL OR length(decision_note) <= 1000),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  -- Approved feedback always names the person who approved it.
  CHECK (state <> 'approved' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS agent_feedback_recall_idx ON public.agent_feedback (state, client_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agent_conversations', 'agent_feedback'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
  DROP TRIGGER IF EXISTS agent_feedback_audit ON public.agent_feedback;
  CREATE TRIGGER agent_feedback_audit AFTER INSERT OR UPDATE OR DELETE ON public.agent_feedback
    FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();
END $$;

-- Messages are a record: they are never edited.
CREATE OR REPLACE FUNCTION public.ff_agent_messages_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'FF|CONFLICT|Agent messages cannot be changed.' USING ERRCODE = 'P0001';
END $$;
REVOKE ALL ON FUNCTION public.ff_agent_messages_append_only() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS agent_messages_append_only ON public.agent_messages;
CREATE TRIGGER agent_messages_append_only BEFORE UPDATE ON public.agent_messages
  FOR EACH ROW EXECUTE FUNCTION public.ff_agent_messages_append_only();

-- No direct access for anyone but the service role. The functions below are the only door.
ALTER TABLE public.agent_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_conversations, public.agent_messages, public.agent_feedback FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers (not callable from outside)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ff_agent_memory_caller()
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE v_kind text := public.fulfillment_caller_kind();
BEGIN
  IF v_kind IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Agent memory is for the Spearlance team and its agents.');
  END IF;
  RETURN v_kind;
END $$;
REVOKE ALL ON FUNCTION public.ff_agent_memory_caller() FROM PUBLIC, anon, authenticated;

-- Can the caller read this conversation?
CREATE OR REPLACE FUNCTION public.ff_agent_conversation_visible(_c public.agent_conversations, _kind text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
  SELECT CASE _kind
    WHEN 'admin' THEN true
    WHEN 'fmm'   THEN _c.owner_user_id = auth.uid()
    WHEN 'agent' THEN _c.agent_user_id = auth.uid()
                      AND (_c.client_id IS NULL OR public.can_access_fulfillment(auth.uid(), _c.client_id))
    ELSE false
  END;
$$;
REVOKE ALL ON FUNCTION public.ff_agent_conversation_visible(public.agent_conversations, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ff_agent_conversation_json(_c public.agent_conversations)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', _c.id, 'session_key', _c.session_key, 'channel', _c.channel, 'title', _c.title,
    'client_id', _c.client_id, 'owner_user_id', _c.owner_user_id, 'agent_user_id', _c.agent_user_id,
    'message_count', _c.message_count, 'last_message_at', _c.last_message_at,
    'created_at', _c.created_at, 'updated_at', _c.updated_at);
$$;
REVOKE ALL ON FUNCTION public.ff_agent_conversation_json(public.agent_conversations) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ff_agent_feedback_json(_f public.agent_feedback)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', _f.id, 'client_id', _f.client_id, 'kind', _f.kind, 'text', _f.body, 'reason', _f.reason,
    'state', _f.state, 'proposed_by', _f.proposed_by, 'proposed_by_kind', _f.proposed_by_kind,
    'decided_by', _f.decided_by, 'decided_at', _f.decided_at, 'decision_note', _f.decision_note,
    'created_at', _f.created_at, 'updated_at', _f.updated_at);
$$;
REVOKE ALL ON FUNCTION public.ff_agent_feedback_json(public.agent_feedback) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Conversations
-- ---------------------------------------------------------------------------

-- Creates the conversation for a session, or updates its title, client or Slack
-- thread. A person who calls this for a conversation nobody owns becomes its
-- owner. An agent that calls it becomes its recorder. Ownership never moves.
CREATE OR REPLACE FUNCTION public.fulfillment_record_agent_conversation(
  _session_key text, _channel text DEFAULT NULL, _title text DEFAULT NULL, _client_id uuid DEFAULT NULL,
  _slack_channel_id text DEFAULT NULL, _slack_thread_ts text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_agent_memory_caller();
  v_key text := btrim(COALESCE(_session_key, ''));
  v_channel text := NULLIF(btrim(_channel), '');
  v_title text := NULLIF(left(btrim(regexp_replace(COALESCE(_title, ''), '\s+', ' ', 'g')), 200), '');
  c public.agent_conversations;
  v_created boolean := false;
BEGIN
  IF length(v_key) NOT BETWEEN 8 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A session key is 8 to 200 characters.');
  END IF;
  IF v_channel IS NOT NULL AND v_channel NOT IN ('app', 'slack', 'terminal', 'other') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Channel is app, slack, terminal or other.');
  END IF;
  IF _client_id IS NOT NULL AND NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;

  INSERT INTO public.agent_conversations (session_key, channel, title, client_id, owner_user_id, agent_user_id, slack_channel_id, slack_thread_ts)
  VALUES (v_key, COALESCE(v_channel, 'app'), v_title, _client_id,
          CASE WHEN v_kind IN ('admin', 'fmm') THEN auth.uid() END,
          CASE WHEN v_kind = 'agent' THEN auth.uid() END,
          NULLIF(btrim(_slack_channel_id), ''), NULLIF(btrim(_slack_thread_ts), ''))
  ON CONFLICT (session_key) DO NOTHING
  RETURNING * INTO c;

  IF c.id IS NOT NULL THEN
    v_created := true;
  ELSE
    SELECT * INTO c FROM public.agent_conversations WHERE session_key = v_key FOR UPDATE;
    IF v_kind = 'agent' AND c.agent_user_id IS NOT NULL AND c.agent_user_id <> auth.uid() THEN
      PERFORM public.ff_fail('FORBIDDEN', 'Another agent records this conversation.');
    END IF;
    IF v_kind = 'fmm' AND c.owner_user_id IS NOT NULL AND c.owner_user_id <> auth.uid() THEN
      PERFORM public.ff_fail('FORBIDDEN', 'This conversation belongs to someone else.');
    END IF;
    UPDATE public.agent_conversations SET
      owner_user_id    = CASE WHEN owner_user_id IS NULL AND v_kind IN ('admin', 'fmm') THEN auth.uid() ELSE owner_user_id END,
      agent_user_id    = CASE WHEN agent_user_id IS NULL AND v_kind = 'agent' THEN auth.uid() ELSE agent_user_id END,
      channel          = COALESCE(v_channel, channel),
      title            = COALESCE(title, v_title),
      client_id        = COALESCE(_client_id, client_id),
      slack_channel_id = COALESCE(NULLIF(btrim(_slack_channel_id), ''), slack_channel_id),
      slack_thread_ts  = COALESCE(NULLIF(btrim(_slack_thread_ts), ''), slack_thread_ts)
    WHERE id = c.id
    RETURNING * INTO c;
  END IF;
  RETURN jsonb_build_object('conversation', public.ff_agent_conversation_json(c), 'created', v_created);
END $$;

-- Adds messages to a conversation, in order. Each message carries a key that is
-- unique inside the conversation, so sending the same batch twice adds nothing.
-- _messages: [{ "key": "...", "role": "user|assistant|tool|system", "content": "...", "tool_refs": [...] }]
CREATE OR REPLACE FUNCTION public.fulfillment_append_agent_messages(_session_key text, _messages jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_agent_memory_caller();
  c public.agent_conversations;
  m jsonb;
  v_seq integer;
  v_added integer := 0;
  v_skipped integer := 0;
  v_rows integer;
  v_content text;
BEGIN
  IF v_kind = 'fmm' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only an agent or an admin can record messages.');
  END IF;
  IF _messages IS NULL OR jsonb_typeof(_messages) <> 'array' OR jsonb_array_length(_messages) NOT BETWEEN 1 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Send 1 to 200 messages.');
  END IF;
  PERFORM public.fulfillment_record_agent_conversation(_session_key);
  SELECT * INTO c FROM public.agent_conversations WHERE session_key = btrim(_session_key) FOR UPDATE;
  IF v_kind = 'agent' AND c.agent_user_id IS DISTINCT FROM auth.uid() THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Another agent records this conversation.');
  END IF;
  SELECT COALESCE(max(seq), 0) INTO v_seq FROM public.agent_messages WHERE conversation_id = c.id;

  FOR m IN SELECT * FROM jsonb_array_elements(_messages) LOOP
    v_content := COALESCE(m ->> 'content', '');
    IF COALESCE(m ->> 'role', '') NOT IN ('user', 'assistant', 'tool', 'system')
       OR length(COALESCE(m ->> 'key', '')) NOT BETWEEN 1 AND 200 THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Each message needs a key (1 to 200 characters) and a role of user, assistant, tool or system.');
    END IF;
    IF btrim(v_content) = '' THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;
    INSERT INTO public.agent_messages (conversation_id, seq, message_key, role, content, tool_refs)
    VALUES (c.id, v_seq + 1, m ->> 'key', m ->> 'role', left(v_content, 60000),
            CASE WHEN jsonb_typeof(m -> 'tool_refs') = 'array' AND pg_column_size(m -> 'tool_refs') <= 16000 THEN m -> 'tool_refs' ELSE '[]'::jsonb END)
    ON CONFLICT (conversation_id, message_key) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows > 0 THEN
      v_seq := v_seq + 1;
      v_added := v_added + 1;
    ELSE
      v_skipped := v_skipped + 1;
    END IF;
  END LOOP;

  IF v_added > 0 THEN
    UPDATE public.agent_conversations SET message_count = message_count + v_added, last_message_at = now() WHERE id = c.id
    RETURNING * INTO c;
  END IF;
  RETURN jsonb_build_object('session_key', c.session_key, 'appended', v_added, 'skipped', v_skipped, 'message_count', c.message_count);
END $$;

-- _scope: 'mine' (a person's own, or the ones an agent recorded) or 'all' (admins only).
CREATE OR REPLACE FUNCTION public.fulfillment_list_agent_conversations(_scope text DEFAULT 'mine', _limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_agent_memory_caller();
  v_scope text := COALESCE(NULLIF(btrim(_scope), ''), 'mine');
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 50), 1), 200);
  v_out jsonb;
BEGIN
  IF v_scope NOT IN ('mine', 'all') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Scope is mine or all.');
  END IF;
  IF v_scope = 'all' AND v_kind <> 'admin' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only an admin can list every conversation.');
  END IF;
  SELECT COALESCE(jsonb_agg(public.ff_agent_conversation_json(x.conv) ORDER BY x.sort_at DESC), '[]'::jsonb) INTO v_out
  FROM (
    SELECT c AS conv, COALESCE(c.last_message_at, c.created_at) AS sort_at
      FROM public.agent_conversations c
     WHERE CASE
             WHEN v_scope = 'all' THEN true
             WHEN v_kind = 'agent' THEN public.ff_agent_conversation_visible(c, v_kind)
             ELSE c.owner_user_id = auth.uid()
           END
     ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
     LIMIT v_limit
  ) x;
  RETURN jsonb_build_object('conversations', v_out);
END $$;

-- One conversation and its messages after _after_seq, oldest first.
CREATE OR REPLACE FUNCTION public.fulfillment_get_agent_conversation(_session_key text, _after_seq integer DEFAULT 0, _limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_agent_memory_caller();
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 100), 1), 200);
  c public.agent_conversations;
  v_msgs jsonb;
BEGIN
  SELECT * INTO c FROM public.agent_conversations WHERE session_key = btrim(COALESCE(_session_key, ''));
  -- The same answer whether the conversation is missing or belongs to someone else.
  IF c.id IS NULL OR NOT public.ff_agent_conversation_visible(c, v_kind) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'There is no such conversation, or it is not yours.');
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('seq', m.seq, 'role', m.role, 'content', m.content, 'tool_refs', m.tool_refs, 'created_at', m.created_at) ORDER BY m.seq), '[]'::jsonb)
    INTO v_msgs
  FROM (SELECT * FROM public.agent_messages WHERE conversation_id = c.id AND seq > COALESCE(_after_seq, 0) ORDER BY seq LIMIT v_limit) m;
  RETURN jsonb_build_object('conversation', public.ff_agent_conversation_json(c), 'messages', v_msgs);
END $$;

-- Whether the caller may use a session: 'owner', 'unclaimed' (no row, or no
-- owner yet) or 'other'. The chat relay asks this before passing a request on.
CREATE OR REPLACE FUNCTION public.fulfillment_agent_session_access(_session_key text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_agent_memory_caller();
  c public.agent_conversations;
BEGIN
  SELECT * INTO c FROM public.agent_conversations WHERE session_key = btrim(COALESCE(_session_key, ''));
  IF c.id IS NULL OR c.owner_user_id IS NULL THEN RETURN 'unclaimed'; END IF;
  IF c.owner_user_id = auth.uid() THEN RETURN 'owner'; END IF;
  RETURN 'other';
END $$;

-- Full-text search over the messages of conversations the caller can read.
CREATE OR REPLACE FUNCTION public.fulfillment_search_agent_messages(_query text, _client_id uuid DEFAULT NULL, _limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_agent_memory_caller();
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 20), 1), 50);
  v_q tsquery;
  v_out jsonb;
BEGIN
  IF length(btrim(COALESCE(_query, ''))) NOT BETWEEN 2 AND 300 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A search is 2 to 300 characters.');
  END IF;
  IF _client_id IS NOT NULL AND NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  v_q := websearch_to_tsquery('english', btrim(_query));
  SELECT COALESCE(jsonb_agg(to_jsonb(r) - 'rank' ORDER BY r.rank DESC, r.created_at DESC), '[]'::jsonb) INTO v_out
  FROM (
    SELECT c.session_key, c.title, c.client_id, m.seq, m.role, m.created_at,
           left(m.content, 1200) AS excerpt, ts_rank(m.search, v_q) AS rank
      FROM public.agent_messages m
      JOIN public.agent_conversations c ON c.id = m.conversation_id
     WHERE m.search @@ v_q
       AND (_client_id IS NULL OR c.client_id = _client_id)
       AND public.ff_agent_conversation_visible(c, v_kind)
     ORDER BY ts_rank(m.search, v_q) DESC, m.created_at DESC
     LIMIT v_limit
  ) r;
  RETURN jsonb_build_object('matches', v_out);
END $$;

-- ---------------------------------------------------------------------------
-- Feedback
-- ---------------------------------------------------------------------------

-- Records feedback. From an agent it is always 'proposed'. From a person who is
-- allowed to approve it (an admin, or an FMM for a client they hold) it is
-- approved at once in their name. The same text for the same client is not stored twice.
CREATE OR REPLACE FUNCTION public.fulfillment_propose_agent_feedback(
  _kind text, _text text, _reason text, _client_id uuid DEFAULT NULL, _session_key text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_agent_memory_caller();
  v_body text := btrim(COALESCE(_text, ''));
  v_reason text := btrim(COALESCE(_reason, ''));
  v_can_approve boolean;
  v_conv uuid;
  f public.agent_feedback;
BEGIN
  IF COALESCE(_kind, '') NOT IN ('correction', 'approved_example', 'rejected_approach', 'preference') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Kind is correction, approved_example, rejected_approach or preference.');
  END IF;
  IF length(v_body) NOT BETWEEN 10 AND 4000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Feedback is 10 to 4,000 characters.');
  END IF;
  IF length(v_reason) NOT BETWEEN 5 AND 1000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give the reason in 5 to 1,000 characters.');
  END IF;
  IF _client_id IS NOT NULL AND NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  v_can_approve := v_kind = 'admin' OR (v_kind = 'fmm' AND _client_id IS NOT NULL);

  SELECT * INTO f FROM public.agent_feedback
   WHERE client_id IS NOT DISTINCT FROM _client_id AND state IN ('proposed', 'approved')
     AND lower(regexp_replace(body, '\s+', ' ', 'g')) = lower(regexp_replace(v_body, '\s+', ' ', 'g'))
   ORDER BY created_at LIMIT 1;
  IF f.id IS NOT NULL THEN
    RETURN jsonb_build_object('feedback', public.ff_agent_feedback_json(f), 'created', false);
  END IF;

  IF _session_key IS NOT NULL THEN
    SELECT id INTO v_conv FROM public.agent_conversations WHERE session_key = btrim(_session_key);
  END IF;
  INSERT INTO public.agent_feedback (client_id, kind, body, reason, state, proposed_by, proposed_by_kind, conversation_id, decided_by, decided_at)
  VALUES (_client_id, _kind, v_body, v_reason, CASE WHEN v_can_approve THEN 'approved' ELSE 'proposed' END,
          auth.uid(), v_kind, v_conv,
          CASE WHEN v_can_approve THEN auth.uid() END, CASE WHEN v_can_approve THEN now() END)
  RETURNING * INTO f;
  RETURN jsonb_build_object('feedback', public.ff_agent_feedback_json(f), 'created', true);
END $$;

-- A person approves, rejects or retires feedback. Never an agent.
-- proposed -> approved | rejected; approved -> retired.
CREATE OR REPLACE FUNCTION public.fulfillment_decide_agent_feedback(_feedback_id uuid, _decision text, _note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text;
  f public.agent_feedback;
  v_next text;
BEGIN
  PERFORM public.ff_require_person('decide agent feedback');
  v_kind := public.fulfillment_caller_kind();
  IF COALESCE(_decision, '') NOT IN ('approve', 'reject', 'retire') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Decision is approve, reject or retire.');
  END IF;
  SELECT * INTO f FROM public.agent_feedback WHERE id = _feedback_id FOR UPDATE;
  IF f.id IS NULL
     OR (v_kind = 'fmm' AND (f.client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), f.client_id))) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'There is no such feedback, or it is not yours to decide. Agency-wide feedback needs an admin.');
  END IF;
  v_next := CASE
    WHEN f.state = 'proposed' AND _decision = 'approve' THEN 'approved'
    WHEN f.state = 'proposed' AND _decision = 'reject'  THEN 'rejected'
    WHEN f.state = 'approved' AND _decision = 'retire'  THEN 'retired'
  END;
  IF v_next IS NULL THEN
    PERFORM public.ff_fail('CONFLICT', 'This feedback is ' || f.state || '; that decision does not apply to it.');
  END IF;
  UPDATE public.agent_feedback
     SET state = v_next, decided_by = auth.uid(), decided_at = now(),
         decision_note = NULLIF(left(btrim(COALESCE(_note, '')), 1000), '')
   WHERE id = f.id
  RETURNING * INTO f;
  RETURN jsonb_build_object('feedback', public.ff_agent_feedback_json(f));
END $$;

-- Lists feedback, newest first.
--   _client_id NULL  -> agency-wide feedback only (or every client's too, for an admin who sets _all_clients)
--   _client_id given -> that client's feedback, plus agency-wide unless _include_agency is false
-- An agent sees approved feedback, and its own proposals when it asks for 'proposed'.
CREATE OR REPLACE FUNCTION public.fulfillment_list_agent_feedback(
  _client_id uuid DEFAULT NULL, _state text DEFAULT 'approved', _limit integer DEFAULT 50,
  _include_agency boolean DEFAULT true, _all_clients boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_agent_memory_caller();
  v_state text := COALESCE(NULLIF(btrim(_state), ''), 'approved');
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 50), 1), 200);
  v_out jsonb;
BEGIN
  IF v_state NOT IN ('proposed', 'approved', 'rejected', 'retired') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'State is proposed, approved, rejected or retired.');
  END IF;
  IF v_kind = 'agent' AND v_state NOT IN ('approved', 'proposed') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'An agent can list approved feedback and its own proposals.');
  END IF;
  IF COALESCE(_all_clients, false) AND v_kind <> 'admin' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only an admin can list feedback for every client.');
  END IF;
  IF _client_id IS NOT NULL AND NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  SELECT COALESCE(jsonb_agg(public.ff_agent_feedback_json(x) ORDER BY x.created_at DESC), '[]'::jsonb) INTO v_out
  FROM (
    SELECT f.* FROM public.agent_feedback f
     WHERE f.state = v_state
       AND (
         COALESCE(_all_clients, false)
         OR (f.client_id IS NULL AND (_client_id IS NULL OR COALESCE(_include_agency, true)))
         OR (f.client_id IS NOT NULL AND f.client_id = _client_id)
       )
       AND (v_kind <> 'agent' OR v_state = 'approved' OR f.proposed_by = auth.uid())
     ORDER BY f.created_at DESC
     LIMIT v_limit
  ) x;
  RETURN jsonb_build_object('feedback', v_out);
END $$;

-- ---------------------------------------------------------------------------
-- Grants: signed-in callers may call the functions; each one checks who is calling.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fulfillment_record_agent_conversation(text, text, text, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_append_agent_messages(text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_list_agent_conversations(text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_get_agent_conversation(text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_agent_session_access(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_search_agent_messages(text, uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_propose_agent_feedback(text, text, text, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_decide_agent_feedback(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_list_agent_feedback(uuid, text, integer, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_agent_conversation(text, text, text, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_append_agent_messages(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_agent_conversations(text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_get_agent_conversation(text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_agent_session_access(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_search_agent_messages(text, uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_propose_agent_feedback(text, text, text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_decide_agent_feedback(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_agent_feedback(uuid, text, integer, boolean, boolean) TO authenticated;
