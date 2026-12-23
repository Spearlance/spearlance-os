-- Reference query for the first draw only. Also exclude the agency site roster before sampling.
-- The frozen sample and its screening evidence are private records in the database.
with s as (select j.market_id as m,b from public.research_job j cross join lateral jsonb_array_elements(j.result->'items') b where j.kind='discover' and j.firm_id is null and j.key not like 'reserve-%'), pool as (
select distinct on(b->>'place_id') m,b,regexp_replace(lower(b->>'domain'),'^www\.','') as domain from s where b->>'place_id' is not null and b->>'domain' is not null and coalesce(b->>'closed','false')<>'true'
order by b->>'place_id',b->>'updated' desc), filtered as (
select m,b,domain, count(*) over(partition by domain) dupes from pool
where domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$' and domain !~ '(facebook|instagram|yelp|google\.|square\.site|linktr\.ee|\.business\.site|birdeye|linkedin|healthgrades|zocdoc|maps\.app|wixsite|findlaw\.com|nextdoor|godaddysites|sites\.google|thumbtack)'
and domain not in (select distinct regexp_replace(split_part(regexp_replace(lower(x),'^https?://',''),'/',1),'^www\.','') from public.clients c cross join lateral unnest(array[c.domain,c.website_url]) x where x is not null)
and (m not in (11,12) or b->>'category' in ('Physical therapist','Physical therapy clinic','Physiotherapy Center'))
and (m not in(13,14) or b->'category_ids' ? 'speech_pathologist')
and not (b->>'name' ~* '(mr[.] (rooter|electric)|benjamin franklin plumbing|one hour heating|aspen dental|aspen rehab|ivy rehab|ATI Physical|handyman connection|certapro|five star painting|action behavior centers|h.r block|jackson hewitt|budget blinds|servpro|ace handyman|roto.rooter|great expressions|affordable dentures|comfort dental|the joint chiropractic)')),
ranked as (select *, row_number() over(partition by m order by md5((b->>'place_id')||'sl-2027-pilot-r1'),b->>'place_id') as rn from filtered where dupes=1)
insert into public.research_firm(market_id,name,domain,place_id,stars,reviews,draw_order,evidence)
select m,b->>'name',domain,b->>'place_id',(b->>'stars')::numeric,(b->>'reviews')::int,rn,jsonb_build_object('listing',b)
from ranked where rn<=case when m in (11,12,13,14,15,16,19) then 14 else 10 end order by m,rn on conflict do nothing;

