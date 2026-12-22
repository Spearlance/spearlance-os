-- Turn the feature off instead if any history or suppression records exist.
begin;
lock table public.sales_prospects in access exclusive mode;
do $$ begin
  if exists (select 1 from public.sales_prospects) then
    raise exception 'Preserve sales and suppression records. Disable outbound_sales instead';
  end if;
end $$;
drop function public.claim_sales_export(jsonb);
drop table public.sales_prospects;
drop function public.guard_sales_prospect();
delete from public.feature_flags where key = 'outbound_sales';
commit;
