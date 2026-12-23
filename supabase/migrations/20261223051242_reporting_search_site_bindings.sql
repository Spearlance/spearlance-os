-- Verified supplemental domains when clients have no stored website URL.
create table reporting.search_site_bindings (
 client_id uuid primary key references public.clients(id) on delete cascade,
 domain text not null unique,
 evidence text not null,
 created_at timestamptz not null default now()
);
alter table reporting.search_site_bindings enable row level security;
revoke all on reporting.search_site_bindings from public,anon,authenticated;
grant all on reporting.search_site_bindings to service_role;
notify pgrst,'reload schema';
