-- Stop the worker first. Never remove a live daily cap, a result or a pending reservation.
begin;
lock table sales_research.days, sales_research.steps in access exclusive mode;
do $$ begin
  if exists (select from sales_research.steps) or exists (select from sales_research.days) then
    raise exception 'Preserve research history. Disable outbound_sales and reconcile the ledger before removal';
  end if;
end $$;
drop function public.sales_research_claim(date,text,text,text,integer,integer,uuid);
drop function public.sales_research_finish(date,text,text,uuid,jsonb,integer);
drop table sales_research.steps;
drop table sales_research.days;
drop schema sales_research;
commit;
