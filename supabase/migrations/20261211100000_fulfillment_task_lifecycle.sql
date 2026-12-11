-- Fulfillment Phase 5: the rest of the task lifecycle.
--
-- ClickUp stays the task system. SpearlanceOS keeps the link, what was agreed,
-- the evidence, and a copy of comments so the work history can be read in one
-- place. Everything still leaves through the outbox.
--
-- New: edit a task, assign it, comment on it, read its history, and read back
-- status, assignees and comments from ClickUp.
--
-- Changes to existing objects (nothing removed):
--   * fulfillment_task_refs: four added columns (due_date, assignee_ids,
--     revision, clickup_synced_at).
--   * fulfillment_outbox: added column payload; the kind check now also allows
--     update_task, set_assignees and add_comment.
--   * fulfillment_outbox_claim and fulfillment_outbox_settle replaced with the
--     same signatures (claim also returns the comment to send; settle also
--     records a comment's ClickUp id).
--
-- Rollback: supabase/migrations/down/20261211100000_fulfillment_task_lifecycle.down.sql

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.fulfillment_task_refs
  ADD COLUMN IF NOT EXISTS due_date          date,
  ADD COLUMN IF NOT EXISTS assignee_ids      text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS revision          integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS clickup_synced_at timestamptz;

ALTER TABLE public.fulfillment_outbox
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.fulfillment_outbox DROP CONSTRAINT IF EXISTS fulfillment_outbox_kind;
ALTER TABLE public.fulfillment_outbox ADD CONSTRAINT fulfillment_outbox_kind
  CHECK (kind IN ('create_task', 'close_task', 'update_task', 'set_assignees', 'add_comment'));

-- ---------------------------------------------------------------------------
-- 2. Who a task can be assigned to: a short list of ClickUp members kept by an
--    admin. No email addresses are stored.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clickup_members (
  clickup_user_id  text PRIMARY KEY,
  display_name     text NOT NULL,
  is_active        boolean NOT NULL DEFAULT true,
  user_id          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clickup_members_id_format CHECK (clickup_user_id ~ '^[0-9]{1,20}$'),
  CONSTRAINT clickup_members_name CHECK (length(btrim(display_name)) BETWEEN 1 AND 120)
);
DROP TRIGGER IF EXISTS update_clickup_members_updated_at ON public.clickup_members;
CREATE TRIGGER update_clickup_members_updated_at
  BEFORE UPDATE ON public.clickup_members
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL ON public.clickup_members FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.clickup_members TO authenticated;
ALTER TABLE public.clickup_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Fulfillment callers can read ClickUp members" ON public.clickup_members;
CREATE POLICY "Fulfillment callers can read ClickUp members" ON public.clickup_members FOR SELECT TO authenticated
  USING (public.fulfillment_caller_kind() IS NOT NULL);
DROP POLICY IF EXISTS "Admins can add ClickUp members" ON public.clickup_members;
CREATE POLICY "Admins can add ClickUp members" ON public.clickup_members FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Admins can change ClickUp members" ON public.clickup_members;
CREATE POLICY "Admins can change ClickUp members" ON public.clickup_members FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- ---------------------------------------------------------------------------
-- 3. Comments. Append-only. Written here and sent to ClickUp, or read back
--    from ClickUp (origin = 'clickup').
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_task_comments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  task_ref_id         uuid NOT NULL,
  body                text NOT NULL,
  origin              text NOT NULL DEFAULT 'spearlanceos',
  author_id           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_kind         text NOT NULL,
  author_label        text,
  idempotency_key     text,
  clickup_comment_id  text UNIQUE,
  sync_state          text NOT NULL DEFAULT 'pending',
  commented_at        timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fulfillment_task_comments_tenant_key UNIQUE (client_id, id),
  CONSTRAINT fulfillment_task_comments_idempotency UNIQUE (client_id, idempotency_key),
  CONSTRAINT fulfillment_task_comments_task_fk FOREIGN KEY (client_id, task_ref_id)
    REFERENCES public.fulfillment_task_refs (client_id, id) ON DELETE CASCADE,
  CONSTRAINT fulfillment_task_comments_body CHECK (length(btrim(body)) BETWEEN 1 AND 5000),
  CONSTRAINT fulfillment_task_comments_origin CHECK (origin IN ('spearlanceos', 'clickup')),
  CONSTRAINT fulfillment_task_comments_author_kind CHECK (author_kind IN ('admin', 'fmm', 'agent', 'clickup')),
  CONSTRAINT fulfillment_task_comments_sync CHECK (sync_state IN ('pending', 'confirmed', 'dead', 'from_clickup')),
  CONSTRAINT fulfillment_task_comments_origin_shape CHECK (
    (origin = 'clickup' AND sync_state = 'from_clickup' AND clickup_comment_id IS NOT NULL AND author_kind = 'clickup')
    OR (origin = 'spearlanceos' AND sync_state <> 'from_clickup' AND author_kind <> 'clickup' AND idempotency_key IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_fulfillment_task_comments_task ON public.fulfillment_task_comments (client_id, task_ref_id, commented_at);

REVOKE ALL ON public.fulfillment_task_comments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fulfillment_task_comments TO authenticated;
ALTER TABLE public.fulfillment_task_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Fulfillment staff can read task comments" ON public.fulfillment_task_comments;
CREATE POLICY "Fulfillment staff can read task comments" ON public.fulfillment_task_comments FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));

-- ---------------------------------------------------------------------------
-- 4. Typed writes
-- ---------------------------------------------------------------------------
-- Edit a task's text or due date. Finished or cancelled tasks cannot be edited.
CREATE OR REPLACE FUNCTION public.fulfillment_update_task(
  _task_ref_id uuid, _title text DEFAULT NULL, _description text DEFAULT NULL, _acceptance_criteria text DEFAULT NULL,
  _due_date date DEFAULT NULL, _clear_due_date boolean DEFAULT false, _expected_revision integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs; n public.fulfillment_task_refs;
BEGIN
  t := public.ff_task_for_caller(_task_ref_id, true);
  IF t.work_state IN ('complete', 'cancelled') THEN
    PERFORM public.ff_fail('CONFLICT', 'A finished or cancelled task cannot be edited.');
  END IF;
  IF _expected_revision IS NOT NULL AND _expected_revision <> t.revision THEN
    PERFORM public.ff_fail('CONFLICT', 'The task changed since you read it. Read it again and retry.');
  END IF;
  IF (_title IS NOT NULL AND length(btrim(_title)) NOT BETWEEN 1 AND 300)
     OR (_acceptance_criteria IS NOT NULL AND length(btrim(_acceptance_criteria)) NOT BETWEEN 1 AND 4000)
     OR (_description IS NOT NULL AND length(_description) > 8000) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Title, acceptance criteria or description is empty or too long.');
  END IF;
  IF _due_date IS NOT NULL AND _clear_due_date THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give a due date or clear it, not both.');
  END IF;

  UPDATE public.fulfillment_task_refs r
     SET title = COALESCE(btrim(_title), r.title),
         description = COALESCE(_description, r.description),
         acceptance_criteria = COALESCE(btrim(_acceptance_criteria), r.acceptance_criteria),
         due_date = CASE WHEN _clear_due_date THEN NULL ELSE COALESCE(_due_date, r.due_date) END
   WHERE r.id = t.id
   RETURNING * INTO n;

  IF n.title = t.title AND n.description IS NOT DISTINCT FROM t.description
     AND n.acceptance_criteria = t.acceptance_criteria AND n.due_date IS NOT DISTINCT FROM t.due_date THEN
    RETURN jsonb_build_object('task', to_jsonb(n), 'changed', false);
  END IF;

  UPDATE public.fulfillment_task_refs SET revision = revision + 1 WHERE id = t.id RETURNING * INTO n;
  INSERT INTO public.fulfillment_outbox (client_id, task_ref_id, kind, idempotency_key, payload)
  VALUES (n.client_id, n.id, 'update_task', 'update:' || n.id::text || ':' || n.revision::text, jsonb_build_object('revision', n.revision));
  RETURN jsonb_build_object('task', to_jsonb(n), 'changed', true);
END $$;

-- Set who the task is assigned to. Every id must be an active listed member.
CREATE OR REPLACE FUNCTION public.fulfillment_assign_task(_task_ref_id uuid, _assignee_ids text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs; n public.fulfillment_task_refs; v_ids text[];
BEGIN
  t := public.ff_task_for_caller(_task_ref_id, true);
  IF t.work_state IN ('complete', 'cancelled') THEN
    PERFORM public.ff_fail('CONFLICT', 'A finished or cancelled task cannot be reassigned.');
  END IF;
  SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), '{}') INTO v_ids FROM unnest(COALESCE(_assignee_ids, '{}')) AS x;
  IF cardinality(v_ids) > 10 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'At most ten assignees.');
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_ids) AS x
              WHERE NOT EXISTS (SELECT 1 FROM public.clickup_members m WHERE m.clickup_user_id = x AND m.is_active)) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Every assignee must be an active member in the ClickUp member list.');
  END IF;
  IF v_ids = t.assignee_ids THEN
    RETURN jsonb_build_object('task', to_jsonb(t), 'changed', false);
  END IF;
  UPDATE public.fulfillment_task_refs SET assignee_ids = v_ids, revision = revision + 1 WHERE id = t.id RETURNING * INTO n;
  INSERT INTO public.fulfillment_outbox (client_id, task_ref_id, kind, idempotency_key, payload)
  VALUES (n.client_id, n.id, 'set_assignees', 'assign:' || n.id::text || ':' || n.revision::text, jsonb_build_object('revision', n.revision));
  RETURN jsonb_build_object('task', to_jsonb(n), 'changed', true);
