-- Dev only. Exercise authenticated callers against synthetic leads and discard all changes.
begin;
set local time zone 'UTC';
do $test$
declare
  staff uuid := gen_random_uuid();
  viewer uuid := gen_random_uuid();
  tenant uuid := gen_random_uuid();
  other_tenant uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  other_item uuid := gen_random_uuid();
  original timestamptz := now() - interval '1 minute';
  stamp timestamptz;
  report jsonb;
  bad record;
  scenario text;
begin
  if has_function_privilege('anon','public.pulse_lead_report(uuid,date,date,integer,text)','execute')
     or has_function_privilege('anon','public.set_pulse_lead_reporting(uuid,boolean)','execute')
     or has_function_privilege('anon','public.review_pulse_lead(uuid,uuid,timestamptz,text,numeric)','execute') then
    raise exception 'Public role can access lead reporting';
  end if;
  insert into auth.users(id,email,raw_app_meta_data) values
    (staff,staff::text||'@example.invalid','{"role":"admin"}'),
    (viewer,viewer::text||'@example.invalid','{"role":"client"}');
  insert into public.clients(id,name,status,access_locked) values
    (tenant,'Lead test '||tenant,'active',false),(other_tenant,'Lead test '||other_tenant,'active',false);
  update public.profiles set associated_client_ids=array[tenant] where id=viewer;
  insert into reporting.leads(id,client_id,source,name,message,status,created_at,updated_at) values
    (item,tenant,'duda_form','Test lead','Private message','mql',now(),original),
    (other_item,other_tenant,'manual','Other account',null,'mql',now(),original),
    (gen_random_uuid(),tenant,'manual','Outside dates',null,'mql',now()-interval '2 days',original);

  perform set_config('request.jwt.claim.role','authenticated',true);
  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'role','authenticated')::text,true);
  set local role authenticated;
  report := public.pulse_lead_report(tenant,current_date,current_date);
  if (report @> '{"enabled":false,"rows":[]}') is not true or report->'rows' <> '[]'::jsonb then
    raise exception 'Reporting must start off';
  end if;
  perform public.set_pulse_lead_reporting(tenant,true);
  perform public.set_pulse_lead_reporting(other_tenant,true);
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',viewer,'role','authenticated')::text,true);
  begin
    perform public.set_pulse_lead_reporting(tenant,false);
    raise exception 'Client changed its own setting';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.pulse_lead_report(other_tenant,current_date,current_date);
    raise exception 'Client read another account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.review_pulse_lead(other_tenant,other_item,original,'sql',null);
    raise exception 'Client wrote to another account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.review_pulse_lead(tenant,other_item,original,'sql',null);
    raise exception 'Mixed account and lead accepted';
  exception when no_data_found then null;
  end;
  report := public.pulse_lead_report(tenant,current_date,current_date,0,'unreviewed');
  if (report @> '{"enabled":true,"unreviewed":1,"rows":[{"status":"mql","reviewed":false}]}') is not true
     or report->>'client' is distinct from tenant::text or jsonb_array_length(report->'rows') <> 1
     or report#>>'{rows,0,id}' is distinct from item::text or report::text like '%Private message%' then
    raise exception 'Wrong date, account, fields or review state for imported MQL';
  end if;
  for bad in select * from (values ('new',null::numeric),('disqualified',null),(null,null),
      ('mql',5),('sale',-1),('sale',1.234),('sale','NaN'::numeric)) as inputs(stage,price)
  loop
    begin
      perform public.review_pulse_lead(tenant,item,original,bad.stage,bad.price);
      raise exception 'Invalid review accepted: %, %',bad.stage,bad.price;
    exception when invalid_parameter_value then null;
    end;
  end loop;
  perform public.review_pulse_lead(tenant,item,original,'mql',null);
  report := public.pulse_lead_report(tenant,current_date,current_date,0,'unreviewed');
  if report->'rows' is distinct from '[]'::jsonb then raise exception 'Confirmed MQL still pending'; end if;
  begin
    perform public.review_pulse_lead(tenant,item,original,'spam',null);
    raise exception 'Stale update accepted';
  exception when no_data_found then null;
  end;

  report := public.pulse_lead_report(tenant,current_date,current_date);
  stamp := (report#>>'{rows,0,updated_at}')::timestamptz;
  perform public.review_pulse_lead(tenant,item,stamp,'sql',null);
  report := public.pulse_lead_report(tenant,current_date,current_date);
  if report#>>'{rows,0,status}' is distinct from 'sql' then raise exception 'SQL missing'; end if;
  stamp := (report#>>'{rows,0,updated_at}')::timestamptz;
  perform public.review_pulse_lead(tenant,item,stamp,'sale',1200.50);
  report := public.pulse_lead_report(tenant,current_date,current_date);
  if (report @> '{"sales":1,"revenue":1200.50,"rows":[{"status":"sale","reviewed":true,"sale_value":1200.50}]}') is not true
     or not exists (select 1 from reporting.v_lead_funnel where client_id=tenant
         and lead_date=current_date and sale_count=1 and sale_value=1200.50) then
    raise exception 'Sale missing from Pulse or reporting funnel';
  end if;
  stamp := (report#>>'{rows,0,updated_at}')::timestamptz;
  perform public.review_pulse_lead(tenant,item,stamp,'spam',null);
  report := public.pulse_lead_report(tenant,current_date,current_date);
  if (report @> '{"sales":0,"revenue":0}') is not true
     or not exists (select 1 from reporting.v_lead_funnel where client_id=tenant
         and lead_date=current_date and spam_count=1 and total_count=0 and sale_value=0) then
    raise exception 'Spam still counted as revenue or inquiry';
  end if;
  reset role;
  select updated_at into strict stamp from reporting.leads where id=item and status='spam' and sale_value is null;

  foreach scenario in array array['anonymous','locked','disabled'] loop
    update public.clients set access_locked=(scenario='locked') where id=tenant;
    if scenario='disabled' then
      perform set_config('request.jwt.claim.sub',staff::text,true);
      perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'role','authenticated')::text,true);
      set local role authenticated;
      perform public.set_pulse_lead_reporting(tenant,false);
    end if;
    perform set_config('request.jwt.claim.sub',viewer::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',viewer,'role','authenticated',
      'is_anonymous',scenario='anonymous')::text,true);
    set local role authenticated;
    begin
      report := public.pulse_lead_report(tenant,current_date,current_date);
      if scenario <> 'disabled' or report->'enabled' is distinct from 'false'::jsonb
         or report->'rows' is distinct from '[]'::jsonb then raise exception 'Visible to % caller',scenario; end if;
    exception when insufficient_privilege then
      if scenario='disabled' then raise; end if;
    end;
    begin
      perform public.review_pulse_lead(tenant,item,stamp,'sale',1);
      raise exception 'Write accepted for % caller',scenario;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
  if not exists (select 1 from reporting.leads where id=item and status='spam' and sale_value is null)
     or not exists (select 1 from reporting.leads where id=other_item and status='mql' and updated_at=original) then
    raise exception 'Disabled or unrelated records changed';
  end if;
end;
$test$;
rollback;
