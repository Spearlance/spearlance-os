-- Independent study. No FK to clients and no portal grants.
create table public.research_study (
 id int primary key check(id=1), name text not null, status text not null default 'screening',
 cap_usd numeric(12,6) not null default 100 check (cap_usd between 0 and 100),
 pilot_cap_usd numeric(12,6) not null default 15 check(pilot_cap_usd between 0 and 15),
 spent_usd numeric(12,6) not null default 0, reserved_usd numeric(12,6) not null default 0,
 rounds int not null default 3, target int not null default 100 check(target=100),
 created_at timestamptz not null default now(), seed text not null default 'sl-2027-pilot-r1'
);
insert into public.research_study(id,name) values(1,'2027 Local Search Visibility Report · Pilot');
create table public.research_market (
 id integer primary key check(id between 1 and 20), city text not null,state text not null, industry text not null,
 eligible int default 0, lat float, lng float, category text, unique(city,state,industry)
);
create table public.research_firm (
 id int generated always as identity primary key, market_id int not null references public.research_market, name text not null, domain text not null,
 place_id text not null unique, stars numeric not null,reviews int not null, eligibility text not null default 'pending' check(eligibility in ('pending','qualified','excluded')),
 slot int check(slot between 1 and 5), qualification_note text not null default '',award text not null default 'unknown',award_note text not null default '',
 award_urls text[] default '{}',location_pages text not null default 'unknown',page_urls text[] default '{}',
 evidence jsonb default '{}', draw_order int, unique(market_id,slot),
 check(eligibility <> 'qualified' or (slot is not null and reviews between 20 and 30 and stars between 4.5 and 5))
);
create unique index research_one_brand on public.research_firm(domain) where eligibility='qualified';
create table public.research_job (
 key text primary key,kind text not null check(kind in ('discover','profile','site','organic','ai')),market_id int not null references public.research_market,
 firm_id int references public.research_firm, payload jsonb not null, platform text,round int,ordinal int,
 status text not null default 'pending', created_at timestamptz default now(), due timestamptz not null default now(),
 claimed_at timestamptz,finished_at timestamptz,attempts int not null default 0, limit_usd numeric(12,6) not null check(limit_usd>=0), actual numeric(12,6),
 result jsonb, error text, provider_id text, mentions int[] default '{}',citations int[] default '{}',
 unique(market_id,platform,round,ordinal)
);
create index research_job_due on public.research_job(status,due);
create index research_job_firm on public.research_job(firm_id);
do $$declare t text; begin foreach t in array array['research_study','research_market','research_firm','research_job'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update on public.%I to service_role',t);
end loop;end$$;
create function public.research_claim(n int) returns setof public.research_job language plpgsql set search_path='' as $$
declare s public.research_study; j public.research_job; budget numeric; begin
 select * into s from public.research_study where id=1 for update;
 if s.status not in ('screening','running') then return;end if;
 budget:=least(s.cap_usd,s.pilot_cap_usd)-s.spent_usd-s.reserved_usd;
 -- Never retry an unknown bill automatically. GETs and public site reads are safe to replay.
 update public.research_job set status=case when provider_id is not null or kind='site' then 'pending' else 'reconcile' end,error='Lease expired'
 where status='processing' and claimed_at<now()-interval '6 minutes';
 for j in select * from public.research_job where status='pending' and due<=now() and (kind<>'ai' or s.status='running')
 order by due,key limit least(greatest(1,n),20) for update skip locked loop
 if j.limit_usd>budget then continue;end if;
 budget:=budget-j.limit_usd;
 update public.research_job set status='processing',claimed_at=now(),attempts=attempts+1 where key=j.key returning * into j;
 return next j;
 end loop;
 update public.research_study set reserved_usd=least(s.cap_usd,s.pilot_cap_usd)-s.spent_usd-budget where id=1;
end$$;
create function public.research_finish(k text,attempt int,outcome text,cost numeric,provider text,info jsonb,msg text,delay_seconds int) returns void language plpgsql set search_path='' as $$
declare j public.research_job; begin
 perform 1 from public.research_study where id=1 for update;
 select * into j from public.research_job where key=k and status='processing' and attempts=attempt for update;
 if not found then return;end if;
 if outcome not in ('pending','ready','failed','reconcile') then raise exception 'Invalid state'; end if;
 if cost is null or cost<0 then outcome:='reconcile';end if;
 if outcome<>'reconcile' then
 update public.research_study set reserved_usd=reserved_usd-j.limit_usd,spent_usd=spent_usd+cost,
 status=case when cost>j.limit_usd then 'paused' else status end where id=1;
 end if;
 update public.research_job set status=outcome, actual=coalesce(actual,0)+coalesce(cost,0),
 limit_usd=case when outcome='pending' and (provider is not null or j.provider_id is not null) then 0 else limit_usd end,
 provider_id=coalesce(provider,provider_id),result=coalesce(info,result),error=left(msg,240),
 due=now()+make_interval(secs=>greatest(1,delay_seconds)), finished_at=case when outcome='ready' or outcome='failed' then now() end where key=k;
end$$;
revoke all on function public.research_claim(int),public.research_finish(text,int,text,numeric,text,jsonb,text,int) from public,anon,authenticated;
grant execute on function public.research_claim(int),public.research_finish(text,int,text,numeric,text,jsonb,text,int) to service_role;
