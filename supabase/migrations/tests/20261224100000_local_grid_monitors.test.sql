-- Runs on Dev inside a transaction that is always rolled back. Ends with the exception 'ALL PASSED'.
DO $$
DECLARE
  v_maker uuid; v_qa uuid; v_client uuid; v_loc uuid; v_run uuid; v_mon uuid; r jsonb; v_att uuid; v_run2 uuid;
  v_pts jsonb := '[{"row":0,"col":0,"lat":43.2,"lng":-71.5,"rank":2},{"row":0,"col":1,"lat":43.2,"lng":-71.4,"rank":null}]';
  v_list jsonb := '[{"row":0,"col":0,"items":[{"position":1,"title":"Rival","place_id":"rival","rating":4.5,"review_count":9},{"position":2,"title":"Us","place_id":"us","is_target":true}]},{"row":0,"col":1,"items":[{"position":1,"title":"Rival","place_id":"rival"}]}]';
BEGIN
  SELECT a.user_id, ac.client_id INTO v_maker, v_client FROM public.fulfillment_agents a
    JOIN public.fulfillment_agent_clients ac ON ac.agent_user_id = a.user_id
   WHERE a.role = 'maker' AND a.status = 'active' AND public.has_fulfillment_module(ac.client_id, 'local_seo') LIMIT 1;
  SELECT user_id INTO v_qa FROM public.fulfillment_agents WHERE role = 'verifier' AND status = 'active' LIMIT 1;
  INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES (v_qa, v_client) ON CONFLICT DO NOTHING;
  UPDATE public.local_grid_monitors SET status = 'paused';
  DELETE FROM public.local_grid_attempts;
  INSERT INTO public.client_locations (client_id, label, google_place_id) VALUES (v_client, 'zz grid', 'us') RETURNING id INTO v_loc;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_maker, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.fulfillment_record_local_rank_run(v_client, CURRENT_DATE, 3, 3, 43.2, -71.5, 'dataforseo-maps-grid', v_pts, NULL, 'zz kw', 'dfs:zz', 1000);
  v_run := (r #>> '{run,id}')::uuid;
  r := public.fulfillment_finish_measured_grid(v_client, v_run, v_list, v_loc, NULL);
  ASSERT r -> 'monitor' = 'null'::jsonb, 'a one-off makes no monitor';
  r := public.fulfillment_finish_measured_grid(v_client, v_run, v_list, v_loc, 'monthly');
  v_mon := (r #>> '{monitor,id}')::uuid;
  ASSERT (r #>> '{monitor,next_run_at}')::timestamptz > now() + interval '27 days', 'next run in a month';
  ASSERT (public.fulfillment_finish_measured_grid(v_client, v_run, v_list, v_loc, 'monthly') #>> '{monitor,id}')::uuid = v_mon, 'same grid, same monitor';
  r := public.fulfillment_run_competitors(v_client, v_run) -> 'competitors';
  ASSERT jsonb_array_length(r) = 2 AND r #>> '{0,title}' = 'Rival' AND (r #>> '{0,points_found}')::int = 2 AND (r #>> '{1,ranks,0:0}')::int = 2, 'competitors: ' || r;
  ASSERT (SELECT count(*) FROM public.local_grid_monitors WHERE id = v_mon) = 1, 'agent reads its client''s monitor';
  ASSERT public.fulfillment_set_grid_monitor(v_client, v_mon, 'pause') #>> '{monitor,status}' = 'paused', 'pause';
  ASSERT (public.fulfillment_set_grid_monitor(v_client, v_mon, 'resume') #>> '{monitor,next_run_at}')::timestamptz > now() + interval '27 days', 'resume does not run now';
  BEGIN PERFORM public.local_grid_claim_due(25); RAISE EXCEPTION 'bad: staff claimed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.local_grid_monitors SET schedule = 'weekly'; RAISE EXCEPTION 'bad: direct write';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_qa, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.fulfillment_set_grid_monitor(v_client, v_mon, 'pause'); RAISE EXCEPTION 'bad: verifier';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|FORBIDDEN|%', SQLERRM; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  ASSERT (SELECT count(*) FROM public.local_grid_monitors) = 0, 'a stranger reads nothing';
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  ASSERT public.local_grid_claim_due(25) IS NULL, 'nothing due';
  UPDATE public.local_grid_monitors SET next_run_at = now() WHERE id = v_mon;
  ASSERT public.local_grid_claim_due(0) IS NULL, 'no budget, no run';
  r := public.local_grid_claim_due(25); v_att := (r ->> 'attempt_id')::uuid;
  ASSERT (r ->> 'id')::uuid = v_mon AND r ->> 'place_id' = 'us', 'claimed';
  ASSERT public.local_grid_claim_due(25) IS NULL, 'not claimed twice';
  PERFORM public.local_grid_fail_attempt(v_att, 'balance', 0.01);
  ASSERT (SELECT last_error = 'balance' AND next_run_at BETWEEN now() + interval '23 hours' AND now() + interval '25 hours' FROM public.local_grid_monitors WHERE id = v_mon), 'retry in a day';
  UPDATE public.local_grid_monitors SET next_run_at = now() WHERE id = v_mon;
  v_att := (public.local_grid_claim_due(25) ->> 'attempt_id')::uuid;
  v_run2 := public.local_grid_complete_attempt(v_att, v_pts, v_list, 0.05);
  ASSERT v_run2 = v_run, 'same day replaces the same run';
  ASSERT (SELECT points_recorded = 2 AND points_found = 1 AND monitor_id = v_mon FROM public.local_rank_runs WHERE id = v_run), 'run figures';
  ASSERT (SELECT count(*) FROM public.local_rank_grid_points WHERE run_id = v_run) = 2, 'points replaced';
  ASSERT (SELECT last_error IS NULL AND next_run_at > now() + interval '27 days' FROM public.local_grid_monitors WHERE id = v_mon), 'next month';
  UPDATE public.local_grid_monitors SET next_run_at = now() WHERE id = v_mon;
  ASSERT public.local_grid_claim_due(0.06) IS NULL, 'budget counts what was spent';
  v_att := (public.local_grid_claim_due(25) ->> 'attempt_id')::uuid;
  UPDATE public.local_grid_attempts SET started_at = now() - interval '16 minutes' WHERE id = v_att;
  ASSERT public.local_grid_claim_due(25) IS NULL, 'a dead run is closed, not repeated at once';
  ASSERT (SELECT last_error = 'The run did not finish.' FROM public.local_grid_monitors WHERE id = v_mon), 'dead run is reported';
  UPDATE public.local_grid_monitors SET next_run_at = now() WHERE id = v_mon;
  UPDATE public.client_fulfillment_modules SET effective_to = CURRENT_DATE - 1 WHERE client_id = v_client AND module_key = 'local_seo';
  ASSERT public.local_grid_claim_due(25) IS NULL, 'module off, no run';
  DELETE FROM public.client_locations WHERE id = v_loc;
  ASSERT NOT EXISTS (SELECT 1 FROM public.local_grid_monitors WHERE id = v_mon), 'location gone, grid gone';
  ASSERT EXISTS (SELECT 1 FROM public.local_rank_runs WHERE id = v_run AND monitor_id IS NULL), 'history stays';
  RAISE EXCEPTION 'ALL PASSED';
END $$;
