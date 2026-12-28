-- Seeded development branch only. All fixtures and audit records roll back.
begin;
do $$
declare
  staff uuid := (select user_id from public.user_roles where role='admin' limit 1);
  tenant uuid;
  other_id uuid;
  scenario uuid;
  first_id uuid;
  service_name text := 'Test '||gen_random_uuid();
  search text := 'Which business provides '||service_name||'?';
  prior public.ai_tracked_questions;
begin
  select id into strict tenant from public.clients c where public.has_fulfillment_module(c.id,'aeo')
    and public.has_fulfillment_module(c.id,'ai_visibility') and c.status='active' and not c.access_locked limit 1;
  select id into strict other_id from public.clients where id<>tenant and status='active' and not access_locked limit 1;
  insert into public.services (client_id,name) values(other_id,service_name);
  if (select count(*) from public.customer_fit_scenarios where client_id=other_id and service=service_name
      and not pulse_visible and not track_prompt and verified_at is null)<>1 then raise exception 'Missing private draft'; end if;

  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  set local role authenticated;
  if not exists(select from public.customer_fit_status where client_id=other_id and service=service_name)
    then raise exception 'Admin cannot see onboarding map'; end if;
  insert into public.customer_fit_scenarios (client_id,service,situation,test_prompt,track_prompt,pulse_visible)
    values(tenant,service_name,'A customer question',search,true,true) returning id into scenario;
  select id into strict first_id from public.ai_tracked_questions where client_id=tenant and customer_fit_scenario_id=scenario
    and prompt_text=search and status='active' and fit_managed;
  if not exists(select from public.customer_fit_status where id=scenario and tracking_status='active' and tests=0 and mentions=0)
    then raise exception 'New test does not show as unmeasured'; end if;
  begin
    insert into public.customer_fit_scenarios (client_id,service,situation,test_prompt,track_prompt)
      values(tenant,service_name,'Duplicate prompt',upper(search),true);
    raise exception 'Duplicate link allowed';
  exception when unique_violation then null;
  end;
  update public.customer_fit_scenarios set test_prompt=search||' in my city?' where id=scenario;
  if not exists(select from public.ai_tracked_questions where id=first_id and status='paused'
    and customer_fit_scenario_id is null and prompt_text=search) then raise exception 'Rewrote earlier search'; end if;
  update public.customer_fit_scenarios set track_prompt=false where id=scenario;
  if exists(select from public.ai_tracked_questions where customer_fit_scenario_id=scenario)
    then raise exception 'Unlink failed'; end if;

  select * into strict prior from public.ai_tracked_questions where client_id=tenant and not fit_managed
    and customer_fit_scenario_id is null and locale in ('en-US','en-CA','en-AU') limit 1;
  update public.customer_fit_scenarios set test_prompt=prior.prompt_text, test_locale=prior.locale,track_prompt=true where id=scenario;
  if not exists(select from public.ai_tracked_questions where id=prior.id and customer_fit_scenario_id=scenario)
    then raise exception 'Exact existing prompt was not reused'; end if;
  update public.customer_fit_scenarios set track_prompt=false where id=scenario;
  if not exists(select from public.ai_tracked_questions where id=prior.id and status=prior.status and customer_fit_scenario_id is null)
    then raise exception 'Unlink changed existing prompt'; end if;
  reset role;
  begin
    update public.ai_tracked_questions set customer_fit_scenario_id=(select id from public.customer_fit_scenarios
      where client_id=other_id and service=service_name) where id=first_id;
    raise exception 'Cross-client link succeeded';
  exception when foreign_key_violation then null;
  end;
end;
$$;
select 'Customer fit tracking and onboarding tests passed' as result;
rollback;
