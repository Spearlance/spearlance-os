-- Fulfillment Phase 3: agent accounts, task references, outbox, execution
-- receipts, QA, approvals and ClickUp webhook events.
--
-- Additive. No existing task table is touched. Existing tables gain only extra
-- read policies for agent accounts. Every write goes through a typed database
-- function that checks the caller; there is no direct table write for staff or
-- agents. No network call happens in this file: ClickUp is reached later by a
-- worker reading fulfillment_outbox.
--
-- Applied to Dev only. Production needs a separate approval.
-- Down: supabase/migrations/down/20261210160000_fulfillment_work_coordination.down.sql
-- Test: supabase/migrations/tests/20261210160000_fulfillment_work_coordination.test.sql

-- ---------------------------------------------------------------------------
-- 1. Agent accounts (Decision D11): one sign-in per agent, revocable, with
--    explicit client assignments. An agent is not an admin or an FMM and gets
--    nothing in the existing app.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_agents (
  user_id     uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_key   text NOT NULL UNIQUE,
  label       text NOT NULL,
  status      text NOT NULL DEFAULT 'active',
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz,
  revoked_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT fulfillment_agents_key_format CHECK (agent_key ~ '^[a-z][a-z0-9_-]*$'),
  CONSTRAINT fulfillment_agents_status CHECK (status IN ('active', 'revoked'))
);

CREATE TABLE IF NOT EXISTS public.fulfillment_agent_clients (
  agent_user_id uuid NOT NULL REFERENCES public.fulfillment_agents(user_id) ON DELETE CASCADE,
  client_id     uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  created_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_user_id, client_id)
);

-- Who is calling: 'admin', 'fmm', 'agent' or NULL (no Fulfillment access).
CREATE OR REPLACE FUNCTION public.fulfillment_caller_kind()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL
    WHEN public.has_role(auth.uid(), 'admin'::public.app_role) THEN 'admin'
    WHEN public.has_role(auth.uid(), 'fmm'::public.app_role) THEN 'fmm'
    WHEN EXISTS (SELECT 1 FROM public.fulfillment_agents a WHERE a.user_id = auth.uid() AND a.status = 'active') THEN 'agent'
  END;
$$;

-- The one access rule, now also true for an active agent assigned to the client.
CREATE OR REPLACE FUNCTION public.can_access_fulfillment(_user_id uuid, _client_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT _user_id IS NOT NULL
     AND (
       public.has_role(_user_id, 'admin'::public.app_role)
       OR (
         public.has_role(_user_id, 'fmm'::public.app_role)
         AND EXISTS (
           SELECT 1 FROM public.profiles p
           WHERE p.id = _user_id AND _client_id = ANY (p.associated_client_ids)
         )
       )
       OR EXISTS (
         SELECT 1
         FROM public.fulfillment_agents a
         JOIN public.fulfillment_agent_clients ac ON ac.agent_user_id = a.user_id
         WHERE a.user_id = _user_id AND a.status = 'active' AND ac.client_id = _client_id
       )
     );
$$;
COMMENT ON FUNCTION public.can_access_fulfillment(uuid, uuid) IS
  'True for admins, for FMMs assigned to the client, and for an active agent account assigned to the client. Web designers and client users are excluded.';

-- Clients an agent may read in the existing shared tables (empty for everyone else).
CREATE OR REPLACE FUNCTION public.fulfillment_agent_client_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT ac.client_id
  FROM public.fulfillment_agents a
  JOIN public.fulfillment_agent_clients ac ON ac.agent_user_id = a.user_id
  WHERE a.user_id = auth.uid() AND a.status = 'active';
$$;

REVOKE ALL ON FUNCTION public.fulfillment_caller_kind() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_agent_client_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_caller_kind() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_agent_client_ids() TO authenticated, service_role;

-- Extra read policies so an agent can see its assigned clients' shared records.
-- Existing policies on these tables are unchanged.
-- Agents get no policy on public.clients (it holds billing fields). They, and
-- the API for every caller, read the three safe columns through this function.
CREATE OR REPLACE FUNCTION public.fulfillment_list_clients()
RETURNS TABLE (id uuid, name text, website_url text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT c.id, c.name, c.website_url FROM public.clients c
  WHERE c.id IN (SELECT public.fulfillment_client_ids())
  ORDER BY c.name;
$$;
REVOKE ALL ON FUNCTION public.fulfillment_list_clients() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_clients() TO authenticated, service_role;

DROP POLICY IF EXISTS "Fulfillment agents can read assigned client pages" ON public.website_pages;
CREATE POLICY "Fulfillment agents can read assigned client pages"
  ON public.website_pages FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_agent_client_ids()));

