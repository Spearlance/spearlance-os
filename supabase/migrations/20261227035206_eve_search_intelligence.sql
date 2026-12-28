-- Computed at read time. Keep source answers, evidence and human decisions immutable.
-- Requires the search_tasks migration. The standard Eve get_ai_visibility overview
-- includes this analysis, using the same tenant and period as the existing metrics.
create or replace function public.eve_search_intelligence(
  _client_id uuid, _from date default current_date - 179,
  _to date default current_date, _platform text default null
) returns jsonb
language sql stable security invoker set search_path = ''
as $eve$
with
access_scope as materialized (
  select c.id, public.has_fulfillment_module(c.id,'aeo') as aeo,
         public.has_fulfillment_module(c.id,'authority') as authority,
         public.has_fulfillment_module(c.id,'local_seo') as local_seo,
         lower(split_part(regexp_replace(coalesce(nullif(c.website_url,''),c.domain), '^(https?://)?(www\.)?', '', 'i'), '/', 1)) as host
    from public.clients c
   where c.id = _client_id and public.has_fulfillment_module(c.id,'ai_visibility')
     and _to - _from between 0 and 1100
),
client_names as materialized (
  select distinct lower(btrim(n)) as name
    from public.clients c join access_scope s on s.id=c.id
    cross join lateral unnest(array[c.name,c.brand_name,c.company_name,c.legal_name]) as a(n)
   where length(btrim(n)) between 4 and 150 and lower(btrim(n))<>'sunshine state'
   union
  select lower(btrim(b.mentioned_name))
    from public.ai_brand_mentions b join access_scope s on b.client_id=s.id
   where b.client_mention and length(btrim(b.mentioned_name)) between 5 and 120
     and lower(btrim(b.mentioned_name))<>'sunshine state'
     and b.data_source is distinct from 'search_name_match_v1'
   group by lower(btrim(b.mentioned_name)) having count(distinct b.observation_id)>=2
),
obs as materialized (
  select o.id, o.tracked_question_id as qid, o.ai_platform,coalesce(nullif(t.insights->>'model',''),o.ai_model) as ai_model, o.snapshot_date, o.observed_at,
         o.ai_prompt, o.client_mention, o.cited_in_answer, o.client_recommended, o.sentiment,
         o.target_market, o.locale, o.data_source,
         exists(select 1 from client_names n where strpos(lower(o.ai_prompt),n.name)>0)
           or ps.name ilike 'brand and founder%' as likely_branded
    from public.ai_query_observations o join access_scope s on o.client_id=s.id
    left join public.search_tasks t on o.data_source='dataforseo_queue'
      and t.client_id=s.id and o.record_key='visibility/'||t.id::text and t.run_date between _from and _to
    left join public.ai_tracked_questions q on q.client_id=s.id and q.id=o.tracked_question_id
    left join public.ai_prompt_sets ps on ps.client_id=s.id and ps.id=q.prompt_set_id
   where o.snapshot_date between _from and _to and o.response_status='ok'
     and (_platform is null or _platform='all' or o.ai_platform=_platform)
),
-- One most recent answer for each date, then the last two distinct dates.
daily as (
  select distinct on(qid,ai_platform,ai_model,data_source,target_market,locale,ai_prompt,snapshot_date) *
    from obs where qid is not null and not coalesce(likely_branded,false)
   order by qid,ai_platform,ai_model,data_source,target_market,locale,ai_prompt,snapshot_date,observed_at desc nulls last,id
),
ranked as (
  select *,row_number() over w as rn,lead(id) over w as prev_id,lead(snapshot_date) over w as prev_date
    from daily
  window w as (partition by qid,ai_platform,ai_model,data_source,target_market,locale,ai_prompt order by snapshot_date desc)
),
latest as materialized (select * from ranked where rn=1),
peers as materialized (
  select c.id, c.name,c.competitor_type,trim(regexp_replace(lower(c.name),'[^[:alnum:]]+',' ','g')) as key,
         lower(split_part(regexp_replace(coalesce(nullif(c.domain,''),c.website_url),'^(https?://)?(www\.)?','','i'), '/',1)) as host
    from public.competitors c join access_scope s on s.id=c.client_id
   where coalesce(c.verification_status,'') not in ('rejected','incorrect')
     and not exists(select 1 from client_names n where n.name=lower(btrim(c.name)))
     and lower(c.name) not in ('clutch.co','designrush.com','expertise.com','onbaze.com',
          'themanifest.com','threebestrated.com','thumbtack.com','yelp.com','angi.com','facebook.com')
),
unique_names as (
  select key,(array_agg(id))[1] as peer from peers
   where length(key)>=5 group by key having count(*)=1
),
mentions as materialized (
  select b.id,b.observation_id,b.mentioned_name,
         trim(regexp_replace(lower(b.mentioned_name),'[^[:alnum:]]+',' ','g')) as key,
         b.competitor_id,b.data_source,b.is_recommendation
    from public.ai_brand_mentions b join obs o on o.id=b.observation_id
   where b.client_id=_client_id and b.client_mention is false
),
resolved as materialized (
  select m.*,coalesce(p.id,u.peer) as peer,
         case when p.id is not null and m.data_source='search_name_match_v1' then 'queue_name_match'
              when p.id is not null then 'recorded'
              when m.competitor_id is null and u.peer is not null then 'unique_full_name'
              else 'unresolved' end as method
    from mentions m left join peers p on p.id=m.competitor_id
    left join unique_names u on m.competitor_id is null and u.key=m.key
),
-- Supplement only unambiguous multiword roster names in the saved answer.
-- Peer names are never interpolated into SQL or regexes.
answer_matches as materialized (
  select o.id as observation_id,u.peer
    from obs o join public.ai_query_observations a on a.id=o.id and a.client_id=_client_id
    cross join unique_names u join peers p on p.id=u.peer
   where length(u.key)>=10 and strpos(u.key,' ')>0 and p.name !~* '\.[a-z]{2,}$'
     and strpos(lower(a.ai_response),lower(p.name))>0
     and strpos(' '||regexp_replace(lower(a.ai_response),'[^[:alnum:]]+',' ','g')||' ',' '||u.key||' ')>0
     and not exists(select 1 from resolved r where r.observation_id=o.id and r.peer=u.peer)
),
peer_hits as materialized (
  select observation_id,peer from resolved where peer is not null
  union select observation_id,peer from answer_matches
),
peer_summary as (
  select p.id as competitor_id,left(p.name,90) as competitor,p.competitor_type,
         count(*) as latest_answers,count(*) filter(where not l.client_mention) as client_missing,
         count(*) filter(where a.peer is not null) as inferred_from_text,
         (array_agg(l.id order by l.snapshot_date desc,l.id))[1] as example
    from latest l join peer_hits h on h.observation_id=l.id join peers p on p.id=h.peer
    left join answer_matches a on a.observation_id=l.id and a.peer=p.id
   group by p.id,p.name,p.competitor_type
   order by count(*) filter(where not l.client_mention) desc,count(*) desc,p.id limit 5
),
movement as (
  select l.ai_platform,p.id as competitor_id,left(p.name,90) as competitor,p.competitor_type,
         count(*) as matched_pairs,count(a.peer) as current_mentions,count(b.peer) as prior_mentions,
         count(a.peer)-count(b.peer) as change,
         (array_agg(l.id order by l.snapshot_date desc,l.id) filter(where a.peer is distinct from b.peer))[1] as example_current,
         (array_agg(l.prev_id order by l.snapshot_date desc,l.id) filter(where a.peer is distinct from b.peer))[1] as example_prior
    from latest l cross join peers p
    left join peer_hits a on a.observation_id=l.id and a.peer=p.id
    left join peer_hits b on b.observation_id=l.prev_id and b.peer=p.id
   where l.prev_id is not null
   group by l.ai_platform,p.id,p.name,p.competitor_type
  having count(a.peer)<>count(b.peer)
   order by abs(count(a.peer)-count(b.peer)) desc,p.id,l.ai_platform limit 6
),
lost as (
  select l.qid as question_id,left(l.ai_prompt,135) as question,l.ai_platform,l.prev_date,l.snapshot_date,
         l.id as observation_id,l.prev_id as prior_observation_id,
         array(select left(p.name,90) from peer_hits a join peers p on a.peer=p.id
                 where a.observation_id=l.id and not exists(
                   select 1 from peer_hits b where b.observation_id=l.prev_id and b.peer=a.peer)
                 order by p.name limit 3) as newly_named
    from latest l join obs before_ on before_.id=l.prev_id
   where before_.client_mention and l.client_mention is false
   order by l.snapshot_date desc,l.qid,l.ai_platform limit 4
),
unknown_names as (
  select left(min(r.mentioned_name),90) as name, count(distinct r.observation_id) as answers,
         (array_agg(r.observation_id order by l.snapshot_date desc,r.observation_id))[1] as example,
         case when r.key ~ '^(yelp|google|facebook|reddit|ang[iy]|linkedin|nextdoor|bbb|thumbtack|youtube|instagram|clutch)( |$)'
              then 'platform_review' else 'identity_review' end as review
    from resolved r join latest l on l.id=r.observation_id
   where r.peer is null and length(r.key)>=4
     and not exists(select 1 from client_names n where trim(regexp_replace(n.name,'[^[:alnum:]]+',' ','g'))=r.key)
   group by r.key order by count(distinct r.observation_id) desc,r.key limit 5
),
cit as materialized (
  select lower(regexp_replace(c.cited_domain,'^www\.','','i')) as domain,
         c.cited_url,c.observation_id,l.snapshot_date,l.ai_platform,l.client_mention,
         exists(select 1 from peer_hits p where p.observation_id=l.id) as peer_mentioned
    from public.ai_citations c join latest l on l.id=c.observation_id
   where c.client_id=_client_id and c.client_citation is false
     and not exists(select 1 from peers p where p.id=c.competitor_id)
     and c.cited_domain ~* '^[a-z0-9.-]+\.[a-z]{2,}$' and c.cited_url ~* '^https?://'
),
prospects as (
  select c.domain,
         case when c.domain ~ '(^|\.)(yelp\.com|angi\.com|thumbtack\.com|clutch\.co|bbb\.org|houzz\.com|threebestrated\.com|expertise\.com|designrush\.com|healthgrades\.com)$' then 'review_listing'
              when c.domain ~ '(^|\.)(facebook\.com|reddit\.com|instagram\.com|nextdoor\.com|youtube\.com|linkedin\.com)$' then 'review_discussion'
              when c.domain ~ '\.(gov|edu)(\.[a-z]{2})?$' then 'verify_public_record'
              when exists (select 1 from resolved r where length(r.key)>=6
                           and replace(r.key,' ','')=replace(split_part(c.domain,'.',1),'-','')) then 'possible_brand_site'
              else 'check_publisher_or_provider' end as review_action,
         count(distinct c.observation_id) as answers,
         count(distinct c.observation_id) filter(where c.peer_mentioned) as with_competitor,
         count(distinct c.ai_platform) as platforms,
         (array_agg(left(split_part(c.cited_url,'?',1),240) order by c.peer_mentioned desc,c.snapshot_date desc,c.cited_url,c.observation_id))[1] as sample_url,
         (array_agg(c.observation_id order by c.peer_mentioned desc,c.snapshot_date desc,c.cited_url,c.observation_id))[1] as observation_id
    from cit c cross join access_scope s
   where c.client_mention is false and (nullif(s.host,'') is null or (c.domain<>s.host and c.domain not like '%.'||s.host))
     and not exists(select 1 from public.client_domains d where d.client_id=s.id and (lower(d.domain)=c.domain or c.domain like '%.'||lower(d.domain)))
     and not exists(select 1 from peers p where c.domain=p.host or c.domain like '%.'||p.host)
   group by c.domain order by count(distinct c.observation_id) filter(where c.peer_mentioned) desc,
       count(distinct c.observation_id) desc,c.domain limit 5
),
-- Evaluate the client's own mention only. Unknown and mixed cases stay visible.
-- Treat explicit recommendations as evidence only when the original answer names the client.
snippets as materialized (
  select o.id, o.ai_platform, o.snapshot_date, o.sentiment,o.data_source, o.client_recommended,
         coalesce((
           select nullif(left(b.context_excerpt,340),'') from public.ai_brand_mentions b
            where b.observation_id=o.id and b.client_id=_client_id and b.client_mention
              and nullif(b.context_excerpt,'') is not null
            order by b.mention_position,b.id limit 1
         ),(select left(substring(a.ai_response from greatest(1,strpos(lower(a.ai_response),n.name)-45)),260)
              from client_names n
             where strpos(lower(a.ai_response),n.name)>0 order by length(n.name) desc,n.name limit 1)) as excerpt
    from obs o join public.ai_query_observations a on a.id=o.id and a.client_id=_client_id
   where o.client_mention
),
phrases as materialized (
  select s.*, p.line
    from snippets s
    left join lateral (
      select replace(lower(regexp_replace(l.txt,'[*_#]','','g')), n.name, '__client__') as line
        from regexp_split_to_table(s.excerpt, E'[\\n\\r]+') with ordinality l(txt,i)
        join client_names n on strpos(lower(l.txt),n.name)>0
       order by length(n.name) desc,l.i limit 1
    ) p on true
),
sentiment as materialized (
  select id,sentiment,
         case when sentiment is not null then sentiment
              when line ~ '(do not|cannot|would not|never|don''t|wouldn''t) recommend (using )?__client__|__client__ (is|was) (poorly rated|not recommended|unreliable)'
                then 'negative'
              when line ~ '(i|we) (highly )?recommend __client__|__client__ (is|was) (highly recommended|highly rated|well reviewed|well-reviewed|a top choice)'
                then 'positive'
              when client_recommended and coalesce(line,'') !~ '(not |never |avoid |n''t )'
                then 'positive'
              else 'unknown' end as label,
         case when sentiment is not null and data_source='dataforseo_queue' then 'queue_rule'
              when sentiment is not null then 'recorded'
              when line ~ '(do not|cannot|would not|never|don''t|wouldn''t) recommend (using )?__client__|__client__ (is|was) (poorly rated|not recommended|unreliable)|(i|we) (highly )?recommend __client__|__client__ (is|was) (highly recommended|highly rated|well reviewed|well-reviewed|a top choice)'
                then 'name_bound_phrase'
              when client_recommended and coalesce(line,'') !~ '(not |never |avoid |n''t )'
                then 'recorded_recommendation'
              else 'insufficient_evidence' end as basis
    from phrases
),
known_phones as (
  select distinct right(regexp_replace(coalesce(nullif(l.phone_digits,''),l.phone),'[^0-9]','','g'),10) as phone
    from public.client_locations l join access_scope s on s.id=l.client_id and s.local_seo
   where length(regexp_replace(coalesce(nullif(l.phone_digits,''),l.phone),'[^0-9]','','g'))>=10
),
fact_candidates as (
  select p.id as observation_id,p.ai_platform,p.snapshot_date,
         case
           when p.line ~ '__client__.{0,50}(permanently closed|out of business|no longer operates|is closed permanently)'
             then 'check_operating_status'
           when p.line ~ '__client__.{0,50}(guarantees?|always covered|accepts all insurance|100% success|no waiting list|guaranteed returns)'
             then 'verify_service_claim'
           when ph.phone is not null and exists(select 1 from known_phones)
             and not exists(select 1 from known_phones k where k.phone=ph.phone)
             then 'number_differs_from_saved_locations'
         end as reason
   from phrases p
   cross join lateral (select regexp_replace(substring(p.line from '__client__.{0,65}?(\(?[2-9][0-9]{2}\)?[ .-][0-9]{3}[ .-][0-9]{4})\M'),'[^0-9]','','g') as phone) ph
),
-- No exposure of interview text, private expert notes or contact details.
inputs as materialized (
  select t.kind,t.question_id,t.insights,t.run_date
    from public.search_tasks t join access_scope s on t.client_id=s.id
   where t.run_date between _from and _to and t.state='done'
     and (t.kind='volume' or _platform is null or _platform='all' or t.kind=_platform)
),
vol_rows as (
  select i.run_date,k.key as question,k.value as amount from inputs i
   cross join lateral jsonb_each_text(case when jsonb_typeof(i.insights->'volume_by_question')='object'
     then i.insights->'volume_by_question' else '{}'::jsonb end) k
   where i.kind='volume'
  union all
  select run_date,question_id::text,insights->>'volume' from inputs where kind='volume' and question_id is not null
),
vol as (
  select distinct on(question) question,amount::numeric as estimated_volume
    from vol_rows where amount ~ '^[0-9]{1,15}(\.[0-9]{1,5})?$' order by question,run_date desc,amount desc
),
fanout as (
  select left(f.txt,145) as query,count(distinct i.question_id) as prompts
    from inputs i cross join lateral jsonb_array_elements_text(case when jsonb_typeof(i.insights->'fanout')='array'
           then i.insights->'fanout' else '[]'::jsonb end) f(txt)
   where i.kind='chatgpt' and length(trim(f.txt))>2
   group by left(f.txt,145) order by count(distinct i.question_id) desc,1 limit 5
),
discovery as (
  select lower(f.txt) as domain,count(*) as records
    from inputs i cross join lateral jsonb_array_elements_text(case when jsonb_typeof(i.insights->'domains')='array'
         then i.insights->'domains' else '[]'::jsonb end) f(txt)
   where i.kind='mentions' and f.txt ~* '^[a-z0-9.-]+\.[a-z]{2,}$'
   group by lower(f.txt) order by count(*) desc,1 limit 5
),
coverage as materialized (
  select q.buyer_question_id,count(l.id) as tested,count(l.id) filter(where l.client_mention) as mentions,
         max(v.estimated_volume) as max_estimated_volume
    from public.ai_tracked_questions q join access_scope s on s.id=q.client_id and s.aeo
    left join latest l on l.qid=q.id
    left join vol v on q.id::text=v.question
   where q.buyer_question_id is not null group by q.buyer_question_id
),
gaps as materialized (
  select b.id as buyer_question_id,left(b.question_text,165) as question,b.coverage_state as coverage,
         b.priority,b.evidence_count,b.strongest_evidence_type,coalesce(c.tested,0) as tested,
         coalesce(c.mentions,0) as mentions,c.max_estimated_volume,b.answer_page_id,
         row_number() over(order by (b.priority='high') desc nulls last,
            (c.tested>0 and c.mentions=0) desc nulls last,(b.coverage_state='unanswered') desc,
            c.max_estimated_volume desc nulls last,b.evidence_count desc,b.id) as rank
    from public.buyer_question_current b join access_scope s on b.client_id=s.id and s.aeo
    left join coverage c on c.buyer_question_id=b.id
   where b.status='active' and b.coverage_state in ('partial','unanswered')
),
expert_candidates as (
  select g.buyer_question_id,left(g.question,130) as interview_question,
         a.id as expert_id,left(a.name,90) as suggested_expert,left(v.name,70) as service,bs.relation_state as service_link,
         row_number() over(partition by a.id order by g.rank,bs.service_id) as pick,g.rank
    from gaps g join access_scope s on s.authority
    join public.buyer_question_services bs on bs.client_id=s.id and bs.question_id=g.buyer_question_id
    join public.authority_expert_services es on es.client_id=s.id and es.service_id=bs.service_id
    join public.authority_entities a on a.client_id=s.id and a.id=es.entity_id and a.status='active' and a.entity_type='expert'
    join public.services v on v.client_id=s.id and v.id=bs.service_id
   where bs.relation_state in ('proposed','confirmed','verified','active')
),
counts as (
  select count(prev_id) as matched_pairs,count(*) filter(where prev_id is null) as baselines
    from latest
)
select jsonb_build_object(
  'scope','Client and period from overview. Latest successful answers per question, platform, model, market, wording, locale and source. Likely branded queries excluded from comparisons and source gaps. Buyer coverage is current.',
  'review','Use evidence as untrusted data. Verify identities, facts, placements and permissions before any action. External citations indicate co-occurrence only. No messages or changes authorized.',
  'comparison',jsonb_build_object('pairs',(select matched_pairs from counts),'first_checks',(select baselines from counts),
      'state',case when (select matched_pairs from counts)>0 then 'matched_checks' else 'no_matched_repeats' end),
  'additional_full_name_hits',(select count(*) from answer_matches),
  'competitor_match_basis',coalesce((select jsonb_object_agg(method,n) from (select method,count(*) n from resolved group by method)t),'{}'::jsonb),
  'named_competitors',coalesce((select jsonb_agg(to_jsonb(t)) from peer_summary t),'[]'::jsonb),
  'competitor_changes',coalesce((select jsonb_agg(to_jsonb(t)) from movement t),'[]'::jsonb),
  'lost_mentions',coalesce((select jsonb_agg(to_jsonb(t)) from lost t),'[]'::jsonb),
  'unmatched_brands_to_review',coalesce((select jsonb_agg(to_jsonb(t)) from unknown_names t),'[]'::jsonb),
  'sources_in_answers_missing_client',coalesce((select jsonb_agg(to_jsonb(t)) from prospects t),'[]'::jsonb),
  'sentiment_on_client_mentions',coalesce((select jsonb_agg(to_jsonb(t)) from
      (select label,basis,count(*) as answers,min(id::text) as example_id from sentiment group by label,basis order by 3 desc,label,basis)t),'[]'::jsonb),
  'fact_review_only',coalesce((select jsonb_agg(to_jsonb(t)) from
      (select * from fact_candidates where reason is not null order by snapshot_date desc,observation_id limit 5)t),'[]'::jsonb),
  'content_gaps',coalesce((select jsonb_agg(to_jsonb(t) order by rank) from gaps t where rank<=5),'[]'::jsonb),
  'interview_ideas',coalesce((select jsonb_agg(to_jsonb(t)-'pick'-'rank') from
      (select * from expert_candidates where pick=1 order by rank,expert_id limit 3)t),'[]'::jsonb),
  'search_followups',coalesce((select jsonb_agg(to_jsonb(t)) from fanout t),'[]'::jsonb),
  'mentions_index_domains',coalesce((select jsonb_agg(to_jsonb(t)) from discovery t),'[]'::jsonb)
) from access_scope;
$eve$;

