-- Keep provider observations immutable. A revised set of derived labels can be
-- compared with the original extractor output without buying another sample.
create view pulse_private.measured_answers with (security_invoker=true) as
select o.id,o.client_id,o.record_key,o.tracked_question_id,o.platform_id,o.run_id,
 o.ai_platform,o.ai_model,o.ai_prompt,o.target_market,o.locale,o.snapshot_date,o.observed_at,
 o.response_status,o.ai_response,o.ai_named_brands,
 case when t.id is null then o.client_mention else m.tag is not null end as client_mention,
 o.cited_in_answer,
 case when t.id is null then o.client_recommended else coalesce((m.tag->>'recommended')::bool,false) end as client_recommended,
 o.client_citation_count,o.total_citation_count,
 case when t.id is null then o.brand_position else (m.tag->>'position')::int end as brand_position,
 o.prominence,case when t.id is null then o.sentiment else m.tag->>'sentiment' end as sentiment,
 o.retrieved_url,o.data_source,o.source_url,o.provider_result_id,o.first_discovered_on,o.last_verified_at,
 o.verification_status,o.created_by,o.created_at
from public.ai_query_observations o
left join public.search_tasks t on o.data_source='dataforseo_queue' and o.client_id=t.client_id
 and o.provider_result_id=t.provider_id and o.record_key='visibility/'||t.id and t.insights?'reviewed_brands'
left join lateral (select x tag from jsonb_array_elements(t.insights->'reviewed_brands') x
 where (x->>'client')::bool limit 1) m on true;

create view pulse_private.measured_brands with (security_invoker=true) as
with reviewed as (
 select o.id oid,t.client_id,t.insights->'reviewed_brands' tags from public.search_tasks t
 join public.ai_query_observations o on o.client_id=t.client_id and o.provider_result_id=t.provider_id
 and o.data_source='dataforseo_queue' and o.record_key='visibility/'||t.id
 where t.insights?'reviewed_brands'
)
select b.id,b.observation_id,b.client_id,b.mentioned_name,b.client_mention,b.competitor_id,b.data_source,
 b.is_recommendation,b.context_excerpt,b.mention_position,b.sentiment
from public.ai_brand_mentions b where not exists(
 select from reviewed r where r.oid=b.observation_id and r.client_id=b.client_id and b.data_source='search_name_match_v1')
union all
select coalesce(b.id,r.oid),r.oid,r.client_id,x->>'name',(x->>'client')::bool,
 case when not (x->>'client')::bool then b.competitor_id end,'search_name_match_v1',
 (x->>'recommended')::bool,x->>'context',(x->>'position')::int,x->>'sentiment'
from reviewed r cross join lateral jsonb_array_elements(r.tags) x
left join public.ai_brand_mentions b on b.observation_id=r.oid and b.client_id=r.client_id
 and b.data_source='search_name_match_v1' and b.mentioned_name=x->>'name';

revoke all on pulse_private.measured_answers,pulse_private.measured_brands from public,anon,authenticated;
grant usage on schema pulse_private to service_role;
grant select on pulse_private.measured_answers,pulse_private.measured_brands to service_role;

-- Change only the read sources of the reporting procedures. Preserve existing access checks.
do $$
declare f record;
begin
 for f in select pg_get_functiondef(oid) def from pg_proc where
 (pronamespace='pulse_private'::regnamespace and proname='search_summary') or
 (pronamespace='public'::regnamespace and proname in ('eve_search_intelligence','ff_ai_entity_shares',
 'ff_ai_figures','fulfillment_ai_tracked_question_status','fulfillment_ai_visibility_trend'))
 loop
 execute replace(replace(f.def,'public.ai_query_observations','pulse_private.measured_answers'),
  'public.ai_brand_mentions','pulse_private.measured_brands');
 end loop;
end $$;
