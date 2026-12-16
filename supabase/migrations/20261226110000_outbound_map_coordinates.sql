-- Line i is the location of Maps rank i. Never guess positions for earlier measurements.
alter table public.sales_prospects add column map_coordinates text not null default '';

-- Existing records remain readable. Require a local, two-dimensional set on
-- approval, export or CSV recovery. The original guard freezes approved fields.
create function public.guard_sales_map_coordinates() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  lines text[] := string_to_array(btrim(new.map_coordinates, E' \t\r\n'), E'\n');
  decimal_pattern constant text := '[+-]?([0-9]+([.][0-9]+)?|[.][0-9]+)';
  pair_pattern constant text := '^[[:space:]]*' || decimal_pattern ||
    '[[:space:]]*,[[:space:]]*' || decimal_pattern || '[[:space:]]*$';
  valid boolean;
begin
  if cardinality(lines) <> 9 or exists (
    select 1 from unnest(lines) as input(line) where line !~ pair_pattern
  ) then
    raise check_violation using message = 'Enter nine latitude,longitude lines in Maps rank order';
  end if;

  with points as (
    select i, split_part(line, ',', 1)::numeric as lat, split_part(line, ',', 2)::numeric as lng
    from unnest(lines) with ordinality as input(line, i)
  )
  select count(distinct (lat,lng)) = 9
    and max(abs(lat)) <= 85 and max(abs(lng)) <= 180
    and max(lat) - min(lat) <= 2 and max(lng) - min(lng) <= 2
    and exists (
      select 1 from points a cross join points b cross join points c
      where a.i = 1 and b.i = 2
        and (b.lat-a.lat)*(c.lng-a.lng) <> (b.lng-a.lng)*(c.lat-a.lat)
    )
  into valid from points;
  if not valid then
    raise check_violation using message = 'Use nine distinct nearby coordinates covering an area';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_sales_map_coordinates() from public, anon, authenticated;
create trigger guard_sales_map_coordinates before insert or update on public.sales_prospects
for each row when (new.stage in ('approved','exported'))
execute function public.guard_sales_map_coordinates();