DROP POLICY IF EXISTS "Fulfillment agents can read assigned client services" ON public.services;
CREATE POLICY "Fulfillment agents can read assigned client services"
  ON public.services FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_agent_client_ids()));

DROP POLICY IF EXISTS "Fulfillment staff can read the module catalogue" ON public.fulfillment_modules;
CREATE POLICY "Fulfillment staff can read the module catalogue"
  ON public.fulfillment_modules FOR SELECT TO authenticated
  USING ((SELECT public.fulfillment_caller_kind()) IS NOT NULL);

DROP POLICY IF EXISTS "Fulfillment staff can read buyer journey stages" ON public.buyer_journey_stages;
CREATE POLICY "Fulfillment staff can read buyer journey stages"
  ON public.buyer_journey_stages FOR SELECT TO authenticated
  USING ((SELECT public.fulfillment_caller_kind()) IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 2. ClickUp list per client and module (Decision D6: Active Clients has one
--    folder per client with a list per service).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_clickup_lists (
  client_id   uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  module_key  text NOT NULL REFERENCES public.fulfillment_modules(key),
  list_id     text NOT NULL,
  list_name   text,
  updated_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, module_key),
  CONSTRAINT client_clickup_lists_id_format CHECK (list_id ~ '^[0-9]+$')
);

-- One ClickUp list belongs to one client only (two modules of the same client
-- may share a list, as "SEO / AI visibility" does in Active Clients).
CREATE OR REPLACE FUNCTION public.client_clickup_lists_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.client_clickup_lists l WHERE l.list_id = NEW.list_id AND l.client_id <> NEW.client_id) THEN
    RAISE EXCEPTION 'ClickUp list % is already mapped to another client', NEW.list_id USING ERRCODE = 'unique_violation';
  END IF;
  IF auth.uid() IS NOT NULL THEN NEW.updated_by := auth.uid(); END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.client_clickup_lists_guard() FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS idx_client_clickup_lists_list ON public.client_clickup_lists (list_id);
DROP TRIGGER IF EXISTS client_clickup_lists_guard ON public.client_clickup_lists;
CREATE TRIGGER client_clickup_lists_guard
  BEFORE INSERT OR UPDATE ON public.client_clickup_lists
  FOR EACH ROW EXECUTE FUNCTION public.client_clickup_lists_guard();

-- ---------------------------------------------------------------------------
-- 3. Task references. The task itself lives in ClickUp; this is the link, the
--    scope that was agreed, and a small cached status.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_task_refs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  module_key          text NOT NULL REFERENCES public.fulfillment_modules(key),
  title               text NOT NULL,
  description         text,
  acceptance_criteria text NOT NULL,
  source_type         text NOT NULL DEFAULT 'none',
  source_id           uuid,
  dedupe_key          text NOT NULL,
  risk_level          text NOT NULL DEFAULT 'standard',
  action_scope        text,
  sync_state          text NOT NULL DEFAULT 'pending',
  work_state          text NOT NULL DEFAULT 'open',
  clickup_list_id     text NOT NULL,
  clickup_folder_id   text,
  clickup_task_id     text,
  clickup_task_url    text,
  mapping_version     integer NOT NULL,
  cached_status       text,
  cached_status_type  text,
  cached_at           timestamptz,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  completed_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fulfillment_task_refs_tenant_key UNIQUE (client_id, id),
  CONSTRAINT fulfillment_task_refs_dedupe UNIQUE (client_id, dedupe_key),
  CONSTRAINT fulfillment_task_refs_clickup_task UNIQUE (clickup_task_id),
  CONSTRAINT fulfillment_task_refs_text CHECK (length(btrim(title)) > 0 AND length(btrim(acceptance_criteria)) > 0 AND length(btrim(dedupe_key)) BETWEEN 8 AND 200),
  CONSTRAINT fulfillment_task_refs_source CHECK (source_type IN ('none', 'buyer_question', 'website_page', 'service')
    AND ((source_type = 'none') = (source_id IS NULL))),
  CONSTRAINT fulfillment_task_refs_risk CHECK (risk_level IN ('standard', 'high')),
  CONSTRAINT fulfillment_task_refs_scope CHECK (action_scope IS NULL OR action_scope IN ('publish', 'spend', 'dns', 'public_reply')),
  CONSTRAINT fulfillment_task_refs_high_needs_scope CHECK (risk_level <> 'high' OR action_scope IS NOT NULL),
  CONSTRAINT fulfillment_task_refs_sync CHECK (sync_state IN ('pending', 'confirmed', 'dead')),
  CONSTRAINT fulfillment_task_refs_work CHECK (work_state IN ('open', 'in_qa', 'qa_failed', 'awaiting_approval', 'complete', 'cancelled'))
);
CREATE INDEX IF NOT EXISTS idx_fulfillment_task_refs_client ON public.fulfillment_task_refs (client_id, module_key, created_at DESC);

