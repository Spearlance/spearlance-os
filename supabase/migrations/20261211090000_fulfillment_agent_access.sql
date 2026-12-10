-- Fulfillment Phase 5: agent access keys and rate limiting.
--
-- Additive. Changes no existing object.
--
--   1. fulfillment_agent_keys: long-lived, revocable keys for agent accounts.
--      Only a SHA-256 hash is stored. The key is shown once, when issued.
--      A key never grants more than the agent account it belongs to: the
--      Edge Function exchanges it for that agent's own short-lived session,
--      so row-level security applies exactly as for a normal sign-in.
--   2. fulfillment_rate_windows + fulfillment_enter(): one call that answers
--      "who is calling, is Fulfillment on, and are they within their limit".
--
-- Rollback: supabase/migrations/down/20261211090000_fulfillment_agent_access.down.sql

-- ---------------------------------------------------------------------------
-- 1. Agent keys
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_agent_keys (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_user_id  uuid NOT NULL REFERENCES public.fulfillment_agents(user_id) ON DELETE CASCADE,
  key_prefix     text NOT NULL,
  key_hash       text NOT NULL UNIQUE,
  label          text NOT NULL,
  created_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  last_used_at   timestamptz,
  revoked_at     timestamptz,
  revoked_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT fulfillment_agent_keys_hash_format CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fulfillment_agent_keys_label CHECK (length(btrim(label)) BETWEEN 1 AND 100),
  CONSTRAINT fulfillment_agent_keys_expiry CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS idx_fulfillment_agent_keys_agent ON public.fulfillment_agent_keys (agent_user_id, created_at DESC);

REVOKE ALL ON public.fulfillment_agent_keys FROM PUBLIC, anon, authenticated;
-- The hash is never readable through the API, even by an admin.
GRANT SELECT (id, agent_user_id, key_prefix, label, created_by, created_at, expires_at, last_used_at, revoked_at, revoked_by)
  ON public.fulfillment_agent_keys TO authenticated;
ALTER TABLE public.fulfillment_agent_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read agent keys" ON public.fulfillment_agent_keys;
CREATE POLICY "Admins can read agent keys" ON public.fulfillment_agent_keys FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Agents can read their own keys" ON public.fulfillment_agent_keys;
CREATE POLICY "Agents can read their own keys" ON public.fulfillment_agent_keys FOR SELECT TO authenticated
  USING (agent_user_id = auth.uid());

-- Issue a key. Admin only. Returns the key once; it cannot be read again.
CREATE OR REPLACE FUNCTION public.fulfillment_issue_agent_key(_agent_user_id uuid, _label text, _expires_in_days integer DEFAULT 90)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_key text;
  v_row public.fulfillment_agent_keys;
BEGIN
  IF NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only an admin can issue agent keys.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fulfillment_agents a WHERE a.user_id = _agent_user_id AND a.status = 'active') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'No active agent account with that id.');
  END IF;
  IF _label IS NULL OR length(btrim(_label)) NOT BETWEEN 1 AND 100 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give the key a label of 1 to 100 characters.');
  END IF;
  IF _expires_in_days IS NULL OR _expires_in_days NOT BETWEEN 1 AND 365 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A key lasts between 1 and 365 days.');
  END IF;
  IF (SELECT count(*) FROM public.fulfillment_agent_keys k
       WHERE k.agent_user_id = _agent_user_id AND k.revoked_at IS NULL AND k.expires_at > now()) >= 5 THEN
    PERFORM public.ff_fail('CONFLICT', 'This agent already has five usable keys. Revoke one first.');
  END IF;

  -- 244 random bits from the database's strong random source.
  v_key := 'slos_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  INSERT INTO public.fulfillment_agent_keys (agent_user_id, key_prefix, key_hash, label, created_by, expires_at)
  VALUES (_agent_user_id, left(v_key, 13), encode(sha256(convert_to(v_key, 'UTF8')), 'hex'), btrim(_label), auth.uid(),
          now() + make_interval(days => _expires_in_days))
  RETURNING * INTO v_row;

  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, before, after)
  VALUES (NULL, 'fulfillment_agent_keys', v_row.id, 'INSERT', auth.uid(), NULL,
          jsonb_build_object('agent_user_id', v_row.agent_user_id, 'key_prefix', v_row.key_prefix, 'label', v_row.label, 'expires_at', v_row.expires_at));

  RETURN jsonb_build_object('key_id', v_row.id, 'key', v_key, 'key_prefix', v_row.key_prefix, 'expires_at', v_row.expires_at,
                            'note', 'Store this key now. It is not kept and cannot be shown again.');
