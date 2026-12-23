-- Independent of Windsor's ordinary GSC and Ads sync. One site per client/provider.
create table reporting.search_performance (
 client_id uuid not null references public.clients(id) on delete cascade,
 provider text not null check (provider in ('google_ai','bing_search','bing_ai')),
 property text not null check (property <> ''),
 report text not null check (report in ('daily','page','query')),
 period_start date not null, period_end date not null,
 dimension_key text not null default '',
 key_hash text generated always as (md5(dimension_key)) stored,
 clicks bigint check (clicks>=0), impressions bigint check (impressions>=0),
 avg_position numeric check (avg_position>=0),
 citations bigint check (citations>=0), cited_pages numeric check (cited_pages>=0),
 synced_at timestamptz not null default now(),
 check (period_start <= period_end and (report <> 'daily' or period_end=period_start)),
 check ((report='daily')=(dimension_key='')),
 check ((provider='bing_ai' and citations is not null and clicks is null and impressions is null)
 or (provider<>'bing_ai' and clicks is not null and impressions is not null and citations is null and cited_pages is null)),
 check (provider<>'google_ai' or (report<>'query' and avg_position is null and period_start=period_end)),
 primary key(client_id,provider,property,report,period_start,period_end,key_hash)
);
create table reporting.search_sync_status (
 client_id uuid not null references public.clients(id) on delete cascade,
 provider text not null check (provider in ('google_ai','bing_search','bing_ai')),
 property text not null, report text not null check (report in ('daily','page','query')),
 status text not null check (status in ('ok','empty','error','unmapped','awaiting_import')),
 detail text not null, checked_at timestamptz not null default now(),
 from_date date, to_date date, rows_written int not null default 0,
 primary key(client_id,provider,report)
);
alter table reporting.search_performance enable row level security;
alter table reporting.search_sync_status enable row level security;
revoke all on reporting.search_performance,reporting.search_sync_status from public,anon,authenticated;
grant select on reporting.search_performance,reporting.search_sync_status to authenticated;
grant all on reporting.search_performance,reporting.search_sync_status to service_role;
create policy read_search_performance on reporting.search_performance for select to authenticated
 using (public.is_internal_staff((select auth.uid())) or public.has_client_access((select auth.uid()),client_id));
create policy read_search_sync_status on reporting.search_sync_status for select to authenticated
 using (public.is_internal_staff((select auth.uid())));
-- One atomic, idempotent write per property and report. No user-callable RPC.
create function reporting.store_search_rows(p_client uuid,p_provider text,p_property text,p_report text,p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 insert into reporting.search_performance(client_id,provider,property,report,period_start,period_end,dimension_key,clicks,impressions,avg_position,citations,cited_pages)
 select p_client,p_provider,p_property,p_report,period_start,period_end,dimension_key,clicks,impressions,avg_position,citations,cited_pages
 from jsonb_to_recordset(p_rows) r(period_start date,period_end date,dimension_key text,clicks bigint,impressions bigint,avg_position numeric,citations bigint,cited_pages numeric)
 on conflict(client_id,provider,property,report,period_start,period_end,key_hash) do update set
 clicks=excluded.clicks, impressions=excluded.impressions,avg_position=excluded.avg_position,
 citations=excluded.citations,cited_pages=excluded.cited_pages,synced_at=now()
 where reporting.search_performance.dimension_key=excluded.dimension_key;
 get diagnostics n=row_count;
 if n<>jsonb_array_length(p_rows) then raise exception 'Search row count mismatch'; end if;
 return n;
end $$;
revoke all on function reporting.store_search_rows(uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function reporting.store_search_rows(uuid,text,text,text,jsonb) to service_role;
notify pgrst,'reload schema';
