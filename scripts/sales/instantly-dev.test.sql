begin;
set local role service_role;
do $$
declare params public.sales_instantly_pilot%rowtype; f text := repeat('1',64); t text; 
begin
select * into strict params from public.sales_instantly_pilot;
if public.receive_sales_instantly('invalid',params.workspace_id::text,params.campaign_id::text,'reply_received',now(),f)<>'denied' then raise exception 'secret'; end if;
if public.receive_sales_instantly(params.key_digest,params.workspace_id::text,'wrong','reply_received',now(),f)<>'denied' then raise exception 'campaign'; end if;
if public.receive_sales_instantly(params.key_digest,'wrong',params.campaign_id::text,'reply_received',now(),f)<>'denied' then raise exception 'workspace'; end if;
if public.receive_sales_instantly(params.key_digest,params.workspace_id::text,params.campaign_id::text,'unknown',now(),f)<>'ignored' then raise exception 'unknown event'; end if;
for j in 1..2 loop
t:=public.receive_sales_instantly(params.key_digest,params.workspace_id::text,params.campaign_id::text,'reply_received',now(),f);
if t<>'accepted' then raise exception 'accept'; end if;
end loop;
if (select count(*) from public.sales_instantly_events where fingerprint=f) <> 1 then raise exception 'dedup'; end if;
end $$;
reset role;
select has_column_privilege('authenticated','public.sales_instantly_pilot','key_digest','select') as digest_visible,
has_table_privilege('authenticated','public.sales_instantly_events','insert') as session_can_insert,
has_function_privilege('authenticated','public.receive_sales_instantly(text,text,text,text,timestamptz,text)','execute') as session_can_record, has_column_privilege('anon','public.sales_instantly_pilot','name','select') as anon_read;
rollback;
