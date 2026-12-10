-- Fulfillment Phase 2: canonical pages, services, service areas and the
-- AEO Buyer Question data model.
--
-- Additive only. Existing columns, keys, policies and triggers on
-- website_pages, services and client_locations are untouched; they gain
-- nullable columns and extra unique keys. Every new table is closed by
-- default: no anonymous access, read-only for logged-in staff through RLS,
-- writes through the service role only (typed write paths come later).
--
-- Applied to Dev only. Production needs a separate approval.
-- Down: supabase/migrations/down/20261210140000_fulfillment_canonical_data.down.sql
-- Test: supabase/migrations/tests/20261210140000_fulfillment_canonical_data.test.sql

-- ---------------------------------------------------------------------------
-- 0. Shared vocabulary and URL identity rule
-- ---------------------------------------------------------------------------

-- One written rule for page identity. A page URL is stored normalized:
--   * scheme and host lower-cased; the host is kept as given (www is NOT
--     stripped, so a microsite or a second host stays a distinct page)
--   * default ports and the #fragment removed
--   * trailing slash removed, except for the site root
--   * the query string is kept (it can select distinct content)
-- Redirects and old addresses are recorded in website_page_aliases instead of
-- being folded into the key.
CREATE OR REPLACE FUNCTION public.normalize_page_url(_url text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = 'public'
AS $$
DECLARE
  m text[];
  v_scheme text; v_host text; v_path text; v_query text;
BEGIN
  IF _url IS NULL OR btrim(_url) = '' THEN
    RETURN NULL;
  END IF;
  m := regexp_match(btrim(_url), '^(https?)://([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$', 'i');
  IF m IS NULL THEN
    RETURN NULL;
  END IF;
  v_scheme := lower(m[1]);
  v_host   := lower(m[2]);
  v_host   := regexp_replace(v_host, CASE v_scheme WHEN 'https' THEN ':443$' ELSE ':80$' END, '');
  v_path   := COALESCE(m[3], '');
  v_query  := COALESCE(m[4], '');
  IF v_path = '' THEN
    v_path := '/';
  ELSIF v_path <> '/' THEN
    v_path := regexp_replace(v_path, '/+$', '');
  END IF;
  IF v_query = '?' THEN
    v_query := '';
  END IF;
  RETURN v_scheme || '://' || v_host || v_path || v_query;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_page_url(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_page_url(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. website_pages: canonical page identity and provenance (extends)
-- ---------------------------------------------------------------------------
ALTER TABLE public.website_pages
  ADD COLUMN IF NOT EXISTS url                   text,
  ADD COLUMN IF NOT EXISTS canonical_url         text,
  ADD COLUMN IF NOT EXISTS h1                    text,
  ADD COLUMN IF NOT EXISTS http_status           integer,
  ADD COLUMN IF NOT EXISTS index_status          text,
  ADD COLUMN IF NOT EXISTS page_type             text,
  ADD COLUMN IF NOT EXISTS content_status        text,
  ADD COLUMN IF NOT EXISTS classification_status text,
  ADD COLUMN IF NOT EXISTS discovery_method      text,
  ADD COLUMN IF NOT EXISTS published_on          date,
  ADD COLUMN IF NOT EXISTS content_topic         text,
  ADD COLUMN IF NOT EXISTS data_source           text,
  ADD COLUMN IF NOT EXISTS source_url            text,
  ADD COLUMN IF NOT EXISTS provider_result_id    text,
  ADD COLUMN IF NOT EXISTS first_discovered_on   date,
  ADD COLUMN IF NOT EXISTS last_verified_at      timestamptz,
  ADD COLUMN IF NOT EXISTS verification_status   text,
  ADD COLUMN IF NOT EXISTS record_key            text;

COMMENT ON COLUMN public.website_pages.url IS
  'Normalized address of this page (see normalize_page_url). The page identity for Fulfillment. page_path and its unique key are unchanged.';
COMMENT ON COLUMN public.website_pages.canonical_url IS
  'The canonical address the page itself declares. May point at a different page, so it is not unique.';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'website_pages_tenant_key') THEN
    ALTER TABLE public.website_pages ADD CONSTRAINT website_pages_tenant_key UNIQUE (client_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'website_pages_url_normalized') THEN
    ALTER TABLE public.website_pages ADD CONSTRAINT website_pages_url_normalized
      CHECK (url IS NULL OR url = public.normalize_page_url(url));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'website_pages_index_status') THEN
    ALTER TABLE public.website_pages ADD CONSTRAINT website_pages_index_status
      CHECK (index_status IS NULL OR index_status IN ('indexed', 'not_indexed', 'blocked', 'unknown'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'website_pages_verification_status') THEN
    ALTER TABLE public.website_pages ADD CONSTRAINT website_pages_verification_status
      CHECK (verification_status IS NULL OR verification_status IN
        ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS website_pages_client_url_key
  ON public.website_pages (client_id, url) WHERE url IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS website_pages_client_record_key
  ON public.website_pages (client_id, record_key) WHERE record_key IS NOT NULL;

-- Old and alternative addresses of a page (redirect sources, previous URLs).
CREATE TABLE IF NOT EXISTS public.website_page_aliases (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  page_id     uuid NOT NULL,
  alias_url   text NOT NULL,
  reason      text NOT NULL DEFAULT 'previous_url',
  observed_at timestamptz NOT NULL DEFAULT now(),
  data_source text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_page_aliases_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE,
  CONSTRAINT website_page_aliases_unique UNIQUE (client_id, alias_url),
  CONSTRAINT website_page_aliases_normalized CHECK (alias_url = public.normalize_page_url(alias_url)),
  CONSTRAINT website_page_aliases_reason CHECK (reason IN ('previous_url', 'redirect', 'duplicate', 'tracking_variant'))
);
CREATE INDEX IF NOT EXISTS idx_website_page_aliases_page ON public.website_page_aliases (client_id, page_id);

-- ---------------------------------------------------------------------------
-- 2. services: slug, lifecycle, target page, provenance (extends)
-- ---------------------------------------------------------------------------
ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS slug                text,
  ADD COLUMN IF NOT EXISTS status              text,
  ADD COLUMN IF NOT EXISTS target_page_id      uuid,
  ADD COLUMN IF NOT EXISTS data_source         text,
  ADD COLUMN IF NOT EXISTS last_verified_at    timestamptz,
  ADD COLUMN IF NOT EXISTS verification_status text,
  ADD COLUMN IF NOT EXISTS record_key          text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_tenant_key') THEN
    ALTER TABLE public.services ADD CONSTRAINT services_tenant_key UNIQUE (client_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_status') THEN
    ALTER TABLE public.services ADD CONSTRAINT services_status
      CHECK (status IS NULL OR status IN ('active', 'paused', 'retired'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_slug_format') THEN
    ALTER TABLE public.services ADD CONSTRAINT services_slug_format
      CHECK (slug IS NULL OR slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_verification_status') THEN
    ALTER TABLE public.services ADD CONSTRAINT services_verification_status
      CHECK (verification_status IS NULL OR verification_status IN
        ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_target_page_fk') THEN
    -- Same-client page only. Deleting the page clears the pointer, not the service.
    ALTER TABLE public.services ADD CONSTRAINT services_target_page_fk
      FOREIGN KEY (client_id, target_page_id)
      REFERENCES public.website_pages (client_id, id) ON DELETE SET NULL (target_page_id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS services_client_slug_key
  ON public.services (client_id, slug) WHERE slug IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.service_slug_aliases (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  service_id uuid NOT NULL,
  alias_slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_slug_aliases_service_fk FOREIGN KEY (client_id, service_id)
    REFERENCES public.services (client_id, id) ON DELETE CASCADE,
  CONSTRAINT service_slug_aliases_unique UNIQUE (client_id, alias_slug),
  CONSTRAINT service_slug_aliases_format CHECK (alias_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

-- ---------------------------------------------------------------------------
-- 3. service_areas: the markets a client sells into (new; Decision D4)
--    client_service_locations (service x city, unused) is left untouched.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_locations_tenant_key') THEN
    ALTER TABLE public.client_locations ADD CONSTRAINT client_locations_tenant_key UNIQUE (client_id, id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.service_areas (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  name                text NOT NULL,
  market_type         text NOT NULL DEFAULT 'city',
  country             text NOT NULL DEFAULT 'US',
  region              text,
  city                text,
  postal_code         text,
  status              text NOT NULL DEFAULT 'active',
  client_location_id  uuid,
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text,
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_areas_tenant_key UNIQUE (client_id, id),
  CONSTRAINT service_areas_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT service_areas_market_type CHECK (market_type IN
    ('neighborhood', 'city', 'county', 'metro', 'region', 'state', 'national')),
  CONSTRAINT service_areas_status CHECK (status IN ('active', 'paused', 'retired')),
  CONSTRAINT service_areas_verification_status CHECK (verification_status IS NULL OR verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale')),
  CONSTRAINT service_areas_location_fk FOREIGN KEY (client_id, client_location_id)
    REFERENCES public.client_locations (client_id, id) ON DELETE SET NULL (client_location_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS service_areas_natural_key
  ON public.service_areas (client_id, market_type, country, COALESCE(lower(region), ''), COALESCE(lower(city), ''), lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS service_areas_client_record_key
  ON public.service_areas (client_id, record_key) WHERE record_key IS NOT NULL;

DROP TRIGGER IF EXISTS update_service_areas_updated_at ON public.service_areas;
CREATE TRIGGER update_service_areas_updated_at
  BEFORE UPDATE ON public.service_areas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- 4. Page relations. A link is either verified or a proposal; never implied.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.website_page_services (
  client_id      uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  page_id        uuid NOT NULL,
  service_id     uuid NOT NULL,
  relation_state text NOT NULL DEFAULT 'verified',
  data_source    text,
  created_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_id, service_id),
  CONSTRAINT website_page_services_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE,
  CONSTRAINT website_page_services_service_fk FOREIGN KEY (client_id, service_id)
    REFERENCES public.services (client_id, id) ON DELETE CASCADE,
  CONSTRAINT website_page_services_state CHECK (relation_state IN ('verified', 'proposed'))
);
CREATE INDEX IF NOT EXISTS idx_website_page_services_client ON public.website_page_services (client_id, service_id);

CREATE TABLE IF NOT EXISTS public.website_page_service_areas (
  client_id       uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  page_id         uuid NOT NULL,
  service_area_id uuid NOT NULL,
  relation_state  text NOT NULL DEFAULT 'verified',
  data_source     text,
  created_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_id, service_area_id),
  CONSTRAINT website_page_service_areas_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE,
  CONSTRAINT website_page_service_areas_area_fk FOREIGN KEY (client_id, service_area_id)
    REFERENCES public.service_areas (client_id, id) ON DELETE CASCADE,
  CONSTRAINT website_page_service_areas_state CHECK (relation_state IN ('verified', 'proposed'))
);
CREATE INDEX IF NOT EXISTS idx_website_page_service_areas_client ON public.website_page_service_areas (client_id, service_area_id);

-- ---------------------------------------------------------------------------
-- 5. Buyer journey stages: five fixed stages (Decision D5). Global lookup.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.buyer_journey_stages (
  key         text PRIMARY KEY,
  label       text NOT NULL,
  description text,
  sort_order  integer NOT NULL UNIQUE
);

INSERT INTO public.buyer_journey_stages (key, label, description, sort_order) VALUES
  ('problem_awareness',   'Problem Awareness',   'The buyer notices a problem and tries to understand it.',     1),
  ('solution_discovery',  'Solution Discovery',  'The buyer learns what kinds of solution exist.',              2),
  ('provider_comparison', 'Provider Comparison', 'The buyer compares providers and options.',                   3),
  ('purchase_decision',   'Purchase Decision',   'The buyer decides whether, when and with whom to proceed.',   4),
  ('post_purchase',       'Post-Purchase',       'The buyer has bought and has follow-on questions.',           5)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 6. Buyer questions: stable identity. Evidence and evaluations are separate
--    dated facts (section 7), never overwritten.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.buyer_questions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  question_text       text NOT NULL,
  -- Exact-wording identity only: case and whitespace. No similarity matching.
  normalized_question text GENERATED ALWAYS AS (lower(regexp_replace(btrim(question_text), '\s+', ' ', 'g'))) STORED,
  locale              text NOT NULL DEFAULT 'en-US',
  intent              text,
  stage_key           text REFERENCES public.buyer_journey_stages(key),
  client_stage_text   text,
  topic               text,
  priority            text,
  status              text NOT NULL DEFAULT 'active',
  data_source         text,
  source_url          text,
  first_discovered_on date,
  last_verified_at    timestamptz,
  verification_status text,
  record_key          text,
  source_lineage      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT buyer_questions_tenant_key UNIQUE (client_id, id),
  CONSTRAINT buyer_questions_text_not_blank CHECK (length(btrim(question_text)) > 0),
  CONSTRAINT buyer_questions_intent CHECK (intent IS NULL OR intent IN
    ('informational', 'commercial', 'transactional', 'navigational', 'local')),
  CONSTRAINT buyer_questions_priority CHECK (priority IS NULL OR priority IN ('low', 'medium', 'high')),
  CONSTRAINT buyer_questions_status CHECK (status IN ('active', 'archived')),
  CONSTRAINT buyer_questions_verification_status CHECK (verification_status IS NULL OR verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale')),
  CONSTRAINT buyer_questions_lineage_object CHECK (jsonb_typeof(source_lineage) = 'object')
);

COMMENT ON COLUMN public.buyer_questions.stage_key IS
  'One of the five fixed stages. NULL means not yet staged; it is shown as such, not guessed.';
COMMENT ON COLUMN public.buyer_questions.client_stage_text IS
  'The client-specific stage wording from the source, kept verbatim. Not a second taxonomy.';
COMMENT ON COLUMN public.buyer_questions.source_lineage IS
  'Where the record came from (for example ClickUp task, list and field ids). Lineage only; nothing reads it as a key.';

CREATE UNIQUE INDEX IF NOT EXISTS buyer_questions_natural_key
  ON public.buyer_questions (client_id, normalized_question, locale, COALESCE(intent, ''));
CREATE UNIQUE INDEX IF NOT EXISTS buyer_questions_client_record_key
  ON public.buyer_questions (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_buyer_questions_client_stage ON public.buyer_questions (client_id, stage_key);

DROP TRIGGER IF EXISTS update_buyer_questions_updated_at ON public.buyer_questions;
CREATE TRIGGER update_buyer_questions_updated_at
  BEFORE UPDATE ON public.buyer_questions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- 7. Evidence (how we know the question is asked) and evaluations (how well
--    it is answered, at a point in time). Both are append-only facts.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.buyer_question_evidence (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id          uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  question_id        uuid NOT NULL,
  evidence_type      text NOT NULL,
  original_wording   text,
  source_description text,
  source_url         text,
  observed_on        date,
  data_source        text,
  provider_result_id text,
  evidence_ref       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT buyer_question_evidence_question_fk FOREIGN KEY (client_id, question_id)
    REFERENCES public.buyer_questions (client_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_question_evidence_type CHECK (evidence_type IN ('heard', 'searched', 'inferred')),
  CONSTRAINT buyer_question_evidence_ref_object CHECK (jsonb_typeof(evidence_ref) = 'object')
);
CREATE INDEX IF NOT EXISTS idx_buyer_question_evidence_question ON public.buyer_question_evidence (client_id, question_id);

CREATE TABLE IF NOT EXISTS public.buyer_question_evaluations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id          uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  question_id        uuid NOT NULL,
  evaluated_at       timestamptz NOT NULL DEFAULT now(),
  coverage           text NOT NULL,
  answer_score       smallint,
  rationale          text,
  current_answer     text,
  recommended_answer text,
  method             text,
  method_version     text,
  evaluated_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT buyer_question_evaluations_question_fk FOREIGN KEY (client_id, question_id)
    REFERENCES public.buyer_questions (client_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_question_evaluations_coverage CHECK (coverage IN ('unanswered', 'partial', 'adequate', 'needs_review')),
  CONSTRAINT buyer_question_evaluations_score CHECK (answer_score IS NULL OR answer_score BETWEEN 0 AND 4)
);
CREATE INDEX IF NOT EXISTS idx_buyer_question_evaluations_latest
  ON public.buyer_question_evaluations (client_id, question_id, evaluated_at DESC, created_at DESC);

-- ---------------------------------------------------------------------------
-- 8. Buyer question relations: to the canonical page, service and market.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.buyer_question_pages (
  client_id      uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  question_id    uuid NOT NULL,
  page_id        uuid NOT NULL,
  relation_type  text NOT NULL DEFAULT 'answers',
  relation_state text NOT NULL DEFAULT 'verified',
  data_source    text,
  created_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, page_id),
  CONSTRAINT buyer_question_pages_question_fk FOREIGN KEY (client_id, question_id)
    REFERENCES public.buyer_questions (client_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_question_pages_page_fk FOREIGN KEY (client_id, page_id)
    REFERENCES public.website_pages (client_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_question_pages_type CHECK (relation_type IN ('answers', 'partially_answers', 'candidate')),
  CONSTRAINT buyer_question_pages_state CHECK (relation_state IN ('verified', 'proposed'))
);
CREATE INDEX IF NOT EXISTS idx_buyer_question_pages_page ON public.buyer_question_pages (client_id, page_id);

CREATE TABLE IF NOT EXISTS public.buyer_question_services (
  client_id      uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  question_id    uuid NOT NULL,
  service_id     uuid NOT NULL,
  relation_state text NOT NULL DEFAULT 'verified',
  data_source    text,
  created_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, service_id),
  CONSTRAINT buyer_question_services_question_fk FOREIGN KEY (client_id, question_id)
    REFERENCES public.buyer_questions (client_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_question_services_service_fk FOREIGN KEY (client_id, service_id)
    REFERENCES public.services (client_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_question_services_state CHECK (relation_state IN ('verified', 'proposed'))
);
CREATE INDEX IF NOT EXISTS idx_buyer_question_services_service ON public.buyer_question_services (client_id, service_id);

CREATE TABLE IF NOT EXISTS public.buyer_question_service_areas (
  client_id       uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  question_id     uuid NOT NULL,
  service_area_id uuid NOT NULL,
  relation_state  text NOT NULL DEFAULT 'verified',
  data_source     text,
  created_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, service_area_id),
  CONSTRAINT buyer_question_service_areas_question_fk FOREIGN KEY (client_id, question_id)
    REFERENCES public.buyer_questions (client_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_question_service_areas_area_fk FOREIGN KEY (client_id, service_area_id)
    REFERENCES public.service_areas (client_id, id) ON DELETE CASCADE,
  CONSTRAINT buyer_question_service_areas_state CHECK (relation_state IN ('verified', 'proposed'))
);
CREATE INDEX IF NOT EXISTS idx_buyer_question_service_areas_area ON public.buyer_question_service_areas (client_id, service_area_id);

-- ---------------------------------------------------------------------------
-- 9. Current state of each question, derived from the dated facts.
--    coverage_state is 'unknown' when no evaluation exists: an unevaluated
--    question is not a confirmed gap. security_invoker: the caller's own
--    row-level permissions apply.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.buyer_question_current
WITH (security_invoker = true) AS
SELECT
  q.id,
  q.client_id,
  q.question_text,
  q.locale,
  q.intent,
  q.stage_key,
  q.client_stage_text,
  q.topic,
  q.priority,
  q.status,
  q.data_source,
  q.verification_status,
  q.last_verified_at,
  q.record_key,
  q.created_at,
  q.updated_at,
  COALESCE(e.coverage, 'unknown')  AS coverage_state,
  e.answer_score,
  e.rationale                      AS evaluation_rationale,
  e.current_answer,
  e.recommended_answer,
  e.evaluated_at                   AS last_evaluated_at,
  e.method                         AS evaluation_method,
  e.method_version                 AS evaluation_method_version,
  ev.evidence_count,
  ev.strongest_evidence_type,
  ev.last_observed_on
FROM public.buyer_questions q
LEFT JOIN LATERAL (
  SELECT x.coverage, x.answer_score, x.rationale, x.current_answer, x.recommended_answer,
         x.evaluated_at, x.method, x.method_version
  FROM public.buyer_question_evaluations x
  WHERE x.client_id = q.client_id AND x.question_id = q.id
  ORDER BY x.evaluated_at DESC, x.created_at DESC, x.id DESC
  LIMIT 1
) e ON true
LEFT JOIN LATERAL (
  SELECT count(*)::integer AS evidence_count,
         CASE min(CASE y.evidence_type WHEN 'heard' THEN 1 WHEN 'searched' THEN 2 ELSE 3 END)
           WHEN 1 THEN 'heard' WHEN 2 THEN 'searched' WHEN 3 THEN 'inferred' END AS strongest_evidence_type,
         max(y.observed_on) AS last_observed_on
  FROM public.buyer_question_evidence y
  WHERE y.client_id = q.client_id AND y.question_id = q.id
) ev ON true;

-- ---------------------------------------------------------------------------
-- 10. Audit trail on the new canonical tables (existing audit function).
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS service_areas_audit ON public.service_areas;
CREATE TRIGGER service_areas_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.service_areas
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

DROP TRIGGER IF EXISTS buyer_questions_audit ON public.buyer_questions;
CREATE TRIGGER buyer_questions_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.buyer_questions
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

-- ---------------------------------------------------------------------------
-- 11. Grants and row-level security. Closed by default, read-only for staff.
--     Shared records (aliases, service areas, page relations): any admin, or
--     an FMM assigned to the client. Buyer question records: the same people,
--     and only while the client's AEO module is active.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.website_page_aliases, public.service_slug_aliases, public.service_areas,
              public.website_page_services, public.website_page_service_areas,
              public.buyer_journey_stages, public.buyer_questions,
              public.buyer_question_evidence, public.buyer_question_evaluations,
              public.buyer_question_pages, public.buyer_question_services,
              public.buyer_question_service_areas, public.buyer_question_current
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.website_page_aliases, public.service_slug_aliases, public.service_areas,
                public.website_page_services, public.website_page_service_areas,
                public.buyer_journey_stages, public.buyer_questions,
                public.buyer_question_evidence, public.buyer_question_evaluations,
                public.buyer_question_pages, public.buyer_question_services,
                public.buyer_question_service_areas, public.buyer_question_current
  TO authenticated;

-- Set-returning forms of the two access checks, for use in policies. A policy
-- written as "client_id IN (SELECT ...)" is worked out once per query; calling
-- the check directly would run it once per row (measured: 2,000 questions took
-- about 1.4 s per row-wise check against about 15 ms this way). The rule itself
-- still lives only in can_access_fulfillment and has_fulfillment_module.
CREATE OR REPLACE FUNCTION public.fulfillment_client_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT c.id FROM public.clients c
  WHERE public.can_access_fulfillment(auth.uid(), c.id);
$$;

CREATE OR REPLACE FUNCTION public.fulfillment_module_client_ids(_module_key text)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT cfm.client_id FROM public.client_fulfillment_modules cfm
  WHERE cfm.module_key = _module_key
    AND public.has_fulfillment_module(cfm.client_id, _module_key);
$$;

REVOKE ALL ON FUNCTION public.fulfillment_client_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_module_client_ids(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_client_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_module_client_ids(text) TO authenticated, service_role;

ALTER TABLE public.website_page_aliases          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_slug_aliases          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_areas                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_page_services         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_page_service_areas    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_journey_stages          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_questions               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_question_evidence       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_question_evaluations    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_question_pages          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_question_services       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_question_service_areas  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Fulfillment staff can read page aliases" ON public.website_page_aliases;
CREATE POLICY "Fulfillment staff can read page aliases"
  ON public.website_page_aliases FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));

DROP POLICY IF EXISTS "Fulfillment staff can read service slug aliases" ON public.service_slug_aliases;
CREATE POLICY "Fulfillment staff can read service slug aliases"
  ON public.service_slug_aliases FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));

DROP POLICY IF EXISTS "Fulfillment staff can read service areas" ON public.service_areas;
CREATE POLICY "Fulfillment staff can read service areas"
  ON public.service_areas FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));

DROP POLICY IF EXISTS "Fulfillment staff can read page services" ON public.website_page_services;
CREATE POLICY "Fulfillment staff can read page services"
  ON public.website_page_services FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));

DROP POLICY IF EXISTS "Fulfillment staff can read page service areas" ON public.website_page_service_areas;
CREATE POLICY "Fulfillment staff can read page service areas"
  ON public.website_page_service_areas FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));

DROP POLICY IF EXISTS "Fulfillment staff can read buyer journey stages" ON public.buyer_journey_stages;
CREATE POLICY "Fulfillment staff can read buyer journey stages"
  ON public.buyer_journey_stages FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'fmm'::public.app_role)
  );

DROP POLICY IF EXISTS "AEO staff can read buyer questions" ON public.buyer_questions;
CREATE POLICY "AEO staff can read buyer questions"
  ON public.buyer_questions FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('aeo')));

DROP POLICY IF EXISTS "AEO staff can read buyer question evidence" ON public.buyer_question_evidence;
CREATE POLICY "AEO staff can read buyer question evidence"
  ON public.buyer_question_evidence FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('aeo')));

DROP POLICY IF EXISTS "AEO staff can read buyer question evaluations" ON public.buyer_question_evaluations;
CREATE POLICY "AEO staff can read buyer question evaluations"
  ON public.buyer_question_evaluations FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('aeo')));

DROP POLICY IF EXISTS "AEO staff can read buyer question pages" ON public.buyer_question_pages;
CREATE POLICY "AEO staff can read buyer question pages"
  ON public.buyer_question_pages FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('aeo')));

DROP POLICY IF EXISTS "AEO staff can read buyer question services" ON public.buyer_question_services;
CREATE POLICY "AEO staff can read buyer question services"
  ON public.buyer_question_services FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('aeo')));

DROP POLICY IF EXISTS "AEO staff can read buyer question service areas" ON public.buyer_question_service_areas;
CREATE POLICY "AEO staff can read buyer question service areas"
  ON public.buyer_question_service_areas FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('aeo')));
