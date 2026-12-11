-- Down for 20261210180000_fulfillment_seo_workbook.sql.
--
-- Run only after the downs for 20261210200000 and 20261210190000 (they use
-- the two helper functions dropped here). Keywords, target-page links,
-- competitor observations, keyword gaps and technical issues are lost: export
-- first. Columns added to existing tables are dropped with their values.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261210180000';

DROP FUNCTION IF EXISTS public.fulfillment_upsert_technical_issue(uuid, text, text, text, text, integer, text, numeric, text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_keyword(uuid, text, text, text, text, text, text, text, uuid[], text, text, text);

DROP POLICY IF EXISTS "Fulfillment SEO callers can read serp snapshots" ON public.serp_snapshots;
DROP POLICY IF EXISTS "Fulfillment SEO callers can read seo reports" ON public.seo_reports;
DROP POLICY IF EXISTS "Fulfillment SEO callers can read competitors" ON public.competitors;

DROP TABLE IF EXISTS public.technical_seo_issue_pages;
DROP TABLE IF EXISTS public.technical_seo_issues;
DROP TABLE IF EXISTS public.competitor_keyword_gaps;
DROP TABLE IF EXISTS public.competitor_observations;
DROP TABLE IF EXISTS public.keyword_target_pages;

DROP INDEX IF EXISTS public.idx_serp_snapshots_keyword_id;
ALTER TABLE public.serp_snapshots
  DROP CONSTRAINT IF EXISTS serp_snapshots_keyword_fk,
  DROP CONSTRAINT IF EXISTS serp_snapshots_device,
  DROP COLUMN IF EXISTS keyword_id,
  DROP COLUMN IF EXISTS device,
  DROP COLUMN IF EXISTS locale,
  DROP COLUMN IF EXISTS data_source,
  DROP COLUMN IF EXISTS provider_result_id;
DROP TABLE IF EXISTS public.keywords;

DROP INDEX IF EXISTS public.competitors_client_record_key;
DROP INDEX IF EXISTS public.idx_competitors_client_domain;
ALTER TABLE public.competitors
  DROP CONSTRAINT IF EXISTS competitors_tenant_key,
  DROP CONSTRAINT IF EXISTS competitors_domain_format,
  DROP CONSTRAINT IF EXISTS competitors_type,
  DROP CONSTRAINT IF EXISTS competitors_verification_status,
  DROP COLUMN IF EXISTS domain,
  DROP COLUMN IF EXISTS competitor_type,
  DROP COLUMN IF EXISTS data_source,
  DROP COLUMN IF EXISTS source_url,
  DROP COLUMN IF EXISTS provider_result_id,
  DROP COLUMN IF EXISTS first_discovered_on,
  DROP COLUMN IF EXISTS last_verified_at,
  DROP COLUMN IF EXISTS verification_status,
  DROP COLUMN IF EXISTS record_key;

DROP INDEX IF EXISTS public.seo_reports_client_record_key;
ALTER TABLE public.seo_reports
  DROP CONSTRAINT IF EXISTS seo_reports_verification_status,
  DROP COLUMN IF EXISTS search_engine,
  DROP COLUMN IF EXISTS target_market,
  DROP COLUMN IF EXISTS measurement_scope,
  DROP COLUMN IF EXISTS organic_clicks,
  DROP COLUMN IF EXISTS organic_impressions,
  DROP COLUMN IF EXISTS rankings_dataset_id,
  DROP COLUMN IF EXISTS data_source,
  DROP COLUMN IF EXISTS source_url,
  DROP COLUMN IF EXISTS first_discovered_on,
  DROP COLUMN IF EXISTS last_verified_at,
  DROP COLUMN IF EXISTS verification_status,
  DROP COLUMN IF EXISTS record_key;

DROP FUNCTION IF EXISTS public.ff_verification_for_caller(text);
DROP FUNCTION IF EXISTS public.ff_require_module(uuid, text);
