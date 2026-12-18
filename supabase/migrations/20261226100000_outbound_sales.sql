-- Private agency pipeline. A prospect is never a client, submission or reporting lead.
insert into public.feature_flags (key, name, description, category, enabled)
values ('outbound_sales', 'Outbound sales', 'Admin prospect research and reviewed CSV export', 'internal', false)
on conflict (key) do nothing;

create table public.sales_prospects (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  company text not null check (btrim(company) <> ''),
  domain text not null unique check (
    domain = lower(domain) and domain !~ '^www[.]' and
    domain ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z]{2,}$'
  ),
  industry text not null default '',
  market text not null default '',
  first_name text not null default '',
  email text not null default '' check (email = lower(btrim(email))),
  expert text not null default '',
  credentials text not null default '',
  expert_url text not null default '',
  scale text not null default '',
  growth text not null default '',
  reviews integer check (reviews >= 0),
  rating numeric check (rating between 0 and 5),
  keyword text not null default '',
  checked_on text not null default '',
  maps text not null default '',
  organic integer check (organic between 1 and 11),
  mentions integer check (mentions between 0 and 100),
  prompts integer check (prompts between 1 and 100),
  evidence text not null default '',
  opportunity text not null default '',
  recommendation text not null default '',
  proof text not null default '',
  report_url text not null default '',
  verified boolean not null default false,
  stage text not null default 'research' check (stage in (
    'research', 'approved', 'exported', 'interested', 'booked', 'won', 'closed', 'suppressed'
  )),
  constraint sales_complete_review check (stage not in ('approved', 'exported') or (
    verified and organic is not null and prompts is not null and mentions is not null
    and mentions <= prompts and checked_on ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    and maps ~ '^([1-9][0-9]?|100|X)(,([1-9][0-9]?|100|X)){8}$'
    and (maps !~ '^[123](,[123]){8}$' or organic > 3 or mentions < prompts)
    and expert_url like 'https://%' and report_url like 'https://%'
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    and '' <> all(array[btrim(industry),btrim(market),btrim(first_name),btrim(expert),
      btrim(credentials),btrim(scale),btrim(growth),btrim(keyword),btrim(evidence),
      btrim(opportunity),btrim(recommendation),btrim(proof)])
  ))
);
create unique index sales_email_unique on public.sales_prospects(email) where email <> '';
create index sales_stage_idx on public.sales_prospects(stage);
alter table public.sales_prospects enable row level security;
revoke all on public.sales_prospects from public, anon, authenticated;
grant select, insert, update on public.sales_prospects to authenticated;

create policy sales_admin_only on public.sales_prospects for all to authenticated
using (
  (select public.has_role(auth.uid(), 'admin'::public.app_role))
  and exists (select 1 from public.feature_flags where key = 'outbound_sales' and enabled)
)
with check (
  (select public.has_role(auth.uid(), 'admin'::public.app_role))
  and exists (select 1 from public.feature_flags where key = 'outbound_sales' and enabled)
);

-- Suppressions reserve both domain and email. Approved content is immutable until
-- withdrawn, and an exported address cannot be re-queued. No delete grant.
create function public.guard_sales_prospect() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.stage not in ('research','suppressed') then
      raise exception 'Save research before approving it';
    end if;
    new.created_at := now();
  else
    if new.id <> old.id or new.created_at <> old.created_at or old.stage = 'suppressed' then
      raise exception 'Locked prospect';
    end if;
    if old.stage <> 'research' and
        (to_jsonb(old) - 'stage' - 'updated_at' - 'verified') is distinct from
        (to_jsonb(new) - 'stage' - 'updated_at' - 'verified') then
      raise exception 'Withdraw approval before editing';
    end if;
    if new.stage <> 'suppressed' and not (
      (old.stage = 'research' and new.stage in ('research','approved','closed')) or
      (old.stage = 'approved' and new.stage in ('research','exported','closed')) or
      (old.stage = 'exported' and new.stage in ('exported','interested','booked','won','closed')) or
      (old.stage = 'interested' and new.stage in ('booked','won','closed')) or
      (old.stage = 'booked' and new.stage in ('won','closed'))
    ) then
      raise exception 'Invalid sales stage transition';
    end if;
  end if;
  if new.stage = 'research' then new.verified := false; end if;
  if new.stage in ('approved','exported') then
    if new.checked_on::date > current_date then raise exception 'Check date is in the future'; end if;
    if exists (
      select 1 from public.clients c
      cross join lateral (values(c.domain), (c.website_url)) as site(url)
      where regexp_replace(regexp_replace(lower(btrim(site.url)), '^(https?://)?(www[.])?', ''),
        '[.]?([:/?#].*)?$', '') = new.domain
        or lower(btrim(c.primary_contact_email)) = new.email
    ) then
      raise exception 'Domain or email matches an existing client';
    end if;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function public.guard_sales_prospect() from public, anon, authenticated;
create trigger guard_sales_prospect before insert or update on public.sales_prospects
for each row execute function public.guard_sales_prospect();

-- Atomic compare-and-set on the reviewed versions. A concurrent suppression,
-- edit or other export aborts the entire batch before a file is produced.
create function public.claim_sales_export(batch jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  affected integer;
begin
  if batch is null or jsonb_array_length(batch) not between 1 and 250 then
    raise exception 'Select between 1 and 250 approved records';
  end if;
  update public.sales_prospects p set stage = 'exported'
  from jsonb_to_recordset(batch) as requested(id uuid, updated_at timestamptz)
  where p.id = requested.id and p.updated_at = requested.updated_at and p.stage = 'approved';
  get diagnostics affected = row_count;
  if affected <> jsonb_array_length(batch) then
    raise exception 'Queue changed or unavailable. Refresh before exporting';
  end if;
  return affected;
end;
$$;
revoke all on function public.claim_sales_export(jsonb) from public, anon, authenticated;
grant execute on function public.claim_sales_export(jsonb) to authenticated;
