-- Local rank grids repeat on a schedule, and keep who else ranks.
--
--   * local_grid_monitors      one repeating grid: keyword, business, centre, size, spacing
--   * local_grid_attempts      one scheduled measurement: what happened and what it cost
--   * local_grid_point_results the first 20 listings seen at each point of a run
--   * local_rank_runs.monitor_id links a run to the grid it repeats
--
-- A grid is measured exactly as collect_local_rank_run does it (Google Maps,
-- _shared/fulfillment/localRankGrid.ts), so runs compare point for point. The
-- Edge Function local-grid-collector claims what is due; the cron calls it only
-- when something is due. A failed run is tried again the next day. Scheduled
-- runs stop for the month once their cost reaches the collector's budget.
--
-- Additive. New tables are closed: read through RLS, written by the functions below.
-- Supersedes the unmerged branch feat/local-seo-geo-grid.
-- Down: supabase/migrations/down/20261224100000_local_grid_monitors.down.sql
-- Test: supabase/migrations/tests/20261224100000_local_grid_monitors.test.sql

CREATE TABLE IF NOT EXISTS public.local_grid_monitors (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id          uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  keyword            text NOT NULL,
  keyword_normalized text GENERATED ALWAYS AS (lower(regexp_replace(btrim(keyword), '\s+', ' ', 'g'))) STORED,
  client_location_id uuid,
  gbp_profile_id     uuid,
  grid_key           text NOT NULL,
  center_lat         numeric(9,6) NOT NULL,
  center_lng         numeric(9,6) NOT NULL,
  grid_size          integer NOT NULL,
  grid_spacing_m     integer NOT NULL,
  schedule           text NOT NULL DEFAULT 'monthly',
  status             text NOT NULL DEFAULT 'active',
  next_run_at        timestamptz NOT NULL,
  last_run_at        timestamptz,
  last_error         text,
  created_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT local_grid_monitors_tenant_key UNIQUE (client_id, id),
  CONSTRAINT local_grid_monitors_identity UNIQUE (client_id, keyword_normalized, grid_key),
  -- Removing the location or profile ends its grids; the runs stay.
  CONSTRAINT local_grid_monitors_location_fk FOREIGN KEY (client_id, client_location_id)
    REFERENCES public.client_locations (client_id, id) ON DELETE CASCADE,
  CONSTRAINT local_grid_monitors_profile_fk FOREIGN KEY (client_id, gbp_profile_id)
    REFERENCES public.gbp_profiles (client_id, id) ON DELETE CASCADE,
  CONSTRAINT local_grid_monitors_one_target CHECK (num_nonnulls(client_location_id, gbp_profile_id) = 1),
  CONSTRAINT local_grid_monitors_size CHECK (grid_size IN (3, 5, 7, 9)),
  CONSTRAINT local_grid_monitors_schedule CHECK (schedule IN ('weekly', 'monthly')),
  CONSTRAINT local_grid_monitors_status CHECK (status IN ('active', 'paused'))
);
CREATE INDEX IF NOT EXISTS idx_local_grid_monitors_due ON public.local_grid_monitors (next_run_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_local_grid_monitors_location ON public.local_grid_monitors (client_id, client_location_id);
CREATE INDEX IF NOT EXISTS idx_local_grid_monitors_profile ON public.local_grid_monitors (client_id, gbp_profile_id);
COMMENT ON TABLE public.local_grid_monitors IS 'A rank grid that repeats. Each run is paid.';

CREATE TABLE IF NOT EXISTS public.local_grid_attempts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  monitor_id  uuid,
  status      text NOT NULL DEFAULT 'running',
  cost_usd    numeric(10,4) NOT NULL DEFAULT 0,
  error       text,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  -- The cost stays on record when the grid is removed.
  CONSTRAINT local_grid_attempts_monitor_fk FOREIGN KEY (client_id, monitor_id)
    REFERENCES public.local_grid_monitors (client_id, id) ON DELETE SET NULL (monitor_id),
  CONSTRAINT local_grid_attempts_status CHECK (status IN ('running', 'complete', 'failed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS local_grid_attempts_one_open ON public.local_grid_attempts (monitor_id) WHERE status = 'running';
CREATE INDEX IF NOT EXISTS idx_local_grid_attempts_started ON public.local_grid_attempts (started_at);
CREATE INDEX IF NOT EXISTS idx_local_grid_attempts_monitor ON public.local_grid_attempts (client_id, monitor_id);

ALTER TABLE public.local_rank_runs ADD COLUMN IF NOT EXISTS monitor_id uuid;
ALTER TABLE public.local_rank_runs DROP CONSTRAINT IF EXISTS local_rank_runs_monitor_fk;
ALTER TABLE public.local_rank_runs ADD CONSTRAINT local_rank_runs_monitor_fk FOREIGN KEY (client_id, monitor_id)
  REFERENCES public.local_grid_monitors (client_id, id) ON DELETE SET NULL (monitor_id);
CREATE INDEX IF NOT EXISTS idx_local_rank_runs_monitor ON public.local_rank_runs (client_id, monitor_id) WHERE monitor_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.local_grid_point_results (
  client_id    uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  run_id       uuid NOT NULL,
  row_index    integer NOT NULL,
  col_index    integer NOT NULL,
  position     integer NOT NULL,
  title        text NOT NULL,
  place_id     text NOT NULL,
  category     text,
  rating       numeric(3,2),
  review_count integer,
  is_target    boolean NOT NULL DEFAULT false,
  PRIMARY KEY (run_id, row_index, col_index, position),
  CONSTRAINT local_grid_point_results_run_fk FOREIGN KEY (client_id, run_id)
    REFERENCES public.local_rank_runs (client_id, id) ON DELETE CASCADE,
  CONSTRAINT local_grid_point_results_position CHECK (position BETWEEN 1 AND 20)
);
CREATE INDEX IF NOT EXISTS idx_local_grid_point_results_client ON public.local_grid_point_results (client_id, run_id);
COMMENT ON TABLE public.local_grid_point_results IS 'The first 20 unpaid Google Maps listings at one grid point, the client''s and its competitors''.';

DROP TRIGGER IF EXISTS update_local_grid_monitors_updated_at ON public.local_grid_monitors;
CREATE TRIGGER update_local_grid_monitors_updated_at BEFORE UPDATE ON public.local_grid_monitors
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS local_grid_monitors_audit ON public.local_grid_monitors;
CREATE TRIGGER local_grid_monitors_audit AFTER INSERT OR UPDATE OR DELETE ON public.local_grid_monitors
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['local_grid_monitors', 'local_grid_attempts', 'local_grid_point_results'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Local SEO staff can read" ON public.%I', t);
    EXECUTE format($p$CREATE POLICY "Local SEO staff can read" ON public.%I FOR SELECT TO authenticated
      USING (client_id IN (SELECT public.fulfillment_module_client_ids('local_seo')))$p$, t);
  END LOOP;
END $$;

-- 10:00 UTC, early morning in the US.
CREATE OR REPLACE FUNCTION public.local_grid_next_run(_schedule text, _from timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = 'public' AS $$
  SELECT (date_trunc('day', _from AT TIME ZONE 'UTC') + CASE _schedule WHEN 'weekly' THEN interval '7 days' ELSE interval '1 month' END
          + interval '10 hours') AT TIME ZONE 'UTC';
$$;

-- Replaces a run's listings. _listings: [{row, col, items: [{position, title, place_id, category, rating, review_count, is_target}]}].
CREATE OR REPLACE FUNCTION public.local_grid_store_listings(_client_id uuid, _run_id uuid, _listings jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = 'public' AS $$
  DELETE FROM public.local_grid_point_results WHERE run_id = _run_id AND client_id = _client_id;
  INSERT INTO public.local_grid_point_results (client_id, run_id, row_index, col_index, position, title, place_id, category, rating, review_count, is_target)
  SELECT _client_id, _run_id, (p ->> 'row')::int, (p ->> 'col')::int, (i ->> 'position')::int, left(i ->> 'title', 300), i ->> 'place_id',
         left(i ->> 'category', 200), (i ->> 'rating')::numeric, (i ->> 'review_count')::int, COALESCE((i ->> 'is_target')::boolean, false)
    FROM jsonb_array_elements(_listings) p, jsonb_array_elements(p -> 'items') i
  ON CONFLICT DO NOTHING;
$$;

-- After a grid was measured by hand: keeps its listings and, with _schedule, repeats it.
CREATE OR REPLACE FUNCTION public.fulfillment_finish_measured_grid(
  _client_id uuid, _run_id uuid, _listings jsonb, _client_location_id uuid DEFAULT NULL, _schedule text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE
  r public.local_rank_runs;
  m public.local_grid_monitors;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  IF public.ff_agent_role() = 'verifier' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'A QA account checks work and cannot change records.');
  END IF;
  SELECT * INTO r FROM public.local_rank_runs WHERE id = _run_id AND client_id = _client_id AND collector = 'dataforseo-maps-grid';
  IF r.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The run was not found for this client.'); END IF;
  IF _listings IS NULL OR jsonb_typeof(_listings) <> 'array' OR jsonb_array_length(_listings) > 81 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'listings must be a list, one entry per grid point.');
  END IF;
  PERFORM public.local_grid_store_listings(_client_id, r.id, _listings);

  IF _schedule IS NOT NULL THEN
    IF _schedule NOT IN ('weekly', 'monthly') THEN PERFORM public.ff_fail('INVALID_INPUT', 'A grid repeats weekly or monthly.'); END IF;
    INSERT INTO public.local_grid_monitors (client_id, keyword, client_location_id, gbp_profile_id, grid_key, center_lat, center_lng,
      grid_size, grid_spacing_m, schedule, next_run_at, last_run_at, created_by)
    VALUES (_client_id, r.keyword, _client_location_id, CASE WHEN _client_location_id IS NULL THEN r.gbp_profile_id END, r.grid_key,
      r.center_lat, r.center_lng, r.grid_rows, r.grid_spacing_m, _schedule, public.local_grid_next_run(_schedule, now()), now(), auth.uid())
    ON CONFLICT ON CONSTRAINT local_grid_monitors_identity DO UPDATE SET
      schedule = EXCLUDED.schedule, status = 'active', next_run_at = EXCLUDED.next_run_at, last_run_at = EXCLUDED.last_run_at, last_error = NULL
    RETURNING * INTO m;
    UPDATE public.local_rank_runs SET monitor_id = m.id WHERE id = r.id;
  END IF;
  RETURN jsonb_build_object('monitor', CASE WHEN m.id IS NOT NULL THEN to_jsonb(m) - 'client_id' END);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_set_grid_monitor(_client_id uuid, _monitor_id uuid, _action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE m public.local_grid_monitors;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  IF public.ff_agent_role() = 'verifier' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'A QA account checks work and cannot change records.');
  END IF;
  IF _action IS NULL OR _action NOT IN ('pause', 'resume') THEN PERFORM public.ff_fail('INVALID_INPUT', 'The action is pause or resume.'); END IF;
  UPDATE public.local_grid_monitors SET
    status = CASE _action WHEN 'pause' THEN 'paused' ELSE 'active' END,
    -- Resuming never causes an immediate paid run unless one is overdue.
    next_run_at = CASE WHEN _action = 'resume' AND status = 'paused'
      THEN GREATEST(now(), public.local_grid_next_run(schedule, COALESCE(last_run_at, now()))) ELSE next_run_at END
  WHERE id = _monitor_id AND client_id = _client_id RETURNING * INTO m;
  IF m.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The repeating grid was not found for this client.'); END IF;
  RETURN jsonb_build_object('monitor', to_jsonb(m) - 'client_id');
END $$;

-- Who ranks across one run, strongest first: the client and at most 15 others.
CREATE OR REPLACE FUNCTION public.fulfillment_run_competitors(_client_id uuid, _run_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public' AS $$
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  RETURN (
    WITH b AS (
      SELECT place_id, min(title) title, bool_or(is_target) is_target, count(*) points_found, count(*) FILTER (WHERE position <= 3) top3,
             round(avg(position), 1) average_position, max(rating) rating, max(review_count) review_count,
             jsonb_object_agg(row_index || ':' || col_index, position) ranks
        FROM public.local_grid_point_results WHERE client_id = _client_id AND run_id = _run_id GROUP BY place_id
    ), o AS (
      SELECT *, row_number() OVER (PARTITION BY is_target ORDER BY top3 DESC, points_found DESC, average_position, title) n FROM b
    )
    SELECT jsonb_build_object('competitors', COALESCE(jsonb_agg(to_jsonb(o) - 'n' ORDER BY top3 DESC, points_found DESC, average_position, title), '[]'::jsonb))
      FROM o WHERE n <= 15);
END $$;

-- ---------------------------------------------------------------------------
-- The collector (service role only)
-- ---------------------------------------------------------------------------
-- The next due grid, with an open attempt; null when none is due or the month's budget is spent.
CREATE OR REPLACE FUNCTION public.local_grid_claim_due(_budget_usd numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE
  m public.local_grid_monitors;
  v_attempt uuid;
  v_place text;
BEGIN
  -- A collector that died leaves its attempt open.
  WITH dead AS (
    UPDATE public.local_grid_attempts SET status = 'failed', error = 'The run did not finish.', finished_at = now()
     WHERE status = 'running' AND started_at < now() - interval '15 minutes' RETURNING monitor_id)
  UPDATE public.local_grid_monitors SET last_error = 'The run did not finish.', next_run_at = now() + interval '1 day'
   WHERE id IN (SELECT monitor_id FROM dead);

  IF (SELECT COALESCE(sum(cost_usd), 0) FROM public.local_grid_attempts WHERE started_at >= date_trunc('month', now())) >= _budget_usd THEN
    RETURN NULL;
  END IF;
  SELECT * INTO m FROM public.local_grid_monitors lm
   WHERE lm.status = 'active' AND lm.next_run_at <= now() AND public.has_fulfillment_module(lm.client_id, 'local_seo')
     AND NOT EXISTS (SELECT 1 FROM public.local_grid_attempts a WHERE a.monitor_id = lm.id AND a.status = 'running')
   ORDER BY lm.next_run_at, lm.id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF m.id IS NULL THEN RETURN NULL; END IF;
  -- The Place ID is read now, so correcting it on the client account is enough.
  SELECT COALESCE(
    (SELECT l.google_place_id FROM public.client_locations l WHERE l.id = m.client_location_id),
    (SELECT COALESCE(g.google_place_id, l.google_place_id) FROM public.gbp_profiles g
       LEFT JOIN public.client_locations l ON l.id = g.client_location_id WHERE g.id = m.gbp_profile_id)) INTO v_place;
  INSERT INTO public.local_grid_attempts (client_id, monitor_id) VALUES (m.client_id, m.id) RETURNING id INTO v_attempt;
  RETURN to_jsonb(m) || jsonb_build_object('attempt_id', v_attempt, 'place_id', v_place);
END $$;

-- Records a finished run in one transaction. _points: [{row, col, lat, lng, rank}].
CREATE OR REPLACE FUNCTION public.local_grid_complete_attempt(_attempt_id uuid, _points jsonb, _listings jsonb, _cost_usd numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE
  a public.local_grid_attempts;
  m public.local_grid_monitors;
  v_run uuid;
BEGIN
  SELECT * INTO a FROM public.local_grid_attempts WHERE id = _attempt_id AND status = 'running' FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'attempt % is not open', _attempt_id; END IF;
  SELECT * INTO m FROM public.local_grid_monitors WHERE id = a.monitor_id;

  INSERT INTO public.local_rank_runs AS x (client_id, keyword, gbp_profile_id, monitor_id, snapshot_date, grid_key, grid_rows, grid_cols,
    grid_spacing_m, center_lat, center_lng, collector, points_recorded, points_found, average_position, best_position,
    data_source, first_discovered_on, verification_status)
  SELECT m.client_id, m.keyword, m.gbp_profile_id, m.id, CURRENT_DATE, m.grid_key, m.grid_size, m.grid_size,
    m.grid_spacing_m, m.center_lat, m.center_lng, 'dataforseo-maps-grid', count(*), count(p ->> 'rank'),
    round(avg((p ->> 'rank')::numeric), 2), min((p ->> 'rank')::int), 'dataforseo', CURRENT_DATE, 'provider_reported'
  FROM jsonb_array_elements(_points) p
  ON CONFLICT ON CONSTRAINT local_rank_runs_natural_key DO UPDATE SET
    monitor_id = EXCLUDED.monitor_id, points_recorded = EXCLUDED.points_recorded, points_found = EXCLUDED.points_found,
    average_position = EXCLUDED.average_position, best_position = EXCLUDED.best_position
  RETURNING x.id INTO v_run;

  DELETE FROM public.local_rank_grid_points WHERE run_id = v_run;
  INSERT INTO public.local_rank_grid_points (client_id, run_id, row_index, col_index, lat, lng, maps_position)
  SELECT m.client_id, v_run, (p ->> 'row')::int, (p ->> 'col')::int, (p ->> 'lat')::numeric, (p ->> 'lng')::numeric, (p ->> 'rank')::int
    FROM jsonb_array_elements(_points) p;
  PERFORM public.local_grid_store_listings(m.client_id, v_run, _listings);

  UPDATE public.local_grid_attempts SET status = 'complete', cost_usd = _cost_usd, finished_at = now() WHERE id = a.id;
  UPDATE public.local_grid_monitors SET last_run_at = now(), last_error = NULL, next_run_at = public.local_grid_next_run(schedule, now()) WHERE id = m.id;
  RETURN v_run;
END $$;

-- Nothing is saved; the grid is tried again in a day.
CREATE OR REPLACE FUNCTION public.local_grid_fail_attempt(_attempt_id uuid, _error text, _cost_usd numeric)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = 'public' AS $$
  WITH a AS (
    UPDATE public.local_grid_attempts SET status = 'failed', error = left(_error, 500), cost_usd = _cost_usd, finished_at = now()
     WHERE id = _attempt_id AND status = 'running' RETURNING monitor_id)
  UPDATE public.local_grid_monitors SET last_error = left(_error, 500), next_run_at = now() + interval '1 day'
   WHERE id IN (SELECT monitor_id FROM a);
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'local_grid_store_listings(uuid, uuid, jsonb)', 'local_grid_claim_due(numeric)',
    'local_grid_complete_attempt(uuid, jsonb, jsonb, numeric)', 'local_grid_fail_attempt(uuid, text, numeric)',
    'local_grid_next_run(text, timestamptz)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'fulfillment_finish_measured_grid(uuid, uuid, jsonb, uuid, text)', 'fulfillment_set_grid_monitor(uuid, uuid, text)',
    'fulfillment_run_competitors(uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- Every 5 minutes, and it calls out only when a grid is due. Stop it with:
--   select cron.unschedule('local-grid-collector');
SELECT cron.unschedule('local-grid-collector') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'local-grid-collector');
SELECT cron.schedule('local-grid-collector', '*/5 * * * *', $cron$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url') || '/functions/v1/local-grid-collector',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key'),
      'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000)
  WHERE EXISTS (SELECT 1 FROM public.local_grid_monitors WHERE status = 'active' AND next_run_at <= now());
$cron$);
