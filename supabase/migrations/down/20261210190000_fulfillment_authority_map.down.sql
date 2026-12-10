-- Down for 20261210190000_fulfillment_authority_map.sql.
--
-- Run only after the down for 20261210200000 (tasks may point at
-- opportunities). Every Business Authority Map record is lost: export first.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261210190000';

DROP FUNCTION IF EXISTS public.fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_authority_profile(uuid, uuid, text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_authority_entity(uuid, text, text, text, text, boolean, text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_authority_graph(uuid);

DROP TABLE IF EXISTS public.authority_opportunity_services;
DROP TABLE IF EXISTS public.authority_opportunities;
DROP TABLE IF EXISTS public.authority_baselines;
DROP TABLE IF EXISTS public.backlink_observations;
DROP TABLE IF EXISTS public.backlinks;
DROP TABLE IF EXISTS public.authority_review_service_areas;
DROP TABLE IF EXISTS public.authority_review_services;
DROP TABLE IF EXISTS public.authority_reviews;
DROP TABLE IF EXISTS public.authority_project_service_areas;
DROP TABLE IF EXISTS public.authority_project_services;
DROP TABLE IF EXISTS public.authority_projects;
DROP TABLE IF EXISTS public.media_feature_services;
DROP TABLE IF EXISTS public.media_features;
DROP TABLE IF EXISTS public.maps_listing_observations;
DROP TABLE IF EXISTS public.maps_listings;
DROP TABLE IF EXISTS public.business_citations;
DROP TABLE IF EXISTS public.authority_credentials;
DROP TABLE IF EXISTS public.authority_memberships;
DROP TABLE IF EXISTS public.authority_entity_profiles;
DROP TABLE IF EXISTS public.authority_entities;
