-- Fulfillment Phase 5: monitoring contract v2 and the automation registry.
--
-- Owner decisions this file implements:
--   * Reuse the existing collector. "Do not create or activate a second daily
--     website monitoring routine." Nothing in this file runs, schedules or
--     activates anything. It only changes what SpearlanceOS will ACCEPT and
--     how it stores it.
--   * "Checks that have not been performed must remain unknown or not tested.
--     A partially tested website must not appear fully verified."
--   * SpearlanceOS is "our central inventory of fulfillment automations,
--     regardless of where those automations execute", and "Recording a routine
--     must not automatically activate it."
--   * "Do not duplicate existing records or introduce multiple autonomous
--     writers for the same data."
--
-- What this file does:
--   1. monitored_sites: which website belongs to which client, with ONE
--      canonical address, its platform and the other hosts that are the same
--      site. A health report for a site that is not mapped here and active is
--      refused. Nothing creates or guesses a mapping.
--   2. Health report contract v2 on fulfillment_record_health_check:
--      idempotent submissions, an append-only history (website_health_reports),
--      several entry points per site, collection validity (an untrusted run is
--      neither a pass nor a failure), same-day recovery, and coverage.
--   3. website_check_types (the catalogue of checks and how often each should
--      run) and website_check_results (checks that do not run daily).
--   4. automation_routines becomes the registry: purpose, platform, code
--      location, trigger, schedule, clients, sources, destinations, access,
--      cost, failure behaviour, dependencies, and a registry status that
--      separates documented / verified active / proposed / paused. Run history
--      in automation_routine_runs.
--
-- Pre-existing objects changed (all additive unless stated):
--   website_health_checks  + site_id, entry_points, collection_status,
--       collection_reason, collection_failed, last_collection_failed_at,
--       confirmed, last_submission_id, last_observed_at, first_failed_at,
--       recovered_at, worst_state_today, and three generated columns
--       (fully_tested, coverage_label, health_summary).
--   automation_routines    + 20 columns, 6 checks, 2 triggers; the row
--       'duda-daily-monitor' gets its documented schedule; the row
--       'website-health-daily' gets a note. No row changes state.
--   fulfillment_record_health_check: the 7-argument form is DROPPED and
--       replaced by one function with 7 more optional arguments. Calls written
--       for the old form still work, with two behaviour changes:
--         - the site must be an active monitored site of the client
--           (MAPPING_MISSING otherwise);
--         - findings are kept per check: a check that is tested again replaces
--           its own findings (before: any non-empty list replaced all, and an
--           empty list kept all).
--   fulfillment_report_routine_run: the 4-argument form is DROPPED and replaced
--       by one function with 11 more optional arguments. Old calls still work.
--
-- Applied to Dev only. Production needs a separate approval.
-- Requires: every Fulfillment migration up to 20261211110000.
-- Down: supabase/migrations/down/20261211130000_fulfillment_monitoring_registry.down.sql
-- Test: supabase/migrations/tests/20261211130000_fulfillment_monitoring_registry.test.sql

-- ---------------------------------------------------------------------------
-- 0. Small helpers
-- ---------------------------------------------------------------------------

