-- Server-only schedule. No secrets in the cron job text.
create or replace function reporting.schedule_search_sync(source_name text, kind text, shard integer default null, groups_count integer default null)
returns bigint language plpgsql security invoker set search_path='' as $$
declare root text; token text;
begin
 if source_name not in ('google_ai','bing_search') or kind not in ('daily','page','query') then raise exception 'Invalid source'; end if;
 if source_name='bing_search' and kind<>'daily' and not exists(
   select 1 from reporting.search_sync_status where provider='bing_search' and report='daily' and status in ('ok','empty')
 ) then return null; end if;
 select rtrim(decrypted_secret,'/') into root from vault.decrypted_secrets where name='project_url';
 select decrypted_secret into token from vault.decrypted_secrets where name='service_role_key';
 if root is null or root !~ '^https://[a-z0-9]+[.]supabase[.]co$' or token is null then raise exception 'Check project Vault configuration'; end if;
 return net.http_post(url:=root||'/functions/v1/search-performance-sync',
 headers:=jsonb_build_object('Authorization','Bearer '||token,'Content-Type','application/json'),
 body:=jsonb_build_object('action','sync','provider',source_name,'report',kind,'group',shard,'groups',groups_count),
 timeout_milliseconds:=145000);
end $$;
revoke all on function reporting.schedule_search_sync(text,text,integer,integer) from public,anon,authenticated,service_role;
select cron.schedule('search-google-ai-daily','15 9 * * *',
 $$select reporting.schedule_search_sync('google_ai','daily')$$);
-- Nine staggered groups, three sites per request with the current roster.
select cron.schedule('search-google-ai-pages','20,23,26,29,32,35,38,41,44 9 * * *',
 $$select reporting.schedule_search_sync('google_ai','page',(extract(minute from now() at time zone 'UTC')::int-20)/3,9)$$);
select cron.schedule('search-bing-traffic','0 10 * * *',
 $$select reporting.schedule_search_sync('bing_search','daily')$$);
select cron.schedule('search-bing-pages','10,13,16,19,22,25,28,31,34 10 * * *',
 $$select reporting.schedule_search_sync('bing_search','page',(extract(minute from now() at time zone 'UTC')::int-10)/3,9)$$);
select cron.schedule('search-bing-queries','10,13,16,19,22,25,28,31,34 11 * * *',
 $$select reporting.schedule_search_sync('bing_search','query',(extract(minute from now() at time zone 'UTC')::int-10)/3,9)$$);
