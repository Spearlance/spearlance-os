begin;
lock table public.sales_prospects in access exclusive mode;
do $$ begin
  if exists (select 1 from public.sales_prospects where map_coordinates <> '') then
    raise exception 'Preserve existing map coordinates. Disable outbound_sales instead';
  end if;
end $$;
drop trigger guard_sales_map_coordinates on public.sales_prospects;
drop function public.guard_sales_map_coordinates();
alter table public.sales_prospects drop column map_coordinates;
commit;