-- Host of an http(s) URL in lower case, without port. NULL when not a URL.
CREATE OR REPLACE FUNCTION public.ff_url_host(_url text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT lower(substring(btrim(_url) FROM '^[Hh][Tt][Tt][Pp][Ss]?://([^/:?#@[:space:]]+)'));
$$;

-- example.com <-> www.example.com
CREATE OR REPLACE FUNCTION public.ff_twin_host(_host text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT CASE WHEN _host LIKE 'www.%' THEN substring(_host FROM 5) ELSE 'www.' || _host END;
$$;

-- A short list of plain lower-case host names.
CREATE OR REPLACE FUNCTION public.ff_valid_hosts(_hosts text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT _hosts IS NOT NULL AND cardinality(_hosts) <= 10
     AND NOT EXISTS (SELECT 1 FROM unnest(_hosts) AS h
                      WHERE h IS NULL OR h <> lower(h) OR length(h) > 253 OR h !~ '^[a-z0-9.-]+\.[a-z]{2,}$');
$$;

-- pass / warn / fail / unknown as a number, to find the worse of two.
CREATE OR REPLACE FUNCTION public.ff_check_rank(_state text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT CASE _state WHEN 'fail' THEN 3 WHEN 'warn' THEN 2 WHEN 'pass' THEN 1 ELSE 0 END;
$$;

REVOKE ALL ON FUNCTION public.ff_url_host(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ff_twin_host(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ff_valid_hosts(text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ff_check_rank(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ff_url_host(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ff_twin_host(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ff_valid_hosts(text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ff_check_rank(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. Monitored sites: canonical identity, independent of the site builder
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.monitored_sites (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  site_url            text NOT NULL,
  platform            text NOT NULL DEFAULT 'unknown',
  platform_site_id    text,
  domain_id           uuid,
  alternate_hosts     text[] NOT NULL DEFAULT '{}',
  monitoring_state    text NOT NULL DEFAULT 'proposed',
  state_changed_at    timestamptz,
  state_changed_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes               text,
  data_source         text,
  source_url          text,
  last_verified_at    timestamptz,
  verification_status text NOT NULL DEFAULT 'needs_review',
  verified_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT monitored_sites_tenant_key UNIQUE (client_id, id),
  CONSTRAINT monitored_sites_natural_key UNIQUE (client_id, site_url),
  CONSTRAINT monitored_sites_domain_fk FOREIGN KEY (client_id, domain_id)
    REFERENCES public.client_domains (client_id, id) ON DELETE SET NULL (domain_id),
  CONSTRAINT monitored_sites_site CHECK (site_url = public.normalize_page_url(site_url) AND site_url ~ '^https?://[^/]+/$'),
  CONSTRAINT monitored_sites_platform CHECK (platform IN
    ('duda', 'astro', 'wordpress', 'webflow', 'shopify', 'custom', 'other', 'unknown')),
  CONSTRAINT monitored_sites_platform_site_id CHECK (platform_site_id IS NULL OR
    (platform_site_id = btrim(platform_site_id) AND length(platform_site_id) BETWEEN 1 AND 200)),
  CONSTRAINT monitored_sites_alternate_hosts CHECK (public.ff_valid_hosts(alternate_hosts)),
  CONSTRAINT monitored_sites_state CHECK (monitoring_state IN ('proposed', 'active', 'paused', 'retired')),
  CONSTRAINT monitored_sites_notes CHECK (notes IS NULL OR length(notes) <= 2000),
  CONSTRAINT monitored_sites_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS monitored_sites_platform_site
  ON public.monitored_sites (platform, platform_site_id) WHERE platform_site_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_monitored_sites_host ON public.monitored_sites (public.ff_url_host(site_url));
COMMENT ON TABLE public.monitored_sites IS
  'Which website belongs to which client: one canonical root, its platform and the hosts that are the same site. A health report is accepted only for a site recorded here as active. A row here does not start any monitoring.';
COMMENT ON COLUMN public.monitored_sites.site_url IS 'Canonical site root, normalized, for example https://www.example.com/.';
COMMENT ON COLUMN public.monitored_sites.platform_site_id IS 'The site id at the platform (for example the Duda site id). An id, never a credential.';
COMMENT ON COLUMN public.monitored_sites.alternate_hosts IS
  'Other hosts that are legitimately this site (known redirects, a second domain). The apex/www twin of the canonical host always counts and need not be listed. A redirect that ends on any other host is off-domain.';
COMMENT ON COLUMN public.monitored_sites.monitoring_state IS
  'proposed (recorded, not accepted yet), active (reports are accepted), paused, retired. Only a person can make a site active.';

-- ---------------------------------------------------------------------------
-- 2. Daily Health Log: new columns on the day row, and the history table
-- ---------------------------------------------------------------------------
ALTER TABLE public.website_health_checks
  ADD COLUMN IF NOT EXISTS site_id                   uuid,
  ADD COLUMN IF NOT EXISTS entry_points              jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS collection_status         text,
  ADD COLUMN IF NOT EXISTS collection_reason         text,
  ADD COLUMN IF NOT EXISTS collection_failed         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_collection_failed_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed                 boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_submission_id        text,
  ADD COLUMN IF NOT EXISTS last_observed_at          timestamptz,
  ADD COLUMN IF NOT EXISTS first_failed_at           timestamptz,
  ADD COLUMN IF NOT EXISTS recovered_at              timestamptz,
  ADD COLUMN IF NOT EXISTS worst_state_today         text NOT NULL DEFAULT 'unknown';

ALTER TABLE public.website_health_checks
  ADD COLUMN IF NOT EXISTS fully_tested boolean GENERATED ALWAYS AS (
    reachability <> 'unknown' AND tls <> 'unknown' AND domain_expiry <> 'unknown' AND https_redirect <> 'unknown'
    AND robots_txt <> 'unknown' AND sitemap <> 'unknown' AND homepage_content <> 'unknown' AND indexability <> 'unknown') STORED,
  ADD COLUMN IF NOT EXISTS coverage_label text GENERATED ALWAYS AS (
    (((reachability <> 'unknown')::int + (tls <> 'unknown')::int + (domain_expiry <> 'unknown')::int
      + (https_redirect <> 'unknown')::int + (robots_txt <> 'unknown')::int + (sitemap <> 'unknown')::int
      + (homepage_content <> 'unknown')::int + (indexability <> 'unknown')::int)::text) || ' of 8 checks tested') STORED,
  -- The day in one word. Unlike overall_status this never reads as fully
  -- verified when it is not. Same rule as healthSummary() in healthEvaluator.ts.
  ADD COLUMN IF NOT EXISTS health_summary text GENERATED ALWAYS AS (
    CASE
      WHEN 'fail' IN (reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability) THEN 'fail'
      WHEN 'warn' IN (reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability) THEN 'warn'
      WHEN collection_failed THEN 'collection_failed'
      WHEN 'pass' NOT IN (reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability) THEN 'unknown'
      WHEN 'unknown' IN (reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability) THEN 'partial_pass'
      ELSE 'pass'
    END) STORED;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'website_health_checks_site_fk') THEN
    ALTER TABLE public.website_health_checks ADD CONSTRAINT website_health_checks_site_fk
      FOREIGN KEY (client_id, site_id) REFERENCES public.monitored_sites (client_id, id) ON DELETE SET NULL (site_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'website_health_checks_collection') THEN
    ALTER TABLE public.website_health_checks ADD CONSTRAINT website_health_checks_collection CHECK (
      (collection_status IS NULL OR collection_status IN ('ok', 'partial', 'untrusted'))
      AND (collection_reason IS NULL OR length(collection_reason) <= 500)
      AND worst_state_today IN ('pass', 'warn', 'fail', 'unknown')
      AND jsonb_typeof(entry_points) = 'array' AND pg_column_size(entry_points) <= 8192);
  END IF;
END $$;

COMMENT ON COLUMN public.website_health_checks.entry_points IS
  'Every way into the site that the latest trusted report measured (https/http, apex/www), each with what was worked out from it.';
COMMENT ON COLUMN public.website_health_checks.collection_failed IS
  'True while the most recent report for this day could not be trusted (for example the monitoring network was blocked). The checks on this row are then whatever earlier trusted reports established, or unknown.';
COMMENT ON COLUMN public.website_health_checks.first_failed_at IS 'When a trusted report first showed a failure on this day.';
COMMENT ON COLUMN public.website_health_checks.recovered_at IS 'When a later trusted report showed the day no longer failing. NULL while still failing or if it never failed.';
COMMENT ON COLUMN public.website_health_checks.worst_state_today IS 'The worst overall result any trusted report gave on this day. The check columns show the LATEST state.';
COMMENT ON COLUMN public.website_health_checks.reports IS 'How many distinct submissions were accepted for this day (a repeated submission_id is not counted again).';
COMMENT ON COLUMN public.website_health_checks.health_summary IS
  'fail, warn, collection_failed, unknown, partial_pass (everything tested passed, but not everything was tested) or pass (all eight checks tested and passed).';

-- One row per accepted submission. Never updated: the day row shows the latest
-- state, this table keeps what each report said (including an earlier failure
-- on a day that later recovered).
CREATE TABLE IF NOT EXISTS public.website_health_reports (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  site_id           uuid,
  site_url          text NOT NULL,
  check_date        date NOT NULL,
  submission_id     text,
  collector         text NOT NULL,
  received_at       timestamptz NOT NULL DEFAULT now(),
  observed_at       timestamptz NOT NULL,
  collection_status text NOT NULL DEFAULT 'ok',
  collection_reason text,
  confirmed         boolean NOT NULL DEFAULT false,
  applied           boolean NOT NULL DEFAULT true,
  overall_status    text NOT NULL,
  checks            jsonb NOT NULL,
  measurements      jsonb NOT NULL DEFAULT '{}'::jsonb,
  findings          jsonb NOT NULL DEFAULT '[]'::jsonb,
  entry_points      jsonb NOT NULL DEFAULT '[]'::jsonb,
  reported          jsonb,
  content_hash      text NOT NULL,
  reported_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reported_by_kind  text,
  CONSTRAINT website_health_reports_tenant_key UNIQUE (client_id, id),
  CONSTRAINT website_health_reports_site_fk FOREIGN KEY (client_id, site_id)
    REFERENCES public.monitored_sites (client_id, id) ON DELETE SET NULL (site_id),
  CONSTRAINT website_health_reports_submission CHECK (submission_id IS NULL OR submission_id ~ '^[A-Za-z0-9._:-]{8,200}$'),
  CONSTRAINT website_health_reports_collector CHECK (collector ~ '^[a-z0-9][a-z0-9_-]{2,79}$'),
  CONSTRAINT website_health_reports_collection CHECK (collection_status IN ('ok', 'partial', 'untrusted')
    AND (collection_reason IS NULL OR length(collection_reason) <= 500)),
  CONSTRAINT website_health_reports_overall CHECK (overall_status IN ('pass', 'warn', 'fail', 'unknown')),
  CONSTRAINT website_health_reports_sizes CHECK (
    jsonb_typeof(checks) = 'object' AND jsonb_typeof(measurements) = 'object'
    AND jsonb_typeof(findings) = 'array' AND pg_column_size(findings) <= 8192
    AND jsonb_typeof(entry_points) = 'array' AND pg_column_size(entry_points) <= 8192
    AND (reported IS NULL OR pg_column_size(reported) <= 16384))
);
CREATE UNIQUE INDEX IF NOT EXISTS website_health_reports_submission_key
  ON public.website_health_reports (client_id, site_url, check_date, submission_id) WHERE submission_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_website_health_reports_day
  ON public.website_health_reports (client_id, check_date DESC, site_url, received_at);
COMMENT ON TABLE public.website_health_reports IS
  'History of the Daily Health Log: one row per accepted report. Append-only. "applied" is false for a report that was recorded but did not change the day row (an untrusted collection, or a report older than the state already shown).';

CREATE OR REPLACE FUNCTION public.ff_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = 'public'
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: rows are never changed.', TG_TABLE_NAME;
END $$;
REVOKE ALL ON FUNCTION public.ff_append_only() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS website_health_reports_append_only ON public.website_health_reports;
CREATE TRIGGER website_health_reports_append_only BEFORE UPDATE ON public.website_health_reports
  FOR EACH ROW EXECUTE FUNCTION public.ff_append_only();

-- Every site that already has health records becomes a monitored site, so
-- nothing that works today is refused tomorrow. Platform is not guessed.
INSERT INTO public.monitored_sites (client_id, site_url, platform, domain_id, monitoring_state, state_changed_at, data_source, notes)
SELECT h.client_id, h.site_url, 'unknown', (array_agg(h.domain_id ORDER BY h.check_date DESC) FILTER (WHERE h.domain_id IS NOT NULL))[1],
       'active', now(), 'Backfilled from the Daily Health Log (20261211130000)',
       'Created automatically because health records already existed for this address. Platform and alternate hosts are not recorded yet.'
  FROM public.website_health_checks h
 GROUP BY h.client_id, h.site_url
ON CONFLICT (client_id, site_url) DO NOTHING;

UPDATE public.website_health_checks h SET site_id = s.id
  FROM public.monitored_sites s
 WHERE h.site_id IS NULL AND s.client_id = h.client_id AND s.site_url = h.site_url;
UPDATE public.website_health_checks SET worst_state_today = overall_status
 WHERE worst_state_today = 'unknown' AND overall_status <> 'unknown';

-- ---------------------------------------------------------------------------
-- 3. Check catalogue and the checks that do not run daily
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.website_check_types (
  key               text PRIMARY KEY,
  label             text NOT NULL,
  category          text NOT NULL,
  verifies          text NOT NULL,
  default_frequency text NOT NULL,
  also_on_publish   boolean NOT NULL DEFAULT false,
  method            text NOT NULL,
  cost_tier         text NOT NULL,
  rationale         text NOT NULL,
  platform_notes    text,
  recorded_via      text NOT NULL,
  implemented_by    text,
  status            text NOT NULL DEFAULT 'planned',
  sort_order        integer NOT NULL DEFAULT 100,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_check_types_key CHECK (key ~ '^[a-z][a-z0-9_]{2,39}$'),
  CONSTRAINT website_check_types_category CHECK (category IN
    ('availability', 'security', 'domain', 'crawlability', 'content', 'tracking', 'conversion', 'quality')),
  CONSTRAINT website_check_types_frequency CHECK (default_frequency IN ('daily', 'weekly', 'monthly', 'on_publish', 'on_demand')),
  CONSTRAINT website_check_types_method CHECK (method IN ('deterministic_script', 'headless_browser', 'provider_api', 'agent_review')),
  CONSTRAINT website_check_types_cost CHECK (cost_tier IN ('none', 'low', 'medium', 'high')),
  CONSTRAINT website_check_types_recorded_via CHECK (recorded_via IN ('record_health_check', 'record_site_check')),
  CONSTRAINT website_check_types_status CHECK (status IN ('collected', 'available_not_connected', 'planned'))
);
COMMENT ON TABLE public.website_check_types IS
  'Catalogue of website checks: what each verifies, how often it should run and why, how it is collected, and whether anything collects it today. A row here schedules nothing.';
COMMENT ON COLUMN public.website_check_types.implemented_by IS 'routine_key of an EXISTING routine that already produces this measurement, or NULL.';
COMMENT ON COLUMN public.website_check_types.status IS
  'collected: an existing routine measures it. available_not_connected: an existing routine measures it but does not report it here yet, or the log accepts it and nothing collects it. planned: nothing measures it.';
COMMENT ON COLUMN public.website_check_types.recorded_via IS 'The one operation that records this check. Each check has exactly one, so two writers never fill the same data.';

INSERT INTO public.website_check_types
  (key, label, category, verifies, default_frequency, also_on_publish, method, cost_tier, rationale, platform_notes, recorded_via, implemented_by, status, sort_order)
VALUES
  ('reachability', 'Reachability', 'availability',
   'Every entry point (https and http, apex and www) answers below HTTP 400 and stays on the site''s own hosts.',
   'daily', false, 'deterministic_script', 'none',
   'An outage or a forwarded domain costs leads every hour it lasts, and the check is a handful of plain requests.',
   'Any platform. Needs only the public address.', 'record_health_check', 'duda-daily-monitor', 'available_not_connected', 10),
  ('https_redirect', 'HTTPS redirect', 'security',
   'http addresses end on https, and no https address is sent back to http.',
   'daily', false, 'deterministic_script', 'none',
   'Comes free with the reachability requests; a lost redirect shows browsers a warning the same day.',
   'Any platform.', 'record_health_check', 'duda-daily-monitor', 'available_not_connected', 20),
  ('tls', 'TLS certificate', 'security',
   'The certificate is valid and when it expires (warn under 14 days).',
   'daily', false, 'deterministic_script', 'none',
   'Certificates fail on a date; a daily look gives two weeks of warning for one socket connection.',
   'Any platform. Managed platforms renew automatically, which is exactly when a silent failure goes unnoticed.', 'record_health_check', 'duda-daily-monitor', 'available_not_connected', 30),
  ('domain_expiry', 'Domain registration', 'domain',
   'When the domain registration expires (warn under 30 days). A failed registry lookup stays unknown.',
   'daily', false, 'provider_api', 'none',
   'Losing a domain is the most expensive failure and the registry lookup is free. The date changes about once a year, so weekly would also be defensible; daily is kept because the existing collector already does it.',
   'Any platform. Some registries (for example .co) do not answer; those stay unknown.', 'record_health_check', 'duda-daily-monitor', 'available_not_connected', 40),
  ('robots_txt', 'robots.txt', 'crawlability',
   'robots.txt answers and does not block the whole site.',
   'daily', false, 'deterministic_script', 'none',
   'One request. A blanket Disallow left over from a staging copy removes a site from search within days.',
   'Any platform.', 'record_health_check', NULL, 'planned', 50),
  ('sitemap', 'Sitemap', 'crawlability',
   'The sitemap answers, parses and lists pages.',
   'daily', false, 'deterministic_script', 'none',
   'One or two requests. Cheap enough to ride along daily; nothing downstream needs it more often than weekly.',
   'Any platform. Sitemap location differs (Duda /sitemap.xml, WordPress /wp-sitemap.xml or a plugin index, Astro /sitemap-index.xml).', 'record_health_check', NULL, 'planned', 60),
  ('homepage_content', 'Homepage content', 'content',
   'The homepage contains the text it is expected to contain (not a blank, parked or error page served with 200).',
   'daily', false, 'deterministic_script', 'none',
   'Catches a site that answers 200 but shows the wrong thing. Needs an expected marker recorded per site first.',
   'Any platform. Client-rendered pages need the marker to be in the served HTML.', 'record_health_check', NULL, 'planned', 70),
  ('indexability', 'Homepage indexability', 'crawlability',
   'The homepage is not marked noindex.',
   'daily', false, 'deterministic_script', 'none',
   'Read from the homepage response already fetched for the content check.',
   'Any platform.', 'record_health_check', NULL, 'planned', 80),
  ('indexability_change', 'Indexability changes', 'crawlability',
   'Pages whose noindex, canonical or robots status changed since the last run, across the page inventory.',
   'weekly', true, 'deterministic_script', 'low',
   'Search engines react over days, not hours, and a full pass costs one request per page. Weekly plus after a publish catches a template change before it matters.',
   'Any platform. Uses the stored page inventory (website_pages).', 'record_site_check', NULL, 'planned', 110),
  ('inventory_change', 'Website inventory changes', 'content',
   'Pages added, removed or redirected, comparing the sitemap with the stored page inventory.',
   'weekly', true, 'deterministic_script', 'low',
   'Pages change with publishes, not daily. Weekly keeps the inventory honest for SEO work without a daily crawl.',
   'Any platform. Sitemap-based, so it is only as complete as the sitemap.', 'record_site_check', NULL, 'planned', 120),
  ('broken_links', 'Broken pages and links', 'quality',
   'Internal pages and links that return an error, and outbound links that are dead (capped per site).',
   'weekly', false, 'deterministic_script', 'medium',
   'A crawl is hundreds of requests per site. Links rot slowly; weekly finds them inside one reporting cycle at a seventh of the cost of daily.',
   'Any platform. Cap pages per run; respect robots.txt and rate limits.', 'record_site_check', NULL, 'planned', 130),
  ('tracking', 'Analytics and tracking', 'tracking',
   'The expected analytics and tag containers are present and fire on page load.',
   'weekly', true, 'headless_browser', 'medium',
   'Tags break when a site is republished or a container is edited, not on their own. Weekly plus after a publish bounds the reporting gap to a week; daily browser runs would cost more than the data lost.',
   'Any platform. Needs the expected measurement ids recorded per site. Presence can be read from HTML; firing needs a browser.', 'record_site_check', NULL, 'planned', 140),
  ('forms', 'Forms', 'conversion',
   'Each lead form renders, accepts a synthetic submission and the submission arrives where leads are delivered.',
   'weekly', true, 'headless_browser', 'medium',
   'A broken form is lost revenue, but a synthetic submission lands in the client''s inbox or CRM, so it needs the client''s agreement and a marked test identity. Weekly plus after a publish balances exposure against noise.',
   'Any platform. Delivery verification differs (Duda form submissions, WordPress plugin entries, CRM). Reading submissions is not proof of delivery.', 'record_site_check', NULL, 'planned', 150),
  ('performance', 'Performance', 'quality',
   'Lighthouse performance and Core Web Vitals for key pages.',
   'weekly', false, 'provider_api', 'low',
   'Scores move with releases and are noisy run to run. The existing weekly Lighthouse job already measures this; do not schedule a second one.',
   'Any platform. Measured from outside through PageSpeed.', 'record_site_check', 'lighthouse-weekly-audit', 'available_not_connected', 160),
  ('accessibility', 'Accessibility', 'quality',
   'Automated accessibility scan of key templates (contrast, labels, landmarks, alt text).',
   'monthly', true, 'headless_browser', 'medium',
   'Templates change rarely and an automated scan finds the same issues until someone fixes them. Monthly keeps a trend without repeating findings weekly.',
   'Any platform. Automated scans find a minority of real issues; a pass is not a conformance claim.', 'record_site_check', NULL, 'planned', 170),
  ('visual_regression', 'Visual regression', 'quality',
   'Screenshots of key pages at desktop and mobile widths compared with the last approved baseline.',
   'on_publish', false, 'headless_browser', 'high',
   'Layout only changes when something is published, so that is when to look; a weekly safety run catches platform-side changes. Screenshots and their storage make this the most expensive check.',
   'Any platform. A publish signal exists on some platforms (Duda publish events); elsewhere run weekly.', 'record_site_check', NULL, 'planned', 180)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.website_check_results (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  site_id           uuid NOT NULL,
  site_url          text NOT NULL,
  check_key         text NOT NULL REFERENCES public.website_check_types(key),
  check_date        date NOT NULL,
  state             text NOT NULL DEFAULT 'unknown',
  summary           text,
  evidence          jsonb NOT NULL DEFAULT '{}'::jsonb,
  items_checked     integer,
  items_failed      integer,
  collector         text NOT NULL,
  collection_status text NOT NULL DEFAULT 'ok',
  collection_reason text,
  submission_ids    text[] NOT NULL DEFAULT '{}',
  reports           integer NOT NULL DEFAULT 1,
  observed_at       timestamptz NOT NULL DEFAULT now(),
  checked_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_check_results_tenant_key UNIQUE (client_id, id),
  CONSTRAINT website_check_results_one_per_day UNIQUE (client_id, site_url, check_key, check_date),
  CONSTRAINT website_check_results_site_fk FOREIGN KEY (client_id, site_id)
    REFERENCES public.monitored_sites (client_id, id) ON DELETE CASCADE,
  CONSTRAINT website_check_results_state CHECK (state IN ('pass', 'warn', 'fail', 'unknown')),
  CONSTRAINT website_check_results_summary CHECK (summary IS NULL OR length(summary) <= 1000),
  CONSTRAINT website_check_results_evidence CHECK (jsonb_typeof(evidence) = 'object' AND pg_column_size(evidence) <= 8192),
  CONSTRAINT website_check_results_counts CHECK ((items_checked IS NULL OR items_checked >= 0)
    AND (items_failed IS NULL OR items_failed >= 0)),
  CONSTRAINT website_check_results_collector CHECK (collector ~ '^[a-z0-9][a-z0-9_-]{2,79}$'),
  CONSTRAINT website_check_results_collection CHECK (collection_status IN ('ok', 'partial', 'untrusted')
    AND (collection_reason IS NULL OR length(collection_reason) <= 500))
);
CREATE INDEX IF NOT EXISTS idx_website_check_results_latest
  ON public.website_check_results (client_id, site_url, check_key, check_date DESC);
COMMENT ON TABLE public.website_check_results IS
  'Results of the checks that do not run daily (links, inventory, tracking, forms, accessibility, performance, visual). One row per site, check and day. A check that was not run has no row; it is never shown as passed.';

-- ---------------------------------------------------------------------------
-- 4. Automation registry
-- ---------------------------------------------------------------------------
ALTER TABLE public.automation_routines
  ADD COLUMN IF NOT EXISTS purpose                text,
  ADD COLUMN IF NOT EXISTS execution_platform     text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS code_location          text,
  ADD COLUMN IF NOT EXISTS trigger_type           text,
  ADD COLUMN IF NOT EXISTS schedule_cron          text,
  ADD COLUMN IF NOT EXISTS schedule_timezone      text,
  ADD COLUMN IF NOT EXISTS applies_to             text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS data_sources           text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS destination_tables     text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS auth_requirements      text,
  ADD COLUMN IF NOT EXISTS estimated_cost_note    text,
  ADD COLUMN IF NOT EXISTS estimated_monthly_cost numeric(12,2),
  ADD COLUMN IF NOT EXISTS cost_unit              text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS failure_behavior       text,
  ADD COLUMN IF NOT EXISTS dependencies           text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS source_of_record       text,
  ADD COLUMN IF NOT EXISTS registry_status        text,
  ADD COLUMN IF NOT EXISTS status_verified_at     timestamptz,
  ADD COLUMN IF NOT EXISTS status_verified_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_run_status        text;

-- Existing rows. "active" and "unknown" meant "the audit says so"; nobody has
-- verified them inside this system, so they become documented. No state
-- column is changed.
UPDATE public.automation_routines SET registry_status = CASE state
    WHEN 'paused' THEN 'paused' WHEN 'held' THEN 'held' WHEN 'proposed' THEN 'proposed' WHEN 'retired' THEN 'retired'
    ELSE 'documented' END
 WHERE registry_status IS NULL;
ALTER TABLE public.automation_routines ALTER COLUMN registry_status SET NOT NULL;

-- Keeps the two status columns in step for a writer that only knows the older
-- one (the Phase 4 seed rows, a re-run of that migration). Such a write can
-- produce documented, proposed, paused, held or retired; never verified_active.
CREATE OR REPLACE FUNCTION public.ff_routine_status_sync()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = 'public'
AS $$
BEGIN
  IF NEW.registry_status IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.state IS DISTINCT FROM OLD.state AND NEW.registry_status IS NOT DISTINCT FROM OLD.registry_status) THEN
    NEW.registry_status := CASE NEW.state
      WHEN 'paused' THEN 'paused' WHEN 'held' THEN 'held' WHEN 'proposed' THEN 'proposed' WHEN 'retired' THEN 'retired'
      ELSE 'documented' END;
  END IF;
  IF NEW.registry_status <> 'verified_active' THEN
    NEW.status_verified_at := NULL;
    NEW.status_verified_by := NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ff_routine_status_sync() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS automation_routines_status_sync ON public.automation_routines;
CREATE TRIGGER automation_routines_status_sync BEFORE INSERT OR UPDATE ON public.automation_routines
  FOR EACH ROW EXECUTE FUNCTION public.ff_routine_status_sync();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'automation_routines_registry_status') THEN
    ALTER TABLE public.automation_routines ADD CONSTRAINT automation_routines_registry_status
      CHECK (registry_status IN ('documented', 'verified_active', 'proposed', 'paused', 'held', 'retired'));
  END IF;
  -- The older state column stays readable by the Phase 4 screens and always
  -- agrees with registry_status. For a documented routine it says what the
  -- source reported: active (said to be running) or unknown.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'automation_routines_status_agrees') THEN
    ALTER TABLE public.automation_routines ADD CONSTRAINT automation_routines_status_agrees CHECK (
      (registry_status = 'verified_active' AND state = 'active')
      OR (registry_status = 'documented' AND state IN ('active', 'unknown'))
      OR (registry_status IN ('proposed', 'paused', 'held', 'retired') AND state = registry_status));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'automation_routines_platform') THEN
    ALTER TABLE public.automation_routines ADD CONSTRAINT automation_routines_platform CHECK (execution_platform IN
      ('viktor', 'supabase_cron', 'supabase_edge_function', 'claude_scheduler', 'github_actions', 'vercel_cron',
       'clickup_automation', 'other', 'unknown'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'automation_routines_trigger_type') THEN
    ALTER TABLE public.automation_routines ADD CONSTRAINT automation_routines_trigger_type CHECK (
      trigger_type IS NULL OR trigger_type IN ('schedule', 'webhook', 'manual', 'event', 'condition'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'automation_routines_applies_to') THEN
    ALTER TABLE public.automation_routines ADD CONSTRAINT automation_routines_applies_to CHECK (
      applies_to IN ('all_clients', 'listed_clients', 'single_client', 'internal', 'unknown')
      AND cost_unit IN ('viktor_credits', 'usd', 'none', 'unknown')
      AND (estimated_monthly_cost IS NULL OR estimated_monthly_cost >= 0)
      AND (last_run_status IS NULL OR last_run_status IN ('succeeded', 'partial', 'failed', 'skipped')));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'automation_routines_text_sizes') THEN
    ALTER TABLE public.automation_routines ADD CONSTRAINT automation_routines_text_sizes CHECK (
      length(COALESCE(purpose, '')) <= 2000 AND length(COALESCE(code_location, '')) <= 500
      AND length(COALESCE(schedule_cron, '')) <= 120 AND length(COALESCE(schedule_timezone, '')) <= 64
      AND length(COALESCE(auth_requirements, '')) <= 2000 AND length(COALESCE(estimated_cost_note, '')) <= 1000
      AND length(COALESCE(failure_behavior, '')) <= 2000 AND length(COALESCE(source_of_record, '')) <= 300
      AND cardinality(data_sources) <= 30 AND cardinality(destination_tables) <= 30 AND cardinality(dependencies) <= 30);
  END IF;
END $$;

COMMENT ON TABLE public.automation_routines IS
  'The registry of fulfillment automations, wherever they run. DOCUMENTATION ONLY: saving, editing or verifying a row never starts, schedules, pauses or approves anything. registry_status says how far the entry is trusted: documented (recorded from a source, not checked here), verified_active (an admin confirmed it is running as described), proposed (does not run), paused, held, retired.';
COMMENT ON COLUMN public.automation_routines.state IS
  'Older column, kept for the Phase 4 screens. Always agrees with registry_status; for a documented routine it is what the source reported (active or unknown).';
COMMENT ON COLUMN public.automation_routines.registry_status IS
  'documented | verified_active | proposed | paused | held | retired. Only an admin can set verified_active. Agents can record entries only as documented or proposed.';
COMMENT ON COLUMN public.automation_routines.auth_requirements IS
  'What access the routine needs, in words (which connection, which scopes). Never a credential, token or key.';
COMMENT ON COLUMN public.automation_routines.routine_last_successful_run IS
  'When the last SUCCESSFUL run finished. routine_last_run_at is the last run of any outcome.';

-- Which clients a routine applies to, when it is not all of them.
CREATE TABLE IF NOT EXISTS public.automation_routine_clients (
  routine_id uuid NOT NULL REFERENCES public.automation_routines(id) ON DELETE CASCADE,
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (routine_id, client_id)
);

-- One row per reported run. Append-only.
CREATE TABLE IF NOT EXISTS public.automation_routine_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id       uuid NOT NULL REFERENCES public.automation_routines(id) ON DELETE CASCADE,
  run_id           text,
  started_at       timestamptz,
  finished_at      timestamptz NOT NULL DEFAULT now(),
  status           text NOT NULL,
  collection_ok    boolean,
  items_processed  integer,
  items_failed     integer,
  items_skipped    integer,
  cost             numeric(12,2),
  cost_unit        text,
  summary          text,
  evidence_url     text,
  reported_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reported_by_kind text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz,
  revision         integer NOT NULL DEFAULT 1,
  CONSTRAINT automation_routine_runs_run_id CHECK (run_id IS NULL OR run_id ~ '^[A-Za-z0-9._:-]{8,200}$'),
  CONSTRAINT automation_routine_runs_status CHECK (status IN ('succeeded', 'partial', 'failed', 'skipped')),
  CONSTRAINT automation_routine_runs_values CHECK (
    (items_processed IS NULL OR items_processed >= 0) AND (items_failed IS NULL OR items_failed >= 0)
    AND (items_skipped IS NULL OR items_skipped >= 0)
    AND (cost IS NULL OR cost >= 0)
    AND (cost_unit IS NULL OR cost_unit IN ('viktor_credits', 'usd', 'none', 'unknown'))
    AND (summary IS NULL OR length(summary) <= 1000)
    AND (evidence_url IS NULL OR (evidence_url ~* '^https?://[^[:space:]]+$' AND length(evidence_url) <= 2000))
    AND (started_at IS NULL OR started_at <= finished_at))
);
CREATE UNIQUE INDEX IF NOT EXISTS automation_routine_runs_run_key
  ON public.automation_routine_runs (routine_id, run_id) WHERE run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_automation_routine_runs_recent
  ON public.automation_routine_runs (routine_id, finished_at DESC);
COMMENT ON TABLE public.automation_routine_runs IS
  'Execution history as each routine reported it: one row per run. collection_ok is whether the routine itself worked; what it found about clients is recorded elsewhere.';
COMMENT ON COLUMN public.automation_routine_runs.collection_ok IS
  'Did the routine collect and deliver what it was meant to? Separate from what it found: a run can succeed and find an outage, or fail and find nothing.';
COMMENT ON COLUMN public.automation_routine_runs.items_skipped IS
  'Items deliberately left out of scope by the run (for example sites that are not mapped to a client). Not failures.';
COMMENT ON COLUMN public.automation_routine_runs.revision IS
  '1 for a run reported once. Goes up each time the same run_id is reported again with a different outcome; updated_at says when. There is never a second row for one run_id.';
-- One row per run. A row is changed only by fulfillment_report_routine_run,
-- when the same run reports again; its identity never changes.
CREATE OR REPLACE FUNCTION public.ff_routine_run_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = 'public'
AS $$
BEGIN
  IF COALESCE(current_setting('ff.run_update', true), '') <> 'on' THEN
    RAISE EXCEPTION 'automation_routine_runs is changed only by a new report of the same run.';
  END IF;
  IF NEW.id <> OLD.id OR NEW.routine_id <> OLD.routine_id OR NEW.run_id IS DISTINCT FROM OLD.run_id
     OR NEW.created_at <> OLD.created_at OR OLD.run_id IS NULL THEN
    RAISE EXCEPTION 'The identity of a reported run cannot be changed.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ff_routine_run_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS automation_routine_runs_append_only ON public.automation_routine_runs;
DROP TRIGGER IF EXISTS automation_routine_runs_guard ON public.automation_routine_runs;
CREATE TRIGGER automation_routine_runs_guard BEFORE UPDATE ON public.automation_routine_runs
  FOR EACH ROW EXECUTE FUNCTION public.ff_routine_run_guard();

-- The existing collector, as Viktor's inventory of 2026-12-10 documents it.
-- Its state is not changed, and it is NOT marked verified_active: nobody has
-- confirmed it inside this system yet.
UPDATE public.automation_routines SET
  name                   = 'Daily Client Site Check',
  description            = 'Checks every site in scope each morning: all four entry points (https/http, apex/www), redirects, the TLS certificate and the domain registration.',
  purpose                = 'Find real downtime early: unreachable entry points, HTTP errors, off-domain forwarding, https downgrades, certificates about to lapse and domains about to expire. It is not a full website QA, SEO, tracking or form-delivery audit.',
  routine_schedule       = 'Daily 7:30 AM America/New_York, including weekends',
  schedule_cron          = '30 7 * * *',
  schedule_timezone      = 'America/New_York',
  trigger_type           = 'schedule',
  execution_platform     = 'viktor',
  code_location          = '/work/crons/client_site_check/scripts/daily_client_check.py',
  applies_to             = 'listed_clients',
  uses_llm               = true,
  reads_from             = 'Duda published-site list; public HTTP, TLS and registry (RDAP) lookups',
  writes_to              = 'Viktor snapshots and a private alert today. Daily Health Log once the reporting adapter is approved.',
  data_sources           = ARRAY['Duda published sites (connected account)', 'Public HTTP/HTTPS requests', 'TLS certificate', 'Registry RDAP'],
  destination_tables     = ARRAY['website_health_checks (planned, through record_health_check)', 'automation_routine_runs (planned, through report_routine_run)'],
  auth_requirements      = 'Duda: Viktor''s managed Duda connection (read site list). Website, TLS and registry checks need no login. To report here it needs its own revocable agent identity assigned to the permitted clients with the Website module; no service-role key and no person''s session.',
  estimated_cost_note    = 'About 255 Viktor credits per run (observed 156 to 502 over six runs, 4 to 9 Dec 2026); about 7,660 a month at 30 runs. An estimate, not a fixed price; no dollar conversion asserted.',
  estimated_monthly_cost = 7660,
  cost_unit              = 'viktor_credits',
  failure_behavior       = 'Requests time out at 20 s (registry 25 s). Flagged sites are probed a second time after 5 s. If 30% or more of sites (at least five) have both https routes unreachable, the run treats it as a monitoring-network failure and must report the collection as untrusted, not as outages. A failed registry lookup is not downtime. A Duda list failure is not retried by the script. Delivery here should be retried by submission id, never by re-probing.',
  dependencies           = ARRAY['monitored_sites (site to client mapping)', 'fulfillment-api record_health_check'],
  source_of_record       = 'Viktor inventory 2026-12-10',
  notes                  = 'The one daily website monitor. Selection today is every published site in the connected Duda account (42 on 2026-12-10), not a list of entitled clients; reports are accepted only for sites recorded as active monitored sites. Alerts are private to the owner and their policy is unchanged by reporting here. Viktor path: /client_site_check. Independent verifier: /work/crons/client_site_check/scripts/verify_entries.py.',
  verification_status    = 'self_reported'
 WHERE client_id IS NULL AND routine_key = 'duda-daily-monitor';

UPDATE public.automation_routines SET
  notes            = 'SUPERSEDED. Do NOT activate alongside duda-daily-monitor: the existing collector reports through record_health_check, and a second daily monitor would be a second writer of the same data. Kept as a record of the earlier proposal.',
  purpose          = COALESCE(purpose, 'Earlier proposal for a SpearlanceOS-owned daily collector. Superseded by reusing the existing collector.'),
  dependencies     = ARRAY['duda-daily-monitor'],
  source_of_record = COALESCE(source_of_record, 'Phase 4 audit; owner decision 2026-12-10')
 WHERE client_id IS NULL AND routine_key = 'website-health-daily' AND registry_status = 'proposed';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['monitored_sites', 'website_check_types', 'website_check_results'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
END $$;

-- History of who changed a monitored site or a registry entry. For routines a
-- change that only touches run bookkeeping is not recorded here (the run
-- itself is a row in automation_routine_runs).
CREATE OR REPLACE FUNCTION public.fulfillment_audit_routine()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_run text[] := ARRAY['updated_at', 'routine_run_status', 'routine_last_run_at', 'routine_last_successful_run', 'last_run_note', 'last_run_status'];
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  v_client uuid := COALESCE((v_new ->> 'client_id')::uuid, (v_old ->> 'client_id')::uuid);
BEGIN
  IF TG_OP = 'UPDATE' AND (v_old - v_run) IS NOT DISTINCT FROM (v_new - v_run) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES ((SELECT c.id FROM public.clients c WHERE c.id = v_client), TG_TABLE_NAME,
    COALESCE((v_new ->> 'id')::uuid, (v_old ->> 'id')::uuid), TG_OP, auth.uid(),
    COALESCE(public.fulfillment_caller_kind(), CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END), v_old, v_new);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.fulfillment_audit_routine() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS monitored_sites_audit ON public.monitored_sites;
CREATE TRIGGER monitored_sites_audit AFTER INSERT OR UPDATE OR DELETE ON public.monitored_sites
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();
DROP TRIGGER IF EXISTS monitored_sites_agent_edit_guard ON public.monitored_sites;
CREATE TRIGGER monitored_sites_agent_edit_guard BEFORE UPDATE ON public.monitored_sites
  FOR EACH ROW EXECUTE FUNCTION public.ff_agent_edit_demotes_verified();
DROP TRIGGER IF EXISTS automation_routines_audit ON public.automation_routines;
CREATE TRIGGER automation_routines_audit AFTER INSERT OR UPDATE OR DELETE ON public.automation_routines
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit_routine();

-- ---------------------------------------------------------------------------
-- 5. Grants and row-level security. No direct-write policy anywhere: every
--    write goes through a function below.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.monitored_sites, public.website_health_reports, public.website_check_types,
              public.website_check_results, public.automation_routine_clients, public.automation_routine_runs
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.monitored_sites, public.website_health_reports, public.website_check_types,
                public.website_check_results, public.automation_routine_clients, public.automation_routine_runs
  TO authenticated;

ALTER TABLE public.monitored_sites            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_health_reports     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_check_types        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_check_results      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_routine_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_routine_runs    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Website staff can read monitored sites" ON public.monitored_sites;
CREATE POLICY "Website staff can read monitored sites" ON public.monitored_sites FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('website')));
DROP POLICY IF EXISTS "Website staff can read health reports" ON public.website_health_reports;
CREATE POLICY "Website staff can read health reports" ON public.website_health_reports FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('website')));
DROP POLICY IF EXISTS "Signed-in users can read the check catalogue" ON public.website_check_types;
CREATE POLICY "Signed-in users can read the check catalogue" ON public.website_check_types FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS "Website staff can read check results" ON public.website_check_results;
CREATE POLICY "Website staff can read check results" ON public.website_check_results FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('website')));
DROP POLICY IF EXISTS "Fulfillment callers can read routine clients" ON public.automation_routine_clients;
CREATE POLICY "Fulfillment callers can read routine clients" ON public.automation_routine_clients FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));
-- A run is readable by whoever can read its routine (the subquery is itself
-- filtered by the routine register's own policy).
DROP POLICY IF EXISTS "Fulfillment callers can read routine runs" ON public.automation_routine_runs;
CREATE POLICY "Fulfillment callers can read routine runs" ON public.automation_routine_runs FOR SELECT TO authenticated
  USING (routine_id IN (SELECT r.id FROM public.automation_routines r));

-- ---------------------------------------------------------------------------
-- 6. Monitored sites: functions
-- ---------------------------------------------------------------------------

-- The monitored site a reported address belongs to, for one client. Exact
-- canonical address first; otherwise the one site of this client whose
-- canonical host, apex/www twin or alternate hosts contain the reported host.
-- Never creates anything. NULL when there is none; fails when it is ambiguous.
CREATE OR REPLACE FUNCTION public.ff_resolve_monitored_site(_client_id uuid, _site_url text)
RETURNS public.monitored_sites
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  s public.monitored_sites;
  v_host text := public.ff_url_host(_site_url);
  n integer;
BEGIN
  SELECT * INTO s FROM public.monitored_sites WHERE client_id = _client_id AND site_url = _site_url;
  IF s.id IS NOT NULL OR v_host IS NULL THEN
    RETURN s;
  END IF;
  SELECT count(*) INTO n FROM public.monitored_sites m
   WHERE m.client_id = _client_id AND m.monitoring_state <> 'retired'
     AND (public.ff_url_host(m.site_url) IN (v_host, public.ff_twin_host(v_host)) OR v_host = ANY (m.alternate_hosts));
  IF n > 1 THEN
    PERFORM public.ff_fail('CONFLICT', 'More than one monitored site of this client matches this address. Report against the canonical address of the site you mean.');
  END IF;
  SELECT * INTO s FROM public.monitored_sites m
   WHERE m.client_id = _client_id AND m.monitoring_state <> 'retired'
     AND (public.ff_url_host(m.site_url) IN (v_host, public.ff_twin_host(v_host)) OR v_host = ANY (m.alternate_hosts));
  RETURN s;
END $$;
REVOKE ALL ON FUNCTION public.ff_resolve_monitored_site(uuid, text) FROM PUBLIC, anon, authenticated;

-- Fails unless the address is an ACTIVE monitored site of this client.
CREATE OR REPLACE FUNCTION public.ff_require_monitored_site(_client_id uuid, _site_url text)
RETURNS public.monitored_sites
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  s public.monitored_sites;
BEGIN
  s := public.ff_resolve_monitored_site(_client_id, _site_url);
  IF s.id IS NULL THEN
    PERFORM public.ff_fail('MAPPING_MISSING', 'This site is not mapped to this client as a monitored site. A person must record it (save_monitored_site) before reports for it are accepted. Nothing was recorded.');
  END IF;
  IF s.monitoring_state <> 'active' THEN
    PERFORM public.ff_fail('MAPPING_MISSING', 'This site is recorded for this client but is ' || s.monitoring_state || ', not active. A person must make it active before reports for it are accepted. Nothing was recorded.');
  END IF;
  RETURN s;
END $$;
REVOKE ALL ON FUNCTION public.ff_require_monitored_site(uuid, text) FROM PUBLIC, anon, authenticated;

-- Creates or edits a monitored site. Without _site_id the canonical address is
-- the identity (saving it again updates the same site).
--   * Only a person can make a site active, paused or retired, and only a
--     person can change a site that is not "proposed". An agent can propose a
--     site and correct its own proposal.
--   * The canonical address of a site that already has health records cannot
--     be changed (retire it and record the new address instead).
--   * No host may belong to two sites of the same client.
CREATE OR REPLACE FUNCTION public.fulfillment_save_monitored_site(
  _client_id uuid, _site_url text DEFAULT NULL, _site_id uuid DEFAULT NULL,
  _platform text DEFAULT NULL, _platform_site_id text DEFAULT NULL, _alternate_hosts text[] DEFAULT NULL,
  _monitoring_state text DEFAULT NULL, _notes text DEFAULT NULL,
  _data_source text DEFAULT NULL, _source_url text DEFAULT NULL, _verification_status text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  s public.monitored_sites;
  v_site text := public.normalize_page_url(_site_url);
  v_host text;
  v_hosts text[];
  v_ver text;
  v_domain uuid;
  v_created boolean := false;
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
  v_state text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  IF _verification_status IS NOT NULL THEN
    v_ver := public.ff_verification_for_caller(_verification_status);
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF _site_url IS NOT NULL AND (v_site IS NULL OR v_site !~ '^https?://[^/]+/$') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The site must be a site root such as https://www.example.com/.');
  END IF;
  IF _platform IS NOT NULL AND _platform NOT IN ('duda', 'astro', 'wordpress', 'webflow', 'shopify', 'custom', 'other', 'unknown') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown platform.');
  END IF;
  IF _monitoring_state IS NOT NULL AND _monitoring_state NOT IN ('proposed', 'active', 'paused', 'retired') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown monitoring state.');
  END IF;
  IF length(COALESCE(_notes, '')) > 2000 OR length(COALESCE(_data_source, '')) > 120 OR length(COALESCE(_platform_site_id, '')) > 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  IF _site_id IS NOT NULL THEN
    SELECT * INTO s FROM public.monitored_sites WHERE id = _site_id AND client_id = _client_id FOR UPDATE;
    IF s.id IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The monitored site was not found for this client.');
    END IF;
  ELSE
    IF v_site IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A new monitored site needs its address.');
    END IF;
    SELECT * INTO s FROM public.monitored_sites WHERE client_id = _client_id AND site_url = v_site FOR UPDATE;
  END IF;
  IF s.id IS NOT NULL THEN
    PERFORM public.ff_check_expected(s.updated_at, _expected_updated_at);
  END IF;
  v_site := COALESCE(v_site, s.site_url);
  v_host := public.ff_url_host(v_site);

  -- Who may do what.
  v_state := COALESCE(_monitoring_state, s.monitoring_state, 'proposed');
  IF NOT v_person THEN
    IF s.id IS NOT NULL AND s.monitoring_state <> 'proposed' THEN
      PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can change a monitored site that is ' || s.monitoring_state || '.');
    END IF;
    IF v_state <> 'proposed' THEN
      PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can make a monitored site active, paused or retired. An agent can propose one.');
    END IF;
  END IF;

  IF s.id IS NOT NULL AND v_site <> s.site_url
     AND EXISTS (SELECT 1 FROM public.website_health_checks h WHERE h.client_id = _client_id AND h.site_url = s.site_url) THEN
    PERFORM public.ff_fail('CONFLICT', 'This site already has health records under its current address. Retire it and record the new address as a new site.');
  END IF;

  IF _alternate_hosts IS NOT NULL THEN
    v_hosts := ARRAY(SELECT DISTINCT h FROM (
                 SELECT regexp_replace(regexp_replace(regexp_replace(lower(btrim(x)), '^[a-z]+://', ''), '[/?#:].*$', ''), '\.$', '') AS h
                   FROM unnest(_alternate_hosts) AS x) q
               WHERE h <> '' AND h NOT IN (v_host, public.ff_twin_host(v_host)) ORDER BY h);
    IF NOT public.ff_valid_hosts(v_hosts) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Alternate hosts must be host names such as example.com (at most 10).');
    END IF;
  ELSE
    v_hosts := COALESCE(s.alternate_hosts, '{}'::text[]);
  END IF;

  -- No host in two sites of one client (a retired site does not count).
  IF v_state <> 'retired' AND EXISTS (
       SELECT 1 FROM public.monitored_sites o
        WHERE o.client_id = _client_id AND (s.id IS NULL OR o.id <> s.id) AND o.monitoring_state <> 'retired'
          AND ((ARRAY[public.ff_url_host(o.site_url), public.ff_twin_host(public.ff_url_host(o.site_url))] || o.alternate_hosts)
               && (ARRAY[v_host, public.ff_twin_host(v_host)] || v_hosts))) THEN
    PERFORM public.ff_fail('CONFLICT', 'Another monitored site of this client already uses one of these hosts. One website is one monitored site: use its canonical address and list the others as alternate hosts.');
  END IF;

  SELECT d.id INTO v_domain FROM public.client_domains d
   WHERE d.client_id = _client_id AND d.domain = regexp_replace(v_host, '^www\.', '');

  BEGIN
    IF s.id IS NULL THEN
      INSERT INTO public.monitored_sites (client_id, site_url, platform, platform_site_id, domain_id, alternate_hosts,
        monitoring_state, state_changed_at, state_changed_by, notes, data_source, source_url,
        verification_status, last_verified_at, verified_by, created_by)
      VALUES (_client_id, v_site, COALESCE(_platform, 'unknown'), NULLIF(btrim(_platform_site_id), ''), v_domain, v_hosts,
        v_state, now(), auth.uid(), NULLIF(btrim(_notes), ''), NULLIF(btrim(_data_source), ''), NULLIF(btrim(_source_url), ''),
        COALESCE(v_ver, 'needs_review'), CASE WHEN v_ver = 'verified' THEN now() END,
        CASE WHEN v_ver = 'verified' THEN auth.uid() END, auth.uid())
      RETURNING * INTO s;
      v_created := true;
    ELSE
      UPDATE public.monitored_sites SET
        site_url            = v_site,
        platform            = COALESCE(_platform, platform),
        platform_site_id    = public.ff_patch_text(_platform_site_id, platform_site_id),
        domain_id           = COALESCE(domain_id, v_domain),
        alternate_hosts     = v_hosts,
        monitoring_state    = v_state,
        state_changed_at    = CASE WHEN v_state <> monitoring_state THEN now() ELSE state_changed_at END,
        state_changed_by    = CASE WHEN v_state <> monitoring_state THEN auth.uid() ELSE state_changed_by END,
        notes               = public.ff_patch_text(_notes, notes),
        data_source         = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
        source_url          = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
        verification_status = COALESCE(v_ver, verification_status),
        last_verified_at    = CASE WHEN v_ver = 'verified' THEN now() ELSE last_verified_at END,
        verified_by         = CASE WHEN v_ver = 'verified' THEN auth.uid() WHEN v_ver IS NOT NULL THEN NULL ELSE verified_by END
      WHERE id = s.id
      RETURNING * INTO s;
    END IF;
  EXCEPTION
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'That address, or that platform site id, is already recorded as a monitored site.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The monitored site is not valid (address, platform, site id and hosts are checked).');
  END;

  RETURN jsonb_build_object('site', to_jsonb(s), 'created', v_created);
END $$;

-- Looks a site up by its platform id or by a host. Returns ONLY sites of
-- clients the caller may work on with an active Website module; a site of any
-- other client is simply not in the answer. Never creates anything.
CREATE OR REPLACE FUNCTION public.fulfillment_find_monitored_site(
  _platform text DEFAULT NULL, _platform_site_id text DEFAULT NULL, _host text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_host text;
  v_sites jsonb;
BEGIN
  IF public.fulfillment_caller_kind() IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to monitored sites.');
  END IF;
  IF (NULLIF(btrim(_platform_site_id), '') IS NULL) = (NULLIF(btrim(_host), '') IS NULL) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give either a platform with its site id, or a host. Not both, not neither.');
  END IF;
  IF NULLIF(btrim(_platform_site_id), '') IS NOT NULL AND
     (_platform IS NULL OR _platform NOT IN ('duda', 'astro', 'wordpress', 'webflow', 'shopify', 'custom', 'other', 'unknown')) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A platform site id needs its platform.');
  END IF;
  IF NULLIF(btrim(_host), '') IS NOT NULL THEN
    v_host := lower(btrim(_host));
    v_host := regexp_replace(v_host, '^[a-z]+://', '');
    v_host := regexp_replace(v_host, '[/?#:].*$', '');
    v_host := regexp_replace(v_host, '\.$', '');
    IF v_host !~ '^[a-z0-9.-]+\.[a-z]{2,}$' OR length(v_host) > 253 THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The host is not valid. Use a name such as www.example.com.');
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'site_id', m.id, 'client_id', m.client_id, 'client_name', c.name, 'site_url', m.site_url,
           'platform', m.platform, 'platform_site_id', m.platform_site_id, 'alternate_hosts', m.alternate_hosts,
           'monitoring_state', m.monitoring_state, 'accepts_reports', m.monitoring_state = 'active',
           'verification_status', m.verification_status,
           'matched_on', CASE WHEN v_host IS NULL THEN 'platform_site_id'
                              WHEN public.ff_url_host(m.site_url) = v_host THEN 'canonical_host'
                              WHEN public.ff_url_host(m.site_url) = public.ff_twin_host(v_host) THEN 'twin_host'
                              ELSE 'alternate_host' END)
           ORDER BY (m.monitoring_state = 'active') DESC, m.site_url), '[]'::jsonb)
    INTO v_sites
    FROM public.monitored_sites m
    JOIN public.clients c ON c.id = m.client_id
   WHERE m.client_id IN (SELECT public.fulfillment_module_client_ids('website'))
     AND ((v_host IS NULL AND m.platform = _platform AND m.platform_site_id = btrim(_platform_site_id))
          OR (v_host IS NOT NULL AND (public.ff_url_host(m.site_url) IN (v_host, public.ff_twin_host(v_host))
                                      OR v_host = ANY (m.alternate_hosts))));

  RETURN jsonb_build_object('sites', v_sites, 'count', jsonb_array_length(v_sites),
    'ambiguous', jsonb_array_length(v_sites) > 1,
    'note', 'Only sites of clients you can work on are listed. No match means: not mapped, or not yours to see. Do not guess a client.');
