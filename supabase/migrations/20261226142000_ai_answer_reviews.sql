-- Keep the provider response immutable. Only the last human assessment is
-- joined to each response. Prior assessments remain in the fulfillment audit.
create table public.ai_answer_reviews (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  observation_id uuid not null unique,
  verdict text not null check (verdict in ('recorded','no','yes','first')),
  accuracy text not null check (accuracy in ('unknown','accurate','incorrect')),
  customer_fit text not null check (customer_fit in ('unknown','fits','mismatch')),
  alternative text not null check (length(alternative) <= 300),
  reason text not null check (length(reason) <= 2000),
  evidence text not null check (length(btrim(evidence)) between 1 and 2000),
  correction text not null check (length(correction) <= 2000),
  reviewed_at timestamptz not null default clock_timestamp(),
  reviewed_by uuid references auth.users(id) on delete set null,
  foreign key (client_id, observation_id)
    references public.ai_query_observations(client_id, id) on delete cascade,
  check (accuracy <> 'incorrect' or length(btrim(correction)) > 0),
  check (alternative = '' or reason <> '')
);
create index ai_answer_reviews_by_client on public.ai_answer_reviews (client_id, reviewed_at desc);
alter table public.ai_answer_reviews enable row level security;
revoke all on public.ai_answer_reviews from public, anon, authenticated;
grant select on public.ai_answer_reviews to authenticated;
create policy "AI visibility staff can read answer reviews" on public.ai_answer_reviews
  for select to authenticated using (client_id in (select public.fulfillment_module_client_ids('ai_visibility')));
create trigger ai_answer_reviews_audit after insert or update or delete on public.ai_answer_reviews
  for each row execute function public.fulfillment_audit();

create function public.ff_review_ai_answer(
  _client_id uuid, _observation_id uuid, _expected_at timestamptz,
  _verdict text, _accuracy text, _customer_fit text, _alternative text,
  _reason text, _evidence text, _correction text
) returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare
  obs public.ai_query_observations;
  saved timestamptz;
  recommended boolean;
begin
  perform public.ff_require_module(_client_id, 'ai_visibility');
  perform public.ff_require_person('review an AI answer');
  select * into obs from public.ai_query_observations
    where client_id = _client_id and id = _observation_id and response_status = 'ok'
      and nullif(btrim(ai_response), '') is not null;
  if not found then
    perform public.ff_fail('INVALID_INPUT', 'Choose a recorded answer with text for this client.');
  end if;
  recommended := case when _verdict = 'recorded' then obs.client_recommended else _verdict in ('yes','first') end;
  if _customer_fit <> 'unknown' and not recommended then
    perform public.ff_fail('INVALID_INPUT', 'Only grade fit when this business is recommended.');
  end if;
  if _accuracy <> 'unknown' and not (obs.client_mention or recommended) then
    perform public.ff_fail('INVALID_INPUT', 'Only grade accuracy when the answer discusses the client.');
  end if;
  if _evidence !~ '[^[:space:]]' or (_accuracy = 'incorrect' and _correction !~ '[^[:space:]]')
    or ((_alternative ~ '[^[:space:]]' or recommended) and _reason !~ '[^[:space:]]') then
    perform public.ff_fail('INVALID_INPUT', 'Add evidence, a reason for each recommendation and any correction.');
  end if;
  if _expected_at is null then
    insert into public.ai_answer_reviews
      (client_id, observation_id, verdict, accuracy, customer_fit, alternative, reason, evidence, correction, reviewed_by)
    values (_client_id, _observation_id, _verdict, _accuracy, _customer_fit, btrim(_alternative),
            btrim(_reason), btrim(_evidence), btrim(_correction), auth.uid())
    on conflict (observation_id) do nothing returning reviewed_at into saved;
  else
    update public.ai_answer_reviews set verdict = _verdict, accuracy = _accuracy,
      customer_fit = _customer_fit, alternative = btrim(_alternative), reason = btrim(_reason),
      evidence = btrim(_evidence), correction = btrim(_correction), reviewed_at = clock_timestamp(), reviewed_by = auth.uid()
    where client_id = _client_id and observation_id = _observation_id and reviewed_at = _expected_at
    returning reviewed_at into saved;
  end if;
  if saved is null then
    perform public.ff_fail('CONFLICT', 'Another reviewer saved changes. Reload the review before saving.');
  end if;
  return saved;
end;
$$;
revoke all on function public.ff_review_ai_answer(uuid,uuid,timestamptz,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ff_review_ai_answer(uuid,uuid,timestamptz,text,text,text,text,text,text,text) to authenticated;

-- A scoped, paged read. The caller's table permissions and RLS apply to every
-- join. Full answer text is requested only when a reviewer opens a row.
create view public.ai_answer_assessments with (security_invoker = true) as
select o.client_id, o.id, o.ai_prompt, o.ai_model, o.ai_platform, o.snapshot_date, o.observed_at,
  o.client_mention, o.cited_in_answer, o.client_recommended, o.prominence,
  o.locale, o.target_market, o.brand_position,
  nullif(btrim(o.ai_response), '') is not null as has_text,
  array(select distinct m.mentioned_name from public.ai_brand_mentions m
    where m.observation_id = o.id and m.client_id = o.client_id
      and not m.client_mention and m.is_recommendation order by 1) as other_picks,
  r.verdict, r.accuracy, r.customer_fit, r.alternative, r.reason, r.evidence, r.correction, r.reviewed_at
from public.ai_query_observations o
left join public.ai_answer_reviews r on r.observation_id = o.id and r.client_id = o.client_id
where o.response_status = 'ok';
revoke all on public.ai_answer_assessments from public, anon, authenticated;
grant select on public.ai_answer_assessments to authenticated;
