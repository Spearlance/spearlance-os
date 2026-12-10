-- Fulfillment Phase 4.1: SEO Workbook.
--
-- Keyword identity (public.keywords) is separate from ranking history
-- (public.serp_snapshots, existing). Competitors keep their existing table and
-- gain identity and provenance columns; observations over time, keyword gaps
-- and technical issues are new tables. Location pages and blogs are NOT new
-- tables: they are rows of the canonical page inventory (public.website_pages,
-- page_type), linked to services and service areas by the Phase 2 joins.
--
-- Additive only. No existing column, key, policy or trigger is changed or
-- removed. Existing tables gain nullable columns and extra read policies.
-- New tables are closed by default: no anonymous access, read-only through RLS
-- for staff and agents assigned to the client while its SEO module is active,
-- writes only through the typed functions at the end of this file.
--
-- Applied to Dev only. Production needs a separate approval.
-- Down: supabase/migrations/down/20261210180000_fulfillment_seo_workbook.down.sql
-- Test: supabase/migrations/tests/20261210180000_fulfillment_seo_workbook.test.sql

-- ---------------------------------------------------------------------------
-- 0. Shared helpers for the Phase 4 typed write functions
-- ---------------------------------------------------------------------------

-- Fails unless the caller may work on this client and the module is active.
CREATE OR REPLACE FUNCTION public.ff_require_module(_client_id uuid, _module_key text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  IF NOT public.has_fulfillment_module(_client_id, _module_key) THEN
    PERFORM public.ff_fail('MODULE_DISABLED', 'This module is not active for the client.');
  END IF;
END $$;

-- The verification status a caller may store. Nothing is "verified" by
-- default, and an agent account can never mark its own record verified.
CREATE OR REPLACE FUNCTION public.ff_verification_for_caller(_status text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v text := COALESCE(NULLIF(btrim(_status), ''), 'needs_review');
BEGIN
  IF v NOT IN ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown verification status.');
  END IF;
  IF v = 'verified' AND public.fulfillment_caller_kind() = 'agent' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can mark a record verified.');
  END IF;
  RETURN v;
END $$;

REVOKE ALL ON FUNCTION public.ff_require_module(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_verification_for_caller(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Keywords: one row per tracked query in one search context
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.keywords (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  keyword             text NOT NULL,
  keyword_normalized  text GENERATED ALWAYS AS (lower(regexp_replace(btrim(keyword), '\s+', ' ', 'g'))) STORED,
  search_engine       text NOT NULL DEFAULT 'google',
  device              text NOT NULL DEFAULT 'desktop',
  locale              text NOT NULL DEFAULT 'en-US',
  target_market       text NOT NULL DEFAULT '',
  keyword_intent      text NOT NULL DEFAULT 'unknown',
  status              text NOT NULL DEFAULT 'tracked',
  target_url_raw      text,
  data_source         text,
  source_url          text,
  provider_result_id  text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT keywords_tenant_key UNIQUE (client_id, id),
  CONSTRAINT keywords_natural_key UNIQUE (client_id, keyword_normalized, search_engine, locale, target_market, device),
  CONSTRAINT keywords_text CHECK (length(btrim(keyword)) BETWEEN 1 AND 300),
  CONSTRAINT keywords_engine CHECK (search_engine IN ('google', 'bing', 'youtube', 'other')),
  CONSTRAINT keywords_device CHECK (device IN ('desktop', 'mobile', 'not_applicable')),
  CONSTRAINT keywords_market_lower CHECK (target_market = lower(btrim(target_market))),
  CONSTRAINT keywords_intent CHECK (keyword_intent IN
    ('informational', 'navigational', 'commercial', 'transactional', 'local', 'unknown')),
  CONSTRAINT keywords_status CHECK (status IN ('tracked', 'candidate', 'paused', 'retired')),
  CONSTRAINT keywords_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS keywords_client_record_key
  ON public.keywords (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.keywords IS
  'A tracked search query in one context (engine, locale, market, device). Positions over time live in serp_snapshots, never here.';
COMMENT ON COLUMN public.keywords.target_market IS
  'Lower-case market label, for example "concord nh". Empty string means not location-specific.';

DROP TRIGGER IF EXISTS update_keywords_updated_at ON public.keywords;
CREATE TRIGGER update_keywords_updated_at
  BEFORE UPDATE ON public.keywords
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Which page should rank for a keyword. Verified or a proposal; never implied.
CREATE TABLE IF NOT EXISTS public.keyword_target_pages (
  client_id      uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  keyword_id     uuid NOT NULL,
  page_id        uuid NOT NULL,
  relation_state text NOT NULL DEFAULT 'proposed',
  data_source    text,
  created_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (keyword_id, page_id),
  CONSTRAINT keyword_target_pages_keyword_fk FOREIGN KEY (client_id, keyword_id)
    REFERENCES public.keywords (client_id, id) ON DELETE CASCADE,
  CONSTRAINT keyword_target_pages_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE,
  CONSTRAINT keyword_target_pages_state CHECK (relation_state IN ('verified', 'proposed'))
);
CREATE INDEX IF NOT EXISTS idx_keyword_target_pages_page ON public.keyword_target_pages (client_id, page_id);

-- ---------------------------------------------------------------------------
-- 2. serp_snapshots (existing): link to the keyword, add search context
--    The existing unique key (client_id, keyword, snapshot_date) is unchanged,
--    so one position per keyword text per day still holds for current writers.
-- ---------------------------------------------------------------------------
ALTER TABLE public.serp_snapshots
  ADD COLUMN IF NOT EXISTS keyword_id         uuid,
  ADD COLUMN IF NOT EXISTS device             text,
  ADD COLUMN IF NOT EXISTS locale             text,
  ADD COLUMN IF NOT EXISTS data_source        text,
  ADD COLUMN IF NOT EXISTS provider_result_id text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'serp_snapshots_keyword_fk') THEN
    ALTER TABLE public.serp_snapshots ADD CONSTRAINT serp_snapshots_keyword_fk
      FOREIGN KEY (client_id, keyword_id) REFERENCES public.keywords (client_id, id) ON DELETE SET NULL (keyword_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'serp_snapshots_device') THEN
    ALTER TABLE public.serp_snapshots ADD CONSTRAINT serp_snapshots_device
      CHECK (device IS NULL OR device IN ('desktop', 'mobile', 'not_applicable'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_serp_snapshots_keyword_id
  ON public.serp_snapshots (client_id, keyword_id, snapshot_date DESC) WHERE keyword_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. competitors (existing): identity and provenance; observations over time
-- ---------------------------------------------------------------------------
ALTER TABLE public.competitors
  ADD COLUMN IF NOT EXISTS domain              text,
  ADD COLUMN IF NOT EXISTS competitor_type     text,
  ADD COLUMN IF NOT EXISTS data_source         text,
  ADD COLUMN IF NOT EXISTS source_url          text,
  ADD COLUMN IF NOT EXISTS provider_result_id  text,
  ADD COLUMN IF NOT EXISTS first_discovered_on date,
  ADD COLUMN IF NOT EXISTS last_verified_at    timestamptz,
  ADD COLUMN IF NOT EXISTS verification_status text,
  ADD COLUMN IF NOT EXISTS record_key          text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'competitors_tenant_key') THEN
    ALTER TABLE public.competitors ADD CONSTRAINT competitors_tenant_key UNIQUE (client_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'competitors_domain_format') THEN
    ALTER TABLE public.competitors ADD CONSTRAINT competitors_domain_format
      CHECK (domain IS NULL OR (domain = lower(domain) AND domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'competitors_type') THEN
    ALTER TABLE public.competitors ADD CONSTRAINT competitors_type
      CHECK (competitor_type IS NULL OR competitor_type IN
        ('direct', 'organic_search', 'local_pack', 'paid_search', 'aspirational', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'competitors_verification_status') THEN
    ALTER TABLE public.competitors ADD CONSTRAINT competitors_verification_status
      CHECK (verification_status IS NULL OR verification_status IN
        ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS competitors_client_record_key
  ON public.competitors (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_competitors_client_domain
  ON public.competitors (client_id, domain) WHERE domain IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.competitor_observations (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id                  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  competitor_id              uuid NOT NULL,
  snapshot_date              date NOT NULL,
  estimated_organic_keywords integer,
  estimated_organic_traffic  numeric,
  shared_keywords            integer,
  average_position           numeric,
  data_source                text NOT NULL DEFAULT 'manual',
  provider_result_id         text,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT competitor_observations_competitor_fk FOREIGN KEY (client_id, competitor_id)
    REFERENCES public.competitors (client_id, id) ON DELETE CASCADE,
  CONSTRAINT competitor_observations_unique UNIQUE (client_id, competitor_id, snapshot_date, data_source),
  CONSTRAINT competitor_observations_non_negative CHECK (
    COALESCE(estimated_organic_keywords, 0) >= 0 AND COALESCE(estimated_organic_traffic, 0) >= 0
    AND COALESCE(shared_keywords, 0) >= 0 AND COALESCE(average_position, 1) > 0)
);

-- A query a competitor ranks for and the client does not (or ranks worse for).
CREATE TABLE IF NOT EXISTS public.competitor_keyword_gaps (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  competitor_id       uuid,
  competitor_domain   text NOT NULL,
  keyword             text NOT NULL,
  keyword_normalized  text GENERATED ALWAYS AS (lower(regexp_replace(btrim(keyword), '\s+', ' ', 'g'))) STORED,
  search_engine       text NOT NULL DEFAULT 'google',
  device              text NOT NULL DEFAULT 'desktop',
  locale              text NOT NULL DEFAULT 'en-US',
  target_market       text NOT NULL DEFAULT '',
  snapshot_date       date NOT NULL,
  organic_position    integer,
  search_volume       integer,
  keyword_difficulty  numeric,
  cpc                 numeric,
  cpc_currency        text NOT NULL DEFAULT 'USD',
  keyword_intent_text text,
  relevance           text,
  data_source         text,
  source_url          text,
  provider_result_id  text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'provider_reported',
  record_key          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT competitor_keyword_gaps_tenant_key UNIQUE (client_id, id),
  CONSTRAINT competitor_keyword_gaps_competitor_fk FOREIGN KEY (client_id, competitor_id)
    REFERENCES public.competitors (client_id, id) ON DELETE SET NULL (competitor_id),
  CONSTRAINT competitor_keyword_gaps_natural_key UNIQUE
    (client_id, keyword_normalized, competitor_domain, search_engine, locale, target_market, device, snapshot_date),
  CONSTRAINT competitor_keyword_gaps_domain CHECK (competitor_domain = lower(competitor_domain) AND competitor_domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  CONSTRAINT competitor_keyword_gaps_device CHECK (device IN ('desktop', 'mobile', 'not_applicable')),
  CONSTRAINT competitor_keyword_gaps_currency CHECK (cpc_currency ~ '^[A-Z]{3}$'),
  CONSTRAINT competitor_keyword_gaps_relevance CHECK (relevance IS NULL OR relevance IN ('high', 'medium', 'low', 'not_relevant')),
  CONSTRAINT competitor_keyword_gaps_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE INDEX IF NOT EXISTS idx_competitor_keyword_gaps_client_date
  ON public.competitor_keyword_gaps (client_id, snapshot_date DESC);

-- ---------------------------------------------------------------------------
-- 4. Technical SEO issues: one row per issue type per affected address
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.technical_seo_issues (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  issue_type          text NOT NULL,
  affected_url        text NOT NULL DEFAULT '',
  h1                  text,
  http_status         integer,
  on_page_score       numeric,
  seo_severity        text NOT NULL DEFAULT 'medium',
  issue_state         text NOT NULL DEFAULT 'open',
  snapshot_date       date NOT NULL DEFAULT CURRENT_DATE,
  resolved_on         date,
  notes               text,
  data_source         text,
  source_url          text,
  provider_result_id  text,
  first_discovered_on date NOT NULL DEFAULT CURRENT_DATE,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT technical_seo_issues_tenant_key UNIQUE (client_id, id),
  CONSTRAINT technical_seo_issues_natural_key UNIQUE (client_id, issue_type, affected_url),
  CONSTRAINT technical_seo_issues_type CHECK (issue_type ~ '^[a-z0-9_]{3,80}$'),
  CONSTRAINT technical_seo_issues_url CHECK (affected_url = '' OR affected_url = public.normalize_page_url(affected_url)),
  CONSTRAINT technical_seo_issues_severity CHECK (seo_severity IN ('critical', 'high', 'medium', 'low', 'info')),
  CONSTRAINT technical_seo_issues_state CHECK (issue_state IN ('open', 'in_progress', 'resolved', 'ignored', 'regressed')),
  CONSTRAINT technical_seo_issues_resolved CHECK ((issue_state = 'resolved') = (resolved_on IS NOT NULL)),
  CONSTRAINT technical_seo_issues_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS technical_seo_issues_client_record_key
  ON public.technical_seo_issues (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_technical_seo_issues_client_state
  ON public.technical_seo_issues (client_id, issue_state, seo_severity);
COMMENT ON COLUMN public.technical_seo_issues.affected_url IS
  'Normalized address of the affected page (see normalize_page_url). Empty string means the issue is site-wide.';

DROP TRIGGER IF EXISTS update_technical_seo_issues_updated_at ON public.technical_seo_issues;
CREATE TRIGGER update_technical_seo_issues_updated_at
  BEFORE UPDATE ON public.technical_seo_issues
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.technical_seo_issue_pages (
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  issue_id   uuid NOT NULL,
  page_id    uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issue_id, page_id),
  CONSTRAINT technical_seo_issue_pages_issue_fk FOREIGN KEY (client_id, issue_id)
    REFERENCES public.technical_seo_issues (client_id, id) ON DELETE CASCADE,
  CONSTRAINT technical_seo_issue_pages_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_technical_seo_issue_pages_page ON public.technical_seo_issue_pages (client_id, page_id);

-- ---------------------------------------------------------------------------
-- 5. seo_reports (existing): search context and provenance
-- ---------------------------------------------------------------------------
ALTER TABLE public.seo_reports
  ADD COLUMN IF NOT EXISTS search_engine       text,
  ADD COLUMN IF NOT EXISTS target_market       text,
  ADD COLUMN IF NOT EXISTS measurement_scope   text,
  ADD COLUMN IF NOT EXISTS organic_clicks      integer,
  ADD COLUMN IF NOT EXISTS organic_impressions integer,
  ADD COLUMN IF NOT EXISTS rankings_dataset_id text,
  ADD COLUMN IF NOT EXISTS data_source         text,
  ADD COLUMN IF NOT EXISTS source_url          text,
  ADD COLUMN IF NOT EXISTS first_discovered_on date,
  ADD COLUMN IF NOT EXISTS last_verified_at    timestamptz,
  ADD COLUMN IF NOT EXISTS verification_status text,
  ADD COLUMN IF NOT EXISTS record_key          text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'seo_reports_verification_status') THEN
    ALTER TABLE public.seo_reports ADD CONSTRAINT seo_reports_verification_status
      CHECK (verification_status IS NULL OR verification_status IN
        ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS seo_reports_client_record_key
  ON public.seo_reports (client_id, record_key) WHERE record_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Grants and row-level security
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.keywords, public.keyword_target_pages, public.competitor_observations,
              public.competitor_keyword_gaps, public.technical_seo_issues, public.technical_seo_issue_pages
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.keywords, public.keyword_target_pages, public.competitor_observations,
                public.competitor_keyword_gaps, public.technical_seo_issues, public.technical_seo_issue_pages
  TO authenticated;

ALTER TABLE public.keywords                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.keyword_target_pages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competitor_observations   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competitor_keyword_gaps   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technical_seo_issues      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technical_seo_issue_pages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "SEO staff can read keywords" ON public.keywords;
CREATE POLICY "SEO staff can read keywords" ON public.keywords FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));
DROP POLICY IF EXISTS "SEO staff can read keyword target pages" ON public.keyword_target_pages;
CREATE POLICY "SEO staff can read keyword target pages" ON public.keyword_target_pages FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));
DROP POLICY IF EXISTS "SEO staff can read competitor observations" ON public.competitor_observations;
CREATE POLICY "SEO staff can read competitor observations" ON public.competitor_observations FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));
DROP POLICY IF EXISTS "SEO staff can read competitor keyword gaps" ON public.competitor_keyword_gaps;
CREATE POLICY "SEO staff can read competitor keyword gaps" ON public.competitor_keyword_gaps FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));
DROP POLICY IF EXISTS "SEO staff can read technical issues" ON public.technical_seo_issues;
CREATE POLICY "SEO staff can read technical issues" ON public.technical_seo_issues FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));
DROP POLICY IF EXISTS "SEO staff can read technical issue pages" ON public.technical_seo_issue_pages;
CREATE POLICY "SEO staff can read technical issue pages" ON public.technical_seo_issue_pages FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));

-- Existing tables: one extra read policy each, so an agent assigned to the
-- client can read the workbook's existing data while the SEO module is active.
-- The existing policies (clients and staff) are untouched.
DROP POLICY IF EXISTS "Fulfillment SEO callers can read competitors" ON public.competitors;
CREATE POLICY "Fulfillment SEO callers can read competitors" ON public.competitors FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));
DROP POLICY IF EXISTS "Fulfillment SEO callers can read seo reports" ON public.seo_reports;
CREATE POLICY "Fulfillment SEO callers can read seo reports" ON public.seo_reports FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));
DROP POLICY IF EXISTS "Fulfillment SEO callers can read serp snapshots" ON public.serp_snapshots;
CREATE POLICY "Fulfillment SEO callers can read serp snapshots" ON public.serp_snapshots FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('seo')));