DROP TRIGGER IF EXISTS update_fulfillment_task_refs_updated_at ON public.fulfillment_task_refs;
CREATE TRIGGER update_fulfillment_task_refs_updated_at
  BEFORE UPDATE ON public.fulfillment_task_refs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS fulfillment_task_refs_audit ON public.fulfillment_task_refs;
CREATE TRIGGER fulfillment_task_refs_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.fulfillment_task_refs
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

-- ---------------------------------------------------------------------------
-- 4. Outbox: what must be sent to ClickUp, with retry state.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_outbox (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  task_ref_id      uuid NOT NULL,
  kind             text NOT NULL,
  idempotency_key  text NOT NULL UNIQUE,
  state            text NOT NULL DEFAULT 'pending',
  attempts         integer NOT NULL DEFAULT 0,
  max_attempts     integer NOT NULL DEFAULT 5,
  last_error       text,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  locked_at        timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fulfillment_outbox_task_fk FOREIGN KEY (client_id, task_ref_id)
    REFERENCES public.fulfillment_task_refs (client_id, id) ON DELETE CASCADE,
  CONSTRAINT fulfillment_outbox_kind CHECK (kind IN ('create_task', 'close_task')),
  CONSTRAINT fulfillment_outbox_state CHECK (state IN ('pending', 'sent', 'confirmed', 'reconciling', 'dead'))
);
CREATE INDEX IF NOT EXISTS idx_fulfillment_outbox_due ON public.fulfillment_outbox (next_attempt_at) WHERE state IN ('pending', 'reconciling');

DROP TRIGGER IF EXISTS update_fulfillment_outbox_updated_at ON public.fulfillment_outbox;
CREATE TRIGGER update_fulfillment_outbox_updated_at
  BEFORE UPDATE ON public.fulfillment_outbox
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- 5. Execution receipts (append-only), QA requests and approvals.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.execution_receipts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  task_ref_id      uuid NOT NULL,
  run_id           text NOT NULL,
  idempotency_key  text NOT NULL,
  actor_id         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_kind       text NOT NULL,
  result           text NOT NULL,
  summary          text NOT NULL,
  changes          jsonb NOT NULL DEFAULT '[]'::jsonb,
  external_ids     jsonb NOT NULL DEFAULT '{}'::jsonb,
  evidence         jsonb NOT NULL DEFAULT '[]'::jsonb,
  cost             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT execution_receipts_tenant_key UNIQUE (client_id, id),
  CONSTRAINT execution_receipts_idempotency UNIQUE (client_id, idempotency_key),
  CONSTRAINT execution_receipts_task_fk FOREIGN KEY (client_id, task_ref_id)
    REFERENCES public.fulfillment_task_refs (client_id, id) ON DELETE CASCADE,
  CONSTRAINT execution_receipts_result CHECK (result IN ('succeeded', 'partial', 'failed')),
  CONSTRAINT execution_receipts_shapes CHECK (jsonb_typeof(changes) = 'array' AND jsonb_typeof(external_ids) = 'object'
    AND jsonb_typeof(evidence) = 'array' AND jsonb_typeof(cost) = 'object')
);
CREATE INDEX IF NOT EXISTS idx_execution_receipts_task ON public.execution_receipts (client_id, task_ref_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.fulfillment_qa_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  task_ref_id   uuid NOT NULL,
  receipt_id    uuid NOT NULL,
  maker_id      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  requested_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  state         text NOT NULL DEFAULT 'pending',
  verifier_id   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  result_notes  text,
  checks        jsonb NOT NULL DEFAULT '[]'::jsonb,
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fulfillment_qa_requests_task_fk FOREIGN KEY (client_id, task_ref_id)
    REFERENCES public.fulfillment_task_refs (client_id, id) ON DELETE CASCADE,
  CONSTRAINT fulfillment_qa_requests_receipt_fk FOREIGN KEY (client_id, receipt_id)
    REFERENCES public.execution_receipts (client_id, id) ON DELETE CASCADE,
  CONSTRAINT fulfillment_qa_requests_state CHECK (state IN ('pending', 'passed', 'failed')),
  CONSTRAINT fulfillment_qa_requests_checks CHECK (jsonb_typeof(checks) = 'array')
);
CREATE UNIQUE INDEX IF NOT EXISTS fulfillment_qa_requests_one_pending
  ON public.fulfillment_qa_requests (task_ref_id) WHERE state = 'pending';

