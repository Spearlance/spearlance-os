-- Fulfillment Phase 5: Local SEO (module key local_seo) and Google Ads
-- (module key google_ads). Structure and typed writes only.
--
-- NOTHING in this file calls Google, publishes a post, edits a listing,
-- changes a campaign or spends money. Every table holds what a collector or a
-- person reported, or a proposal a person must decide. The states "published"
-- (GBP post) and "applied" (ads change) are records that a person did the
-- thing somewhere else; only a person can record them.
--
-- * Local SEO: gbp_profiles (+ service area and page joins), gbp_posts
--   (drafts and their review state), local_rank_runs + local_rank_grid_points,
--   gbp_metric_reports (one per profile per month).
-- * Google Ads: ads_accounts, ads_campaigns (+ landing page join),
--   ads_metric_snapshots (one per campaign per day), ads_change_proposals
--   (+ affected campaign join).
--
-- Existing tables are linked, never changed: maps_listings, client_locations,
-- service_areas, website_pages, keywords, marketing_tools.
--
-- This file does NOT make the two modules available: fulfillment_modules
-- .is_available stays false for local_seo and google_ads (owner decision of
-- 2026-12-10), so no client can have them switched on until that is changed
-- on purpose. Until then every function below answers MODULE_DISABLED.
--
-- Additive only. New tables are closed by default: no anonymous access,
-- read-only through RLS while the client's module is active, writes only
-- through the typed functions at the end of this file.
--
-- Applied to Dev only. Production needs a separate approval.
-- Requires: 20261210180000 (helpers, keywords), 20261210190000 (maps_listings),
--           20261210200000 (marketing_tools tenant key).
-- Down: supabase/migrations/down/20261211120000_fulfillment_local_seo_google_ads.down.sql
-- Test: supabase/migrations/tests/20261211120000_fulfillment_local_seo_google_ads.test.sql

