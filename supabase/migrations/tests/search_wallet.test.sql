-- This test sends no network requests and rolls back all changes.
-- Run with no other due work and one eligible account.
begin;
do $test$
declare cid uuid; n int; d date:=(now() at time zone 'America/New_York')::date;
begin
 if has_function_privilege('authenticated','public.search_wallet_update(timestamptz,numeric)','execute')
    or has_function_privilege('anon','public.search_wallet_update(timestamptz,numeric)','execute')
    or has_table_privilege('authenticated','pulse_private.search_wallet','select')
    or has_table_privilege('anon','pulse_private.search_wallet','select') then raise exception 'Wallet access';end if;
 if exists(select from public.search_tasks where state in ('pending','waiting','sending','fetching')) then
  raise exception 'Use an idle queue for this test';end if;
 select client_id into strict cid from public.search_plans where enabled and public.has_fulfillment_module(client_id,'ai_visibility') limit 1;
 insert into public.search_tasks(client_id,kind,task_key,run_date,priority,locale,prompt)
 select cid,'mentions','wallet-test/'||x,d,x,'en-US','example.com' from generate_series(1,4) x;
 perform public.search_wallet_update(clock_timestamp(),5.40);
 select count(*) into n from public.search_claim(1,true);
 if n<>1 then raise exception 'First reservation';end if;
 select count(*) into n from public.search_claim(6,true);
 if n<>1 then raise exception 'Reserve crossed while claiming a batch';end if;
 if (select count(*) from public.search_tasks where task_key like 'wallet-test/%' and state='pending'
     and due>now()+interval '59 minutes' and last_error='Prepaid balance reserved for Maps')<>2 then
    raise exception 'Insufficient funds must defer work';end if;
 update public.search_tasks set state='waiting',provider_id='wallet-test-id' where task_key='wallet-test/1';
 update public.search_tasks set due=now() where task_key='wallet-test/3';
 perform public.search_wallet_update(clock_timestamp(),null);
 select count(*) into n from public.search_claim(6,false) x where x->>'provider_id'='wallet-test-id';
 if n<>1 or not exists(select from public.search_tasks where task_key='wallet-test/3' and last_error='Prepaid balance unavailable' and due>now())
 then raise exception 'Wallet outage prevented polling or allowed a paid job';end if;
 update public.search_tasks set due=now() where task_key='wallet-test/3';
 perform public.search_wallet_update(clock_timestamp(),25);
 perform public.search_wallet_update(clock_timestamp()-interval '45 seconds',1);
 select count(*) into n from public.search_claim(6,true);
 if n<>1 then raise exception 'Funding recovery or stale snapshot failed';end if;
 if (select count(*) from public.search_charges where reference in
   (select id::text from public.search_tasks where task_key like 'wallet-test/%'))<>3 then
   raise exception 'Incorrect reservations';end if;
end $test$;
select 'wallet checks passed' result;
rollback;
