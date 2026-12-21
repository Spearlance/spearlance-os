-- Manual Dev setup after the outbound sales and map scripts. No campaign data in Git.
-- No trigger, scheduler, outbound HTTP or ability to modify the prospect queue.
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
      using ((select public.has_role(auth.uid(), 'admin'::public.app_role))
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
