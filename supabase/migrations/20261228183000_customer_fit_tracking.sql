-- A reviewed public search is independent of a private situation or owner sign-off.
-- Do not enable a plan, change a budget or submit a provider request here.
alter table public.customer_fit_scenarios
  add unique (client_id,id),
  add column test_prompt text not null default '' check (length(test_prompt)<=1000),
  add column test_locale text not null default 'en-US' check (test_locale in ('en-US','en-CA','en-AU')),
  add column track_prompt boolean not null default false,
  add constraint fit_public_prompt check (not track_prompt or (
    length(btrim(test_prompt))>=3 and test_prompt !~* '(site|inurl|intitle|intext|filetype|cache|related|allin[a-z]+):'));
grant insert (test_prompt,test_locale,track_prompt), update (test_prompt,test_locale,track_prompt)
 on public.customer_fit_scenarios to authenticated;

-- The admin client setup screen may prepare drafts before the AEO service starts.
-- This does not enroll an account or give any client access to internal records.
create policy "Admin prepares onboarding maps" on public.customer_fit_scenarios
  for all to authenticated using (
    (select public.fulfillment_caller_kind()) = 'admin' and client_id in
      (select id from public.clients where status='active' and access_locked is false)
  ) with check (
    (select public.fulfillment_caller_kind()) = 'admin' and client_id in
      (select id from public.clients where status='active' and access_locked is false)
  );

alter table public.ai_tracked_questions
  add column customer_fit_scenario_id uuid,
  add column fit_managed boolean not null default false,
  add constraint ai_fit_tenant foreign key (client_id,customer_fit_scenario_id)
    references public.customer_fit_scenarios(client_id,id) on delete set null (customer_fit_scenario_id);
create unique index ai_fit_link on public.ai_tracked_questions(client_id, customer_fit_scenario_id)
  where customer_fit_scenario_id is not null;

create function public.sync_customer_fit_prompt() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  normalized text := lower(regexp_replace(btrim(new.test_prompt),'\s+',' ','g'));
  pid uuid;
  existing public.ai_tracked_questions;
begin
  if tg_op='UPDATE' and (old.track_prompt,old.test_prompt,old.test_locale,old.question_id)
    is not distinct from (new.track_prompt,new.test_prompt,new.test_locale,new.question_id) then
    return new;
  end if;
  if not new.track_prompt and (tg_op='INSERT' or not old.track_prompt) then return new; end if;

  -- Never rewrite a prompt behind past observations. Unlink an exact match we
  -- borrowed, or pause a prompt the map itself created when it is superseded.
  update public.ai_tracked_questions set customer_fit_scenario_id=null,
      status=case when fit_managed and status='active' then 'paused' else status end
    where client_id=new.client_id and customer_fit_scenario_id=new.id
      and (not new.track_prompt or prompt_normalized<>normalized or locale<>new.test_locale);
  if not new.track_prompt then return new; end if;
  if not (public.has_fulfillment_module(new.client_id,'aeo')
          and public.has_fulfillment_module(new.client_id,'ai_visibility')
          and exists (select from public.clients where id=new.client_id
                      and status='active' and access_locked is false)) then
    raise exception 'Active AEO and AI visibility are required to link a test.' using errcode='42501';
  end if;

  select * into existing from public.ai_tracked_questions where client_id=new.client_id
    and locale=new.test_locale and prompt_normalized=normalized for update;
  if found then
    if existing.customer_fit_scenario_id is not null and existing.customer_fit_scenario_id<>new.id then
      raise exception 'This prompt is already linked to a different situation.' using errcode='23505';
    end if;
    update public.ai_tracked_questions set customer_fit_scenario_id=new.id,
      buyer_question_id=case when fit_managed then new.question_id else buyer_question_id end
      where id=existing.id;
    return new;
  end if;

  insert into public.ai_prompt_sets (client_id,record_key,name,locale,data_source,created_by)
    values (new.client_id,'customer-fit/'||new.test_locale,'Customer Fit Map · '||new.test_locale,
      new.test_locale,'customer_fit_map',auth.uid())
    on conflict (client_id,record_key) do nothing;
  select id into strict pid from public.ai_prompt_sets where client_id=new.client_id
    and record_key='customer-fit/'||new.test_locale and data_source='customer_fit_map'
    and locale=new.test_locale and status='active';
  insert into public.ai_tracked_questions(client_id,record_key,prompt_text,locale,
    prompt_set_id,buyer_question_id,status,data_source,created_by,customer_fit_scenario_id,fit_managed)
    values (new.client_id,'customer-fit/'||gen_random_uuid(),btrim(new.test_prompt),new.test_locale,
      pid,new.question_id,'active','customer_fit_map',auth.uid(),new.id,true);
  return new;
end;
$$;
revoke all on function public.sync_customer_fit_prompt() from public,anon,authenticated;
create trigger sync_customer_fit_prompt after insert or update of test_prompt,test_locale,track_prompt,question_id
  on public.customer_fit_scenarios for each row execute function public.sync_customer_fit_prompt();

-- Seed a private interview prompt for an actual new service, never synthetic
-- customer evidence. Ignore duplicate imports and do not republish edits.
create function public.start_service_fit_draft() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.status,'active')<>'active' or coalesce(btrim(new.name),'')=''
     or not exists (select from public.clients c where c.id=new.client_id
                    and c.status='active' and c.access_locked is false) then return new; end if;
  if tg_op='UPDATE' and coalesce(old.status,'active')='active' and old.name=new.name then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.client_id::text||lower(btrim(new.name)),0));
  if not exists (select from public.customer_fit_scenarios s where s.client_id=new.client_id
                and lower(btrim(s.service))=lower(btrim(new.name))) then
    insert into public.customer_fit_scenarios(client_id,service,situation,evidence,owner_question)
      values (new.client_id,btrim(new.name),'What should I know before choosing a provider for '||btrim(new.name)||'?',
              'Service catalog only. Check against a real recent inquiry.',
              'Who requested this service recently, what made it a good fit, and when would you refer someone elsewhere?');
  end if;
  return new;
end;
$$;
revoke all on function public.start_service_fit_draft() from public,anon,authenticated;
create trigger start_service_fit_draft after insert or update of name,status on public.services
  for each row execute function public.start_service_fit_draft();
