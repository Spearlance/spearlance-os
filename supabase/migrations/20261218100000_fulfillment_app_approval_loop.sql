-- Closes the approval loop for the agent's app-wide writes, and makes the maker
-- and QA roles a database rule instead of a matter of which tools an agent is shown.
--
-- No new tables. Three columns on approval_records, one on fulfillment_agents.
--
-- 1. Roles. fulfillment_agents.role is 'maker' or 'verifier'. A verifier cannot
--    write app records; an agent that is not a verifier cannot record a QA result.
-- 2. Approved actions. The things write_app_record refuses (schedule a blog post,
--    approve a social post, reply to a client on a ticket, change a ticket's
--    status, launch a build, approve a build page) can be put to a person with
--    fulfillment_request_app_approval. The request stores the exact change.
--    Publishing actions need a QA pass on the task first, and the record must not
--    have changed since that QA.
-- 3. The loop. When a person approves, fulfillment_decide_approval carries out
--    exactly the stored change, in the same transaction, as that person. If it
--    cannot be carried out the approval is not recorded and the person is told
--    why. Nothing waits on an agent remembering to come back.
-- 4. Two more areas become writable: internal replies on site comments, and
--    unpublished knowledge base articles.

ALTER TABLE public.fulfillment_agents
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'maker';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fulfillment_agents_role') THEN
    ALTER TABLE public.fulfillment_agents ADD CONSTRAINT fulfillment_agents_role CHECK (role IN ('maker', 'verifier'));
  END IF;
END $$;
COMMENT ON COLUMN public.fulfillment_agents.role IS 'maker: does and records work. verifier: checks work and records QA results; cannot write app records.';

ALTER TABLE public.approval_records
  ADD COLUMN IF NOT EXISTS payload jsonb,
  ADD COLUMN IF NOT EXISTS executed_at timestamptz,
  ADD COLUMN IF NOT EXISTS execution jsonb;
COMMENT ON COLUMN public.approval_records.payload IS 'For an app action: the exact change a person is asked to approve. Carried out on approval.';

-- NULL for a person; 'maker' or 'verifier' for an active agent.
CREATE OR REPLACE FUNCTION public.ff_agent_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = 'public' AS $fn$
  SELECT a.role FROM public.fulfillment_agents a WHERE a.user_id = auth.uid() AND a.status = 'active'
$fn$;

-- What a person's approval unlocks, per area. Merged over the ordinary rules.
CREATE OR REPLACE FUNCTION public.ff_app_approved_rules() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = 'public' AS $fn$
  SELECT '{
    "blog_posts":          {"scope": "publish", "qa": true,  "create": false, "cols": ["status", "scheduled_for"], "need": ["status", "scheduled_for"], "allow": {"status": ["scheduled"]}, "from": {"status": ["draft"]},
                            "does": "Schedules the blog post. The site publishes it at the scheduled time."},
    "social_posts":        {"scope": "publish", "qa": true,  "create": false, "cols": ["status", "scheduled_date"], "need": ["status"], "allow": {"status": ["approved"]}, "from": {"status": ["draft", "pending_approval"]},
                            "does": "Marks the social post approved for posting."},
    "website_builds":      {"scope": "publish", "qa": true,  "create": false, "cols": ["status"], "need": ["status"], "allow": {"status": ["launched"]},
                            "does": "Marks the website build launched."},
    "website_build_pages": {"scope": "publish", "qa": true,  "create": false, "cols": ["status"], "need": ["status"], "allow": {"status": ["approved"]},
                            "does": "Marks the build page approved."},
    "ticket_messages":     {"scope": "public_reply", "qa": false, "create": true, "update": false, "cols": ["body_richtext"], "required": ["body_richtext"], "fixed": {"is_internal_note": false},
                            "does": "Sends this reply to the client on the ticket. The client is notified."},
    "tickets":             {"scope": "public_reply", "qa": false, "create": false, "cols": ["status"], "need": ["status"], "allow": {"status": ["open", "in_progress", "waiting_on_client", "resolved"]},
                            "does": "Changes the ticket''s status. The client is notified."}
  }'::jsonb
$fn$;

-- Ordinary rules: two more areas.
CREATE OR REPLACE FUNCTION public.ff_app_write_rules_v2() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = 'public' AS $fn$
  SELECT public.ff_app_write_rules() || '{
    "site_comments":         {"cols": ["status", "title"], "create": false, "allow": {"status": ["open", "resolved"]}},
    "site_comment_messages": {"cols": ["comment_text"], "create": true, "update": false, "required": ["comment_text"], "actor": "author_user_id",
                              "fixed": {"is_internal_reply": true}, "fixed_create": {"duda_comment_uuid": "@internal"}},
    "sop_articles":          {"cols": ["title", "slug", "category", "subcategory", "content", "excerpt", "tags", "audience"], "create": true,
                              "required": ["title", "slug", "category", "content"], "actor": "created_by", "fixed_create": {"is_published": false},
                              "locked": {"is_published": [true]}, "locked_why": "That article is published. Changing what readers see needs a person."}
  }'::jsonb
