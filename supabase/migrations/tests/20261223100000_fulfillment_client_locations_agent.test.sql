-- Runs on Dev inside a transaction that is always rolled back. Needs one maker
-- agent and one verifier agent in Dev. Ends with the exception 'ALL PASSED'.
DO $$
DECLARE
  v_maker uuid; v_qa uuid; v_client uuid; v_other uuid := gen_random_uuid(); v_loc uuid; r jsonb;
BEGIN
  SELECT a.user_id, ac.client_id INTO v_maker, v_client FROM public.fulfillment_agents a
    JOIN public.fulfillment_agent_clients ac ON ac.agent_user_id = a.user_id WHERE a.role = 'maker' AND a.status = 'active' LIMIT 1;
  SELECT user_id INTO v_qa FROM public.fulfillment_agents WHERE role = 'verifier' AND status = 'active' LIMIT 1;
  INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES (v_qa, v_client) ON CONFLICT DO NOTHING;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_maker, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.fulfillment_save_client_location(v_client, '{"label":"zz test","google_place_id":"ChIJzzTEST0001","city":" "}');
  v_loc := (r #>> '{location,id}')::uuid;
  ASSERT (r ->> 'created')::boolean AND r #>> '{location,city}' IS NULL, 'add';
  r := public.fulfillment_save_client_location(v_client, '{"phone":"603-555-0100","hours":{"mon":[{"open":"08:00","close":"17:00"}]}}', v_loc);
  ASSERT r #>> '{location,phone}' = '603-555-0100' AND NOT (r ->> 'created')::boolean, 'fill blanks';
  r := public.fulfillment_save_client_location(v_client, '{"phone":"603-555-0100"}', v_loc);
  BEGIN PERFORM public.fulfillment_save_client_location(v_client, '{"phone":"603-555-0199"}', v_loc); RAISE EXCEPTION 'bad: replaced phone';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|APPROVAL_REQUIRED|%', SQLERRM; END;
  BEGIN PERFORM public.fulfillment_save_client_location(v_client, '{"hours":{}}', v_loc); RAISE EXCEPTION 'bad: replaced hours';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|APPROVAL_REQUIRED|%', SQLERRM; END;
  BEGIN PERFORM public.fulfillment_save_client_location(v_client, '{"is_primary":"true","city":"x"}', v_loc); RAISE EXCEPTION 'bad: primary';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|INVALID_INPUT|%', SQLERRM; END;
  BEGIN PERFORM public.fulfillment_save_client_location(v_client, '{"label":"zz two","google_place_id":"ChIJzzTEST0001"}'); RAISE EXCEPTION 'bad: duplicate place';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|CONFLICT|%', SQLERRM; END;
  BEGIN PERFORM public.fulfillment_list_client_locations(v_other); RAISE EXCEPTION 'bad: other client';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|FORBIDDEN|%', SQLERRM; END;
  ASSERT (public.fulfillment_list_client_locations(v_client) ->> 'can_write')::boolean, 'maker can write';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_qa, 'role', 'authenticated')::text, true);
  ASSERT NOT (public.fulfillment_list_client_locations(v_client) ->> 'can_write')::boolean, 'verifier reads only';
  BEGIN PERFORM public.fulfillment_save_client_location(v_client, '{"label":"zz qa","city":"x"}'); RAISE EXCEPTION 'bad: verifier wrote';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'FF|FORBIDDEN|%', SQLERRM; END;

  SET LOCAL ROLE anon;
  BEGIN PERFORM public.fulfillment_list_client_locations(v_client); RAISE EXCEPTION 'bad: anon';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE EXCEPTION 'ALL PASSED';
END $$;
