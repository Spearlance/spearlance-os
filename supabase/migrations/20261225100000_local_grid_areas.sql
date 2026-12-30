-- The name of the place a rank grid is centred on, such as "Jacksonville, FL".
-- One name per client and centre: every run and repeating grid with that centre
-- shows it, past and future, so nothing is copied onto the runs.
--
-- Additive. Read through RLS, written by fulfillment_name_grid_area.
-- Down: supabase/migrations/down/20261225100000_local_grid_areas.down.sql
-- Test: supabase/migrations/tests/20261225100000_local_grid_areas.test.sql

CREATE TABLE IF NOT EXISTS public.local_grid_areas (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  center_lat numeric(9,6) NOT NULL,
  center_lng numeric(9,6) NOT NULL,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT local_grid_areas_centre UNIQUE (client_id, center_lat, center_lng),
  CONSTRAINT local_grid_areas_name CHECK (length(name) BETWEEN 1 AND 80 AND name = btrim(name))
);

DROP TRIGGER IF EXISTS update_local_grid_areas_updated_at ON public.local_grid_areas;
CREATE TRIGGER update_local_grid_areas_updated_at BEFORE UPDATE ON public.local_grid_areas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS local_grid_areas_audit ON public.local_grid_areas;
CREATE TRIGGER local_grid_areas_audit AFTER INSERT OR UPDATE OR DELETE ON public.local_grid_areas
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

REVOKE ALL ON public.local_grid_areas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.local_grid_areas TO authenticated;
ALTER TABLE public.local_grid_areas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Local SEO staff can read" ON public.local_grid_areas;
CREATE POLICY "Local SEO staff can read" ON public.local_grid_areas FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('local_seo')));

-- Names the centre of a run. With _only_if_missing a name on record is kept.
CREATE OR REPLACE FUNCTION public.fulfillment_name_grid_area(_client_id uuid, _run_id uuid, _name text, _only_if_missing boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE
  r public.local_rank_runs;
  v_name text := btrim(_name);
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  IF public.ff_agent_role() = 'verifier' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'A QA account checks work and cannot change records.');
  END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 80 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give a location name of at most 80 characters.');
  END IF;
  SELECT * INTO r FROM public.local_rank_runs WHERE id = _run_id AND client_id = _client_id;
  IF r.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The run was not found for this client.'); END IF;
  IF r.center_lat IS NULL OR r.center_lng IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'This run has no grid centre on record.');
  END IF;
  INSERT INTO public.local_grid_areas AS a (client_id, center_lat, center_lng, name)
  VALUES (_client_id, r.center_lat, r.center_lng, v_name)
  ON CONFLICT ON CONSTRAINT local_grid_areas_centre DO UPDATE SET name = EXCLUDED.name WHERE NOT _only_if_missing AND a.name <> EXCLUDED.name;
  RETURN jsonb_build_object('area_name', (SELECT name FROM public.local_grid_areas
    WHERE client_id = _client_id AND center_lat = r.center_lat AND center_lng = r.center_lng));
END $$;
REVOKE ALL ON FUNCTION public.fulfillment_name_grid_area(uuid, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_name_grid_area(uuid, uuid, text, boolean) TO authenticated;
