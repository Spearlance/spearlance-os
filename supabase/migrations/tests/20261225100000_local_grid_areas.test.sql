-- Runs on Dev inside a transaction that is always rolled back. Ends with the exception 'ALL PASSED'.
DO $$
DECLARE v_maker uuid; v_qa uuid; v_client uuid; v_run uuid;
  v_pts jsonb := '[{"row":0,"col":0,"lat":10.1,"lng":-71.5,"rank":2}]';
BEGIN
  SELECT a.user_id, ac.client_id INTO v_maker, v_client FROM public.fulfillment_agents a
    JOIN public.fulfillment_agent_clients ac ON ac.agent_user_id = a.user_id
   WHERE a.role = 'maker' AND a.status = 'active' AND public.has_fulfillment_module(ac.client_id, 'local_seo') LIMIT 1;
  SELECT user_id INTO v_qa FROM public.fulfillment_agents WHERE role = 'verifier' AND status = 'active' LIMIT 1;
  INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES (v_qa, v_client) ON CONFLICT DO NOTHING;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_maker, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_run := (public.fulfillment_record_local_rank_run(v_client, CURRENT_DATE, 3, 3, 10.1, -71.5, 'dataforseo-maps-grid', v_pts, NULL, 'zz kw', 'dfs:zz', 1000) #>> '{run,id}')::uuid;
  ASSERT public.fulfillment_name_grid_area(v_client, v_run, ' Concord, NH ', true) ->> 'area_name' = 'Concord, NH', 'named';
  ASSERT public.fulfillment_name_grid_area(v_client, v_run, 'Other', true) ->> 'area_name' = 'Concord, NH', 'a name on record is kept';
  ASSERT public.fulfillment_name_grid_area(v_client, v_run, 'Downtown', false) ->> 'area_name' = 'Downtown', 'renamed';
  ASSERT (SELECT count(*) FROM public.local_grid_areas WHERE center_lat = 10.1) = 1, 'one name per centre';
  BEGIN PERFORM public.fulfillment_name_grid_area(v_client, v_run, '  '); RAISE EXCEPTION 'bad: blank';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|INVALID_INPUT|%', SQLERRM; END;
  BEGIN DELETE FROM public.local_grid_areas; RAISE EXCEPTION 'bad: direct write';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_qa, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.fulfillment_name_grid_area(v_client, v_run, 'QA'); RAISE EXCEPTION 'bad: verifier';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|FORBIDDEN|%', SQLERRM; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  ASSERT (SELECT count(*) FROM public.local_grid_areas) = 0, 'a stranger reads nothing';
  BEGIN PERFORM public.fulfillment_name_grid_area(v_client, v_run, 'X'); RAISE EXCEPTION 'bad: stranger';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|%', SQLERRM; END;
  RESET ROLE;
  RAISE EXCEPTION 'ALL PASSED';
END $$;