END $$;

-- Add a comment. The same idempotency key returns the same comment.
CREATE OR REPLACE FUNCTION public.fulfillment_add_task_comment(_task_ref_id uuid, _body text, _idempotency_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  t public.fulfillment_task_refs;
  c public.fulfillment_task_comments;
  v_kind text := public.fulfillment_caller_kind();
  v_label text;
BEGIN
  t := public.ff_task_for_caller(_task_ref_id, true);
  IF _body IS NULL OR length(btrim(_body)) NOT BETWEEN 1 AND 5000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A comment has 1 to 5000 characters.');
  END IF;
  IF _idempotency_key IS NULL OR length(btrim(_idempotency_key)) NOT BETWEEN 8 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'idempotency_key must have 8 to 200 characters.');
  END IF;
  SELECT * INTO c FROM public.fulfillment_task_comments WHERE client_id = t.client_id AND idempotency_key = _idempotency_key;
  IF c.id IS NOT NULL THEN
    IF c.task_ref_id <> t.id THEN
      PERFORM public.ff_fail('CONFLICT', 'That idempotency_key was used for a comment on another task.');
    END IF;
    RETURN jsonb_build_object('comment', to_jsonb(c), 'duplicate', true);
  END IF;
  IF v_kind = 'agent' THEN
    SELECT a.label INTO v_label FROM public.fulfillment_agents a WHERE a.user_id = auth.uid();
  ELSE
    v_label := CASE v_kind WHEN 'admin' THEN 'Admin' ELSE 'Account manager' END;
  END IF;
  INSERT INTO public.fulfillment_task_comments (client_id, task_ref_id, body, origin, author_id, author_kind, author_label, idempotency_key)
  VALUES (t.client_id, t.id, btrim(_body), 'spearlanceos', auth.uid(), v_kind, v_label, _idempotency_key)
  RETURNING * INTO c;
  INSERT INTO public.fulfillment_outbox (client_id, task_ref_id, kind, idempotency_key, payload)
  VALUES (t.client_id, t.id, 'add_comment', 'comment:' || c.id::text, jsonb_build_object('comment_id', c.id));
  RETURN jsonb_build_object('comment', to_jsonb(c), 'duplicate', false);
