create or replace function public.research_pilot_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.has_role(auth.uid(),'admin'::public.app_role),false) then raise exception 'Admin access required' using errcode='42501';end if;
 return jsonb_build_object(
  'study',(select to_jsonb(s)-'seed' from public.research_study s where id=1),
  'markets',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from public.research_market m),'[]'::jsonb),
  'businesses',coalesce((select jsonb_agg((to_jsonb(b)-'evidence'-'place_id')||jsonb_build_object('page_note',b.evidence->>'page_note','qualification_source',b.evidence->>'qualification_source','checked',b.evidence->'page_checks') order by b.market_id,b.name) from public.research_firm b),'[]'::jsonb),
  'answers',coalesce((select jsonb_agg(jsonb_build_object('market_id',j.market_id,'round',j.round,'platform',replace(j.platform,'chat_gpt','chatgpt'),
   'ordinal',j.ordinal,'observed_at',j.result->>'observed_at','scheduled_at',j.created_at+((j.round-1)*interval '24 hours'),'question',j.payload->>'keyword','status',case when j.status in ('failed','reconcile') then 'failed' when j.status='ready' then 'ready' else 'pending' end,
   'mentions',j.mentions,'citations',j.citations) order by j.round,j.market_id,j.ordinal) from public.research_job j where j.kind='ai'),'[]'::jsonb));
end $$;
revoke all on function public.research_pilot_snapshot() from public,anon;
grant execute on function public.research_pilot_snapshot() to authenticated;

create function public.research_pilot_answer(m integer,engine text,r integer,i integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.has_role(auth.uid(),'admin'::public.app_role),false) then raise exception 'Admin access required' using errcode='42501';end if;
 return (select jsonb_build_object('text',j.result->>'text','sources',j.result->'sources','observed_at',j.result->>'observed_at','model',j.result->>'model')
 from public.research_job j where j.kind='ai' and j.status='ready' and j.market_id=m and j.round=r and j.ordinal=i and
 j.platform=case when engine='chatgpt' then 'chat_gpt' when engine='gemini' then 'gemini' end);
end $$;
revoke all on function public.research_pilot_answer(integer,text,integer,integer) from public,anon;
grant execute on function public.research_pilot_answer(integer,text,integer,integer) to authenticated;