$fn$;

CREATE OR REPLACE FUNCTION public.ff_app_write(
  _area text, _client_id uuid, _values jsonb, _record_id uuid, _parent_id uuid, _approved boolean)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = 'public'
AS $fn$
DECLARE
  v_kind text := public.fulfillment_caller_kind();
  v_a jsonb := public.ff_app_areas() -> COALESCE(_area, '');
  v_w jsonb := public.ff_app_write_rules_v2() -> COALESCE(_area, '');
  v_ap jsonb := public.ff_app_approved_rules() -> COALESCE(_area, '');
  v_global boolean;
  v_client uuid := _client_id;
  v_t text; v_cols text[]; v_key text; v_val jsonb; v_allowed jsonb;
  v_vals jsonb; v_before jsonb; v_after jsonb; v_id uuid := _record_id;
  v_keys text[]; v_missing text; v_created boolean := false;
BEGIN
  IF v_a IS NULL OR v_w IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'That area cannot be changed through this operation. Read the list of areas to see which can.');
  END IF;
  v_global := COALESCE(v_a ->> 'global', 'false') = 'true';
  IF v_global THEN
    v_client := NULL;
    IF v_kind IS NULL OR v_kind NOT IN ('admin', 'agent') THEN
      PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that area.');
    END IF;
  ELSIF v_kind IS NULL OR v_client IS NULL OR NOT public.can_access_fulfillment(auth.uid(), v_client) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  IF COALESCE(_approved, false) THEN
    IF v_ap IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'There is no approved action for that area.');
    END IF;
    v_w := (v_w - 'locked' - 'single' - 'fixed' - 'allow' - 'required' - 'update') || v_ap;
  END IF;
  IF _values IS NULL OR jsonb_typeof(_values) <> 'object' OR _values = '{}'::jsonb THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give the fields to set.');
  END IF;
  IF length(_values::text) > 400000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'That is too much for one record.');
  END IF;
  v_t := v_a ->> 't';
  v_cols := ARRAY(SELECT jsonb_array_elements_text(v_w -> 'cols'));

  FOR v_key, v_val IN SELECT * FROM jsonb_each(_values) LOOP
    IF NOT (v_key = ANY (v_cols)) THEN
      PERFORM public.ff_fail('INVALID_INPUT', format('The field "%s" cannot be set here. Fields you can set: %s.', left(v_key, 60), array_to_string(v_cols, ', ')));
    END IF;
    v_allowed := v_w #> ARRAY['allow', v_key];
    IF v_allowed IS NOT NULL AND v_val <> 'null'::jsonb AND NOT (v_allowed @> jsonb_build_array(v_val)) THEN
      PERFORM public.ff_fail('APPROVAL_REQUIRED', format('"%s" cannot be set to %s here. Allowed: %s. Anything that publishes, sends or finalises goes through a task and a person''s approval.',
        v_key, left(v_val::text, 60), (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_allowed) x)));
    END IF;
  END LOOP;
  SELECT string_agg(r, ', ') INTO v_missing FROM jsonb_array_elements_text(COALESCE(v_w -> 'need', '[]'::jsonb)) r
   WHERE NOT (_values ? r) OR _values -> r = 'null'::jsonb;
  IF v_missing IS NOT NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'This action needs: ' || v_missing || '.');
  END IF;
  v_vals := _values || COALESCE(v_w -> 'fixed', '{}'::jsonb);

  IF v_a ? 'pt' AND _record_id IS NULL THEN
    IF _parent_id IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Give parent_id: the record this one belongs to.');
    END IF;
    EXECUTE format('SELECT 1 FROM public.%I p WHERE p.id = $1 AND p.client_id = $2', v_a ->> 'pt') INTO v_missing USING _parent_id, v_client;
    IF v_missing IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'There is no such parent record for this client.');
    END IF;
  END IF;

  IF v_id IS NULL AND COALESCE(v_w ->> 'single', 'false') = 'true' THEN
    EXECUTE format('SELECT x.id FROM public.%I x WHERE x.client_id = $1 ORDER BY x.%I DESC LIMIT 1', v_t, v_a ->> 'ord') INTO v_id USING v_client;
  END IF;

  BEGIN
    IF v_id IS NULL THEN
      IF COALESCE(v_w ->> 'create', 'false') <> 'true' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'New records cannot be created in that area here. Give record_id to change an existing one.');
      END IF;
      SELECT string_agg(r, ', ') INTO v_missing FROM jsonb_array_elements_text(COALESCE(v_w -> 'required', '[]'::jsonb)) r
       WHERE NOT (_values ? r) OR _values -> r = 'null'::jsonb OR btrim(_values ->> r) = '';
      IF v_missing IS NOT NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'A new record needs: ' || v_missing || '.');
      END IF;
      v_vals := v_vals || COALESCE(v_w -> 'fixed_create', '{}'::jsonb);
      IF v_vals ->> 'duda_comment_uuid' = '@internal' THEN
        v_vals := v_vals || jsonb_build_object('duda_comment_uuid', 'internal-' || gen_random_uuid()::text);
      END IF;
      IF v_a ? 'pt' THEN v_vals := v_vals || jsonb_build_object(v_a ->> 'fk', _parent_id);
      ELSIF NOT v_global THEN v_vals := v_vals || jsonb_build_object('client_id', v_client); END IF;
      IF v_w ? 'actor' THEN v_vals := v_vals || jsonb_build_object(v_w ->> 'actor', auth.uid()); END IF;
      v_keys := ARRAY(SELECT jsonb_object_keys(v_vals));
      EXECUTE format('INSERT INTO public.%1$I (%2$s) SELECT %3$s FROM jsonb_populate_record(NULL::public.%1$I, $1) r RETURNING to_jsonb(%1$I.*)',
        v_t,
        (SELECT string_agg(format('%I', k), ', ') FROM unnest(v_keys) k),
        (SELECT string_agg(format('r.%I', k), ', ') FROM unnest(v_keys) k))
      INTO v_after USING v_vals;
      v_id := (v_after ->> 'id')::uuid;
      v_created := true;
    ELSE
      IF COALESCE(v_w ->> 'update', 'true') <> 'true' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Records in that area are added, not edited.');
      END IF;
      IF v_global THEN
        EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE x.id = $1 FOR UPDATE', v_t) INTO v_before USING v_id;
      ELSIF v_a ? 'pt' THEN
        EXECUTE format('SELECT to_jsonb(x) FROM public.%I x JOIN public.%I p ON p.id = x.%I WHERE x.id = $1 AND p.client_id = $2 FOR UPDATE OF x', v_t, v_a ->> 'pt', v_a ->> 'fk')
          INTO v_before USING v_id, v_client;
      ELSE
        EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE x.id = $1 AND x.client_id = $2 FOR UPDATE', v_t) INTO v_before USING v_id, v_client;
      END IF;
      IF v_before IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'There is no such record in that area for this client.');
      END IF;
      FOR v_key, v_allowed IN SELECT * FROM jsonb_each(COALESCE(v_w -> 'locked', '{}'::jsonb)) LOOP
        IF v_allowed @> jsonb_build_array(v_before -> v_key) THEN
          PERFORM public.ff_fail('APPROVAL_REQUIRED', v_w ->> 'locked_why');
        END IF;
      END LOOP;
      FOR v_key, v_allowed IN SELECT * FROM jsonb_each(COALESCE(v_w -> 'from', '{}'::jsonb)) LOOP
        IF NOT (v_allowed @> jsonb_build_array(v_before -> v_key)) THEN
          PERFORM public.ff_fail('CONFLICT', format('This can only be done while "%s" is one of: %s. It is now %s.', v_key,
            (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_allowed) x), COALESCE(v_before ->> v_key, 'empty')));
        END IF;
      END LOOP;
      v_keys := ARRAY(SELECT jsonb_object_keys(v_vals));
      EXECUTE format('UPDATE public.%1$I x SET %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1) r WHERE x.id = $2 RETURNING to_jsonb(x.*)',
        v_t, (SELECT string_agg(format('%1$I = r.%1$I', k), ', ') FROM unnest(v_keys) k))
      INTO v_after USING v_vals, v_id;
    END IF;
  EXCEPTION
    WHEN invalid_text_representation OR check_violation OR not_null_violation OR foreign_key_violation
      OR unique_violation OR datetime_field_overflow OR invalid_datetime_format OR numeric_value_out_of_range
      OR string_data_right_truncation OR invalid_parameter_value THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A value does not fit its field: ' || left(SQLERRM, 300));
  END;

  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (v_client, v_t, v_id, CASE WHEN v_created THEN 'INSERT' ELSE 'UPDATE' END, auth.uid(), v_kind,
          CASE WHEN v_before IS NULL THEN NULL ELSE public.ff_app_trim(v_before, NULL, 60000) END, public.ff_app_trim(v_after, NULL, 60000));

  RETURN jsonb_build_object('area', _area, 'created', v_created, 'record_id', v_id,
    'record', public.ff_app_trim(v_after, NULL, 2000),
    'record_changed_at', v_before ->> 'updated_at',
    'note', CASE WHEN COALESCE(_approved, false) THEN v_ap ->> 'does'
                 ELSE 'Saved in SpearlanceOS. Nothing was published or sent to the client.' END);