-- ---------------------------------------------------------------------------
-- 1. Local SEO: Google Business Profile records
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gbp_profiles (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id                 uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  record_key                text NOT NULL,
  business_name             text NOT NULL,
  address_line1             text,
  address_line2             text,
  city                      text,
  region                    text,
  postal_code               text,
  country                   text NOT NULL DEFAULT 'US',
  phone                     text,
  website_url               text,
  gbp_primary_category      text,
  gbp_additional_categories text[] NOT NULL DEFAULT '{}',
  hours_observed            jsonb NOT NULL DEFAULT '{}'::jsonb,
  google_place_id           text,
  location_resource_id      text,
  profile_url               text,
  gbp_management_status     text NOT NULL DEFAULT 'unknown',
  maps_listing_id           uuid,
  client_location_id        uuid,
  management_account_id     uuid,
  data_source               text,
  source_url                text,
  first_discovered_on       date,
  last_verified_at          timestamptz,
  verification_status       text NOT NULL DEFAULT 'needs_review',
  created_by                uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gbp_profiles_tenant_key UNIQUE (client_id, id),
  CONSTRAINT gbp_profiles_record_key UNIQUE (client_id, record_key),
  CONSTRAINT gbp_profiles_listing_fk FOREIGN KEY (client_id, maps_listing_id)
    REFERENCES public.maps_listings (client_id, id) ON DELETE SET NULL (maps_listing_id),
  CONSTRAINT gbp_profiles_location_fk FOREIGN KEY (client_id, client_location_id)
    REFERENCES public.client_locations (client_id, id) ON DELETE SET NULL (client_location_id),
  CONSTRAINT gbp_profiles_account_fk FOREIGN KEY (client_id, management_account_id)
    REFERENCES public.marketing_tools (client_id, id) ON DELETE SET NULL (management_account_id),
  CONSTRAINT gbp_profiles_key_length CHECK (length(record_key) BETWEEN 8 AND 200 AND record_key = btrim(record_key)),
  CONSTRAINT gbp_profiles_name CHECK (length(btrim(business_name)) BETWEEN 1 AND 200),
  CONSTRAINT gbp_profiles_website CHECK (website_url IS NULL OR website_url ~ '^https?://[^\s]+$'),
  CONSTRAINT gbp_profiles_profile_url CHECK (profile_url IS NULL OR profile_url ~ '^https?://[^\s]+$'),
  CONSTRAINT gbp_profiles_categories CHECK (cardinality(gbp_additional_categories) <= 9),
  CONSTRAINT gbp_profiles_hours CHECK (jsonb_typeof(hours_observed) = 'object' AND pg_column_size(hours_observed) <= 4096),
  CONSTRAINT gbp_profiles_management_status CHECK (gbp_management_status IN
    ('verified', 'unverified', 'suspended', 'needs_access', 'unknown')),
  CONSTRAINT gbp_profiles_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS gbp_profiles_place_key
  ON public.gbp_profiles (client_id, google_place_id) WHERE google_place_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS gbp_profiles_resource_key
  ON public.gbp_profiles (client_id, location_resource_id) WHERE location_resource_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gbp_profiles_listing ON public.gbp_profiles (client_id, maps_listing_id) WHERE maps_listing_id IS NOT NULL;
COMMENT ON TABLE public.gbp_profiles IS
  'A Google Business Profile as reported by a collector or a person. A record only: nothing here reads from or writes to Google.';
COMMENT ON COLUMN public.gbp_profiles.gbp_management_status IS
  'The state Google shows for the listing (verified, unverified, suspended), or needs_access / unknown. Not the same as verification_status, which says whether a person confirmed this record.';
COMMENT ON COLUMN public.gbp_profiles.hours_observed IS
  'Hours as seen on the listing, same shape as client_locations.hours. The hours the business keeps live in client_locations.';

CREATE TABLE IF NOT EXISTS public.gbp_profile_service_areas (
  client_id       uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  gbp_profile_id  uuid NOT NULL,
  service_area_id uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gbp_profile_id, service_area_id),
  CONSTRAINT gbp_profile_service_areas_profile_fk FOREIGN KEY (client_id, gbp_profile_id)
    REFERENCES public.gbp_profiles (client_id, id) ON DELETE CASCADE,
  CONSTRAINT gbp_profile_service_areas_area_fk FOREIGN KEY (client_id, service_area_id)
    REFERENCES public.service_areas (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_gbp_profile_service_areas_area ON public.gbp_profile_service_areas (client_id, service_area_id);

CREATE TABLE IF NOT EXISTS public.gbp_profile_pages (
  client_id      uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  gbp_profile_id uuid NOT NULL,
  page_id        uuid NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gbp_profile_id, page_id),
  CONSTRAINT gbp_profile_pages_profile_fk FOREIGN KEY (client_id, gbp_profile_id)
    REFERENCES public.gbp_profiles (client_id, id) ON DELETE CASCADE,
  CONSTRAINT gbp_profile_pages_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_gbp_profile_pages_page ON public.gbp_profile_pages (client_id, page_id);

-- A post is a draft and its review state. "published" is a record that a
-- person published it on Google themselves; this system never publishes.
CREATE TABLE IF NOT EXISTS public.gbp_posts (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id             uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  gbp_profile_id        uuid NOT NULL,
  record_key            text NOT NULL,
  post_type             text NOT NULL DEFAULT 'update',
  gbp_post_content      text NOT NULL,
  cta_type              text,
  cta_url               text,
  landing_page_id       uuid,
  state                 text NOT NULL DEFAULT 'draft',
  submitted_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at          timestamptz,
  decided_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at            timestamptz,
  decision_note         text,
  gbp_post_id           text,
  published_url         text,
  published_date        date,
  published_recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  published_recorded_at timestamptz,
  evidence_notes        text,
  data_source           text,
  source_url            text,
  first_discovered_on   date,
  last_verified_at      timestamptz,
  verification_status   text NOT NULL DEFAULT 'needs_review',
  created_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gbp_posts_tenant_key UNIQUE (client_id, id),
  CONSTRAINT gbp_posts_record_key UNIQUE (client_id, record_key),
  CONSTRAINT gbp_posts_profile_fk FOREIGN KEY (client_id, gbp_profile_id)
    REFERENCES public.gbp_profiles (client_id, id) ON DELETE CASCADE,
  CONSTRAINT gbp_posts_page_fk FOREIGN KEY (client_id, landing_page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE SET NULL (landing_page_id),
  CONSTRAINT gbp_posts_key_length CHECK (length(record_key) BETWEEN 8 AND 200 AND record_key = btrim(record_key)),
  CONSTRAINT gbp_posts_type CHECK (post_type IN ('update', 'offer', 'event')),
  CONSTRAINT gbp_posts_content CHECK (length(btrim(gbp_post_content)) BETWEEN 1 AND 1500),
  CONSTRAINT gbp_posts_cta_type CHECK (cta_type IS NULL OR cta_type IN ('book', 'order', 'shop', 'learn_more', 'sign_up', 'call')),
  CONSTRAINT gbp_posts_cta_url CHECK (cta_url IS NULL OR cta_url ~ '^https?://[^\s]+$'),
  CONSTRAINT gbp_posts_state CHECK (state IN ('draft', 'ready_for_review', 'approved', 'published', 'rejected')),
  CONSTRAINT gbp_posts_decided CHECK (state NOT IN ('approved', 'published', 'rejected') OR decided_at IS NOT NULL),
  CONSTRAINT gbp_posts_published CHECK ((state = 'published') = (published_url IS NOT NULL)
    AND (state = 'published') = (published_date IS NOT NULL)),
  CONSTRAINT gbp_posts_published_url CHECK (published_url IS NULL OR published_url ~ '^https?://[^\s]+$'),
  CONSTRAINT gbp_posts_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS gbp_posts_provider_key
  ON public.gbp_posts (client_id, gbp_post_id) WHERE gbp_post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gbp_posts_profile_state ON public.gbp_posts (client_id, gbp_profile_id, state);
COMMENT ON TABLE public.gbp_posts IS
  'Drafts of Google Business Profile posts and their review state. Nothing here is sent to Google. "published" records that a person posted it and where.';

-- ---------------------------------------------------------------------------
-- 2. Local SEO: local rank grids and monthly profile metrics
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.local_rank_runs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  keyword             text NOT NULL,
  keyword_normalized  text GENERATED ALWAYS AS (lower(regexp_replace(btrim(keyword), '\s+', ' ', 'g'))) STORED,
  keyword_id          uuid,
  gbp_profile_id      uuid,
  snapshot_date       date NOT NULL,
  grid_key            text NOT NULL,
  grid_rows           integer NOT NULL,
  grid_cols           integer NOT NULL,
  grid_spacing_m      integer,
  center_lat          numeric(9,6) NOT NULL,
  center_lng          numeric(9,6) NOT NULL,
  geo_grid_run_id     text,
  collector           text NOT NULL,
  points_recorded     integer NOT NULL DEFAULT 0,
  points_found        integer NOT NULL DEFAULT 0,
  average_position    numeric(6,2),
  best_position       integer,
  report_url          text,
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT local_rank_runs_tenant_key UNIQUE (client_id, id),
  CONSTRAINT local_rank_runs_natural_key UNIQUE (client_id, keyword_normalized, snapshot_date, grid_key),
  CONSTRAINT local_rank_runs_keyword_fk FOREIGN KEY (client_id, keyword_id)
    REFERENCES public.keywords (client_id, id) ON DELETE SET NULL (keyword_id),
  CONSTRAINT local_rank_runs_profile_fk FOREIGN KEY (client_id, gbp_profile_id)
    REFERENCES public.gbp_profiles (client_id, id) ON DELETE SET NULL (gbp_profile_id),
  CONSTRAINT local_rank_runs_keyword CHECK (length(btrim(keyword)) BETWEEN 1 AND 300),
  CONSTRAINT local_rank_runs_grid_key CHECK (grid_key ~ '^[A-Za-z0-9._:@,/+-]{1,120}$'),
  CONSTRAINT local_rank_runs_grid CHECK (grid_rows BETWEEN 1 AND 15 AND grid_cols BETWEEN 1 AND 15
    AND (grid_spacing_m IS NULL OR grid_spacing_m BETWEEN 1 AND 200000)),
  CONSTRAINT local_rank_runs_centre CHECK (center_lat BETWEEN -90 AND 90 AND center_lng BETWEEN -180 AND 180),
  CONSTRAINT local_rank_runs_collector CHECK (collector ~ '^[a-z0-9][a-z0-9_-]{2,79}$'),
  CONSTRAINT local_rank_runs_counts CHECK (points_recorded BETWEEN 0 AND 225 AND points_found BETWEEN 0 AND points_recorded
    AND (average_position IS NULL OR average_position >= 1) AND (best_position IS NULL OR best_position >= 1)),
  CONSTRAINT local_rank_runs_report_url CHECK (report_url IS NULL OR report_url ~ '^https?://[^\s]+$'),
  CONSTRAINT local_rank_runs_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS local_rank_runs_client_record_key
  ON public.local_rank_runs (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_local_rank_runs_client_date ON public.local_rank_runs (client_id, snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_local_rank_runs_keyword ON public.local_rank_runs (client_id, keyword_id) WHERE keyword_id IS NOT NULL;
COMMENT ON TABLE public.local_rank_runs IS
  'One local rank grid measurement: one keyword, one day, one grid. Reported by a collector; nothing here runs a search. average_position and best_position are worked out from the points that found the business.';
COMMENT ON COLUMN public.local_rank_runs.keyword IS
  'The query as measured. keyword_id links the tracked keyword when there is one; the text is kept so history survives.';

CREATE TABLE IF NOT EXISTS public.local_rank_grid_points (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  run_id        uuid NOT NULL,
  row_index     integer NOT NULL,
  col_index     integer NOT NULL,
  lat           numeric(9,6) NOT NULL,
  lng           numeric(9,6) NOT NULL,
  maps_position integer,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT local_rank_grid_points_tenant_key UNIQUE (client_id, id),
  CONSTRAINT local_rank_grid_points_position_key UNIQUE (run_id, row_index, col_index),
  CONSTRAINT local_rank_grid_points_run_fk FOREIGN KEY (client_id, run_id)
    REFERENCES public.local_rank_runs (client_id, id) ON DELETE CASCADE,
  CONSTRAINT local_rank_grid_points_index CHECK (row_index BETWEEN 0 AND 14 AND col_index BETWEEN 0 AND 14),
  CONSTRAINT local_rank_grid_points_place CHECK (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180),
  CONSTRAINT local_rank_grid_points_rank CHECK (maps_position IS NULL OR maps_position BETWEEN 1 AND 100)
);
CREATE INDEX IF NOT EXISTS idx_local_rank_grid_points_client_run ON public.local_rank_grid_points (client_id, run_id);
COMMENT ON COLUMN public.local_rank_grid_points.maps_position IS
  'Position of the business at this point. NULL means it was not found in the results checked, never "not measured": a point that was not measured has no row.';

CREATE TABLE IF NOT EXISTS public.gbp_metric_reports (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id              uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  gbp_profile_id         uuid NOT NULL,
  reporting_month        date NOT NULL,
  gbp_calls              integer,
  gbp_direction_requests integer,
  gbp_website_clicks     integer,
  gbp_profile_views      integer,
  gbp_searches           integer,
  review_count           integer,
  average_rating         numeric(2,1),
  report_url             text,
  data_source            text,
  source_url             text,
  first_discovered_on    date,
  last_verified_at       timestamptz,
  verification_status    text NOT NULL DEFAULT 'needs_review',
  record_key             text,
  created_by             uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gbp_metric_reports_tenant_key UNIQUE (client_id, id),
  CONSTRAINT gbp_metric_reports_natural_key UNIQUE (client_id, gbp_profile_id, reporting_month),
  CONSTRAINT gbp_metric_reports_profile_fk FOREIGN KEY (client_id, gbp_profile_id)
    REFERENCES public.gbp_profiles (client_id, id) ON DELETE CASCADE,
  CONSTRAINT gbp_metric_reports_month CHECK (EXTRACT(DAY FROM reporting_month) = 1),
  CONSTRAINT gbp_metric_reports_non_negative CHECK (
    COALESCE(gbp_calls, 0) >= 0 AND COALESCE(gbp_direction_requests, 0) >= 0 AND COALESCE(gbp_website_clicks, 0) >= 0
    AND COALESCE(gbp_profile_views, 0) >= 0 AND COALESCE(gbp_searches, 0) >= 0 AND COALESCE(review_count, 0) >= 0),
  CONSTRAINT gbp_metric_reports_rating CHECK (average_rating IS NULL OR average_rating BETWEEN 0 AND 5),
  CONSTRAINT gbp_metric_reports_report_url CHECK (report_url IS NULL OR report_url ~ '^https?://[^\s]+$'),
  CONSTRAINT gbp_metric_reports_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS gbp_metric_reports_client_record_key
  ON public.gbp_metric_reports (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.gbp_metric_reports IS
  'Monthly Google Business Profile figures as reported: one row per profile per month (first day of the month). NULL means the figure was not reported, never zero.';

-- ---------------------------------------------------------------------------
-- 3. Google Ads: account, campaigns, daily figures
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ads_accounts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  customer_id         text NOT NULL,
  manager_customer_id text,
  account_name        text NOT NULL,
  currency_code       text NOT NULL DEFAULT 'USD',
  time_zone           text,
  access_state        text NOT NULL DEFAULT 'unknown',
  tool_id             uuid,
  notes               text,
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ads_accounts_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ads_accounts_natural_key UNIQUE (client_id, customer_id),
  CONSTRAINT ads_accounts_tool_fk FOREIGN KEY (client_id, tool_id)
    REFERENCES public.marketing_tools (client_id, id) ON DELETE SET NULL (tool_id),
  CONSTRAINT ads_accounts_customer_id CHECK (customer_id ~ '^[0-9]{10}$'),
  CONSTRAINT ads_accounts_manager_id CHECK (manager_customer_id IS NULL OR manager_customer_id ~ '^[0-9]{10}$'),
  CONSTRAINT ads_accounts_name CHECK (length(btrim(account_name)) BETWEEN 1 AND 200),
  CONSTRAINT ads_accounts_currency CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ads_accounts_notes CHECK (notes IS NULL OR length(notes) <= 2000),
  CONSTRAINT ads_accounts_access_state CHECK (access_state IN ('not_requested', 'requested', 'read_only', 'managed', 'unknown')),
  CONSTRAINT ads_accounts_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ads_accounts_client_record_key
  ON public.ads_accounts (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.ads_accounts IS
  'A Google Ads account a client has. Identifiers and the access state only: never a password, token or key.';
COMMENT ON COLUMN public.ads_accounts.customer_id IS 'The ten-digit Google Ads customer id, digits only (no dashes). Text, never a number.';
COMMENT ON COLUMN public.ads_accounts.access_state IS
  'What access Spearlance has been given, as recorded by a person. It grants nothing: no credential is stored and nothing here connects to the account.';

CREATE TABLE IF NOT EXISTS public.ads_campaigns (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id                  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  account_id                 uuid NOT NULL,
  google_ads_campaign_id     text NOT NULL,
  campaign_name              text NOT NULL,
  google_ads_campaign_type   text NOT NULL DEFAULT 'other',
  google_ads_campaign_status text NOT NULL DEFAULT 'unknown',
  campaign_daily_budget      numeric(18,6),
  budget_currency            text NOT NULL DEFAULT 'USD',
  campaign_bid_strategy      text,
  start_date                 date,
  end_date                   date,
  data_source                text,
  source_url                 text,
  first_discovered_on        date,
  last_verified_at           timestamptz,
  verification_status        text NOT NULL DEFAULT 'needs_review',
  record_key                 text,
  created_by                 uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ads_campaigns_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ads_campaigns_natural_key UNIQUE (client_id, account_id, google_ads_campaign_id),
  CONSTRAINT ads_campaigns_account_fk FOREIGN KEY (client_id, account_id)
    REFERENCES public.ads_accounts (client_id, id) ON DELETE CASCADE,
  CONSTRAINT ads_campaigns_provider_id CHECK (google_ads_campaign_id ~ '^[0-9]{1,20}$'),
  CONSTRAINT ads_campaigns_name CHECK (length(btrim(campaign_name)) BETWEEN 1 AND 300),
  CONSTRAINT ads_campaigns_type CHECK (google_ads_campaign_type IN
    ('search', 'performance_max', 'display', 'shopping', 'video', 'demand_gen', 'other')),
  CONSTRAINT ads_campaigns_status CHECK (google_ads_campaign_status IN ('enabled', 'paused', 'removed', 'unknown')),
  CONSTRAINT ads_campaigns_budget CHECK (campaign_daily_budget IS NULL OR campaign_daily_budget >= 0),
  CONSTRAINT ads_campaigns_currency CHECK (budget_currency ~ '^[A-Z]{3}$'),
  CONSTRAINT ads_campaigns_dates CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date),
  CONSTRAINT ads_campaigns_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ads_campaigns_client_record_key
  ON public.ads_campaigns (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.ads_campaigns IS
  'A campaign as observed in Google Ads: status, budget and bidding are what was seen, not settings this system controls.';
COMMENT ON COLUMN public.ads_campaigns.campaign_daily_budget IS 'Daily budget as observed, in budget_currency units (not micros). NULL = not observed.';

CREATE TABLE IF NOT EXISTS public.ads_campaign_pages (
  client_id   uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL,
  page_id     uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, page_id),
  CONSTRAINT ads_campaign_pages_campaign_fk FOREIGN KEY (client_id, campaign_id)
    REFERENCES public.ads_campaigns (client_id, id) ON DELETE CASCADE,
  CONSTRAINT ads_campaign_pages_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ads_campaign_pages_page ON public.ads_campaign_pages (client_id, page_id);

CREATE TABLE IF NOT EXISTS public.ads_metric_snapshots (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id              uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  account_id             uuid NOT NULL,
  campaign_id            uuid NOT NULL,
  snapshot_date          date NOT NULL,
  ads_impressions        bigint NOT NULL,
  ads_clicks             bigint NOT NULL,
  ads_spend              numeric(18,6) NOT NULL,
  ads_reporting_currency text NOT NULL DEFAULT 'USD',
  ads_conversions        numeric(18,6),
  ads_conversion_value   numeric(18,6),
  collector              text NOT NULL,
  reports                integer NOT NULL DEFAULT 1,
  report_url             text,
  data_source            text,
  source_url             text,
  first_discovered_on    date,
  last_verified_at       timestamptz,
  verification_status    text NOT NULL DEFAULT 'needs_review',
  record_key             text,
  created_by             uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ads_metric_snapshots_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ads_metric_snapshots_natural_key UNIQUE (client_id, campaign_id, snapshot_date),
  CONSTRAINT ads_metric_snapshots_account_fk FOREIGN KEY (client_id, account_id)
    REFERENCES public.ads_accounts (client_id, id) ON DELETE CASCADE,
  CONSTRAINT ads_metric_snapshots_campaign_fk FOREIGN KEY (client_id, campaign_id)
    REFERENCES public.ads_campaigns (client_id, id) ON DELETE CASCADE,
  CONSTRAINT ads_metric_snapshots_non_negative CHECK (ads_impressions >= 0 AND ads_clicks >= 0 AND ads_spend >= 0
    AND COALESCE(ads_conversions, 0) >= 0 AND COALESCE(ads_conversion_value, 0) >= 0),
  CONSTRAINT ads_metric_snapshots_currency CHECK (ads_reporting_currency ~ '^[A-Z]{3}$'),
  CONSTRAINT ads_metric_snapshots_collector CHECK (collector ~ '^[a-z0-9][a-z0-9_-]{2,79}$'),
  CONSTRAINT ads_metric_snapshots_report_url CHECK (report_url IS NULL OR report_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ads_metric_snapshots_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ads_metric_snapshots_client_record_key
  ON public.ads_metric_snapshots (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ads_metric_snapshots_client_date ON public.ads_metric_snapshots (client_id, snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_ads_metric_snapshots_account_date ON public.ads_metric_snapshots (client_id, account_id, snapshot_date DESC);
COMMENT ON TABLE public.ads_metric_snapshots IS
  'Daily figures per campaign as reported: one row per campaign per day. A second report for the same day replaces the first. Campaign grain only; never add these to an account-level total from another source.';
COMMENT ON COLUMN public.ads_metric_snapshots.ads_spend IS 'Cost for the day in ads_reporting_currency units (not micros).';

-- ---------------------------------------------------------------------------
-- 4. Google Ads: change proposals. A proposal is a request to a person. The
--    states move proposed -> approved | rejected | cancelled, and approved ->
--    applied | cancelled. "applied" records that a person made the change in
--    Google Ads themselves. Nothing here applies anything.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ads_change_proposals (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id               uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  account_id              uuid NOT NULL,
  record_key              text NOT NULL,
  ads_change_type         text NOT NULL,
  title                   text NOT NULL,
  rationale               text NOT NULL,
  ads_change_before       jsonb NOT NULL DEFAULT '{}'::jsonb,
  ads_change_after        jsonb NOT NULL,
  requires_spend_approval boolean NOT NULL DEFAULT true,
  state                   text NOT NULL DEFAULT 'proposed',
  proposed_by             uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  proposed_by_kind        text NOT NULL,
  decided_by              uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at              timestamptz,
  decision_note           text,
  spend_confirmed         boolean NOT NULL DEFAULT false,
  applied_recorded_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  applied_recorded_at     timestamptz,
  completion_date         date,
  evidence_notes          text,
  evidence_url            text,
  cancelled_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  cancelled_at            timestamptz,
  data_source             text,
  source_url              text,
  first_discovered_on     date,
  last_verified_at        timestamptz,
  verification_status     text NOT NULL DEFAULT 'needs_review',
  created_by              uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ads_change_proposals_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ads_change_proposals_record_key UNIQUE (client_id, record_key),
  CONSTRAINT ads_change_proposals_account_fk FOREIGN KEY (client_id, account_id)
    REFERENCES public.ads_accounts (client_id, id) ON DELETE CASCADE,
  CONSTRAINT ads_change_proposals_key_length CHECK (length(record_key) BETWEEN 8 AND 200 AND record_key = btrim(record_key)),
  CONSTRAINT ads_change_proposals_type CHECK (ads_change_type IN
    ('budget', 'bidding', 'status', 'keyword', 'negative_keyword', 'creative', 'targeting', 'landing_page', 'experiment', 'other')),
  CONSTRAINT ads_change_proposals_title CHECK (length(btrim(title)) BETWEEN 3 AND 200),
  CONSTRAINT ads_change_proposals_rationale CHECK (length(btrim(rationale)) BETWEEN 10 AND 4000),
  CONSTRAINT ads_change_proposals_before CHECK (jsonb_typeof(ads_change_before) = 'object' AND pg_column_size(ads_change_before) <= 4096),
  CONSTRAINT ads_change_proposals_after CHECK (jsonb_typeof(ads_change_after) = 'object' AND ads_change_after <> '{}'::jsonb
    AND pg_column_size(ads_change_after) <= 4096),
  CONSTRAINT ads_change_proposals_spend_flag CHECK (ads_change_type NOT IN ('budget', 'bidding') OR requires_spend_approval),
  CONSTRAINT ads_change_proposals_state CHECK (state IN ('proposed', 'approved', 'rejected', 'applied', 'cancelled')),
  CONSTRAINT ads_change_proposals_kind CHECK (proposed_by_kind IN ('admin', 'fmm', 'agent')),
  CONSTRAINT ads_change_proposals_decided CHECK (state NOT IN ('approved', 'rejected', 'applied') OR decided_at IS NOT NULL),
  CONSTRAINT ads_change_proposals_spend_confirmed CHECK (
    state NOT IN ('approved', 'applied') OR NOT requires_spend_approval OR spend_confirmed),
  CONSTRAINT ads_change_proposals_applied CHECK ((state = 'applied') = (applied_recorded_at IS NOT NULL)
    AND (state = 'applied') = (completion_date IS NOT NULL)),
  CONSTRAINT ads_change_proposals_evidence_url CHECK (evidence_url IS NULL OR evidence_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ads_change_proposals_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_ads_change_proposals_client_state ON public.ads_change_proposals (client_id, state, created_at DESC);
COMMENT ON TABLE public.ads_change_proposals IS
  'A proposed change to a Google Ads account and what a person decided. Only a person approves; "applied" records that a person made the change in Google Ads. Nothing here changes an account.';
COMMENT ON COLUMN public.ads_change_proposals.requires_spend_approval IS
  'True when the change can raise or start spend. The person approving must confirm the spend explicitly.';

CREATE TABLE IF NOT EXISTS public.ads_change_proposal_campaigns (
  client_id   uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  campaign_id uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, campaign_id),
  CONSTRAINT ads_change_proposal_campaigns_proposal_fk FOREIGN KEY (client_id, proposal_id)
    REFERENCES public.ads_change_proposals (client_id, id) ON DELETE CASCADE,
  CONSTRAINT ads_change_proposal_campaigns_campaign_fk FOREIGN KEY (client_id, campaign_id)
    REFERENCES public.ads_campaigns (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ads_change_proposal_campaigns_campaign ON public.ads_change_proposal_campaigns (client_id, campaign_id);

-- ---------------------------------------------------------------------------
-- 5. Triggers: updated_at on every table that has it; the audit trail on the
--    records a person decides or relies on (not on bulk measurements).
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gbp_profiles', 'gbp_posts', 'local_rank_runs', 'gbp_metric_reports',
    'ads_accounts', 'ads_campaigns', 'ads_metric_snapshots', 'ads_change_proposals'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['gbp_profiles', 'gbp_posts', 'ads_accounts', 'ads_campaigns', 'ads_change_proposals'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_audit ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER %1$s_audit AFTER INSERT OR UPDATE OR DELETE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Grants and row-level security: closed by default, read-only while the
--    client's module is active. No insert, update or delete policy exists.
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gbp_profiles', 'gbp_profile_service_areas', 'gbp_profile_pages', 'gbp_posts',
    'local_rank_runs', 'local_rank_grid_points', 'gbp_metric_reports'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Local SEO staff can read" ON public.%I', t);
    EXECUTE format($p$CREATE POLICY "Local SEO staff can read" ON public.%I FOR SELECT TO authenticated
      USING (client_id IN (SELECT public.fulfillment_module_client_ids('local_seo')))$p$, t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['ads_accounts', 'ads_campaigns', 'ads_campaign_pages', 'ads_metric_snapshots',
    'ads_change_proposals', 'ads_change_proposal_campaigns'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Google Ads staff can read" ON public.%I', t);
    EXECUTE format($p$CREATE POLICY "Google Ads staff can read" ON public.%I FOR SELECT TO authenticated
      USING (client_id IN (SELECT public.fulfillment_module_client_ids('google_ads')))$p$, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Typed writes: Local SEO. Narrow by design: one function per record type,
--    fixed fields, tenant and module checked inside. No generic update path.
-- ---------------------------------------------------------------------------

-- Creates or updates a profile record by its key. The same key again updates
-- the same row. _service_area_ids and _page_ids, when given, replace the
-- profile's links (the records must belong to the same client).
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_gbp_profile(
  _client_id uuid, _record_key text, _business_name text,
  _address_line1 text DEFAULT NULL, _address_line2 text DEFAULT NULL, _city text DEFAULT NULL,
  _region text DEFAULT NULL, _postal_code text DEFAULT NULL, _country text DEFAULT NULL,
  _phone text DEFAULT NULL, _website_url text DEFAULT NULL,
  _gbp_primary_category text DEFAULT NULL, _gbp_additional_categories text[] DEFAULT NULL,
  _hours_observed jsonb DEFAULT NULL, _google_place_id text DEFAULT NULL, _location_resource_id text DEFAULT NULL,
  _profile_url text DEFAULT NULL, _gbp_management_status text DEFAULT NULL,
  _maps_listing_id uuid DEFAULT NULL, _client_location_id uuid DEFAULT NULL, _management_account_id uuid DEFAULT NULL,
  _service_area_ids uuid[] DEFAULT NULL, _page_ids uuid[] DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  g public.gbp_profiles;
  v_key text := btrim(COALESCE(_record_key, ''));
  v_ver text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF length(v_key) NOT BETWEEN 8 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A profile needs a stable key of 8 to 200 characters.');
  END IF;
  IF _hours_observed IS NOT NULL AND (jsonb_typeof(_hours_observed) <> 'object' OR length(_hours_observed::text) > 3500) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Hours must be an object of at most 3,500 characters.');
  END IF;
  IF (_service_area_ids IS NOT NULL AND cardinality(_service_area_ids) > 50)
     OR (_page_ids IS NOT NULL AND cardinality(_page_ids) > 20) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A profile can be linked to at most 50 service areas and 20 pages.');
  END IF;

  BEGIN
    SELECT * INTO g FROM public.gbp_profiles WHERE client_id = _client_id AND record_key = v_key FOR UPDATE;
    IF g.id IS NULL THEN
      INSERT INTO public.gbp_profiles (client_id, record_key, business_name, address_line1, address_line2, city, region,
        postal_code, country, phone, website_url, gbp_primary_category, gbp_additional_categories, hours_observed,
        google_place_id, location_resource_id, profile_url, gbp_management_status, maps_listing_id, client_location_id,
        management_account_id, data_source, source_url, first_discovered_on, verification_status, last_verified_at, created_by)
      VALUES (_client_id, v_key, btrim(_business_name), _address_line1, _address_line2, _city, _region,
        _postal_code, COALESCE(_country, 'US'), _phone, _website_url, _gbp_primary_category,
        COALESCE(_gbp_additional_categories, '{}'), COALESCE(_hours_observed, '{}'::jsonb),
        NULLIF(btrim(_google_place_id), ''), NULLIF(btrim(_location_resource_id), ''), _profile_url,
        COALESCE(_gbp_management_status, 'unknown'), _maps_listing_id, _client_location_id,
        _management_account_id, _data_source, _source_url, CURRENT_DATE, COALESCE(v_ver, 'needs_review'),
        CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO g;
      v_created := true;
    ELSE
      UPDATE public.gbp_profiles SET
        business_name             = COALESCE(NULLIF(btrim(_business_name), ''), business_name),
        address_line1             = COALESCE(_address_line1, address_line1),
        address_line2             = COALESCE(_address_line2, address_line2),
        city                      = COALESCE(_city, city),
        region                    = COALESCE(_region, region),
        postal_code               = COALESCE(_postal_code, postal_code),
        country                   = COALESCE(_country, country),
        phone                     = COALESCE(_phone, phone),
        website_url               = COALESCE(_website_url, website_url),
        gbp_primary_category      = COALESCE(_gbp_primary_category, gbp_primary_category),
        gbp_additional_categories = COALESCE(_gbp_additional_categories, gbp_additional_categories),
        hours_observed            = COALESCE(_hours_observed, hours_observed),
        google_place_id           = COALESCE(NULLIF(btrim(_google_place_id), ''), google_place_id),
        location_resource_id      = COALESCE(NULLIF(btrim(_location_resource_id), ''), location_resource_id),
        profile_url               = COALESCE(_profile_url, profile_url),
        gbp_management_status     = COALESCE(_gbp_management_status, gbp_management_status),
        maps_listing_id           = COALESCE(_maps_listing_id, maps_listing_id),
        client_location_id        = COALESCE(_client_location_id, client_location_id),
        management_account_id     = COALESCE(_management_account_id, management_account_id),
        data_source               = COALESCE(_data_source, data_source),
        source_url                = COALESCE(_source_url, source_url),
        verification_status       = COALESCE(v_ver, verification_status),
        last_verified_at          = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = g.id
      RETURNING * INTO g;
    END IF;

    IF _service_area_ids IS NOT NULL THEN
      DELETE FROM public.gbp_profile_service_areas WHERE gbp_profile_id = g.id AND NOT (service_area_id = ANY (_service_area_ids));
      INSERT INTO public.gbp_profile_service_areas (client_id, gbp_profile_id, service_area_id)
      SELECT _client_id, g.id, s FROM unnest(_service_area_ids) AS s
      ON CONFLICT (gbp_profile_id, service_area_id) DO NOTHING;
    END IF;
    IF _page_ids IS NOT NULL THEN
      DELETE FROM public.gbp_profile_pages WHERE gbp_profile_id = g.id AND NOT (page_id = ANY (_page_ids));
      INSERT INTO public.gbp_profile_pages (client_id, gbp_profile_id, page_id)
      SELECT _client_id, g.id, p FROM unnest(_page_ids) AS p
      ON CONFLICT (gbp_profile_id, page_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A linked listing, location, account, service area or page was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The profile is not valid (name, addresses of pages, categories, hours and listing state are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'Another profile of this client already holds this place id or location id, or the profile was saved by someone else at the same moment.');
  END;

  RETURN jsonb_build_object('profile', to_jsonb(g), 'created', v_created,
    'service_area_ids', COALESCE((SELECT jsonb_agg(service_area_id) FROM public.gbp_profile_service_areas WHERE gbp_profile_id = g.id), '[]'::jsonb),
    'page_ids', COALESCE((SELECT jsonb_agg(page_id) FROM public.gbp_profile_pages WHERE gbp_profile_id = g.id), '[]'::jsonb));
END $$;

-- Creates or edits a post DRAFT by its key. Editing a post that is waiting
-- for review, or was rejected, puts it back to draft so that what a person
-- approves is exactly what they read. An approved or published post cannot be
-- edited. Sending the same content again changes nothing.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_gbp_post(
  _client_id uuid, _gbp_profile_id uuid, _record_key text, _gbp_post_content text,
  _post_type text DEFAULT NULL, _cta_type text DEFAULT NULL, _cta_url text DEFAULT NULL,
  _landing_page_id uuid DEFAULT NULL, _evidence_notes text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.gbp_posts;
  v_key text := btrim(COALESCE(_record_key, ''));
  v_content text := btrim(COALESCE(_gbp_post_content, ''));
  v_created boolean := false;
  v_changed boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  IF length(v_key) NOT BETWEEN 8 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A post needs a stable key of 8 to 200 characters.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gbp_profiles WHERE id = _gbp_profile_id AND client_id = _client_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The profile was not found for this client.');
  END IF;

  BEGIN
    SELECT * INTO p FROM public.gbp_posts WHERE client_id = _client_id AND record_key = v_key FOR UPDATE;
    IF p.id IS NULL THEN
      INSERT INTO public.gbp_posts (client_id, gbp_profile_id, record_key, post_type, gbp_post_content, cta_type, cta_url,
        landing_page_id, evidence_notes, data_source, source_url, first_discovered_on, created_by)
      VALUES (_client_id, _gbp_profile_id, v_key, COALESCE(_post_type, 'update'), v_content, _cta_type, _cta_url,
        _landing_page_id, left(_evidence_notes, 2000), _data_source, _source_url, CURRENT_DATE, auth.uid())
      RETURNING * INTO p;
      v_created := true;
      v_changed := true;
    ELSE
      IF p.gbp_profile_id <> _gbp_profile_id THEN
        PERFORM public.ff_fail('CONFLICT', 'This key belongs to a post on another profile.');
      END IF;
      v_changed := p.gbp_post_content IS DISTINCT FROM v_content
        OR p.post_type IS DISTINCT FROM COALESCE(_post_type, p.post_type)
        OR p.cta_type IS DISTINCT FROM COALESCE(_cta_type, p.cta_type)
        OR p.cta_url IS DISTINCT FROM COALESCE(_cta_url, p.cta_url)
        OR p.landing_page_id IS DISTINCT FROM COALESCE(_landing_page_id, p.landing_page_id);
      IF v_changed THEN
        IF p.state IN ('approved', 'published') THEN
          PERFORM public.ff_fail('CONFLICT', 'This post is ' || p.state || ' and can no longer be edited. Write a new post instead.');
        END IF;
        UPDATE public.gbp_posts SET
          gbp_post_content = v_content,
          post_type        = COALESCE(_post_type, post_type),
          cta_type         = COALESCE(_cta_type, cta_type),
          cta_url          = COALESCE(_cta_url, cta_url),
          landing_page_id  = COALESCE(_landing_page_id, landing_page_id),
          evidence_notes   = COALESCE(left(_evidence_notes, 2000), evidence_notes),
          data_source      = COALESCE(_data_source, data_source),
          source_url       = COALESCE(_source_url, source_url),
          state            = 'draft',
          submitted_by     = NULL,
          submitted_at     = NULL,
          decided_by       = NULL,
          decided_at       = NULL,
          decision_note    = NULL
        WHERE id = p.id
        RETURNING * INTO p;
      END IF;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The landing page was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The post is not valid (content of 1 to 1,500 characters, post type, button type and button address are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This post was saved by someone else at the same moment. Try again.');
  END;

  RETURN jsonb_build_object('post', to_jsonb(p), 'created', v_created, 'changed', v_changed);
END $$;

-- Moves a post between review states. Anyone working on the client can send a
-- draft for review or take it back. Only a person approves, rejects or
-- records that the post was published, and "published" needs the address of
-- the live post. This function never publishes anything.
CREATE OR REPLACE FUNCTION public.fulfillment_set_gbp_post_state(
  _client_id uuid, _post_id uuid, _state text, _note text DEFAULT NULL,
  _published_url text DEFAULT NULL, _published_date date DEFAULT NULL, _gbp_post_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.gbp_posts;
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
  v_date date := COALESCE(_published_date, CURRENT_DATE);
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  IF _state IS NULL OR _state NOT IN ('draft', 'ready_for_review', 'approved', 'published', 'rejected') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown post state.');
  END IF;
  IF _state IN ('approved', 'rejected', 'published') AND NOT v_person THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can approve or reject a post, or record that it was published.');
  END IF;

  SELECT * INTO p FROM public.gbp_posts WHERE id = _post_id AND client_id = _client_id FOR UPDATE;
  IF p.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The post was not found for this client.');
  END IF;
  IF p.state = _state THEN
    RETURN jsonb_build_object('post', to_jsonb(p), 'changed', false);
  END IF;

  IF NOT ((p.state = 'draft'            AND _state = 'ready_for_review')
       OR (p.state = 'ready_for_review' AND _state IN ('draft', 'approved', 'rejected'))
       OR (p.state = 'rejected'         AND _state = 'draft')
       OR (p.state = 'approved'         AND _state IN ('published', 'rejected', 'draft') AND v_person)) THEN
    PERFORM public.ff_fail('CONFLICT', 'A post that is ' || p.state || ' cannot be moved to ' || _state || '.');
  END IF;

  IF _state = 'published' THEN
    IF _published_url IS NULL OR _published_url !~ '^https?://[^\s]+$' OR length(_published_url) > 2000 THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Recording a post as published needs the full address of the live post.');
    END IF;
    IF v_date > CURRENT_DATE + 1 THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The published date cannot be in the future.');
    END IF;
  END IF;

  BEGIN
    UPDATE public.gbp_posts SET
      state                 = _state,
      submitted_by          = CASE WHEN _state = 'ready_for_review' THEN auth.uid() WHEN _state = 'draft' THEN NULL ELSE submitted_by END,
      submitted_at          = CASE WHEN _state = 'ready_for_review' THEN now()      WHEN _state = 'draft' THEN NULL ELSE submitted_at END,
      decided_by            = CASE WHEN _state IN ('approved', 'rejected') THEN auth.uid() WHEN _state IN ('draft', 'ready_for_review') THEN NULL ELSE decided_by END,
      decided_at            = CASE WHEN _state IN ('approved', 'rejected') THEN now()      WHEN _state IN ('draft', 'ready_for_review') THEN NULL ELSE decided_at END,
      decision_note         = CASE WHEN _state IN ('approved', 'rejected') THEN left(_note, 2000) WHEN _state IN ('draft', 'ready_for_review') THEN NULL ELSE decision_note END,
      published_url         = CASE WHEN _state = 'published' THEN _published_url END,
      published_date        = CASE WHEN _state = 'published' THEN v_date END,
      gbp_post_id           = CASE WHEN _state = 'published' THEN NULLIF(btrim(_gbp_post_id), '') ELSE gbp_post_id END,
      published_recorded_by = CASE WHEN _state = 'published' THEN auth.uid() END,
      published_recorded_at = CASE WHEN _state = 'published' THEN now() END,
      evidence_notes        = CASE WHEN _state = 'published' AND _note IS NOT NULL THEN left(_note, 2000) ELSE evidence_notes END
    WHERE id = p.id
    RETURNING * INTO p;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The post state change is not valid.');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'Another post of this client already holds this Google post id.');
  END;

  RETURN jsonb_build_object('post', to_jsonb(p), 'changed', true);
END $$;

-- Records one local rank grid a collector measured: the run and its points
-- together. Identity is keyword + date + grid key, so the same run again
-- replaces its points instead of adding a second run. _points is a list of
-- at most 225 objects {row, col, lat, lng, rank}; rank null (or left out)
-- means the business was not found at that point. This runs no search.
CREATE OR REPLACE FUNCTION public.fulfillment_record_local_rank_run(
  _client_id uuid, _snapshot_date date, _grid_rows integer, _grid_cols integer,
  _center_lat numeric, _center_lng numeric, _collector text, _points jsonb,
  _keyword_id uuid DEFAULT NULL, _keyword text DEFAULT NULL, _grid_key text DEFAULT NULL,
  _grid_spacing_m integer DEFAULT NULL, _gbp_profile_id uuid DEFAULT NULL, _geo_grid_run_id text DEFAULT NULL,
  _report_url text DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r public.local_rank_runs;
  v_ver text;
  v_keyword text := NULLIF(btrim(COALESCE(_keyword, '')), '');
  v_norm text;
  v_key text;
  v_n integer;
  v_found integer;
  v_avg numeric;
  v_best integer;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;

  IF _keyword_id IS NOT NULL THEN
    SELECT k.keyword INTO v_keyword FROM public.keywords k WHERE k.id = _keyword_id AND k.client_id = _client_id;
    IF v_keyword IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The keyword was not found for this client.');
    END IF;
  END IF;
  IF v_keyword IS NULL OR length(v_keyword) > 300 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A rank run needs a keyword: a keyword id, or the query text (at most 300 characters).');
  END IF;
  v_norm := lower(regexp_replace(btrim(v_keyword), '\s+', ' ', 'g'));

  IF _gbp_profile_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.gbp_profiles WHERE id = _gbp_profile_id AND client_id = _client_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The profile was not found for this client.');
  END IF;
  IF _snapshot_date IS NULL OR _snapshot_date > CURRENT_DATE + 1 OR _snapshot_date < DATE '2015-01-01' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The run date cannot be in the future.');
  END IF;
  IF _grid_rows IS NULL OR _grid_cols IS NULL OR _grid_rows NOT BETWEEN 1 AND 15 OR _grid_cols NOT BETWEEN 1 AND 15 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A grid is 1 to 15 rows by 1 to 15 columns.');
  END IF;
  IF _center_lat IS NULL OR _center_lng IS NULL OR _center_lat NOT BETWEEN -90 AND 90 OR _center_lng NOT BETWEEN -180 AND 180 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The grid centre must be a real latitude and longitude.');
  END IF;

  IF _points IS NULL OR jsonb_typeof(_points) <> 'array' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'points must be a list.');
  END IF;
  v_n := jsonb_array_length(_points);
  IF v_n < 1 OR v_n > 225 OR v_n > _grid_rows * _grid_cols THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A run holds 1 to 225 points and never more than the grid has positions.');
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(_points) AS e
     WHERE CASE
       WHEN jsonb_typeof(e) <> 'object' THEN true
       WHEN EXISTS (SELECT 1 FROM jsonb_object_keys(e) AS k WHERE k NOT IN ('row', 'col', 'lat', 'lng', 'rank')) THEN true
       WHEN jsonb_typeof(e->'row') IS DISTINCT FROM 'number' OR jsonb_typeof(e->'col') IS DISTINCT FROM 'number'
         OR jsonb_typeof(e->'lat') IS DISTINCT FROM 'number' OR jsonb_typeof(e->'lng') IS DISTINCT FROM 'number' THEN true
       WHEN COALESCE(jsonb_typeof(e->'rank'), 'null') NOT IN ('number', 'null') THEN true
       WHEN (e->>'row')::numeric <> trunc((e->>'row')::numeric) OR (e->>'row')::numeric NOT BETWEEN 0 AND _grid_rows - 1 THEN true
       WHEN (e->>'col')::numeric <> trunc((e->>'col')::numeric) OR (e->>'col')::numeric NOT BETWEEN 0 AND _grid_cols - 1 THEN true
       WHEN (e->>'lat')::numeric NOT BETWEEN -90 AND 90 OR (e->>'lng')::numeric NOT BETWEEN -180 AND 180 THEN true
       WHEN jsonb_typeof(e->'rank') = 'number'
         AND ((e->>'rank')::numeric <> trunc((e->>'rank')::numeric) OR (e->>'rank')::numeric NOT BETWEEN 1 AND 100) THEN true
       ELSE false END) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Each point is {row, col, lat, lng, rank}: row and col are whole numbers inside the grid (from 0), rank is 1 to 100 or null for not found.');
  END IF;
  IF (SELECT count(*) FROM (SELECT DISTINCT (e->>'row')::numeric, (e->>'col')::numeric FROM jsonb_array_elements(_points) AS e) AS d) <> v_n THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Two points share the same row and column.');
  END IF;

  v_key := COALESCE(NULLIF(btrim(_grid_key), ''),
    format('%sx%s@%s,%s/%s', _grid_rows, _grid_cols, round(_center_lat, 5), round(_center_lng, 5), COALESCE(_grid_spacing_m::text, 'na')));

  SELECT count(*), count(*) FILTER (WHERE jsonb_typeof(e->'rank') = 'number'),
         round(avg((e->>'rank')::numeric) FILTER (WHERE jsonb_typeof(e->'rank') = 'number'), 2),
         min((e->>'rank')::numeric::integer) FILTER (WHERE jsonb_typeof(e->'rank') = 'number')
    INTO v_n, v_found, v_avg, v_best
    FROM jsonb_array_elements(_points) AS e;

  BEGIN
    SELECT * INTO r FROM public.local_rank_runs
     WHERE client_id = _client_id AND keyword_normalized = v_norm AND snapshot_date = _snapshot_date AND grid_key = v_key
     FOR UPDATE;
    IF r.id IS NULL THEN
      INSERT INTO public.local_rank_runs (client_id, keyword, keyword_id, gbp_profile_id, snapshot_date, grid_key, grid_rows, grid_cols,
        grid_spacing_m, center_lat, center_lng, geo_grid_run_id, collector, points_recorded, points_found, average_position,
        best_position, report_url, data_source, source_url, first_discovered_on, verification_status, last_verified_at, created_by)
      VALUES (_client_id, v_keyword, _keyword_id, _gbp_profile_id, _snapshot_date, v_key, _grid_rows, _grid_cols,
        _grid_spacing_m, _center_lat, _center_lng, _geo_grid_run_id, _collector, v_n, v_found, v_avg,
        v_best, _report_url, _data_source, _source_url, CURRENT_DATE, COALESCE(v_ver, 'needs_review'),
        CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO r;
      v_created := true;
    ELSE
      DELETE FROM public.local_rank_grid_points WHERE run_id = r.id;
      UPDATE public.local_rank_runs SET
        keyword_id          = COALESCE(_keyword_id, keyword_id),
        gbp_profile_id      = COALESCE(_gbp_profile_id, gbp_profile_id),
        grid_rows           = _grid_rows,
        grid_cols           = _grid_cols,
        grid_spacing_m      = COALESCE(_grid_spacing_m, grid_spacing_m),
        center_lat          = _center_lat,
        center_lng          = _center_lng,
        geo_grid_run_id     = COALESCE(_geo_grid_run_id, geo_grid_run_id),
        collector           = _collector,
        points_recorded     = v_n,
        points_found        = v_found,
        average_position    = v_avg,
        best_position       = v_best,
        report_url          = COALESCE(_report_url, report_url),
        data_source         = COALESCE(_data_source, data_source),
        source_url          = COALESCE(_source_url, source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = r.id
      RETURNING * INTO r;
    END IF;

    INSERT INTO public.local_rank_grid_points (client_id, run_id, row_index, col_index, lat, lng, maps_position)
    SELECT _client_id, r.id, (e->>'row')::numeric::integer, (e->>'col')::numeric::integer,
           (e->>'lat')::numeric, (e->>'lng')::numeric,
           CASE WHEN jsonb_typeof(e->'rank') = 'number' THEN (e->>'rank')::numeric::integer END
      FROM jsonb_array_elements(_points) AS e;
  EXCEPTION
    WHEN check_violation OR not_null_violation OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The rank run is not valid (collector, grid key, grid size, spacing and report address are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This run was saved by someone else at the same moment. Try again.');
  END;

  RETURN jsonb_build_object('run', to_jsonb(r), 'created', v_created, 'points_recorded', v_n, 'points_found', v_found);
END $$;

-- Records a profile's figures for one month (first day of the month). A
-- second report for the same month updates the same row: a figure that is
-- sent replaces the earlier one, a figure that is left out is kept.
CREATE OR REPLACE FUNCTION public.fulfillment_record_gbp_metrics(
  _client_id uuid, _gbp_profile_id uuid, _reporting_month date,
  _gbp_calls integer DEFAULT NULL, _gbp_direction_requests integer DEFAULT NULL, _gbp_website_clicks integer DEFAULT NULL,
  _gbp_profile_views integer DEFAULT NULL, _gbp_searches integer DEFAULT NULL,
  _review_count integer DEFAULT NULL, _average_rating numeric DEFAULT NULL,
  _report_url text DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  m public.gbp_metric_reports;
  v_ver text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'local_seo');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF _reporting_month IS NULL OR EXTRACT(DAY FROM _reporting_month) <> 1 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The reporting month must be the first day of a month, for example 2026-11-01.');
  END IF;
  IF _reporting_month > CURRENT_DATE OR _reporting_month < DATE '2015-01-01' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The reporting month cannot be in the future.');
  END IF;
  IF COALESCE(_gbp_calls, _gbp_direction_requests, _gbp_website_clicks, _gbp_profile_views, _gbp_searches, _review_count) IS NULL
     AND _average_rating IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Send at least one figure.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gbp_profiles WHERE id = _gbp_profile_id AND client_id = _client_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The profile was not found for this client.');
  END IF;

  BEGIN
    SELECT * INTO m FROM public.gbp_metric_reports
     WHERE client_id = _client_id AND gbp_profile_id = _gbp_profile_id AND reporting_month = _reporting_month
     FOR UPDATE;
    IF m.id IS NULL THEN
      INSERT INTO public.gbp_metric_reports (client_id, gbp_profile_id, reporting_month, gbp_calls, gbp_direction_requests,
        gbp_website_clicks, gbp_profile_views, gbp_searches, review_count, average_rating, report_url, data_source, source_url,
        first_discovered_on, verification_status, last_verified_at, created_by)
      VALUES (_client_id, _gbp_profile_id, _reporting_month, _gbp_calls, _gbp_direction_requests,
        _gbp_website_clicks, _gbp_profile_views, _gbp_searches, _review_count, _average_rating, _report_url, _data_source, _source_url,
        CURRENT_DATE, COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO m;
      v_created := true;
    ELSE
      UPDATE public.gbp_metric_reports SET
        gbp_calls              = COALESCE(_gbp_calls, gbp_calls),
        gbp_direction_requests = COALESCE(_gbp_direction_requests, gbp_direction_requests),
        gbp_website_clicks     = COALESCE(_gbp_website_clicks, gbp_website_clicks),
        gbp_profile_views      = COALESCE(_gbp_profile_views, gbp_profile_views),
        gbp_searches           = COALESCE(_gbp_searches, gbp_searches),
        review_count           = COALESCE(_review_count, review_count),
        average_rating         = COALESCE(_average_rating, average_rating),
        report_url             = COALESCE(_report_url, report_url),
        data_source            = COALESCE(_data_source, data_source),
        source_url             = COALESCE(_source_url, source_url),
        verification_status    = COALESCE(v_ver, verification_status),
        last_verified_at       = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = m.id
      RETURNING * INTO m;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The figures are not valid (no negative numbers; a rating is 0 to 5).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This month was saved by someone else at the same moment. Try again.');
  END;

  RETURN jsonb_build_object('report', to_jsonb(m), 'created', v_created);
END $$;

-- ---------------------------------------------------------------------------
-- 8. Typed writes: Google Ads
-- ---------------------------------------------------------------------------

-- Creates or updates an account record by its customer id. Dashes and spaces
-- are removed; what is stored is ten digits. An agent can record that access
-- was not requested, was requested or is unknown; only a person records that
-- access was given (read_only or managed). No credential is stored.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_ads_account(
  _client_id uuid, _customer_id text, _account_name text,
  _access_state text DEFAULT NULL, _currency_code text DEFAULT NULL, _time_zone text DEFAULT NULL,
  _manager_customer_id text DEFAULT NULL, _tool_id uuid DEFAULT NULL, _notes text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  a public.ads_accounts;
  v_cid text := regexp_replace(COALESCE(_customer_id, ''), '[\s-]', '', 'g');
  v_mgr text := NULLIF(regexp_replace(COALESCE(_manager_customer_id, ''), '[\s-]', '', 'g'), '');
  v_ver text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'google_ads');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF v_cid !~ '^[0-9]{10}$' OR (v_mgr IS NOT NULL AND v_mgr !~ '^[0-9]{10}$') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A Google Ads customer id is ten digits, for example 123-456-7890.');
  END IF;
  IF _access_state IN ('read_only', 'managed') AND COALESCE(public.fulfillment_caller_kind(), '') NOT IN ('admin', 'fmm') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can record that access to an account was given.');
  END IF;

  BEGIN
    SELECT * INTO a FROM public.ads_accounts WHERE client_id = _client_id AND customer_id = v_cid FOR UPDATE;
    IF a.id IS NULL THEN
      INSERT INTO public.ads_accounts (client_id, customer_id, manager_customer_id, account_name, currency_code, time_zone,
        access_state, tool_id, notes, data_source, source_url, first_discovered_on, verification_status, last_verified_at, created_by)
      VALUES (_client_id, v_cid, v_mgr, btrim(_account_name), COALESCE(_currency_code, 'USD'), _time_zone,
        COALESCE(_access_state, 'unknown'), _tool_id, _notes, _data_source, _source_url, CURRENT_DATE,
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO a;
      v_created := true;
    ELSE
      UPDATE public.ads_accounts SET
        manager_customer_id = COALESCE(v_mgr, manager_customer_id),
        account_name        = COALESCE(NULLIF(btrim(_account_name), ''), account_name),
        currency_code       = COALESCE(_currency_code, currency_code),
        time_zone           = COALESCE(_time_zone, time_zone),
        access_state        = COALESCE(_access_state, access_state),
        tool_id             = COALESCE(_tool_id, tool_id),
        notes               = COALESCE(_notes, notes),
        data_source         = COALESCE(_data_source, data_source),
        source_url          = COALESCE(_source_url, source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = a.id
      RETURNING * INTO a;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The tool record was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The account is not valid (name, currency, notes length and access state are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This account was saved by someone else at the same moment. Try again.');
  END;

  RETURN jsonb_build_object('account', to_jsonb(a), 'created', v_created);
END $$;

-- Creates or updates a campaign as observed. Identity is the account plus
-- the provider's campaign id. _landing_page_ids, when given, replaces the
-- campaign's landing pages (pages of the same client). Changes nothing in
-- Google Ads.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_ads_campaign(
  _client_id uuid, _account_id uuid, _google_ads_campaign_id text, _campaign_name text,
  _google_ads_campaign_type text DEFAULT NULL, _google_ads_campaign_status text DEFAULT NULL,
  _campaign_daily_budget numeric DEFAULT NULL, _budget_currency text DEFAULT NULL,
  _campaign_bid_strategy text DEFAULT NULL, _start_date date DEFAULT NULL, _end_date date DEFAULT NULL,
  _landing_page_ids uuid[] DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  c public.ads_campaigns;
  a public.ads_accounts;
  v_pid text := btrim(COALESCE(_google_ads_campaign_id, ''));
  v_ver text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'google_ads');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  SELECT * INTO a FROM public.ads_accounts WHERE id = _account_id AND client_id = _client_id;
  IF a.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The account was not found for this client.');
  END IF;
  IF _landing_page_ids IS NOT NULL AND cardinality(_landing_page_ids) > 50 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A campaign can have at most 50 landing pages.');
  END IF;

  BEGIN
    SELECT * INTO c FROM public.ads_campaigns
     WHERE client_id = _client_id AND account_id = _account_id AND google_ads_campaign_id = v_pid
     FOR UPDATE;
    IF c.id IS NULL THEN
      INSERT INTO public.ads_campaigns (client_id, account_id, google_ads_campaign_id, campaign_name, google_ads_campaign_type,
        google_ads_campaign_status, campaign_daily_budget, budget_currency, campaign_bid_strategy, start_date, end_date,
        data_source, source_url, first_discovered_on, verification_status, last_verified_at, created_by)
      VALUES (_client_id, _account_id, v_pid, btrim(_campaign_name), COALESCE(_google_ads_campaign_type, 'other'),
        COALESCE(_google_ads_campaign_status, 'unknown'), _campaign_daily_budget, COALESCE(_budget_currency, a.currency_code),
        _campaign_bid_strategy, _start_date, _end_date,
        _data_source, _source_url, CURRENT_DATE, COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO c;
      v_created := true;
    ELSE
      UPDATE public.ads_campaigns SET
        campaign_name              = COALESCE(NULLIF(btrim(_campaign_name), ''), campaign_name),
        google_ads_campaign_type   = COALESCE(_google_ads_campaign_type, google_ads_campaign_type),
        google_ads_campaign_status = COALESCE(_google_ads_campaign_status, google_ads_campaign_status),
        campaign_daily_budget      = COALESCE(_campaign_daily_budget, campaign_daily_budget),
        budget_currency            = COALESCE(_budget_currency, budget_currency),
        campaign_bid_strategy      = COALESCE(_campaign_bid_strategy, campaign_bid_strategy),
        start_date                 = COALESCE(_start_date, start_date),
        end_date                   = COALESCE(_end_date, end_date),
        data_source                = COALESCE(_data_source, data_source),
        source_url                 = COALESCE(_source_url, source_url),
        verification_status        = COALESCE(v_ver, verification_status),
        last_verified_at           = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = c.id
      RETURNING * INTO c;
    END IF;

    IF _landing_page_ids IS NOT NULL THEN
      DELETE FROM public.ads_campaign_pages WHERE campaign_id = c.id AND NOT (page_id = ANY (_landing_page_ids));
      INSERT INTO public.ads_campaign_pages (client_id, campaign_id, page_id)
      SELECT _client_id, c.id, p FROM unnest(_landing_page_ids) AS p
      ON CONFLICT (campaign_id, page_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A landing page was not found for this client.');
    WHEN check_violation OR not_null_violation OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The campaign is not valid (campaign id of digits, name, type, status, budget, currency and dates are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This campaign was saved by someone else at the same moment. Try again.');
  END;

  RETURN jsonb_build_object('campaign', to_jsonb(c), 'created', v_created,
    'landing_page_ids', COALESCE((SELECT jsonb_agg(page_id) FROM public.ads_campaign_pages WHERE campaign_id = c.id), '[]'::jsonb));
END $$;

-- Records one day's figures for up to 200 campaigns of one account. _rows is
-- a list of {campaign_id, impressions, clicks, cost, conversions,
-- conversion_value}; campaign_id is the id of the campaign record here. A
-- second report for the same campaign and day REPLACES the first.
CREATE OR REPLACE FUNCTION public.fulfillment_record_ads_metrics(
  _client_id uuid, _account_id uuid, _snapshot_date date, _collector text, _rows jsonb,
  _currency text DEFAULT NULL, _report_url text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  a public.ads_accounts;
  v_ver text;
  v_n integer;
  v_known integer;
  v_existing integer;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'google_ads');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  SELECT * INTO a FROM public.ads_accounts WHERE id = _account_id AND client_id = _client_id;
  IF a.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The account was not found for this client.');
  END IF;
  IF _snapshot_date IS NULL OR _snapshot_date > CURRENT_DATE + 1 OR _snapshot_date < DATE '2015-01-01' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The date cannot be in the future.');
  END IF;
  IF _rows IS NULL OR jsonb_typeof(_rows) <> 'array' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'rows must be a list.');
  END IF;
  v_n := jsonb_array_length(_rows);
  IF v_n < 1 OR v_n > 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Send 1 to 200 campaign rows for a day.');
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(_rows) AS e
     WHERE CASE
       WHEN jsonb_typeof(e) <> 'object' THEN true
       WHEN EXISTS (SELECT 1 FROM jsonb_object_keys(e) AS k
                     WHERE k NOT IN ('campaign_id', 'impressions', 'clicks', 'cost', 'conversions', 'conversion_value')) THEN true
       WHEN jsonb_typeof(e->'campaign_id') IS DISTINCT FROM 'string'
         OR (e->>'campaign_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN true
       WHEN jsonb_typeof(e->'impressions') IS DISTINCT FROM 'number' OR jsonb_typeof(e->'clicks') IS DISTINCT FROM 'number'
         OR jsonb_typeof(e->'cost') IS DISTINCT FROM 'number' THEN true
       WHEN COALESCE(jsonb_typeof(e->'conversions'), 'null') NOT IN ('number', 'null')
         OR COALESCE(jsonb_typeof(e->'conversion_value'), 'null') NOT IN ('number', 'null') THEN true
       WHEN (e->>'impressions')::numeric <> trunc((e->>'impressions')::numeric) OR (e->>'impressions')::numeric NOT BETWEEN 0 AND 1e12 THEN true
       WHEN (e->>'clicks')::numeric <> trunc((e->>'clicks')::numeric) OR (e->>'clicks')::numeric NOT BETWEEN 0 AND 1e12 THEN true
       WHEN (e->>'cost')::numeric NOT BETWEEN 0 AND 1e10 THEN true
       WHEN jsonb_typeof(e->'conversions') = 'number' AND (e->>'conversions')::numeric NOT BETWEEN 0 AND 1e10 THEN true
       WHEN jsonb_typeof(e->'conversion_value') = 'number' AND (e->>'conversion_value')::numeric NOT BETWEEN 0 AND 1e10 THEN true
       ELSE false END) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Each row is {campaign_id, impressions, clicks, cost, conversions, conversion_value}: whole, non-negative impressions and clicks, a non-negative cost.');
  END IF;
  IF (SELECT count(DISTINCT lower(e->>'campaign_id')) FROM jsonb_array_elements(_rows) AS e) <> v_n THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A campaign appears twice in the rows.');
  END IF;
  SELECT count(*) INTO v_known FROM public.ads_campaigns c
   WHERE c.client_id = _client_id AND c.account_id = _account_id
     AND c.id IN (SELECT (e->>'campaign_id')::uuid FROM jsonb_array_elements(_rows) AS e);
  IF v_known <> v_n THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A campaign was not found in this account for this client.');
  END IF;

  SELECT count(*) INTO v_existing FROM public.ads_metric_snapshots s
   WHERE s.client_id = _client_id AND s.snapshot_date = _snapshot_date
     AND s.campaign_id IN (SELECT (e->>'campaign_id')::uuid FROM jsonb_array_elements(_rows) AS e);

  BEGIN
    INSERT INTO public.ads_metric_snapshots AS s (client_id, account_id, campaign_id, snapshot_date, ads_impressions, ads_clicks,
      ads_spend, ads_reporting_currency, ads_conversions, ads_conversion_value, collector, report_url, data_source, source_url,
      first_discovered_on, verification_status, last_verified_at, created_by)
    SELECT _client_id, _account_id, (e->>'campaign_id')::uuid, _snapshot_date,
           (e->>'impressions')::numeric::bigint, (e->>'clicks')::numeric::bigint, (e->>'cost')::numeric,
           COALESCE(_currency, a.currency_code),
           CASE WHEN jsonb_typeof(e->'conversions') = 'number' THEN (e->>'conversions')::numeric END,
           CASE WHEN jsonb_typeof(e->'conversion_value') = 'number' THEN (e->>'conversion_value')::numeric END,
           _collector, _report_url, _data_source, _source_url, CURRENT_DATE, COALESCE(v_ver, 'needs_review'),
           CASE WHEN v_ver = 'verified' THEN now() END, auth.uid()
      FROM jsonb_array_elements(_rows) AS e
    ON CONFLICT (client_id, campaign_id, snapshot_date) DO UPDATE SET
      account_id             = EXCLUDED.account_id,
      ads_impressions        = EXCLUDED.ads_impressions,
      ads_clicks             = EXCLUDED.ads_clicks,
      ads_spend              = EXCLUDED.ads_spend,
      ads_reporting_currency = EXCLUDED.ads_reporting_currency,
      ads_conversions        = EXCLUDED.ads_conversions,
      ads_conversion_value   = EXCLUDED.ads_conversion_value,
      collector              = EXCLUDED.collector,
      report_url             = COALESCE(EXCLUDED.report_url, s.report_url),
      data_source            = COALESCE(EXCLUDED.data_source, s.data_source),
      source_url             = COALESCE(EXCLUDED.source_url, s.source_url),
      verification_status    = EXCLUDED.verification_status,
      last_verified_at       = EXCLUDED.last_verified_at,
      reports                = s.reports + 1;
  EXCEPTION
    WHEN check_violation OR not_null_violation OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The figures are not valid (collector, currency and report address are checked).');
  END;

  RETURN jsonb_build_object('snapshot_date', _snapshot_date, 'account_id', _account_id, 'rows_recorded', v_n,
    'created', v_n - v_existing, 'replaced', v_existing);
END $$;

-- Proposes a change for a person to decide. The same key again returns the
-- proposal that already exists and changes nothing. A change that can raise
-- or start spend is flagged; the caller can add the flag but never remove it.
-- This changes nothing in Google Ads.
CREATE OR REPLACE FUNCTION public.fulfillment_propose_ads_change(
  _client_id uuid, _account_id uuid, _record_key text, _ads_change_type text, _title text, _rationale text,
  _ads_change_after jsonb, _ads_change_before jsonb DEFAULT NULL, _campaign_ids uuid[] DEFAULT NULL,
  _affects_spend boolean DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.ads_change_proposals;
  v_key text := btrim(COALESCE(_record_key, ''));
  v_kind text := public.fulfillment_caller_kind();
  v_spend boolean;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'google_ads');
  IF length(v_key) NOT BETWEEN 8 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A proposal needs a stable key of 8 to 200 characters.');
  END IF;

  SELECT * INTO p FROM public.ads_change_proposals WHERE client_id = _client_id AND record_key = v_key;
  IF p.id IS NOT NULL THEN
    RETURN jsonb_build_object('proposal', to_jsonb(p), 'created', false,
      'campaign_ids', COALESCE((SELECT jsonb_agg(campaign_id) FROM public.ads_change_proposal_campaigns WHERE proposal_id = p.id), '[]'::jsonb));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.ads_accounts WHERE id = _account_id AND client_id = _client_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The account was not found for this client.');
  END IF;
  IF _ads_change_after IS NULL OR jsonb_typeof(_ads_change_after) <> 'object' OR _ads_change_after = '{}'::jsonb
     OR length(_ads_change_after::text) > 3500
     OR (_ads_change_before IS NOT NULL AND (jsonb_typeof(_ads_change_before) <> 'object' OR length(_ads_change_before::text) > 3500)) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Before and after must be objects of at most 3,500 characters, and after cannot be empty.');
  END IF;
  IF _campaign_ids IS NOT NULL THEN
    IF cardinality(_campaign_ids) > 20 THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A proposal can name at most 20 campaigns.');
    END IF;
    IF (SELECT count(*) FROM public.ads_campaigns c
         WHERE c.client_id = _client_id AND c.account_id = _account_id AND c.id = ANY (_campaign_ids))
       <> (SELECT count(DISTINCT x) FROM unnest(_campaign_ids) AS x) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A campaign was not found in this account for this client.');
    END IF;
  END IF;

  -- Spend: budget and bidding always; anything that can start or widen
  -- delivery; and anything unclassified. Only clearly spend-neutral types are
  -- left unflagged, and the caller can still flag those.
  v_spend := COALESCE(_affects_spend, false)
    OR _ads_change_type IS NULL
    OR _ads_change_type NOT IN ('negative_keyword', 'creative', 'landing_page', 'status')
    OR (_ads_change_type = 'status' AND lower(COALESCE(_ads_change_after->>'status', '')) <> 'paused');

  BEGIN
    INSERT INTO public.ads_change_proposals (client_id, account_id, record_key, ads_change_type, title, rationale,
      ads_change_before, ads_change_after, requires_spend_approval, proposed_by, proposed_by_kind,
      data_source, source_url, first_discovered_on, created_by)
    VALUES (_client_id, _account_id, v_key, _ads_change_type, btrim(_title), btrim(_rationale),
      COALESCE(_ads_change_before, '{}'::jsonb), _ads_change_after, v_spend, auth.uid(), v_kind,
      _data_source, _source_url, CURRENT_DATE, auth.uid())
    RETURNING * INTO p;
    v_created := true;
    IF _campaign_ids IS NOT NULL THEN
      INSERT INTO public.ads_change_proposal_campaigns (client_id, proposal_id, campaign_id)
      SELECT DISTINCT _client_id, p.id, x FROM unnest(_campaign_ids) AS x;
    END IF;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT * INTO p FROM public.ads_change_proposals WHERE client_id = _client_id AND record_key = v_key;
      v_created := false;
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A campaign was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The proposal is not valid (change type, a title of 3 to 200 characters and a rationale of 10 to 4,000 characters are checked).');
  END;

  RETURN jsonb_build_object('proposal', to_jsonb(p), 'created', v_created,
    'campaign_ids', COALESCE((SELECT jsonb_agg(campaign_id) FROM public.ads_change_proposal_campaigns WHERE proposal_id = p.id), '[]'::jsonb));
END $$;

-- Withdraws a proposal. An agent can withdraw only its own proposal, and only
-- before a person decided it. A person can also cancel an approved proposal
-- that was not applied.
CREATE OR REPLACE FUNCTION public.fulfillment_cancel_ads_change(_client_id uuid, _proposal_id uuid, _note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.ads_change_proposals;
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
BEGIN
  PERFORM public.ff_require_module(_client_id, 'google_ads');
  SELECT * INTO p FROM public.ads_change_proposals WHERE id = _proposal_id AND client_id = _client_id FOR UPDATE;
  IF p.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The proposal was not found for this client.');
  END IF;
  IF NOT v_person AND p.proposed_by IS DISTINCT FROM auth.uid() THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You can withdraw only a proposal you made.');
  END IF;
  IF p.state = 'cancelled' THEN
    RETURN jsonb_build_object('proposal', to_jsonb(p), 'changed', false);
  END IF;
  IF NOT (p.state = 'proposed' OR (p.state = 'approved' AND v_person)) THEN
    PERFORM public.ff_fail('CONFLICT', 'A proposal that is ' || p.state || ' cannot be cancelled.');
  END IF;
  UPDATE public.ads_change_proposals
     SET state = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(),
         decision_note = COALESCE(left(_note, 2000), decision_note)
   WHERE id = p.id
   RETURNING * INTO p;
  RETURN jsonb_build_object('proposal', to_jsonb(p), 'changed', true);
END $$;

-- A person approves or rejects a proposal. Never an agent, and never the
-- account that made the proposal. Approving a change flagged for spend needs
-- _confirm_spend = true. Approving changes nothing in Google Ads.
CREATE OR REPLACE FUNCTION public.fulfillment_decide_ads_change(
  _client_id uuid, _proposal_id uuid, _approve boolean, _note text DEFAULT NULL, _confirm_spend boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.ads_change_proposals;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'google_ads');
  IF COALESCE(public.fulfillment_caller_kind(), '') NOT IN ('admin', 'fmm') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can approve or reject an ads change.');
  END IF;
  IF _approve IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Say whether the change is approved or rejected.');
  END IF;
  SELECT * INTO p FROM public.ads_change_proposals WHERE id = _proposal_id AND client_id = _client_id FOR UPDATE;
  IF p.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The proposal was not found for this client.');
  END IF;
  IF (p.state = 'approved' AND _approve) OR (p.state = 'rejected' AND NOT _approve) THEN
    RETURN jsonb_build_object('proposal', to_jsonb(p), 'changed', false);
  END IF;
  IF p.state <> 'proposed' THEN
    PERFORM public.ff_fail('CONFLICT', 'This proposal is ' || p.state || ' and can no longer be decided.');
  END IF;
  IF _approve AND p.proposed_by = auth.uid() THEN
    PERFORM public.ff_fail('CONFLICT', 'You cannot approve your own proposal.');
  END IF;
  IF _approve AND p.requires_spend_approval AND NOT COALESCE(_confirm_spend, false) THEN
    PERFORM public.ff_fail('APPROVAL_REQUIRED', 'This change can raise or start spend. Approve it with the spend confirmed.');
  END IF;
  UPDATE public.ads_change_proposals
     SET state = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(), decided_at = now(), decision_note = left(_note, 2000),
         spend_confirmed = (_approve AND p.requires_spend_approval)
   WHERE id = p.id
   RETURNING * INTO p;
  RETURN jsonb_build_object('proposal', to_jsonb(p), 'changed', true);
END $$;

-- A person records that an APPROVED change was made in Google Ads, when, and
-- what shows it. This is a receipt: the function applies nothing.
CREATE OR REPLACE FUNCTION public.fulfillment_record_ads_change_applied(
  _client_id uuid, _proposal_id uuid, _completion_date date, _evidence_notes text, _evidence_url text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.ads_change_proposals;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'google_ads');
  IF COALESCE(public.fulfillment_caller_kind(), '') NOT IN ('admin', 'fmm') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can record that an ads change was applied.');
  END IF;
  SELECT * INTO p FROM public.ads_change_proposals WHERE id = _proposal_id AND client_id = _client_id FOR UPDATE;
  IF p.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The proposal was not found for this client.');
  END IF;
  IF p.state = 'applied' THEN
    RETURN jsonb_build_object('proposal', to_jsonb(p), 'changed', false);
  END IF;
  IF p.state <> 'approved' THEN
    PERFORM public.ff_fail('CONFLICT', 'Only an approved change can be recorded as applied. This one is ' || p.state || '.');
  END IF;
  IF _completion_date IS NULL OR _completion_date > CURRENT_DATE + 1 OR _completion_date < (p.decided_at AT TIME ZONE 'UTC')::date - 1 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The completion date must be on or after the approval and not in the future.');
  END IF;
  IF length(btrim(COALESCE(_evidence_notes, ''))) NOT BETWEEN 10 AND 4000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Say what was changed and what shows it (10 to 4,000 characters).');
  END IF;
  IF _evidence_url IS NOT NULL AND (_evidence_url !~ '^https?://[^\s]+$' OR length(_evidence_url) > 2000) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The evidence link must be a full http or https URL.');
  END IF;
  UPDATE public.ads_change_proposals
     SET state = 'applied', applied_recorded_by = auth.uid(), applied_recorded_at = now(),
         completion_date = _completion_date, evidence_notes = btrim(_evidence_notes), evidence_url = _evidence_url
   WHERE id = p.id
   RETURNING * INTO p;
  RETURN jsonb_build_object('proposal', to_jsonb(p), 'changed', true);
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_upsert_gbp_profile(uuid, text, text, text, text, text, text, text, text, text, text, text, text[], jsonb, text, text, text, text, uuid, uuid, uuid, uuid[], uuid[], text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_gbp_post(uuid, uuid, text, text, text, text, text, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_set_gbp_post_state(uuid, uuid, text, text, text, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_local_rank_run(uuid, date, integer, integer, numeric, numeric, text, jsonb, uuid, text, text, integer, uuid, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_gbp_metrics(uuid, uuid, date, integer, integer, integer, integer, integer, integer, numeric, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_ads_account(uuid, text, text, text, text, text, text, uuid, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_ads_campaign(uuid, uuid, text, text, text, text, numeric, text, text, date, date, uuid[], text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_ads_metrics(uuid, uuid, date, text, jsonb, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_propose_ads_change(uuid, uuid, text, text, text, text, jsonb, jsonb, uuid[], boolean, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_cancel_ads_change(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_decide_ads_change(uuid, uuid, boolean, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_ads_change_applied(uuid, uuid, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_gbp_profile(uuid, text, text, text, text, text, text, text, text, text, text, text, text[], jsonb, text, text, text, text, uuid, uuid, uuid, uuid[], uuid[], text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_gbp_post(uuid, uuid, text, text, text, text, text, uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_set_gbp_post_state(uuid, uuid, text, text, text, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_local_rank_run(uuid, date, integer, integer, numeric, numeric, text, jsonb, uuid, text, text, integer, uuid, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_gbp_metrics(uuid, uuid, date, integer, integer, integer, integer, integer, integer, numeric, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_ads_account(uuid, text, text, text, text, text, text, uuid, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_ads_campaign(uuid, uuid, text, text, text, text, numeric, text, text, date, date, uuid[], text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_ads_metrics(uuid, uuid, date, text, jsonb, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_propose_ads_change(uuid, uuid, text, text, text, text, jsonb, jsonb, uuid[], boolean, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_cancel_ads_change(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_decide_ads_change(uuid, uuid, boolean, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_ads_change_applied(uuid, uuid, date, text, text) TO authenticated;
