create function public.research_pilot_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.has_role(auth.uid(),'admin'::public.app_role),false) then raise exception 'Admin access required' using errcode='42501';end if;
 return jsonb_build_object(
  'study',(select to_jsonb(s)-'seed' from public.research_study s where id=1),
  'markets',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from public.research_market m),'[]'::jsonb),
  'businesses',coalesce((select jsonb_agg(to_jsonb(b)-'evidence'-'place_id' order by b.market_id,b.name) from public.research_firm b),'[]'::jsonb),
  'answers',coalesce((select jsonb_agg(jsonb_build_object('market_id',j.market_id,'round',j.round,'platform',replace(j.platform,'chat_gpt','chatgpt'),
   'ordinal',j.ordinal,'question',j.payload->>'keyword','status',case when j.status in ('failed','reconcile') then 'failed' when j.status='ready' then 'ready' else 'pending' end,
   'mentions',j.mentions,'citations',j.citations) order by j.round,j.market_id,j.ordinal) from public.research_job j where j.kind='ai'),'[]'::jsonb));
end $$;
revoke all on function public.research_pilot_snapshot() from public,anon;
grant execute on function public.research_pilot_snapshot() to authenticated;
-- Only the service-role JWT saved in Vault can run this worker. Idle ticks do not call the Edge Function.
select cron.schedule('research-pilot-2027','* * * * *',$tick$
select net.http_post(url:=(select decrypted_secret from vault.decrypted_secrets where name='project_url')||'/functions/v1/research-pilot', headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='service_role_key'),'Content-Type','application/json'),body:='{}'::jsonb, timeout_milliseconds:=90000) as request_id
where exists(select 1 from public.research_job j join public.research_study s on s.id=1
 where s.status in ('screening','running') and (j.kind<>'ai' or s.status='running') and ((j.status='pending' and j.due<=now() and j.limit_usd+s.spent_usd+s.reserved_usd<=least(s.pilot_cap_usd,s.cap_usd)) or (j.status='processing' and j.claimed_at<now()-interval '6 minutes')));
$tick$);
