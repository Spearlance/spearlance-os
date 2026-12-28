-- Run on dev only. Create an ordinary client, an administrator and two
-- distinct clients. All fixture changes are discarded, including audit rows.
begin;
do $test$
declare
  staff uuid := gen_random_uuid();
  viewer uuid := gen_random_uuid();
  tenant uuid := gen_random_uuid();
  other_tenant uuid := gen_random_uuid();
  item uuid;
  question uuid;
  prompt text := 'Where can I add an extra bedroom?';
  result jsonb;
  shared jsonb;
  marker text := gen_random_uuid()::text;
begin
  if has_function_privilege('anon','public.pulse_customer_fit_map(uuid,date,date)','execute')
     or has_function_privilege('anon','pulse_private.customer_fit_map(uuid,date,date)','execute') then
    raise exception 'An anonymous role can call the live map';
  end if;
  insert into auth.users(id,email,raw_app_meta_data)
    values(staff,staff::text||'@example.invalid','{"role":"admin"}'::jsonb),
          (viewer,viewer::text||'@example.invalid','{"role":"client"}'::jsonb);
  insert into public.clients(id,name,status,access_locked)
    values(tenant,'Fit test '||tenant,'active',false),(other_tenant,'Fit test '||other_tenant,'active',false);
  update public.profiles set associated_client_ids=array[tenant] where id=viewer;
  insert into public.client_fulfillment_modules(client_id,module_key,state)
    values(tenant,'aeo','active'),(tenant,'ai_visibility','active');

  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'role','authenticated')::text,true);
  set local role authenticated;
  insert into public.customer_fit_scenarios(client_id,service,situation)
    values(tenant,'Hidden',marker || '-private');
  insert into public.customer_fit_scenarios(client_id,service,segment,situation,pulse_visible,
    evidence,ideal_fit,exclusions,limits,budget,alternatives,owner_question,test_prompt,track_prompt)
    values(tenant,'Consultation','Homeowners',marker,true,'Internal','Internal','Internal',
      'Internal','Internal','Internal','Internal',prompt,true) returning id into item;
  reset role;
  select q.id into strict question from public.ai_tracked_questions q
    where q.customer_fit_scenario_id=item and q.client_id=tenant;
  insert into public.ai_query_observations
    (client_id,tracked_question_id,record_key,ai_prompt,locale,response_status,
     verification_status,snapshot_date,observed_at,ai_platform)
  select tenant,question,'fit-test/'||gen_random_uuid(),t.content,t.region,t.state,t.verification,
    current_date-t.days_ago,now(), 'chatgpt' from (values
    (prompt,'en-US','ok','provider_reported',0),
    ('Another question','en-US','ok','verified',0),
    (prompt,'en-CA','ok','verified',0),
    (prompt,'en-US','failed','verified',0),
    (prompt,'en-US','ok','needs_review',0),
    (prompt,'en-US','ok','verified',1)
  ) t(content,region,state,verification,days_ago);
  set local role authenticated;

  perform set_config('request.jwt.claim.sub',viewer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',viewer,'role','authenticated')::text,true);
  if exists (select 1 from public.customer_fit_scenarios where id=item) then
    raise exception 'Client can read internal rows';
  end if;
  result := public.pulse_customer_fit_map(tenant,current_date,current_date);
  if result->>'client' is distinct from tenant::text or result::text like '%'||marker||'-private%' then
    raise exception 'Wrong account or hidden record';
  end if;
  select value into strict shared from jsonb_array_elements(result->'rows') where value->>'situation'=marker;
  if (shared - 'id') is distinct from jsonb_build_object('service','Consultation','segment','Homeowners',
       'situation',marker,'confirmed',false,'answers',1)
     or (shared->>'id') !~ '^[0-9]+$' or shared->>'id' is null then
    raise exception 'Unexpected private field, status or identifier';
  end if;
  begin
    perform public.pulse_customer_fit_map(other_tenant,current_date,current_date);
    raise exception 'Another account was readable';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.pulse_customer_fit_map(tenant,current_date,current_date-1);
    raise exception 'Reversed dates were accepted';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',viewer,'role','authenticated','is_anonymous',true)::text,true);
  begin
    perform public.pulse_customer_fit_map(tenant,current_date,current_date);
    raise exception 'Anonymous session was accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',viewer,'role','authenticated')::text,true);
  reset role;
  update public.clients set access_locked=true where id=tenant;
  set local role authenticated;
  begin
    perform public.pulse_customer_fit_map(tenant,current_date,current_date);
    raise exception 'Locked account was accepted';
  exception when insufficient_privilege then null;
  end;
  reset role;
  update public.clients set access_locked=false where id=tenant;
  update public.client_fulfillment_modules set state='paused' where client_id=tenant and module_key='ai_visibility';
  set local role authenticated;
  result := public.pulse_customer_fit_map(tenant,current_date,current_date);
  if result->'rows'->0->'answers' is distinct from 'null'::jsonb then
    raise exception 'AI visibility access ignored';
  end if;
  reset role;
  update public.client_fulfillment_modules set state='paused' where client_id=tenant and module_key='aeo';
  set local role authenticated;
  result := public.pulse_customer_fit_map(tenant,current_date,current_date);
  if result->'rows' is distinct from '[]'::jsonb then raise exception 'AEO access ignored'; end if;
  reset role;
end;
$test$;
rollback;