END $$;

-- ---------------------------------------------------------------------------
-- 5. History of one task, oldest first, from everything SpearlanceOS holds.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fulfillment_task_history(_task_ref_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs; v_events jsonb;
BEGIN
  t := public.ff_task_for_caller(_task_ref_id, false);

  WITH actor AS (
    SELECT a.user_id, 'agent'::text AS kind, a.label FROM public.fulfillment_agents a
  ), ev AS (
    -- Created, and every later change to the task record (from the audit log).
    SELECT l.created_at AS at,
           CASE WHEN l.action = 'INSERT' THEN 'task_created' ELSE 'task_changed' END AS event,
           l.actor_id,
           CASE WHEN l.action = 'INSERT'
                THEN jsonb_build_object('title', l.after ->> 'title', 'module_key', l.after ->> 'module_key', 'risk_level', l.after ->> 'risk_level')
                ELSE (SELECT COALESCE(jsonb_object_agg(k.key, jsonb_build_object('from', l.before -> k.key, 'to', k.value)), '{}'::jsonb)
                        FROM jsonb_each(l.after) AS k
                       WHERE k.key IN ('title', 'description', 'acceptance_criteria', 'due_date', 'assignee_ids', 'work_state', 'sync_state',
                                       'cached_status', 'clickup_task_id', 'completed_at')
                         AND k.value IS DISTINCT FROM (l.before -> k.key))
           END AS detail
      FROM public.fulfillment_audit_log l
     WHERE l.table_name = 'fulfillment_task_refs' AND l.record_id = t.id AND l.action IN ('INSERT', 'UPDATE')
    UNION ALL
    SELECT c.commented_at, 'comment', c.author_id,
           jsonb_build_object('comment_id', c.id, 'origin', c.origin, 'author_kind', c.author_kind, 'author_label', c.author_label,
                              'body', c.body, 'sync_state', c.sync_state)
      FROM public.fulfillment_task_comments c WHERE c.task_ref_id = t.id
    UNION ALL
    SELECT r.created_at, 'execution_recorded', r.actor_id,
           jsonb_build_object('receipt_id', r.id, 'run_id', r.run_id, 'result', r.result, 'summary', r.summary, 'actor_kind', r.actor_kind)
      FROM public.execution_receipts r WHERE r.task_ref_id = t.id
    UNION ALL
    SELECT q.created_at, 'qa_requested', q.requested_by, jsonb_build_object('qa_request_id', q.id, 'receipt_id', q.receipt_id)
      FROM public.fulfillment_qa_requests q WHERE q.task_ref_id = t.id
    UNION ALL
    SELECT q.decided_at, CASE q.state WHEN 'passed' THEN 'qa_passed' ELSE 'qa_failed' END, q.verifier_id,
           jsonb_build_object('qa_request_id', q.id, 'notes', q.result_notes)
      FROM public.fulfillment_qa_requests q WHERE q.task_ref_id = t.id AND q.state IN ('passed', 'failed') AND q.decided_at IS NOT NULL
    UNION ALL
    SELECT a.created_at, 'approval_requested', a.requested_by,
           jsonb_build_object('approval_id', a.id, 'action_scope', a.action_scope, 'target', a.target, 'expires_at', a.expires_at)
      FROM public.approval_records a WHERE a.task_ref_id = t.id
    UNION ALL
    SELECT a.decided_at, CASE a.state WHEN 'approved' THEN 'approval_given' ELSE 'approval_refused' END, a.decided_by,
           jsonb_build_object('approval_id', a.id, 'action_scope', a.action_scope, 'reason', a.reason)
      FROM public.approval_records a WHERE a.task_ref_id = t.id AND a.state IN ('approved', 'rejected') AND a.decided_at IS NOT NULL
    UNION ALL
    SELECT o.updated_at, 'clickup_sync', NULL::uuid,
           jsonb_build_object('kind', o.kind, 'state', o.state, 'attempts', o.attempts, 'last_error', o.last_error)
      FROM public.fulfillment_outbox o WHERE o.task_ref_id = t.id AND o.state IN ('confirmed', 'dead')
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'at', ev.at, 'event', ev.event, 'actor_id', ev.actor_id,
           'actor_kind', CASE WHEN ev.actor_id IS NULL THEN 'system'
                              WHEN actor.user_id IS NOT NULL THEN 'agent'
                              WHEN public.has_role(ev.actor_id, 'admin'::public.app_role) THEN 'admin'
                              WHEN public.has_role(ev.actor_id, 'fmm'::public.app_role) THEN 'fmm'
                              ELSE 'other' END,
           'actor_label', actor.label,
           'detail', ev.detail) ORDER BY ev.at, ev.event), '[]'::jsonb)
    INTO v_events
    FROM ev LEFT JOIN actor ON actor.user_id = ev.actor_id
   WHERE ev.event <> 'task_changed' OR ev.detail <> '{}'::jsonb;

  RETURN jsonb_build_object('task_id', t.id, 'clickup_synced_at', t.clickup_synced_at, 'events', v_events);