END $fn$;

-- The public operation: never approved mode, and never a verifier.
CREATE OR REPLACE FUNCTION public.fulfillment_write_app_record(
  _area text, _client_id uuid, _values jsonb, _record_id uuid DEFAULT NULL, _parent_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = 'public'
AS $fn$
BEGIN
  IF public.ff_agent_role() = 'verifier' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'A QA agent checks work and does not change records.');
  END IF;
  RETURN public.ff_app_write(_area, _client_id, _values, _record_id, _parent_id, false);
END $fn$;

-- Ask a person to approve one exact app action on a high-risk task.
CREATE OR REPLACE FUNCTION public.fulfillment_request_app_approval(
  _task_ref_id uuid, _area text, _values jsonb, _record_id uuid DEFAULT NULL, _parent_id uuid DEFAULT NULL,
  _expires_in_minutes integer DEFAULT 4320)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = 'public'
AS $fn$
DECLARE
  t public.fulfillment_task_refs; a public.approval_records;
  v_ap jsonb := public.ff_app_approved_rules() -> COALESCE(_area, '');
  v_areas jsonb := public.ff_app_areas() -> COALESCE(_area, '');
  v_payload jsonb; v_qa timestamptz; v_changed timestamptz; v_target text; v_about jsonb;
BEGIN
  t := public.ff_task_for_caller(_task_ref_id);
  IF public.ff_agent_role() = 'verifier' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'A QA agent does not request approvals.');
  END IF;
  IF t.work_state IN ('complete', 'cancelled') THEN
    PERFORM public.ff_fail('CONFLICT', 'This task is closed.');
  END IF;
  IF v_ap IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'There is no approved action for that area. Areas: ' ||
      (SELECT string_agg(k, ', ' ORDER BY k) FROM jsonb_object_keys(public.ff_app_approved_rules()) k) || '.');
  END IF;
  IF t.risk_level <> 'high' OR t.action_scope IS DISTINCT FROM (v_ap ->> 'scope') THEN
    PERFORM public.ff_fail('INVALID_INPUT', format('This action needs a high-risk task whose action scope is "%s".', v_ap ->> 'scope'));
  END IF;
  IF _expires_in_minutes IS NULL OR _expires_in_minutes NOT BETWEEN 5 AND 10080 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expiry must be between 5 minutes and 7 days.');
  END IF;
  IF (_record_id IS NULL) = (_parent_id IS NULL) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give record_id to change a record, or parent_id to add one under it, not both.');
  END IF;

  IF (v_ap ->> 'qa')::boolean THEN
    SELECT max(q.decided_at) INTO v_qa FROM public.fulfillment_qa_requests q WHERE q.task_ref_id = t.id AND q.state = 'passed';
    IF v_qa IS NULL OR t.work_state <> 'awaiting_approval' THEN
      PERFORM public.ff_fail('CONFLICT', 'This needs a QA pass on the task first. Submit the work for QA; approval can be requested once QA has passed.');
    END IF;
    EXECUTE format('SELECT x.updated_at FROM public.%I x WHERE x.id = $1', v_areas ->> 't') INTO v_changed USING _record_id;
    IF v_changed > v_qa THEN
      PERFORM public.ff_fail('CONFLICT', 'The record was changed after QA passed. Submit it for QA again.');
    END IF;
  END IF;

  -- Prove the change is valid now, then undo it: nothing is changed by asking.
  BEGIN
    PERFORM public.ff_app_write(_area, t.client_id, _values, _record_id, _parent_id, true);
    RAISE EXCEPTION 'dry run' USING ERRCODE = 'FFDRY';
  EXCEPTION WHEN SQLSTATE 'FFDRY' THEN NULL;
  END;

  -- A few identifying fields of the record (or of its parent), so the person sees what this is about.
  EXECUTE format('SELECT public.ff_app_trim(to_jsonb(x), ARRAY[''title'', ''name'', ''page_name'', ''caption_text'', ''topic_category'', ''slug'', ''status'', ''scheduled_for''], 300) FROM public.%I x WHERE x.id = $1',
    CASE WHEN _record_id IS NOT NULL THEN v_areas ->> 't' ELSE v_areas ->> 'pt' END) INTO v_about USING COALESCE(_record_id, _parent_id);
  v_payload := jsonb_build_object('app_action', true, 'area', _area, 'area_label', v_areas ->> 'label', 'record_id', _record_id, 'parent_id', _parent_id,
    'values', _values, 'does', v_ap ->> 'does', 'about', COALESCE(v_about, '{}'::jsonb));
  v_target := _area || ':' || COALESCE(_record_id, _parent_id)::text;
  INSERT INTO public.approval_records (client_id, task_ref_id, action_scope, target, payload_hash, payload, requested_by, expires_at)
  VALUES (t.client_id, t.id, v_ap ->> 'scope', v_target, encode(extensions.digest(convert_to(v_payload::text, 'UTF8'), 'sha256'), 'hex'),
          v_payload, auth.uid(), now() + make_interval(mins => _expires_in_minutes))
  RETURNING * INTO a;
  RETURN jsonb_build_object('approval', to_jsonb(a) - 'payload_hash',
    'note', 'Waiting for a person. When they approve it in SpearlanceOS, this exact change is carried out at that moment; you do not need to do anything more. If they reject it, nothing changes.');
