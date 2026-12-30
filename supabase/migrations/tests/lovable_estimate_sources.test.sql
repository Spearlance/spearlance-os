-- Development only. Synthetic fixtures in a rolled-back transaction.
begin;
do $test$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); item uuid:=gen_random_uuid(); k text:=encode(extensions.gen_random_bytes(32),'hex'); p jsonb; outcome text; t timestamptz:=now()-interval '1 day'; stamp timestamptz;
begin
  if has_function_privilege('anon','reporting.import_lovable_estimate(text,jsonb)','execute') or
     has_function_privilege('authenticated','reporting.import_lovable_estimate(text,jsonb)','execute') or
     has_table_privilege('authenticated','reporting.lovable_estimate_sources','select') then raise exception 'client privileges';end if;
  insert into public.clients(id,name,status,access_locked) values (a,'Synthetic '||a,'active',false),(b,'Synthetic '||b,'active',false);
  insert into reporting.lovable_estimate_sources(client_id,token_sha256,landing_host) values(a,k,'site.example.com');
  p:=jsonb_build_object('submission_id',item,'client_id',b,'occurred_at',t,'status','sale','name','Sample','phone','+12025550123','page_variant','resurfacing','channel','google_ads','utm_source','google','utm_medium','cpc','utm_campaign','sample','source_ref','bad','sale_value',10);
  set local role service_role;
  if reporting.import_lovable_estimate('invalid',p)<>'unauthorized' then raise exception 'bad token';end if;
  outcome:=reporting.import_lovable_estimate(k,p);
  if outcome<>'inserted' or not exists(select from reporting.leads where client_id=a and source='lovable_lp' and channel='google_ads' and status='mql' and sale_value is null and utm_campaign='sample' and created_at=t and landing_url='https://site.example.com/lp/resurfacing') then raise exception 'mapping';end if;
  update reporting.leads set status='sale',sale_value=650.25 where client_id=a returning updated_at into strict stamp;
  if reporting.import_lovable_estimate(k,p)<>'duplicate' or not exists(select from reporting.leads where client_id=a and status='sale' and sale_value=650.25 and updated_at=stamp) or exists(select from reporting.leads where client_id=b) then raise exception 'dedup, review or isolation'; end if;
  p:=p||jsonb_build_object('submission_id',gen_random_uuid(),'page_variant','vuba','channel','facebook_ads');
  outcome:=reporting.import_lovable_estimate(k,p);
  if outcome<>'inserted' or (select count(*) from reporting.leads where client_id=a)<>2 or not exists(select from reporting.leads where client_id=a and landing_url='https://site.example.com/lp/vuba-stone' and channel='facebook_ads') then raise exception 'second page';end if;
  reset role;
  update reporting.lovable_estimate_sources set active=false where client_id=a;
  if reporting.import_lovable_estimate(k,p)<>'unauthorized' then raise exception 'revoked';end if;
end;
$test$;
rollback;
