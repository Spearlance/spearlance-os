-- For an empty, disposable PostgreSQL database only.
-- Load fixture up to the marker, then the migration, then the assertions.
create role authenticated;
create role anon;
create schema auth;
create schema reporting;
create function auth.uid() returns uuid language sql as $$select '10000000-0000-0000-0000-000000000000'::uuid$$;
create function fulfillment_caller_kind() returns text language sql as $$select 'agent'$$;
create function can_access_fulfillment(uuid,uuid) returns bool language sql as $$select $2::text not like '9%'$$;
create function has_fulfillment_module(uuid,text) returns bool language sql as $$select left($1::text,1)='1' or left($1::text,1)='2' and $2='seo' or left($1::text,1)='3' and $2='aeo'$$;
create function ff_fail(text,text) returns void language plpgsql as $$begin raise exception '%',$1;end$$;
create table reporting.gsc_queries_daily(id uuid default gen_random_uuid(),client_id uuid,connector_account_id uuid,metric_date date,query text,clicks integer,impressions integer,position numeric,synced_at timestamptz default now());
create table reporting.connector_accounts(id uuid, client_id uuid, account_id text);
create table buyer_question_evidence(question_id uuid,client_id uuid,evidence_ref jsonb,evidence_type text,data_source text);
create table buyer_questions(id uuid,client_id uuid,status text);
create table buyer_question_current(id uuid, client_id uuid,question_text text,coverage_state text,last_evaluated_at timestamptz,evaluation_verification_status text,answer_page_id uuid,status text);
create table website_form_submissions(id uuid,client_id uuid,submitted_at timestamptz);

-- In an isolated database with the minimal fixture, after the migration.
do $test$
declare
 c uuid := '10000000-0000-0000-0000-000000000000';
 other_client uuid := '90000000-0000-0000-0000-000000000000';
 q uuid := gen_random_uuid();
 a uuid := gen_random_uuid();
 b uuid := gen_random_uuid();
 f uuid := gen_random_uuid();
 f2 uuid := gen_random_uuid();
 r jsonb;
begin
 insert into reporting.connector_accounts values (a,c,'https://example.test/'), (b,c,'https://example.test');
 insert into buyer_questions values(q,c,'active');
 insert into buyer_question_current values(q,c,'Question?','partial',now(),'needs_review',null,'active');
 insert into website_form_submissions values (f,c,now()-interval '5 days'),(f2,c,now()-interval '60 days');
 insert into buyer_question_evidence values
  (q,c,jsonb_build_object('submission_id',f),'heard','website_form'),
  (q,c,jsonb_build_object('submission_id',f),'heard','website_form'),
  (q,c,jsonb_build_object('question_submission_sha256',encode(sha256(convert_to(q::text||':'||f2::text,'UTF8')),'hex')),'heard','website_form'),
  (q,c,'{"property":"https://example.test/","queries":[{"query":"floor plans"},{"query":"adu floor plans"}]}','searched','google_search_console');
 insert into reporting.gsc_queries_daily(client_id,connector_account_id,metric_date,query,clicks,impressions,position)
 select c,prop,current_date-i,term,0,10,pos from generate_series(2,57) i cross join (values(a),(b)) p(prop)
 cross join (values ('floor plans',35),('adu floor plans',45),('commercial service',6),('local builder',15)) t(term,pos);
 r:=public.fulfillment_get_opportunity_review(c);
 assert r#>>'{intake,linked_90d}'='2';
 assert r#>>'{form_signals,0,recent_forms}'='2';
 assert r#>>'{form_signals,0,forms_28d}'='1';
 assert r#>>'{search,quality}'='usable';
 assert jsonb_array_length(r#>'{search,items}')=3;
 assert length(r#>>'{search,items,0,signal_id}')=64;
 assert r#>>'{search,items,0,reason}'='click_review';
 assert r#>>'{search,items,1,impressions}'='560';
 assert r#>>'{search,items,1,prior_impressions}'='560';
 assert (r#>>'{search,items,1,avg_position}')::numeric=40;
 assert r#>>'{search,items,2,reason}'='ranking_review';
 assert position(f::text in r::text)=0;
 update buyer_question_current set coverage_state='adequate';
 assert jsonb_array_length(public.fulfillment_get_opportunity_review(c)->'form_signals')=0;
 update buyer_question_current set last_evaluated_at=now()-interval '45 days';
 assert public.fulfillment_get_opportunity_review(c)#>>'{form_signals,0,reason}'='verify_coverage';
 update reporting.gsc_queries_daily set metric_date=metric_date-9;
 assert public.fulfillment_get_opportunity_review(c)#>>'{search,quality}'='stale';
 assert public.fulfillment_get_opportunity_review('20000000-0000-0000-0000-000000000000')->>'intake' is null;
 assert public.fulfillment_get_opportunity_review('30000000-0000-0000-0000-000000000000')->>'search' is null;
 begin
   perform public.fulfillment_get_opportunity_review(other_client);
   raise exception 'unexpected access';
 exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;
 begin
   perform public.fulfillment_get_opportunity_review('40000000-0000-0000-0000-000000000000');
   raise exception 'unexpected access';
 exception when others then if sqlerrm<>'MODULE_DISABLED' then raise; end if; end;
end
$test$;