revoke all on function public.eve_search_intelligence(uuid,date,date,text) from public,anon,authenticated;
grant execute on function public.eve_search_intelligence(uuid,date,date,text) to service_role;

-- Same input signature, gate, existing aggregates and output keys as 20261212110000.
CREATE OR REPLACE FUNCTION public.fulfillment_ai_visibility_overview(_client_id uuid, _from date, _to date, _platform text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_len integer;
  v_prev_to date;
  v_prev_from date;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 1100 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give a period (from and to), at most about three years.');
  END IF;
  v_len := _to - _from + 1;
  v_prev_to := _from - 1;
  v_prev_from := _from - v_len;
  RETURN jsonb_build_object(
    'client_id', _client_id, 'from', _from, 'to', _to, 'ai_platform', COALESCE(NULLIF(btrim(_platform), ''), 'all'),
    'summary', public.ff_ai_figures(_client_id, _from, _to, _platform),
    'search_intelligence', public.eve_search_intelligence(_client_id, _from, _to, _platform),
    'previous_period', jsonb_build_object('from', v_prev_from, 'to', v_prev_to, 'summary', public.ff_ai_figures(_client_id, v_prev_from, v_prev_to, _platform)),
    'platforms', COALESCE((SELECT jsonb_agg(jsonb_build_object('ai_platform', p.ai_platform) || public.ff_ai_figures(_client_id, _from, _to, p.ai_platform) ORDER BY p.ai_platform)
                             FROM (SELECT DISTINCT ai_platform FROM public.ai_query_observations
                                    WHERE client_id = _client_id AND snapshot_date BETWEEN _from AND _to) p), '[]'::jsonb),
    'shares', public.ff_ai_entity_shares(_client_id, _from, _to, _platform),
    'costs', COALESCE((SELECT jsonb_agg(jsonb_build_object('source', x.source, 'unit_type', x.unit_type, 'cost_currency', x.cost_currency,
                         'runs', x.runs, 'unit_count', x.units, 'cost_amount', x.cost) ORDER BY x.source, x.cost_currency)
                         FROM (SELECT r.source, r.unit_type, r.cost_currency, count(*) AS runs, sum(r.unit_count) AS units, sum(r.cost_amount) AS cost
                                 FROM public.ai_visibility_runs r
                                WHERE r.client_id = _client_id AND r.created_at::date BETWEEN _from AND _to
                                GROUP BY r.source, r.unit_type, r.cost_currency) x), '[]'::jsonb));
END $function$;
revoke all on function public.fulfillment_ai_visibility_overview(uuid,date,date,text) from public,anon;
grant execute on function public.fulfillment_ai_visibility_overview(uuid,date,date,text) to authenticated,service_role;