CREATE TABLE IF NOT EXISTS public.approval_records (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  task_ref_id   uuid NOT NULL,
  action_scope  text NOT NULL,
  target        text NOT NULL,
  payload_hash  text NOT NULL,
  state         text NOT NULL DEFAULT 'pending',
  requested_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at    timestamptz,
  reason        text,
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT approval_records_task_fk FOREIGN KEY (client_id, task_ref_id)
    REFERENCES public.fulfillment_task_refs (client_id, id) ON DELETE CASCADE,
  CONSTRAINT approval_records_scope CHECK (action_scope IN ('publish', 'spend', 'dns', 'public_reply')),
  CONSTRAINT approval_records_state CHECK (state IN ('pending', 'approved', 'rejected')),
  CONSTRAINT approval_records_target CHECK (length(btrim(target)) > 0)
);
CREATE INDEX IF NOT EXISTS idx_approval_records_task ON public.approval_records (client_id, task_ref_id, created_at DESC);

DROP TRIGGER IF EXISTS approval_records_audit ON public.approval_records;
CREATE TRIGGER approval_records_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.approval_records
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

-- ---------------------------------------------------------------------------
-- 6. ClickUp webhook events received (for replay protection).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clickup_webhook_events (
  event_key     text PRIMARY KEY,
  webhook_id    text NOT NULL,
  event         text,
  task_id       text,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,
  outcome       text
);

-- ---------------------------------------------------------------------------
-- 7. Typed write functions. Errors are raised as 'FF|CODE|message' so the
--    service layer can return a structured error.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ff_fail(_code text, _message text)
RETURNS void LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RAISE EXCEPTION 'FF|%|%', _code, _message USING ERRCODE = 'P0001';
END $$;

-- Loads a task the caller may act on, or fails.
CREATE OR REPLACE FUNCTION public.ff_task_for_caller(_task_ref_id uuid, _for_update boolean DEFAULT true)
RETURNS public.fulfillment_task_refs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs;
BEGIN
  IF _for_update THEN
    SELECT * INTO t FROM public.fulfillment_task_refs WHERE id = _task_ref_id FOR UPDATE;
  ELSE
    SELECT * INTO t FROM public.fulfillment_task_refs WHERE id = _task_ref_id;
  END IF;
  IF t.id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), t.client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this task.');
  END IF;
  IF NOT public.has_fulfillment_module(t.client_id, t.module_key) THEN
    PERFORM public.ff_fail('MODULE_DISABLED', 'The module for this task is not active for the client.');
  END IF;
  RETURN t;
END $$;

-- Marks a task complete and queues the ClickUp close. Internal.
CREATE OR REPLACE FUNCTION public.ff_complete_task(_task public.fulfillment_task_refs)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  UPDATE public.fulfillment_task_refs SET work_state = 'complete', completed_at = now() WHERE id = _task.id;
  INSERT INTO public.fulfillment_outbox (client_id, task_ref_id, kind, idempotency_key)
  VALUES (_task.client_id, _task.id, 'close_task', 'close:' || _task.id::text)
  ON CONFLICT (idempotency_key) DO NOTHING;
END $$;

-- True when an approved, unexpired approval exists for exactly this action.
CREATE OR REPLACE FUNCTION public.ff_has_valid_approval(_task_ref_id uuid, _action_scope text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.approval_records a
    WHERE a.task_ref_id = _task_ref_id AND a.action_scope = _action_scope
      AND a.state = 'approved' AND a.expires_at > now()
  );
$$;

