-- Dev pilot, one campaign per UTC day. No scheduler, flag changes or outbound calls.
-- Keep this schema outside the Data API. Only service_role can use the two RPCs.
-- Never include raw contacts in a key, error or log. All amounts are USD millionths.
create schema sales_research;
revoke all on schema sales_research from public, anon, authenticated;
grant usage on schema sales_research to service_role;

create table sales_research.days (
  day date primary key,
  campaign text not null check (campaign ~ '^[0-9a-f]{64}$'),
  max_micros integer not null check (max_micros between 1 and 5000000),
  reserved integer not null default 0 check (reserved between 0 and max_micros),
  frozen boolean not null default false
);

create table sales_research.steps (
  day date not null references sales_research.days(day),
  operation_key text not null check (operation_key ~ '^[0-9a-f]{64}$'),
  kind text not null,
  token uuid not null,
  micros integer not null check (micros between 0 and 5000000),
  claimed_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  cost integer check (cost >= 0),
  result jsonb,
  primary key (day, operation_key)
);
-- An unanswered reservation survives midnight, including a worker crash between
-- the provider response and finish. There is deliberately no timeout or takeover.
create unique index sales_research_pending on sales_research.steps(operation_key)
  where finished_at is null;

alter table sales_research.days enable row level security;
alter table sales_research.steps enable row level security;
revoke all on sales_research.days, sales_research.steps from public, anon, authenticated, service_role;
grant select, insert, update (reserved, frozen) on sales_research.days to service_role;
grant select, insert, update (finished_at, cost, result) on sales_research.steps to service_role;

create function public.sales_research_claim(
  p_day date, p_campaign text, p_key text, p_kind text, p_micros integer, p_limit integer, p_token uuid
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  ledger sales_research.days%rowtype;
  prior sales_research.steps%rowtype;
  first_today boolean;
begin
  if current_user <> 'service_role' then
    raise insufficient_privilege using message = 'Server research only';
  end if;
  if p_day is distinct from (clock_timestamp() at time zone 'UTC')::date
     or p_campaign is null or p_campaign !~ '^[0-9a-f]{64}$'
     or p_key is null or p_key !~ '^[0-9a-f]{64}$' or p_token is null
     or p_kind is null or p_kind not in ('dataforseo','apify','verify','find','eve','save','decision')
     or p_limit is null or p_limit not between 1 and 5000000
     or p_micros is null or p_micros not between 0 and 5000000
     or (p_micros = 0 and p_kind not in ('decision','save')) then
    raise invalid_parameter_value using message = 'Invalid research reservation';
  end if;

  -- The day row serializes both pure reads and reservations across replicas.
  insert into sales_research.days(day, campaign, max_micros)
  values (p_day, p_campaign, p_limit) on conflict (day) do nothing;
  first_today := found;
  select * into strict ledger from sales_research.days where day = p_day for update;
  if not exists (select from public.feature_flags where key = 'outbound_sales' and enabled) then
    raise insufficient_privilege using message = 'Outbound sales disabled';
  end if;
  if p_day <> (clock_timestamp() at time zone 'UTC')::date
     or ledger.campaign <> p_campaign or ledger.max_micros <> p_limit then
    raise invalid_parameter_value using message = 'Research day or configuration changed';
  end if;
  if first_today then
    -- Results may contain provider and owner data. Only today's results can be replayed.
    update sales_research.steps set result = null where day < p_day and result is not null;
  end if;
  if ledger.frozen then
    return jsonb_build_object('status', 'budget', 'reserved', ledger.reserved);
  end if;

  select * into prior from sales_research.steps
    where day = p_day and operation_key = p_key;
  if found then
    if prior.kind <> p_kind or prior.micros <> p_micros then
      raise invalid_parameter_value using message = 'Research operation changed';
    end if;
    if prior.finished_at is not null and prior.result is not null then
      return jsonb_build_object('status', 'done', 'reserved', ledger.reserved, 'result', prior.result);
    end if;
    return jsonb_build_object('status', 'pending', 'reserved', ledger.reserved);
  end if;
  if exists (select from sales_research.steps where operation_key = p_key and finished_at is null) then
    return jsonb_build_object('status', 'pending', 'reserved', ledger.reserved);
  end if;
  if ledger.reserved + p_micros > p_limit or
     (p_kind = 'verify' and (select count(*) from sales_research.steps where day = p_day and kind = 'verify') >= 10) then
    return jsonb_build_object('status', 'budget', 'reserved', ledger.reserved);
  end if;
  insert into sales_research.steps(day, operation_key, kind, token, micros)
    values (p_day, p_key, p_kind, p_token, p_micros);
  update sales_research.days set reserved = reserved + p_micros
    where day = p_day returning reserved into ledger.reserved;
  return jsonb_build_object('status', 'claimed', 'reserved', ledger.reserved);
end;
$$;

create function public.sales_research_finish(
  p_day date, p_campaign text, p_key text, p_token uuid, p_result jsonb, p_cost integer
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  allowance integer;
begin
  if current_user <> 'service_role'
     or not exists (select from public.feature_flags where key = 'outbound_sales' and enabled) then
    raise insufficient_privilege using message = 'Server research disabled';
  end if;
  -- Take the same day lock as claim. A late finish can reconcile an older date,
  -- but must never publish yesterday's personal data into today's replay cache.
  perform 1 from sales_research.days where day = p_day and campaign = p_campaign for update;
  if not found then
    raise invalid_parameter_value using message = 'Unknown research day';
  end if;
  select micros into allowance from sales_research.steps
    where day = p_day and operation_key = p_key and token = p_token and finished_at is null;
  if not found or p_cost < 0 then
    raise invalid_parameter_value using message = 'Invalid or completed research claim';
  end if;
  if p_cost > allowance then
    -- Commit the freeze even if the payload is unusable. Raising would undo it.
    update sales_research.days set frozen = true where day = p_day;
    update sales_research.steps set finished_at = clock_timestamp(), cost = p_cost
      where day = p_day and operation_key = p_key;
    return jsonb_build_object('status', 'budget');
  end if;
  if p_result is null or jsonb_typeof(p_result) not in ('object','array')
     or octet_length(p_result::text) > 4194304 then
    raise invalid_parameter_value using message = 'Missing or oversized research result';
  end if;
  update sales_research.steps set finished_at = clock_timestamp(), cost = p_cost,
    result = case when p_day = (clock_timestamp() at time zone 'UTC')::date then p_result end
    where day = p_day and operation_key = p_key;
  -- Unknown charges retain their reservation, as do lower-than-estimated costs.
  return jsonb_build_object('status', 'done');
end;
$$;

revoke all on function public.sales_research_claim(date,text,text,text,integer,integer,uuid),
  public.sales_research_finish(date,text,text,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.sales_research_claim(date,text,text,text,integer,integer,uuid),
  public.sales_research_finish(date,text,text,uuid,jsonb,integer) to service_role;

-- Retention for Dev operators. On idle days and at pilot shutdown, clear expired
-- payloads with the statement below. Include backups in the private retention policy.
-- update sales_research.steps set result = null where day < (now() at time zone 'UTC')::date;
-- After 30 days, delete reconciled steps then empty day rows. Keep unresolved
-- reservations until provider charges and any side effects have been reconciled.
-- No scheduler or automated permission to contact providers is created here.
