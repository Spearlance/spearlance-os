-- Review in an isolated database before deployment. Requires agent_memory.
-- No backfill. A missing client ID on an old session is not agency access.
BEGIN;
CREATE SCHEMA eve_private;
REVOKE ALL ON SCHEMA eve_private FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.agent_conversations ADD COLUMN app_scope text
  CHECK (app_scope IS NULL OR (channel = 'app' AND app_scope IN ('client','agency')));

-- Pin a single orchestrator identity. No automatic fallback to test accounts.
CREATE FUNCTION eve_private.agent_key() RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 'spearlance-agent'::text $$;

-- Shared by the relay, list, history, feedback and append paths. Privileges on
-- this helper stay private. Never expose the internal agent UUID to the browser.
CREATE FUNCTION eve_private.context(_user_id uuid, _scope text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  actor uuid;
  client uuid;
  label text;
  modules text[] := '{}';
BEGIN
  IF _user_id IS NULL OR _scope IS NULL OR public.has_role(_user_id,'admin') IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  SELECT a.user_id INTO actor FROM public.fulfillment_agents a
  WHERE a.agent_key = eve_private.agent_key() AND a.status = 'active'
    AND a.revoked_at IS NULL AND a.role = 'maker';
  IF actor IS NULL THEN RETURN NULL; END IF;

  IF _scope <> 'agency' THEN
    IF _scope !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
    client := _scope::uuid;
    SELECT c.name INTO label FROM public.clients c
      JOIN public.fulfillment_agent_clients ac ON ac.client_id = c.id AND ac.agent_user_id = actor
     WHERE c.id = client AND c.status = 'active' AND c.access_locked IS FALSE
       AND public.has_client_access(_user_id,c.id);
    IF label IS NULL THEN RETURN NULL; END IF;
    SELECT array_agg(m.module_key ORDER BY m.module_key) INTO modules
    FROM public.client_fulfillment_modules m
    WHERE m.client_id = client AND public.has_fulfillment_module(client,m.module_key);
    IF coalesce(cardinality(modules),0) = 0 THEN RETURN NULL; END IF;
  END IF;
  RETURN jsonb_build_object('allowed',true,'actor',actor,'client_name',label,'modules',modules);
END $$;

-- A deleted client (foreign key SET NULL) stays inaccessible. No path converts
-- a client or historical conversation to agency mode.
CREATE FUNCTION eve_private.scope_of(c public.agent_conversations) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN c.channel = 'app' AND c.app_scope = 'client' THEN c.client_id::text
              WHEN c.channel = 'app' AND c.app_scope = 'agency' AND c.client_id IS NULL THEN 'agency' END;
$$;

-- Only the trusted relay can create a binding. Its caller gets _user_id from
-- getUser(), and _session_key from Eve's authenticated create response.
CREATE FUNCTION public.eve_check_scope(
  _user_id uuid, _scope text, _session_key text DEFAULT NULL, _claim boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  ctx jsonb := eve_private.context(_user_id,_scope);
  denied constant jsonb := '{"allowed":false}';
  actor uuid := (ctx->>'actor')::uuid;
BEGIN
  IF ctx IS NULL OR _claim IS NULL OR (_session_key IS NULL AND _claim)
     OR (_session_key IS NOT NULL AND _session_key !~ '^[A-Za-z0-9_-]{8,80}$') THEN
    RETURN denied;
  END IF;
  IF _claim THEN
    -- Serialize with legacy record calls, even before the row exists.
    PERFORM pg_advisory_xact_lock(hashtextextended(_session_key,0));
    INSERT INTO public.agent_conversations(session_key,channel,app_scope,owner_user_id,client_id,agent_user_id)
    VALUES (_session_key,'app',CASE WHEN _scope='agency' THEN 'agency' ELSE 'client' END,
            _user_id,nullif(_scope,'agency')::uuid,actor)
    ON CONFLICT (session_key) DO NOTHING;
    IF NOT FOUND THEN RETURN denied; END IF;
  ELSIF _session_key IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.agent_conversations c WHERE c.session_key = _session_key
      AND c.owner_user_id = _user_id AND c.agent_user_id = actor AND eve_private.scope_of(c) = _scope
  ) THEN RETURN denied;
  END IF;
  RETURN ctx - 'actor';
END $$;
REVOKE ALL ON FUNCTION public.eve_check_scope(uuid,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eve_check_scope(uuid,text,text,boolean) TO service_role;

-- Only Eve's authenticated relay can supply a current session. A new chat
-- gets a small recent sample. Explicit topics search the whole scoped index.
CREATE FUNCTION public.eve_recall_history(
  _user_id uuid, _scope text, _session_key text, _query text DEFAULT ''
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  terms tsquery;
BEGIN
  -- A null key is a valid scope preflight but never authorizes history.
  IF _session_key IS NULL OR _scope = 'agency' OR _query IS NULL OR length(_query) > 120
     OR public.eve_check_scope(_user_id,_scope,_session_key,false)->>'allowed' IS DISTINCT FROM 'true' THEN
    RETURN '{"allowed":false}'::jsonb;
  END IF;
  IF btrim(_query) <> '' THEN
    terms := plainto_tsquery('english',_query);
  END IF;
  RETURN (
    WITH prior AS (
      SELECT c.id,c.created_at
      FROM public.agent_conversations c JOIN public.agent_conversations live
        ON live.session_key = _session_key AND live.agent_user_id = c.agent_user_id
      WHERE c.owner_user_id = _user_id AND c.client_id = _scope::uuid
        AND c.channel = 'app' AND c.app_scope = 'client' AND c.id <> live.id
        AND c.last_message_at IS NOT NULL
      ORDER BY c.last_message_at DESC,c.created_at DESC,c.id
      LIMIT CASE WHEN terms IS NULL THEN 2 END
    ), excerpts AS (
      SELECT m.role,m.content,m.seq,m.created_at AS sent,c.created_at AS thread
      FROM prior c JOIN public.agent_messages m ON m.conversation_id = c.id
      WHERE m.role IN ('user','assistant') AND (terms IS NULL OR m.search @@ terms)
        AND m.content !~* '^\s*(\[(earlier discussion\]|approved |client scope\]|sensitive content omitted\]|used:|tool result:|tasks\])|<(recalled_memory|task_result)\M|Tasks\s+- A call that returns|Your connections have more tools)'
        -- Check the full text before excerpting, including older captures.
        AND m.content !~* '(\mBearer\s+\S+|\m(slos_|sk-)[a-z0-9_-]{10,}|PRIVATE KEY|\m(password|secret|api[_ -]?key|token|patient|date of birth|dob|medical record|lead name)\s*[:=]|[^ ]@[^ ]+\.[a-z]+|\m[0-9]{3}\)?[-. ]?[0-9]{3}[-. ]?[0-9]{4}\M)'
      ORDER BY m.created_at DESC,m.seq DESC,c.id LIMIT 4
    )
    SELECT jsonb_build_object('allowed',true,'messages',coalesce(jsonb_agg(jsonb_build_object(
      'role',role,'at',sent,'thread',thread,'seq',seq,
      'content',left(CASE WHEN terms IS NOT NULL AND length(content)>520 THEN
        ts_headline('english',content,terms,'StartSel="", StopSel="", MaxFragments=1, MaxWords=60, MinWords=15')
        ELSE content END,520)
    ) ORDER BY sent,thread,seq),'[]'::jsonb)) FROM excerpts
  );
END $$;
REVOKE ALL ON FUNCTION public.eve_recall_history(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eve_recall_history(uuid,text,text,text) TO service_role;

CREATE FUNCTION public.eve_list_my_sessions(_scope text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH access AS MATERIALIZED (SELECT eve_private.context(auth.uid(),_scope) AS ctx)
  SELECT jsonb_build_object('allowed',(SELECT ctx IS NOT NULL FROM access),
    'conversations',coalesce(jsonb_agg(to_jsonb(s)
    ORDER BY coalesce(s.last_message_at,s.created_at) DESC, s.session_key), '[]'::jsonb))
  FROM (
    -- Return the full index of this person's chats. Only read message bodies
    -- for the selected session, apart from a short title for untitled chats.
    SELECT c.session_key,coalesce(c.title,(
      SELECT left(m.content,60) FROM public.agent_messages m
      WHERE m.conversation_id = c.id AND m.role = 'user'
        AND m.content <> '[sensitive content omitted]'
        AND m.content NOT LIKE '[client scope]%' AND m.content NOT LIKE '[approved %'
      ORDER BY m.seq LIMIT 1
    )) AS title,c.last_message_at,c.created_at
    FROM public.agent_conversations c CROSS JOIN access a
    WHERE c.owner_user_id = auth.uid() AND c.agent_user_id = (a.ctx->>'actor')::uuid
      AND eve_private.scope_of(c) = _scope
  ) s;
$$;
REVOKE ALL ON FUNCTION public.eve_list_my_sessions(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eve_list_my_sessions(text) TO authenticated;

-- If the runtime no longer has a session, its owner can still open the saved
-- discussion. Recheck the account for every page. Never replay tool events,
-- approval controls or internal notes as conversation turns.
CREATE FUNCTION public.eve_saved_messages(_scope text, _session_key text, _before_seq integer DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH owned AS MATERIALIZED (
    SELECT c.id FROM public.agent_conversations c
    WHERE c.session_key = _session_key AND c.owner_user_id = auth.uid()
      AND eve_private.scope_of(c) = _scope
      AND c.agent_user_id = (eve_private.context(auth.uid(),_scope)->>'actor')::uuid
  ), recent AS MATERIALIZED (
    SELECT m.seq,m.role,m.content FROM public.agent_messages m JOIN owned c ON m.conversation_id = c.id
    WHERE (_before_seq IS NULL OR m.seq < _before_seq)
      AND m.role IN ('user','assistant')
      AND m.content NOT LIKE '[client scope]%' AND m.content NOT LIKE '[approved %'
      AND NOT (m.role = 'assistant' AND m.content LIKE '[used: %]')
    ORDER BY m.seq DESC LIMIT 26
  )
  SELECT jsonb_build_object('allowed',EXISTS(SELECT FROM owned),
    'has_more',(SELECT count(*) > 25 FROM recent),
    'messages',coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.seq),'[]'::jsonb))
  FROM (SELECT * FROM recent ORDER BY seq DESC LIMIT 25) page;
$$;
REVOKE ALL ON FUNCTION public.eve_saved_messages(text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eve_saved_messages(text,text,integer) TO authenticated;

-- Save the existing functions for rollback. Keep non-app channels intact.
ALTER FUNCTION public.fulfillment_record_agent_conversation(text,text,text,uuid,text,text) SET SCHEMA eve_private;
ALTER FUNCTION public.fulfillment_propose_agent_feedback(text,text,text,uuid,text) SET SCHEMA eve_private;
ALTER FUNCTION public.fulfillment_list_agent_conversations(text,integer) SET SCHEMA eve_private;
ALTER FUNCTION public.fulfillment_search_agent_messages(text,uuid,integer) SET SCHEMA eve_private;
ALTER FUNCTION public.fulfillment_agent_session_access(text) SET SCHEMA eve_private;
ALTER FUNCTION public.ff_agent_conversation_visible(public.agent_conversations,text) SET SCHEMA eve_private;

-- A shared agent credential may append to its own bound session. It is not
-- proof of a human's identity for reading their conversation history.
CREATE FUNCTION eve_private.bound(c public.agent_conversations) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(c.agent_user_id = (eve_private.context(c.owner_user_id,eve_private.scope_of(c))->>'actor')::uuid,false);
$$;
CREATE FUNCTION public.ff_agent_conversation_visible(_c public.agent_conversations, _kind text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(CASE WHEN _c.channel = 'app'
    THEN _kind = 'admin' AND _c.owner_user_id = auth.uid() AND eve_private.bound(_c)
    ELSE eve_private.ff_agent_conversation_visible(_c,_kind) END, false);
$$;
REVOKE ALL ON FUNCTION public.ff_agent_conversation_visible(public.agent_conversations,text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.fulfillment_agent_session_access(_session_key text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM public.agent_conversations c
    WHERE c.session_key = _session_key AND c.channel = 'app' AND c.owner_user_id = auth.uid()
      AND eve_private.bound(c)
  ) THEN 'owner' ELSE 'other' END;
$$;

-- fulfillment_append_agent_messages calls this routine before inserting any
-- rows. Never create an app session implicitly on a retry or a failed claim.
CREATE FUNCTION public.fulfillment_record_agent_conversation(
  _session_key text, _channel text DEFAULT NULL, _title text DEFAULT NULL, _client_id uuid DEFAULT NULL,
  _slack_channel_id text DEFAULT NULL, _slack_thread_ts text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  k text := public.ff_agent_memory_caller();
  c public.agent_conversations;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(btrim(_session_key),0));
  SELECT * INTO c FROM public.agent_conversations WHERE session_key = btrim(_session_key) FOR UPDATE;
  IF c.channel = 'app' THEN
    IF k = 'agent' AND auth.uid() = c.agent_user_id AND eve_private.bound(c)
       AND _channel IS NULL AND _title IS NULL AND _client_id IS NULL
       AND _slack_channel_id IS NULL AND _slack_thread_ts IS NULL THEN
      RETURN jsonb_build_object('conversation',public.ff_agent_conversation_json(c),'created',false);
    END IF;
    PERFORM public.ff_fail('FORBIDDEN','Session recording requires a current binding.');
  END IF;
  IF btrim(_channel) = 'app' OR (c.id IS NULL AND nullif(btrim(_channel),'') IS NULL) THEN
    PERFORM public.ff_fail('FORBIDDEN','Only the app relay can bind a new session.');
  END IF;
  RETURN eve_private.fulfillment_record_agent_conversation(
    _session_key,_channel,_title,_client_id,_slack_channel_id,_slack_thread_ts);
END $$;

-- App history uses the scoped owner list above. Explicit client search and
-- exact-key reads still work for the human owner through the visibility helper.
CREATE FUNCTION public.fulfillment_list_agent_conversations(_scope text DEFAULT 'mine',_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('conversations',coalesce(jsonb_agg(item ORDER BY pos),'[]'::jsonb))
  FROM jsonb_array_elements(eve_private.fulfillment_list_agent_conversations(_scope,200)->'conversations')
       WITH ORDINALITY AS x(item,pos)
  WHERE item->>'channel' <> 'app' AND pos <= least(greatest(coalesce(_limit,50),1),200);
$$;

CREATE FUNCTION public.fulfillment_search_agent_messages(_query text,_client_id uuid DEFAULT NULL,_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _client_id IS NOT NULL THEN
    RETURN eve_private.fulfillment_search_agent_messages(_query,_client_id,_limit);
  END IF;
  RETURN (
    SELECT jsonb_build_object('matches',coalesce(jsonb_agg(item ORDER BY pos),'[]'::jsonb))
    FROM jsonb_array_elements(eve_private.fulfillment_search_agent_messages(_query,NULL,_limit)->'matches')
      WITH ORDINALITY AS x(item,pos)
    JOIN public.agent_conversations c ON c.session_key = (item->>'session_key') AND c.channel <> 'app'
  );
END $$;

-- Check the supplied session before deduplication, even when the text already
-- exists or the proposed correction attempts to omit the client ID.
CREATE FUNCTION public.fulfillment_propose_agent_feedback(
  _kind text,_text text,_reason text,_client_id uuid DEFAULT NULL,_session_key text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  k text := public.ff_agent_memory_caller();
  c public.agent_conversations;
BEGIN
  IF _session_key IS NOT NULL THEN
    SELECT * INTO c FROM public.agent_conversations WHERE session_key = _session_key;
    IF c.id IS NULL OR c.client_id IS DISTINCT FROM _client_id OR (
      CASE WHEN c.channel = 'app' AND k = 'agent'
        THEN c.agent_user_id = auth.uid() AND eve_private.bound(c)
        ELSE public.ff_agent_conversation_visible(c,k) END
    ) IS NOT TRUE THEN
      PERFORM public.ff_fail('FORBIDDEN','The feedback does not match this session.');
    END IF;
  ELSIF k = 'agent' THEN
    PERFORM public.ff_fail('FORBIDDEN','An agent must supply the feedback session.');
  END IF;
  RETURN eve_private.fulfillment_propose_agent_feedback(_kind,_text,_reason,_client_id,_session_key);
END $$;

-- Bind an app moderation click to the selected scope, including its source
-- conversation when present. The separate staff moderation API retains its
-- existing role checks and state transition rules.
CREATE FUNCTION public.eve_decide_feedback(_scope text,_feedback_id uuid,_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  f public.agent_feedback;
BEGIN
  IF eve_private.context(auth.uid(),_scope) IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN','Cannot moderate feedback in this account.');
  END IF;
  SELECT * INTO f FROM public.agent_feedback WHERE id = _feedback_id FOR UPDATE;
  IF f.id IS NULL OR f.client_id IS DISTINCT FROM nullif(_scope,'agency')::uuid OR
    (f.conversation_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.agent_conversations c WHERE c.id = f.conversation_id
        AND c.owner_user_id = auth.uid() AND eve_private.scope_of(c) = _scope AND eve_private.bound(c)
    )) THEN
    PERFORM public.ff_fail('FORBIDDEN','Cannot moderate feedback in this account.');
  END IF;
  RETURN public.fulfillment_decide_agent_feedback(_feedback_id,_decision);
END $$;
REVOKE ALL ON FUNCTION public.eve_decide_feedback(text,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eve_decide_feedback(text,uuid,text) TO authenticated;

-- Old generic RPCs must not be reachable through the private schema.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA eve_private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fulfillment_record_agent_conversation(text,text,text,uuid,text,text),
  public.fulfillment_propose_agent_feedback(text,text,text,uuid,text),
  public.fulfillment_list_agent_conversations(text,integer),
  public.fulfillment_search_agent_messages(text,uuid,integer),
  public.fulfillment_agent_session_access(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_agent_conversation(text,text,text,uuid,text,text),
  public.fulfillment_propose_agent_feedback(text,text,text,uuid,text),
  public.fulfillment_list_agent_conversations(text,integer),
  public.fulfillment_search_agent_messages(text,uuid,integer),
  public.fulfillment_agent_session_access(text) TO authenticated;

-- RLS checks membership on each side of a widget edit. Freeze the relationship
-- itself even if both clients are accessible. Normal archive/title edits and
-- account deletion cascades remain unchanged.
CREATE FUNCTION eve_private.reject_widget_move() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Widget history cannot move between accounts.' USING ERRCODE = '23514';
END $$;
REVOKE ALL ON FUNCTION eve_private.reject_widget_move() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER eve_fixed_widget_owner BEFORE UPDATE ON public.chat_conversations
  FOR EACH ROW WHEN (OLD.client_id IS DISTINCT FROM NEW.client_id OR OLD.user_id IS DISTINCT FROM NEW.user_id)
  EXECUTE FUNCTION eve_private.reject_widget_move();
CREATE TRIGGER eve_fixed_widget_conversation BEFORE UPDATE ON public.chat_messages
  FOR EACH ROW WHEN (OLD.conversation_id IS DISTINCT FROM NEW.conversation_id)
  EXECUTE FUNCTION eve_private.reject_widget_move();
COMMIT;
