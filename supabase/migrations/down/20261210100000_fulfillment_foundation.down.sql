-- Down for 20261210100000_fulfillment_foundation.sql.
--
-- Removes everything that migration created and nothing else. Entitlement,
-- mapping and audit rows are lost: export them first if they matter.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261210100000';

DROP TABLE IF EXISTS public.fulfillment_audit_log;
DROP TABLE IF EXISTS public.client_clickup_mappings;
DROP TABLE IF EXISTS public.client_fulfillment_modules;
DROP TABLE IF EXISTS public.fulfillment_modules;

DROP FUNCTION IF EXISTS public.has_fulfillment_module(uuid, text);
DROP FUNCTION IF EXISTS public.can_access_fulfillment(uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_audit();
DROP FUNCTION IF EXISTS public.client_fulfillment_modules_guard();
DROP FUNCTION IF EXISTS public.client_clickup_mappings_guard();

DELETE FROM public.feature_flags WHERE key = 'fulfillment';
