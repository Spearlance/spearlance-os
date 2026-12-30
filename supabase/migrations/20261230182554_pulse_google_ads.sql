-- One verified Google Ads customer per reporting client. The private mapping
-- and evidence references must never be part of a client-facing response.
create table pulse_private.google_ads_sources (
  client_id uuid primary key references public.clients(id) on delete cascade,
  connector_account_id uuid not null unique references reporting.connector_accounts(id) on delete cascade,
  customer_id text not null unique check (customer_id ~ '^[0-9]{10}$'),
  currency text not null check (currency='USD'),
  account_zone text not null check (account_zone='America/Los_Angeles'),
  tracking_from date not null,
  verified_from date, verified_to date, verified_spend numeric(15,2), evidence text,
  check ((verified_from is null and verified_to is null and verified_spend is null and evidence is null)
      or (verified_from is not null and verified_to is not null and verified_spend is not null
          and verified_spend >= 0 and evidence is not null and verified_from >= tracking_from
          and verified_to >= verified_from))
);
alter table pulse_private.google_ads_sources enable row level security;
revoke all on pulse_private.google_ads_sources from public, anon, authenticated, service_role;

-- Internal helper invoked only from the existing authenticated, enabled lead report.
-- Use daily account totals exclusively. Campaign rows and Google conversion
-- counts can include other actions and must never inflate the denominator.
create function pulse_private.paid_lead_totals(p_client_id uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  src record;
  first_day date;
  last_day date;
  amount numeric;
  n bigint;
begin
  select s.*,a.is_active,a.last_synced_at into src
  from pulse_private.google_ads_sources s
  join reporting.connector_accounts a on a.id=s.connector_account_id and a.client_id=s.client_id
    and a.connector='google_ads' and replace(a.account_id,'-','')=s.customer_id
  join pulse_private.lead_settings opt on opt.client_id=s.client_id and opt.enabled
  where s.client_id=p_client_id;
  if not found then return null; end if;

  first_day := greatest(p_from,src.tracking_from);
  last_day := least(p_to,(now() at time zone src.account_zone)::date - 1);
  if src.is_active and src.last_synced_at is not null then
    -- The most recent day may be partial. Only use days that were refreshed
    -- after local midnight and show the actual dates covered by the import.
    select min(d.metric_date),max(d.metric_date),round(sum(d.spend),2)
      into first_day,last_day,amount
    from reporting.google_ads_daily d
    where d.client_id=p_client_id and d.connector_account_id=src.connector_account_id
      and d.metric_date between first_day and last_day
      and d.metric_date < (d.synced_at at time zone src.account_zone)::date
      and d.spend is not null;
  elsif src.last_synced_at is null and src.verified_from>=first_day and src.verified_to<=last_day then
    -- A dated account report is indivisible. Never prorate, extend, or add
    -- this fallback to a synced total.
    first_day := src.verified_from;
    last_day := src.verified_to;
    amount := src.verified_spend;
  end if;
  if amount is null or amount<0 or first_day>last_day then return null; end if;

  select count(distinct coalesce('click:'||nullif(btrim(l.gclid),''),'lead:'||l.id::text)) into n
  from reporting.leads l
  where l.client_id=p_client_id and l.channel='google_ads'
    and l.status in ('new','mql','sql','sale')
    and l.created_at >= (first_day::timestamp at time zone src.account_zone)
    and l.created_at < ((last_day+1)::timestamp at time zone src.account_zone);

  return jsonb_build_object('from',first_day,'to',last_day,'currency',src.currency,
    'spend',amount,'leads',n,'costPerLead',round(amount/nullif(n,0),2));
end;
$$;
revoke all on function pulse_private.paid_lead_totals(uuid,date,date) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION pulse_private.lead_report(p_client_id uuid, p_from date, p_to date, p_page integer, p_filter text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  scope jsonb := jsonb_build_object('client',p_client_id,'from',p_from,'to',p_to,'page',p_page,'filter',p_filter);
  result jsonb;
  paid_totals jsonb;
begin
  perform pulse_private.check_lead_access(p_client_id,false);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_from < date '2000-01-01' or p_to < p_from or p_to > current_date + 1
     or p_page is null or p_page < 0 or p_filter is null
     or p_filter not in ('all','unreviewed','mql','sql','spam','sale')
  then raise exception 'Invalid report filters' using errcode='22023'; end if;
  if not exists (select from pulse_private.lead_settings where client_id=p_client_id and enabled) then
    return scope || jsonb_build_object('enabled',false,'rows','[]'::jsonb);
  end if;

  -- Imported MQLs are not evidence of a human review. Keep one row per
  -- submission, with period totals independent of filter and pagination.
  with leads as materialized (
    select l.id,l.created_at,l.status,case when l.status='sale' then l.sale_value end as sale_value,
      coalesce(r.status=l.status and r.sale_value is not distinct from l.sale_value,false) as reviewed
    from reporting.leads l
    left join lateral (
      select a.status,a.sale_value from pulse_private.lead_reviews a
      where a.lead_id=l.id and a.client_id=p_client_id order by a.id desc limit 1
    ) r on true
    where l.client_id=p_client_id
      and l.created_at >= (p_from::timestamp at time zone 'UTC')
      and l.created_at < ((p_to+1)::timestamp at time zone 'UTC')
  ), filtered as (
    select * from leads where p_filter='all' or status=p_filter or (p_filter='unreviewed' and not reviewed)
  ), page as (
    select * from filtered order by created_at desc,id desc limit 10 offset p_page::bigint*10
  ), display_rows as (
    select p.id,p.created_at,l.updated_at,l.name,l.email,l.phone,l.source,l.channel,p.status,p.sale_value,p.reviewed
    from page p join reporting.leads l on l.id=p.id and l.client_id=p_client_id
  )
  select jsonb_build_object(
    'enabled',true,'total',(select count(*) from filtered),'submissions',count(*),
    'unreviewed',count(*) filter(where not reviewed),'sales',count(*) filter(where status='sale'),
    'revenue',coalesce(sum(sale_value),0),
    'rows',coalesce((select jsonb_agg(d order by d.created_at desc,d.id desc) from display_rows d),'[]'::jsonb)
  ) into result from leads;
  paid_totals := pulse_private.paid_lead_totals(p_client_id,p_from,p_to);
  return scope || result || case when paid_totals is null then '{}'::jsonb
    else jsonb_build_object('googleAds',paid_totals) end;
end;
$function$;

CREATE OR REPLACE FUNCTION pulse_private.client_dashboard(p_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if lead_counts ? 'googleAds' then
      lead_summary := lead_summary || jsonb_build_object('googleAds',lead_counts->'googleAds');
    end if;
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
$function$;

-- A connector that is awaiting Windsor permission must not share the select_accounts
-- request with established accounts. Existing mappings stay on the batched path.
alter table reporting.connector_accounts add column sync_separately boolean not null default false;
notify pgrst,'reload schema';