END $$;

-- ---------------------------------------------------------------------------
-- 7. Health report contract v2
-- ---------------------------------------------------------------------------
-- Records one report from a monitor for one site on one day.
--
-- The pass / warn / fail / unknown values, the findings and the judged entry
-- points are worked out by the health evaluator (healthEvaluator.ts,
-- evaluateReport) from raw measurements; this function stores them and owns
-- everything that needs the stored state:
--
--   * Identity.  The site must be an ACTIVE monitored site of the client
--     (MAPPING_MISSING otherwise). An apex/www twin or alternate host is
--     stored under the canonical address.
--   * Idempotency.  The same _submission_id for the same site and day changes
--     nothing and is not counted ("duplicate": true). Without one, every call
--     counts as a new report (the Phase 4 behaviour).
--   * History.  Every accepted report is one row in website_health_reports.
--   * Latest state.  The day row shows the latest state: a tested check
--     replaces the stored one, and unknown never erases a tested result.
--   * Findings belong to a check.  When a check is tested again, its earlier
--     findings leave the day row (they stay in the history). So a site that
--     failed at 07:31 and passed at 09:10 shows no stale failure text.
--   * Recovery.  first_failed_at, recovered_at and worst_state_today keep
--     "failed, then recovered" visible on the day row.
--   * Collection validity.  _collection_status 'untrusted' (for example the
--     monitoring network was blocked) stores every check of that report as
--     unknown whatever was sent, flags the day collection_failed, and never
--     changes checks that an earlier trusted report established.
--   * Order.  A report observed earlier than the state already shown is kept
--     in the history but does not replace the newer state ("applied": false).
--   * Thresholds (TLS warn under 14 days, domain warn under 30) are the
--     evaluator's and classify this log only. Alerting is the collector's
--     business and is not changed here.
--   * Side effect, kept from Phase 4 and narrowed: a measured domain expiry
--     date updates client_domains.expiry_date ONLY when the report is trusted,
--     applied, and the date came from registry evidence
--     (measurements.domain_expiry_source is absent or is not 'other').
CREATE OR REPLACE FUNCTION public.ff_health_response(_h public.website_health_checks)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = 'public'
AS $$
  SELECT jsonb_build_object(
    'health_check', to_jsonb(_h),
    'needs_attention', _h.overall_status IN ('fail', 'warn'),
    'summary', _h.health_summary,
    'coverage', jsonb_build_object(
      'checks_tested', _h.checks_tested, 'checks_total', 8, 'fully_tested', _h.fully_tested,
      'coverage_label', _h.coverage_label,
      'untested', (SELECT COALESCE(jsonb_agg(k ORDER BY o), '[]'::jsonb)
                     FROM unnest(ARRAY['reachability', 'tls', 'domain_expiry', 'https_redirect', 'robots_txt', 'sitemap',
                                       'homepage_content', 'indexability']) WITH ORDINALITY AS u(k, o)
                    WHERE to_jsonb(_h) ->> k = 'unknown')));
