-- Run on seeded dev. No business data or test assessments survive this transaction.
begin;
do $$
declare
  staff uuid := (select user_id from public.user_roles where role='admin' limit 1);
  tenant uuid;
  obs uuid;
  stamp timestamptz;
  r uuid;
  n integer;
begin
  select client_id, id into strict tenant, obs from public.ai_query_observations
    where response_status = 'ok' and client_recommended and ai_response <> '' limit 1;
  if staff is null then raise exception 'Missing dev admin'; end if;
  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  set local role authenticated;
  select count(*) into n from public.ai_answer_assessments where client_id=tenant;
  if n=0 or n <> (select count(*) from public.ai_query_observations where client_id=tenant and response_status='ok') then
    raise exception 'Eligible response count wrong';
  end if;
  begin
    perform public.ff_review_ai_answer(tenant, obs, null,'no','unknown','fits','','','','');
    raise exception 'Unexpected grade' using errcode='22000';
  exception when raise_exception then if sqlerrm not like 'FF|INVALID_INPUT|%' then raise; end if;
  end;
  begin
    perform public.ff_review_ai_answer(tenant, gen_random_uuid(), null,'first','accurate','fits','','Availability','Test source','');
    raise exception 'Accepted an invalid observation' using errcode='22000';
  exception when raise_exception then if sqlerrm not like 'FF|INVALID_INPUT|%' then raise; end if;
  end;
  stamp := public.ff_review_ai_answer(tenant, obs, null,'first','accurate','fits','','Availability','Test source','');
  select id into strict r from public.ai_answer_reviews where observation_id=obs and reviewed_by=staff;
  if not exists (select from public.ai_answer_assessments where id=obs and accuracy='accurate' and verdict='first') then
    raise exception 'Wrong joined result';
  end if;
  perform public.ff_review_ai_answer(tenant, obs, stamp,'yes','incorrect','mismatch','Sample alternative','Cost','Price sheet','Updated cost');
  begin
    perform public.ff_review_ai_answer(tenant, obs, stamp,'first','accurate','fits','','Availability','Test source','');
    raise exception 'Stale write accepted' using errcode='22000';
  exception when raise_exception then if sqlerrm not like 'FF|CONFLICT|%' then raise; end if;
  end;
  begin
    delete from public.ai_answer_reviews where id=r;
    raise exception 'Bypassed RPC';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  if exists(select from public.ai_answer_assessments) or exists(select from public.ai_answer_reviews) then
    raise exception 'Unassigned user can read';
  end if;
  begin
    perform public.ff_review_ai_answer(tenant,obs,null,'yes','accurate','fits','','Availability','Test source','');
    raise exception 'Unassigned user can write' using errcode='22000';
  exception when raise_exception then if sqlerrm not like 'FF|FORBIDDEN|%' then raise; end if;
  end;
  set local role anon;
  begin
    perform id from public.ai_answer_assessments;
    raise exception 'Anonymous read permitted';
  exception when insufficient_privilege then null;
  end;
  reset role;
  if (select count(*) from public.fulfillment_audit_log where table_name='ai_answer_reviews' and record_id=r and actor_id=staff) <> 2 then
    raise exception 'Audit failed';
  end if;
end $$;
select 'AI answer review tests passed' as result;
rollback;
