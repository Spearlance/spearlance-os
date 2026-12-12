-- Site edit log: a permanent record of every change an agent (or an admin tool)
-- makes to a client's website draft.
--
-- One row is written BEFORE a change is sent to the site (phase 'intent') and one
-- AFTER it (phase 'result'), sharing an edit_key. A restore from a backup is a
-- row of phase 'restore'. Rows are never changed or removed: UPDATE, DELETE and
-- TRUNCATE are refused for every role, and no role can write the table directly.
-- Rows are written only by fulfillment_record_site_edit().
--
-- client_id deliberately has no foreign key: the log must outlive the client row
-- and a cascading change would be an edit of the log.

CREATE TABLE IF NOT EXISTS public.site_edit_log (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    uuid NOT NULL,
  platform     text NOT NULL DEFAULT 'duda' CHECK (platform IN ('duda')),
  site_id      text NOT NULL CHECK (site_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  edit_key     uuid NOT NULL,
  phase        text NOT NULL CHECK (phase IN ('intent', 'result', 'restore')),
  operation    text NOT NULL CHECK (operation ~ '^[a-z_]{2,40}$'),
  outcome      text CHECK (outcome IS NULL OR outcome IN ('applied', 'partial', 'failed', 'restored')),
  page_ref     text CHECK (page_ref IS NULL OR length(page_ref) <= 200),
  page_path    text CHECK (page_path IS NULL OR length(page_path) <= 500),
  backup_name  text CHECK (backup_name IS NULL OR length(backup_name) <= 200),
  summary      text NOT NULL CHECK (length(summary) BETWEEN 3 AND 2000),
  details      jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(details) <= 200000),
  actor_id     uuid NOT NULL,
  actor_kind   text NOT NULL CHECK (actor_kind IN ('admin', 'agent')),
  actor_name   text CHECK (actor_name IS NULL OR length(actor_name) <= 200),
  session_key  text CHECK (session_key IS NULL OR length(session_key) <= 200),
  environment  text CHECK (environment IS NULL OR length(environment) <= 40),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((phase = 'intent') = (outcome IS NULL))
);
COMMENT ON TABLE public.site_edit_log IS
  'Append-only record of website draft edits made by agents. Written only by fulfillment_record_site_edit(); rows cannot be updated, deleted or truncated.';

CREATE INDEX IF NOT EXISTS site_edit_log_client_idx ON public.site_edit_log (client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS site_edit_log_site_idx ON public.site_edit_log (site_id, created_at DESC);
CREATE INDEX IF NOT EXISTS site_edit_log_edit_key_idx ON public.site_edit_log (edit_key);

CREATE OR REPLACE FUNCTION public.ff_site_edit_log_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'FF|CONFLICT|The site edit log cannot be changed.' USING ERRCODE = 'P0001';
END $$;
REVOKE ALL ON FUNCTION public.ff_site_edit_log_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS site_edit_log_no_change ON public.site_edit_log;
CREATE TRIGGER site_edit_log_no_change BEFORE UPDATE OR DELETE ON public.site_edit_log
  FOR EACH ROW EXECUTE FUNCTION public.ff_site_edit_log_immutable();
DROP TRIGGER IF EXISTS site_edit_log_no_truncate ON public.site_edit_log;
CREATE TRIGGER site_edit_log_no_truncate BEFORE TRUNCATE ON public.site_edit_log
  FOR EACH STATEMENT EXECUTE FUNCTION public.ff_site_edit_log_immutable();

ALTER TABLE public.site_edit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_edit_log FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ff_site_edit_json(_e public.site_edit_log, _with_details boolean)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', _e.id, 'client_id', _e.client_id, 'platform', _e.platform, 'site_id', _e.site_id,
    'edit_key', _e.edit_key, 'phase', _e.phase, 'operation', _e.operation, 'outcome', _e.outcome,
    'page_ref', _e.page_ref, 'page_path', _e.page_path, 'backup_name', _e.backup_name,
    'summary', _e.summary, 'actor_kind', _e.actor_kind, 'actor_name', _e.actor_name,
    'session_key', _e.session_key, 'environment', _e.environment, 'created_at', _e.created_at)
    || CASE WHEN _with_details THEN jsonb_build_object('details', _e.details) ELSE '{}'::jsonb END;
$$;
REVOKE ALL ON FUNCTION public.ff_site_edit_json(public.site_edit_log, boolean) FROM PUBLIC, anon, authenticated;

