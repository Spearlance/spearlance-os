-- Service-managed wallet snapshot. Store only the balance and request start time.
create table pulse_private.search_wallet (
 singleton boolean primary key default true check (singleton),
 checked_at timestamptz not null, balance numeric,
 maps_reserve numeric not null default 5 check(maps_reserve>=0)
);
alter table pulse_private.search_wallet enable row level security;
revoke all on pulse_private.search_wallet from public,anon,authenticated;
insert into pulse_private.search_wallet(checked_at) values ('-infinity');

create function public.search_wallet_update(p_started timestamptz,p_balance numeric)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare w pulse_private.search_wallet;
begin
 if p_started is null or p_started<clock_timestamp()-interval '2 minutes'
    or p_started>clock_timestamp()+interval '10 seconds' then return false; end if;
 update pulse_private.search_wallet set checked_at=least(p_started,clock_timestamp()),
   balance=case when p_balance between 0 and 1000000000 then p_balance end
 where singleton and checked_at<=p_started;
 select * into w from pulse_private.search_wallet where singleton;
 insert into public.search_spend_months(period)
 values(date_trunc('month',now() at time zone 'America/New_York')::date) on conflict do nothing;
 return coalesce(w.balance>=w.maps_reserve+0.0012,false);
end $$;
revoke execute on function public.search_wallet_update(timestamptz,numeric) from public,anon,authenticated;
grant execute on function public.search_wallet_update(timestamptz,numeric) to service_role;

CREATE OR REPLACE FUNCTION public.search_claim(p_limit integer, p_submit boolean)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare j search_tasks; a uuid; ceiling numeric; info jsonb;
 w pulse_private.search_wallet; room numeric; hold_reason text;
begin
 -- A missing POST response may have been billed. Never repeat a submission in that state.
 update search_tasks set state='review',last_error='Submission unconfirmed. Verify provider task before retry.'
 where state='sending' and updated_at<now()-interval '6 minutes';
 update search_tasks set state='waiting' where state='fetching' and updated_at<now()-interval '6 minutes';
 -- Serialize reservations against the same wallet snapshot across workers.
 select * into w from pulse_private.search_wallet where singleton for update;
 if w.balance is null or w.checked_at < clock_timestamp()-interval '2 minutes' then
   room:=0;
   hold_reason:='Prepaid balance unavailable';
 else
   -- Any in-flight charge or charge settled since the lookup may not be in the balance.
   select w.balance-w.maps_reserve-coalesce(sum(coalesce(actual,reserved)),0) into room
   from public.search_charges where settled_at is null or settled_at>=w.checked_at-interval '1 second';
   hold_reason:='Prepaid balance reserved for Maps';
 end if;
 -- Jobs past their collection window cannot represent the original observation date.
 update search_tasks set state='cancelled',last_error='Collection window expired',updated_at=now()
 where state='pending' and run_date<(now() at time zone 'America/New_York')::date-2;
 if not coalesce(p_submit,false) or room<0.0012 then
   update search_tasks set due=now()+interval '1 hour',last_error=hold_reason,updated_at=now()
   where state='pending' and due<=now();
   p_submit:=false;
 end if;
 for j in select t.* from search_tasks t where (t.state='waiting' or (p_submit and t.state='pending')) and due<=now()
 order by t.state='waiting' desc, t.priority,t.run_date,t.id limit least(80,greatest(p_limit,1)) for update skip locked loop
 if j.state='pending' then
  if not exists(select from search_plans s where s.client_id=j.client_id and s.enabled)
    or not has_fulfillment_module(j.client_id,'ai_visibility')
    or (j.question_id is not null and not exists(select from ai_tracked_questions q join ai_prompt_sets ps on q.prompt_set_id=ps.id
      join ai_platforms ap on ap.platform_key=j.kind and ap.approved_for_paid_collection and ap.is_active
      where q.id=j.question_id and q.status='active' and ps.status='active' and q.locale=j.locale and q.prompt_text=j.prompt))
    or j.run_date<(now() at time zone 'America/New_York')::date-2 then
   update search_tasks set state='cancelled',last_error='Inactive, changed or expired' where id=j.id; continue;
  end if;
  ceiling:=case j.kind when 'mentions' then 0.20 when 'volume' then 0.02+0.0002*(select count(*) from jsonb_object_keys(j.payload))
    when 'google_ai' then 0.0024 else 0.0012 end;
  if ceiling>room then
    update search_tasks set due=now()+interval '1 hour',last_error=hold_reason,updated_at=now()
     where id=j.id;
    continue;
  end if;
  a:=search_reserve(j.client_id,j.kind,ceiling);
  if a is null then
   update search_tasks set due=now()+interval '3 hours',last_error='Monthly collection budget' where id=j.id;continue;
  end if;
  room:=room-ceiling;
  update search_charges set reference=j.id::text where id=a;
  update search_tasks set state='sending',last_error=null,updated_at=now(),charge_id=a,attempts=attempts+1 where id=j.id returning * into j;
 else
  update search_tasks set state='fetching',updated_at=now(),polls=polls+1 where id=j.id returning * into j;
 end if;
 select jsonb_build_object('names',(select jsonb_agg(distinct name) from (
 select c.name union all select c.company_name union all select c.brand_name union all
 select mentioned_name from pulse_private.measured_brands where client_id=c.id and client_mention
 ) v where length(name)>=4 and lower(name)<>'sunshine state'),
 'competition',(select jsonb_agg(cp.name) from competitors cp where cp.client_id=c.id and char_length(cp.name) between 4 and 150))
 into info from clients c where c.id=j.client_id;
 return next to_jsonb(j)||info;
 end loop;