$$;
REVOKE ALL ON FUNCTION public.ff_health_response(public.website_health_checks) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb);
CREATE OR REPLACE FUNCTION public.fulfillment_record_health_check(
  _client_id uuid, _site_url text, _check_date date, _collector text,
  _checks jsonb, _measurements jsonb DEFAULT '{}'::jsonb, _findings jsonb DEFAULT '[]'::jsonb,
  _submission_id text DEFAULT NULL, _entry_points jsonb DEFAULT NULL,
  _collection_status text DEFAULT 'ok', _collection_reason text DEFAULT NULL,
  _confirmed boolean DEFAULT false, _observed_at timestamptz DEFAULT NULL, _reported jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  c_keys CONSTANT text[] := ARRAY['reachability', 'tls', 'domain_expiry', 'https_redirect', 'robots_txt', 'sitemap', 'homepage_content', 'indexability'];
  h public.website_health_checks;
  s public.monitored_sites;
  r public.website_health_reports;
  v_site text := public.normalize_page_url(_site_url);
  v_sent text;
  v_bad text;
  v_status text := COALESCE(_collection_status, 'ok');
  v_trusted boolean;
  v_reason text := NULLIF(btrim(_collection_reason), '');
  v_meas jsonb := COALESCE(_measurements, '{}'::jsonb);
  v_find jsonb := COALESCE(_findings, '[]'::jsonb);
  v_eps jsonb := COALESCE(_entry_points, '[]'::jsonb);
  v_obs timestamptz := COALESCE(_observed_at, now());
  v_eff jsonb := '{}'::jsonb;      -- what THIS report says, check by check
  v_final jsonb := '{}'::jsonb;    -- what the day row will show
  v_tested text[] := '{}';
  v_sub_overall text;
  v_day_overall text;
  v_created boolean := false;
  v_applied boolean;
  v_hash text;
  v_findings jsonb;
  v_cur jsonb;
  k text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  IF v_site IS NULL OR v_site !~ '^https?://[^/]+/$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The site must be a site root such as https://example.com/.');
  END IF;
  IF _check_date IS NULL OR _check_date > CURRENT_DATE + 1 OR _check_date < CURRENT_DATE - 7 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The check date must be within the last 7 days.');
  END IF;
  IF _checks IS NULL OR jsonb_typeof(_checks) <> 'object' OR jsonb_typeof(v_meas) <> 'object'
     OR jsonb_typeof(v_find) <> 'array' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'checks and measurements must be objects and findings a list.');
  END IF;
  SELECT key INTO v_bad FROM jsonb_each_text(_checks)
   WHERE NOT (key = ANY (c_keys)) OR value NOT IN ('pass', 'warn', 'fail', 'unknown') LIMIT 1;
  IF v_bad IS NOT NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown check or result: ' || left(v_bad, 40) || '.');
  END IF;
  IF _collector IS NULL OR _collector !~ '^[a-z0-9][a-z0-9_-]{2,79}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The collector must be the routine key of the monitor reporting.');
  END IF;
  IF _submission_id IS NOT NULL AND _submission_id !~ '^[A-Za-z0-9._:-]{8,200}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The submission id must be 8 to 200 letters, digits, dots, colons, dashes or underscores.');
  END IF;
  IF v_status NOT IN ('ok', 'partial', 'untrusted') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The collection status must be ok, partial or untrusted.');
  END IF;
  IF v_status <> 'ok' AND (v_reason IS NULL OR length(v_reason) < 3) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A partial or untrusted collection needs a reason.');
  END IF;
  IF length(COALESCE(v_reason, '')) > 500 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The collection reason is too long (500 characters at most).');
  END IF;
  IF jsonb_typeof(v_eps) <> 'array' OR jsonb_array_length(v_eps) > 8 OR pg_column_size(v_eps) > 8192
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_eps) e
                 WHERE jsonb_typeof(e) <> 'object'
                    OR COALESCE(e ->> 'label', '') NOT IN ('https_apex', 'http_apex', 'https_www', 'http_www', 'https_host', 'http_host')
                    OR COALESCE(e ->> 'requested_url', '') !~* '^https?://[^[:space:]]+$'
                    OR COALESCE(e ->> 'state', 'unknown') NOT IN ('pass', 'warn', 'fail', 'unknown', 'skipped')) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'entry_points must be a list of at most 8 entry points, each with a known label and the address requested.');
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_find) f
              WHERE jsonb_typeof(f) <> 'object' OR NOT (COALESCE(f ->> 'check', '') = ANY (c_keys))) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Every finding must name the check it belongs to.');
  END IF;
  IF pg_column_size(v_find) > 8192 OR (_reported IS NOT NULL AND pg_column_size(_reported) > 16384) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The findings or the raw report are too large.');
  END IF;
  IF v_obs > now() + interval '10 minutes' OR v_obs::date > _check_date + 1 OR v_obs::date < _check_date - 1 THEN
    PERFORM public.ff_fail('INVALID_INPUT', CASE WHEN _observed_at IS NULL
      THEN 'This check date is not today. Send observed_at: the time the measurements were taken (without it, the time of this call is used, which is too far from the check date).'
      ELSE 'observed_at must be on or next to the check date, and not in the future.' END);
  END IF;

  -- Identity: never guessed, never created here.
  v_sent := v_site;
  s := public.ff_require_monitored_site(_client_id, v_site);
  v_site := s.site_url;

  v_trusted := v_status <> 'untrusted';
  FOREACH k IN ARRAY c_keys LOOP
    v_eff := v_eff || jsonb_build_object(k, CASE WHEN v_trusted THEN COALESCE(_checks ->> k, 'unknown') ELSE 'unknown' END);
    IF v_eff ->> k <> 'unknown' THEN v_tested := v_tested || k; END IF;
  END LOOP;
  IF NOT v_trusted THEN
    v_meas := '{}'::jsonb;
    v_find := '[]'::jsonb;
  END IF;
  -- The evidence must not contradict the result. The evaluator never produces
  -- this; it stops a hand-made call from storing a pass next to its own
  -- failed or off-domain entry point.
  IF v_trusted AND v_eff ->> 'reachability' = 'pass'
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_eps) e
                  WHERE e ->> 'state' = 'fail' OR COALESCE((e ->> 'off_domain')::boolean, false)) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Reachability cannot be a pass while an entry point failed or left the site.');
  END IF;
  v_sub_overall := CASE WHEN v_eff @? '$.* ? (@ == "fail")' THEN 'fail' WHEN v_eff @? '$.* ? (@ == "warn")' THEN 'warn'
                        WHEN v_eff @? '$.* ? (@ == "pass")' THEN 'pass' ELSE 'unknown' END;
  v_hash := md5(_collector || '|' || v_status || '|' || COALESCE(v_reason, '') || '|' || _checks::text || '|' || COALESCE(_measurements, '{}'::jsonb)::text
                || '|' || COALESCE(_findings, '[]'::jsonb)::text || '|' || v_eps::text || '|' || COALESCE(_confirmed, false)::text);

  -- One report at a time per site and day.
  PERFORM pg_advisory_xact_lock(hashtextextended(_client_id::text || '|' || v_site || '|' || _check_date::text, 0));

  IF _submission_id IS NOT NULL THEN
    SELECT * INTO r FROM public.website_health_reports
     WHERE client_id = _client_id AND site_url = v_site AND check_date = _check_date AND submission_id = _submission_id;
    IF r.id IS NOT NULL THEN
      SELECT * INTO h FROM public.website_health_checks
       WHERE client_id = _client_id AND site_url = v_site AND check_date = _check_date;
      RETURN public.ff_health_response(h) || jsonb_build_object('created', false, 'duplicate', true,
        'applied', false, 'same_content', r.content_hash = v_hash,
        'submission', jsonb_build_object('id', r.id, 'submission_id', r.submission_id, 'received_at', r.received_at,
          'applied', r.applied, 'collection_status', r.collection_status, 'overall_status', r.overall_status),
        'site', jsonb_build_object('site_id', s.id, 'site_url', s.site_url, 'reported_as', v_sent));
    END IF;
  END IF;

  SELECT * INTO h FROM public.website_health_checks
   WHERE client_id = _client_id AND site_url = v_site AND check_date = _check_date FOR UPDATE;
  v_created := h.id IS NULL;
  v_cur := CASE WHEN v_created THEN '{}'::jsonb ELSE to_jsonb(h) END;

  -- A trusted report replaces the shown state unless something newer is
  -- already shown. An untrusted report never does.
  v_applied := v_trusted AND (v_created OR h.last_observed_at IS NULL OR v_obs >= h.last_observed_at);

  FOREACH k IN ARRAY c_keys LOOP
    v_final := v_final || jsonb_build_object(k,
      CASE WHEN v_applied AND v_eff ->> k <> 'unknown' THEN v_eff ->> k ELSE COALESCE(v_cur ->> k, 'unknown') END);
  END LOOP;
  v_day_overall := CASE WHEN v_final @? '$.* ? (@ == "fail")' THEN 'fail' WHEN v_final @? '$.* ? (@ == "warn")' THEN 'warn'
                        WHEN v_final @? '$.* ? (@ == "pass")' THEN 'pass' ELSE 'unknown' END;

  -- Findings, check by check. A check tested by this report drops what the
  -- day row said about it before and takes what this report says. For a check
  -- this report did not test, its note is kept only while the day has no
  -- tested result for that check either.
  IF v_applied THEN
    SELECT COALESCE(jsonb_agg(f ORDER BY o), '[]'::jsonb) INTO v_findings FROM (
      SELECT f, o FROM jsonb_array_elements(COALESCE(v_cur -> 'findings', '[]'::jsonb)) WITH ORDINALITY AS a(f, o)
       WHERE NOT (COALESCE(f ->> 'check', '') = ANY (v_tested))
         AND NOT (v_final ->> COALESCE(f ->> 'check', '') = 'unknown'
                  AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_find) n WHERE n ->> 'check' = f ->> 'check'))
      UNION ALL
      SELECT f, 1000 + o FROM jsonb_array_elements(v_find) WITH ORDINALITY AS b(f, o)
       WHERE f ->> 'check' = ANY (v_tested) OR v_final ->> (f ->> 'check') = 'unknown'
    ) q;
  ELSE
    v_findings := COALESCE(v_cur -> 'findings', '[]'::jsonb);
  END IF;

  BEGIN
    IF v_created THEN
      INSERT INTO public.website_health_checks (client_id, site_url, check_date, site_id, domain_id, collector,
        reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability,
        http_status, response_time_ms, tls_expires_on, domain_expires_on, findings, entry_points,
        collection_status, collection_reason, collection_failed, last_collection_failed_at, confirmed,
        last_submission_id, last_observed_at, first_failed_at, worst_state_today, reports, checked_at, created_by)
      VALUES (_client_id, v_site, _check_date, s.id,
        COALESCE(s.domain_id, (SELECT d.id FROM public.client_domains d WHERE d.client_id = _client_id
                                AND d.domain = regexp_replace(public.ff_url_host(v_site), '^www\.', ''))),
        _collector,
        v_final ->> 'reachability', v_final ->> 'tls', v_final ->> 'domain_expiry', v_final ->> 'https_redirect',
        v_final ->> 'robots_txt', v_final ->> 'sitemap', v_final ->> 'homepage_content', v_final ->> 'indexability',
        (v_meas ->> 'http_status')::integer, (v_meas ->> 'response_time_ms')::integer,
        (v_meas ->> 'tls_expires_on')::date, (v_meas ->> 'domain_expires_on')::date,
        v_findings, CASE WHEN v_applied THEN v_eps ELSE '[]'::jsonb END,
        v_status, v_reason, NOT v_trusted, CASE WHEN NOT v_trusted THEN v_obs END, v_trusted AND COALESCE(_confirmed, false),
        _submission_id, CASE WHEN v_trusted THEN v_obs END, CASE WHEN v_sub_overall = 'fail' THEN v_obs END,
        v_sub_overall, 1, now(), auth.uid())
      RETURNING * INTO h;
    ELSIF v_applied THEN
      UPDATE public.website_health_checks w SET
        site_id           = COALESCE(w.site_id, s.id),
        reachability      = v_final ->> 'reachability',
        tls               = v_final ->> 'tls',
        domain_expiry     = v_final ->> 'domain_expiry',
        https_redirect    = v_final ->> 'https_redirect',
        robots_txt        = v_final ->> 'robots_txt',
        sitemap           = v_final ->> 'sitemap',
        homepage_content  = v_final ->> 'homepage_content',
        indexability      = v_final ->> 'indexability',
        http_status       = COALESCE((v_meas ->> 'http_status')::integer, w.http_status),
        response_time_ms  = COALESCE((v_meas ->> 'response_time_ms')::integer, w.response_time_ms),
        tls_expires_on    = COALESCE((v_meas ->> 'tls_expires_on')::date, w.tls_expires_on),
        domain_expires_on = COALESCE((v_meas ->> 'domain_expires_on')::date, w.domain_expires_on),
        findings          = v_findings,
        entry_points      = CASE WHEN jsonb_array_length(v_eps) > 0 THEN v_eps ELSE w.entry_points END,
        collection_status = v_status,
        collection_reason = v_reason,
        -- A trusted report clears the flag only if it is not older than the
        -- failed collection it would be clearing.
        collection_failed = w.collection_failed AND w.last_collection_failed_at IS NOT NULL AND v_obs < w.last_collection_failed_at,
        confirmed         = COALESCE(_confirmed, false),
        collector         = _collector,
        last_submission_id = _submission_id,
        last_observed_at  = v_obs,
        first_failed_at   = CASE WHEN v_sub_overall = 'fail' THEN LEAST(COALESCE(w.first_failed_at, v_obs), v_obs) ELSE w.first_failed_at END,
        recovered_at      = CASE WHEN v_day_overall = 'fail' THEN NULL
                                 WHEN w.first_failed_at IS NOT NULL OR w.overall_status = 'fail' THEN COALESCE(w.recovered_at, v_obs)
                                 ELSE w.recovered_at END,
        worst_state_today = CASE WHEN public.ff_check_rank(v_day_overall) > public.ff_check_rank(w.worst_state_today) THEN v_day_overall ELSE w.worst_state_today END,
        reports           = w.reports + 1,
        checked_at        = now()
      WHERE w.id = h.id
      RETURNING w.* INTO h;
    ELSE
      -- Recorded in the history; the shown state is not replaced.
      UPDATE public.website_health_checks w SET
        site_id                   = COALESCE(w.site_id, s.id),
        collection_failed         = CASE WHEN v_trusted THEN w.collection_failed
                                         ELSE w.last_observed_at IS NULL OR v_obs >= w.last_observed_at END,
        collection_status         = CASE WHEN NOT v_trusted AND (w.last_observed_at IS NULL OR v_obs >= w.last_observed_at) THEN v_status ELSE w.collection_status END,
        collection_reason         = CASE WHEN NOT v_trusted AND (w.last_observed_at IS NULL OR v_obs >= w.last_observed_at) THEN v_reason ELSE w.collection_reason END,
        last_collection_failed_at = CASE WHEN v_trusted THEN w.last_collection_failed_at
                                         ELSE GREATEST(COALESCE(w.last_collection_failed_at, v_obs), v_obs) END,
        first_failed_at   = CASE WHEN v_sub_overall = 'fail' THEN LEAST(COALESCE(w.first_failed_at, v_obs), v_obs) ELSE w.first_failed_at END,
        worst_state_today = CASE WHEN public.ff_check_rank(v_sub_overall) > public.ff_check_rank(w.worst_state_today) THEN v_sub_overall ELSE w.worst_state_today END,
        reports           = w.reports + 1,
        checked_at        = now()
      WHERE w.id = h.id
      RETURNING w.* INTO h;
    END IF;

    INSERT INTO public.website_health_reports (client_id, site_id, site_url, check_date, submission_id, collector,
      observed_at, collection_status, collection_reason, confirmed, applied, overall_status, checks, measurements,
      findings, entry_points, reported, content_hash, reported_by, reported_by_kind)
    VALUES (_client_id, s.id, v_site, _check_date, _submission_id, _collector,
      v_obs, v_status, v_reason, COALESCE(_confirmed, false), v_applied, v_sub_overall, v_eff, v_meas,
      v_find, v_eps, _reported, v_hash, auth.uid(), public.fulfillment_caller_kind())
    RETURNING * INTO r;
  EXCEPTION
    WHEN check_violation OR not_null_violation OR invalid_text_representation OR datetime_field_overflow
      OR invalid_datetime_format OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The health record is not valid (collector, measurements and findings size are checked).');
  END;

  -- Keep the domain's expiry date current, from trusted registry evidence only.
  IF v_applied AND h.domain_id IS NOT NULL AND (v_meas ->> 'domain_expires_on') IS NOT NULL
     AND COALESCE(v_meas ->> 'domain_expiry_source', 'registry') <> 'other' THEN
    UPDATE public.client_domains SET expiry_date = (v_meas ->> 'domain_expires_on')::date, last_verified_at = now(),
           data_source = COALESCE(data_source, _collector)
     WHERE id = h.domain_id AND expiry_date IS DISTINCT FROM (v_meas ->> 'domain_expires_on')::date;
  END IF;

  RETURN public.ff_health_response(h) || jsonb_build_object('created', v_created, 'duplicate', false,
    'applied', v_applied,
    'submission', jsonb_build_object('id', r.id, 'submission_id', r.submission_id, 'received_at', r.received_at,
      'applied', r.applied, 'collection_status', r.collection_status, 'overall_status', r.overall_status),
    'site', jsonb_build_object('site_id', s.id, 'site_url', s.site_url, 'reported_as', v_sent))
    -- An untrusted report can never read as a pass, whatever the day shows.
    || CASE WHEN NOT v_trusted THEN jsonb_build_object('summary', 'collection_failed', 'needs_attention', false,
                                                        'collection_failed', true) ELSE '{}'::jsonb END;
