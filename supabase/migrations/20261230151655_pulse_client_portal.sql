-- Read through the authenticated Pulse dashboard only. Do not return property
-- identifiers, URL parameters, contact records or raw connector responses.
create function pulse_private.performance(p_client_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  modules text[];
  first_day date;
  client_zone text;
  period_label text;
  previous_label text;
  metrics jsonb := '[]';
  weekly jsonb := '{}';
  missing jsonb := '[]';
  search jsonb;
  pages jsonb;
  reviews jsonb;
  review_month date;
  rec record;
  forms bigint;
  prior_forms bigint;
  weekly_forms jsonb;
begin
  perform pulse_private.check_lead_access(p_client_id, false);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from < date '2000-01-01' or p_to > current_date or p_to - p_from <> 27 then
    raise exception 'Expected 28 reporting days' using errcode = '22023';
  end if;
  first_day := p_from - 28;
  period_label := to_char(p_from,'Mon FMDD, YYYY') || ' – ' || to_char(p_to,'Mon FMDD, YYYY');
  previous_label := to_char(first_day,'Mon FMDD, YYYY') || ' – ' || to_char(p_from-1,'Mon FMDD, YYYY');

  select array(select f.module_key from public.client_fulfillment_modules f
    join public.fulfillment_modules m on m.key=f.module_key and m.is_available
    where f.client_id=p_client_id and f.state='active'
      and (f.effective_from is null or f.effective_from<=current_date)
      and (f.effective_to is null or f.effective_to>=current_date)) into modules;

  if 'seo'=any(modules) then
    -- One complete, unambiguous property must cover every current day.
    -- Only compare to the same property with a complete preceding period.
    for rec in
      with raw as (
        select 'organic' source, g.metric_date as dte, g.connector_account_id::text account,
          g.clicks, g.impressions, true daily
        from reporting.v_gsc_daily g
        where g.client_id=p_client_id and g.metric_date between first_day and p_to
        union all
        select 'ai', g.period_start, g.property, g.clicks, g.impressions, g.period_end=g.period_start
        from reporting.search_performance g
        where g.client_id=p_client_id and g.provider='google_ai' and g.report='daily'
          and g.period_start between first_day and p_to
      ), days as (
        select source, dte, min(account) account, min(clicks) clicks, min(impressions) impressions
        from raw group by source, dte having count(*)=1 and bool_and(daily is true
          and nullif(account,'') is not null and coalesce(clicks,-1)>=0 and coalesce(impressions,-1)>=0)
      ), weeks as (
        select source, account, (dte-first_day)/7 wk, count(*) n,
          sum(clicks) clicks, sum(impressions) impressions, to_char(max(dte),'FMMM/FMDD') label
        from days group by 1,2,3
      )
      select source, account, sum(n)=56 comparable,
        sum(clicks) filter(where wk>=4) clicks, sum(impressions) filter(where wk>=4) impressions,
        case when sum(n)=56 then sum(clicks) filter(where wk<4) end prev_clicks,
        case when sum(n)=56 then sum(impressions) filter(where wk<4) end prev_impressions,
        jsonb_agg(jsonb_build_object('label',label,'value',clicks) order by wk) clicks_series,
        jsonb_agg(jsonb_build_object('label',label,'value',impressions) order by wk) impressions_series
      from weeks group by source, account having sum(n) filter(where wk>=4)=28
      order by source desc
    loop
      if rec.source='organic' then
        metrics := metrics || jsonb_build_array(
          jsonb_build_object('label','Google clicks','value',rec.clicks,'previous',rec.prev_clicks,'period',period_label),
          jsonb_build_object('label','Impressions','value',rec.impressions,'previous',rec.prev_impressions,'period',period_label));
        if rec.comparable then
          weekly := jsonb_build_object('Google clicks',rec.clicks_series,'Impressions',rec.impressions_series);
        end if;
        with paths as materialized (
          select metric_date, clicks, impressions,
            substring(page from '^https?://[^/?#]+(/[^?#]*)') as path
          from reporting.v_gsc_pages_daily
          where client_id=p_client_id and connector_account_id=rec.account::uuid
            and metric_date between p_from and p_to
        ), popular as (
          select path, sum(clicks) clicks, sum(impressions) impressions
          from paths where length(path) between 1 and 300 and path !~* '(@|%40|[[:cntrl:]])'
          group by path order by clicks desc, impressions desc, path limit 5
        )
        select jsonb_agg(to_jsonb(p) order by p.clicks desc,p.impressions desc,p.path) into pages
        from popular p where (select count(distinct metric_date)=28 and
          bool_and(coalesce(clicks,-1)>=0 and coalesce(impressions,-1)>=0) from paths);
        search := jsonb_build_object('clicks',rec.clicks,'impressions',rec.impressions,
          'previousClicks',rec.prev_clicks,'previousImpressions',rec.prev_impressions,'pages',pages);
      elsif rec.source='ai' and search is not null then
        search := search || jsonb_build_object('aiClicks',rec.clicks,'aiImpressions',rec.impressions,
          'previousAiClicks',rec.prev_clicks,'previousAiImpressions',rec.prev_impressions);
      end if;
    end loop;
    if search is null then
      missing := missing || jsonb_build_array('Google Search totals need 28 days from one connected property');
    else
      if not (search ? 'aiClicks') then missing := missing || jsonb_build_array('Google AI search activity'); end if;
      if pages is null then missing := missing || jsonb_build_array('Top pages from Google Search'); end if;
    end if;
  end if;

  -- Website contact forms and all-channel leads are different measures.
  -- Use local calendar boundaries so a daylight-saving change cannot shift a submission.
  if 'website'=any(modules) then
    select c.timezone into client_zone from public.clients c where c.id=p_client_id
      and exists(select from pg_catalog.pg_timezone_names z where z.name=c.timezone);
    if client_zone is not null then
      with counts as (
        select ((s.submitted_at at time zone client_zone)::date-first_day)/7 wk, count(*) n
        from public.website_form_submissions s where s.client_id=p_client_id and s.form_name='Contact Form'
        and s.submitted_at >= (first_day::timestamp at time zone client_zone)
        and s.submitted_at < ((p_to+1)::timestamp at time zone client_zone)
        group by 1
      )
      select sum(c.n) filter(where i>=4),sum(c.n) filter(where i<4),
        jsonb_agg(jsonb_build_object('label',to_char(first_day+i*7+6,'FMMM/FMDD'),'value',coalesce(c.n,0)) order by i)
      into forms, prior_forms, weekly_forms
      from generate_series(0,7) as series(i) left join counts c on i=c.wk;
    end if;
    if forms>0 then
      metrics := metrics || jsonb_build_array(jsonb_build_object('label','Form submissions',
        'period',period_label,'value',forms,'previous',prior_forms));
      if prior_forms>0 then weekly := weekly || jsonb_build_object('Form submissions',weekly_forms); end if;
    else
      missing := missing || jsonb_build_array('No confirmed website contact form submissions in this period');
    end if;
  end if;

  if 'local_seo'=any(modules) then
    with reports as materialized (
      select r.gbp_profile_id, r.reporting_month, r.review_count, r.average_rating,
        coalesce(nullif(trim(p.city),''),p.business_name) city
      from public.gbp_metric_reports r
      join public.gbp_profiles p on p.id=r.gbp_profile_id and p.client_id=p_client_id
      where r.client_id=p_client_id and r.verification_status in ('provider_reported','verified')
        and r.reporting_month<=p_to
    ), locations as (
      select max(reporting_month) as mth, min(city) city, min(review_count) AS count, min(average_rating) rating
      from reports where reporting_month=(select max(reporting_month) from reports)
      group by gbp_profile_id having count(*)=1 and min(review_count)>=0
        and min(average_rating) between 1 and 5 and nullif(min(city),'') is not null
    )
    select max(mth), jsonb_agg(jsonb_build_object('city',city,'count',count,'rating',rating) order by city)
      into review_month,reviews from locations;
    if reviews is null then missing := missing || jsonb_build_array('Google Business Profile reviews'); end if;
  end if;

  return jsonb_strip_nulls(jsonb_build_object('metrics',metrics,
    'insights',jsonb_build_object('weekly',weekly,'comparison',previous_label,
      'search',search,'reviews',reviews,'profileMonth',to_char(review_month,'FMMonth YYYY'),'missing',missing)));
end;
$$;
revoke all on function pulse_private.performance(uuid,date,date) from public,anon,authenticated,service_role;
-- Only called by the scoped client dashboard. Keep collector keys, IDs and
-- exact coordinates out of the result. Compare like-for-like checks only.
create function pulse_private.rankings(p_client_id uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_modules text[];
  v_result jsonb;
begin
  perform pulse_private.check_lead_access(p_client_id,false);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_from < date '2000-01-01' or p_to < p_from or p_to > current_date + 1 then
    raise exception 'Invalid report dates' using errcode = '22023';
  end if;
  select array(select f.module_key from public.client_fulfillment_modules f
    join public.fulfillment_modules m on m.key=f.module_key and m.is_available
    where f.client_id=p_client_id and f.state='active'
      and (f.effective_from is null or f.effective_from<=current_date)
      and (f.effective_to is null or f.effective_to>=current_date)) into v_modules;

  with runs as (
    select r.id,r.snapshot_date as day,r.created_at,trim(r.keyword) as term,
           r.grid_key,r.grid_rows as h,r.grid_cols as w,r.collector,r.gbp_profile_id,
           r.points_recorded,r.points_found,
           coalesce(nullif(trim(loc.city),''),nullif(trim(g.city),''),'Local grid') as market,
           upper(coalesce(nullif(loc.country,''),g.country,'')) in ('US','USA','UNITED STATES')
             and upper(coalesce(nullif(loc.state,''),g.region,'')) not in
               ('AK','ALASKA','HI','HAWAII','PR','PUERTO RICO','GU','GUAM','AS','VI','MP') as mainland
    from public.local_rank_runs r
    left join public.local_grid_monitors lm on lm.client_id=p_client_id and lm.id=r.monitor_id
    left join public.gbp_profiles g on g.client_id=p_client_id and g.id=coalesce(r.gbp_profile_id,lm.gbp_profile_id)
    left join public.client_locations loc on loc.client_id=p_client_id and loc.id=coalesce(lm.client_location_id,g.client_location_id)
    where 'local_seo'=any(v_modules) and r.client_id=p_client_id and r.snapshot_date between p_from and p_to
      and r.verification_status in ('verified','provider_reported') and trim(r.keyword)<>''
      and r.grid_rows between 1 and 31 and r.grid_cols between 1 and 31
      and r.points_recorded=r.grid_rows*r.grid_cols
  ), checks as (
    select r.*,p.hits,p.cells,p.west
    from runs r cross join lateral (
      select count(*) filter (where pt.maps_position between 1 and 3) as hits,
             avg(pt.lng) as west,
             case when r.h<=15 and r.w<=15
                    and count(distinct (round(pt.lat,3),round(pt.lng,3)))=r.points_recorded
                  then jsonb_agg(jsonb_build_array(round(pt.lat,3),round(pt.lng,3),pt.maps_position)
                                 order by pt.row_index,pt.col_index) end as cells
      from public.local_rank_grid_points pt
      where pt.client_id=p_client_id and pt.run_id=r.id
      having count(*)=r.points_recorded and count(pt.maps_position)=r.points_found
         and count(distinct (pt.row_index,pt.col_index))=r.points_recorded
         and bool_and((pt.row_index between 0 and r.h-1 and pt.col_index between 0 and r.w-1
           and (pt.maps_position is null or pt.maps_position>0)
           and pt.lat between -85 and 85 and pt.lng between -180 and 180
           and (not r.mainland or (pt.lat between 23 and 50 and pt.lng between -126 and -65))) is true)
    ) p
  ), map_days as (
    select distinct on (lower(term),grid_key,gbp_profile_id,collector,h,w,day) *
    from checks order by lower(term),grid_key,gbp_profile_id,collector,h,w,day desc,created_at desc,id
  ), map_series as (
    select *,row_number() over series as seq,lead(hits) over series as prior,lead(day) over series as prior_day
    from map_days window series as (partition by lower(term),grid_key,gbp_profile_id,collector,h,w order by day desc)
  ), maps as (
    select *,case when count(*) over same_market=1 then market
        else market||' · Grid '||row_number() over (same_market order by west,grid_key,id) end as label
    from map_series where seq=1 window same_market as (partition by lower(term),market)
  ), organic_days as (
    -- Retain absences until after the date comparison to avoid resurrecting
    -- a position that has disappeared or treating an absence as rank zero.
    select distinct on (lower(trim(s.keyword)),s.location,s.device,s.locale,s.data_source,s.snapshot_date)
      trim(s.keyword) as term,s.location,s.device,s.locale,s.data_source,s.snapshot_date as day,
      case when s.position>0 then s.position end as pos
    from public.serp_snapshots s
    where 'seo'=any(v_modules) and s.client_id=p_client_id and lower(trim(s.search_engine))='google'
      and s.snapshot_date between p_from and p_to and trim(s.keyword)<>''
    order by lower(trim(s.keyword)),s.location,s.device,s.locale,s.data_source,s.snapshot_date desc,s.id
  ), organic as (
    select *,row_number() over series as seq,lead(pos) over series as prior,lead(day) over series as prior_day
    from organic_days window series as (partition by lower(term),location,device,locale,data_source order by day desc)
  ), ranks as (
    select 'Maps' as channel,term,label,day,hits as value,prior,prior_day,points_recorded as points,
      case when cells is not null then jsonb_build_object('rows',h,'cols',w,'cells',cells) end as grid from maps
    union all
    select 'Search',term,coalesce(nullif(concat_ws(' · ',nullif(trim(location),''),nullif(trim(device),'')),''),'Unspecified'),
      day,pos,prior,case when prior is not null then prior_day end,null,null
    from organic where seq=1 and pos is not null
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('channel',channel,'keyword',term,
    'location',label,'date',day,'current',value,'previous',prior,'previousDate',prior_day,
    'points',points,'grid',grid)) order by channel,case when channel='Search' then value end,day desc,term,label),'[]'::jsonb)
    into v_result from ranks;
  return v_result;
