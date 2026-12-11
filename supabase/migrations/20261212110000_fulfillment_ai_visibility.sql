-- Fulfillment Phase 6, Part B: AI Visibility Tracking (module key ai_visibility).
-- Structure, typed writes and computed read functions only.
--
-- NOTHING in this file calls an AI platform or a provider, schedules a check or
-- spends money. Every row holds what a person or a collector REPORTED. A
-- collector does not exist yet; fulfillment_record_ai_observation is the
-- operation one would call later. Collecting is gated on an approved provider
-- (ai_platforms.approved_for_paid_collection is false for every seeded row).
--
-- Standalone: a client can have AI Visibility without the AEO module. The link
-- to buyer_questions is optional (ai_tracked_questions.buyer_question_id).
--
-- Tables, each with its own grain:
--   ai_platforms            global lookup: platform + model (+ version, method)
--   ai_prompt_sets          a versioned set of tracked questions, per client
--   ai_tracked_questions    one question we track for a client
--   ai_visibility_runs      one collection run: source, unit count, optional cost
--   ai_query_observations   ONE tracked question on ONE platform/model at ONE time.
--                           Append-only: a new run is new rows.
--   ai_brand_mentions       one brand named in one observation (client or competitor)
--   ai_citations            one URL cited in one observation
--   ai_visibility_reports   one monthly report per client, month and platform scope;
--                           its figures are COMPUTED from the rows above
-- Citation share, trends and the overview are computed by functions at the end,
-- never typed in.
--
-- Existing tables are linked, never changed: buyer_questions, competitors,
-- website_pages. Existing objects changed: none.
--
-- Applied to Dev only. Production needs a separate approval.
-- Requires: 20261210140000 (buyer_questions, website_pages tenant keys),
--           20261210180000 (competitors tenant key), 20261211120000 (pattern).
-- Down: supabase/migrations/down/20261212110000_fulfillment_ai_visibility.down.sql
-- Test: supabase/migrations/tests/20261212110000_fulfillment_ai_visibility.test.sql