END $$;

-- The reports received for one site on one day, oldest first.
-- The reports received for one site on one day, newest first. _submission_id
-- narrows the answer to one submission, so a reporter can read back exactly
-- what it sent however many reports the day has.
CREATE OR REPLACE FUNCTION public.fulfillment_health_reports(
  _client_id uuid, _site_url text, _check_date date, _limit integer DEFAULT 50, _submission_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  s public.monitored_sites;
  v_site text := public.normalize_page_url(_site_url);
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 50), 1), 100);
  v_total integer;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  s := public.ff_resolve_monitored_site(_client_id, v_site);
  v_site := COALESCE(s.site_url, v_site);
  SELECT count(*) INTO v_total FROM public.website_health_reports r
   WHERE r.client_id = _client_id AND r.site_url = v_site AND r.check_date = _check_date
     AND (_submission_id IS NULL OR r.submission_id = _submission_id);
  RETURN jsonb_build_object('site_url', v_site, 'check_date', _check_date, 'total', v_total, 'reports', (
    SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'reported' - 'content_hash' - 'reported_by' ORDER BY x.received_at DESC, x.observed_at DESC, x.id), '[]'::jsonb)
      FROM (SELECT * FROM public.website_health_reports r
             WHERE r.client_id = _client_id AND r.site_url = v_site AND r.check_date = _check_date
               AND (_submission_id IS NULL OR r.submission_id = _submission_id)
             ORDER BY r.received_at DESC, r.observed_at DESC, r.id LIMIT v_limit) x));
