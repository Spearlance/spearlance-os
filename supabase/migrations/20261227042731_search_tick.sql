-- Trigger only when a due plan or queue item exists. Keep Vault values server-side.
create function public.search_tick() returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare d date:=(now() at time zone 'America/New_York')::date;
begin
 if not pg_try_advisory_xact_lock(141920918,308) then return;end if;
 if exists(select from search_plans where enabled and least(next_week,next_month,next_discovery)<=d) then perform search_plan_due(); end if;
 if exists(select from search_tasks where (state in ('pending','waiting') and due<=now()) or (state in ('sending','fetching') and updated_at<now()-interval '6 min')) then
 perform net.http_post(url:=(select decrypted_secret from vault.decrypted_secrets where name='project_url')||'/functions/v1/visibility-collector',
  headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='service_role_key'),'Content-Type','application/json'),
  body:='{}'::jsonb,timeout_milliseconds:=130000);
 end if;
end $$;
revoke all on function public.search_tick() from public,anon,authenticated;
select cron.schedule('spearlance-visibility-queue','* * * * *','select public.search_tick()');
select public.search_tick();
