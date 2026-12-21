-- Separate from Reporting tokens, the expert portal and all delivery queues.
-- Enrollment is explicit. No access is created by this migration.
create table public.pulse_workspaces (
  client_id uuid primary key references public.clients(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 250000),
  revision int not null default 0
);
alter table public.pulse_workspaces enable row level security;
revoke all on public.pulse_workspaces from public, anon, authenticated;
grant select, update(settings, revision) on public.pulse_workspaces to authenticated;
create policy pulse_admin on public.pulse_workspaces for all to authenticated
  using ((select public.has_role(auth.uid(), 'admin'::public.app_role)))
  with check ((select public.has_role(auth.uid(), 'admin'::public.app_role)));

insert into public.pulse_workspaces(client_id)
select id from public.clients where lower(name) = 'ppt4kids'
  and lower(rtrim(website_url, '/')) in ('https://www.ppt4kids.com','https://ppt4kids.com');

-- Only an explicitly approved copy can be read with a link. Credentials are
-- random, generated in the staff browser and never stored in clear text.
create table public.pulse_links (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.pulse_workspaces(client_id) on delete cascade,
  kind text not null check (kind in ('report','request')),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 1500000),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked boolean not null default false,
  answer text check (char_length(answer) between 1 and 4000),
  answered_at timestamptz,
  check ((kind = 'report' and answer is null and expires_at is null)
    or (kind = 'request' and expires_at is not null and expires_at <= created_at + interval '7 days'
        and snapshot ? 'question' and char_length(snapshot->>'question') between 1 and 500))
);
create unique index pulse_one_report on public.pulse_links(client_id) where kind='report' and not revoked;
create index pulse_link_list on public.pulse_links(client_id, created_at desc);
alter table public.pulse_links enable row level security;
revoke all on public.pulse_links from public, anon, authenticated;
grant select, insert(client_id,kind,token_hash,snapshot,expires_at), update(revoked) on public.pulse_links to authenticated;
create policy pulse_staff_read on public.pulse_links for select to authenticated
  using ((select public.has_role(auth.uid(), 'admin'::public.app_role)));
create policy pulse_staff_create on public.pulse_links for insert to authenticated
  with check ((select public.has_role(auth.uid(), 'admin'::public.app_role)));
create policy pulse_staff_revoke on public.pulse_links for update to authenticated
  using ((select public.has_role(auth.uid(), 'admin'::public.app_role)) and not revoked)
  with check ((select public.has_role(auth.uid(), 'admin'::public.app_role)) and revoked);

create schema pulse_private;
revoke all on schema pulse_private from public;
grant usage on schema pulse_private to anon, authenticated;

-- Only this staff operation can replace a snapshot. Request links cannot be
-- repurposed or used to change an answer. Rotation invalidates the old URL.
create function pulse_private.replace_report(_client uuid, _id uuid, _snapshot jsonb, _hash text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin'::public.app_role) then return false; end if;
  update public.pulse_links set snapshot = _snapshot, token_hash = coalesce(_hash,token_hash)
    where id = _id and client_id = _client and kind = 'report' and not revoked;
  return found;
end;
$$;
create function public.pulse_replace_report(_client uuid, _id uuid, _snapshot jsonb, _hash text)
returns boolean language sql security invoker set search_path = '' as $$
  select pulse_private.replace_report(_client,_id,_snapshot,_hash);
$$;
revoke all on function pulse_private.replace_report(uuid,uuid,jsonb,text), public.pulse_replace_report(uuid,uuid,jsonb,text) from public, anon;
grant execute on function pulse_private.replace_report(uuid,uuid,jsonb,text), public.pulse_replace_report(uuid,uuid,jsonb,text) to authenticated;

-- Token-bound access, including when the visitor has no OS account.
-- A request never returns an answer, other requests, a client id or a report.
create function pulse_private.open_link(_token text, _kind text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when kind='report' then snapshot else
    jsonb_build_object('name',snapshot->>'name','question',snapshot->>'question','assignee',snapshot->>'assignee') end
  from public.pulse_links
  where _token ~ '^[a-f0-9]{64}$'
    and token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex')
    and kind=_kind and not revoked and answered_at is null and (expires_at is null or expires_at>now());
$$;
create function public.pulse_open(_token text, _kind text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select pulse_private.open_link(_token,_kind);
$$;
create function pulse_private.answer_once(_token text, _answer text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if _token is null or _token !~ '^[a-f0-9]{64}$' or _answer is null or _answer !~ '[^[:space:]]' or char_length(_answer)>4000 then
    return false;
  end if;
  update public.pulse_links set answer=btrim(_answer), answered_at=now()
    where token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex')
      and kind='request' and not revoked and answered_at is null and expires_at>now();
  return found;
end;
$$;
create function public.pulse_answer(_token text, _answer text)
returns boolean language sql security invoker set search_path = '' as $$
  select pulse_private.answer_once(_token,_answer);
$$;
revoke all on function pulse_private.open_link(text,text), public.pulse_open(text,text),
  pulse_private.answer_once(text,text), public.pulse_answer(text,text) from public;
grant execute on function pulse_private.open_link(text,text), public.pulse_open(text,text),
  pulse_private.answer_once(text,text), public.pulse_answer(text,text) to anon, authenticated;