END $$;

-- ---------------------------------------------------------------------------
-- 8. Checks that do not run daily
-- ---------------------------------------------------------------------------
-- Records the result of one catalogue check for one site on one day. Same
-- access and identity rules as the health log. One row per site, check and
-- day: a later report the same day replaces the result, a repeated
-- _submission_id changes nothing, and an untrusted collection is stored as
-- unknown and never replaces a tested result. The eight daily checks are
-- refused here: they have one writer, fulfillment_record_health_check.
CREATE OR REPLACE FUNCTION public.fulfillment_record_site_check(
  _client_id uuid, _site_url text, _check_key text, _check_date date, _collector text, _state text,
  _summary text DEFAULT NULL, _evidence jsonb DEFAULT '{}'::jsonb,
  _items_checked integer DEFAULT NULL, _items_failed integer DEFAULT NULL,
  _submission_id text DEFAULT NULL, _collection_status text DEFAULT 'ok', _collection_reason text DEFAULT NULL,
  _observed_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  s public.monitored_sites;
  t public.website_check_types;
  c public.website_check_results;
  v_site text := public.normalize_page_url(_site_url);
  v_status text := COALESCE(_collection_status, 'ok');
  v_reason text := NULLIF(btrim(_collection_reason), '');
  v_obs timestamptz := COALESCE(_observed_at, now());
  v_state text;
  v_created boolean := false;
  v_applied boolean := true;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  IF v_site IS NULL OR v_site !~ '^https?://[^/]+/$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The site must be a site root such as https://example.com/.');
  END IF;
  SELECT * INTO t FROM public.website_check_types WHERE key = _check_key;
  IF t.key IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown check. Use a key from the check catalogue (list_check_types).');
  END IF;
  IF t.recorded_via <> 'record_site_check' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'This check belongs to the Daily Health Log. Report it with record_health_check.');
  END IF;
  IF _check_date IS NULL OR _check_date > CURRENT_DATE + 1 OR _check_date < CURRENT_DATE - 35 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The check date must be within the last 35 days.');
  END IF;
  IF _state IS NULL OR _state NOT IN ('pass', 'warn', 'fail', 'unknown') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The result must be pass, warn, fail or unknown.');
  END IF;
  IF _collector IS NULL OR _collector !~ '^[a-z0-9][a-z0-9_-]{2,79}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The collector must be the routine key of the routine reporting.');
  END IF;
  IF _submission_id IS NOT NULL AND _submission_id !~ '^[A-Za-z0-9._:-]{8,200}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The submission id must be 8 to 200 letters, digits, dots, colons, dashes or underscores.');
  END IF;
  IF v_status NOT IN ('ok', 'partial', 'untrusted') OR (v_status <> 'ok' AND (v_reason IS NULL OR length(v_reason) < 3))
     OR length(COALESCE(v_reason, '')) > 500 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The collection status must be ok, partial or untrusted; partial and untrusted need a reason (500 characters at most).');
  END IF;
  IF jsonb_typeof(COALESCE(_evidence, '{}'::jsonb)) <> 'object' OR pg_column_size(COALESCE(_evidence, '{}'::jsonb)) > 8192
     OR length(COALESCE(_summary, '')) > 1000 OR COALESCE(_items_checked, 0) < 0 OR COALESCE(_items_failed, 0) < 0 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The summary (1000 characters), evidence (an object up to 8 KB) or counts are not valid.');
  END IF;
  IF v_obs > now() + interval '10 minutes' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'observed_at cannot be in the future.');
  END IF;

  s := public.ff_require_monitored_site(_client_id, v_site);
  v_site := s.site_url;
  v_state := CASE WHEN v_status = 'untrusted' THEN 'unknown' ELSE _state END;

  PERFORM pg_advisory_xact_lock(hashtextextended(_client_id::text || '|' || v_site || '|' || _check_key || '|' || _check_date::text, 0));
  SELECT * INTO c FROM public.website_check_results
   WHERE client_id = _client_id AND site_url = v_site AND check_key = _check_key AND check_date = _check_date FOR UPDATE;

  IF c.id IS NOT NULL AND _submission_id IS NOT NULL AND _submission_id = ANY (c.submission_ids) THEN
    RETURN jsonb_build_object('check_result', to_jsonb(c), 'created', false, 'duplicate', true, 'applied', false);
  END IF;

  IF c.id IS NULL THEN
    INSERT INTO public.website_check_results (client_id, site_id, site_url, check_key, check_date, state, summary, evidence,
      items_checked, items_failed, collector, collection_status, collection_reason, submission_ids, observed_at, created_by)
    VALUES (_client_id, s.id, v_site, _check_key, _check_date, v_state,
      CASE WHEN v_status = 'untrusted' THEN NULL ELSE NULLIF(btrim(_summary), '') END,
      CASE WHEN v_status = 'untrusted' THEN '{}'::jsonb ELSE COALESCE(_evidence, '{}'::jsonb) END,
      CASE WHEN v_status = 'untrusted' THEN NULL ELSE _items_checked END,
      CASE WHEN v_status = 'untrusted' THEN NULL ELSE _items_failed END,
      _collector, v_status, v_reason,
      CASE WHEN _submission_id IS NULL THEN '{}'::text[] ELSE ARRAY[_submission_id] END, v_obs, auth.uid())
    RETURNING * INTO c;
    v_created := true;
  ELSE
    -- unknown never erases a tested result; neither does an older report.
    v_applied := v_state <> 'unknown' AND v_obs >= c.observed_at;
    UPDATE public.website_check_results w SET
      state             = CASE WHEN v_applied THEN v_state ELSE w.state END,
      summary           = CASE WHEN v_applied THEN NULLIF(btrim(_summary), '') ELSE w.summary END,
      evidence          = CASE WHEN v_applied THEN COALESCE(_evidence, '{}'::jsonb) ELSE w.evidence END,
      items_checked     = CASE WHEN v_applied THEN _items_checked ELSE w.items_checked END,
      items_failed      = CASE WHEN v_applied THEN _items_failed ELSE w.items_failed END,
      collector         = CASE WHEN v_applied THEN _collector ELSE w.collector END,
      collection_status = CASE WHEN v_applied OR w.state = 'unknown' THEN v_status ELSE w.collection_status END,
      collection_reason = CASE WHEN v_applied OR w.state = 'unknown' THEN v_reason ELSE w.collection_reason END,
      observed_at       = CASE WHEN v_applied THEN v_obs ELSE w.observed_at END,
      submission_ids    = CASE WHEN _submission_id IS NULL THEN w.submission_ids
                               ELSE (w.submission_ids || _submission_id)[GREATEST(cardinality(w.submission_ids) - 18, 1):] END,
      reports           = w.reports + 1,
      checked_at        = now()
    WHERE w.id = c.id
    RETURNING w.* INTO c;
  END IF;

  RETURN jsonb_build_object('check_result', to_jsonb(c), 'created', v_created, 'duplicate', false, 'applied', v_applied,
    'needs_attention', c.state IN ('fail', 'warn'));