END $$;

-- ---------------------------------------------------------------------------
-- 6. Worker functions (service role only)
-- ---------------------------------------------------------------------------
-- Same signature as before. The task json now also carries the comment to send.
CREATE OR REPLACE FUNCTION public.fulfillment_outbox_claim(_limit integer DEFAULT 10)
RETURNS TABLE (outbox_id uuid, kind text, state text, attempts integer, task jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT o.id FROM public.fulfillment_outbox o
    WHERE o.state IN ('pending', 'reconciling') AND o.next_attempt_at <= now()
      AND (o.locked_at IS NULL OR o.locked_at < now() - interval '5 minutes')
    ORDER BY o.next_attempt_at, o.created_at
    LIMIT LEAST(GREATEST(_limit, 1), 50)
    FOR UPDATE SKIP LOCKED
  ), locked AS (
    UPDATE public.fulfillment_outbox o SET locked_at = now() FROM due WHERE o.id = due.id
    RETURNING o.id, o.kind, o.state, o.attempts, o.task_ref_id, o.payload, o.created_at
  )
  SELECT l.id, l.kind, l.state, l.attempts,
         to_jsonb(t) || jsonb_build_object(
           'outbox_payload', l.payload,
           'outbox_created_at', l.created_at,
           'comment', (SELECT jsonb_build_object('id', c.id, 'body', c.body, 'author_label', c.author_label, 'author_kind', c.author_kind,
                                                 'clickup_comment_id', c.clickup_comment_id)
                         FROM public.fulfillment_task_comments c
                        WHERE l.kind = 'add_comment' AND c.id = (l.payload ->> 'comment_id')::uuid))
  FROM locked l JOIN public.fulfillment_task_refs t ON t.id = l.task_ref_id
  ORDER BY l.created_at;
