-- Rollback for 20261211100000_fulfillment_task_lifecycle.
-- Redeploy the earlier fulfillment-worker, fulfillment-api and fulfillment-mcp first.
-- Outbox rows of the new kinds are removed; comments are removed.
DROP FUNCTION IF EXISTS public.fulfillment_task_readback(uuid, text, text, text[], date, jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_tasks_to_refresh(integer, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_task_history(uuid);
DROP FUNCTION IF EXISTS public.fulfillment_add_task_comment(uuid, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_assign_task(uuid, text[]);
DROP FUNCTION IF EXISTS public.fulfillment_update_task(uuid, text, text, text, date, boolean, integer);

-- The two worker functions as they were in 20261210160000.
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
    ORDER BY o.next_attempt_at
    LIMIT LEAST(GREATEST(_limit, 1), 50)
    FOR UPDATE SKIP LOCKED
  ), locked AS (
    UPDATE public.fulfillment_outbox o SET locked_at = now() FROM due WHERE o.id = due.id
    RETURNING o.id, o.kind, o.state, o.attempts, o.task_ref_id
  )
  SELECT l.id, l.kind, l.state, l.attempts, to_jsonb(t)
  FROM locked l JOIN public.fulfillment_task_refs t ON t.id = l.task_ref_id;
END $$;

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
  END IF;
  RETURN v_state;
END $$;

DELETE FROM public.fulfillment_outbox WHERE kind IN ('update_task', 'set_assignees', 'add_comment');
ALTER TABLE public.fulfillment_outbox DROP CONSTRAINT IF EXISTS fulfillment_outbox_kind;
ALTER TABLE public.fulfillment_outbox ADD CONSTRAINT fulfillment_outbox_kind CHECK (kind IN ('create_task', 'close_task'));
ALTER TABLE public.fulfillment_outbox DROP COLUMN IF EXISTS payload;

DROP TABLE IF EXISTS public.fulfillment_task_comments;
DROP TABLE IF EXISTS public.clickup_members;
ALTER TABLE public.fulfillment_task_refs
  DROP COLUMN IF EXISTS clickup_synced_at,
  DROP COLUMN IF EXISTS revision,
  DROP COLUMN IF EXISTS assignee_ids,
  DROP COLUMN IF EXISTS due_date;
DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261211100000';
