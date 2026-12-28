-- Run on seeded dev only. Exercise requests as authenticated, then roll back.
begin;
do $$
declare
  staff uuid := (select user_id from public.user_roles where role='admin' limit 1);
  tenant uuid;
  own_question uuid;
  foreign_question uuid;
  scenario public.customer_fit_scenarios;
  original timestamptz;
begin
  select b.client_id, b.id into strict tenant, own_question
    from public.buyer_questions b join public.client_fulfillment_modules f on b.client_id = f.client_id
    where f.module_key='aeo' and f.state='active' limit 1;
  select id into strict foreign_question from public.buyer_questions where client_id <> tenant limit 1;
  if staff is null then raise exception 'Need dev admin'; end if;
  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  set local role authenticated;
  insert into public.customer_fit_scenarios(client_id, question_id, service, situation)
    values(tenant, own_question, 'Addition', 'An extra bedroom') returning * into scenario;
  original := scenario.updated_at;
  begin
    update public.customer_fit_scenarios set question_id=foreign_question where id=scenario.id;
    raise exception 'Linked a question from another client';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.customer_fit_scenarios set verified_at=now(), confirmed_by='Owner' where id=scenario.id;
    raise exception 'Verified without evidence or decision details';
  exception when check_violation then null;
  end;
  update public.customer_fit_scenarios set ideal_fit='Large lot', exclusions='No permits',
    limits='Setbacks', budget='Quote after survey', alternatives='Finish basement',
    evidence='Owner interview', confirmed_by='Owner', verified_at=now()
    where id=scenario.id and updated_at=original returning * into strict scenario;
  if scenario.verified_at is null then raise exception 'Owner confirmation failed'; end if;
  update public.customer_fit_scenarios set budget='Stale' where id=scenario.id and updated_at=original;
  if found then raise exception 'Stale edit overwrote a change'; end if;
  update public.customer_fit_scenarios set budget='Custom' where id=scenario.id returning * into strict scenario;
  if scenario.verified_at is not null or scenario.confirmed_by <> '' then
    raise exception 'Edit kept a past confirmation';
  end if;
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  if exists(select from public.customer_fit_scenarios where id=scenario.id) then
    raise exception 'Unassigned user could read';
  end if;
  update public.customer_fit_scenarios set budget='Denied' where id=scenario.id;
  if found then raise exception 'Unassigned user could edit'; end if;
  begin
    insert into public.customer_fit_scenarios(client_id,service,situation) values(tenant,'a','b');
    raise exception 'Unassigned user could insert';
  exception when insufficient_privilege then null;
  end;
  set local role anon;
  begin
    perform id from public.customer_fit_scenarios limit 1;
    raise exception 'Anonymous read permitted';
  exception when insufficient_privilege then null;
  end;
  reset role;
  if (select count(*) from public.fulfillment_audit_log where table_name='customer_fit_scenarios'
      and record_id=scenario.id and actor_id=staff) <> 3 then raise exception 'Audit failed'; end if;
end;
$$;
select 'Customer fit tests passed' as result;
rollback;