-- ---------------------------------------------------------------------------
-- 1. Platforms and models (global lookup)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_platforms (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_key                text NOT NULL,
  platform_label              text NOT NULL,
  model_key                   text NOT NULL DEFAULT 'default',
  model_label                 text NOT NULL DEFAULT 'Default model',
  model_version               text,
  collection_method           text NOT NULL DEFAULT 'not_set',
  approved_for_paid_collection boolean NOT NULL DEFAULT false,
  is_active                   boolean NOT NULL DEFAULT true,
  sort_order                  integer NOT NULL DEFAULT 100,
  notes                       text,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_platforms_key UNIQUE (platform_key, model_key),
  CONSTRAINT ai_platforms_platform_key_fmt CHECK (platform_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  CONSTRAINT ai_platforms_model_key_fmt CHECK (model_key ~ '^[a-z0-9][a-z0-9._-]{0,59}$'),
  CONSTRAINT ai_platforms_labels CHECK (length(btrim(platform_label)) BETWEEN 1 AND 120 AND length(btrim(model_label)) BETWEEN 1 AND 120),
  CONSTRAINT ai_platforms_method CHECK (collection_method IN ('not_set', 'manual', 'platform_report', 'provider_api', 'test_harness'))
);
COMMENT ON TABLE public.ai_platforms IS
  'AI platforms and models a client can be tracked on. A lookup, not a decision to collect: approved_for_paid_collection is false until the owner approves a provider.';

-- ---------------------------------------------------------------------------
-- 2. Prompt sets and tracked questions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_prompt_sets (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  record_key          text NOT NULL,
  name                text NOT NULL,
  prompt_set_version  text NOT NULL DEFAULT '1',
  description         text,
  locale              text NOT NULL DEFAULT 'en-US',
  target_market       text,
  status              text NOT NULL DEFAULT 'active',
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  verified_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_prompt_sets_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ai_prompt_sets_record_key UNIQUE (client_id, record_key),
  CONSTRAINT ai_prompt_sets_key_fmt CHECK (length(record_key) BETWEEN 3 AND 200 AND record_key = btrim(record_key)),
  CONSTRAINT ai_prompt_sets_name CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT ai_prompt_sets_version CHECK (length(btrim(prompt_set_version)) BETWEEN 1 AND 40),
  CONSTRAINT ai_prompt_sets_status CHECK (status IN ('active', 'retired')),
  CONSTRAINT ai_prompt_sets_source_url CHECK (source_url IS NULL OR source_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ai_prompt_sets_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);

CREATE TABLE IF NOT EXISTS public.ai_tracked_questions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  record_key          text NOT NULL,
  prompt_text         text NOT NULL,
  prompt_normalized   text GENERATED ALWAYS AS (lower(regexp_replace(btrim(prompt_text), '\s+', ' ', 'g'))) STORED,
  locale              text NOT NULL DEFAULT 'en-US',
  target_market       text,
  prompt_set_id       uuid,
  buyer_question_id   uuid,
  status              text NOT NULL DEFAULT 'active',
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  verified_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_tracked_questions_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ai_tracked_questions_record_key UNIQUE (client_id, record_key),
  CONSTRAINT ai_tracked_questions_identity UNIQUE (client_id, prompt_normalized, locale),
  CONSTRAINT ai_tracked_questions_set_fk FOREIGN KEY (client_id, prompt_set_id)
    REFERENCES public.ai_prompt_sets (client_id, id) ON DELETE SET NULL (prompt_set_id),
  CONSTRAINT ai_tracked_questions_buyer_fk FOREIGN KEY (client_id, buyer_question_id)
    REFERENCES public.buyer_questions (client_id, id) ON DELETE SET NULL (buyer_question_id),
  CONSTRAINT ai_tracked_questions_key_fmt CHECK (length(record_key) BETWEEN 3 AND 200 AND record_key = btrim(record_key)),
  CONSTRAINT ai_tracked_questions_prompt CHECK (length(btrim(prompt_text)) BETWEEN 3 AND 1000),
  CONSTRAINT ai_tracked_questions_status CHECK (status IN ('active', 'paused', 'retired')),
  CONSTRAINT ai_tracked_questions_source_url CHECK (source_url IS NULL OR source_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ai_tracked_questions_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_ai_tracked_questions_buyer ON public.ai_tracked_questions (client_id, buyer_question_id) WHERE buyer_question_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ai_tracked_questions_set ON public.ai_tracked_questions (client_id, prompt_set_id) WHERE prompt_set_id IS NOT NULL;
COMMENT ON COLUMN public.ai_tracked_questions.buyer_question_id IS
  'Optional. AI Visibility works without the AEO module; when AEO is in use this ties the tracked question to the buyer question it came from.';

-- ---------------------------------------------------------------------------
-- 3. Runs (the cost hook) and observations
-- ---------------------------------------------------------------------------
-- One run is one execution of a check (by a person or, later, a collector).
-- It records what was used and what it cost, so cost per client per service can
-- be summed later. There is no budget and nothing is enforced.
CREATE TABLE IF NOT EXISTS public.ai_visibility_runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  run_key       text NOT NULL,
  service_key   text NOT NULL DEFAULT 'ai_visibility',
  source        text NOT NULL,
  unit_type     text NOT NULL DEFAULT 'query',
  unit_count    integer NOT NULL,
  cost_amount   numeric(12,4),
  cost_currency text,
  run_status    text NOT NULL DEFAULT 'recorded',
  started_at    timestamptz,
  finished_at   timestamptz,
  notes         text,
  created_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_visibility_runs_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ai_visibility_runs_run_key UNIQUE (client_id, run_key),
  CONSTRAINT ai_visibility_runs_key_fmt CHECK (length(run_key) BETWEEN 3 AND 200 AND run_key = btrim(run_key)),
  CONSTRAINT ai_visibility_runs_source CHECK (source ~ '^[a-z0-9][a-z0-9_-]{2,79}$'),
  CONSTRAINT ai_visibility_runs_service CHECK (service_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  CONSTRAINT ai_visibility_runs_unit_type CHECK (unit_type IN ('query', 'prompt', 'token', 'page', 'other')),
  CONSTRAINT ai_visibility_runs_units CHECK (unit_count BETWEEN 0 AND 1000000),
  CONSTRAINT ai_visibility_runs_cost CHECK (cost_amount IS NULL OR cost_amount >= 0),
  CONSTRAINT ai_visibility_runs_currency CHECK ((cost_amount IS NULL AND cost_currency IS NULL)
    OR (cost_amount IS NOT NULL AND cost_currency ~ '^[A-Z]{3}$')),
  CONSTRAINT ai_visibility_runs_status CHECK (run_status IN ('recorded', 'partial', 'failed')),
  CONSTRAINT ai_visibility_runs_times CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at),
  CONSTRAINT ai_visibility_runs_notes CHECK (notes IS NULL OR length(notes) <= 2000)
);
CREATE INDEX IF NOT EXISTS idx_ai_visibility_runs_client_time ON public.ai_visibility_runs (client_id, created_at DESC);
COMMENT ON TABLE public.ai_visibility_runs IS
  'One check run: its source, how many units it used and an optional cost with currency. A record for later cost-per-client sums. No budget, no enforcement.';

CREATE TABLE IF NOT EXISTS public.ai_query_observations (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id             uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  record_key            text NOT NULL,
  tracked_question_id   uuid,
  platform_id           uuid REFERENCES public.ai_platforms(id) ON DELETE SET NULL,
  run_id                uuid,
  ai_platform           text NOT NULL,
  ai_model              text NOT NULL DEFAULT 'default',
  ai_prompt             text NOT NULL,
  target_market         text,
  locale                text NOT NULL DEFAULT 'en-US',
  snapshot_date         date NOT NULL,
  observed_at           timestamptz NOT NULL,
  response_status       text NOT NULL DEFAULT 'ok',
  ai_response           text,
  ai_named_brands       text,
  client_mention        boolean NOT NULL DEFAULT false,
  cited_in_answer       boolean NOT NULL DEFAULT false,
  client_recommended    boolean NOT NULL DEFAULT false,
  client_citation_count integer NOT NULL DEFAULT 0,
  total_citation_count  integer NOT NULL DEFAULT 0,
  brand_position        integer,
  prominence            text,
  sentiment             text,
  retrieved_url         text,
  data_source           text,
  source_url            text,
  provider_result_id    text,
  first_discovered_on   date,
  last_verified_at      timestamptz,
  verification_status   text NOT NULL DEFAULT 'needs_review',
  created_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_query_observations_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ai_query_observations_record_key UNIQUE (client_id, record_key),
  CONSTRAINT ai_query_observations_question_fk FOREIGN KEY (client_id, tracked_question_id)
    REFERENCES public.ai_tracked_questions (client_id, id) ON DELETE SET NULL (tracked_question_id),
  CONSTRAINT ai_query_observations_run_fk FOREIGN KEY (client_id, run_id)
    REFERENCES public.ai_visibility_runs (client_id, id) ON DELETE SET NULL (run_id),
  CONSTRAINT ai_query_observations_key_fmt CHECK (length(record_key) BETWEEN 8 AND 300 AND record_key = btrim(record_key)),
  CONSTRAINT ai_query_observations_platform CHECK (ai_platform ~ '^[a-z][a-z0-9_]{1,39}$'
    AND ai_model ~ '^[a-z0-9][a-z0-9._-]{0,59}$'),
  CONSTRAINT ai_query_observations_prompt CHECK (length(btrim(ai_prompt)) BETWEEN 3 AND 1000),
  CONSTRAINT ai_query_observations_status CHECK (response_status IN ('ok', 'failed', 'empty')),
  CONSTRAINT ai_query_observations_response CHECK (ai_response IS NULL OR length(ai_response) <= 20000),
  CONSTRAINT ai_query_observations_brands CHECK (ai_named_brands IS NULL OR length(ai_named_brands) <= 2000),
  CONSTRAINT ai_query_observations_counts CHECK (client_citation_count >= 0 AND total_citation_count >= client_citation_count),
  CONSTRAINT ai_query_observations_position CHECK (brand_position IS NULL OR brand_position BETWEEN 1 AND 50),
  CONSTRAINT ai_query_observations_prominence CHECK (prominence IS NULL OR prominence IN ('primary', 'listed', 'passing', 'absent')),
  CONSTRAINT ai_query_observations_sentiment CHECK (sentiment IS NULL OR sentiment IN ('positive', 'neutral', 'negative', 'mixed')),
  CONSTRAINT ai_query_observations_failed_empty CHECK (response_status = 'ok' OR (NOT client_mention AND NOT cited_in_answer
    AND NOT client_recommended AND total_citation_count = 0 AND brand_position IS NULL)),
  CONSTRAINT ai_query_observations_retrieved_url CHECK (retrieved_url IS NULL OR retrieved_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ai_query_observations_source_url CHECK (source_url IS NULL OR source_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ai_query_observations_date CHECK (snapshot_date >= DATE '2015-01-01'),
  CONSTRAINT ai_query_observations_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_ai_observations_client_date ON public.ai_query_observations (client_id, snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_ai_observations_question ON public.ai_query_observations (client_id, tracked_question_id, ai_platform, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_observations_run ON public.ai_query_observations (client_id, run_id) WHERE run_id IS NOT NULL;
COMMENT ON TABLE public.ai_query_observations IS
  'One tracked question asked on one AI platform/model at one time, as reported. Append-only: a new run is new rows, and a row is never overwritten. ai_prompt is the wording as asked, kept even if the tracked question changes.';
COMMENT ON COLUMN public.ai_query_observations.brand_position IS
  'Order in which the client brand first appears among the brands the answer names (1 = first). NULL when the client is not named. Not a search ranking.';
COMMENT ON COLUMN public.ai_query_observations.prominence IS
  'How central the client is in the answer: primary (the main recommendation), listed (one of several), passing (named in passing), absent.';

-- ---------------------------------------------------------------------------
-- 4. Brand mentions (client and competitors) and citations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_brand_mentions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  observation_id      uuid NOT NULL,
  record_key          text NOT NULL,
  mentioned_name      text NOT NULL,
  mentioned_normalized text GENERATED ALWAYS AS (lower(regexp_replace(btrim(mentioned_name), '\s+', ' ', 'g'))) STORED,
  client_mention      boolean NOT NULL DEFAULT false,
  competitor_id       uuid,
  mention_position    integer,
  is_recommendation   boolean NOT NULL DEFAULT false,
  sentiment           text,
  context_excerpt     text,
  data_source         text,
  source_url          text,
  provider_result_id  text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_brand_mentions_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ai_brand_mentions_record_key UNIQUE (client_id, record_key),
  CONSTRAINT ai_brand_mentions_once UNIQUE (observation_id, mentioned_normalized),
  CONSTRAINT ai_brand_mentions_obs_fk FOREIGN KEY (client_id, observation_id)
    REFERENCES public.ai_query_observations (client_id, id) ON DELETE CASCADE,
  CONSTRAINT ai_brand_mentions_competitor_fk FOREIGN KEY (client_id, competitor_id)
    REFERENCES public.competitors (client_id, id) ON DELETE SET NULL (competitor_id),
  CONSTRAINT ai_brand_mentions_name CHECK (length(btrim(mentioned_name)) BETWEEN 1 AND 200),
  CONSTRAINT ai_brand_mentions_who CHECK (NOT (client_mention AND competitor_id IS NOT NULL)),
  CONSTRAINT ai_brand_mentions_position CHECK (mention_position IS NULL OR mention_position BETWEEN 1 AND 50),
  CONSTRAINT ai_brand_mentions_sentiment CHECK (sentiment IS NULL OR sentiment IN ('positive', 'neutral', 'negative', 'mixed')),
  CONSTRAINT ai_brand_mentions_excerpt CHECK (context_excerpt IS NULL OR length(context_excerpt) <= 1000),
  CONSTRAINT ai_brand_mentions_source_url CHECK (source_url IS NULL OR source_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ai_brand_mentions_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_ai_brand_mentions_obs ON public.ai_brand_mentions (client_id, observation_id);
CREATE INDEX IF NOT EXISTS idx_ai_brand_mentions_competitor ON public.ai_brand_mentions (client_id, competitor_id) WHERE competitor_id IS NOT NULL;
COMMENT ON TABLE public.ai_brand_mentions IS
  'One brand named in one answer. client_mention = the client; competitor_id = a tracked competitor; neither = some other brand. A mention is not a citation or a recommendation (is_recommendation says the answer explicitly recommends it).';

CREATE TABLE IF NOT EXISTS public.ai_citations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  observation_id      uuid NOT NULL,
  record_key          text NOT NULL,
  cited_url           text NOT NULL,
  cited_domain        text NOT NULL,
  cited_title         text,
  citation_position   integer,
  client_citation     boolean NOT NULL DEFAULT false,
  page_id             uuid,
  competitor_id       uuid,
  data_source         text,
  source_url          text,
  provider_result_id  text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_citations_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ai_citations_record_key UNIQUE (client_id, record_key),
  CONSTRAINT ai_citations_once UNIQUE (observation_id, cited_url),
  CONSTRAINT ai_citations_obs_fk FOREIGN KEY (client_id, observation_id)
    REFERENCES public.ai_query_observations (client_id, id) ON DELETE CASCADE,
  CONSTRAINT ai_citations_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE SET NULL (page_id),
  CONSTRAINT ai_citations_competitor_fk FOREIGN KEY (client_id, competitor_id)
    REFERENCES public.competitors (client_id, id) ON DELETE SET NULL (competitor_id),
  CONSTRAINT ai_citations_url CHECK (cited_url ~ '^https?://[^\s]+$' AND length(cited_url) <= 2000),
  CONSTRAINT ai_citations_domain CHECK (cited_domain = lower(cited_domain) AND length(cited_domain) BETWEEN 3 AND 253),
  CONSTRAINT ai_citations_title CHECK (cited_title IS NULL OR length(cited_title) <= 500),
  CONSTRAINT ai_citations_position CHECK (citation_position IS NULL OR citation_position BETWEEN 1 AND 100),
  CONSTRAINT ai_citations_who CHECK (NOT (client_citation AND competitor_id IS NOT NULL)),
  CONSTRAINT ai_citations_page_is_client CHECK (page_id IS NULL OR client_citation),
  CONSTRAINT ai_citations_source_url CHECK (source_url IS NULL OR source_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ai_citations_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_ai_citations_obs ON public.ai_citations (client_id, observation_id);
CREATE INDEX IF NOT EXISTS idx_ai_citations_domain ON public.ai_citations (client_id, cited_domain);
CREATE INDEX IF NOT EXISTS idx_ai_citations_page ON public.ai_citations (client_id, page_id) WHERE page_id IS NOT NULL;
COMMENT ON TABLE public.ai_citations IS
  'One URL cited as a source in one answer. client_citation marks the client''s own site; page_id then points at the website_pages row when the URL is one of its pages; competitor_id marks a tracked competitor''s site.';

-- ---------------------------------------------------------------------------
-- 5. Monthly reports (figures are computed; see fulfillment_compute_ai_visibility_report)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_visibility_reports (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id             uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  record_key            text NOT NULL,
  reporting_month       date NOT NULL,
  ai_platform           text NOT NULL DEFAULT 'all',
  ai_model_version      text,
  prompt_set_version    text,
  measurement_scope     text,
  prompts_tested        integer NOT NULL DEFAULT 0,
  valid_responses       integer NOT NULL DEFAULT 0,
  failed_responses      integer NOT NULL DEFAULT 0,
  brand_mentions        integer NOT NULL DEFAULT 0,
  explicit_recommendations integer NOT NULL DEFAULT 0,
  website_citations     integer NOT NULL DEFAULT 0,
  total_citations       integer NOT NULL DEFAULT 0,
  mention_rate          numeric(6,4),
  citation_share        numeric(6,4),
  average_position      numeric(6,2),
  competitor_shares     jsonb NOT NULL DEFAULT '[]'::jsonb,
  report_url            text,
  report_status         text NOT NULL DEFAULT 'draft',
  computed_at           timestamptz,
  reviewed_by           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at           timestamptz,
  data_source           text,
  source_url            text,
  first_discovered_on   date,
  last_verified_at      timestamptz,
  verification_status   text NOT NULL DEFAULT 'needs_review',
  created_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_visibility_reports_tenant_key UNIQUE (client_id, id),
  CONSTRAINT ai_visibility_reports_record_key UNIQUE (client_id, record_key),
  CONSTRAINT ai_visibility_reports_natural_key UNIQUE (client_id, reporting_month, ai_platform),
  CONSTRAINT ai_visibility_reports_month CHECK (EXTRACT(DAY FROM reporting_month) = 1),
  CONSTRAINT ai_visibility_reports_platform CHECK (ai_platform = 'all' OR ai_platform ~ '^[a-z][a-z0-9_]{1,39}$'),
  CONSTRAINT ai_visibility_reports_counts CHECK (prompts_tested >= 0 AND valid_responses >= 0 AND failed_responses >= 0
    AND brand_mentions >= 0 AND explicit_recommendations >= 0 AND website_citations >= 0 AND total_citations >= website_citations),
  CONSTRAINT ai_visibility_reports_rates CHECK ((mention_rate IS NULL OR mention_rate BETWEEN 0 AND 1)
    AND (citation_share IS NULL OR citation_share BETWEEN 0 AND 1)),
  CONSTRAINT ai_visibility_reports_shares CHECK (jsonb_typeof(competitor_shares) = 'array' AND pg_column_size(competitor_shares) <= 16384),
  CONSTRAINT ai_visibility_reports_status CHECK (report_status IN ('draft', 'reviewed', 'final')),
  CONSTRAINT ai_visibility_reports_report_url CHECK (report_url IS NULL OR report_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ai_visibility_reports_source_url CHECK (source_url IS NULL OR source_url ~ '^https?://[^\s]+$'),
  CONSTRAINT ai_visibility_reports_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
COMMENT ON TABLE public.ai_visibility_reports IS
  'Monthly AI Visibility report: one row per client, month (first day) and platform scope ("all" or a platform key). The figures are computed from the observations by fulfillment_compute_ai_visibility_report and cannot be typed in. Status: draft (computed), reviewed and final are set by a person.';

-- ---------------------------------------------------------------------------
-- 6. Triggers: updated_at, audit trail, and append-only observations
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_platforms', 'ai_prompt_sets', 'ai_tracked_questions', 'ai_visibility_runs', 'ai_visibility_reports'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
  -- The audit trail covers the records a person decides or relies on, not the
  -- bulk measurements (observations, mentions, citations), as for Local SEO.
  FOREACH t IN ARRAY ARRAY['ai_prompt_sets', 'ai_tracked_questions', 'ai_visibility_runs', 'ai_visibility_reports'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_audit ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER %1$s_audit AFTER INSERT OR UPDATE OR DELETE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit()', t);
  END LOOP;
END $$;

-- Observations, mentions and citations are never overwritten. The only update
-- allowed is the database clearing a link to a record that was deleted
-- (page_id, competitor_id, tracked_question_id, run_id set to NULL).
CREATE OR REPLACE FUNCTION public.ff_ai_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = 'public'
AS $$
DECLARE
  v_links text[] := ARRAY['page_id', 'competitor_id', 'tracked_question_id', 'run_id'];
BEGIN
  -- fulfillment_record_ai_observation completes its own row (derived counts) in
  -- the same call that inserts it; callers have no UPDATE privilege at all.
  IF TG_TABLE_NAME = 'ai_query_observations' AND current_setting('ff.ai_complete', true) = OLD.id::text THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - v_links) IS DISTINCT FROM (to_jsonb(OLD) - v_links) THEN
    RAISE EXCEPTION 'FF|CONFLICT|AI visibility observations are never overwritten. Record a new observation instead.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ff_ai_append_only() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_query_observations', 'ai_brand_mentions', 'ai_citations'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_append_only ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER %1$s_append_only BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.ff_ai_append_only()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Grants and row-level security: closed by default, read-only. No insert,
--    update or delete policy exists; writes go through the typed functions.
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_prompt_sets', 'ai_tracked_questions', 'ai_visibility_runs', 'ai_query_observations',
                           'ai_brand_mentions', 'ai_citations', 'ai_visibility_reports'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "AI Visibility staff can read" ON public.%I', t);
    EXECUTE format($p$CREATE POLICY "AI Visibility staff can read" ON public.%I FOR SELECT TO authenticated
      USING (client_id IN (SELECT public.fulfillment_module_client_ids('ai_visibility')))$p$, t);
  END LOOP;
END $$;

-- The platform lookup is global: anyone who works in Fulfillment (admin, FMM,
-- agent) can read it; client users and web designers cannot.
REVOKE ALL ON public.ai_platforms FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_platforms TO authenticated;
ALTER TABLE public.ai_platforms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Fulfillment staff can read AI platforms" ON public.ai_platforms;
CREATE POLICY "Fulfillment staff can read AI platforms" ON public.ai_platforms FOR SELECT TO authenticated
  USING (public.fulfillment_caller_kind() IS NOT NULL);

-- A small neutral starting list. None is approved for paid collection and no
-- collection method is chosen: seeding a row decides nothing.
INSERT INTO public.ai_platforms (platform_key, platform_label, model_key, model_label, sort_order, notes) VALUES
  ('chatgpt',    'ChatGPT',             'default', 'Default model', 10, 'Not yet approved for paid collection.'),
  ('google_ai',  'Google AI Overviews', 'default', 'Default model', 20, 'Not yet approved for paid collection.'),
  ('gemini',     'Gemini',              'default', 'Default model', 30, 'Not yet approved for paid collection.'),
  ('perplexity', 'Perplexity',          'default', 'Default model', 40, 'Not yet approved for paid collection.'),
  ('claude',     'Claude',              'default', 'Default model', 50, 'Not yet approved for paid collection.'),
  ('copilot',    'Microsoft Copilot',   'default', 'Default model', 60, 'Not yet approved for paid collection.')
ON CONFLICT (platform_key, model_key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 8. Typed writes. Narrow by design: one function per record type, fixed
--    fields, tenant and module checked inside. No generic update path.
--    An agent can never store anything as verified, and an agent changing a
--    verified record returns it to needs_review.
-- ---------------------------------------------------------------------------

-- The host of a URL without "www." (lower case). NULL when it is not a URL.
CREATE OR REPLACE FUNCTION public.ff_ai_host(_url text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT NULLIF(regexp_replace(lower(substring(btrim(_url) from '^[a-zA-Z][a-zA-Z0-9+.-]*://(?:[^/?#@]*@)?([^/?#:]+)')), '^www\.', ''), '');
$$;
REVOKE ALL ON FUNCTION public.ff_ai_host(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ff_ai_norm(_t text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$ SELECT lower(regexp_replace(btrim(COALESCE(_t, '')), '\s+', ' ', 'g')); $$;
REVOKE ALL ON FUNCTION public.ff_ai_norm(text) FROM PUBLIC, anon, authenticated;

-- A set of tracked questions, versioned. The same key updates the same row.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_ai_prompt_set(
  _client_id uuid, _record_key text, _name text,
  _prompt_set_version text DEFAULT NULL, _description text DEFAULT NULL, _locale text DEFAULT NULL,
  _target_market text DEFAULT NULL, _status text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  s public.ai_prompt_sets;
  v_key text := btrim(COALESCE(_record_key, ''));
  v_ver text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF length(v_key) NOT BETWEEN 3 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A prompt set needs a stable key of 3 to 200 characters.');
  END IF;
  BEGIN
    SELECT * INTO s FROM public.ai_prompt_sets WHERE client_id = _client_id AND record_key = v_key FOR UPDATE;
    IF s.id IS NULL THEN
      INSERT INTO public.ai_prompt_sets (client_id, record_key, name, prompt_set_version, description, locale, target_market, status,
        data_source, source_url, first_discovered_on, verification_status, last_verified_at, verified_by, created_by)
      VALUES (_client_id, v_key, btrim(_name), COALESCE(NULLIF(btrim(_prompt_set_version), ''), '1'), NULLIF(btrim(_description), ''),
        COALESCE(NULLIF(btrim(_locale), ''), 'en-US'), NULLIF(btrim(_target_market), ''), COALESCE(NULLIF(btrim(_status), ''), 'active'),
        _data_source, _source_url, CURRENT_DATE, COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END,
        CASE WHEN v_ver = 'verified' THEN auth.uid() END, auth.uid())
      RETURNING * INTO s;
      v_created := true;
    ELSE
      UPDATE public.ai_prompt_sets SET
        name                = COALESCE(NULLIF(btrim(_name), ''), name),
        prompt_set_version  = COALESCE(NULLIF(btrim(_prompt_set_version), ''), prompt_set_version),
        description         = COALESCE(NULLIF(btrim(_description), ''), description),
        locale              = COALESCE(NULLIF(btrim(_locale), ''), locale),
        target_market       = COALESCE(NULLIF(btrim(_target_market), ''), target_market),
        status              = COALESCE(NULLIF(btrim(_status), ''), status),
        data_source         = COALESCE(_data_source, data_source),
        source_url          = COALESCE(_source_url, source_url),
        verification_status = COALESCE(v_ver, verification_status),
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END,
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = s.id
      RETURNING * INTO s;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The prompt set is not valid (name, version and state are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This prompt set was saved by someone else at the same moment. Try again.');
  END;
  RETURN jsonb_build_object('prompt_set', to_jsonb(s), 'created', v_created);
END $$;

-- A question we track for a client. Its identity is its wording and locale: the
-- same question again updates the same row. buyer_question_id is optional.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_ai_tracked_question(
  _client_id uuid, _prompt_text text,
  _record_key text DEFAULT NULL, _locale text DEFAULT NULL, _target_market text DEFAULT NULL,
  _prompt_set_id uuid DEFAULT NULL, _buyer_question_id uuid DEFAULT NULL, _status text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  q public.ai_tracked_questions;
  v_text text := btrim(COALESCE(_prompt_text, ''));
  v_locale text := COALESCE(NULLIF(btrim(_locale), ''), 'en-US');
  v_key text;
  v_ver text;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF length(v_text) NOT BETWEEN 3 AND 1000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A tracked question is 3 to 1,000 characters.');
  END IF;
  IF _status IS NOT NULL AND btrim(_status) NOT IN ('active', 'paused', 'retired') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Status is active, paused or retired.');
  END IF;
  v_key := COALESCE(NULLIF(btrim(_record_key), ''), left('q:' || public.ff_ai_norm(v_text) || ':' || v_locale, 200));

  BEGIN
    SELECT * INTO q FROM public.ai_tracked_questions
     WHERE client_id = _client_id AND prompt_normalized = public.ff_ai_norm(v_text) AND locale = v_locale FOR UPDATE;
    IF q.id IS NULL THEN
      INSERT INTO public.ai_tracked_questions (client_id, record_key, prompt_text, locale, target_market, prompt_set_id,
        buyer_question_id, status, data_source, source_url, first_discovered_on, verification_status, last_verified_at, verified_by, created_by)
      VALUES (_client_id, v_key, v_text, v_locale, NULLIF(btrim(_target_market), ''), _prompt_set_id, _buyer_question_id,
        COALESCE(NULLIF(btrim(_status), ''), 'active'), _data_source, _source_url, CURRENT_DATE,
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END,
        CASE WHEN v_ver = 'verified' THEN auth.uid() END, auth.uid())
      RETURNING * INTO q;
      v_created := true;
    ELSE
      UPDATE public.ai_tracked_questions SET
        target_market       = COALESCE(NULLIF(btrim(_target_market), ''), target_market),
        prompt_set_id       = COALESCE(_prompt_set_id, prompt_set_id),
        buyer_question_id   = COALESCE(_buyer_question_id, buyer_question_id),
        status              = COALESCE(NULLIF(btrim(_status), ''), status),
        data_source         = COALESCE(_data_source, data_source),
        source_url          = COALESCE(_source_url, source_url),
        verification_status = COALESCE(v_ver, verification_status),
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END,
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = q.id
      RETURNING * INTO q;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The prompt set or buyer question was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The tracked question is not valid (wording, locale, key and state are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'Another tracked question of this client already uses this key, or it was saved by someone else at the same moment.');
  END;
  RETURN jsonb_build_object('tracked_question', to_jsonb(q), 'created', v_created);
END $$;

-- One run of a check: its source, the units it used and an optional cost. The
-- same run key updates the same row (a run can be completed later). Nothing is
-- budgeted or limited by this.
CREATE OR REPLACE FUNCTION public.fulfillment_record_ai_run(
  _client_id uuid, _run_key text, _source text, _unit_count integer,
  _unit_type text DEFAULT NULL, _cost_amount numeric DEFAULT NULL, _cost_currency text DEFAULT NULL,
  _run_status text DEFAULT NULL, _started_at timestamptz DEFAULT NULL, _finished_at timestamptz DEFAULT NULL,
  _notes text DEFAULT NULL, _service_key text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r public.ai_visibility_runs;
  v_key text := btrim(COALESCE(_run_key, ''));
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  IF length(v_key) NOT BETWEEN 3 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A run needs a stable key of 3 to 200 characters.');
  END IF;
  IF _cost_amount IS NOT NULL AND (_cost_currency IS NULL OR _cost_currency !~ '^[A-Z]{3}$') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A cost needs a three-letter currency code such as USD.');
  END IF;
  IF _cost_amount IS NULL AND _cost_currency IS NOT NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A currency without a cost amount is not recorded.');
  END IF;
  BEGIN
    SELECT * INTO r FROM public.ai_visibility_runs WHERE client_id = _client_id AND run_key = v_key FOR UPDATE;
    IF r.id IS NULL THEN
      INSERT INTO public.ai_visibility_runs (client_id, run_key, service_key, source, unit_type, unit_count, cost_amount, cost_currency,
        run_status, started_at, finished_at, notes, created_by)
      VALUES (_client_id, v_key, COALESCE(NULLIF(btrim(_service_key), ''), 'ai_visibility'), btrim(_source),
        COALESCE(NULLIF(btrim(_unit_type), ''), 'query'), _unit_count, _cost_amount, _cost_currency,
        COALESCE(NULLIF(btrim(_run_status), ''), 'recorded'), _started_at, _finished_at, NULLIF(btrim(_notes), ''), auth.uid())
      RETURNING * INTO r;
      v_created := true;
    ELSE
      UPDATE public.ai_visibility_runs SET
        source        = COALESCE(NULLIF(btrim(_source), ''), source),
        unit_type     = COALESCE(NULLIF(btrim(_unit_type), ''), unit_type),
        unit_count    = COALESCE(_unit_count, unit_count),
        cost_amount   = COALESCE(_cost_amount, cost_amount),
        cost_currency = COALESCE(_cost_currency, cost_currency),
        run_status    = COALESCE(NULLIF(btrim(_run_status), ''), run_status),
        started_at    = COALESCE(_started_at, started_at),
        finished_at   = COALESCE(_finished_at, finished_at),
        notes         = COALESCE(NULLIF(btrim(_notes), ''), notes)
      WHERE id = r.id
      RETURNING * INTO r;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The run is not valid (source, unit type and count, cost and currency, status and times are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This run was saved by someone else at the same moment. Try again.');
  END;
  RETURN jsonb_build_object('run', to_jsonb(r), 'created', v_created);
END $$;

-- The platform/model lookup. Admin only. Marking a platform approved for paid
-- collection records the owner's decision; nothing here starts collecting.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_ai_platform(
  _platform_key text, _platform_label text, _model_key text DEFAULT NULL, _model_label text DEFAULT NULL,
  _model_version text DEFAULT NULL, _collection_method text DEFAULT NULL,
  _approved_for_paid_collection boolean DEFAULT NULL, _is_active boolean DEFAULT NULL,
  _sort_order integer DEFAULT NULL, _notes text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.ai_platforms;
  v_model text := COALESCE(NULLIF(btrim(_model_key), ''), 'default');
  v_created boolean := false;
BEGIN
  IF auth.uid() IS NULL OR public.fulfillment_caller_kind() IS DISTINCT FROM 'admin' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only an admin can change the AI platform list.');
  END IF;
  BEGIN
    SELECT * INTO p FROM public.ai_platforms WHERE platform_key = btrim(_platform_key) AND model_key = v_model FOR UPDATE;
    IF p.id IS NULL THEN
      INSERT INTO public.ai_platforms (platform_key, platform_label, model_key, model_label, model_version, collection_method,
        approved_for_paid_collection, is_active, sort_order, notes)
      VALUES (btrim(_platform_key), btrim(_platform_label), v_model, COALESCE(NULLIF(btrim(_model_label), ''), 'Default model'),
        NULLIF(btrim(_model_version), ''), COALESCE(NULLIF(btrim(_collection_method), ''), 'not_set'),
        COALESCE(_approved_for_paid_collection, false), COALESCE(_is_active, true), COALESCE(_sort_order, 100), NULLIF(btrim(_notes), ''))
      RETURNING * INTO p;
      v_created := true;
    ELSE
      UPDATE public.ai_platforms SET
        platform_label = COALESCE(NULLIF(btrim(_platform_label), ''), platform_label),
        model_label = COALESCE(NULLIF(btrim(_model_label), ''), model_label),
        model_version = COALESCE(NULLIF(btrim(_model_version), ''), model_version),
        collection_method = COALESCE(NULLIF(btrim(_collection_method), ''), collection_method),
        approved_for_paid_collection = COALESCE(_approved_for_paid_collection, approved_for_paid_collection),
        is_active = COALESCE(_is_active, is_active),
        sort_order = COALESCE(_sort_order, sort_order),
        notes = COALESCE(NULLIF(btrim(_notes), ''), notes)
      WHERE id = p.id
      RETURNING * INTO p;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The platform is not valid (keys, labels and collection method are checked).');
  END;
  RETURN jsonb_build_object('platform', to_jsonb(p), 'created', v_created);
END $$;

-- Records ONE observation: one tracked question asked on one platform and model
-- at one time, with the brands it named and the URLs it cited. This is what a
-- collector would call later; nothing here asks a model anything.
--   * The same record key again changes nothing and returns the stored rows
--     (created = false). An observation is never overwritten.
--   * _mentions: [{name, client_mention?, competitor_id?, position?, is_recommendation?, sentiment?, context?}]
--   * _citations: [{url, title?, position?, client_citation?, page_id?, competitor_id?}]
--   * The client's own mention, its own site's citations and a competitor's
--     mention or site are recognised from the names and domains when not stated.
--   * client_mention, cited_in_answer, the citation counts and client_recommended
--     are worked out from the rows sent unless stated.
--   * A failed or empty response carries no mentions or citations.
CREATE OR REPLACE FUNCTION public.fulfillment_record_ai_observation(
  _client_id uuid, _record_key text, _tracked_question_id uuid, _ai_platform text, _snapshot_date date,
  _ai_model text DEFAULT NULL, _observed_at timestamptz DEFAULT NULL, _response_status text DEFAULT NULL,
  _ai_response text DEFAULT NULL, _ai_named_brands text DEFAULT NULL,
  _client_mention boolean DEFAULT NULL, _client_recommended boolean DEFAULT NULL,
  _brand_position integer DEFAULT NULL, _prominence text DEFAULT NULL, _sentiment text DEFAULT NULL,
  _retrieved_url text DEFAULT NULL, _mentions jsonb DEFAULT NULL, _citations jsonb DEFAULT NULL, _run_id uuid DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _provider_result_id text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  o public.ai_query_observations;
  tq public.ai_tracked_questions;
  pl public.ai_platforms;
  v_key text := btrim(COALESCE(_record_key, ''));
  v_ver text;
  v_status text := COALESCE(NULLIF(btrim(_response_status), ''), 'ok');
  v_model text := COALESCE(NULLIF(btrim(_ai_model), ''), 'default');
  v_observed timestamptz := COALESCE(_observed_at, now());
  v_mentions jsonb := COALESCE(_mentions, '[]'::jsonb);
  v_citations jsonb := COALESCE(_citations, '[]'::jsonb);
  v_brand text;
  v_client_hosts text[];
  v_client_names text[];
  e jsonb;
  v_name text; v_norm text; v_cm boolean; v_comp uuid; v_pos integer;
  v_url text; v_host text; v_ccit boolean; v_page uuid; v_n integer := 0;
  v_client_cit integer := 0; v_total_cit integer := 0; v_any_client boolean := false; v_any_rec boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF length(v_key) NOT BETWEEN 8 AND 300 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An observation needs a stable key of 8 to 300 characters.');
  END IF;

  -- Already recorded: return it unchanged.
  SELECT * INTO o FROM public.ai_query_observations WHERE client_id = _client_id AND record_key = v_key;
  IF o.id IS NOT NULL THEN
    RETURN jsonb_build_object('observation', to_jsonb(o), 'created', false,
      'mentions', COALESCE((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.created_at, m.mentioned_normalized) FROM public.ai_brand_mentions m WHERE m.observation_id = o.id), '[]'::jsonb),
      'citations', COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.citation_position NULLS LAST, c.cited_url) FROM public.ai_citations c WHERE c.observation_id = o.id), '[]'::jsonb));
  END IF;

  SELECT * INTO tq FROM public.ai_tracked_questions WHERE id = _tracked_question_id AND client_id = _client_id;
  IF tq.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The tracked question was not found for this client.');
  END IF;
  SELECT * INTO pl FROM public.ai_platforms WHERE platform_key = btrim(COALESCE(_ai_platform, '')) AND model_key = v_model AND is_active;
  IF pl.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown or inactive AI platform and model. See the platform list.');
  END IF;
  IF v_status NOT IN ('ok', 'failed', 'empty') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Response status is ok, failed or empty.');
  END IF;
  IF _snapshot_date IS NULL OR _snapshot_date > CURRENT_DATE + 1 OR _snapshot_date < DATE '2015-01-01' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The observation date cannot be in the future.');
  END IF;
  IF v_observed > now() + interval '1 day' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The observation time cannot be in the future.');
  END IF;
  IF jsonb_typeof(v_mentions) <> 'array' OR jsonb_typeof(v_citations) <> 'array'
     OR jsonb_array_length(v_mentions) > 50 OR jsonb_array_length(v_citations) > 100 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Mentions and citations are lists of at most 50 and 100 entries.');
  END IF;
  IF v_status <> 'ok' AND (jsonb_array_length(v_mentions) > 0 OR jsonb_array_length(v_citations) > 0
     OR COALESCE(_client_mention, false) OR COALESCE(_client_recommended, false) OR _brand_position IS NOT NULL) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A failed or empty response carries no mentions, citations or brand position.');
  END IF;
  IF _run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ai_visibility_runs WHERE id = _run_id AND client_id = _client_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The run was not found for this client.');
  END IF;

  SELECT COALESCE(array_agg(DISTINCT h) FILTER (WHERE h IS NOT NULL), '{}') INTO v_client_hosts FROM (
    SELECT public.ff_ai_host(c.website_url) AS h FROM public.clients c WHERE c.id = _client_id
    UNION SELECT public.ff_ai_host('https://' || d.domain) FROM public.client_domains d WHERE d.client_id = _client_id) x;
  SELECT array_remove(ARRAY[public.ff_ai_norm(c.brand_name), public.ff_ai_norm(c.name), public.ff_ai_norm(c.legal_name)], '')
    INTO v_client_names FROM public.clients c WHERE c.id = _client_id;

  BEGIN
    INSERT INTO public.ai_query_observations (client_id, record_key, tracked_question_id, platform_id, run_id, ai_platform, ai_model,
      ai_prompt, target_market, locale, snapshot_date, observed_at, response_status, ai_response, ai_named_brands, brand_position,
      prominence, sentiment, retrieved_url, data_source, source_url, provider_result_id, first_discovered_on,
      verification_status, last_verified_at, created_by)
    VALUES (_client_id, v_key, tq.id, pl.id, _run_id, pl.platform_key, pl.model_key, tq.prompt_text, tq.target_market, tq.locale,
      _snapshot_date, v_observed, v_status, _ai_response, _ai_named_brands, _brand_position,
      NULLIF(btrim(_prominence), ''), NULLIF(btrim(_sentiment), ''), _retrieved_url, _data_source, _source_url, _provider_result_id,
      CURRENT_DATE, COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
    RETURNING * INTO o;

    FOR e IN SELECT x FROM jsonb_array_elements(v_mentions) AS x LOOP
      IF jsonb_typeof(e) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(e) AS k
           WHERE k NOT IN ('name', 'client_mention', 'competitor_id', 'position', 'is_recommendation', 'sentiment', 'context')) THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Each mention is {name, client_mention, competitor_id, position, is_recommendation, sentiment, context}.');
      END IF;
      v_name := btrim(COALESCE(e ->> 'name', ''));
      v_norm := public.ff_ai_norm(v_name);
      IF v_name = '' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Every mention needs a name.');
      END IF;
      v_cm := COALESCE((e ->> 'client_mention')::boolean, v_norm = ANY (v_client_names));
      v_comp := NULL;
      IF NOT v_cm THEN
        v_comp := COALESCE((e ->> 'competitor_id')::uuid,
          (SELECT cp.id FROM public.competitors cp WHERE cp.client_id = _client_id
             AND (public.ff_ai_norm(cp.name) = v_norm OR public.ff_ai_norm(regexp_replace(cp.name, '\s*\(synthetic\)\s*$', '')) = v_norm) LIMIT 1));
      END IF;
      v_pos := (e ->> 'position')::integer;
      INSERT INTO public.ai_brand_mentions (client_id, observation_id, record_key, mentioned_name, client_mention, competitor_id,
        mention_position, is_recommendation, sentiment, context_excerpt, data_source, source_url, provider_result_id,
        first_discovered_on, verification_status, created_by)
      VALUES (_client_id, o.id, left(v_key, 280) || '#m#' || left(v_norm, 100), v_name, v_cm, v_comp, v_pos,
        COALESCE((e ->> 'is_recommendation')::boolean, false), NULLIF(btrim(e ->> 'sentiment'), ''), NULLIF(btrim(e ->> 'context'), ''),
        _data_source, _source_url, _provider_result_id, CURRENT_DATE, COALESCE(v_ver, 'needs_review'), auth.uid());
      IF v_cm THEN
        v_any_client := true;
        IF COALESCE((e ->> 'is_recommendation')::boolean, false) THEN v_any_rec := true; END IF;
      END IF;
    END LOOP;

    FOR e IN SELECT x FROM jsonb_array_elements(v_citations) AS x LOOP
      IF jsonb_typeof(e) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(e) AS k
           WHERE k NOT IN ('url', 'title', 'position', 'client_citation', 'page_id', 'competitor_id')) THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Each citation is {url, title, position, client_citation, page_id, competitor_id}.');
      END IF;
      v_url := btrim(COALESCE(e ->> 'url', ''));
      v_host := public.ff_ai_host(v_url);
      IF v_url !~ '^https?://[^[:space:]]+$' OR v_host IS NULL OR length(v_url) > 2000 THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Every citation needs a full http or https URL.');
      END IF;
      v_ccit := COALESCE((e ->> 'client_citation')::boolean, v_host = ANY (v_client_hosts));
      v_comp := NULL; v_page := NULL;
      IF v_ccit THEN
        v_page := COALESCE((e ->> 'page_id')::uuid,
          (SELECT w.id FROM public.website_pages w WHERE w.client_id = _client_id AND w.url = public.normalize_page_url(v_url) LIMIT 1));
      ELSE
        v_comp := COALESCE((e ->> 'competitor_id')::uuid,
          (SELECT cp.id FROM public.competitors cp WHERE cp.client_id = _client_id AND cp.domain IS NOT NULL
             AND (v_host = cp.domain OR v_host LIKE '%.' || cp.domain) LIMIT 1));
      END IF;
      v_n := v_n + 1;
      INSERT INTO public.ai_citations (client_id, observation_id, record_key, cited_url, cited_domain, cited_title, citation_position,
        client_citation, page_id, competitor_id, data_source, source_url, provider_result_id, first_discovered_on,
        verification_status, created_by)
      VALUES (_client_id, o.id, left(v_key, 280) || '#c#' || v_n, v_url, v_host, NULLIF(btrim(e ->> 'title'), ''),
        COALESCE((e ->> 'position')::integer, v_n), v_ccit, v_page, v_comp, _data_source, _source_url, _provider_result_id,
        CURRENT_DATE, COALESCE(v_ver, 'needs_review'), auth.uid());
      v_total_cit := v_total_cit + 1;
      IF v_ccit THEN v_client_cit := v_client_cit + 1; END IF;
    END LOOP;

    -- Worked out from the rows, unless the caller stated them. This is the one
    -- completing update the append-only rule allows, inside this call.
    PERFORM set_config('ff.ai_complete', o.id::text, true);
    UPDATE public.ai_query_observations SET
      client_mention = COALESCE(_client_mention, v_any_client),
      client_recommended = COALESCE(_client_recommended, v_any_rec),
      cited_in_answer = v_client_cit > 0,
      client_citation_count = v_client_cit,
      total_citation_count = v_total_cit
    WHERE id = o.id
    RETURNING * INTO o;
    PERFORM set_config('ff.ai_complete', '', true);
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A linked competitor or page was not found for this client.');
    WHEN check_violation OR not_null_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The observation is not valid (positions, sentiment, prominence, counts and addresses are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'The same brand or URL appears twice in this observation, or it was saved by someone else at the same moment.');
  END;

  RETURN jsonb_build_object('observation', to_jsonb(o), 'created', true,
    'mentions', COALESCE((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.created_at, m.mentioned_normalized) FROM public.ai_brand_mentions m WHERE m.observation_id = o.id), '[]'::jsonb),
    'citations', COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.citation_position NULLS LAST, c.cited_url) FROM public.ai_citations c WHERE c.observation_id = o.id), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------------------
-- 9. Computed figures. Citation share, trends and report figures are worked out
--    from the observation rows here and nowhere else.
-- ---------------------------------------------------------------------------

-- Headline figures for a period (dates inclusive). _platform NULL or 'all' means
-- every platform. brand_mentions counts answers that name the client.
CREATE OR REPLACE FUNCTION public.ff_ai_figures(_client_id uuid, _from date, _to date, _platform text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT jsonb_build_object(
    'observations',             count(*),
    'prompts_tested',           count(DISTINCT tracked_question_id),
    'valid_responses',          count(*) FILTER (WHERE response_status = 'ok'),
    'failed_responses',         count(*) FILTER (WHERE response_status = 'failed'),
    'empty_responses',          count(*) FILTER (WHERE response_status = 'empty'),
    'brand_mentions',           count(*) FILTER (WHERE client_mention),
    'explicit_recommendations', count(*) FILTER (WHERE client_recommended),
    'cited_answers',            count(*) FILTER (WHERE cited_in_answer),
    'website_citations',        COALESCE(sum(client_citation_count), 0),
    'total_citations',          COALESCE(sum(total_citation_count), 0),
    'mention_rate',             round(count(*) FILTER (WHERE client_mention)::numeric / NULLIF(count(*) FILTER (WHERE response_status = 'ok'), 0), 4),
    'citation_share',           round(COALESCE(sum(client_citation_count), 0)::numeric / NULLIF(sum(total_citation_count), 0), 4),
    'average_position',         round(avg(brand_position) FILTER (WHERE client_mention), 2))
  FROM public.ai_query_observations
  WHERE client_id = _client_id AND snapshot_date BETWEEN _from AND _to
    AND (_platform IS NULL OR _platform = 'all' OR ai_platform = _platform);
$$;
REVOKE ALL ON FUNCTION public.ff_ai_figures(uuid, date, date, text) FROM PUBLIC, anon, authenticated;

-- Share of mentions and of citations: the client, each tracked competitor and
-- everyone else, among the answers of the period that were received (status ok).
CREATE OR REPLACE FUNCTION public.ff_ai_entity_shares(_client_id uuid, _from date, _to date, _platform text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  WITH ok AS (
    SELECT id FROM public.ai_query_observations
     WHERE client_id = _client_id AND snapshot_date BETWEEN _from AND _to AND response_status = 'ok'
       AND (_platform IS NULL OR _platform = 'all' OR ai_platform = _platform)),
  m AS (
    SELECT CASE WHEN bm.client_mention THEN 'client' WHEN bm.competitor_id IS NOT NULL THEN 'competitor' ELSE 'other' END AS kind,
           bm.competitor_id, count(*)::integer AS n
      FROM public.ai_brand_mentions bm JOIN ok ON ok.id = bm.observation_id
     WHERE bm.client_id = _client_id GROUP BY 1, 2),
  c AS (
    SELECT CASE WHEN ac.client_citation THEN 'client' WHEN ac.competitor_id IS NOT NULL THEN 'competitor' ELSE 'other' END AS kind,
           ac.competitor_id, count(*)::integer AS n
      FROM public.ai_citations ac JOIN ok ON ok.id = ac.observation_id
     WHERE ac.client_id = _client_id GROUP BY 1, 2),
  k AS (SELECT kind, competitor_id FROM m UNION SELECT kind, competitor_id FROM c UNION SELECT 'client', NULL::uuid),
  tm AS (SELECT COALESCE(sum(n), 0) AS t FROM m),
  tc AS (SELECT COALESCE(sum(n), 0) AS t FROM c)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'entity_type', k.kind,
      'competitor_id', k.competitor_id,
      'name', CASE k.kind WHEN 'client' THEN (SELECT COALESCE(cl.brand_name, cl.name) FROM public.clients cl WHERE cl.id = _client_id)
                          WHEN 'competitor' THEN comp.name ELSE 'Other brands and sites' END,
      'mentions', COALESCE(m.n, 0),
      'mention_share', round(m.n::numeric / NULLIF(tm.t, 0), 4),
      'citations', COALESCE(c.n, 0),
      'citation_share', round(c.n::numeric / NULLIF(tc.t, 0), 4))
    ORDER BY CASE k.kind WHEN 'client' THEN 0 WHEN 'competitor' THEN 1 ELSE 2 END, COALESCE(c.n, 0) DESC, COALESCE(m.n, 0) DESC, comp.name), '[]'::jsonb)
  FROM k
  LEFT JOIN m ON m.kind = k.kind AND m.competitor_id IS NOT DISTINCT FROM k.competitor_id
  LEFT JOIN c ON c.kind = k.kind AND c.competitor_id IS NOT DISTINCT FROM k.competitor_id
  LEFT JOIN public.competitors comp ON comp.id = k.competitor_id AND comp.client_id = _client_id
  CROSS JOIN tm CROSS JOIN tc;
$$;
REVOKE ALL ON FUNCTION public.ff_ai_entity_shares(uuid, date, date, text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. Read functions
-- ---------------------------------------------------------------------------

-- Visibility over time: one entry per period for all platforms ("all") and one
-- per platform. _bucket is day, week or month.
CREATE OR REPLACE FUNCTION public.fulfillment_ai_visibility_trend(
  _client_id uuid, _from date, _to date, _bucket text DEFAULT 'month', _platform text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_bucket text := COALESCE(NULLIF(btrim(_bucket), ''), 'month');
  v_rows jsonb;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  IF v_bucket NOT IN ('day', 'week', 'month') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The bucket is day, week or month.');
  END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 1100 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give a period (from and to), at most about three years.');
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'period_start', t.period_start, 'ai_platform', t.platform,
      'observations', t.observations, 'valid_responses', t.valid_responses, 'failed_responses', t.failed_responses,
      'brand_mentions', t.brand_mentions, 'mention_rate', round(t.brand_mentions::numeric / NULLIF(t.valid_responses, 0), 4),
      'website_citations', t.website_citations, 'total_citations', t.total_citations,
      'citation_share', round(t.website_citations::numeric / NULLIF(t.total_citations, 0), 4),
      'average_position', t.avg_position) ORDER BY t.period_start, (t.platform <> 'all'), t.platform), '[]'::jsonb)
    INTO v_rows
  FROM (
    SELECT date_trunc(v_bucket, o.snapshot_date)::date AS period_start, COALESCE(o.ai_platform, 'all') AS platform,
           count(*) AS observations,
           count(*) FILTER (WHERE o.response_status = 'ok') AS valid_responses,
           count(*) FILTER (WHERE o.response_status = 'failed') AS failed_responses,
           count(*) FILTER (WHERE o.client_mention) AS brand_mentions,
           COALESCE(sum(o.client_citation_count), 0) AS website_citations,
           COALESCE(sum(o.total_citation_count), 0) AS total_citations,
           round(avg(o.brand_position) FILTER (WHERE o.client_mention), 2) AS avg_position
      FROM public.ai_query_observations o
     WHERE o.client_id = _client_id AND o.snapshot_date BETWEEN _from AND _to
       AND (_platform IS NULL OR _platform = 'all' OR o.ai_platform = _platform)
     GROUP BY GROUPING SETS ((date_trunc(v_bucket, o.snapshot_date)), (date_trunc(v_bucket, o.snapshot_date), o.ai_platform))
  ) t;
  RETURN jsonb_build_object('bucket', v_bucket, 'from', _from, 'to', _to, 'points', v_rows);
END $$;

-- Everything the screen's summary needs for one period.
CREATE OR REPLACE FUNCTION public.fulfillment_ai_visibility_overview(
  _client_id uuid, _from date, _to date, _platform text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_len integer;
  v_prev_to date;
  v_prev_from date;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 1100 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give a period (from and to), at most about three years.');
  END IF;
  v_len := _to - _from + 1;
  v_prev_to := _from - 1;
  v_prev_from := _from - v_len;
  RETURN jsonb_build_object(
    'client_id', _client_id, 'from', _from, 'to', _to, 'ai_platform', COALESCE(NULLIF(btrim(_platform), ''), 'all'),
    'summary', public.ff_ai_figures(_client_id, _from, _to, _platform),
    'previous_period', jsonb_build_object('from', v_prev_from, 'to', v_prev_to, 'summary', public.ff_ai_figures(_client_id, v_prev_from, v_prev_to, _platform)),
    'platforms', COALESCE((SELECT jsonb_agg(jsonb_build_object('ai_platform', p.ai_platform) || public.ff_ai_figures(_client_id, _from, _to, p.ai_platform) ORDER BY p.ai_platform)
                             FROM (SELECT DISTINCT ai_platform FROM public.ai_query_observations
                                    WHERE client_id = _client_id AND snapshot_date BETWEEN _from AND _to) p), '[]'::jsonb),
    'shares', public.ff_ai_entity_shares(_client_id, _from, _to, _platform),
    'costs', COALESCE((SELECT jsonb_agg(jsonb_build_object('source', x.source, 'unit_type', x.unit_type, 'cost_currency', x.cost_currency,
                         'runs', x.runs, 'unit_count', x.units, 'cost_amount', x.cost) ORDER BY x.source, x.cost_currency)
                         FROM (SELECT r.source, r.unit_type, r.cost_currency, count(*) AS runs, sum(r.unit_count) AS units, sum(r.cost_amount) AS cost
                                 FROM public.ai_visibility_runs r
                                WHERE r.client_id = _client_id AND r.created_at::date BETWEEN _from AND _to
                                GROUP BY r.source, r.unit_type, r.cost_currency) x), '[]'::jsonb));
END $$;

-- Each tracked question with its latest result on each platform.
CREATE OR REPLACE FUNCTION public.fulfillment_ai_tracked_question_status(_client_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
        'id', q.id, 'prompt_text', q.prompt_text, 'status', q.status, 'locale', q.locale,
        'buyer_question_id', q.buyer_question_id, 'prompt_set_id', q.prompt_set_id, 'verification_status', q.verification_status,
        'observation_count', (SELECT count(*) FROM public.ai_query_observations o WHERE o.client_id = q.client_id AND o.tracked_question_id = q.id),
        'latest', COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'ai_platform', l.ai_platform, 'ai_model', l.ai_model, 'observation_id', l.id, 'snapshot_date', l.snapshot_date,
            'observed_at', l.observed_at, 'response_status', l.response_status, 'client_mention', l.client_mention,
            'cited_in_answer', l.cited_in_answer, 'client_recommended', l.client_recommended, 'brand_position', l.brand_position,
            'prominence', l.prominence, 'sentiment', l.sentiment) ORDER BY l.ai_platform)
          FROM (SELECT DISTINCT ON (o.ai_platform) o.* FROM public.ai_query_observations o
                 WHERE o.client_id = q.client_id AND o.tracked_question_id = q.id
                 ORDER BY o.ai_platform, o.snapshot_date DESC, o.observed_at DESC, o.id) l), '[]'::jsonb))
      ORDER BY q.status, q.prompt_text)
    FROM public.ai_tracked_questions q WHERE q.client_id = _client_id), '[]'::jsonb);
END $$;

-- ---------------------------------------------------------------------------
-- 11. Monthly reports: computed, then reviewed by a person
-- ---------------------------------------------------------------------------

-- Works out one month's figures from the observations and stores them. The
-- same month and platform again recomputes the same row and puts it back to
-- draft. A final report is never recomputed. Nothing is typed in by hand.
CREATE OR REPLACE FUNCTION public.fulfillment_compute_ai_visibility_report(
  _client_id uuid, _reporting_month date, _ai_platform text DEFAULT NULL,
  _prompt_set_version text DEFAULT NULL, _measurement_scope text DEFAULT NULL, _report_url text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r public.ai_visibility_reports;
  v_platform text := COALESCE(NULLIF(btrim(_ai_platform), ''), 'all');
  v_to date;
  f jsonb;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  IF _reporting_month IS NULL OR EXTRACT(DAY FROM _reporting_month) <> 1 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The reporting month must be the first day of a month, for example 2026-11-01.');
  END IF;
  IF _reporting_month > CURRENT_DATE OR _reporting_month < DATE '2015-01-01' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The reporting month cannot be in the future.');
  END IF;
  IF v_platform <> 'all' AND NOT EXISTS (SELECT 1 FROM public.ai_platforms WHERE platform_key = v_platform) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown AI platform.');
  END IF;
  v_to := (_reporting_month + interval '1 month' - interval '1 day')::date;
  f := public.ff_ai_figures(_client_id, _reporting_month, v_to, v_platform);
  IF (f ->> 'observations')::integer = 0 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'There are no observations for this month and platform, so there is nothing to report.');
  END IF;
  BEGIN
    SELECT * INTO r FROM public.ai_visibility_reports
     WHERE client_id = _client_id AND reporting_month = _reporting_month AND ai_platform = v_platform FOR UPDATE;
    IF r.id IS NOT NULL AND r.report_status = 'final' THEN
      PERFORM public.ff_fail('CONFLICT', 'This report is final and cannot be recomputed.');
    END IF;
    IF r.id IS NULL THEN
      INSERT INTO public.ai_visibility_reports (client_id, record_key, reporting_month, ai_platform, prompt_set_version, measurement_scope,
        prompts_tested, valid_responses, failed_responses, brand_mentions, explicit_recommendations, website_citations, total_citations,
        mention_rate, citation_share, average_position, competitor_shares, report_url, report_status, computed_at, data_source,
        first_discovered_on, created_by)
      VALUES (_client_id, 'ai-report:' || to_char(_reporting_month, 'YYYY-MM') || ':' || v_platform, _reporting_month, v_platform,
        NULLIF(btrim(_prompt_set_version), ''), NULLIF(btrim(_measurement_scope), ''),
        (f ->> 'prompts_tested')::integer, (f ->> 'valid_responses')::integer, (f ->> 'failed_responses')::integer,
        (f ->> 'brand_mentions')::integer, (f ->> 'explicit_recommendations')::integer, (f ->> 'website_citations')::integer,
        (f ->> 'total_citations')::integer, (f ->> 'mention_rate')::numeric, (f ->> 'citation_share')::numeric,
        (f ->> 'average_position')::numeric, public.ff_ai_entity_shares(_client_id, _reporting_month, v_to, v_platform),
        _report_url, 'draft', now(), 'computed_from_observations', CURRENT_DATE, auth.uid())
      RETURNING * INTO r;
      v_created := true;
    ELSE
      UPDATE public.ai_visibility_reports SET
        prompt_set_version = COALESCE(NULLIF(btrim(_prompt_set_version), ''), prompt_set_version),
        measurement_scope = COALESCE(NULLIF(btrim(_measurement_scope), ''), measurement_scope),
        prompts_tested = (f ->> 'prompts_tested')::integer, valid_responses = (f ->> 'valid_responses')::integer,
        failed_responses = (f ->> 'failed_responses')::integer, brand_mentions = (f ->> 'brand_mentions')::integer,
        explicit_recommendations = (f ->> 'explicit_recommendations')::integer, website_citations = (f ->> 'website_citations')::integer,
        total_citations = (f ->> 'total_citations')::integer, mention_rate = (f ->> 'mention_rate')::numeric,
        citation_share = (f ->> 'citation_share')::numeric, average_position = (f ->> 'average_position')::numeric,
        competitor_shares = public.ff_ai_entity_shares(_client_id, _reporting_month, v_to, v_platform),
        report_url = COALESCE(_report_url, report_url),
        report_status = 'draft', reviewed_by = NULL, reviewed_at = NULL, computed_at = now(),
        verification_status = 'needs_review'
      WHERE id = r.id
      RETURNING * INTO r;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The report is not valid.');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This report was saved by someone else at the same moment. Try again.');
  END;
  RETURN jsonb_build_object('report', to_jsonb(r), 'created', v_created);
END $$;

-- A person reviews or finalizes a report (draft -> reviewed -> final), or sends
-- a reviewed one back to draft. An agent cannot. A final report does not move.
CREATE OR REPLACE FUNCTION public.fulfillment_set_ai_report_status(_client_id uuid, _report_id uuid, _report_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r public.ai_visibility_reports;
  v_to text := btrim(COALESCE(_report_status, ''));
BEGIN
  PERFORM public.ff_require_module(_client_id, 'ai_visibility');
  PERFORM public.ff_require_person('review an AI Visibility report');
  IF v_to NOT IN ('draft', 'reviewed', 'final') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Status is draft, reviewed or final.');
  END IF;
  SELECT * INTO r FROM public.ai_visibility_reports WHERE id = _report_id AND client_id = _client_id FOR UPDATE;
  IF r.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The report was not found for this client.');
  END IF;
  IF r.report_status = 'final' AND v_to <> 'final' THEN
    PERFORM public.ff_fail('CONFLICT', 'A final report cannot be changed.');
  END IF;
  IF (r.report_status = 'draft' AND v_to = 'final') THEN
    PERFORM public.ff_fail('CONFLICT', 'Review the report before making it final.');
  END IF;
  UPDATE public.ai_visibility_reports SET
    report_status = v_to,
    reviewed_by = CASE WHEN v_to = 'draft' THEN NULL ELSE auth.uid() END,
    reviewed_at = CASE WHEN v_to = 'draft' THEN NULL ELSE now() END,
    verification_status = CASE WHEN v_to IN ('reviewed', 'final') THEN 'verified' ELSE 'needs_review' END,
    last_verified_at = CASE WHEN v_to IN ('reviewed', 'final') THEN now() ELSE last_verified_at END
  WHERE id = r.id
  RETURNING * INTO r;
  RETURN jsonb_build_object('report', to_jsonb(r));
END $$;

-- ---------------------------------------------------------------------------
-- 12. Verification rule (Part A) also covers the two records a person edits
-- ---------------------------------------------------------------------------
-- Prompt sets and tracked questions join the guarded tables: a substantive
-- change by a person resets a verified record, an agent's change always does.
-- Observations, mentions, citations and reports are not edited, so they need no guard.
CREATE OR REPLACE FUNCTION public.ff_record_type_for_table(_table_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT CASE _table_name
    WHEN 'keywords'                  THEN 'keyword'
    WHEN 'technical_seo_issues'      THEN 'technical_seo_issue'
    WHEN 'website_pages'             THEN 'website_page'
    WHEN 'buyer_questions'           THEN 'buyer_question'
    WHEN 'authority_entities'        THEN 'authority_entity'
    WHEN 'authority_entity_profiles' THEN 'authority_profile'
    WHEN 'authority_memberships'     THEN 'authority_membership'
    WHEN 'authority_credentials'     THEN 'authority_credential'
    WHEN 'business_citations'        THEN 'business_citation'
    WHEN 'maps_listings'             THEN 'maps_listing'
    WHEN 'media_features'            THEN 'media_feature'
    WHEN 'authority_projects'        THEN 'authority_project'
    WHEN 'authority_reviews'         THEN 'authority_review'
    WHEN 'backlinks'                 THEN 'backlink'
    WHEN 'authority_opportunities'   THEN 'authority_opportunity'
    WHEN 'client_domains'            THEN 'client_domain'
    WHEN 'marketing_tools'           THEN 'tool'
    WHEN 'ai_prompt_sets'            THEN 'ai_prompt_set'
    WHEN 'ai_tracked_questions'      THEN 'ai_tracked_question'
  END;
$$;

INSERT INTO public.fulfillment_verification_rules (table_name, column_name, reason) VALUES
  ('ai_prompt_sets',       'data_source',         'Label of where the record came from; not a claim about the business.'),
  ('ai_prompt_sets',       'first_discovered_on', 'Date we first saw the record; bookkeeping.'),
  ('ai_prompt_sets',       'created_by',          'Who created the row; bookkeeping.'),
  ('ai_prompt_sets',       'created_at',          'When the row was created; bookkeeping.'),
  ('ai_prompt_sets',       'description',         'Internal description of the set.'),
  ('ai_tracked_questions', 'data_source',         'Label of where the record came from; not a claim about the business.'),
  ('ai_tracked_questions', 'first_discovered_on', 'Date we first saw the record; bookkeeping.'),
  ('ai_tracked_questions', 'created_by',          'Who created the row; bookkeeping.'),
  ('ai_tracked_questions', 'created_at',          'When the row was created; bookkeeping.'),
  ('ai_tracked_questions', 'record_key',          'Internal key; says nothing about the business.')
ON CONFLICT (table_name, column_name) DO NOTHING;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_prompt_sets', 'ai_tracked_questions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_agent_edit_guard', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.ff_agent_edit_demotes_verified()',
      t || '_agent_edit_guard', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 13. Function privileges
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fulfillment_upsert_ai_prompt_set(uuid, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_ai_tracked_question(uuid, text, text, text, text, uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_ai_run(uuid, text, text, integer, text, numeric, text, text, timestamptz, timestamptz, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_ai_platform(text, text, text, text, text, text, boolean, boolean, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_ai_observation(uuid, text, uuid, text, date, text, timestamptz, text, text, text, boolean, boolean, integer, text, text, text, jsonb, jsonb, uuid, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_ai_visibility_trend(uuid, date, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_ai_visibility_overview(uuid, date, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_ai_tracked_question_status(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_compute_ai_visibility_report(uuid, date, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_set_ai_report_status(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_ai_prompt_set(uuid, text, text, text, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_ai_tracked_question(uuid, text, text, text, text, uuid, uuid, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_ai_run(uuid, text, text, integer, text, numeric, text, text, timestamptz, timestamptz, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_ai_platform(text, text, text, text, text, text, boolean, boolean, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_ai_observation(uuid, text, uuid, text, date, text, timestamptz, text, text, text, boolean, boolean, integer, text, text, text, jsonb, jsonb, uuid, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_ai_visibility_trend(uuid, date, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_ai_visibility_overview(uuid, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_ai_tracked_question_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_compute_ai_visibility_report(uuid, date, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_set_ai_report_status(uuid, uuid, text) TO authenticated;
