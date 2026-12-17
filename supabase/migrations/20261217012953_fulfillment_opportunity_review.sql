-- Read-only, one approved client per call. No stored copies or background jobs.
-- Keep this schema out of the exposed Data API schemas.
create schema if not exists opportunity_internal;
revoke all on schema opportunity_internal from public, anon;
grant usage on schema opportunity_internal to authenticated;

create or replace function opportunity_internal.review(_client_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $review$
declare
  today date := (now() at time zone 'UTC')::date;
  cutoff date;
  days_seen int;
  prior_days int;
  search_items jsonb := '[]';
  gaps jsonb;
  intake jsonb;
  seo boolean;
  aeo boolean;
begin
  if auth.uid() is null or _client_id is null or public.fulfillment_caller_kind() is null
    or public.can_access_fulfillment(auth.uid(),_client_id) is not true then
    perform public.ff_fail('FORBIDDEN','No access to this client.');
  end if;
  seo := public.has_fulfillment_module(_client_id,'seo') is true;
  aeo := public.has_fulfillment_module(_client_id,'aeo') is true;
  if not (seo or aeo) then
    perform public.ff_fail('MODULE_DISABLED','Requires an active SEO or AEO module.');
  end if;

  if seo then
    select max(metric_date) into cutoff from reporting.gsc_queries_daily
      where client_id=_client_id and metric_date<=today-2;
    if cutoff is not null then
      select count(distinct metric_date) filter(where metric_date>cutoff-28),
             count(distinct metric_date) filter(where metric_date<=cutoff-28)
        into days_seen,prior_days from reporting.gsc_queries_daily
        where client_id=_client_id and metric_date between cutoff-55 and cutoff;

      -- Match only reviewed query mappings. Independent terms remain visible.
      -- Collapse duplicate property aliases before summing, never sum across domains.
      with raw as (
        select distinct on (lower(rtrim(a.account_id,'/')),d.metric_date,d.query)
          lower(rtrim(a.account_id,'/')) property,d.metric_date,d.query,d.clicks,d.impressions,d.position
        from reporting.gsc_queries_daily d join reporting.connector_accounts a
          on a.id=d.connector_account_id and a.client_id=d.client_id
        where d.client_id=_client_id and d.metric_date between cutoff-55 and cutoff
          and d.impressions>0 and length(d.query) between 3 and 160
          and d.query !~ '(@|[0-9]{5}|[[:cntrl:]]|https?://)'
        order by 1,2,3,d.synced_at desc nulls last,d.id
      ), mapped as (
        select distinct lower(rtrim(e.evidence_ref->>'property','/')) property,
          t->>'query' term,e.question_id
        from public.buyer_question_evidence e
        cross join lateral jsonb_array_elements(case when jsonb_typeof(e.evidence_ref->'queries')='array'
          then e.evidence_ref->'queries' else '[]'::jsonb end) t
        join public.buyer_questions b on b.id=e.question_id and b.client_id=e.client_id
        where aeo and e.client_id=_client_id and e.data_source='google_search_console'
          and e.evidence_type='searched' and b.status='active'
      ), grouped as (
        select r.*,case when count(m.question_id)=1 then min(m.question_id::text) end question_id
        from raw r left join mapped m on r.property=m.property and r.query=m.term
        group by r.property,r.metric_date,r.query,r.clicks,r.impressions,r.position
      ), stats as (
        select property,question_id,case when question_id is null then query end single_term,
          (array_agg(query order by impressions desc,query) filter(where metric_date>cutoff-28))[1] sample_term,
          count(distinct query) filter(where metric_date>cutoff-28) term_count,
          count(distinct metric_date) filter(where metric_date>cutoff-28) observed_days,
          sum(impressions) filter(where metric_date>cutoff-28) impressions,
          sum(clicks) filter(where metric_date>cutoff-28) clicks,
          round(sum(impressions*position) filter(where metric_date>cutoff-28 and position>0) /
            nullif(sum(impressions) filter(where metric_date>cutoff-28 and position>0),0),1) avg_position,
          sum(impressions) filter(where metric_date<=cutoff-28) prior_impressions,
          sum(clicks) filter(where metric_date<=cutoff-28) prior_clicks
        from grouped group by property,question_id,case when question_id is null then query end
      ), eligible as (
        select *, encode(sha256(convert_to(jsonb_build_array(_client_id,property,question_id,single_term)::text,'UTF8')),'hex') signal_id,
          case when avg_position<=10 then 'click_review'
          when avg_position<=20 then 'ranking_review' else 'longer_term' end reason
        from stats where avg_position>=1 and observed_days>=3 and clicks=0
          and impressions>=case when avg_position<=20 then 15 else 100 end
      ), ranked as (
        select *,row_number() over(partition by reason order by impressions desc,observed_days desc,property,sample_term,question_id) as rank
        from eligible
      )
      select coalesce(jsonb_agg(to_jsonb(r) - 'single_term' order by reason,rank),'[]'::jsonb)
        into search_items from ranked r where rank<=10;
    end if;
  end if;
  if aeo then
    -- Match existing references inside the database. Do not return messages,
    -- contact data, form ids, submission hashes, or individual submission dates.
    with evidence as materialized (
      select distinct e.question_id,e.evidence_ref->>'submission_id' sid,
        e.evidence_ref->>'question_submission_sha256' digest
      from public.buyer_question_evidence e
      where e.client_id=_client_id and e.data_source='website_form' and e.evidence_type='heard'
    ), forms as materialized (
      select id,(submitted_at at time zone 'UTC')::date submitted
      from public.website_form_submissions where client_id=_client_id
        and submitted_at>=((today-89)::timestamp at time zone 'UTC') and submitted_at<=now()
    ), matches as materialized (
      select distinct e.question_id,f.id,f.submitted
      from evidence e join forms f on f.id::text=e.sid
      union
      select h.question_id,f.id,f.submitted
      from (select question_id,array_agg(digest) hashes from evidence where digest is not null group by question_id) h
        cross join forms f
      where encode(sha256(convert_to(h.question_id::text||':'||f.id::text,'UTF8')),'hex')=any(h.hashes)
    ), signals as (
      select question_id,count(*) recent_forms,
        count(*) filter(where submitted>=today-27) forms_28d
      from matches group by question_id
    ), candidates as (
      select q.id question_id,q.question_text,q.coverage_state,q.last_evaluated_at,
         q.evaluation_verification_status,q.answer_page_id,s.recent_forms,s.forms_28d,
         case when q.last_evaluated_at is null or q.last_evaluated_at<now()-interval '30 days'
           or q.coverage_state is null or q.evaluation_verification_status in ('needs_review','rejected')
           or q.coverage_state in ('unknown','needs_review') then 'verify_coverage'
           else 'buyer_gap' end reason
      from public.buyer_question_current q join signals s on s.question_id=q.id
      where q.client_id=_client_id and q.status='active'
        and (q.coverage_state is distinct from 'adequate' or q.last_evaluated_at is null
          or q.last_evaluated_at<now()-interval '30 days')
      order by s.recent_forms desc,s.forms_28d desc,(q.coverage_state='unanswered') desc,q.id
      limit 15
    )
    select coalesce((select jsonb_agg(to_jsonb(c) order by recent_forms desc,forms_28d desc,
      (coverage_state='unanswered') desc,question_id) from candidates c),'[]'::jsonb),
      jsonb_build_object('submissions_90d',(select count(*) from forms),
        'linked_90d',(select count(distinct id) from matches),
        'unlinked_28d',(select count(*) from forms f where f.submitted>=today-27
          and not exists(select from matches m where m.id=f.id)))
      into gaps,intake;
  end if;
  return jsonb_build_object('client_id',_client_id,'as_of',today,'intake',intake,
    'form_signals',gaps,'search',case when seo then jsonb_build_object(
      'through',cutoff,'current_days',days_seen,'prior_days',prior_days,
      'quality',case when cutoff is null then 'missing' when cutoff<today-7 then 'stale'
        when days_seen<24 then 'sparse' else 'usable' end,
      'items',search_items) end);
end
$review$;
revoke all on function opportunity_internal.review(uuid) from public,anon;
grant execute on function opportunity_internal.review(uuid) to authenticated;

create or replace function public.fulfillment_get_opportunity_review(_client_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select opportunity_internal.review(_client_id) $$;
revoke all on function public.fulfillment_get_opportunity_review(uuid) from public,anon;
grant execute on function public.fulfillment_get_opportunity_review(uuid) to authenticated;