END $$;

-- Revoke a key. Admin only. Takes effect on the next request.
CREATE OR REPLACE FUNCTION public.fulfillment_revoke_agent_key(_key_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE v_row public.fulfillment_agent_keys;
BEGIN
  IF NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only an admin can revoke agent keys.');
  END IF;
  UPDATE public.fulfillment_agent_keys SET revoked_at = COALESCE(revoked_at, now()), revoked_by = COALESCE(revoked_by, auth.uid())
   WHERE id = _key_id RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'No such key.');
  END IF;
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, before, after)
  VALUES (NULL, 'fulfillment_agent_keys', v_row.id, 'UPDATE', auth.uid(), NULL,
          jsonb_build_object('key_prefix', v_row.key_prefix, 'revoked_at', v_row.revoked_at));
  RETURN jsonb_build_object('key_id', v_row.id, 'revoked_at', v_row.revoked_at);
END $$;

-- Used only by the Edge Functions (service role): which agent does this key
-- hash belong to? Returns nothing for an unknown, expired or revoked key, or
-- a revoked agent.
CREATE OR REPLACE FUNCTION public.fulfillment_resolve_agent_key(_key_hash text)
RETURNS TABLE (key_id uuid, agent_user_id uuid, agent_email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE k public.fulfillment_agent_keys;
BEGIN
  SELECT fk.* INTO k
    FROM public.fulfillment_agent_keys fk
    JOIN public.fulfillment_agents a ON a.user_id = fk.agent_user_id AND a.status = 'active'
   WHERE fk.key_hash = _key_hash AND fk.revoked_at IS NULL AND fk.expires_at > now();
  IF k.id IS NULL THEN
    RETURN;
  END IF;
  IF k.last_used_at IS NULL OR k.last_used_at < now() - interval '1 minute' THEN
    UPDATE public.fulfillment_agent_keys SET last_used_at = now() WHERE id = k.id;
  END IF;
  RETURN QUERY SELECT k.id, k.agent_user_id, u.email::text FROM auth.users u WHERE u.id = k.agent_user_id;
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_issue_agent_key(uuid, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_revoke_agent_key(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_resolve_agent_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_issue_agent_key(uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_revoke_agent_key(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_resolve_agent_key(text) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Rate limiting: a fixed one-minute window per caller.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fulfillment_rate_windows (
  subject_id     uuid NOT NULL,
  window_start   timestamptz NOT NULL,
  request_count  integer NOT NULL DEFAULT 0,
  PRIMARY KEY (subject_id, window_start)
);
REVOKE ALL ON public.fulfillment_rate_windows FROM PUBLIC, anon, authenticated;
ALTER TABLE public.fulfillment_rate_windows ENABLE ROW LEVEL SECURITY;
-- No policy: only the function below touches it.

-- One call per request. Returns who is calling ('admin' | 'fmm' | 'agent' |
-- null), whether Fulfillment is switched on, and whether the caller is within
-- the limit: 120 requests a minute for an agent, 300 for a person.
CREATE OR REPLACE FUNCTION public.fulfillment_enter()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind    text := public.fulfillment_caller_kind();
  v_enabled boolean;
  v_limit   integer;
  v_window  timestamptz := date_trunc('minute', now());
  v_count   integer;
BEGIN
  SELECT f.enabled INTO v_enabled FROM public.feature_flags f WHERE f.key = 'fulfillment';
  IF v_kind IS NULL THEN
    RETURN jsonb_build_object('kind', NULL, 'enabled', COALESCE(v_enabled, false), 'allowed', false);
  END IF;
  v_limit := CASE v_kind WHEN 'agent' THEN 120 ELSE 300 END;

  INSERT INTO public.fulfillment_rate_windows AS w (subject_id, window_start, request_count)
  VALUES (auth.uid(), v_window, 1)
  ON CONFLICT (subject_id, window_start) DO UPDATE SET request_count = w.request_count + 1
  RETURNING w.request_count INTO v_count;

  -- Old windows for this caller are removed as it goes; no cleanup job needed.
  DELETE FROM public.fulfillment_rate_windows WHERE subject_id = auth.uid() AND window_start < v_window - interval '10 minutes';

  RETURN jsonb_build_object(
    'kind', v_kind,
    'enabled', COALESCE(v_enabled, false),
    'allowed', v_count <= v_limit,
    'limit_per_minute', v_limit,
    'remaining', GREATEST(v_limit - v_count, 0),
    'retry_after_seconds', GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_window + interval '1 minute' - clock_timestamp())))::integer)
  );
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_enter() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_enter() TO authenticated;
