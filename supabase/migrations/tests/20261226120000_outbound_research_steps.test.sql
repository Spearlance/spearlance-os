-- Run with the worker stopped. The fixtures and temporary flag changes roll back.
begin;
lock table sales_research.pilot, sales_research.days, sales_research.steps in access exclusive mode;
do $$
declare
  web_role text;
begin
  if exists (select from sales_research.days) or not exists
    (select from sales_research.pilot where not enabled and reserved = 0 and not frozen) then
    raise exception 'Run this test on an empty pilot ledger';
  end if;
  foreach web_role in array array['anon','authenticated'] loop
    if has_schema_privilege(web_role,'sales_research','USAGE')
       or has_table_privilege(web_role,'sales_research.pilot','SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege(web_role,'sales_research.steps','SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege(web_role,'sales_research.days','SELECT,INSERT,UPDATE,DELETE')
       or has_function_privilege(web_role,'public.sales_research_claim(date,text,text,text,integer,integer,uuid)','EXECUTE')
       or has_function_privilege(web_role,'public.sales_research_finish(date,text,text,uuid,jsonb,integer)','EXECUTE') then
      raise exception 'Unexpected research access';
    end if;
  end loop;
end $$;
update public.feature_flags set enabled = false where key = 'outbound_sales';
set local role service_role;
do $$
declare d date := (clock_timestamp() at time zone 'UTC')::date;
begin
  begin
    perform public.sales_research_claim(d,repeat('a',64),repeat('b',64),'eve',100,1000,gen_random_uuid());
    raise exception 'Disabled flag permitted claim';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sales_research_finish(d,repeat('a',64),repeat('b',64),gen_random_uuid(),'{}',0);
    raise exception 'Disabled flag permitted finish';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.feature_flags set enabled = true where key = 'outbound_sales';
set local role service_role;
do $
declare d date := (clock_timestamp() at time zone 'UTC')::date;
begin
  begin
    perform public.sales_research_claim(d,repeat('a',64),repeat('e',64),'eve',10,1000,gen_random_uuid());
    raise exception 'Paused pilot accepted a claim';
  exception when insufficient_privilege then null; end;
  if has_column_privilege('service_role','sales_research.pilot','enabled','UPDATE')
     or has_column_privilege('service_role','sales_research.pilot','max_micros','UPDATE') then
    raise exception 'Worker can change the pilot settings';
  end if;
end $;
reset role;
-- Keep a prior reservation after daily cleanup.
update sales_research.pilot set enabled = true, max_micros = 1150, reserved = 150;
savepoint check_cap;
set local role service_role;
do $
declare d date := (clock_timestamp() at time zone 'UTC')::date;
begin
  begin
    update sales_research.pilot set reserved = 0;
    raise exception 'Reservation cleared';
  exception when insufficient_privilege then null; end;
  if public.sales_research_claim(d,repeat('a',64),repeat('e',64),'eve',1001,2000,gen_random_uuid())->>'status' is distinct from 'budget' then
    raise exception 'Cumulative allowance exceeded';
  end if;
end $;
rollback to savepoint check_cap;
release savepoint check_cap;
set local role service_role;
do $$
declare
  d date := (clock_timestamp() at time zone 'UTC')::date;
  campaign text := repeat('a',64);
  step text := repeat('b',64);
  token uuid := gen_random_uuid();
  a jsonb;
begin
  begin
    perform public.sales_research_claim(d-1,campaign,step,'eve',100,1000,token);
    raise exception 'Stale date accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sales_research_claim(d,campaign,step,'eve',100,5000001,token);
    raise exception 'Limit above five dollars accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sales_research_claim(d,campaign,step,'eve',-1,1000,token);
    raise exception 'Negative reservation accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sales_research_claim(d,campaign,step,'eve',0,1000,token);
    raise exception 'Paid call bypassed reservation';
  exception when invalid_parameter_value then null; end;
  -- Simulate yesterday's completed and interrupted calls.
  insert into sales_research.days(day,campaign,max_micros) values(d-1,campaign,1000);
  insert into sales_research.steps(day,operation_key,kind,token,micros,finished_at,result)
    values(d-1,repeat('1',64),'save',gen_random_uuid(),0,now(),'{}'),
          (d-1,repeat('2',64),'find',gen_random_uuid(),50,null,null);
  a := public.sales_research_claim(d,campaign,step,'eve',100,1000,token);
  if a is distinct from '{"status":"claimed","reserved":100}'::jsonb then raise exception 'Claim failed'; end if;
  if exists (select from sales_research.steps where day < d and result is not null) then
    raise exception 'Expired payload retained';
  end if;
  if public.sales_research_claim(d,campaign,repeat('2',64),'find',50,1000,token)->>'status' is distinct from 'pending'
    or public.sales_research_claim(d,campaign,step,'eve',100,1000,token)->>'status' is distinct from 'pending'
    or public.sales_research_claim(d,campaign,step,'eve',100,1000,gen_random_uuid())->>'status' is distinct from 'pending' then
    raise exception 'Uncertain request reacquired';
  end if;
  begin
    perform public.sales_research_claim(d,campaign,step,'eve',100,1100,token);
    raise exception 'Limit changed';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sales_research_claim(d,repeat('c',64),step,'eve',100,1000,token);
    raise exception 'Campaign changed';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sales_research_claim(d,campaign,step,'eve',1,1000,token);
    raise exception 'Operation allowance changed';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sales_research_finish(d,campaign,step,gen_random_uuid(),'{}',20);
    raise exception 'Wrong token accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sales_research_finish(d,campaign,step,token,jsonb_build_array(repeat('x',4194304)),20);
    raise exception 'Oversize accepted';
  exception when invalid_parameter_value then null; end;
  a := public.sales_research_finish(d,campaign,step,token,'{"note":"ok"}',20);
  if a is distinct from '{"status":"done"}'::jsonb then raise exception 'Finish failed'; end if;
  begin
    perform public.sales_research_finish(d,campaign,step,token,'{}',20);
    raise exception 'Result overwritten';
  exception when invalid_parameter_value then null; end;
  a := public.sales_research_claim(d,campaign,step,'eve',100,1000,gen_random_uuid());
  if a is distinct from '{"status":"done","reserved":100,"result":{"note":"ok"}}'::jsonb then
    raise exception 'Replay failed';
  end if;
  for i in 1..10 loop
    a := public.sales_research_claim(d,campaign,lpad(i::text,64,'0'),'verify',10,1000,gen_random_uuid());
    if a->>'status' is distinct from 'claimed' then raise exception 'Verification cap too low'; end if;
  end loop;
  if public.sales_research_claim(d,campaign,repeat('3',64),'verify',10,1000,token)->>'status' is distinct from 'budget' then
    raise exception 'Too many verifications';
  end if;
  if public.sales_research_claim(d,campaign,repeat('4',64),'apify',801,1000,token)->>'status' is distinct from 'budget' then
    raise exception 'Budget exceeded';
  end if;
  perform public.sales_research_claim(d,campaign,repeat('5',64),'decision',0,1000,token);
  perform public.sales_research_finish(d,campaign,repeat('5',64),token,'[]',null);
  a := public.sales_research_claim(d,campaign,repeat('6',64),'apify',800,1000,token);
  if a is distinct from '{"status":"claimed","reserved":1000}'::jsonb then raise exception 'Exact cap failed'; end if;
  if public.sales_research_finish(d,campaign,repeat('6',64),token,'{}',801)->>'status' is distinct from 'budget'
    or public.sales_research_claim(d,campaign,repeat('7',64),'save',0,1000,token)->>'status' is distinct from 'budget' then
    raise exception 'Overspend did not close the ledger';
  end if;
end $$;
reset role;
do $
begin
  if not exists (select from sales_research.pilot where frozen and reserved = 1151) then
    raise exception 'Overage did not freeze the pilot';
  end if;
  begin
    update sales_research.pilot set frozen = false;
    raise exception 'Pilot freeze cleared';
  exception when insufficient_privilege then null; end;
end $;
rollback;
select 'passed' as sales_research;
