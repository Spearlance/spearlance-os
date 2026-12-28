-- Only staff-selected fields are available in a signed-in live Pulse view.
-- Publishing a row to that view does not verify it or add it to a snapshot.
alter table public.customer_fit_scenarios
  add column pulse_visible boolean not null default false;
comment on column public.customer_fit_scenarios.pulse_visible is
  'Staff reviewed the audience, situation and service for signed-in Pulse. Separate from owner confirmation.';
grant insert (pulse_visible), update (pulse_visible)
  on public.customer_fit_scenarios to authenticated;

create schema if not exists pulse_private;
revoke all on schema pulse_private from public, anon;
grant usage on schema pulse_private to authenticated;

create or replace function pulse_private.customer_fit_map(p_client_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = ''
as $fit$
declare
  v_user uuid := auth.uid();
  v_modules text[];
  v_rows jsonb;
begin
  if v_user is null or p_client_id is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
     or not coalesce(public.has_client_access(v_user,p_client_id),false)
     or not coalesce(public.has_role(v_user,'admin') or public.has_role(v_user,'fmm')
                     or public.has_role(v_user,'client'),false)
     or not exists (select 1 from public.clients c where c.id=p_client_id
                    and c.status='active' and c.access_locked is false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_from < date '2000-01-01' or p_to < p_from or p_to > current_date + 1 then
    raise exception 'Invalid report dates' using errcode = '22023';
  end if;

  select array(select f.module_key from public.client_fulfillment_modules f
    join public.fulfillment_modules m on m.key=f.module_key and m.is_available
    where f.client_id=p_client_id and f.state='active'
      and (f.effective_from is null or f.effective_from<=current_date)
      and (f.effective_to is null or f.effective_to>=current_date)) into v_modules;

  -- The map reflects the current service offering. Only the number of usable
  -- answers from explicitly linked active tests is tied to the selected period.
  -- No prompt, employee, contact, evidence, budget, notes or internal IDs.
  with shared as materialized (
    select s.id, s.service, nullif(btrim(s.segment),'') as segment, s.situation,
           s.verified_at is not null as confirmed, s.test_locale,
           lower(regexp_replace(btrim(s.test_prompt),'\s+',' ','g')) as prompt,
           row_number() over (order by s.service,s.segment,s.situation,s.id) as pos
    from public.customer_fit_scenarios s
    where 'aeo'=any(v_modules) and s.client_id=p_client_id and s.pulse_visible
  ), linked as (
    select s.id, count(o.id) as answers
    from shared s
    join public.ai_tracked_questions q on q.customer_fit_scenario_id=s.id
      and q.client_id=p_client_id and q.status='active'
      and q.locale=s.test_locale and q.prompt_normalized=s.prompt
    join public.ai_prompt_sets ps on ps.client_id=q.client_id and ps.id=q.prompt_set_id
      and ps.status='active'
    left join public.ai_query_observations o on o.tracked_question_id=q.id and o.client_id=q.client_id
      and o.snapshot_date between p_from and p_to and o.response_status='ok'
      and o.verification_status in ('provider_reported','verified')
      and o.locale=q.locale and lower(regexp_replace(btrim(o.ai_prompt),'\s+',' ','g'))=q.prompt_normalized
    where 'ai_visibility'=any(v_modules)
    group by s.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.pos::text,'service',s.service,'segment',s.segment,'situation',s.situation,
    'confirmed',s.confirmed,'answers',l.answers) order by s.pos),'[]'::jsonb)
  into v_rows from shared s left join linked l on l.id=s.id;
  return jsonb_build_object('client',p_client_id,'from',p_from,'to',p_to,'rows',v_rows);
end;
$fit$;

revoke all on function pulse_private.customer_fit_map(uuid,date,date) from public, anon;
grant execute on function pulse_private.customer_fit_map(uuid,date,date) to authenticated;

create or replace function public.pulse_customer_fit_map(p_client_id uuid, p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select pulse_private.customer_fit_map(p_client_id,p_from,p_to);
$$;
revoke all on function public.pulse_customer_fit_map(uuid,date,date) from public, anon;
grant execute on function public.pulse_customer_fit_map(uuid,date,date) to authenticated;
