-- One decision per audience and situation. Staff can record a draft before a
-- question exists. The composite FK prevents linking another client's answer.
create table public.customer_fit_scenarios (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  question_id uuid,
  segment text not null default '',
  service text not null check (service ~ '[^[:space:]]'),
  situation text not null check (situation ~ '[^[:space:]]'),
  ideal_fit text not null default '',
  exclusions text not null default '',
  limits text not null default '',
  budget text not null default '',
  alternatives text not null default '',
  evidence text not null default '',
  owner_question text not null default '',
  confirmed_by text not null default '',
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (client_id, question_id) references public.buyer_questions(client_id,id)
    on delete set null (question_id),
  check (verified_at is null or (
    confirmed_by ~ '[^[:space:]]' and evidence ~ '[^[:space:]]'
    and ideal_fit ~ '[^[:space:]]' and exclusions ~ '[^[:space:]]'
    and limits ~ '[^[:space:]]' and budget ~ '[^[:space:]]'
    and alternatives ~ '[^[:space:]]'
  ))
);
create index customer_fit_by_question on public.customer_fit_scenarios (client_id, question_id);

alter table public.customer_fit_scenarios enable row level security;
revoke all on public.customer_fit_scenarios from public, anon, authenticated;
grant select on public.customer_fit_scenarios to authenticated;
grant insert (client_id, question_id, segment, service, situation, ideal_fit, exclusions,
  limits, budget, alternatives, evidence, owner_question, confirmed_by, verified_at)
  on public.customer_fit_scenarios to authenticated;
grant update (question_id, segment, service, situation, ideal_fit, exclusions,
  limits, budget, alternatives, evidence, owner_question, confirmed_by, verified_at)
  on public.customer_fit_scenarios to authenticated;
grant select, insert, update on public.customer_fit_scenarios to service_role;

create policy "Read assigned fit maps" on public.customer_fit_scenarios
  for select to authenticated
  using (client_id in (select public.fulfillment_module_client_ids('aeo')));
create policy "Staff add fit scenarios" on public.customer_fit_scenarios
  for insert to authenticated with check (
    (select public.fulfillment_caller_kind()) in ('admin','fmm')
    and client_id in (select public.fulfillment_module_client_ids('aeo'))
  );
create policy "Staff edit fit scenarios" on public.customer_fit_scenarios
  for update to authenticated using (
    (select public.fulfillment_caller_kind()) in ('admin','fmm')
    and client_id in (select public.fulfillment_module_client_ids('aeo'))
  ) with check (
    (select public.fulfillment_caller_kind()) in ('admin','fmm')
    and client_id in (select public.fulfillment_module_client_ids('aeo'))
  );

-- Every change needs a fresh confirmation. A supplied timestamp requests
-- confirmation but only the server can determine when it was recorded.
create function public.stamp_customer_fit_scenario() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  if new.verified_at is null or (tg_op = 'UPDATE' and new.verified_at is not distinct from old.verified_at) then
    new.verified_at := null;
    new.confirmed_by := '';
  else
    if coalesce(public.fulfillment_caller_kind(), '') not in ('admin','fmm') or auth.uid() is null then
      raise insufficient_privilege using message = 'Only staff can record owner confirmation.';
    end if;
    new.verified_at := new.updated_at;
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_customer_fit_scenario() from public, anon, authenticated;
create trigger stamp_customer_fit_scenario before insert or update on public.customer_fit_scenarios
  for each row execute function public.stamp_customer_fit_scenario();
create trigger customer_fit_scenario_audit after insert or update or delete on public.customer_fit_scenarios
  for each row execute function public.fulfillment_audit();