END $$;

-- The newest result of every non-daily check for each site of a client, with
-- the checks that have no result yet listed as not tested.
CREATE OR REPLACE FUNCTION public.fulfillment_latest_site_checks(_client_id uuid, _site_url text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_site text := public.normalize_page_url(_site_url);
  v_sites jsonb;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  IF _site_url IS NOT NULL THEN
    v_site := COALESCE((public.ff_resolve_monitored_site(_client_id, v_site)).site_url, v_site);
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'site_id', m.id, 'site_url', m.site_url, 'platform', m.platform, 'monitoring_state', m.monitoring_state,
      'results', (SELECT COALESCE(jsonb_agg(x.j ORDER BY x.sort_order), '[]'::jsonb) FROM (
          SELECT DISTINCT ON (r.check_key) t.sort_order,
                 jsonb_build_object('check_key', r.check_key, 'check_date', r.check_date, 'state', r.state, 'summary', r.summary,
                   'items_checked', r.items_checked, 'items_failed', r.items_failed, 'collector', r.collector,
                   'collection_status', r.collection_status, 'observed_at', r.observed_at, 'id', r.id) AS j
            FROM public.website_check_results r JOIN public.website_check_types t ON t.key = r.check_key
           WHERE r.client_id = _client_id AND r.site_id = m.id
           ORDER BY r.check_key, r.check_date DESC) x),
      'not_tested', (SELECT COALESCE(jsonb_agg(t.key ORDER BY t.sort_order), '[]'::jsonb) FROM public.website_check_types t
                      WHERE t.recorded_via = 'record_site_check'
                        AND NOT EXISTS (SELECT 1 FROM public.website_check_results r
                                         WHERE r.client_id = _client_id AND r.site_id = m.id AND r.check_key = t.key AND r.state <> 'unknown')))
      ORDER BY m.site_url), '[]'::jsonb)
    INTO v_sites
    FROM public.monitored_sites m
   WHERE m.client_id = _client_id AND m.monitoring_state <> 'retired' AND (v_site IS NULL OR m.site_url = v_site);
  RETURN jsonb_build_object('sites', v_sites);
END $$;

-- ---------------------------------------------------------------------------
-- 9. Registry functions
-- ---------------------------------------------------------------------------
-- Creates or edits a registry entry. This is documentation: it never starts,
-- schedules, pauses or approves the routine it describes.
--   * An agent can record a NEW entry only as documented or proposed, can edit
--     only entries that are documented or proposed, and cannot change the
--     status of an existing entry or say that a routine is running. So a
--     routine an agent wrote down cannot report runs until a person has
--     looked at it.
--   * Only an admin can mark an entry verified_active (the admin is saying "I
--     confirmed this is running as described") or change one that is.
--   * A person (admin or account manager) can mark an entry paused, held,
--     retired, proposed or documented.
-- _reported_running applies to a documented entry: true = the source says it
-- is running, false = not known. Arrays replace; NULL keeps the stored value.
CREATE OR REPLACE FUNCTION public.fulfillment_save_routine(
  _routine_key text, _client_id uuid DEFAULT NULL, _name text DEFAULT NULL,
  _purpose text DEFAULT NULL, _description text DEFAULT NULL, _module_key text DEFAULT NULL, _clear_module boolean DEFAULT false,
  _execution_platform text DEFAULT NULL, _code_location text DEFAULT NULL,
  _trigger_type text DEFAULT NULL, _schedule_text text DEFAULT NULL, _schedule_cron text DEFAULT NULL, _schedule_timezone text DEFAULT NULL,
  _applies_to text DEFAULT NULL, _client_ids uuid[] DEFAULT NULL,
  _data_sources text[] DEFAULT NULL, _destination_tables text[] DEFAULT NULL, _auth_requirements text DEFAULT NULL,
  _estimated_cost_note text DEFAULT NULL, _estimated_monthly_cost numeric DEFAULT NULL, _cost_unit text DEFAULT NULL,
  _failure_behavior text DEFAULT NULL, _dependencies text[] DEFAULT NULL, _uses_llm boolean DEFAULT NULL,
  _registry_status text DEFAULT NULL, _reported_running boolean DEFAULT NULL,
  _source_of_record text DEFAULT NULL, _notes text DEFAULT NULL, _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r public.automation_routines;
  v_kind text := public.fulfillment_caller_kind();
  v_status text;
  v_state text;
  v_owner text;
  v_created boolean := false;
  v_clients jsonb;
BEGIN
  IF v_kind IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to the routine register.');
  END IF;
  IF _client_id IS NOT NULL AND NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  IF _routine_key IS NULL OR _routine_key !~ '^[a-z0-9][a-z0-9_-]{2,79}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The routine key must be 3 to 80 lower-case letters, digits, dashes or underscores.');
  END IF;
  IF _registry_status IS NOT NULL AND _registry_status NOT IN ('documented', 'verified_active', 'proposed', 'paused', 'held', 'retired') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown registry status.');
  END IF;
  IF _module_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fulfillment_modules m WHERE m.key = _module_key) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown module. Leave it out for a routine that serves several modules.');
  END IF;
  IF concat_ws(' ', _auth_requirements, _notes, _code_location) ~* '(password|passwd|secret|token|api[_ -]?key|bearer)[[:space:]]*[:=]' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Describe the access a routine needs in words. Never put a credential, token or key in the registry.');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('routine|' || COALESCE(_client_id::text, '') || '|' || _routine_key, 0));
  SELECT * INTO r FROM public.automation_routines
   WHERE routine_key = _routine_key AND client_id IS NOT DISTINCT FROM _client_id FOR UPDATE;
  IF r.id IS NOT NULL THEN
    PERFORM public.ff_check_expected(r.updated_at, _expected_updated_at);
  ELSIF NULLIF(btrim(_name), '') IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A new registry entry needs a name.');
  END IF;

  v_status := COALESCE(_registry_status, r.registry_status, 'proposed');
  -- Who may record what.
  IF v_kind = 'agent' THEN
    IF r.id IS NOT NULL AND r.registry_status NOT IN ('documented', 'proposed') THEN
      PERFORM public.ff_fail('FORBIDDEN', 'This entry is ' || r.registry_status || '. Only a person on the Spearlance team can change it.');
    END IF;
    IF v_status NOT IN ('documented', 'proposed') THEN
      PERFORM public.ff_fail('FORBIDDEN', 'An agent can record a routine only as documented or proposed.');
    END IF;
    IF r.id IS NOT NULL AND v_status <> r.registry_status THEN
      PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can change the status of an existing registry entry.');
    END IF;
    IF _reported_running IS NOT NULL THEN
      PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can record whether a routine is running.');
    END IF;
  ELSIF v_kind <> 'admin' THEN
    IF v_status = 'verified_active' AND (r.id IS NULL OR r.registry_status <> 'verified_active') THEN
      PERFORM public.ff_fail('FORBIDDEN', 'Only an admin can mark a routine verified active.');
    END IF;
    IF r.id IS NOT NULL AND r.registry_status = 'verified_active' AND v_status <> 'verified_active' THEN
      PERFORM public.ff_fail('FORBIDDEN', 'Only an admin can change the status of a routine that is verified active.');
    END IF;
  END IF;

  v_state := CASE v_status
    WHEN 'verified_active' THEN 'active'
    WHEN 'documented' THEN CASE
      WHEN _reported_running IS TRUE THEN 'active'
      WHEN _reported_running IS FALSE THEN 'unknown'
      WHEN r.id IS NOT NULL AND r.state IN ('active', 'unknown') THEN r.state
      ELSE 'unknown' END
    ELSE v_status END;
  -- The older "started by" column, kept in step where the platform maps onto it.
  v_owner := CASE _execution_platform
    WHEN 'viktor' THEN 'viktor' WHEN 'supabase_cron' THEN 'supabase_cron' WHEN 'vercel_cron' THEN 'vercel_cron'
    WHEN 'claude_scheduler' THEN 'claude_routine' WHEN 'clickup_automation' THEN 'clickup' ELSE NULL END;

  BEGIN
    IF r.id IS NULL THEN
      INSERT INTO public.automation_routines (client_id, routine_key, name, description, purpose, module_key,
        routine_trigger_owner, routine_schedule, state, registry_status, uses_llm,
        execution_platform, code_location, trigger_type, schedule_cron, schedule_timezone, applies_to,
        data_sources, destination_tables, auth_requirements, estimated_cost_note, estimated_monthly_cost, cost_unit,
        failure_behavior, dependencies, source_of_record, notes,
        status_verified_at, status_verified_by, created_by)
      VALUES (_client_id, _routine_key, btrim(_name), NULLIF(btrim(_description), ''), NULLIF(btrim(_purpose), ''), _module_key,
        COALESCE(v_owner, 'unknown'), NULLIF(btrim(_schedule_text), ''), v_state, v_status, _uses_llm,
        COALESCE(_execution_platform, 'unknown'), NULLIF(btrim(_code_location), ''), _trigger_type,
        NULLIF(btrim(_schedule_cron), ''), NULLIF(btrim(_schedule_timezone), ''),
        COALESCE(_applies_to, CASE WHEN _client_id IS NOT NULL THEN 'single_client' ELSE 'unknown' END),
        COALESCE(_data_sources, '{}'::text[]), COALESCE(_destination_tables, '{}'::text[]), NULLIF(btrim(_auth_requirements), ''),
        NULLIF(btrim(_estimated_cost_note), ''), _estimated_monthly_cost, COALESCE(_cost_unit, 'unknown'),
        NULLIF(btrim(_failure_behavior), ''), COALESCE(_dependencies, '{}'::text[]), NULLIF(btrim(_source_of_record), ''),
        NULLIF(btrim(_notes), ''),
        CASE WHEN v_status = 'verified_active' THEN now() END, CASE WHEN v_status = 'verified_active' THEN auth.uid() END, auth.uid())
      RETURNING * INTO r;
      v_created := true;
    ELSE
      UPDATE public.automation_routines SET
        name                   = COALESCE(NULLIF(btrim(_name), ''), name),
        description            = public.ff_patch_text(_description, description),
        purpose                = public.ff_patch_text(_purpose, purpose),
        module_key             = CASE WHEN COALESCE(_clear_module, false) THEN NULL ELSE COALESCE(_module_key, module_key) END,
        routine_trigger_owner  = COALESCE(v_owner, routine_trigger_owner),
        routine_schedule       = public.ff_patch_text(_schedule_text, routine_schedule),
        state                  = v_state,
        registry_status        = v_status,
        uses_llm               = COALESCE(_uses_llm, uses_llm),
        execution_platform     = COALESCE(_execution_platform, execution_platform),
        code_location          = public.ff_patch_text(_code_location, code_location),
        trigger_type           = COALESCE(_trigger_type, trigger_type),
        schedule_cron          = public.ff_patch_text(_schedule_cron, schedule_cron),
        schedule_timezone      = public.ff_patch_text(_schedule_timezone, schedule_timezone),
        applies_to             = COALESCE(_applies_to, applies_to),
        data_sources           = COALESCE(_data_sources, data_sources),
        destination_tables     = COALESCE(_destination_tables, destination_tables),
        auth_requirements      = public.ff_patch_text(_auth_requirements, auth_requirements),
        estimated_cost_note    = public.ff_patch_text(_estimated_cost_note, estimated_cost_note),
        estimated_monthly_cost = COALESCE(_estimated_monthly_cost, estimated_monthly_cost),
        cost_unit              = COALESCE(_cost_unit, cost_unit),
        failure_behavior       = public.ff_patch_text(_failure_behavior, failure_behavior),
        dependencies           = COALESCE(_dependencies, dependencies),
        source_of_record       = public.ff_patch_text(_source_of_record, source_of_record),
        notes                  = public.ff_patch_text(_notes, notes),
        status_verified_at     = CASE WHEN v_status = 'verified_active' AND registry_status <> 'verified_active' THEN now()
                                      WHEN v_status <> 'verified_active' THEN NULL ELSE status_verified_at END,
        status_verified_by     = CASE WHEN v_status = 'verified_active' AND registry_status <> 'verified_active' THEN auth.uid()
                                      WHEN v_status <> 'verified_active' THEN NULL ELSE status_verified_by END
      WHERE id = r.id
      RETURNING * INTO r;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The registry entry is not valid (platform, trigger, applies-to, cost unit and text lengths are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'A routine is already registered under this key.');
  END;

  -- Listed clients: the caller sets only links to clients they can work on;
  -- links to other clients are left exactly as they were.
  IF _client_ids IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM unnest(_client_ids) AS x WHERE x IS NULL OR NOT public.can_access_fulfillment(auth.uid(), x)) THEN
      PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to one of the listed clients.');
    END IF;
    IF cardinality(_client_ids) > 500 THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Too many clients listed.');
    END IF;
    DELETE FROM public.automation_routine_clients a
     WHERE a.routine_id = r.id AND NOT (a.client_id = ANY (_client_ids))
       AND public.can_access_fulfillment(auth.uid(), a.client_id);
    INSERT INTO public.automation_routine_clients (routine_id, client_id, created_by)
    SELECT r.id, x, auth.uid() FROM (SELECT DISTINCT x FROM unnest(_client_ids) AS x) q
    ON CONFLICT DO NOTHING;
  END IF;
  SELECT COALESCE(jsonb_agg(a.client_id ORDER BY a.client_id), '[]'::jsonb) INTO v_clients
    FROM public.automation_routine_clients a
   WHERE a.routine_id = r.id AND public.can_access_fulfillment(auth.uid(), a.client_id);

  RETURN jsonb_build_object('routine', to_jsonb(r), 'created', v_created, 'client_ids', v_clients,
    'note', 'This is a registry entry. Nothing was started, scheduled, paused or approved by saving it.');
