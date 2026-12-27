-- Run as postgres after migration. No paid requests and no client record writes.
begin transaction read only;
do $test$
declare
  helper regprocedure := 'public.eve_search_intelligence(uuid,date,date,text)'::regprocedure;
  overview regprocedure := 'public.fulfillment_ai_visibility_overview(uuid,date,date,text)'::regprocedure;
  target uuid;
  window_end date;
  result jsonb;
  records bigint;
  classified bigint;
begin
  if has_function_privilege('anon',helper,'execute')
     or has_function_privilege('authenticated',helper,'execute')
     or not has_function_privilege('service_role',helper,'execute')
     or has_function_privilege('anon',overview,'execute')
     or not has_function_privilege('authenticated',overview,'execute') then
    raise exception 'Unexpected function access';
  end if;
  if position('ff_require_module(' in pg_get_functiondef(overview))=0
     or position('eve_search_intelligence(' in pg_get_functiondef(overview))=0 then
    raise exception 'Overview must both enforce access and include Eve results';
  end if;

  if has_table_privilege('anon','pulse_private.measured_answers','select')
     or has_table_privilege('authenticated','pulse_private.measured_answers','select')
     or has_table_privilege('anon','pulse_private.measured_brands','select')
     or has_table_privilege('authenticated','pulse_private.measured_brands','select') then
    raise exception 'Private report views must stay internal';
  end if;
  if exists(select 1 from pulse_private.measured_answers o
      where o.data_source='dataforseo_queue' and o.client_mention is distinct from
        exists(select 1 from pulse_private.measured_brands b where b.client_id=o.client_id
               and b.observation_id=o.id and b.client_mention)) then
    raise exception 'Review labels and observation counts disagree';
  end if;

  if public.eve_search_intelligence(null) is not null then
    raise exception 'No tenant supplied';
  end if;
  select o.client_id, max(o.snapshot_date) into target,window_end
    from pulse_private.measured_answers o
    where public.has_fulfillment_module(o.client_id,'ai_visibility')
    group by o.client_id order by count(*) desc limit 1;
  if target is null then
    raise notice 'No active AI samples, permissions checked';
    return;
  end if;

  result:=public.eve_search_intelligence(target,window_end,window_end,null);
  if (result #>> '{comparison,pairs}')::int is distinct from 0
     or jsonb_array_length(result->'competitor_changes') is distinct from 0
     or jsonb_array_length(result->'lost_mentions') is distinct from 0 then
    raise exception 'One measurement day cannot establish change';
  end if;
  if public.eve_search_intelligence(target,window_end,window_end-1,null) is not null then
    raise exception 'Unexpected data outside the valid reporting period';
  end if;
  result:=public.eve_search_intelligence(target,window_end-179,window_end,'chatgpt');
  select count(*) into records from pulse_private.measured_answers o
    where o.client_id=target and o.ai_platform='chatgpt' and o.response_status='ok'
      and o.snapshot_date between window_end-179 and window_end and o.client_mention;
  select coalesce(sum((e->>'answers')::bigint),0) into classified
    from jsonb_array_elements(result->'sentiment_on_client_mentions') e;
  if classified<>records then
    raise exception 'One sentiment decision is required per observed client mention';
  end if;
  if exists (
    select 1 from jsonb_array_elements(result->'sources_in_answers_missing_client') e
    where not exists (
      select 1 from pulse_private.measured_answers o
      where o.client_id=target and o.id=(e->>'observation_id')::uuid and not o.client_mention
        and o.ai_platform='chatgpt' and o.response_status='ok'
        and o.snapshot_date between window_end-179 and window_end
    )
  ) then
    raise exception 'Source gap references another tenant, date, platform, or a client mention';
  end if;
end $test$;
rollback;
