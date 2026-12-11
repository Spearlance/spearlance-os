-- Down for 20261211120000_fulfillment_local_seo_google_ads.sql.
--
-- Google Business Profile records, post drafts, local rank runs, monthly
-- profile figures, Google Ads accounts, campaigns, daily figures and change
-- proposals (with who approved what) are lost: export first.
--
-- No existing table, function, policy or constraint was changed by the up
-- migration, so nothing has to be put back. The audit rows these tables wrote
-- to fulfillment_audit_log are kept on purpose.
--
-- The up migration did not touch fulfillment_modules.is_available. If the two
-- modules were made available by hand (the Dev demo seed does this), switch
-- them off again BEFORE this script, otherwise a client could hold an active
-- module with no tables behind it:
--   UPDATE public.client_fulfillment_modules SET state = 'paused'
--    WHERE module_key IN ('local_seo', 'google_ads') AND state = 'active';
--   UPDATE public.fulfillment_modules SET is_available = false WHERE key IN ('local_seo', 'google_ads');
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261211120000';

DROP FUNCTION IF EXISTS public.fulfillment_record_ads_change_applied(uuid, uuid, date, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_decide_ads_change(uuid, uuid, boolean, text, boolean);
DROP FUNCTION IF EXISTS public.fulfillment_cancel_ads_change(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.fulfillment_propose_ads_change(uuid, uuid, text, text, text, text, jsonb, jsonb, uuid[], boolean, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_record_ads_metrics(uuid, uuid, date, text, jsonb, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_ads_campaign(uuid, uuid, text, text, text, text, numeric, text, text, date, date, uuid[], text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_ads_account(uuid, text, text, text, text, text, text, uuid, text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_record_gbp_metrics(uuid, uuid, date, integer, integer, integer, integer, integer, integer, numeric, text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_record_local_rank_run(uuid, date, integer, integer, numeric, numeric, text, jsonb, uuid, text, text, integer, uuid, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_set_gbp_post_state(uuid, uuid, text, text, text, date, text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_gbp_post(uuid, uuid, text, text, text, text, text, uuid, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_upsert_gbp_profile(uuid, text, text, text, text, text, text, text, text, text, text, text, text[], jsonb, text, text, text, text, uuid, uuid, uuid, uuid[], uuid[], text, text, text);

-- Children before parents. Policies, triggers and indexes go with each table.
DROP TABLE IF EXISTS public.ads_change_proposal_campaigns;
DROP TABLE IF EXISTS public.ads_change_proposals;
DROP TABLE IF EXISTS public.ads_metric_snapshots;
DROP TABLE IF EXISTS public.ads_campaign_pages;
DROP TABLE IF EXISTS public.ads_campaigns;
DROP TABLE IF EXISTS public.ads_accounts;

DROP TABLE IF EXISTS public.gbp_metric_reports;
DROP TABLE IF EXISTS public.local_rank_grid_points;
DROP TABLE IF EXISTS public.local_rank_runs;
DROP TABLE IF EXISTS public.gbp_posts;
DROP TABLE IF EXISTS public.gbp_profile_pages;
DROP TABLE IF EXISTS public.gbp_profile_service_areas;
DROP TABLE IF EXISTS public.gbp_profiles;
