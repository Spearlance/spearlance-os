-- Staging smoke test. Only synthetic prospect data in a rolled-back transaction.
begin;
update public.feature_flags set enabled=false where key='outbound_sales';
do $$ begin
  perform set_config('request.jwt.claim.sub',(select user_id::text from public.user_roles where role='admin' limit 1),true);
  if has_table_privilege('anon','public.sales_prospects','SELECT')
      or has_function_privilege('anon','public.claim_sales_export(jsonb)','EXECUTE')
      or has_table_privilege('authenticated','public.sales_prospects','DELETE') then
    raise exception 'Unexpected privileges';
  end if;
end $$;
set local role authenticated;
do $$ begin
  if not public.has_role(auth.uid(), 'admin'::public.app_role) then raise exception 'No admin for test'; end if;
  begin
    insert into public.sales_prospects(company, domain) values ('Demo', 'test.sales.example');
    raise exception 'Flag check failed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.feature_flags set enabled=true where key='outbound_sales';
set local role authenticated;
insert into public.sales_prospects(company, domain) values ('Demo', 'test.sales.example');
update public.sales_prospects set industry='dentist',market='Denver',first_name='Jane',email='test@test.sales.example',expert='Jane',credentials='DDS',expert_url='https://test.sales.example',scale='big',growth='hiring',keyword='dentist',checked_on='2026-01-01',maps='1,2,3,4,5,6,7,8,X',organic=8,prompts=5,mentions=0,evidence='grid',opportunity='gap',recommendation='fix it',proof='case',report_url='https://example.com/foo' where domain='test.sales.example';
do $$
declare
  coords constant text := E'39.76,-105.01\n39.76,-105\n39.76,-104.99\n39.75,-105.01\n39.75,-105\n39.75,-104.99\n39.74,-105.01\n39.74,-105\n39.74,-104.99';
  bad text;
begin
  foreach bad in array array[
    '',
    replace(coords, '39.76,-105.01', '39.750,-105.00'),
    replace(coords, '39.76,-105.01', '40e0,-105.01'),
    replace(coords, '39.76,-105.01', '42,-105.01'),
    E'0,0\n0.1,0.1\n0.2,0.2\n0.3,0.3\n0.4,0.4\n0.5,0.5\n0.6,0.6\n0.7,0.7\n0.8,0.8'
  ] loop
    update public.sales_prospects set map_coordinates=bad where domain='test.sales.example';
    begin
      update public.sales_prospects set stage='approved',verified=true where domain='test.sales.example';
      raise exception 'Invalid map coordinates passed approval';
    exception when check_violation then null; end;
  end loop;
  update public.sales_prospects set map_coordinates=coords,stage='approved',verified=true where domain='test.sales.example';
end $$;
do $$ declare batch jsonb;
begin
  select jsonb_agg(jsonb_build_object('id',id,'updated_at',updated_at)) into batch from sales_prospects where domain='test.sales.example';
  if public.claim_sales_export(batch) <> 1 then raise exception 'Export failed'; end if;
  begin
    perform public.claim_sales_export(batch);
    raise exception 'Repeat export';
  exception when raise_exception then if sqlerrm not like 'Queue changed%' then raise; end if; end;
  update sales_prospects set stage='exported' where domain='test.sales.example' and stage='exported';
  if not found then raise exception 'Recovery failed'; end if;
  update sales_prospects set stage='suppressed' where domain='test.sales.example';
  begin
    insert into sales_prospects(company,domain,email) values('Another name','duplicate.test','test@test.sales.example');
    raise exception 'Suppressed email was reused';
  exception when unique_violation then null; end;
  begin
    update sales_prospects set stage='research' where domain='test.sales.example';
    raise exception 'Suppression failed';
  exception when raise_exception then if sqlerrm <> 'Locked prospect' then raise; end if; end;
end; $$;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000000';
do $$ begin
  if exists(select 1 from sales_prospects) then raise exception 'Non-admin read'; end if;
  begin
    insert into sales_prospects(company,domain) values('test','a.test');
    raise exception 'Non-admin write';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
select 'passed' as smoke, has_table_privilege('anon','public.sales_prospects','SELECT') as anon_read,has_function_privilege('anon','public.claim_sales_export(jsonb)','EXECUTE') as anon_export;
rollback;
