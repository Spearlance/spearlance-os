-- Vault and the hosted function may use different valid service tokens.
-- Let PostgREST verify the caller's JWT and require the service role for sync.
create function reporting.search_sync_authorized() returns boolean
language sql stable security invoker set search_path = '' as $$
 select current_user='service_role' and auth.role()='service_role';
$$;
revoke all on function reporting.search_sync_authorized() from public,anon,authenticated;
grant execute on function reporting.search_sync_authorized() to service_role;
notify pgrst,'reload schema';