end;
$$;
revoke all on function pulse_private.rankings(uuid,date,date) from public, anon, authenticated, service_role;
-- Only the account-facing fields used by Questions, Authority and Experts.
-- This runs inside the signed-in dashboard, without relying on staff-only feeds.
create function pulse_private.strategy(p_client_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  services text[];
  questions jsonb := '[]';
  sources jsonb := '{"authority":[],"experts":[],"opportunities":[]}';
  -- Suppress contact details and links in free-text labels. Only public
  -- HTTPS links from dedicated public fields may be returned separately.
  contact constant text := '@|https?://|www\.|\m[0-9]{3}\)?[ .-]?[0-9]{3}[ .-]?[0-9]{4}\M';
  link_pattern constant text := '^https://([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}(/[a-z0-9._~/-]*)?$';
  private_link constant text := '(^https://|\.)(googleusercontent\.com|docs\.google\.com|drive\.google\.com|supabase\.(co|com)|clickup\.com|os\.spearlance\.com|localhost|internal|local)(/|$)|/(private|admin|auth|login|invite|share|token|reset|preview|account|api|dashboard|sign-in|signed|access)(/|$)|/[a-z0-9_-]{40,}(/|$)|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[.][.]';
begin
  perform pulse_private.check_lead_access(p_client_id, false);
  select array(
    select f.module_key
    from public.client_fulfillment_modules f
    join public.fulfillment_modules m on m.key=f.module_key and m.is_available
    where f.client_id=p_client_id and f.state='active'
      and (f.effective_from is null or f.effective_from<=current_date)
      and (f.effective_to is null or f.effective_to>=current_date)
  ) into services;

  if 'aeo'=any(services) then
    -- Only active questions. A draft evaluation never becomes an approved answer.
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'question', btrim(q.question_text),
      'stage', coalesce(s.label,'Unstaged'),
      'coverage', case when q.coverage_state in ('adequate','partial','unanswered','needs_review')
                        then q.coverage_state else 'unknown' end,
      'pendingReview', coalesce(q.evaluation_verification_status not in ('verified','provider_reported'),true),
      'page', case when q.coverage_state='adequate' then answer.url end
    )) order by q.created_at,q.id),'[]') into questions
    from public.buyer_question_current q
    left join public.buyer_journey_stages s on s.key=q.stage_key
    left join lateral (
      select p.url from public.buyer_question_pages l
      join public.website_pages p on p.client_id=l.client_id and p.id=l.page_id
      where l.client_id=q.client_id and l.question_id=q.id
        and l.relation_type='answers' and l.relation_state='verified'
        and p.http_status=200 and p.content_status='published' and p.is_indexable
        and p.url ~* link_pattern and p.url !~* private_link
      order by l.page_id limit 1
    ) answer on true
    where q.client_id=p_client_id and q.status='active' and btrim(q.question_text)<>''
      and q.question_text !~* contact;
  end if;

  if 'authority'=any(services) then
    -- Use the existing account name for the root, even when the business
    -- entity's other details have not been reviewed. Never expose staff IDs.
    with account as (
      select c.name, (select e.id from public.authority_entities e
        where e.client_id=c.id and e.entity_type='business' and e.status='active'
        order by e.is_primary desc,e.created_at,e.id limit 1) as business
      from public.clients c where c.id=p_client_id
    ), owners as materialized (
      select 'n0' as ref, business as id, 'business' as subtype, name as label, null::text as title
      from account
      union all
      select 'e'||row_number() over(order by e.name,e.id), e.id, 'expert', btrim(e.name),
             case when e.role_title !~* contact then nullif(btrim(e.role_title),'') end
      from public.authority_entities e
      where e.client_id=p_client_id and e.status='active' and e.entity_type='expert'
        and e.verification_status='verified' and btrim(e.name)<>'' and e.name !~* contact
    ), raw(kind,category,label,owner_id,rel,href,id) as (
      select 'profile','Profiles',platform_name,entity_id,'has_profile',profile_url,id
        from public.authority_entity_profiles where client_id=p_client_id and verification_status='verified'
      union all
      select 'credential','Credentials',credential_name,entity_id,'holds',null,id
        from public.authority_credentials where client_id=p_client_id and verification_status='verified'
      union all
      select 'membership','Memberships',organization,entity_id,'member_of',null,id
        from public.authority_memberships where client_id=p_client_id and verification_status='verified'
      union all
      select 'citation','Citations',directory_platform,entity_id,'listed_on',listing_url,id
        from public.business_citations where client_id=p_client_id and verification_status='verified'
      union all
      select 'maps_listing','Maps listings',listed_business_name,null,'has_listing',null,id
        from public.maps_listings where client_id=p_client_id and verification_status='verified' and is_client
      union all
      select 'media_feature','Media features',publication,entity_id,'featured_in',feature_url,id
        from public.media_features where client_id=p_client_id and verification_status='verified'
    ), evidence as materialized (
      select 'r'||row_number() over (order by kind,r.label,r.id) as ref, kind, category, btrim(r.label) as label,
        o.ref as owner_ref, rel,
        case when href ~* link_pattern and href !~* private_link then href end as url
      from raw r join owners o on o.id=r.owner_id or (r.owner_id is null and o.ref='n0')
      where btrim(r.label)<>'' and r.label !~* contact
    ), vertices as (
      select ref,'entity' as kind,subtype,label,null::text as url,
        case when subtype='expert' then 'verified' else 'unverified' end as state from owners
      union all
      select ref,kind,null,label,url,'verified' from evidence
    ), connections as (
      select 'n0' as src,ref as dest,'has_expert' as rel from owners where subtype='expert'
      union all
      select owner_ref,ref,rel from evidence
    )
    select jsonb_build_object(
      'opportunities', '[]'::jsonb,
      'experts', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name',o.label,'role',o.title,'features',(select count(*) from evidence e
          where e.owner_ref=o.ref and e.kind='media_feature')
      )) order by o.label,o.ref) from owners o where subtype='expert'),'[]'),
      'authority',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name',label,'group',category,'verified',true,'url',url
      )) order by category,label,ref) from evidence),'[]')
    ) || case when exists(select 1 from connections) then jsonb_build_object('graph',jsonb_build_object(
      'rootId','n0',
      'nodes',(select jsonb_agg(jsonb_build_object('id',ref,'kind',kind,'subtype',subtype,
        'label',label,'state',state,'url',url) order by (ref='n0') desc,kind,label,ref) from vertices),
      'edges',(select jsonb_agg(jsonb_build_object('source',src,'target',dest,
        'relation',rel,'state','verified') order by src,dest) from connections),
      'totals',jsonb_build_object(
        'backlinks',(select count(*) from public.backlinks where client_id=p_client_id and verification_status='verified'),
        'referringDomains',(select count(distinct referring_domain) from public.backlinks where client_id=p_client_id and verification_status='verified'),
        'reviews',(select count(*) from public.authority_reviews where client_id=p_client_id and verification_status='verified'),
        'averageRating',(select round(avg(rating),2) from public.authority_reviews where client_id=p_client_id and verification_status='verified'),
        'competitorListings',(select count(*) from public.maps_listings where client_id=p_client_id and not is_client and verification_status='verified')
      )
    )) else '{}'::jsonb end into sources;
  end if;

  return sources || jsonb_build_object('questions',questions);
