-- The invoker keeps each base table's RLS. Do not count failed, manually
-- inferred, or historical answers to a different question as test results.
create view public.customer_fit_status with (security_invoker=true) as
  select s.*, case when ps.status='retired' then 'retired' else q.status end as tracking_status,
    case when q.id is not null then answers.tests end as tests,
    case when q.id is not null then answers.mentions end as mentions
  from public.customer_fit_scenarios s
  left join public.ai_tracked_questions q on q.client_id=s.client_id and q.customer_fit_scenario_id=s.id
    and q.locale=s.test_locale and q.prompt_normalized=lower(regexp_replace(btrim(s.test_prompt),'\s+',' ','g'))
  left join public.ai_prompt_sets ps on ps.client_id=q.client_id and ps.id=q.prompt_set_id
  left join lateral (
    select count(*) as tests, count(*) filter (where o.client_mention) as mentions
    from public.ai_query_observations o where o.client_id=q.client_id and o.tracked_question_id=q.id
      and o.response_status='ok' and o.verification_status in ('provider_reported','verified')
      and lower(regexp_replace(btrim(o.ai_prompt),'\s+',' ','g'))=q.prompt_normalized and o.locale=q.locale
  ) answers on true;
revoke all on public.customer_fit_status from public,anon,authenticated;
grant select on public.customer_fit_status to authenticated,service_role;
