-- Short links resolve only for existing, authenticated account members.
-- This table does not provision logins or change reporting access.
create table pulse_private.portal_links (
  client_id uuid primary key references public.clients(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z][a-z0-9-]{1,47}$'
    and slug not in ('auth','login','pulse','admin','assets','api','reset-password','set-password')),
  created_at timestamptz not null default now()
);
alter table pulse_private.portal_links enable row level security;
revoke all on pulse_private.portal_links from public,anon,authenticated;

create function pulse_private.portal_directory(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := '[]';
  link record;
begin
  if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  for link in select l.slug,l.client_id from pulse_private.portal_links l
     where p_slug is null or l.slug=p_slug order by l.slug
  loop
    begin
      -- Reuse the same active, unlocked account, role and membership checks
      -- as the dashboard. An unauthorized name looks like a missing name.
      result := result || jsonb_build_array(pulse_private.client_account(link.client_id)
                      || jsonb_build_object('slug',link.slug));
    exception when insufficient_privilege then
      continue;
    end;
  end loop;
  return result;
end;
$$;
create function public.pulse_portal_directory(p_slug text default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select pulse_private.portal_directory(p_slug);
$$;
revoke all on function pulse_private.portal_directory(text),public.pulse_portal_directory(text) from public, anon, authenticated;
grant execute on function pulse_private.portal_directory(text),public.pulse_portal_directory(text) to authenticated;
notify pgrst,'reload schema';
