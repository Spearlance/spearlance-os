-- Never count a URL as a mention. Use only attributed source hosts for citations.
create function public.research_words(v text) returns text language sql immutable parallel safe set search_path='' as $$
 select trim(regexp_replace(regexp_replace(lower(replace(replace(replace(v,'&',' and '),'''',''),'’','')), '\mand\M',' ','g'),'[^a-z0-9]+',' ','g'))
$$;
create function public.research_score() returns trigger language plpgsql set search_path='' as $$
declare f record; prose text; hosts text[]; cited boolean; named boolean;
begin
 if new.kind<>'ai' then return new; end if;
 if new.status='failed' and new.actual=0 and new.attempts<3 and new.error ~ '^(40101|40102|5[0-9]{4}|Empty answer)' then
  new.status:='pending';new.due:=now()+interval '1 minute';new.finished_at:=null;new.provider_id:=null;
 end if;
 if new.status<>'ready' then return new;end if;
 if length(coalesce(new.result->>'text',''))=0 then raise exception 'AI answer is missing';end if;
 prose:=' '||public.research_words(regexp_replace(new.result->>'text','(https?://|www\.)[^[:space:])>]+','','gi'))||' ';
 select coalesce(array_agg(split_part(split_part(regexp_replace(lower(u),'^https?://','','i'),'/',1),':',1)),'{}')
  into hosts from jsonb_array_elements_text(new.result->'sources') u where u ~* '^https?://[a-z0-9.-]+([/:]|$)';
 new.mentions:='{}';new.citations:='{}';
 for f in select * from public.research_firm where eligibility='qualified' and market_id=new.market_id order by slot loop
  select exists(select 1 from unnest(hosts) h cross join lateral jsonb_array_elements_text(jsonb_build_array(f.domain)||coalesce(f.evidence->'alternate_hosts','[]'::jsonb)) d
    where h=d or right(h,length(d)+1)='.'||d) into cited;
  select exists(select 1 from jsonb_array_elements_text(f.evidence->'aliases') x where length(public.research_words(x))>=6 and strpos(prose,' '||public.research_words(x)||' ')>0) into named;
  if cited then new.citations:=array_append(new.citations,f.id);end if;
  if named and (cited or not coalesce((f.evidence->>'generic_name')::boolean,false)) then new.mentions:=array_append(new.mentions,f.id);end if;
 end loop;
 return new;
end$$;
create trigger research_score_result before update of status,result on public.research_job for each row when (new.kind='ai') execute function public.research_score();
create function public.research_completion() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status in ('ready','failed','reconcile') and
   not exists(select from public.research_job where kind='ai' and status in ('processing','pending')) and
   1200=(select count(*) from public.research_job where kind='ai') then
  update public.research_study set status=case when exists(select from public.research_job where kind='ai' and status<>'ready')
    then 'needs_review' else 'pilot_review' end where id=1 and status='running';
 end if;
 return null;
end $$;
create trigger research_pilot_completion after update of status on public.research_job for each row when (new.kind='ai') execute function public.research_completion();
alter table public.research_job add constraint research_pilot_slots check (kind<>'ai' or
 (platform is not null and platform in ('chat_gpt','gemini') and round is not null and round between 1 and 3 and ordinal is not null and ordinal between 1 and 10));
revoke all on function public.research_words(text), public.research_score(), public.research_completion() from public,anon,authenticated;
grant execute on function public.research_words(text), public.research_score(), public.research_completion() to service_role;
