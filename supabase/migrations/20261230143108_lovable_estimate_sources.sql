-- Server-only receivers. A form credential grants access to one client's
-- estimate intake only. The original bearer key remains in the sender's Vault.
create table reporting.lovable_estimate_sources (
  client_id uuid primary key references public.clients(id) on delete cascade,
  token_sha256 text not null unique check (token_sha256 ~ '^[a-f0-9]{64}$'),
  landing_host text not null check (landing_host ~ '^[a-z0-9.-]+[.][a-z]{2,}$'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table reporting.lovable_estimate_sources enable row level security;
revoke all on reporting.lovable_estimate_sources from public, anon, authenticated, service_role;
grant select on reporting.lovable_estimate_sources to service_role;

-- The edge function authenticates a scoped opaque token. Resolve its digest
-- here so the source's account and host are never supplied by the form.
create function reporting.import_lovable_estimate(p_token_hash text, p_lead jsonb)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  site reporting.lovable_estimate_sources%rowtype;
  ref text;
  path text;
  existing uuid;
  result jsonb;
begin
  select * into site from reporting.lovable_estimate_sources
    where token_sha256=p_token_hash and active;
  if not found then return 'unauthorized'; end if;
  path := case p_lead->>'page_variant'
    when 'vuba' then '/lp/vuba-stone'
    when 'resurfacing' then '/lp/resurfacing' end;
  if path is null or p_lead->>'submission_id' is null or p_lead->>'occurred_at' is null or
     nullif(p_lead->>'channel','') is null or nullif(p_lead->>'phone','') is null then
    raise exception 'Invalid estimate' using errcode='22023';
  end if;

  ref := 'estimate:' || site.client_id::text || ':' || (p_lead->>'submission_id')::uuid::text;
  perform pg_advisory_xact_lock(hashtextextended(ref,0));
  select client_id into existing from reporting.leads
    where source='lovable_lp' and source_ref=ref;
  if found then
    if existing <> site.client_id then raise exception 'Invalid reference'; end if;
    -- No UPDATE on retry. Preserve edits, price and in-progress review versions.
    return 'duplicate';
  end if;
  result := reporting.ingest_lead(jsonb_build_object(
    'client_id',site.client_id,'source','lovable_lp','source_ref',ref,'status','mql',
    'landing_url','https://' || site.landing_host || path,
    'channel',p_lead->>'channel','occurred_at',p_lead->>'occurred_at',
    'name',p_lead->>'name','email',p_lead->>'email','phone',p_lead->>'phone',
    'message',p_lead->>'message','gclid',p_lead->>'gclid',
    'utm_source',p_lead->>'utm_source','utm_medium',p_lead->>'utm_medium',
    'utm_campaign',p_lead->>'utm_campaign','utm_term',p_lead->>'utm_term','utm_content',p_lead->>'utm_content'
  ));
  if (result->>'action') is distinct from 'inserted' then raise exception 'Estimate conflict'; end if;
  return 'inserted';
end;
$$;
revoke all on function reporting.import_lovable_estimate(text,jsonb) from public,anon,authenticated;
grant execute on function reporting.import_lovable_estimate(text,jsonb) to service_role;
notify pgrst, 'reload schema';