CREATE OR REPLACE FUNCTION public.fulfillment_create_task(
  _client_id uuid, _module_key text, _title text, _acceptance_criteria text, _dedupe_key text,
  _description text DEFAULT NULL, _source_type text DEFAULT 'none', _source_id uuid DEFAULT NULL,
  _risk_level text DEFAULT 'standard', _action_scope text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  m public.client_clickup_mappings;
  v_list text;
  t public.fulfillment_task_refs;
  v_owned boolean;
BEGIN
  IF NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  IF NOT public.has_fulfillment_module(_client_id, _module_key) THEN
    PERFORM public.ff_fail('MODULE_DISABLED', 'This module is not active for the client.');
  END IF;

  -- Same key again returns the same task: safe to retry.
  SELECT * INTO t FROM public.fulfillment_task_refs WHERE client_id = _client_id AND dedupe_key = _dedupe_key;
  IF t.id IS NOT NULL THEN
    RETURN jsonb_build_object('task', to_jsonb(t), 'duplicate', true);
  END IF;

  SELECT * INTO m FROM public.client_clickup_mappings WHERE client_id = _client_id;
  SELECT list_id INTO v_list FROM public.client_clickup_lists WHERE client_id = _client_id AND module_key = _module_key;
  IF m.id IS NULL OR m.mapping_state <> 'verified' OR m.folder_id IS NULL THEN
    PERFORM public.ff_fail('MAPPING_MISSING', 'This client has no verified ClickUp mapping. An admin must set and verify it.');
  END IF;
  IF v_list IS NULL THEN
    PERFORM public.ff_fail('MAPPING_MISSING', 'No ClickUp list is set for this module on this client.');
  END IF;

  IF _source_type <> 'none' THEN
    v_owned := CASE _source_type
      WHEN 'buyer_question' THEN EXISTS (SELECT 1 FROM public.buyer_questions WHERE id = _source_id AND client_id = _client_id)
      WHEN 'website_page'   THEN EXISTS (SELECT 1 FROM public.website_pages   WHERE id = _source_id AND client_id = _client_id)
      WHEN 'service'        THEN EXISTS (SELECT 1 FROM public.services        WHERE id = _source_id AND client_id = _client_id)
      ELSE false END;
    IF NOT COALESCE(v_owned, false) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The source record was not found for this client.');
    END IF;
  END IF;

  BEGIN
    INSERT INTO public.fulfillment_task_refs (client_id, module_key, title, description, acceptance_criteria, source_type, source_id,
      dedupe_key, risk_level, action_scope, clickup_list_id, clickup_folder_id, mapping_version, created_by)
    VALUES (_client_id, _module_key, btrim(_title), _description, btrim(_acceptance_criteria), _source_type, _source_id,
      _dedupe_key, _risk_level, _action_scope, v_list, m.folder_id, m.mapping_version, auth.uid())
    RETURNING * INTO t;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT * INTO t FROM public.fulfillment_task_refs WHERE client_id = _client_id AND dedupe_key = _dedupe_key;
      RETURN jsonb_build_object('task', to_jsonb(t), 'duplicate', true);
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The task details are not valid (title, acceptance criteria, key, risk and action scope are checked).');
  END;

  INSERT INTO public.fulfillment_outbox (client_id, task_ref_id, kind, idempotency_key)
  VALUES (_client_id, t.id, 'create_task', 'create:' || t.id::text);

  RETURN jsonb_build_object('task', to_jsonb(t), 'duplicate', false);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_record_execution(
  _task_ref_id uuid, _run_id text, _idempotency_key text, _result text, _summary text,
  _changes jsonb DEFAULT '[]'::jsonb, _external_ids jsonb DEFAULT '{}'::jsonb,
  _evidence jsonb DEFAULT '[]'::jsonb, _cost jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs; r public.execution_receipts;
BEGIN
  t := public.ff_task_for_caller(_task_ref_id);
  SELECT * INTO r FROM public.execution_receipts WHERE client_id = t.client_id AND idempotency_key = _idempotency_key;
  IF r.id IS NOT NULL THEN
    IF r.task_ref_id <> t.id THEN
      PERFORM public.ff_fail('CONFLICT', 'This idempotency key was already used for another task.');
    END IF;
    RETURN jsonb_build_object('receipt', to_jsonb(r), 'duplicate', true);
  END IF;
  IF t.work_state IN ('complete', 'cancelled') THEN
    PERFORM public.ff_fail('CONFLICT', 'This task is closed; no further work can be recorded on it.');
  END IF;
  BEGIN
    INSERT INTO public.execution_receipts (client_id, task_ref_id, run_id, idempotency_key, actor_id, actor_kind, result, summary, changes, external_ids, evidence, cost)
    VALUES (t.client_id, t.id, _run_id, _idempotency_key, auth.uid(), public.fulfillment_caller_kind(), _result, _summary, _changes, _external_ids, _evidence, _cost)
    RETURNING * INTO r;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The receipt is not valid.');
  END;
  RETURN jsonb_build_object('receipt', to_jsonb(r), 'duplicate', false);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_submit_for_qa(_task_ref_id uuid, _receipt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs; r public.execution_receipts; q public.fulfillment_qa_requests;
BEGIN
  t := public.ff_task_for_caller(_task_ref_id);
  SELECT * INTO r FROM public.execution_receipts WHERE id = _receipt_id AND task_ref_id = t.id;
  IF r.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The receipt does not belong to this task.');
  END IF;
  IF r.result = 'failed' THEN
    PERFORM public.ff_fail('CONFLICT', 'A failed run cannot be submitted for QA.');
  END IF;
  SELECT * INTO q FROM public.fulfillment_qa_requests WHERE task_ref_id = t.id AND state = 'pending';
  IF q.id IS NOT NULL THEN
    RETURN jsonb_build_object('qa_request', to_jsonb(q), 'duplicate', true);
  END IF;
  IF t.work_state NOT IN ('open', 'qa_failed') THEN
    PERFORM public.ff_fail('CONFLICT', 'This task is not open for QA (state: ' || t.work_state || ').');
  END IF;
  INSERT INTO public.fulfillment_qa_requests (client_id, task_ref_id, receipt_id, maker_id, requested_by)
  VALUES (t.client_id, t.id, r.id, r.actor_id, auth.uid()) RETURNING * INTO q;
  UPDATE public.fulfillment_task_refs SET work_state = 'in_qa' WHERE id = t.id;
  RETURN jsonb_build_object('qa_request', to_jsonb(q), 'duplicate', false);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_record_qa_result(
  _qa_request_id uuid, _passed boolean, _notes text, _checks jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE q public.fulfillment_qa_requests; t public.fulfillment_task_refs; v_state text;
BEGIN
  SELECT * INTO q FROM public.fulfillment_qa_requests WHERE id = _qa_request_id FOR UPDATE;
  IF q.id IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this QA request.');
  END IF;
  t := public.ff_task_for_caller(q.task_ref_id);
  IF q.state <> 'pending' THEN
    PERFORM public.ff_fail('CONFLICT', 'This QA request was already decided.');
  END IF;
  -- The verifier is never the maker, nor whoever asked for the check.
  IF auth.uid() = q.maker_id OR auth.uid() = q.requested_by OR q.maker_id IS NULL THEN
    PERFORM public.ff_fail('CONFLICT', 'Work must be verified by someone other than the account that did it.');
  END IF;
  IF _notes IS NULL OR length(btrim(_notes)) = 0 OR jsonb_typeof(_checks) <> 'array' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A QA result needs notes and a list of checks.');
  END IF;

  UPDATE public.fulfillment_qa_requests
     SET state = CASE WHEN _passed THEN 'passed' ELSE 'failed' END, verifier_id = auth.uid(),
         result_notes = _notes, checks = _checks, decided_at = now()
   WHERE id = q.id RETURNING * INTO q;

  IF NOT _passed THEN
    v_state := 'qa_failed';
    UPDATE public.fulfillment_task_refs SET work_state = v_state WHERE id = t.id;
  ELSIF t.risk_level = 'high' AND NOT public.ff_has_valid_approval(t.id, t.action_scope) THEN
    -- A passing check is not an approval. High-risk work waits for a person.
    v_state := 'awaiting_approval';
    UPDATE public.fulfillment_task_refs SET work_state = v_state WHERE id = t.id;
  ELSE
    v_state := 'complete';
    PERFORM public.ff_complete_task(t);
  END IF;
  RETURN jsonb_build_object('qa_request', to_jsonb(q), 'task_work_state', v_state);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_request_approval(
  _task_ref_id uuid, _action_scope text, _target text, _payload jsonb, _expires_in_minutes integer DEFAULT 1440)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs; a public.approval_records; v_hash text;
BEGIN
  t := public.ff_task_for_caller(_task_ref_id);
  IF t.work_state IN ('complete', 'cancelled') THEN
    PERFORM public.ff_fail('CONFLICT', 'This task is closed.');
  END IF;
  IF _expires_in_minutes IS NULL OR _expires_in_minutes NOT BETWEEN 5 AND 10080 OR _payload IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An approval needs the exact payload and an expiry between 5 minutes and 7 days.');
  END IF;
  v_hash := encode(extensions.digest(convert_to(_payload::text, 'UTF8'), 'sha256'), 'hex');
  BEGIN
    INSERT INTO public.approval_records (client_id, task_ref_id, action_scope, target, payload_hash, requested_by, expires_at)
    VALUES (t.client_id, t.id, _action_scope, btrim(_target), v_hash, auth.uid(), now() + make_interval(mins => _expires_in_minutes))
    RETURNING * INTO a;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The approval request is not valid (action scope and target are checked).');
  END;
  RETURN jsonb_build_object('approval', to_jsonb(a));
END $$;

-- Only a person (admin or FMM) decides, and never the account that asked.
CREATE OR REPLACE FUNCTION public.fulfillment_decide_approval(_approval_id uuid, _approve boolean, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE a public.approval_records; t public.fulfillment_task_refs; v_state text;
BEGIN
  SELECT * INTO a FROM public.approval_records WHERE id = _approval_id FOR UPDATE;
  IF a.id IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this approval.');
  END IF;
  t := public.ff_task_for_caller(a.task_ref_id);
  IF COALESCE(public.fulfillment_caller_kind(), '') NOT IN ('admin', 'fmm') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can decide an approval.');
  END IF;
  IF auth.uid() = a.requested_by THEN
    PERFORM public.ff_fail('CONFLICT', 'You cannot approve your own request.');
  END IF;
  IF a.state <> 'pending' THEN
    PERFORM public.ff_fail('CONFLICT', 'This approval was already decided.');
  END IF;
  IF a.expires_at <= now() THEN
    PERFORM public.ff_fail('CONFLICT', 'This approval request has expired. Ask for a new one.');
  END IF;
  UPDATE public.approval_records
     SET state = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = auth.uid(), decided_at = now(), reason = _reason
   WHERE id = a.id RETURNING * INTO a;
  v_state := t.work_state;
  IF _approve AND t.work_state = 'awaiting_approval' AND a.action_scope = t.action_scope THEN
    v_state := 'complete';
    PERFORM public.ff_complete_task(t);
  END IF;
  RETURN jsonb_build_object('approval', to_jsonb(a), 'task_work_state', v_state);
END $$;

-- Before a high-risk action: is there an approval for exactly this target and payload?
CREATE OR REPLACE FUNCTION public.fulfillment_check_approval(_task_ref_id uuid, _action_scope text, _target text, _payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE t public.fulfillment_task_refs; a public.approval_records; v_hash text;
BEGIN
  t := public.ff_task_for_caller(_task_ref_id, false);
  v_hash := encode(extensions.digest(convert_to(_payload::text, 'UTF8'), 'sha256'), 'hex');
  SELECT * INTO a FROM public.approval_records
   WHERE task_ref_id = t.id AND action_scope = _action_scope AND target = btrim(_target) AND payload_hash = v_hash
     AND state = 'approved' AND expires_at > now()
   ORDER BY decided_at DESC LIMIT 1;
  IF a.id IS NULL THEN
    PERFORM public.ff_fail('APPROVAL_REQUIRED', 'No current approval covers exactly this action, target and payload.');
  END IF;
  RETURN jsonb_build_object('approved', true, 'approval_id', a.id, 'expires_at', a.expires_at);
END $$;

-- ---------------------------------------------------------------------------
-- 8. Worker functions (service role only). All state changes for the outbox
--    are here so the worker cannot invent a transition.
-- ---------------------------------------------------------------------------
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

-- _outcome: confirmed | retry | reconcile | dead | blocked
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

-- Records a webhook event once. Returns false for a replay.
CREATE OR REPLACE FUNCTION public.fulfillment_clickup_event(_event_key text, _webhook_id text, _event text, _task_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE v_new boolean;
BEGIN
  INSERT INTO public.clickup_webhook_events (event_key, webhook_id, event, task_id)
  VALUES (_event_key, _webhook_id, _event, _task_id)
  ON CONFLICT (event_key) DO NOTHING;
  GET DIAGNOSTICS v_new = ROW_COUNT;
  RETURN v_new;
END $$;

-- Stores the task's current ClickUp status (read from ClickUp, not from the event).
CREATE OR REPLACE FUNCTION public.fulfillment_cache_task_status(_clickup_task_id text, _status text, _status_type text, _event_key text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE v_found boolean;
BEGIN
  UPDATE public.fulfillment_task_refs SET cached_status = _status, cached_status_type = _status_type, cached_at = now()
   WHERE clickup_task_id = _clickup_task_id;
  v_found := FOUND;
  IF _event_key IS NOT NULL THEN
    UPDATE public.clickup_webhook_events SET processed_at = now(), outcome = CASE WHEN v_found THEN 'status_cached' ELSE 'unknown_task' END
     WHERE event_key = _event_key;
  END IF;
  RETURN v_found;
END $$;

-- ---------------------------------------------------------------------------
-- 9. Grants and row-level security. Closed by default; read-only for staff
--    and agents; writes only through the functions above.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.fulfillment_agents, public.fulfillment_agent_clients, public.client_clickup_lists,
              public.fulfillment_task_refs, public.fulfillment_outbox, public.execution_receipts,
              public.fulfillment_qa_requests, public.approval_records, public.clickup_webhook_events
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.fulfillment_agents, public.fulfillment_agent_clients, public.client_clickup_lists,
                public.fulfillment_task_refs, public.fulfillment_outbox, public.execution_receipts,
                public.fulfillment_qa_requests, public.approval_records
  TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.fulfillment_agents, public.fulfillment_agent_clients, public.client_clickup_lists TO authenticated;

ALTER TABLE public.fulfillment_agents         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_agent_clients  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_clickup_lists       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_task_refs      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_outbox         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.execution_receipts         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_qa_requests    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_records           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clickup_webhook_events     ENABLE ROW LEVEL SECURITY;

-- Agents and their assignments: admins manage; an agent can read its own rows.
DROP POLICY IF EXISTS "Admins manage agent accounts" ON public.fulfillment_agents;
CREATE POLICY "Admins manage agent accounts" ON public.fulfillment_agents FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Agents read their own account" ON public.fulfillment_agents;
CREATE POLICY "Agents read their own account" ON public.fulfillment_agents FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Admins manage agent assignments" ON public.fulfillment_agent_clients;
CREATE POLICY "Admins manage agent assignments" ON public.fulfillment_agent_clients FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Agents read their own assignments" ON public.fulfillment_agent_clients;
CREATE POLICY "Agents read their own assignments" ON public.fulfillment_agent_clients FOR SELECT TO authenticated
  USING (agent_user_id = auth.uid());

DROP POLICY IF EXISTS "Admins manage ClickUp lists" ON public.client_clickup_lists;
CREATE POLICY "Admins manage ClickUp lists" ON public.client_clickup_lists FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Fulfillment staff can read ClickUp lists" ON public.client_clickup_lists;
CREATE POLICY "Fulfillment staff can read ClickUp lists" ON public.client_clickup_lists FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));

DROP POLICY IF EXISTS "Fulfillment staff can read task references" ON public.fulfillment_task_refs;
CREATE POLICY "Fulfillment staff can read task references" ON public.fulfillment_task_refs FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));
DROP POLICY IF EXISTS "Fulfillment staff can read the outbox" ON public.fulfillment_outbox;
CREATE POLICY "Fulfillment staff can read the outbox" ON public.fulfillment_outbox FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));
DROP POLICY IF EXISTS "Fulfillment staff can read receipts" ON public.execution_receipts;
CREATE POLICY "Fulfillment staff can read receipts" ON public.execution_receipts FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));
DROP POLICY IF EXISTS "Fulfillment staff can read QA requests" ON public.fulfillment_qa_requests;
CREATE POLICY "Fulfillment staff can read QA requests" ON public.fulfillment_qa_requests FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));
DROP POLICY IF EXISTS "Fulfillment staff can read approvals" ON public.approval_records;
CREATE POLICY "Fulfillment staff can read approvals" ON public.approval_records FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));
-- clickup_webhook_events: no policy. Service role only.

-- Function privileges.
REVOKE ALL ON FUNCTION public.ff_fail(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ff_task_for_caller(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_complete_task(public.fulfillment_task_refs) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_has_valid_approval(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_outbox_claim(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_outbox_settle(uuid, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_clickup_event(text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_cache_task_status(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_outbox_claim(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_outbox_settle(uuid, text, text, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_clickup_event(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_cache_task_status(text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.fulfillment_create_task(uuid, text, text, text, text, text, text, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_execution(uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_submit_for_qa(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_qa_result(uuid, boolean, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_request_approval(uuid, text, text, jsonb, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_decide_approval(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_check_approval(uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ff_fail(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_create_task(uuid, text, text, text, text, text, text, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_execution(uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_submit_for_qa(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_qa_result(uuid, boolean, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_request_approval(uuid, text, text, jsonb, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_decide_approval(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_check_approval(uuid, text, text, jsonb) TO authenticated;
