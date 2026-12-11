-- Fulfillment Phase 4.2: Business Authority Map.
--
-- The map is centred on entities: the business itself and its named experts.
-- Every relationship is a typed table with a real foreign key (profiles,
-- memberships, credentials, citations, listings, media features, projects,
-- reviews, backlinks, opportunities). There is no universal edge table; the
-- graph shown on screen is a projection built by fulfillment_authority_graph.
--
-- "Verified" facts and "proposed" opportunities are different things here:
-- facts carry verification_status, opportunities are their own table with a
-- stage, and nothing an agent writes is verified until a person says so.
--
-- Additive only: nothing existing is changed. New tables are closed by
-- default, read-only through RLS while the client's Authority module is
-- active, and written only through the typed functions at the end.
--
-- Applied to Dev only. Production needs a separate approval.
-- Requires: 20261210180000_fulfillment_seo_workbook.sql (shared helpers).
-- Down: supabase/migrations/down/20261210190000_fulfillment_authority_map.down.sql
-- Test: supabase/migrations/tests/20261210190000_fulfillment_authority_map.test.sql

-- ---------------------------------------------------------------------------
-- 1. Entities and what is known about them
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.authority_entities (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_type         text NOT NULL,
  name                text NOT NULL,
  role_title          text,
  description         text,
  is_primary          boolean NOT NULL DEFAULT false,
  status              text NOT NULL DEFAULT 'active',
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_entities_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_entities_type CHECK (entity_type IN ('business', 'expert')),
  CONSTRAINT authority_entities_name CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT authority_entities_status CHECK (status IN ('active', 'former', 'retired')),
  CONSTRAINT authority_entities_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS authority_entities_natural_key
  ON public.authority_entities (client_id, entity_type, lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS authority_entities_one_primary_business
  ON public.authority_entities (client_id) WHERE entity_type = 'business' AND is_primary;
CREATE UNIQUE INDEX IF NOT EXISTS authority_entities_client_record_key
  ON public.authority_entities (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.authority_entities IS
  'The business and its named experts. Centre of the Business Authority Map.';

-- A public profile of an entity (LinkedIn, Facebook, BBB, licence board...).
CREATE TABLE IF NOT EXISTS public.authority_entity_profiles (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id           uuid NOT NULL,
  platform_name       text NOT NULL,
  profile_type        text NOT NULL DEFAULT 'other',
  profile_url         text NOT NULL,
  sameas_eligibility  text NOT NULL DEFAULT 'unknown',
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_entity_profiles_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_entity_profiles_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_entity_profiles_natural_key UNIQUE (client_id, entity_id, profile_url),
  CONSTRAINT authority_entity_profiles_url CHECK (profile_url = public.normalize_page_url(profile_url)),
  CONSTRAINT authority_entity_profiles_type CHECK (profile_type IN
    ('social', 'directory', 'professional', 'licensing', 'knowledge_base', 'review_site', 'other')),
  CONSTRAINT authority_entity_profiles_sameas CHECK (sameas_eligibility IN ('eligible', 'not_eligible', 'unknown')),
  CONSTRAINT authority_entity_profiles_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);

-- Associations, chambers, partnerships.
CREATE TABLE IF NOT EXISTS public.authority_memberships (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id           uuid NOT NULL,
  organization        text NOT NULL,
  relationship_type   text NOT NULL DEFAULT 'member',
  membership_status   text NOT NULL DEFAULT 'unknown',
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_memberships_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_memberships_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_memberships_org CHECK (length(btrim(organization)) BETWEEN 1 AND 200),
  CONSTRAINT authority_memberships_type CHECK (relationship_type IN
    ('member', 'partner', 'sponsor', 'board', 'accredited', 'supplier', 'other')),
  CONSTRAINT authority_memberships_status CHECK (membership_status IN ('active', 'lapsed', 'pending', 'unknown')),
  CONSTRAINT authority_memberships_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS authority_memberships_natural_key
  ON public.authority_memberships (client_id, entity_id, lower(btrim(organization)), relationship_type);

-- Awards, licences and certifications.
CREATE TABLE IF NOT EXISTS public.authority_credentials (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id           uuid NOT NULL,
  credential_name     text NOT NULL,
  credential_type     text NOT NULL DEFAULT 'certification',
  issuer              text NOT NULL,
  credential_id       text,
  credential_status   text NOT NULL DEFAULT 'unknown',
  issued_date         date,
  expiry_date         date,
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_credentials_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_credentials_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_credentials_name CHECK (length(btrim(credential_name)) BETWEEN 1 AND 200 AND length(btrim(issuer)) BETWEEN 1 AND 200),
  CONSTRAINT authority_credentials_type CHECK (credential_type IN ('award', 'certification', 'licence', 'accreditation', 'other')),
  CONSTRAINT authority_credentials_status CHECK (credential_status IN ('active', 'expired', 'revoked', 'pending', 'unknown')),
  CONSTRAINT authority_credentials_dates CHECK (expiry_date IS NULL OR issued_date IS NULL OR expiry_date >= issued_date),
  CONSTRAINT authority_credentials_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS authority_credentials_natural_key
  ON public.authority_credentials (client_id, entity_id, lower(btrim(issuer)), lower(btrim(credential_name)), COALESCE(issued_date, '0001-01-01'::date));

-- ---------------------------------------------------------------------------
-- 2. Presence: citations, maps listings, media, projects, reviews, backlinks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_citations (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id            uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id            uuid,
  client_location_id   uuid,
  directory_platform   text NOT NULL,
  listing_id           text,
  listing_url          text,
  listing_status       text NOT NULL DEFAULT 'unknown',
  nap_status           text NOT NULL DEFAULT 'unknown',
  listed_business_name text,
  listed_address       text,
  listed_phone         text,
  listed_website       text,
  data_source          text,
  source_url           text,
  first_discovered_on  date,
  last_verified_at     timestamptz,
  verification_status  text NOT NULL DEFAULT 'needs_review',
  record_key           text NOT NULL,
  created_by           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_citations_tenant_key UNIQUE (client_id, id),
  CONSTRAINT business_citations_record_key UNIQUE (client_id, record_key),
  CONSTRAINT business_citations_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE SET NULL (entity_id),
  CONSTRAINT business_citations_location_fk FOREIGN KEY (client_id, client_location_id)
    REFERENCES public.client_locations (client_id, id) ON DELETE SET NULL (client_location_id),
  CONSTRAINT business_citations_status CHECK (listing_status IN ('live', 'claimed', 'unclaimed', 'duplicate', 'missing', 'unknown')),
  CONSTRAINT business_citations_nap CHECK (nap_status IN ('consistent', 'inconsistent', 'unknown')),
  CONSTRAINT business_citations_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);

CREATE TABLE IF NOT EXISTS public.maps_listings (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id            uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  is_client            boolean NOT NULL DEFAULT false,
  client_location_id   uuid,
  google_place_id      text,
  listed_business_name text NOT NULL,
  listed_address       text,
  listed_phone         text,
  maps_category        text,
  maps_claimed         boolean,
  data_source          text,
  source_url           text,
  provider_result_id   text,
  first_discovered_on  date,
  last_verified_at     timestamptz,
  verification_status  text NOT NULL DEFAULT 'provider_reported',
  record_key           text NOT NULL,
  created_by           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT maps_listings_tenant_key UNIQUE (client_id, id),
  CONSTRAINT maps_listings_record_key UNIQUE (client_id, record_key),
  CONSTRAINT maps_listings_location_fk FOREIGN KEY (client_id, client_location_id)
    REFERENCES public.client_locations (client_id, id) ON DELETE SET NULL (client_location_id),
  CONSTRAINT maps_listings_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS maps_listings_place_key
  ON public.maps_listings (client_id, google_place_id) WHERE google_place_id IS NOT NULL;
COMMENT ON COLUMN public.maps_listings.maps_claimed IS 'NULL means not checked. Never assumed.';

CREATE TABLE IF NOT EXISTS public.maps_listing_observations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  listing_id    uuid NOT NULL,
  snapshot_date date NOT NULL,
  maps_query    text NOT NULL DEFAULT '',
  search_center text NOT NULL DEFAULT '',
  maps_position integer,
  rating        numeric(2,1),
  review_count  integer,
  data_source   text NOT NULL DEFAULT 'manual',
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT maps_listing_observations_listing_fk FOREIGN KEY (client_id, listing_id)
    REFERENCES public.maps_listings (client_id, id) ON DELETE CASCADE,
  CONSTRAINT maps_listing_observations_unique UNIQUE (client_id, listing_id, snapshot_date, maps_query, search_center, data_source),
  CONSTRAINT maps_listing_observations_values CHECK (
    (maps_position IS NULL OR maps_position > 0) AND (rating IS NULL OR rating BETWEEN 0 AND 5)
    AND (review_count IS NULL OR review_count >= 0))
);

CREATE TABLE IF NOT EXISTS public.media_features (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id           uuid,
  publication         text NOT NULL,
  feature_url         text NOT NULL,
  coverage_type       text NOT NULL DEFAULT 'mention',
  mentioned_entity    text,
  published_date      date,
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_features_tenant_key UNIQUE (client_id, id),
  CONSTRAINT media_features_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE SET NULL (entity_id),
  CONSTRAINT media_features_url CHECK (feature_url = public.normalize_page_url(feature_url)),
  CONSTRAINT media_features_type CHECK (coverage_type IN
    ('feature', 'mention', 'interview', 'guest_post', 'press_release', 'podcast', 'other')),
  CONSTRAINT media_features_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS media_features_natural_key
  ON public.media_features (client_id, feature_url, COALESCE(entity_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE TABLE IF NOT EXISTS public.media_feature_services (
  client_id        uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  media_feature_id uuid NOT NULL,
  service_id       uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (media_feature_id, service_id),
  CONSTRAINT media_feature_services_feature_fk FOREIGN KEY (client_id, media_feature_id)
    REFERENCES public.media_features (client_id, id) ON DELETE CASCADE,
  CONSTRAINT media_feature_services_service_fk FOREIGN KEY (client_id, service_id)
    REFERENCES public.services (client_id, id) ON DELETE CASCADE
);

-- Client projects and case studies. Named authority_projects, not "projects":
-- the short name is too easily confused with app-level projects later.
CREATE TABLE IF NOT EXISTS public.authority_projects (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id              uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  project_code           text NOT NULL,
  title                  text NOT NULL,
  project_summary        text,
  project_location       text,
  completion_date        date,
  publication_permission text NOT NULL DEFAULT 'unknown',
  case_study_page_id     uuid,
  data_source            text,
  source_url             text,
  first_discovered_on    date,
  last_verified_at       timestamptz,
  verification_status    text NOT NULL DEFAULT 'needs_review',
  record_key             text,
  created_by             uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_projects_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_projects_code_key UNIQUE (client_id, project_code),
  CONSTRAINT authority_projects_page_fk FOREIGN KEY (client_id, case_study_page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE SET NULL (case_study_page_id),
  CONSTRAINT authority_projects_permission CHECK (publication_permission IN ('granted', 'denied', 'requested', 'unknown')),
  CONSTRAINT authority_projects_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
COMMENT ON COLUMN public.authority_projects.project_code IS
  'Stable, non-sensitive project code. Never a customer name or street address.';
COMMENT ON COLUMN public.authority_projects.publication_permission IS
  'Whether the customer allowed this project to be published. "unknown" must be treated as no.';

CREATE TABLE IF NOT EXISTS public.authority_project_services (
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  service_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, service_id),
  CONSTRAINT authority_project_services_project_fk FOREIGN KEY (client_id, project_id)
    REFERENCES public.authority_projects (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_project_services_service_fk FOREIGN KEY (client_id, service_id)
    REFERENCES public.services (client_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS public.authority_project_service_areas (
  client_id       uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  project_id      uuid NOT NULL,
  service_area_id uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, service_area_id),
  CONSTRAINT authority_project_service_areas_project_fk FOREIGN KEY (client_id, project_id)
    REFERENCES public.authority_projects (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_project_service_areas_area_fk FOREIGN KEY (client_id, service_area_id)
    REFERENCES public.service_areas (client_id, id) ON DELETE CASCADE
);

-- Customer reviews as observed on a platform. Named authority_reviews for the
-- same reason as authority_projects. Replies are recorded, never sent from here.
CREATE TABLE IF NOT EXISTS public.authority_reviews (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id            uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  platform             text NOT NULL,
  platform_review_id   text NOT NULL,
  maps_listing_id      uuid,
  client_location_id   uuid,
  reviewer             text,
  rating               numeric(2,1),
  review_text          text,
  review_url           text,
  published_date       date,
  response_status      text NOT NULL DEFAULT 'unknown',
  review_response_text text,
  data_source          text,
  source_url           text,
  first_discovered_on  date,
  last_verified_at     timestamptz,
  verification_status  text NOT NULL DEFAULT 'provider_reported',
  record_key           text,
  created_by           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_reviews_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_reviews_natural_key UNIQUE (client_id, platform, platform_review_id),
  CONSTRAINT authority_reviews_listing_fk FOREIGN KEY (client_id, maps_listing_id)
    REFERENCES public.maps_listings (client_id, id) ON DELETE SET NULL (maps_listing_id),
  CONSTRAINT authority_reviews_location_fk FOREIGN KEY (client_id, client_location_id)
    REFERENCES public.client_locations (client_id, id) ON DELETE SET NULL (client_location_id),
  CONSTRAINT authority_reviews_platform CHECK (platform IN
    ('google', 'facebook', 'yelp', 'bbb', 'houzz', 'angi', 'healthgrades', 'trustpilot', 'other')),
  CONSTRAINT authority_reviews_rating CHECK (rating IS NULL OR rating BETWEEN 0 AND 5),
  CONSTRAINT authority_reviews_response CHECK (response_status IN ('responded', 'not_responded', 'draft', 'not_applicable', 'unknown')),
  CONSTRAINT authority_reviews_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_authority_reviews_client_date ON public.authority_reviews (client_id, published_date DESC);

CREATE TABLE IF NOT EXISTS public.authority_review_services (
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  review_id  uuid NOT NULL,
  service_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, service_id),
  CONSTRAINT authority_review_services_review_fk FOREIGN KEY (client_id, review_id)
    REFERENCES public.authority_reviews (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_review_services_service_fk FOREIGN KEY (client_id, service_id)
    REFERENCES public.services (client_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS public.authority_review_service_areas (
  client_id       uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  review_id       uuid NOT NULL,
  service_area_id uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, service_area_id),
  CONSTRAINT authority_review_service_areas_review_fk FOREIGN KEY (client_id, review_id)
    REFERENCES public.authority_reviews (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_review_service_areas_area_fk FOREIGN KEY (client_id, service_area_id)
    REFERENCES public.service_areas (client_id, id) ON DELETE CASCADE
);

-- A link from another site to the client's site. Identity is the linking page
-- plus the address it points at; what a provider says about it over time is an
-- observation.
CREATE TABLE IF NOT EXISTS public.backlinks (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  linking_url         text NOT NULL,
  destination_url     text NOT NULL,
  referring_domain    text NOT NULL,
  anchor_text         text,
  link_type           text NOT NULL DEFAULT 'unknown',
  link_quality        text NOT NULL DEFAULT 'unknown',
  target_page_id      uuid,
  first_seen_on       date,
  last_seen_on        date,
  review_flag         text,
  data_source         text,
  source_url          text,
  provider_result_id  text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'provider_reported',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT backlinks_tenant_key UNIQUE (client_id, id),
  CONSTRAINT backlinks_natural_key UNIQUE (client_id, linking_url, destination_url),
  CONSTRAINT backlinks_page_fk FOREIGN KEY (client_id, target_page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE SET NULL (target_page_id),
  CONSTRAINT backlinks_urls CHECK (linking_url = public.normalize_page_url(linking_url)
    AND destination_url = public.normalize_page_url(destination_url)),
  CONSTRAINT backlinks_domain CHECK (referring_domain = lower(referring_domain) AND referring_domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  CONSTRAINT backlinks_type CHECK (link_type IN ('follow', 'nofollow', 'sponsored', 'ugc', 'unknown')),
  CONSTRAINT backlinks_quality CHECK (link_quality IN ('high', 'medium', 'low', 'toxic', 'unknown')),
  CONSTRAINT backlinks_flag CHECK (review_flag IS NULL OR review_flag IN ('review', 'disavow_candidate', 'keep')),
  CONSTRAINT backlinks_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_backlinks_client_domain ON public.backlinks (client_id, referring_domain);

CREATE TABLE IF NOT EXISTS public.backlink_observations (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id            uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  backlink_id          uuid NOT NULL,
  snapshot_date        date NOT NULL,
  link_status          text NOT NULL DEFAULT 'unknown',
  provider_domain_rank numeric,
  provider_link_rank   numeric,
  provider_spam_score  numeric,
  source_http_status   integer,
  target_http_status   integer,
  data_source          text NOT NULL DEFAULT 'manual',
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT backlink_observations_backlink_fk FOREIGN KEY (client_id, backlink_id)
    REFERENCES public.backlinks (client_id, id) ON DELETE CASCADE,
  CONSTRAINT backlink_observations_unique UNIQUE (client_id, backlink_id, snapshot_date, data_source),
  CONSTRAINT backlink_observations_status CHECK (link_status IN ('live', 'lost', 'broken', 'redirected', 'unknown'))
);

-- ---------------------------------------------------------------------------
-- 3. Measures and proposals
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.authority_baselines (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  reporting_month     date NOT NULL,
  metric_name         text NOT NULL,
  platform            text NOT NULL DEFAULT '',
  measurement_scope   text NOT NULL DEFAULT '',
  metric_value        numeric NOT NULL,
  report_url          text,
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'provider_reported',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_baselines_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_baselines_natural_key UNIQUE (client_id, reporting_month, metric_name, platform, measurement_scope),
  CONSTRAINT authority_baselines_month CHECK (EXTRACT(DAY FROM reporting_month) = 1),
  CONSTRAINT authority_baselines_metric CHECK (metric_name ~ '^[a-z0-9_]{3,80}$'),
  CONSTRAINT authority_baselines_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);

-- Something that could be earned: a link, a listing, a feature, a membership.
-- Always a proposal until it is won; winning it creates the real record in the
-- matching table, by hand or by a later typed step.
CREATE TABLE IF NOT EXISTS public.authority_opportunities (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id             uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id             uuid,
  opportunity_type      text NOT NULL,
  title                 text NOT NULL,
  organization          text,
  opportunity_target    text,
  opportunity_rationale text,
  opportunity_stage     text NOT NULL DEFAULT 'proposed',
  opportunity_deadline  date,
  data_source           text,
  source_url            text,
  provider_result_id    text,
  first_discovered_on   date,
  last_verified_at      timestamptz,
  verification_status   text NOT NULL DEFAULT 'needs_review',
  record_key            text NOT NULL,
  created_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_opportunities_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_opportunities_record_key UNIQUE (client_id, record_key),
  CONSTRAINT authority_opportunities_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE SET NULL (entity_id),
  CONSTRAINT authority_opportunities_type CHECK (opportunity_type IN
    ('backlink', 'citation', 'media_feature', 'membership', 'credential', 'review', 'profile', 'other')),
  CONSTRAINT authority_opportunities_title CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  CONSTRAINT authority_opportunities_target CHECK (opportunity_target IS NULL OR opportunity_target = public.normalize_page_url(opportunity_target)),
  CONSTRAINT authority_opportunities_stage CHECK (opportunity_stage IN
    ('proposed', 'approved', 'in_progress', 'won', 'lost', 'dismissed')),
  CONSTRAINT authority_opportunities_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_authority_opportunities_client_stage ON public.authority_opportunities (client_id, opportunity_stage);

CREATE TABLE IF NOT EXISTS public.authority_opportunity_services (
  client_id      uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL,
  service_id     uuid NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (opportunity_id, service_id),
  CONSTRAINT authority_opportunity_services_opp_fk FOREIGN KEY (client_id, opportunity_id)
    REFERENCES public.authority_opportunities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_opportunity_services_service_fk FOREIGN KEY (client_id, service_id)
    REFERENCES public.services (client_id, id) ON DELETE CASCADE
);

-- updated_at on every table that has it
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['authority_entities', 'authority_entity_profiles', 'authority_memberships', 'authority_credentials',
    'business_citations', 'maps_listings', 'media_features', 'authority_projects', 'authority_reviews', 'backlinks',
    'authority_opportunities'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Grants and row-level security: closed by default, read-only while the
--    client's Authority module is active.
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['authority_entities', 'authority_entity_profiles', 'authority_memberships', 'authority_credentials',
    'business_citations', 'maps_listings', 'maps_listing_observations', 'media_features', 'media_feature_services',
    'authority_projects', 'authority_project_services', 'authority_project_service_areas', 'authority_reviews',
    'authority_review_services', 'authority_review_service_areas', 'backlinks', 'backlink_observations',
    'authority_baselines', 'authority_opportunities', 'authority_opportunity_services'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Authority staff can read" ON public.%I', t);
    EXECUTE format($p$CREATE POLICY "Authority staff can read" ON public.%I FOR SELECT TO authenticated
      USING (client_id IN (SELECT public.fulfillment_module_client_ids('authority')))$p$, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Graph projection. Runs with the caller's own rights, so RLS decides what
--    is in it. Each edge comes from one typed foreign key; "state" tells a
--    verified fact from an unverified record from a proposal.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fulfillment_authority_graph(_client_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = 'public'
AS $$
  WITH root AS (
    SELECT id FROM public.authority_entities
     WHERE client_id = _client_id AND entity_type = 'business'
     ORDER BY is_primary DESC, created_at LIMIT 1
  ),
  n AS (
    SELECT id, 'entity' AS kind, entity_type AS subtype, name AS label, verification_status AS vs,
           NULL::uuid AS parent, NULL::text AS rel, NULL::text AS url
      FROM public.authority_entities WHERE client_id = _client_id
    UNION ALL
    SELECT id, 'profile', profile_type, platform_name, verification_status, entity_id, 'has_profile', profile_url
      FROM public.authority_entity_profiles WHERE client_id = _client_id
    UNION ALL
    SELECT id, 'membership', relationship_type, organization, verification_status, entity_id, 'member_of', source_url
      FROM public.authority_memberships WHERE client_id = _client_id
    UNION ALL
    SELECT id, 'credential', credential_type, credential_name, verification_status, entity_id, 'holds', source_url
      FROM public.authority_credentials WHERE client_id = _client_id
    UNION ALL
    SELECT id, 'citation', listing_status, directory_platform, verification_status, COALESCE(entity_id, (SELECT id FROM root)), 'listed_on', listing_url
      FROM public.business_citations WHERE client_id = _client_id
    UNION ALL
    SELECT id, 'maps_listing', maps_category, listed_business_name, verification_status, (SELECT id FROM root), 'has_listing', source_url
      FROM public.maps_listings WHERE client_id = _client_id AND is_client
    UNION ALL
    SELECT id, 'media_feature', coverage_type, publication, verification_status, COALESCE(entity_id, (SELECT id FROM root)), 'featured_in', feature_url
      FROM public.media_features WHERE client_id = _client_id
    UNION ALL
    SELECT id, 'project', publication_permission, title, verification_status, (SELECT id FROM root), 'delivered', source_url
      FROM public.authority_projects WHERE client_id = _client_id
    UNION ALL
    SELECT id, 'opportunity', opportunity_type, title, 'proposal', COALESCE(entity_id, (SELECT id FROM root)), 'could_earn', opportunity_target
      FROM public.authority_opportunities
     WHERE client_id = _client_id AND opportunity_stage IN ('proposed', 'approved', 'in_progress')
  ),
  expert_edges AS (
    SELECT e.id AS source, (SELECT id FROM root) AS target
      FROM public.authority_entities e
     WHERE e.client_id = _client_id AND e.entity_type = 'expert' AND (SELECT id FROM root) IS NOT NULL
  )
  SELECT jsonb_build_object(
    'root_id', (SELECT id FROM root),
    'nodes', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'subtype', subtype, 'label', label, 'url', url,
        'state', CASE WHEN vs = 'proposal' THEN 'proposed' WHEN vs = 'verified' THEN 'verified' ELSE 'unverified' END)
        ORDER BY kind, label) FROM n), '[]'::jsonb),
    'edges', COALESCE((SELECT jsonb_agg(e ORDER BY e->>'relation', e->>'target') FROM (
        SELECT jsonb_build_object('source', parent, 'target', id, 'relation', rel,
          'state', CASE WHEN vs = 'proposal' THEN 'proposed' WHEN vs = 'verified' THEN 'verified' ELSE 'unverified' END) AS e
          FROM n WHERE parent IS NOT NULL
        UNION ALL
        SELECT jsonb_build_object('source', target, 'target', source, 'relation', 'has_expert', 'state', 'verified') FROM expert_edges
      ) x), '[]'::jsonb),
    'totals', jsonb_build_object(
      'backlinks', (SELECT count(*) FROM public.backlinks WHERE client_id = _client_id),
      'referring_domains', (SELECT count(DISTINCT referring_domain) FROM public.backlinks WHERE client_id = _client_id),
      'reviews', (SELECT count(*) FROM public.authority_reviews WHERE client_id = _client_id),
      'average_rating', (SELECT round(avg(rating), 2) FROM public.authority_reviews WHERE client_id = _client_id AND rating IS NOT NULL),
      'competitor_listings', (SELECT count(*) FROM public.maps_listings WHERE client_id = _client_id AND NOT is_client)));
$$;

-- ---------------------------------------------------------------------------
-- 6. Typed writes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_authority_entity(
  _client_id uuid, _entity_type text, _name text,
  _role_title text DEFAULT NULL, _description text DEFAULT NULL, _is_primary boolean DEFAULT NULL,
  _status text DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  e public.authority_entities;
  v_ver text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  BEGIN
    SELECT * INTO e FROM public.authority_entities
     WHERE client_id = _client_id AND entity_type = _entity_type AND lower(btrim(name)) = lower(btrim(_name))
     FOR UPDATE;
    IF e.id IS NULL THEN
      INSERT INTO public.authority_entities (client_id, entity_type, name, role_title, description, is_primary, status,
        data_source, source_url, first_discovered_on, verification_status, last_verified_at, created_by)
      VALUES (_client_id, _entity_type, btrim(_name), _role_title, _description, COALESCE(_is_primary, false),
        COALESCE(_status, 'active'), _data_source, _source_url, CURRENT_DATE, COALESCE(v_ver, 'needs_review'),
        CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO e;
      v_created := true;
    ELSE
      UPDATE public.authority_entities SET
        role_title          = COALESCE(_role_title, role_title),
        description         = COALESCE(_description, description),
        is_primary          = COALESCE(_is_primary, is_primary),
        status              = COALESCE(_status, status),
        data_source         = COALESCE(_data_source, data_source),
        source_url          = COALESCE(_source_url, source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = e.id
      RETURNING * INTO e;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The entity is not valid (type, name and status are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has a primary business entity, or the same entity was saved at the same moment.');
  END;
  RETURN jsonb_build_object('entity', to_jsonb(e), 'created', v_created);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_upsert_authority_profile(
  _client_id uuid, _entity_id uuid, _platform_name text, _profile_url text,
  _profile_type text DEFAULT NULL, _sameas_eligibility text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.authority_entity_profiles;
  v_url text := public.normalize_page_url(_profile_url);
  v_ver text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF v_url IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The profile address must be a full http or https URL.');
  END IF;
  BEGIN
    SELECT * INTO p FROM public.authority_entity_profiles
     WHERE client_id = _client_id AND entity_id = _entity_id AND profile_url = v_url
     FOR UPDATE;
    IF p.id IS NULL THEN
      INSERT INTO public.authority_entity_profiles (client_id, entity_id, platform_name, profile_type, profile_url,
        sameas_eligibility, data_source, source_url, first_discovered_on, verification_status, last_verified_at, created_by)
      VALUES (_client_id, _entity_id, btrim(_platform_name), COALESCE(_profile_type, 'other'), v_url,
        COALESCE(_sameas_eligibility, 'unknown'), _data_source, _source_url, CURRENT_DATE,
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO p;
      v_created := true;
    ELSE
      UPDATE public.authority_entity_profiles SET
        platform_name       = COALESCE(NULLIF(btrim(_platform_name), ''), platform_name),
        profile_type        = COALESCE(_profile_type, profile_type),
        sameas_eligibility  = COALESCE(_sameas_eligibility, sameas_eligibility),
        data_source         = COALESCE(_data_source, data_source),
        source_url          = COALESCE(_source_url, source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = p.id
      RETURNING * INTO p;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The entity was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The profile is not valid (platform, type and same-as value are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This profile was saved by someone else at the same moment. Try again.');
  END;
  RETURN jsonb_build_object('profile', to_jsonb(p), 'created', v_created);
END $$;

-- Creates or updates an opportunity by its key. An agent can propose and
-- progress an opportunity but cannot approve it or mark it won: those are
-- a person's decisions.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_authority_opportunity(
  _client_id uuid, _record_key text, _opportunity_type text, _title text,
  _organization text DEFAULT NULL, _opportunity_target text DEFAULT NULL, _opportunity_rationale text DEFAULT NULL,
  _opportunity_stage text DEFAULT NULL, _opportunity_deadline date DEFAULT NULL, _entity_id uuid DEFAULT NULL,
  _service_ids uuid[] DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  o public.authority_opportunities;
  v_target text;
  v_created boolean := false;
  v_agent boolean := public.fulfillment_caller_kind() = 'agent';
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF v_agent AND _opportunity_stage IN ('approved', 'won') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can approve an opportunity or mark it won.');
  END IF;
  IF _opportunity_target IS NOT NULL THEN
    v_target := public.normalize_page_url(_opportunity_target);
    IF v_target IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The target must be a full http or https URL.');
    END IF;
  END IF;
  IF _record_key IS NULL OR length(btrim(_record_key)) NOT BETWEEN 8 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity needs a stable key of 8 to 200 characters.');
  END IF;
  IF _service_ids IS NOT NULL AND cardinality(_service_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity can be linked to at most 20 services.');
  END IF;
  BEGIN
    SELECT * INTO o FROM public.authority_opportunities WHERE client_id = _client_id AND record_key = btrim(_record_key) FOR UPDATE;
    IF o.id IS NULL THEN
      INSERT INTO public.authority_opportunities (client_id, entity_id, opportunity_type, title, organization, opportunity_target,
        opportunity_rationale, opportunity_stage, opportunity_deadline, data_source, source_url, first_discovered_on,
        record_key, created_by)
      VALUES (_client_id, _entity_id, _opportunity_type, btrim(_title), _organization, v_target, _opportunity_rationale,
        COALESCE(_opportunity_stage, 'proposed'), _opportunity_deadline, _data_source, _source_url, CURRENT_DATE,
        btrim(_record_key), auth.uid())
      RETURNING * INTO o;
      v_created := true;
    ELSE
      UPDATE public.authority_opportunities SET
        entity_id             = COALESCE(_entity_id, entity_id),
        opportunity_type      = COALESCE(_opportunity_type, opportunity_type),
        title                 = COALESCE(NULLIF(btrim(_title), ''), title),
        organization          = COALESCE(_organization, organization),
        opportunity_target    = COALESCE(v_target, opportunity_target),
        opportunity_rationale = COALESCE(_opportunity_rationale, opportunity_rationale),
        opportunity_stage     = COALESCE(_opportunity_stage, opportunity_stage),
        opportunity_deadline  = COALESCE(_opportunity_deadline, opportunity_deadline),
        data_source           = COALESCE(_data_source, data_source),
        source_url            = COALESCE(_source_url, source_url)
      WHERE id = o.id
      RETURNING * INTO o;
    END IF;
    IF _service_ids IS NOT NULL THEN
      DELETE FROM public.authority_opportunity_services WHERE opportunity_id = o.id AND NOT (service_id = ANY (_service_ids));
      INSERT INTO public.authority_opportunity_services (client_id, opportunity_id, service_id)
      SELECT _client_id, o.id, s FROM unnest(_service_ids) AS s
      ON CONFLICT (opportunity_id, service_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The entity or a service was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity is not valid (type, title and stage are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This opportunity was saved by someone else at the same moment. Try again.');
  END;
  RETURN jsonb_build_object('opportunity', to_jsonb(o), 'created', v_created,
    'service_ids', COALESCE((SELECT jsonb_agg(service_id) FROM public.authority_opportunity_services WHERE opportunity_id = o.id), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_authority_graph(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_authority_entity(uuid, text, text, text, text, boolean, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_authority_profile(uuid, uuid, text, text, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_authority_graph(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_authority_entity(uuid, text, text, text, text, boolean, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_authority_profile(uuid, uuid, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text) TO authenticated;
