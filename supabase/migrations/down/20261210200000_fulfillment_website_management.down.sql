-- Down for 20261210200000_fulfillment_website_management.sql.
--
-- Health records, domains, contacts and the routine register are lost: export
-- first. Tasks that point at a Phase 4 record type must be re-pointed or
-- removed before the original source rule can be put back; this script stops
-- if any exist. fulfillment_create_task is put back as Phase 3 wrote it by
-- re-running its definition from 20261210160000_fulfillment_work_coordination.sql
-- (section 7) after this script.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261210200000';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.fulfillment_task_refs
              WHERE source_type IN ('keyword', 'technical_seo_issue', 'authority_opportunity', 'website_health_check')) THEN
    RAISE EXCEPTION 'Tasks still point at Phase 4 records. Re-point or remove them first.';
  END IF;
END $$;

ALTER TABLE public.fulfillment_task_refs DROP CONSTRAINT IF EXISTS fulfillment_task_refs_source;
ALTER TABLE public.fulfillment_task_refs ADD CONSTRAINT fulfillment_task_refs_source CHECK (
  source_type IN ('none', 'buyer_question', 'website_page', 'service')
  AND ((source_type = 'none') = (source_id IS NULL)));

DROP FUNCTION IF EXISTS public.fulfillment_report_routine_run(text, boolean, text, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_list_tools(uuid);
-- ff_source_exists is used by fulfillment_create_task: re-run the Phase 3
-- definition of fulfillment_create_task first, then:
-- DROP FUNCTION IF EXISTS public.ff_source_exists(uuid, text, uuid);

DROP TABLE IF EXISTS public.website_health_checks;
DROP TABLE IF EXISTS public.automation_routine_tools;
DROP TABLE IF EXISTS public.automation_routines;
DROP TABLE IF EXISTS public.client_contacts;
DROP TABLE IF EXISTS public.client_domain_accounts;
DROP TABLE IF EXISTS public.client_domains;

DROP INDEX IF EXISTS public.marketing_tools_client_record_key;
ALTER TABLE public.marketing_tools
  DROP CONSTRAINT IF EXISTS marketing_tools_tenant_key,
  DROP CONSTRAINT IF EXISTS marketing_tools_access_status,
  DROP CONSTRAINT IF EXISTS marketing_tools_execution_platform,
  DROP COLUMN IF EXISTS tool_account_id,
  DROP COLUMN IF EXISTS tool_permissions,
  DROP COLUMN IF EXISTS tool_access_status,
  DROP COLUMN IF EXISTS website_execution_platform,
  DROP COLUMN IF EXISTS last_verified_at,
  DROP COLUMN IF EXISTS record_key;
