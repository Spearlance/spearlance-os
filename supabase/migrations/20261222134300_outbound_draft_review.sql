-- Private agency pipeline. A prospect is never a client, submission or reporting lead.
insert into public.feature_flags (key, name, description, category, enabled)
values ('outbound_sales', 'Outbound sales', 'Private prospect review. No delivery.', 'internal', false)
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
grant select on public.sales_prospects to authenticated;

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


-- Copy review is separate from campaign approval. Only named admins may access it.
create table public.sales_reviewers (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.sales_reviewers enable row level security;
revoke all on public.sales_reviewers from public,anon,authenticated;
grant select on public.sales_reviewers to authenticated;
create policy own_membership on public.sales_reviewers for select to authenticated
using(user_id=(select auth.uid()) and (select public.has_role(auth.uid(),'admin'::public.app_role)));
create policy named_reviewers on public.sales_prospects as restrictive for all to authenticated
using (exists(select 1 from public.sales_reviewers));
alter table public.sales_prospects
 add column map_coordinates text not null default '',
 add column review_state text not null default 'pending' check (review_state in ('pending','approved','hold')),
 add column review_reason text not null default '',
 add column address_checked boolean not null default false,
 add column reviewed_by uuid,
 add column reviewed_at timestamptz;
revoke all on public.sales_prospects from service_role;
grant update(review_state,recommendation) on public.sales_prospects to authenticated;
create function public.guard_outbound_copy() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if old.stage <> 'research' and (old.recommendation,old.review_state) is distinct from (new.recommendation,new.review_state) then
      raise exception 'Review is closed';
    end if;
    if (old.email,old.domain,old.expert) is distinct from (new.email,new.domain,new.expert) then
      new.address_checked:=false;
      new.review_state:='pending';
    end if;
    if new.recommendation is distinct from old.recommendation and new.review_state='approved' then
      new.review_state:='pending';
    end if;
  end if;
  if new.review_reason<>'' or not new.address_checked then
    if new.review_state='approved' then raise exception 'Resolve contact checks first'; end if;
    new.review_state:='hold';
  end if;
  if new.review_state='approved' and (new.stage <> 'research' or new.email='' or
      length(trim(new.recommendation)) < 80 or new.recommendation like '%{{%' or
      position(chr(10) in new.recommendation)<2 or new.recommendation not ilike '%no thanks%' or
      new.recommendation not like '%Concord, NH 03301%') then raise exception 'Incomplete draft'; end if;
  if tg_op='UPDATE' and old.review_state is distinct from new.review_state then
    new.reviewed_by:=auth.uid();
    new.reviewed_at:=clock_timestamp();
  end if;
  return new;
end;
$$;
revoke all on function public.guard_outbound_copy() from public, anon, authenticated;
create trigger guard_outbound_copy before insert or update on public.sales_prospects
for each row execute function public.guard_outbound_copy();

-- Compare the exact versions reviewed, including on mobile. All or nothing.
create function public.review_sales_copy(batch jsonb, decision text) returns int
language plpgsql security invoker set search_path='' as $$
declare changed int;
begin
  if decision is null or decision not in ('pending','approved','hold') or batch is null
     or jsonb_array_length(batch) not between 1 and 100 then raise exception 'Invalid review'; end if;
  update public.sales_prospects p set review_state=decision
  from jsonb_to_recordset(batch) b(id uuid, updated_at timestamptz)
  where p.id=b.id and p.updated_at=b.updated_at and p.stage='research'
    and p.review_reason='' and p.address_checked and (decision <> 'approved' or p.review_state='pending');
  get diagnostics changed=row_count;
  if changed<>jsonb_array_length(batch) then raise exception 'Refresh before continuing'; end if;
  return changed;
end;
$$;
revoke all on function public.review_sales_copy(jsonb,text) from public, anon;
grant execute on function public.review_sales_copy(jsonb,text) to authenticated;

create table public.sales_instantly_pilot (
  campaign_id uuid primary key,
  workspace_id uuid not null,
  webhook_id uuid unique not null,
  key_digest text not null check (key_digest ~ '^[0-9a-f]{64}$'),
  accepting boolean not null default false,
  test_until timestamptz,
  tested_at timestamptz,
  name text not null,
  snapshot_at timestamptz not null,
  status_code int not null,
  daily_limit int not null check (daily_limit > 0),
  sender_count int not null check (sender_count >= 0),
  lead_count int not null check (lead_count >= 0),
  template_subject text not null,
  template_body text not null,
  singleton boolean unique not null default true check(singleton)
);
create table public.sales_instantly_candidates (
  campaign_id uuid not null references public.sales_instantly_pilot(campaign_id),
  prospect_id uuid not null references public.sales_prospects(id),
  position smallint not null check(position > 0),
  disposition text not null check(disposition in ('Research','Hold','Watch','Set aside')),
  next_check text not null,
  primary key (campaign_id, prospect_id),
  unique (campaign_id,position)
);
create table public.sales_instantly_events (
  campaign_id uuid not null references public.sales_instantly_pilot(campaign_id),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  event_type text not null check (event_type ~ '^[a-z_]{2,60}$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(),
  primary key (campaign_id, fingerprint)
);
create index sales_instantly_events_recent on public.sales_instantly_events(campaign_id,received_at desc);

do $policies$
declare rel text;
begin
  foreach rel in array array['sales_instantly_pilot','sales_instantly_candidates','sales_instantly_events'] loop
    execute format('alter table public.%I enable row level security',rel);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role',rel);
    execute format($policy$create policy outbound_admin on public.%I for select to authenticated
      using (exists(select 1 from public.sales_reviewers) and (select public.has_role(auth.uid(), 'admin'::public.app_role))
        and exists(select 1 from public.feature_flags where key='outbound_sales' and enabled))$policy$,rel);
  end loop;
end $policies$;
grant select (campaign_id, name, snapshot_at, status_code, daily_limit, sender_count, lead_count,
  template_subject, template_body, accepting, tested_at) on public.sales_instantly_pilot to authenticated;
grant select on public.sales_instantly_candidates to authenticated;
grant select (campaign_id, event_type, occurred_at, received_at) on public.sales_instantly_events to authenticated;
grant select, update(tested_at) on public.sales_instantly_pilot to service_role;
grant insert, select on public.sales_instantly_events to service_role;

-- The receiver sends only a digest, opaque event fingerprint and allowlisted metadata.
-- A short commissioning window acknowledges delivery without acting on synthetic events.
create function public.receive_sales_instantly(
  token_digest text, source_workspace text, source_campaign text, kind text,
  event_time timestamptz, event_key text
) returns text language plpgsql security invoker set search_path = '' as $$
declare binding public.sales_instantly_pilot%rowtype;
begin
  select * into binding from public.sales_instantly_pilot where accepting and key_digest=token_digest;
  if not found or not exists(select 1 from public.feature_flags where key='outbound_sales' and enabled) then
    return 'denied';
  end if;
  if binding.test_until > clock_timestamp() then
    update public.sales_instantly_pilot set tested_at=clock_timestamp() where campaign_id=binding.campaign_id;
    return 'probe';
  end if;
  if source_workspace is distinct from binding.workspace_id::text
    or source_campaign is distinct from binding.campaign_id::text then
    return 'denied';
  end if;
  if event_time is null or event_key is null or kind is null or kind not in (
    'email_sent','email_bounced','email_opened','email_link_clicked','reply_received',
    'lead_unsubscribed','campaign_completed','account_error','lead_interested','lead_not_interested',
    'lead_neutral','lead_meeting_booked','lead_meeting_completed','lead_closed','lead_out_of_office',
    'lead_wrong_person','reply_agent_needs_action','custom_label_any_positive','custom_label_any_negative'
  ) then return 'ignored'; end if;
  insert into public.sales_instantly_events(campaign_id,fingerprint,event_type,occurred_at)
  values (binding.campaign_id,event_key,kind,event_time) on conflict do nothing;
  return 'accepted';
end;
$$;
revoke all on function public.receive_sales_instantly(text,text,text,text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.receive_sales_instantly(text,text,text,text,timestamptz,text) to service_role;
notify pgrst, 'reload schema';

