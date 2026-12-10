-- Down for 20261210140000_fulfillment_canonical_data.sql.
--
-- Removes the tables, view, columns and keys that migration added and nothing
-- else. Buyer question, service area, alias and relation rows are lost, as are
-- the values in the added website_pages and services columns: export first if
-- they matter. Existing website_pages, services and client_locations rows and
-- their original columns are kept.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261210140000';

DROP VIEW IF EXISTS public.buyer_question_current;

DROP TABLE IF EXISTS public.buyer_question_service_areas;
DROP TABLE IF EXISTS public.buyer_question_services;
DROP TABLE IF EXISTS public.buyer_question_pages;
DROP TABLE IF EXISTS public.buyer_question_evaluations;
DROP TABLE IF EXISTS public.buyer_question_evidence;
DROP TABLE IF EXISTS public.buyer_questions;
DROP TABLE IF EXISTS public.buyer_journey_stages;
DROP TABLE IF EXISTS public.website_page_service_areas;
DROP TABLE IF EXISTS public.website_page_services;
DROP TABLE IF EXISTS public.service_areas;
DROP TABLE IF EXISTS public.service_slug_aliases;
DROP TABLE IF EXISTS public.website_page_aliases;

ALTER TABLE public.client_locations DROP CONSTRAINT IF EXISTS client_locations_tenant_key;

DROP INDEX IF EXISTS public.services_client_slug_key;
ALTER TABLE public.services
  DROP CONSTRAINT IF EXISTS services_target_page_fk,
  DROP CONSTRAINT IF EXISTS services_verification_status,
  DROP CONSTRAINT IF EXISTS services_slug_format,
  DROP CONSTRAINT IF EXISTS services_status,
  DROP CONSTRAINT IF EXISTS services_tenant_key,
  DROP COLUMN IF EXISTS slug,
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS target_page_id,
  DROP COLUMN IF EXISTS data_source,
  DROP COLUMN IF EXISTS last_verified_at,
  DROP COLUMN IF EXISTS verification_status,
  DROP COLUMN IF EXISTS record_key;

DROP INDEX IF EXISTS public.website_pages_client_url_key;
DROP INDEX IF EXISTS public.website_pages_client_record_key;
ALTER TABLE public.website_pages
  DROP CONSTRAINT IF EXISTS website_pages_verification_status,
  DROP CONSTRAINT IF EXISTS website_pages_index_status,
  DROP CONSTRAINT IF EXISTS website_pages_url_normalized,
  DROP CONSTRAINT IF EXISTS website_pages_tenant_key,
  DROP COLUMN IF EXISTS url,
  DROP COLUMN IF EXISTS canonical_url,
  DROP COLUMN IF EXISTS h1,
  DROP COLUMN IF EXISTS http_status,
  DROP COLUMN IF EXISTS index_status,
  DROP COLUMN IF EXISTS page_type,
  DROP COLUMN IF EXISTS content_status,
  DROP COLUMN IF EXISTS classification_status,
  DROP COLUMN IF EXISTS discovery_method,
  DROP COLUMN IF EXISTS published_on,
  DROP COLUMN IF EXISTS content_topic,
  DROP COLUMN IF EXISTS data_source,
  DROP COLUMN IF EXISTS source_url,
  DROP COLUMN IF EXISTS provider_result_id,
  DROP COLUMN IF EXISTS first_discovered_on,
  DROP COLUMN IF EXISTS last_verified_at,
  DROP COLUMN IF EXISTS verification_status,
  DROP COLUMN IF EXISTS record_key;

DROP FUNCTION IF EXISTS public.fulfillment_module_client_ids(text);
DROP FUNCTION IF EXISTS public.fulfillment_client_ids();
DROP FUNCTION IF EXISTS public.normalize_page_url(text);
