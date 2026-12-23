with a as (select b.*,m.city,m.state,regexp_replace(split_part(b.name,'|',1),'[^A-Za-z0-9 ]',' ','g')||' '||coalesce(b.evidence->'listing'->>'city',m.city)||' '||m.state as term from public.research_firm b join public.research_market m on m.id=b.market_id where b.eligibility='pending' and (draw_order<=8 or market_id in(11,12,13,14,15,16,19)))
insert into public.research_job(key,kind,market_id,firm_id,payload,limit_usd)
select t.tag||'-'||a.id,t.kind,a.market_id,a.id,t.payload,t.cost from a cross join lateral (values
 ('gbp','profile',jsonb_build_object('keyword','place_id:'||a.place_id,'language_code','en','location_code',2840),0.0054),
 ('branches','discover',jsonb_build_object('filters',jsonb_build_array('domain','in',jsonb_build_array(a.domain,'www.'||a.domain)),'limit',12),0.01632),
 ('site','site',jsonb_build_object('domain',a.domain,'city',a.city,'state',a.state),0),
 ('outside','organic',jsonb_build_object('keyword',a.term||' awards winner recognition','language_code','en','location_code',2840,'depth',10),0.004)
) as t(tag,kind,payload,cost) where true on conflict do nothing;
