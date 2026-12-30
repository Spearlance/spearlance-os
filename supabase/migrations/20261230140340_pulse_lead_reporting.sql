-- Optional, signed-in lead review. Settings and audit records are never part of
-- public reports. No existing client is opted in and no historical rows change.
create schema if not exists pulse_private;
revoke all on schema pulse_private from public, anon;
grant usage on schema pulse_private to authenticated;

create table pulse_private.lead_settings (
  client_id uuid primary key references public.clients(id) on delete cascade,
  enabled boolean not null default false,
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);
create table pulse_private.lead_reviews (
  id bigint generated always as identity primary key,
  lead_id uuid not null references reporting.leads(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  reviewer uuid not null,
  reviewed_at timestamptz not null default now(),
  previous_status text not null,
  previous_value numeric,
  status text not null,
  sale_value numeric
);
create index on pulse_private.lead_reviews (lead_id, id desc);
create index on pulse_private.lead_reviews (client_id);
alter table pulse_private.lead_settings enable row level security;
alter table pulse_private.lead_reviews enable row level security;
revoke all on pulse_private.lead_settings, pulse_private.lead_reviews from public, anon, authenticated;

-- Called only by the owner of these narrow endpoints. An authenticated
-- client still has no direct update permission on reporting.leads.
create function pulse_private.check_lead_access(p_client_id uuid, p_admin_only boolean)
returns void language plpgsql stable security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or p_client_id is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
    or not coalesce(public.has_client_access(actor,p_client_id),false)
    or not coalesce(public.has_role(actor,'admin') or (not p_admin_only and
      (public.has_role(actor,'client') or public.has_role(actor,'fmm'))),false)
    or not exists (select from public.clients where id=p_client_id and status='active' and access_locked is false)
  then raise exception 'Access denied' using errcode='42501'; end if;
end;
$$;
revoke all on function pulse_private.check_lead_access(uuid,boolean) from public, anon, authenticated;

create function pulse_private.set_lead_reporting(p_client_id uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pulse_private.check_lead_access(p_client_id,true);
  if p_enabled is null then raise exception 'Choose on or off' using errcode='22023'; end if;
  insert into pulse_private.lead_settings(client_id,enabled,changed_by)
    values(p_client_id,p_enabled,auth.uid())
    on conflict(client_id) do update set enabled=excluded.enabled,changed_by=excluded.changed_by,changed_at=now();
  return p_enabled;
end;
$$;

create function pulse_private.lead_report(p_client_id uuid,p_from date,p_to date,p_page integer,p_filter text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  scope jsonb := jsonb_build_object('client',p_client_id,'from',p_from,'to',p_to,'page',p_page,'filter',p_filter);
  result jsonb;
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
  return scope || result;
end;
$$;

create function pulse_private.review_lead(p_client_id uuid,p_lead_id uuid,p_expected_updated_at timestamptz,
  p_status text,p_sale_value numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  prev record;
begin
  perform pulse_private.check_lead_access(p_client_id,false);
  -- Serialize writes with the admin switch, including from an already open tab.
  perform 1 from pulse_private.lead_settings where client_id=p_client_id and enabled for share;
  if not found then raise exception 'Access denied' using errcode='42501'; end if;
  if p_status is null or p_status not in ('mql','sql','spam','sale')
    or (p_sale_value is not null and (p_status <> 'sale' or p_sale_value < 0
      or p_sale_value > 999999999999.99 or round(p_sale_value,2) <> p_sale_value))
  then raise exception 'Invalid status or sale amount' using errcode='22023'; end if;

  select status,sale_value into prev from reporting.leads
    where id=p_lead_id and client_id=p_client_id and updated_at=p_expected_updated_at for update;
  if not found then raise exception 'Lead unavailable or changed' using errcode='P0002'; end if;

  -- Follow the existing manual reporting workflow for retrospective stage dates.
  update reporting.leads set
    status=p_status, status_reason='Pulse review', sale_value=p_sale_value,
    mql_at=case when p_status in ('mql','sql','sale') then coalesce(mql_at,created_at) else mql_at end,
    sql_at=case when p_status in ('sql','sale') then coalesce(sql_at,created_at) else sql_at end,
    sale_at=case when p_status='sale' then coalesce(sale_at,created_at) else sale_at end
    where id=p_lead_id and client_id=p_client_id;
  insert into pulse_private.lead_reviews(lead_id,client_id,reviewer,previous_status,previous_value,status,sale_value)
    values(p_lead_id,p_client_id,auth.uid(),prev.status,prev.sale_value,p_status,p_sale_value);
  return true;
end;
$$;

create function public.set_pulse_lead_reporting(p_client_id uuid,p_enabled boolean)
returns boolean language sql security invoker set search_path = '' as $$
  select pulse_private.set_lead_reporting(p_client_id,p_enabled);
$$;
create function public.pulse_lead_report(p_client_id uuid,p_from date,p_to date,
  p_page integer default 0,p_filter text default 'all')
returns jsonb language sql stable security invoker set search_path = '' as $$
  select pulse_private.lead_report(p_client_id,p_from,p_to,p_page,p_filter);
$$;
create function public.review_pulse_lead(p_client_id uuid,p_lead_id uuid,p_expected_updated_at timestamptz,
  p_status text,p_sale_value numeric)
returns boolean language sql security invoker set search_path = '' as $$
  select pulse_private.review_lead(p_client_id,p_lead_id,p_expected_updated_at,p_status,p_sale_value);
$$;

revoke all on function pulse_private.set_lead_reporting(uuid,boolean), pulse_private.lead_report(uuid,date,date,integer,text),
  pulse_private.review_lead(uuid,uuid,timestamptz,text,numeric), public.set_pulse_lead_reporting(uuid,boolean),
  public.pulse_lead_report(uuid,date,date,integer,text), public.review_pulse_lead(uuid,uuid,timestamptz,text,numeric)
  from public, anon, authenticated;
grant execute on function pulse_private.set_lead_reporting(uuid,boolean), pulse_private.lead_report(uuid,date,date,integer,text),
  pulse_private.review_lead(uuid,uuid,timestamptz,text,numeric), public.set_pulse_lead_reporting(uuid,boolean),
  public.pulse_lead_report(uuid,date,date,integer,text), public.review_pulse_lead(uuid,uuid,timestamptz,text,numeric)
  to authenticated;