END $$;

-- Same signature as before. For add_comment, _clickup_task_id carries the
-- ClickUp comment id.
CREATE OR REPLACE FUNCTION public.fulfillment_outbox_settle(
  _outbox_id uuid, _outcome text, _clickup_task_id text DEFAULT NULL, _clickup_task_url text DEFAULT NULL,
  _error text DEFAULT NULL, _retry_after_seconds integer DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE o public.fulfillment_outbox; v_state text; v_wait integer;
BEGIN
  SELECT * INTO o FROM public.fulfillment_outbox WHERE id = _outbox_id FOR UPDATE;
  IF o.id IS NULL OR o.state IN ('confirmed', 'dead') THEN
    RETURN COALESCE(o.state, 'missing');
  END IF;
  IF _outcome = 'confirmed' THEN
    IF o.kind = 'create_task' THEN
      IF _clickup_task_id IS NULL THEN RAISE EXCEPTION 'confirmed create needs a task id'; END IF;
      UPDATE public.fulfillment_task_refs
         SET sync_state = 'confirmed', clickup_task_id = _clickup_task_id, clickup_task_url = _clickup_task_url
       WHERE id = o.task_ref_id;
    ELSIF o.kind = 'add_comment' THEN
      IF _clickup_task_id IS NULL THEN RAISE EXCEPTION 'confirmed comment needs a comment id'; END IF;
      UPDATE public.fulfillment_task_comments SET sync_state = 'confirmed', clickup_comment_id = _clickup_task_id
       WHERE id = (o.payload ->> 'comment_id')::uuid;
    END IF;
    v_state := 'confirmed';
    UPDATE public.fulfillment_outbox SET state = v_state, attempts = attempts + 1, last_error = NULL, locked_at = NULL WHERE id = o.id;
  ELSIF _outcome = 'blocked' THEN
    -- Nothing was sent (for example ClickUp is not configured). No attempt is used up.
    v_state := o.state;
    UPDATE public.fulfillment_outbox SET last_error = _error, locked_at = NULL,
           next_attempt_at = now() + make_interval(secs => COALESCE(_retry_after_seconds, 300)) WHERE id = o.id;
  ELSIF _outcome IN ('retry', 'reconcile') THEN
    IF o.attempts + 1 >= o.max_attempts THEN
      v_state := 'dead';
    ELSE
      v_state := CASE _outcome WHEN 'reconcile' THEN 'reconciling' ELSE o.state END;
    END IF;
    v_wait := COALESCE(_retry_after_seconds, LEAST(3600, 30 * (2 ^ o.attempts)::integer));
    UPDATE public.fulfillment_outbox SET state = v_state, attempts = attempts + 1, last_error = _error, locked_at = NULL,
           next_attempt_at = now() + make_interval(secs => v_wait) WHERE id = o.id;
  ELSIF _outcome = 'dead' THEN
    v_state := 'dead';
    UPDATE public.fulfillment_outbox SET state = v_state, attempts = attempts + 1, last_error = _error, locked_at = NULL WHERE id = o.id;
  ELSE
    RAISE EXCEPTION 'unknown outcome %', _outcome;
  END IF;
  IF v_state = 'dead' AND o.kind = 'create_task' THEN
    UPDATE public.fulfillment_task_refs SET sync_state = 'dead' WHERE id = o.task_ref_id;
  ELSIF v_state = 'dead' AND o.kind = 'add_comment' THEN
    UPDATE public.fulfillment_task_comments SET sync_state = 'dead' WHERE id = (o.payload ->> 'comment_id')::uuid;
  END IF;
  RETURN v_state;
END $$;

-- Tasks whose ClickUp copy should be read back, least recently read first.
CREATE OR REPLACE FUNCTION public.fulfillment_tasks_to_refresh(_limit integer DEFAULT 10, _task_ref_id uuid DEFAULT NULL)
RETURNS TABLE (task_ref_id uuid, clickup_task_id text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT t.id, t.clickup_task_id
    FROM public.fulfillment_task_refs t
   WHERE t.clickup_task_id IS NOT NULL AND t.sync_state = 'confirmed'
     AND (_task_ref_id IS NULL OR t.id = _task_ref_id)
   ORDER BY t.clickup_synced_at NULLS FIRST, t.created_at
   LIMIT LEAST(GREATEST(_limit, 1), 50);
$$;

-- Stores what ClickUp says about one task: its status, assignees, due date and
-- comments. ClickUp is authoritative for these. The work state (QA, approval,
-- completion) is never changed from here.
-- _comments: [{ "id": "...", "text": "...", "author": "...", "at": "2026-..." }]
CREATE OR REPLACE FUNCTION public.fulfillment_task_readback(
  _task_ref_id uuid, _status text, _status_type text, _assignee_ids text[], _due_date date, _comments jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs; v_new integer := 0; v_ids text[]; v_unsent boolean;
BEGIN
  SELECT * INTO t FROM public.fulfillment_task_refs WHERE id = _task_ref_id FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'no such task'; END IF;
  IF jsonb_typeof(COALESCE(_comments, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'comments must be an array'; END IF;
  SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), '{}') INTO v_ids
    FROM unnest(COALESCE(_assignee_ids, '{}')) AS x WHERE x ~ '^[0-9]{1,20}$';

  -- An edit made here that has not reached ClickUp yet must not be overwritten
  -- by ClickUp's older copy.
  v_unsent := EXISTS (SELECT 1 FROM public.fulfillment_outbox o
                       WHERE o.task_ref_id = t.id AND o.kind IN ('update_task', 'set_assignees') AND o.state IN ('pending', 'reconciling'));

  UPDATE public.fulfillment_task_refs
     SET cached_status = _status, cached_status_type = _status_type, cached_at = now(), clickup_synced_at = now(),
         assignee_ids = CASE WHEN v_unsent THEN assignee_ids ELSE v_ids END,
         due_date = CASE WHEN v_unsent THEN due_date ELSE _due_date END
   WHERE id = t.id;

  WITH incoming AS (
    SELECT c ->> 'id' AS id, left(c ->> 'text', 5000) AS body, left(NULLIF(c ->> 'author', ''), 120) AS author, (c ->> 'at')::timestamptz AS at
      FROM jsonb_array_elements(COALESCE(_comments, '[]'::jsonb)) AS c
     WHERE (c ->> 'id') ~ '^[0-9A-Za-z_-]{1,40}$' AND length(btrim(COALESCE(c ->> 'text', ''))) > 0
  ), ins AS (
    INSERT INTO public.fulfillment_task_comments (client_id, task_ref_id, body, origin, author_id, author_kind, author_label,
                                                  clickup_comment_id, sync_state, commented_at)
    SELECT t.client_id, t.id, i.body, 'clickup', NULL, 'clickup', i.author, i.id, 'from_clickup', COALESCE(i.at, now())
      FROM incoming i
    ON CONFLICT (clickup_comment_id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_new FROM ins;

  RETURN jsonb_build_object('task_id', t.id, 'status', _status, 'new_comments', v_new);
END $$;

-- ---------------------------------------------------------------------------
-- 7. Privileges
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fulfillment_update_task(uuid, text, text, text, date, boolean, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_assign_task(uuid, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_add_task_comment(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_task_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_task(uuid, text, text, text, date, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_assign_task(uuid, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_add_task_comment(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_task_history(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.fulfillment_outbox_claim(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_outbox_settle(uuid, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_tasks_to_refresh(integer, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_task_readback(uuid, text, text, text[], date, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_outbox_claim(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_outbox_settle(uuid, text, text, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_tasks_to_refresh(integer, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_task_readback(uuid, text, text, text[], date, jsonb) TO service_role;