END $$;

-- Lets a registered routine say how a run went. One row per run in the run
-- history, and the "last run" fields of the entry. It cannot change a
-- routine's status, schedule or approval, and a run report never makes an
-- entry verified.
--   _succeeded is kept from Phase 4. _status adds partial and skipped; when
--   both are given they must agree (succeeded = true only with 'succeeded').
--   _collection_ok says whether the routine itself worked, separately from
--   what it found.
--   _items_skipped counts items deliberately out of scope (for example sites
--   not mapped to a client), so they need not be called failures.
-- The same _run_id again:
--   * nothing different from what is stored: no-op, "duplicate": true;
--   * something different: the SAME row is updated ("updated": true) when the
--     status is the same or better (failed/skipped < partial < succeeded), or
--     when the report carries a later finished_at. A report that makes the
--     run worse without a later finished_at is refused (CONFLICT).
--   A value that is left out keeps what is stored. There is never a second
--   row for one run id.
-- Legacy routine_run_status (ok / failed / unknown) follows the newest run:
--   succeeded -> ok; partial -> ok when collection_ok is true, otherwise
--   unknown; failed -> failed; skipped -> unchanged.
DROP FUNCTION IF EXISTS public.fulfillment_report_routine_run(text, boolean, text, uuid);
CREATE OR REPLACE FUNCTION public.fulfillment_report_routine_run(
  _routine_key text, _succeeded boolean DEFAULT NULL, _note text DEFAULT NULL, _client_id uuid DEFAULT NULL,
  _run_id text DEFAULT NULL, _status text DEFAULT NULL, _started_at timestamptz DEFAULT NULL, _finished_at timestamptz DEFAULT NULL,
  _collection_ok boolean DEFAULT NULL, _items_processed integer DEFAULT NULL, _items_failed integer DEFAULT NULL,
  _cost numeric DEFAULT NULL, _cost_unit text DEFAULT NULL, _evidence_url text DEFAULT NULL, _items_skipped integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r public.automation_routines;
  x public.automation_routine_runs;
  o public.automation_routine_runs;
  v_status text;
  v_end timestamptz := COALESCE(_finished_at, now());
  v_note text := NULLIF(left(btrim(_note), 1000), '');
  v_url text := NULLIF(btrim(_evidence_url), '');
  v_updated boolean := false;
  v_latest boolean;
BEGIN
  IF public.fulfillment_caller_kind() IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to the routine register.');
  END IF;
  IF _client_id IS NOT NULL AND NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  IF _succeeded IS NULL AND _status IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Say how the run went: succeeded, or a status.');
  END IF;
  v_status := COALESCE(_status, CASE WHEN _succeeded THEN 'succeeded' ELSE 'failed' END);
  IF v_status NOT IN ('succeeded', 'partial', 'failed', 'skipped') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The status must be succeeded, partial, failed or skipped.');
  END IF;
  IF _succeeded IS NOT NULL AND _succeeded <> (v_status = 'succeeded') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'succeeded and status disagree. succeeded is true only for the status "succeeded".');
  END IF;
  IF _run_id IS NOT NULL AND _run_id !~ '^[A-Za-z0-9._:-]{8,200}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The run id must be 8 to 200 letters, digits, dots, colons, dashes or underscores.');
  END IF;

  SELECT * INTO r FROM public.automation_routines
   WHERE routine_key = _routine_key AND client_id IS NOT DISTINCT FROM _client_id FOR UPDATE;
  IF r.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'No routine is registered under this key.');
  END IF;
  IF r.state NOT IN ('active', 'paused') THEN
    PERFORM public.ff_fail('CONFLICT', 'This routine is not registered as active (state: ' || r.state || '). An admin must register it as active first.');
  END IF;

  IF _run_id IS NOT NULL THEN
    SELECT * INTO o FROM public.automation_routine_runs WHERE routine_id = r.id AND run_id = _run_id FOR UPDATE;
  END IF;
  -- A value left out of a repeated report keeps what is stored.
  IF o.id IS NOT NULL THEN
    v_end := COALESCE(_finished_at, o.finished_at);
  END IF;
  IF v_end > now() + interval '10 minutes' OR v_end < now() - interval '35 days'
     OR (COALESCE(_started_at, o.started_at) IS NOT NULL AND COALESCE(_started_at, o.started_at) > v_end) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The run times are not valid (finished within the last 35 days, started before finished).');
  END IF;

  IF o.id IS NOT NULL THEN
    IF o.status = v_status AND v_end = o.finished_at
       AND COALESCE(_started_at, o.started_at) IS NOT DISTINCT FROM o.started_at
       AND COALESCE(_collection_ok, o.collection_ok) IS NOT DISTINCT FROM o.collection_ok
       AND COALESCE(_items_processed, o.items_processed) IS NOT DISTINCT FROM o.items_processed
       AND COALESCE(_items_failed, o.items_failed) IS NOT DISTINCT FROM o.items_failed
       AND COALESCE(_items_skipped, o.items_skipped) IS NOT DISTINCT FROM o.items_skipped
       AND COALESCE(_cost, o.cost) IS NOT DISTINCT FROM o.cost
       AND COALESCE(_cost_unit, o.cost_unit) IS NOT DISTINCT FROM o.cost_unit
       AND COALESCE(v_note, o.summary) IS NOT DISTINCT FROM o.summary
       AND COALESCE(v_url, o.evidence_url) IS NOT DISTINCT FROM o.evidence_url THEN
      RETURN jsonb_build_object('routine', to_jsonb(r), 'run', to_jsonb(o), 'duplicate', true, 'updated', false);
    END IF;
    IF (CASE v_status WHEN 'succeeded' THEN 2 WHEN 'partial' THEN 1 ELSE 0 END)
       < (CASE o.status WHEN 'succeeded' THEN 2 WHEN 'partial' THEN 1 ELSE 0 END)
       AND v_end <= o.finished_at THEN
      PERFORM public.ff_fail('CONFLICT', 'This run is already recorded as ' || o.status || '. A report that makes it worse must carry a later finished_at, or be a new run with its own run id.');
    END IF;
  END IF;

  BEGIN
    IF o.id IS NULL THEN
      INSERT INTO public.automation_routine_runs (routine_id, run_id, started_at, finished_at, status, collection_ok,
        items_processed, items_failed, items_skipped, cost, cost_unit, summary, evidence_url, reported_by, reported_by_kind)
      VALUES (r.id, _run_id, _started_at, v_end, v_status, _collection_ok, _items_processed, _items_failed, _items_skipped,
        _cost, _cost_unit, v_note, v_url, auth.uid(), public.fulfillment_caller_kind())
      RETURNING * INTO x;
    ELSE
      PERFORM set_config('ff.run_update', 'on', true);
      UPDATE public.automation_routine_runs u SET
        status          = v_status,
        started_at      = COALESCE(_started_at, u.started_at),
        finished_at     = v_end,
        collection_ok   = COALESCE(_collection_ok, u.collection_ok),
        items_processed = COALESCE(_items_processed, u.items_processed),
        items_failed    = COALESCE(_items_failed, u.items_failed),
        items_skipped   = COALESCE(_items_skipped, u.items_skipped),
        cost            = COALESCE(_cost, u.cost),
        cost_unit       = COALESCE(_cost_unit, u.cost_unit),
        summary         = COALESCE(v_note, u.summary),
        evidence_url    = COALESCE(v_url, u.evidence_url),
        updated_at      = now(),
        revision        = u.revision + 1
      WHERE u.id = o.id
      RETURNING u.* INTO x;
      PERFORM set_config('ff.run_update', 'off', true);
      v_updated := true;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The run report is not valid (counts, cost, cost unit and evidence address are checked).');
  END;

  -- "Last run" follows the newest run by finish time; a late report of an
  -- older run is kept in the history without moving it backwards. A skipped
  -- run does not change the health shown for the routine. When the run that
  -- is the last one is reported again, the fields follow it.
  v_latest := r.routine_last_run_at IS NULL OR x.finished_at >= r.routine_last_run_at
              OR (v_updated AND o.finished_at = r.routine_last_run_at);
  UPDATE public.automation_routines SET
    routine_run_status          = CASE WHEN NOT v_latest THEN routine_run_status
                                       WHEN x.status = 'succeeded' THEN 'ok'
                                       WHEN x.status = 'partial' THEN CASE WHEN x.collection_ok IS TRUE THEN 'ok' ELSE 'unknown' END
                                       WHEN x.status = 'failed' THEN 'failed'
                                       ELSE routine_run_status END,
    last_run_status             = CASE WHEN v_latest THEN x.status ELSE last_run_status END,
    last_run_note               = CASE WHEN v_latest THEN left(x.summary, 500) ELSE last_run_note END,
    routine_last_run_at         = CASE WHEN v_latest THEN x.finished_at ELSE routine_last_run_at END,
    routine_last_successful_run = CASE
      WHEN x.status = 'succeeded' THEN GREATEST(COALESCE(routine_last_successful_run, x.finished_at), x.finished_at)
      -- This run used to be the last successful one and no longer is.
      WHEN v_updated AND o.status = 'succeeded' AND routine_last_successful_run = o.finished_at THEN
        (SELECT max(u.finished_at) FROM public.automation_routine_runs u WHERE u.routine_id = r.id AND u.status = 'succeeded')
      ELSE routine_last_successful_run END
  WHERE id = r.id
  RETURNING * INTO r;
  RETURN jsonb_build_object('routine', to_jsonb(r), 'run', to_jsonb(x), 'duplicate', false, 'updated', v_updated);
END $$;

-- The registry entry and its reported runs, newest first.
CREATE OR REPLACE FUNCTION public.fulfillment_routine_history(
  _routine_key text, _client_id uuid DEFAULT NULL, _limit integer DEFAULT 50, _before timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r public.automation_routines;
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 50), 1), 200);
  v_runs jsonb;
  v_totals jsonb;
BEGIN
  IF public.fulfillment_caller_kind() IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to the routine register.');
  END IF;
  IF _client_id IS NOT NULL AND NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  SELECT * INTO r FROM public.automation_routines
   WHERE routine_key = _routine_key AND client_id IS NOT DISTINCT FROM _client_id;
  IF r.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'No routine is registered under this key.');
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(q) - 'reported_by' ORDER BY q.finished_at DESC, q.id), '[]'::jsonb) INTO v_runs FROM (
    SELECT * FROM public.automation_routine_runs u
     WHERE u.routine_id = r.id AND (_before IS NULL OR u.finished_at < _before)
     ORDER BY u.finished_at DESC, u.id LIMIT v_limit) q;
  SELECT jsonb_build_object('runs_30_days', count(*),
           'succeeded_30_days', count(*) FILTER (WHERE u.status = 'succeeded'),
           'failed_30_days', count(*) FILTER (WHERE u.status = 'failed'),
           'partial_30_days', count(*) FILTER (WHERE u.status = 'partial'),
           'cost_30_days', sum(u.cost), 'cost_unit', min(u.cost_unit))
    INTO v_totals
    FROM public.automation_routine_runs u
   WHERE u.routine_id = r.id AND u.finished_at >= now() - interval '30 days';
  RETURN jsonb_build_object('routine', to_jsonb(r), 'runs', v_runs, 'totals', v_totals,
    'last_run_at', r.routine_last_run_at, 'last_successful_run_at', r.routine_last_successful_run);
END $$;

-- ---------------------------------------------------------------------------
-- 10. Function privileges
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fulfillment_save_monitored_site(uuid, text, uuid, text, text, text[], text, text, text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_find_monitored_site(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb, text, jsonb, text, text, boolean, timestamptz, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_health_reports(uuid, text, date, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_site_check(uuid, text, text, date, text, text, text, jsonb, integer, integer, text, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_latest_site_checks(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_save_routine(text, uuid, text, text, text, text, boolean, text, text, text, text, text, text, text, uuid[], text[], text[], text, text, numeric, text, text, text[], boolean, text, boolean, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_report_routine_run(text, boolean, text, uuid, text, text, timestamptz, timestamptz, boolean, integer, integer, numeric, text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_routine_history(text, uuid, integer, timestamptz) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fulfillment_save_monitored_site(uuid, text, uuid, text, text, text[], text, text, text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_find_monitored_site(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb, text, jsonb, text, text, boolean, timestamptz, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_health_reports(uuid, text, date, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_site_check(uuid, text, text, date, text, text, text, jsonb, integer, integer, text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_latest_site_checks(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_routine(text, uuid, text, text, text, text, boolean, text, text, text, text, text, text, text, uuid[], text[], text[], text, text, numeric, text, text, text[], boolean, text, boolean, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_report_routine_run(text, boolean, text, uuid, text, text, timestamptz, timestamptz, boolean, integer, integer, numeric, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_routine_history(text, uuid, integer, timestamptz) TO authenticated;
