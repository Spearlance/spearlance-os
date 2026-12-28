-- Signed-in summary only. The staff-only observations, answers, URLs, geolocation,
-- contacts, billing and review notes stay behind existing staff RLS.
create schema if not exists pulse_private;
revoke all on schema pulse_private from public, anon;
grant usage on schema pulse_private to authenticated;

create or replace function pulse_private.search_summary(p_client_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = ''
as $pulse$
declare
  v_user uuid := auth.uid();
  v_staff boolean;
  v_modules text[];
  v_result jsonb;
begin
  if v_user is null or p_client_id is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
     or not coalesce(public.has_client_access(v_user,p_client_id),false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  v_staff := public.has_role(v_user,'admin') or public.has_role(v_user,'fmm');
  if not coalesce(v_staff or public.has_role(v_user,'client'),false)
     or not exists (select 1 from public.clients c where c.id=p_client_id
       and (v_staff or (c.status='active' and c.access_locked is false))) then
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

  with visible as materialized (
    select o.id, o.tracked_question_id, o.ai_platform, coalesce(nullif(st.insights->>'model',''),o.ai_model) as ai_model, o.target_market, o.locale, o.data_source,
           o.snapshot_date, o.response_status, o.client_mention, o.client_recommended,
           o.cited_in_answer, o.verification_status, o.ai_prompt
    from public.ai_query_observations o
    left join public.search_tasks st on o.data_source='dataforseo_queue' and st.client_id=p_client_id
       and o.record_key='visibility/'||st.id::text and st.run_date between p_from and p_to
    where o.client_id=p_client_id and 'ai_visibility'=any(v_modules)
      and o.snapshot_date between p_from and p_to
      and (o.verification_status in ('provider_reported','verified')
        or (v_staff and o.verification_status='needs_review'))
  ), answers as materialized (
    select * from visible where response_status='ok'
  ), engine as (
    select ai_platform as platform, count(*) as answers, count(*) filter(where client_mention) as mentions,
           count(*) filter(where client_recommended) as recommendations, count(*) filter(where cited_in_answer) as citations
    from answers group by 1
  ), daily as (
    select ai_platform as platform, snapshot_date as day, count(*) as answers,
           count(*) filter(where client_mention) as mentions
    from answers group by 1,2
  ), series as (
    select ai_platform, ai_model, locale, target_market, data_source, tracked_question_id, ai_prompt,
           (array_agg(client_mention order by snapshot_date,id))[1] as first_seen,
           (array_agg(client_mention order by snapshot_date desc,id desc))[1] as last_seen
    from answers where tracked_question_id is not null and client_mention is not null
    group by 1,2,3,4,5,6,7 having count(distinct snapshot_date)>1
  ), repeat_summary as (
    select count(*) as pairs, count(*) filter(where first_seen) as earlier,
           count(*) filter(where last_seen) as latest from series
  ), linked as (
    select m.competitor_id, c.name, count(distinct m.observation_id) as mentions
    from public.ai_brand_mentions m join answers a on a.id=m.observation_id
    join public.competitors c on c.id=m.competitor_id and c.client_id=p_client_id
    where m.client_id=p_client_id and m.client_mention is false and 'seo'=any(v_modules)
    group by m.competitor_id,c.name
  ), sites as (
    select lower(regexp_replace(c.cited_domain,'^www\.','','i')) as domain,
           count(distinct a.id) as answers, bool_or(c.client_citation) as own
    from answers a join public.ai_citations c on c.observation_id=a.id and c.client_id=p_client_id
    where c.cited_domain ~* '^[a-z0-9.-]+\.[a-z0-9-]+$'
    group by 1 order by 2 desc,1 limit 10
  ), coverage as (
    select count(*) as total,count(*) filter(where b.coverage_state='adequate') as adequate,
      count(*) filter(where b.coverage_state='partial') as partial,
      count(*) filter(where b.coverage_state='unanswered') as unanswered,
      count(*) filter(where b.id in (select q.buyer_question_id from public.ai_tracked_questions q
        join answers a on a.tracked_question_id=q.id where q.client_id=p_client_id)) as tested
    from public.buyer_question_current b where b.client_id=p_client_id and b.status='active' and 'aeo'=any(v_modules)
  ), complete_scans as (
    select r.id,r.keyword,r.grid_key,r.grid_rows as height,r.grid_cols as width,r.snapshot_date as day,
           r.created_at,coalesce(loc.city,g.city,'Local grid') as market,
           count(*) filter(where p.maps_position between 1 and 3) as top_three,
           count(p.maps_position) as found, array_agg(p.maps_position order by p.row_index,p.col_index) as cells
    from public.local_rank_runs r
    join public.local_rank_grid_points p on p.run_id=r.id and p.client_id=p_client_id
    left join public.local_grid_monitors lm on lm.id=r.monitor_id and lm.client_id=p_client_id
    left join public.gbp_profiles g on g.id=r.gbp_profile_id and g.client_id=p_client_id
    left join public.client_locations loc on loc.id=coalesce(lm.client_location_id,g.client_location_id)
      and loc.client_id=p_client_id
    where r.client_id=p_client_id and 'local_seo'=any(v_modules)
      and r.snapshot_date between p_from and p_to
      and r.verification_status in ('provider_reported','verified')
      and r.grid_rows between 1 and 31 and r.grid_cols between 1 and 31
      and r.points_recorded=r.grid_rows*r.grid_cols
      and (coalesce(loc.country,g.country,'') not in ('US','USA','United States')
           or r.center_lng<0 or loc.state in ('AK','Alaska'))
    group by r.id,loc.city,g.city
    having count(*)=r.grid_rows*r.grid_cols and count(distinct (p.row_index,p.col_index))=count(*)
       and bool_and(p.row_index>=0 and p.col_index>=0 and p.row_index<r.grid_rows and p.col_index<r.grid_cols)
       and count(p.maps_position)=r.points_found
  ), scans as (
    select distinct on (grid_key,keyword) keyword,market,day,width,height,top_three,complete_scans.found,cells
    from complete_scans order by grid_key,keyword,day desc,created_at desc,id
  ), refs as (
    select metric_date, sessions,
      lower(split_part(regexp_replace(trim(source),'^https?://','','i'),'/',1)) as host
    from public.clarity_daily_sources
    where client_id=p_client_id and metric_date between p_from and p_to
  ), referral_summary as (
    select count(distinct metric_date) as days, coalesce(sum(sessions) filter(where
      host ~ '(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|grok\.com)$'),0) as sessions
    from refs
  ), inquiry_summary as (
    select count(*) filter(where created_at::date between p_from and p_to and status<>'spam') as inquiries,
           count(*)>0 as has_history from reporting.leads where client_id=p_client_id
  )
  select jsonb_build_object(
    'client',p_client_id,'from',p_from,'to',p_to,
    'checked',(select count(*) from visible),
    'in_review',(select count(*) from answers where verification_status='needs_review'),
    'engines',coalesce((select jsonb_agg(e order by e.answers desc,e.platform) from engine e),'[]'::jsonb),
    'days',coalesce((select jsonb_agg(d order by d.day desc,d.platform) from daily d),'[]'::jsonb),
    'repeat',(select to_jsonb(t) from repeat_summary t),
    'competitors',coalesce((select jsonb_agg(jsonb_build_object('name',l.name,'mentions',l.mentions)
      order by l.mentions desc,l.name) from linked l),'[]'::jsonb),
    'domains',coalesce((select jsonb_agg(s order by s.answers desc,s.domain) from sites s),'[]'::jsonb),
    'coverage',(select to_jsonb(b) from coverage b),
    'scans',coalesce((select jsonb_agg(s order by s.day desc,s.market,s.keyword) from scans s),'[]'::jsonb),
    'referrals',(select to_jsonb(f) from referral_summary f),
    'inquiries',(select case when has_history then inquiries end from inquiry_summary)
  ) into v_result;
  if public.has_role(v_user,'admin') then
   v_result:=v_result || jsonb_build_object('budget',(
     select jsonb_build_object('month',m.period,'cap',m.ceiling,'prior',m.opening_hold,
         'committed',m.committed,'remaining',greatest(0,m.ceiling-m.opening_hold-m.committed),
         'client_reserved',coalesce((select sum(coalesce(actual,reserved)) from public.search_charges where period=m.period and client_id=p_client_id),0),
         'in_flight',(select count(*) from public.search_tasks t where t.client_id=p_client_id and t.state in ('pending','sending','waiting','fetching')),
         'exceptions',(select count(*) from public.search_tasks t where t.client_id=p_client_id and t.run_date>=m.period and t.state in ('review','failed')),
         'weekly',(select next_week from public.search_plans where client_id=p_client_id and enabled))
      from public.search_spend_months m where m.period=date_trunc('month',now() at time zone 'America/New_York')::date));
  end if;
  return v_result;
end;
$pulse$;

revoke all on function pulse_private.search_summary(uuid,date,date) from public,anon;
grant execute on function pulse_private.search_summary(uuid,date,date) to authenticated;

create or replace function public.pulse_search_summary(p_client_id uuid, p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select pulse_private.search_summary(p_client_id,p_from,p_to);
$$;
revoke all on function public.pulse_search_summary(uuid,date,date) from public,anon;
grant execute on function public.pulse_search_summary(uuid,date,date) to authenticated;