-- Writes one row. Agents and admins only, and only for a client they hold and a
-- site that is recorded as that client's active site.
CREATE OR REPLACE FUNCTION public.fulfillment_record_site_edit(
  _client_id uuid, _site_id text, _edit_key uuid, _phase text, _operation text, _summary text,
  _outcome text DEFAULT NULL, _page_ref text DEFAULT NULL, _page_path text DEFAULT NULL,
  _backup_name text DEFAULT NULL, _details jsonb DEFAULT NULL, _session_key text DEFAULT NULL,
  _environment text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.fulfillment_caller_kind();
  v_summary text := btrim(COALESCE(_summary, ''));
  v_details jsonb := COALESCE(_details, '{}'::jsonb);
  v_name text;
  e public.site_edit_log;
BEGIN
  IF v_kind IS NULL OR v_kind NOT IN ('admin', 'agent') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only an agent or an admin records site edits.');
  END IF;
  IF _client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  IF _site_id IS NULL OR _site_id !~ '^[A-Za-z0-9_-]{1,64}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'That is not a site id.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.monitored_sites s
                 WHERE s.client_id = _client_id AND s.platform = 'duda'
                   AND s.platform_site_id = _site_id AND s.monitoring_state = 'active') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'That site is not recorded as an active site of this client.');
  END IF;
  IF _edit_key IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'An edit key is required.'); END IF;
  IF _phase IS NULL OR _phase NOT IN ('intent', 'result', 'restore') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Phase is intent, result or restore.');
  END IF;
  IF _operation IS NULL OR _operation !~ '^[a-z_]{2,40}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Operation is a short lower-case name.');
  END IF;
  IF length(v_summary) NOT BETWEEN 3 AND 2000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A summary is 3 to 2000 characters.');
  END IF;
  IF _phase = 'intent' AND _outcome IS NOT NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An intent has no outcome yet.');
  END IF;
  IF _phase <> 'intent' AND (_outcome IS NULL OR _outcome NOT IN ('applied', 'partial', 'failed', 'restored')) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Outcome is applied, partial, failed or restored.');
  END IF;
  IF _phase = 'result' AND NOT EXISTS (SELECT 1 FROM public.site_edit_log
        WHERE edit_key = _edit_key AND phase = 'intent' AND client_id = _client_id AND site_id = _site_id AND actor_id = auth.uid()) THEN
    PERFORM public.ff_fail('CONFLICT', 'There is no recorded intent for that edit.');
  END IF;
  IF _phase IN ('intent', 'result') AND EXISTS (SELECT 1 FROM public.site_edit_log WHERE edit_key = _edit_key AND phase = _phase) THEN
    PERFORM public.ff_fail('CONFLICT', 'That step of the edit is already recorded.');
  END IF;
  IF jsonb_typeof(v_details) <> 'object' OR pg_column_size(v_details) > 200000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Details is an object of at most 200 KB.');
  END IF;

  SELECT COALESCE(
           (SELECT NULLIF(btrim(a.label), '') FROM public.fulfillment_agents a WHERE a.user_id = auth.uid()),
           (SELECT NULLIF(btrim(p.name), '') FROM public.profiles p WHERE p.id = auth.uid()))
    INTO v_name;

  INSERT INTO public.site_edit_log (client_id, site_id, edit_key, phase, operation, outcome, page_ref, page_path,
                                    backup_name, summary, details, actor_id, actor_kind, actor_name, session_key, environment)
  VALUES (_client_id, _site_id, _edit_key, _phase, _operation, _outcome, NULLIF(btrim(_page_ref), ''), NULLIF(btrim(_page_path), ''),
          NULLIF(btrim(_backup_name), ''), v_summary, v_details, auth.uid(), v_kind, left(v_name, 200),
          NULLIF(btrim(_session_key), ''), NULLIF(btrim(_environment), ''))
  RETURNING * INTO e;
  RETURN jsonb_build_object('entry', public.ff_site_edit_json(e, false));
END $$;

-- Reads the log for one client, newest first. Anyone who holds the client.
CREATE OR REPLACE FUNCTION public.fulfillment_list_site_edits(
  _client_id uuid, _site_id text DEFAULT NULL, _limit integer DEFAULT 50,
  _before timestamptz DEFAULT NULL, _with_details boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 50), 1), CASE WHEN COALESCE(_with_details, false) THEN 20 ELSE 200 END);
  v_out jsonb;
BEGIN
  IF public.fulfillment_caller_kind() IS NULL OR _client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  SELECT COALESCE(jsonb_agg(public.ff_site_edit_json(e, COALESCE(_with_details, false)) ORDER BY e.created_at DESC, e.id), '[]'::jsonb)
    INTO v_out
  FROM (SELECT * FROM public.site_edit_log l
        WHERE l.client_id = _client_id
          AND (_site_id IS NULL OR l.site_id = _site_id)
          AND (_before IS NULL OR l.created_at < _before)
        ORDER BY l.created_at DESC, l.id LIMIT v_limit) e;
  RETURN jsonb_build_object('edits', v_out, 'limit', v_limit);
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_record_site_edit(uuid, text, uuid, text, text, text, text, text, text, text, jsonb, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_list_site_edits(uuid, text, integer, timestamptz, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_site_edit(uuid, text, uuid, text, text, text, text, text, text, text, jsonb, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_site_edits(uuid, text, integer, timestamptz, boolean) TO authenticated;