-- ---------------------------------------------------------------------------
-- 7. Typed writes. Narrow by design: one function per record type, fixed
--    fields, tenant and module checked inside. No generic update path.
-- ---------------------------------------------------------------------------

-- Creates or updates a keyword in one search context. The same context again
-- updates the same row. _target_page_ids, when given, replaces the keyword's
-- target pages (at most 20; pages must belong to the same client). A link set
-- by an agent is a proposal; the same link set by a person becomes verified.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_keyword(
  _client_id uuid, _keyword text,
  _search_engine text DEFAULT 'google', _device text DEFAULT 'desktop', _locale text DEFAULT 'en-US',
  _target_market text DEFAULT '', _keyword_intent text DEFAULT NULL, _status text DEFAULT NULL,
  _target_page_ids uuid[] DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  k public.keywords;
  v_norm text := lower(regexp_replace(btrim(COALESCE(_keyword, '')), '\s+', ' ', 'g'));
  v_market text := lower(btrim(COALESCE(_target_market, '')));
  v_ver text;
  v_created boolean := false;
  v_state text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'seo');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF _target_page_ids IS NOT NULL AND cardinality(_target_page_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A keyword can have at most 20 target pages.');
  END IF;

  BEGIN
    SELECT * INTO k FROM public.keywords
     WHERE client_id = _client_id AND keyword_normalized = v_norm AND search_engine = _search_engine
       AND locale = _locale AND target_market = v_market AND device = _device
     FOR UPDATE;
    IF k.id IS NULL THEN
      INSERT INTO public.keywords (client_id, keyword, search_engine, device, locale, target_market, keyword_intent, status,
        data_source, source_url, first_discovered_on, verification_status, last_verified_at, created_by)
      VALUES (_client_id, btrim(_keyword), _search_engine, _device, _locale, v_market, COALESCE(_keyword_intent, 'unknown'),
        COALESCE(_status, 'tracked'), _data_source, _source_url, CURRENT_DATE, COALESCE(v_ver, 'needs_review'),
        CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO k;
      v_created := true;
    ELSE
      UPDATE public.keywords SET
        keyword_intent      = COALESCE(_keyword_intent, keyword_intent),
        status              = COALESCE(_status, status),
        data_source         = COALESCE(_data_source, data_source),
        source_url          = COALESCE(_source_url, source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = k.id
      RETURNING * INTO k;
    END IF;

    IF _target_page_ids IS NOT NULL THEN
      v_state := CASE WHEN public.fulfillment_caller_kind() = 'agent' THEN 'proposed' ELSE 'verified' END;
      DELETE FROM public.keyword_target_pages WHERE keyword_id = k.id AND NOT (page_id = ANY (_target_page_ids));
      INSERT INTO public.keyword_target_pages (client_id, keyword_id, page_id, relation_state, data_source, created_by)
      SELECT _client_id, k.id, p, v_state, _data_source, auth.uid() FROM unnest(_target_page_ids) AS p
      ON CONFLICT (keyword_id, page_id) DO UPDATE SET relation_state = 'verified'
        WHERE EXCLUDED.relation_state = 'verified';
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A target page was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The keyword is not valid (text, search engine, device, intent and status are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This keyword was saved by someone else at the same moment. Try again.');
  END;

  RETURN jsonb_build_object('keyword', to_jsonb(k), 'created', v_created,
    'target_pages', COALESCE((SELECT jsonb_agg(jsonb_build_object('page_id', page_id, 'relation_state', relation_state))
                                FROM public.keyword_target_pages WHERE keyword_id = k.id), '[]'::jsonb));
END $$;

-- Creates or updates a technical issue. Identity is issue type + affected
-- address (blank address = site-wide). Reporting a resolved issue again as
-- open marks it "regressed" so a returning problem is visible.
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_technical_issue(
  _client_id uuid, _issue_type text, _affected_url text DEFAULT NULL,
  _seo_severity text DEFAULT NULL, _issue_state text DEFAULT NULL,
  _http_status integer DEFAULT NULL, _h1 text DEFAULT NULL, _on_page_score numeric DEFAULT NULL,
  _notes text DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _verification_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  i public.technical_seo_issues;
  v_url text := '';
  v_ver text;
  v_state text := _issue_state;
  v_created boolean := false;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'seo');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  IF NULLIF(btrim(COALESCE(_affected_url, '')), '') IS NOT NULL THEN
    v_url := public.normalize_page_url(_affected_url);
    IF v_url IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The affected address must be a full http or https URL.');
    END IF;
  END IF;

  BEGIN
    SELECT * INTO i FROM public.technical_seo_issues
     WHERE client_id = _client_id AND issue_type = _issue_type AND affected_url = v_url
     FOR UPDATE;
    IF i.id IS NULL THEN
      v_state := COALESCE(v_state, 'open');
      INSERT INTO public.technical_seo_issues (client_id, issue_type, affected_url, h1, http_status, on_page_score,
        seo_severity, issue_state, resolved_on, notes, data_source, source_url, verification_status, last_verified_at, created_by)
      VALUES (_client_id, _issue_type, v_url, _h1, _http_status, _on_page_score, COALESCE(_seo_severity, 'medium'), v_state,
        CASE WHEN v_state = 'resolved' THEN CURRENT_DATE END, _notes, _data_source, _source_url,
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END, auth.uid())
      RETURNING * INTO i;
      v_created := true;
    ELSE
      IF v_state = 'open' AND i.issue_state = 'resolved' THEN
        v_state := 'regressed';
      END IF;
      v_state := COALESCE(v_state, i.issue_state);
      UPDATE public.technical_seo_issues SET
        h1                  = COALESCE(_h1, h1),
        http_status         = COALESCE(_http_status, http_status),
        on_page_score       = COALESCE(_on_page_score, on_page_score),
        seo_severity        = COALESCE(_seo_severity, seo_severity),
        issue_state         = v_state,
        resolved_on         = CASE WHEN v_state = 'resolved' THEN COALESCE(resolved_on, CURRENT_DATE) END,
        snapshot_date       = CURRENT_DATE,
        notes               = COALESCE(_notes, notes),
        data_source         = COALESCE(_data_source, data_source),
        source_url          = COALESCE(_source_url, source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END
      WHERE id = i.id
      RETURNING * INTO i;
    END IF;

    -- Link to the canonical page when the address is one we already hold.
    IF v_url <> '' THEN
      INSERT INTO public.technical_seo_issue_pages (client_id, issue_id, page_id)
      SELECT _client_id, i.id, p.id FROM public.website_pages p WHERE p.client_id = _client_id AND p.url = v_url
      ON CONFLICT (issue_id, page_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The issue is not valid (type, severity, state and address are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This issue was saved by someone else at the same moment. Try again.');
  END;

  RETURN jsonb_build_object('issue', to_jsonb(i), 'created', v_created,
    'page_ids', COALESCE((SELECT jsonb_agg(page_id) FROM public.technical_seo_issue_pages WHERE issue_id = i.id), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_upsert_keyword(uuid, text, text, text, text, text, text, text, uuid[], text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_upsert_technical_issue(uuid, text, text, text, text, integer, text, numeric, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_keyword(uuid, text, text, text, text, text, text, text, uuid[], text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_technical_issue(uuid, text, text, text, text, integer, text, numeric, text, text, text, text) TO authenticated;
