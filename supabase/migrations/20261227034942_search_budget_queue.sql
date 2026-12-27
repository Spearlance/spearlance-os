-- One atomic authorization per charge. All dates and resets use US Eastern time.
create table public.search_spend_months(
 period date primary key, ceiling numeric not null default 50 check (ceiling between 0 and 50),
 opening_hold numeric not null default 0, committed numeric not null default 0 check(committed>=0)
);
-- Recorded and estimated December usage ~34.10, with historical billing gaps.
insert into public.search_spend_months(period,opening_hold) values(date '2026-12-01',45);
create table public.search_charges(
 id uuid primary key default gen_random_uuid(),period date references public.search_spend_months not null,
 client_id uuid references public.clients on delete set null, kind text not null, reference text, provider_id text,
 reserved numeric not null check(reserved>0), actual numeric check(actual>=0), created_at timestamptz default now(), settled_at timestamptz
);
create index search_charge_lookup on public.search_charges(reference,kind);
create table public.search_plans(
 client_id uuid primary key references public.clients on delete cascade,
 enabled boolean default false not null,weekly_limit int not null default 25 check(weekly_limit between 0 and 100),
 next_week date not null,next_month date not null,next_discovery date not null);
create table public.search_tasks(
 id uuid primary key default gen_random_uuid(),client_id uuid not null references public.clients on delete cascade,
 question_id uuid, kind text check(kind in ('chatgpt','gemini','google_ai','volume','mentions')) not null,
 state text default 'pending' not null check(state in ('pending','sending','waiting','fetching','done','empty','failed','review','cancelled')),
 task_key text not null unique,run_date date not null, priority int not null, locale text not null,prompt text,
 payload jsonb not null default '{}',insights jsonb not null default '{}',charge_id uuid references public.search_charges,
 provider_id text,attempts int default 0,polls int default 0,due timestamptz default now(),last_error text,
 updated_at timestamptz default now(),created_at timestamptz default now(),foreign key(client_id,question_id) references public.ai_tracked_questions(client_id,id) on delete cascade
);
create index search_tasks_due on public.search_tasks(state,due,priority);
create index search_tasks_client on public.search_tasks(client_id,run_date,kind);
create unique index search_tasks_provider on public.search_tasks(provider_id) where provider_id is not null;
do $$ declare t text;begin
foreach t in array array['search_spend_months','search_charges','search_plans','search_tasks'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from PUBLIC,anon,authenticated',t);
 execute format('grant select on public.%I to service_role',t);
end loop;end $$;

create function public.search_reserve(p_client uuid,p_kind text,p_max numeric) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare m date:=date_trunc('month',now() at time zone 'America/New_York')::date; r uuid;
begin
 if p_max is null or p_max<=0 or p_max>5 then return null;end if;
 insert into search_spend_months(period) values(m) on conflict do nothing;
 update search_spend_months set committed=committed+p_max where period=m
  and committed+opening_hold+p_max<=ceiling;
 if not found then return null;end if;
 insert into search_charges(period,client_id,kind,reserved) values(m,p_client,p_kind,p_max) returning id into r;
 return r;
end $$;
create function public.search_settle(p_id uuid,p_actual numeric,p_provider text default null) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare r search_charges;
begin
 if p_actual is null or p_actual<0 then return;end if;
 update search_charges set actual=p_actual,settled_at=now(),provider_id=coalesce(p_provider,provider_id)
 where id=p_id and settled_at is null returning * into r;
 if found then
 update search_spend_months set committed=committed+p_actual-r.reserved,
 ceiling=case when p_actual>r.reserved then 0 else ceiling end where period=r.period;
 end if;
end $$;
CREATE OR REPLACE FUNCTION public.local_grid_claim_due(_budget_usd numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  m public.local_grid_monitors;
  v_attempt uuid;
  v_place text;
  charge uuid;
BEGIN
  -- A collector that died leaves its attempt open.
  WITH dead AS (
    UPDATE public.local_grid_attempts SET status = 'failed', error = 'The run did not finish.', finished_at = now()
     WHERE status = 'running' AND started_at < now() - interval '15 minutes' RETURNING monitor_id)
  UPDATE public.local_grid_monitors SET last_error = 'The run did not finish.', next_run_at = now() + interval '1 day'
   WHERE id IN (SELECT monitor_id FROM dead);

  IF (SELECT COALESCE(sum(cost_usd), 0) FROM public.local_grid_attempts WHERE started_at >= date_trunc('month', now())) >= _budget_usd THEN
    RETURN NULL;
  END IF;
  SELECT * INTO m FROM public.local_grid_monitors lm
   WHERE lm.status = 'active' AND lm.next_run_at <= now() AND public.has_fulfillment_module(lm.client_id, 'local_seo')
     AND NOT EXISTS (SELECT 1 FROM public.local_grid_attempts a WHERE a.monitor_id = lm.id AND a.status = 'running')
   ORDER BY lm.next_run_at, lm.id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF m.id IS NULL THEN RETURN NULL; END IF;
  -- The Place ID is read now, so correcting it on the client account is enough.
  SELECT COALESCE(
    (SELECT l.google_place_id FROM public.client_locations l WHERE l.id = m.client_location_id),
    (SELECT COALESCE(g.google_place_id, l.google_place_id) FROM public.gbp_profiles g
       LEFT JOIN public.client_locations l ON l.id = g.client_location_id WHERE g.id = m.gbp_profile_id)) INTO v_place;
  IF m.keyword ~* '(site|intitle|inurl|filetype|allintext|intext|allintitle|allinurl|related|cache):' THEN RETURN NULL; END IF;
  charge := public.search_reserve(m.client_id,'scheduled_maps',0.002*m.grid_size*m.grid_size);
  IF charge IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.local_grid_attempts (client_id, monitor_id) VALUES (m.client_id, m.id) RETURNING id INTO v_attempt;
  UPDATE public.search_charges SET reference=v_attempt::text WHERE id=charge;
  RETURN to_jsonb(m) || jsonb_build_object('attempt_id', v_attempt, 'place_id', v_place);
END $function$
;
create function public.search_maps_settle() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status='complete' then
 perform public.search_settle(id,new.cost_usd,null) from search_charges where reference=new.id::text and kind='scheduled_maps';
 end if;
 return new;
end $$;
create trigger search_maps_settlement after update of status on public.local_grid_attempts for each row execute function public.search_maps_settle();

-- Hold initial scheduling until deployment checks pass. The cohort is explicit, never opt new clients in silently.
insert into search_plans(client_id,next_week,next_month,next_discovery)
select client_id, (now() at time zone 'America/New_York')::date, date '2027-01-01', (now() at time zone 'America/New_York')::date
from client_fulfillment_modules m where module_key='ai_visibility' and state='active' and exists
(select from ai_tracked_questions q where q.client_id=m.client_id and q.status='active');

create function public.search_plan_due() returns int language plpgsql security definer set search_path=public,pg_temp as $$
declare p search_plans; d date:=(now() at time zone 'America/New_York')::date; n int:=0; freq date;
begin
 for p in select * from search_plans where enabled and least(next_week,next_month,next_discovery)<=d
 and has_fulfillment_module(client_id,'ai_visibility') for update skip locked loop
 if least(p.next_week,p.next_month)<=d then
 -- Stable market-balanced cohort. The month's full run also satisfies the weekly sample if both land together.
 insert into search_tasks(client_id,question_id,kind,task_key,run_date,priority,locale,prompt,payload)
 select p.client_id,q.id,k,concat_ws('/',q.id,k,d),d,rn,q.locale,q.prompt_text,jsonb_build_object('market',q.target_market)
 from (
 select b.*,row_number() over(order by market_seq, buyer_question_id is null,id) rn from (
 select a.*, row_number() over(partition by a.target_market order by a.buyer_question_id is null,a.id) market_seq
 from ai_tracked_questions a join ai_prompt_sets s on s.client_id=a.client_id and s.id=a.prompt_set_id
 where a.client_id=p.client_id and a.status='active' and s.status='active' and a.locale in ('en-US','en-CA','en-AU')
 and a.prompt_text !~* '(site|inurl|intitle|intext|filetype|cache|related|allin[a-z]+):'
 ) b ) q cross join unnest(array['chatgpt','gemini','google_ai']) k
 where (p.next_month<=d or rn<=p.weekly_limit)
 and exists(select from ai_platforms a where a.platform_key=k and a.is_active and a.approved_for_paid_collection)
 on conflict do nothing;
 end if;
 if p.next_discovery<=d then
 -- Batches are isolated by client and market. Preserve the question IDs to map sparse results.
 insert into search_tasks(client_id,kind,task_key,run_date,priority,locale,payload)
 select p.client_id,'volume',concat_ws('/',p.client_id,'vol',d,locale,batch),d,30,locale,jsonb_object_agg(id::text,prompt_text)
 from (select q.*, (row_number() over(partition by q.locale order by q.id)-1)/500 batch
 from ai_tracked_questions q join ai_prompt_sets s on s.client_id=q.client_id and s.id=q.prompt_set_id and s.status='active'
 where q.client_id=p.client_id and q.status='active' and length(q.prompt_text)<=250 and q.locale in ('en-US','en-CA','en-AU')) v group by locale,batch
 on conflict do nothing;
 insert into search_tasks(client_id,kind,task_key,run_date,priority,locale,prompt)
 select distinct c.id,'mentions',concat_ws('/',c.id,'mentions',d,q.locale),d,31,q.locale,
 lower(split_part(regexp_replace(coalesce(nullif(c.domain,''),c.website_url),'^(https?://)?(www\.)?','','i'),'/',1))
 from clients c join ai_tracked_questions q on q.client_id=c.id where c.id=p.client_id and q.status='active' and q.locale in ('en-US','en-CA','en-AU')
 and coalesce(nullif(c.domain,''),c.website_url) is not null on conflict do nothing;
 end if;
 freq:=(date_trunc('month',d)+interval '1 month')::date;
 update search_plans set next_week=case when next_week<=d then d+7 else next_week end,
 next_month=case when next_month<=d then freq else next_month end,next_discovery=case when next_discovery<=d then freq else next_discovery end where client_id=p.client_id;
 n:=n+1;
 end loop;return n;
end $$;

create function public.search_claim(p_limit int,p_submit boolean) returns setof jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare j search_tasks; a uuid; ceiling numeric; info jsonb;
begin
 -- A missing POST response may have been billed. Never repeat a submission in that state.
 update search_tasks set state='review',last_error='Submission unconfirmed. Verify provider task before retry.'
 where state='sending' and updated_at<now()-interval '6 minutes';
 update search_tasks set state='waiting' where state='fetching' and updated_at<now()-interval '6 minutes';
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
  a:=search_reserve(j.client_id,j.kind,ceiling);
  if a is null then
   update search_tasks set due=now()+interval '3 hours',last_error='Monthly collection budget' where id=j.id;continue;
  end if;
  update search_charges set reference=j.id::text where id=a;
  update search_tasks set state='sending',updated_at=now(),charge_id=a,attempts=attempts+1 where id=j.id returning * into j;
 else
  update search_tasks set state='fetching',updated_at=now(),polls=polls+1 where id=j.id returning * into j;
 end if;
 select jsonb_build_object('names',(select jsonb_agg(distinct name) from (
 select c.name union all select c.company_name union all select c.brand_name union all
 select mentioned_name from ai_brand_mentions where client_id=c.id and client_mention
 ) v where length(name)>=4 and lower(name)<>'sunshine state'),
 'competition',(select jsonb_agg(cp.name) from competitors cp where cp.client_id=c.id and char_length(cp.name) between 4 and 150))
 into info from clients c where c.id=j.client_id;
 return next to_jsonb(j)||info;
 end loop;
end $$;

create function public.search_finish(p_job uuid,p_lease int,p_state text,p_provider text default null,
 p_cost numeric default null,p_data jsonb default '{}',p_error text default null)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare j search_tasks; oid uuid; rid uuid; hosts text[]; rec_key text; stat text;
 h text; own boolean; names jsonb; link text; ccount int:=0; total int:=0; m jsonb; marker int:=0;
begin
 select * into j from search_tasks where id=p_job for update;
 if not found or j.state not in ('sending','fetching') or p_lease<>j.attempts+j.polls then return 'stale';end if;
 if p_state not in ('waiting','done','empty','failed','review','retry') then raise exception 'Unsupported outcome';end if;
 if j.state='sending' then
   if p_cost is not null then perform search_settle(j.charge_id,p_cost,p_provider);end if;
   if p_state='retry' then
    if p_cost=0 and j.attempts<3 and p_provider is null then
     update search_tasks set state='pending',due=now()+interval '15 minutes'*attempts,last_error=p_error,updated_at=now() where id=j.id;
     return 'pending';
    end if;
    p_state:='failed';
   end if;
 end if;
 p_provider:=coalesce(j.provider_id,p_provider);
 if p_state='waiting' and (p_provider is null or j.polls>=25) then p_state:='review';p_error:='Unresolved provider result';end if;
 if p_state='waiting' then
   update search_tasks set state='waiting',provider_id=p_provider,due=now()+make_interval(secs=>least(900,60*(1+j.polls))),
   last_error=p_error,updated_at=now() where id=j.id;
   return 'waiting';
 end if;
 if p_state in ('done','empty') and j.kind in ('chatgpt','gemini','google_ai') then
  rec_key:='visibility/'||j.id;
  stat:=case when p_state='empty' then 'empty' else 'ok' end;
  names:=coalesce(p_data->'brands','[]');
  if stat='empty' then names:='[]';end if;
  select array_agg(distinct v) into hosts from (
   select ff_ai_host(website_url) v from clients where id=j.client_id
   union select ff_ai_host('https://'||domain) from clients where id=j.client_id
   union select ff_ai_host('https://'||domain) from client_domains where client_id=j.client_id
  ) d where v is not null;
  select count(*),count(*)filter(where exists(select from unnest(hosts) x where ff_ai_host(url)=x or ff_ai_host(url) like '%.'||x))
  into total,ccount from jsonb_array_elements_text(p_data->'sources') url where stat='ok';
  insert into ai_visibility_runs(client_id,run_key,source,unit_count,cost_amount,cost_currency,started_at,finished_at,notes)
  select j.client_id,rec_key,'dataforseo_queue',1,actual,case when actual is not null then 'USD' end,created_at,now(),
  concat('Standard queue. ',j.locale,' country setting. ',j.kind,' ',left(p_data->>'model',80),'. ',coalesce(p_error,''))
  from search_charges where id=j.charge_id returning id into rid;
  insert into ai_query_observations(client_id,record_key,tracked_question_id,platform_id,run_id,ai_platform,ai_prompt,target_market,locale,
  snapshot_date,observed_at,response_status,ai_response,client_mention,cited_in_answer,client_recommended,client_citation_count,total_citation_count,brand_position,
  sentiment,data_source,provider_result_id,verification_status)
  values(j.client_id,rec_key,j.question_id,(select id from ai_platforms where platform_key=j.kind and model_key='default' limit 1),
   rid,j.kind,j.prompt,j.payload->>'market',j.locale,j.run_date,now(),stat,left(p_data->>'answer',20000),
   exists(select from jsonb_array_elements(names) e where (e->>'client')::boolean),ccount>0,
   exists(select from jsonb_array_elements(names) e where (e->>'client')::boolean and (e->>'recommended')::boolean),ccount,total,
   (select min((e->>'position')::int) from jsonb_array_elements(names)e where (e->>'client')::boolean),
   (select e->>'sentiment' from jsonb_array_elements(names)e where (e->>'client')::boolean limit 1),'dataforseo_queue',p_provider,'provider_reported') returning id into oid;
  for m in select * from jsonb_array_elements(names) loop
   marker:=marker+1;
   insert into ai_brand_mentions(client_id,observation_id,record_key,mentioned_name,client_mention,competitor_id,
   mention_position,is_recommendation,sentiment,context_excerpt,data_source,provider_result_id,verification_status)
   values(j.client_id,oid,rec_key||'/m/'||marker,m->>'name',(m->>'client')::boolean,
    case when not (m->>'client')::boolean then (select id from competitors where client_id=j.client_id and ff_ai_norm(name)=ff_ai_norm(m->>'name') limit 1) end,
    (m->>'position')::int,(m->>'recommended')::boolean,m->>'sentiment',left(m->>'context',400),'search_name_match_v1',p_provider,'inferred') on conflict do nothing;
  end loop;
  marker:=0;
  if stat='ok' then
  for link in select * from jsonb_array_elements_text(p_data->'sources') loop
   marker:=marker+1; h:=ff_ai_host(link); own:=exists(select from unnest(hosts) x where h=x or h like '%.'||x);
   insert into ai_citations(client_id,observation_id,record_key,cited_url,cited_domain,citation_position,client_citation,competitor_id,data_source,provider_result_id,verification_status)
    values(j.client_id,oid,rec_key||'/s/'||marker,link,h,marker,own,
    case when not own then (select id from competitors where client_id=j.client_id and (domain=h or h like '%.'||domain) order by length(domain) desc limit 1) end,
    'dataforseo_queue',p_provider,'provider_reported');
  end loop;
  end if;
 end if;
 update search_tasks set state=p_state,provider_id=p_provider,insights=p_data-'answer',last_error=left(p_error,200),updated_at=now() where id=j.id;
 return p_state;
end $$;
do $$ declare fn regprocedure;begin
for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
 ('search_reserve','search_settle','search_maps_settle','search_plan_due','search_claim','search_finish') loop
 execute format('revoke execute on function %s from PUBLIC,anon,authenticated',fn);
 execute format('grant execute on function %s to service_role',fn);
end loop;end $$;

-- Stop only an exact mirrored duplicate in Boca Raton. Preserve the old evidence.
update public.local_grid_monitors m set status='paused',last_error='Eastern longitude mirrors an active Boca Raton grid. Excluded from automatic collection.'
where m.center_lng=80.1289 and m.center_lat=26.3683 and m.status='active'
and exists (select from public.client_locations l where l.id=m.client_location_id and l.country='US' and lower(l.city)='boca raton')
and exists(select from public.local_grid_monitors v where v.client_id=m.client_id and v.client_location_id=m.client_location_id and v.status='active' and v.keyword=m.keyword and v.center_lat=m.center_lat and v.center_lng=-m.center_lng and v.grid_size=m.grid_size and m.grid_spacing_m=v.grid_spacing_m);