end;
$$;
revoke all on function pulse_private.strategy(uuid) from public,anon,authenticated,service_role;

-- The authenticated Pulse page receives only client data. All lead contacts
-- remain behind the separate, permission-checked lead review request.
create function pulse_private.client_dashboard(p_client_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (pg_catalog.now() at time zone 'UTC')::date;
  first_day date := today - 89;
  search_data jsonb;
  lead_counts jsonb;
  lead_summary jsonb;
  fit boolean;
begin
  perform pulse_private.check_lead_access(p_client_id,false);
  search_data := pulse_private.client_search_summary(p_client_id,first_day,today);
  if search_data ? 'budget' or (search_data->>'in_review')::integer is distinct from 0 then
    raise exception 'Invalid search projection' using errcode='42501';
  end if;

  -- Only project totals. Never expose the lead page or its metadata to Home.
  lead_counts := pulse_private.lead_report(p_client_id,first_day,today,0,'all');
  if (lead_counts->>'enabled')::boolean then
    lead_summary := jsonb_build_object(
      'submissions', lead_counts->'submissions', 'unreviewed', lead_counts->'unreviewed',
      'sales', lead_counts->'sales', 'revenue', lead_counts->'revenue');
  end if;
  fit := jsonb_array_length(public.pulse_customer_fit_map(p_client_id,first_day,today)->'rows') > 0;

  return jsonb_build_object(
    'client',p_client_id,'from',first_day,'to',today,'asOf',now(),
    'performance',pulse_private.performance(p_client_id,today-31,today-4),
    'strategy',pulse_private.strategy(p_client_id),
    'ranks',pulse_private.rankings(p_client_id,first_day,today),
    'search',search_data - 'scans',
    'hasFit',coalesce(fit,false),'leads',lead_summary
  );
end;
$$;
create function public.pulse_client_dashboard(p_client_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select pulse_private.client_dashboard(p_client_id);
$$;
revoke all on function pulse_private.client_dashboard(uuid), public.pulse_client_dashboard(uuid) from public, anon, authenticated;
grant execute on function pulse_private.client_dashboard(uuid), public.pulse_client_dashboard(uuid) to authenticated;
notify pgrst, 'reload schema';