end $function$;

-- One portfolio-wide monthly pass, using observed task prices for each engine
-- and the last complete discovery round. Display only, never authorizes spend.
create function pulse_private.search_full_estimate()
returns numeric language sql stable security invoker set search_path='' as $$
 with prices as (
   select t.kind,avg(c.actual) price
   from public.search_tasks t join public.search_charges c on c.id=t.charge_id
   where t.kind in ('chatgpt','gemini','google_ai') and c.actual>0
    and c.created_at>now()-interval '60 days' group by t.kind
 ), prompts as (
   select count(*) n from public.ai_tracked_questions q
   join public.search_plans p on q.client_id=p.client_id and p.enabled
   join public.ai_prompt_sets s on s.id=q.prompt_set_id and s.client_id=q.client_id and s.status='active'
   where q.status='active' and q.locale in ('en-US','en-CA','en-AU')
     and q.prompt_text !~* '(site|inurl|intitle|intext|filetype|cache|related|allin[a-z]+):'
 ), discovery as (
   select sum(c.actual) price from public.search_tasks t left join public.search_charges c on t.charge_id=c.id
   where t.kind in ('volume','mentions') group by t.run_date
   having bool_and(t.state in ('done','empty')) order by t.run_date desc limit 1
 )
 select case when count(*)=3 then round(sum(price)*(select n from prompts)+(select price from discovery),2) end from prices
$$;
revoke execute on function pulse_private.search_full_estimate() from public,anon,authenticated;


CREATE OR REPLACE FUNCTION pulse_private.search_summary(p_client_id uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    from pulse_private.measured_answers o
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
    from pulse_private.measured_brands m join answers a on a.id=m.observation_id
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
           r.created_at,coalesce(nullif(loc.city,''),nullif(g.city,''),'Local grid') as market,
           case when r.center_lat is not null and r.center_lng is not null then
             round(abs(r.center_lat)::numeric,1)::text||case when r.center_lat<0 then '°S ' else '°N ' end||
             round(abs(r.center_lng)::numeric,1)::text||case when r.center_lng<0 then '°W' else '°E' end
           end as area,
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
  ), latest_grids as (
    select distinct on (grid_key,keyword) keyword,market,area,day,width,height,top_three,complete_scans.found,cells
    from complete_scans order by grid_key,keyword,day desc,created_at desc,id
  ), scans as (
    select keyword,day,width,height,top_three,latest_grids.found,cells,
      case when area is not null and (market='Local grid' or count(*) over(partition by keyword,market)>1)
        then market||' · '||area else market end as market
    from latest_grids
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
         'wallet_checked',case when isfinite(w.checked_at) then w.checked_at end,
         'wallet_usd',w.balance,'maps_reserve',w.maps_reserve,
         'wallet_held',(select count(*) from public.search_tasks where state='pending' and last_error like 'Prepaid balance%'),
         'wallet_retry',(select min(due) from public.search_tasks where state='pending' and last_error like 'Prepaid balance%'),
         'expired',(select count(*) from public.search_tasks where state='cancelled' and last_error='Collection window expired'
                      and run_date>=m.period and client_id=p_client_id),
         'monthly',(select next_month from public.search_plans where client_id=p_client_id and enabled),
         'full_estimate',pulse_private.search_full_estimate(),
         'weekly',(select next_week from public.search_plans where client_id=p_client_id and enabled))
      from public.search_spend_months m cross join pulse_private.search_wallet w where w.singleton and m.period=date_trunc('month',now() at time zone 'America/New_York')::date));
  end if;
  return v_result;
end;
$function$;