END $fn$;

-- Decide an approval. For an app action, approving carries it out.
CREATE OR REPLACE FUNCTION public.fulfillment_decide_approval(_approval_id uuid, _approve boolean, _reason text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE a public.approval_records; t public.fulfillment_task_refs; v_state text; v_done jsonb; v_changed timestamptz;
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

  IF _approve AND COALESCE(a.payload ->> 'app_action', 'false') = 'true' THEN
    IF a.payload ->> 'record_id' IS NOT NULL THEN
      EXECUTE format('SELECT x.updated_at FROM public.%I x WHERE x.id = $1', public.ff_app_areas() -> (a.payload ->> 'area') ->> 't')
        INTO v_changed USING (a.payload ->> 'record_id')::uuid;
      IF v_changed > a.created_at THEN
        PERFORM public.ff_fail('CONFLICT', 'The record was changed after this approval was requested, so it is not what was reviewed. Reject this and ask for a new request.');
      END IF;
    END IF;
    v_done := public.ff_app_write(a.payload ->> 'area', a.client_id, a.payload -> 'values',
      (a.payload ->> 'record_id')::uuid, (a.payload ->> 'parent_id')::uuid, true);
  END IF;

  UPDATE public.approval_records
     SET state = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = auth.uid(), decided_at = now(), reason = _reason,
         executed_at = CASE WHEN v_done IS NOT NULL THEN now() END,
         execution = CASE WHEN v_done IS NOT NULL THEN v_done - 'record' END
   WHERE id = a.id RETURNING * INTO a;
  v_state := t.work_state;
  IF _approve AND t.work_state = 'awaiting_approval' AND a.action_scope = t.action_scope THEN
    v_state := 'complete';
    PERFORM public.ff_complete_task(t);
  END IF;
  RETURN jsonb_build_object('approval', to_jsonb(a), 'task_work_state', v_state, 'carried_out', v_done IS NOT NULL,
    'result', CASE WHEN v_done IS NOT NULL THEN v_done ->> 'note' END);
END $function$;

-- Only a QA agent or a person records a QA result. Patches the existing function in place.
DO $$
DECLARE v_def text; v_anchor text := 'IF q.state <> ''pending'' THEN';
BEGIN
  v_def := pg_get_functiondef('public.fulfillment_record_qa_result(uuid, boolean, text, jsonb)'::regprocedure);
  IF position('ff_agent_role' IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_anchor IN v_def) = 0 THEN RAISE EXCEPTION 'fulfillment_record_qa_result has changed; patch it by hand'; END IF;
  v_def := replace(v_def, v_anchor,
    'IF public.fulfillment_caller_kind() = ''agent'' AND public.ff_agent_role() IS DISTINCT FROM ''verifier'' THEN
    PERFORM public.ff_fail(''FORBIDDEN'', ''Only a QA agent or a person records a QA result.'');
  END IF;
  ' || v_anchor);
  EXECUTE v_def;
END $$;

REVOKE ALL ON FUNCTION public.ff_agent_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_app_approved_rules() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_app_write_rules_v2() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_app_write(text, uuid, jsonb, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_request_app_approval(uuid, text, jsonb, uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_request_app_approval(uuid, text, jsonb, uuid, uuid, integer) TO authenticated;
