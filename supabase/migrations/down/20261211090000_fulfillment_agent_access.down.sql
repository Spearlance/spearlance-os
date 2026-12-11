-- Rollback for 20261211090000_fulfillment_agent_access.
-- Redeploy fulfillment-api and fulfillment-mcp from before this change first:
-- the current versions call fulfillment_enter().
DROP FUNCTION IF EXISTS public.fulfillment_enter();
DROP TABLE IF EXISTS public.fulfillment_rate_windows;
DROP FUNCTION IF EXISTS public.fulfillment_resolve_agent_key(text);
DROP FUNCTION IF EXISTS public.fulfillment_revoke_agent_key(uuid);
DROP FUNCTION IF EXISTS public.fulfillment_issue_agent_key(uuid, text, integer);
DROP TABLE IF EXISTS public.fulfillment_agent_keys;
DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261211090000';
