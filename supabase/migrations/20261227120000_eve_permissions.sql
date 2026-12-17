-- Review only. Requires 20261226120000_eve_session_scope.sql.
BEGIN;

-- Each save appends a complete scope snapshot and the exact requested patch.
-- A reset still changes the revision. Never repurpose an old revision number.
CREATE TABLE eve_private.permission_revisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope text NOT NULL,
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),
  changes jsonb NOT NULL CHECK (jsonb_typeof(changes) = 'object'),
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX permission_revisions_latest ON eve_private.permission_revisions (scope, id DESC);
ALTER TABLE eve_private.permission_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE eve_private.permission_revisions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE eve_private.permission_revisions_id_seq FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION eve_private.permission_defaults() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT '{"research":"automatic","reporting":"automatic","opportunities":"automatic",
           "content":"automatic","monitoring":"automatic","duda_draft":"ask","clickup":"ask"}'::jsonb;
$$;

-- Read both revisions from the same snapshot. An agency block always wins.
-- Keep the underlying override visible so an admin can remove it while blocked.
CREATE FUNCTION eve_private.permission_snapshot(_scope text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  agency eve_private.permission_revisions;
  client eve_private.permission_revisions;
  base jsonb;
  overrides jsonb;
  effective jsonb;
BEGIN
  SELECT * INTO agency FROM eve_private.permission_revisions WHERE scope = 'agency' ORDER BY id DESC LIMIT 1;
  IF _scope <> 'agency' THEN
    SELECT * INTO client FROM eve_private.permission_revisions WHERE scope = _scope ORDER BY id DESC LIMIT 1;
  END IF;
  base := eve_private.permission_defaults() || coalesce(agency.settings, '{}');
  overrides := coalesce(client.settings, '{}');
  SELECT jsonb_object_agg(key, CASE WHEN value = 'blocked' THEN value ELSE coalesce(overrides->>key,value) END)
    INTO effective FROM jsonb_each_text(base);
  RETURN jsonb_build_object(
    'scope', _scope, 'revision', 'v1:' || _scope || ':' || coalesce(agency.id,0) || ':' || coalesce(client.id,0),
    'defaults', base, 'overrides', overrides, 'effective', effective
  );
END $$;
REVOKE ALL ON FUNCTION eve_private.permission_defaults(), eve_private.permission_snapshot(text)
  FROM PUBLIC, anon, authenticated, service_role;

-- Only a signed-in human admin with current scope access may manage settings.
CREATE FUNCTION public.eve_permission_settings(_scope text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF eve_private.context(auth.uid(),_scope) IS NULL
     OR EXISTS (SELECT FROM public.fulfillment_agents WHERE user_id = auth.uid()) THEN
    PERFORM public.ff_fail('FORBIDDEN','Cannot manage Eve permissions in this account.');
  END IF;
  RETURN eve_private.permission_snapshot(_scope);
END $$;

CREATE FUNCTION public.eve_save_permissions(_scope text, _revision text, _changes jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  prior jsonb;
  updated jsonb;
  factory jsonb := eve_private.permission_defaults();
  capability text;
  mode text;
BEGIN
  -- Rare administrative saves serialize with each other, never with tool reads.
  -- Recheck access and both revisions after waiting for the previous writer.
  LOCK TABLE eve_private.permission_revisions IN SHARE ROW EXCLUSIVE MODE;
  prior := public.eve_permission_settings(_scope);
  IF _revision IS DISTINCT FROM prior->>'revision' THEN
    PERFORM public.ff_fail('CONFLICT','Permissions changed. Refresh before saving.');
  END IF;
  IF jsonb_typeof(_changes) IS DISTINCT FROM 'object' OR _changes = '{}'::jsonb THEN
    PERFORM public.ff_fail('INVALID_INPUT','Supply a nonempty map of permission changes.');
  END IF;
  updated := CASE WHEN _scope = 'agency' THEN prior->'defaults' ELSE prior->'overrides' END;
  FOR capability, mode IN SELECT * FROM jsonb_each_text(_changes) LOOP
    IF NOT factory ? capability OR mode NOT IN ('automatic','ask','blocked')
       OR (mode = 'automatic' AND capability IN ('duda_draft','clickup'))
       OR (_scope <> 'agency' AND prior->'defaults'->>capability = 'blocked' AND mode <> 'blocked') THEN
      PERFORM public.ff_fail('INVALID_INPUT','Unknown capability or unsupported permission.');
    END IF;
    IF mode IS NULL AND _scope = 'agency' THEN mode := factory->>capability; END IF;
    updated := CASE WHEN mode IS NULL THEN updated - capability
                    ELSE updated || jsonb_build_object(capability, mode) END;
  END LOOP;

  INSERT INTO eve_private.permission_revisions(scope, settings, changes, changed_by)
    VALUES (_scope, updated, _changes, auth.uid());
  RETURN eve_private.permission_snapshot(_scope);
END $$;
REVOKE ALL ON FUNCTION public.eve_permission_settings(text), public.eve_save_permissions(text,text,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.eve_permission_settings(text), public.eve_save_permissions(text,text,jsonb)
  TO authenticated;

-- Keep the previous binding and claim logic verbatim. Only the relay receives
-- the effective map, and only after its original user and scope checks succeed.
ALTER FUNCTION public.eve_check_scope(uuid,text,text,boolean) SET SCHEMA eve_private;
REVOKE ALL ON FUNCTION eve_private.eve_check_scope(uuid,text,text,boolean) FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.eve_check_scope(
  _user_id uuid, _scope text, _session_key text DEFAULT NULL, _claim boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  access jsonb;
BEGIN
  IF EXISTS (SELECT FROM public.fulfillment_agents WHERE user_id = _user_id) THEN
    RETURN '{"allowed":false}'::jsonb;
  END IF;
  access := eve_private.eve_check_scope(_user_id,_scope,_session_key,_claim);
  IF access->>'allowed' IS DISTINCT FROM 'true' THEN RETURN '{"allowed":false}'::jsonb; END IF;
  RETURN access || jsonb_build_object('permissions',eve_private.permission_snapshot(_scope)->'effective');
END $$;
REVOKE ALL ON FUNCTION public.eve_check_scope(uuid,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eve_check_scope(uuid,text,text,boolean) TO service_role;

COMMIT;
