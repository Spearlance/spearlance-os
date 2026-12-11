-- Fulfillment Phase 4.3: Website Management, the Daily Health Log and the
-- routine registry.
--
-- * website_health_checks: ONE row per website per day. Every check is
--   pass / warn / fail / unknown, and a check that was not run stays unknown.
--   Nothing in this file runs a check or schedules one: an existing monitor
--   reports what it measured through fulfillment_record_health_check.
-- * client_domains, client_contacts: operations facts about a client.
-- * automation_routines: a written register of routines (who owns each, how
--   it is triggered, whether it is active). Registering a routine here does
--   not start, schedule or approve it.
-- * marketing_tools (existing) gains nullable access columns. Its existing
--   policies and its credentials_notes column are untouched; agents never
--   read that table directly (see fulfillment_list_tools).
--
-- Additive only. Applied to Dev only. Production needs a separate approval.
-- Requires: 20261210180000 (helpers) and 20261210190000 (opportunities).
-- Down: supabase/migrations/down/20261210200000_fulfillment_website_management.down.sql
-- Test: supabase/migrations/tests/20261210200000_fulfillment_website_management.test.sql

-- ---------------------------------------------------------------------------
-- 1. marketing_tools (existing): access facts
-- ---------------------------------------------------------------------------
ALTER TABLE public.marketing_tools
  ADD COLUMN IF NOT EXISTS tool_account_id            text,
  ADD COLUMN IF NOT EXISTS tool_permissions           text,
  ADD COLUMN IF NOT EXISTS tool_access_status         text,
  ADD COLUMN IF NOT EXISTS website_execution_platform text,
  ADD COLUMN IF NOT EXISTS last_verified_at           timestamptz,
  ADD COLUMN IF NOT EXISTS record_key                 text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketing_tools_tenant_key') THEN
    ALTER TABLE public.marketing_tools ADD CONSTRAINT marketing_tools_tenant_key UNIQUE (client_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketing_tools_access_status') THEN
    ALTER TABLE public.marketing_tools ADD CONSTRAINT marketing_tools_access_status
      CHECK (tool_access_status IS NULL OR tool_access_status IN ('active', 'pending', 'revoked', 'unknown'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketing_tools_execution_platform') THEN
    ALTER TABLE public.marketing_tools ADD CONSTRAINT marketing_tools_execution_platform
      CHECK (website_execution_platform IS NULL OR website_execution_platform IN
        ('duda', 'wordpress', 'webflow', 'shopify', 'custom', 'other'));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS marketing_tools_client_record_key
  ON public.marketing_tools (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON COLUMN public.marketing_tools.tool_account_id IS
  'The account identifier at the provider (an id, never a password, token or key).';

-- ---------------------------------------------------------------------------
-- 2. Domains and contacts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_domains (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  domain              text NOT NULL,
  is_primary          boolean NOT NULL DEFAULT false,
  domain_registrar    text,
  dns_provider        text,
  hosting_provider    text,
  domain_nameservers  text[],
  domain_auto_renewal text NOT NULL DEFAULT 'unknown',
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
  CONSTRAINT client_domains_tenant_key UNIQUE (client_id, id),
  CONSTRAINT client_domains_natural_key UNIQUE (client_id, domain),
  CONSTRAINT client_domains_format CHECK (domain = lower(domain) AND domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  CONSTRAINT client_domains_auto_renewal CHECK (domain_auto_renewal IN ('on', 'off', 'unknown')),
  CONSTRAINT client_domains_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS client_domains_one_primary ON public.client_domains (client_id) WHERE is_primary;

-- Which tool account holds a domain (registrar, DNS or hosting account).
CREATE TABLE IF NOT EXISTS public.client_domain_accounts (
  client_id    uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  domain_id    uuid NOT NULL,
  tool_id      uuid NOT NULL,
  account_role text NOT NULL DEFAULT 'other',
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (domain_id, tool_id, account_role),
  CONSTRAINT client_domain_accounts_domain_fk FOREIGN KEY (client_id, domain_id)
    REFERENCES public.client_domains (client_id, id) ON DELETE CASCADE,
  CONSTRAINT client_domain_accounts_tool_fk FOREIGN KEY (client_id, tool_id)
    REFERENCES public.marketing_tools (client_id, id) ON DELETE CASCADE,
  CONSTRAINT client_domain_accounts_role CHECK (account_role IN ('registrar', 'dns', 'hosting', 'other'))
);

-- People at the client and what each may approve. Personal data: people on
-- the Spearlance team only; agent accounts cannot read it.
CREATE TABLE IF NOT EXISTS public.client_contacts (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id            uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  full_name            text NOT NULL,
  client_contact_role  text,
  client_contact_email text,
  phone                text,
  approval_authority   text NOT NULL DEFAULT 'none',
  is_primary           boolean NOT NULL DEFAULT false,
  status               text NOT NULL DEFAULT 'active',
  notes                text,
  last_verified_at     timestamptz,
  record_key           text,
  created_by           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_contacts_tenant_key UNIQUE (client_id, id),
  CONSTRAINT client_contacts_name CHECK (length(btrim(full_name)) BETWEEN 1 AND 200),
  CONSTRAINT client_contacts_email CHECK (client_contact_email IS NULL OR client_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT client_contacts_authority CHECK (approval_authority IN ('none', 'content', 'publish', 'spend', 'all')),
  CONSTRAINT client_contacts_status CHECK (status IN ('active', 'former'))
);
CREATE UNIQUE INDEX IF NOT EXISTS client_contacts_email_key
  ON public.client_contacts (client_id, lower(client_contact_email)) WHERE client_contact_email IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Routine registry. client_id is NULL for a routine that covers every
--    client (for example a monitor of all sites). A row here is a record of a
--    routine, never the thing that runs it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automation_routines (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id                   uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  routine_key                 text NOT NULL,
  name                        text NOT NULL,
  description                 text,
  module_key                  text REFERENCES public.fulfillment_modules(key),
  routine_trigger_owner       text NOT NULL DEFAULT 'unknown',
  routine_schedule            text,
  state                       text NOT NULL DEFAULT 'proposed',
  uses_llm                    boolean,
  reads_from                  text,
  writes_to                   text,
  routine_run_status          text NOT NULL DEFAULT 'unknown',
  routine_last_run_at         timestamptz,
  routine_last_successful_run timestamptz,
  last_run_note               text,
  activation_approved_by      text,
  activation_approved_at      timestamptz,
  notes                       text,
  last_verified_at            timestamptz,
  verification_status         text NOT NULL DEFAULT 'needs_review',
  record_key                  text,
  created_by                  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT automation_routines_key_format CHECK (routine_key ~ '^[a-z0-9][a-z0-9_-]{2,79}$'),
  CONSTRAINT automation_routines_owner CHECK (routine_trigger_owner IN
    ('viktor', 'claude_routine', 'chatgpt', 'supabase_cron', 'vercel_cron', 'clickup', 'person', 'unknown')),
  CONSTRAINT automation_routines_state CHECK (state IN ('active', 'paused', 'held', 'proposed', 'retired', 'unknown')),
  CONSTRAINT automation_routines_run_status CHECK (routine_run_status IN ('ok', 'failed', 'unknown')),
  CONSTRAINT automation_routines_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
CREATE UNIQUE INDEX IF NOT EXISTS automation_routines_key
  ON public.automation_routines (COALESCE(client_id, '00000000-0000-0000-0000-000000000000'::uuid), routine_key);
CREATE UNIQUE INDEX IF NOT EXISTS automation_routines_tenant_key ON public.automation_routines (client_id, id);
COMMENT ON TABLE public.automation_routines IS
  'Register of routines. A row does not start, schedule or approve anything.';

CREATE TABLE IF NOT EXISTS public.automation_routine_tools (
  client_id  uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  routine_id uuid NOT NULL REFERENCES public.automation_routines(id) ON DELETE CASCADE,
  tool_id    uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (routine_id, tool_id),
  CONSTRAINT automation_routine_tools_tool_fk FOREIGN KEY (client_id, tool_id)
    REFERENCES public.marketing_tools (client_id, id) ON DELETE CASCADE
);

-- What the audit documented, recorded as "needs review": nobody has yet
-- confirmed schedules or owners (audit blocker B2). No state is changed by
-- recording them.
INSERT INTO public.automation_routines
  (routine_key, name, description, module_key, routine_trigger_owner, routine_schedule, state, uses_llm, reads_from, writes_to, notes)
VALUES
  ('duda-daily-monitor', 'Daily Duda monitor', 'Checks each Duda site for reachability, TLS and domain expiry.', 'website',
   'viktor', 'Daily; time not documented', 'active', NULL, 'Duda sites', 'Nothing in SpearlanceOS yet',
   'Existing monitor. To fill the Daily Health Log it should report through record_health_check; do not build a second monitor. Run time, alert destination and script location are undocumented.'),
  ('bing-weekly-technical', 'Bing weekly technical collection', 'Weekly technical collection for four clients.', 'seo',
   'viktor', 'Weekly', 'paused', NULL, 'Bing Webmaster Tools', NULL, 'Name and schedule not documented.'),
  ('bing-monthly-performance', 'Bing monthly search performance', 'Monthly search performance for four clients.', 'seo',
   'viktor', 'Monthly', 'paused', NULL, 'Bing Webmaster Tools', NULL, 'Name and schedule not documented.'),
  ('auto-blogger', 'Auto Blogger', 'Proposes blog topics.', NULL,
   'claude_routine', 'Hourly', 'held', true, 'Supabase, Duda, Tavily, DataForSEO', 'blog_topics', 'Held by its own HOLD_ALL switch.'),
  ('google-ads-review', 'Google Ads review routine', 'Reviews at 72 hours, weekly, monthly and quarterly. People make every account change.', 'google_ads',
   'claude_routine', 'Not confirmed', 'unknown', true, 'Windsor, DataForSEO', NULL, 'Whether it is scheduled is not known.'),
  ('task-qa-agent', 'Task QA agent', 'Calls the task-qa-agent function to check finished tasks.', NULL,
   'viktor', 'On demand', 'active', true, 'tasks', 'task_qa_runs', 'Hosting not documented.'),
  ('task-qa-reap', 'Task QA reaper', 'Clears stuck QA runs.', NULL,
   'supabase_cron', 'Every 5 minutes', 'active', false, 'task_qa_runs', 'task_qa_runs', 'Seen scheduled in Dev.'),
  ('windsor-sync-nightly', 'Windsor nightly sync', 'Nightly ads and analytics sync.', NULL,
   'supabase_cron', 'Nightly', 'active', false, 'Windsor', 'Reporting tables', 'Seen scheduled in Dev.'),
  ('lighthouse-weekly-audit', 'Lighthouse weekly audit', 'Weekly performance audit.', 'website',
   'supabase_cron', 'Weekly', 'active', false, 'PageSpeed', 'Lighthouse tables', 'Seen scheduled in Dev.'),
  ('check-trial-expirations-daily', 'Trial expiry check', 'Daily trial expiry check.', NULL,
   'supabase_cron', 'Daily', 'active', false, 'clients', 'clients', 'Seen scheduled in Dev.'),
  ('fulfillment-outbox-worker', 'Fulfillment ClickUp worker', 'Sends queued task changes to ClickUp.', NULL,
   'person', 'Not scheduled', 'proposed', false, 'fulfillment_outbox', 'ClickUp', 'Built in Phase 3. Runs only when an admin calls it. Scheduling needs approval.'),
  ('website-health-daily', 'Daily website health collection', 'One health record per site per day.', 'website',
   'unknown', 'Daily', 'proposed', false, 'Client sites', 'website_health_checks', 'Proposed only. Prefer extending duda-daily-monitor over a second schedule.')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Daily Health Log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.website_health_checks (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  site_url          text NOT NULL,
  check_date        date NOT NULL,
  domain_id         uuid,
  reachability      text NOT NULL DEFAULT 'unknown',
  tls               text NOT NULL DEFAULT 'unknown',
  domain_expiry     text NOT NULL DEFAULT 'unknown',
  https_redirect    text NOT NULL DEFAULT 'unknown',
  robots_txt        text NOT NULL DEFAULT 'unknown',
  sitemap           text NOT NULL DEFAULT 'unknown',
  homepage_content  text NOT NULL DEFAULT 'unknown',
  indexability      text NOT NULL DEFAULT 'unknown',
  overall_status    text GENERATED ALWAYS AS (
    CASE
      WHEN 'fail' IN (reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability) THEN 'fail'
      WHEN 'warn' IN (reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability) THEN 'warn'
      WHEN 'pass' IN (reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability) THEN 'pass'
      ELSE 'unknown'
    END) STORED,
  checks_tested     integer GENERATED ALWAYS AS (
    (reachability <> 'unknown')::int + (tls <> 'unknown')::int + (domain_expiry <> 'unknown')::int
    + (https_redirect <> 'unknown')::int + (robots_txt <> 'unknown')::int + (sitemap <> 'unknown')::int
    + (homepage_content <> 'unknown')::int + (indexability <> 'unknown')::int) STORED,
  http_status       integer,
  response_time_ms  integer,
  tls_expires_on    date,
  domain_expires_on date,
  findings          jsonb NOT NULL DEFAULT '[]'::jsonb,
  collector         text NOT NULL,
  reports           integer NOT NULL DEFAULT 1,
  checked_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_health_checks_tenant_key UNIQUE (client_id, id),
  CONSTRAINT website_health_checks_one_per_day UNIQUE (client_id, site_url, check_date),
  CONSTRAINT website_health_checks_domain_fk FOREIGN KEY (client_id, domain_id)
    REFERENCES public.client_domains (client_id, id) ON DELETE SET NULL (domain_id),
  CONSTRAINT website_health_checks_site CHECK (site_url = public.normalize_page_url(site_url) AND site_url ~ '^https?://[^/]+/$'),
  CONSTRAINT website_health_checks_values CHECK (
    reachability     IN ('pass', 'warn', 'fail', 'unknown') AND tls          IN ('pass', 'warn', 'fail', 'unknown')
    AND domain_expiry IN ('pass', 'warn', 'fail', 'unknown') AND https_redirect IN ('pass', 'warn', 'fail', 'unknown')
    AND robots_txt   IN ('pass', 'warn', 'fail', 'unknown') AND sitemap      IN ('pass', 'warn', 'fail', 'unknown')
    AND homepage_content IN ('pass', 'warn', 'fail', 'unknown') AND indexability IN ('pass', 'warn', 'fail', 'unknown')),
  CONSTRAINT website_health_checks_findings CHECK (jsonb_typeof(findings) = 'array' AND pg_column_size(findings) <= 8192),
  CONSTRAINT website_health_checks_collector CHECK (collector ~ '^[a-z0-9][a-z0-9_-]{2,79}$')
);
CREATE INDEX IF NOT EXISTS idx_website_health_checks_client_date ON public.website_health_checks (client_id, check_date DESC);
COMMENT ON TABLE public.website_health_checks IS
  'Daily Health Log: one row per website per day. A check that was not run is "unknown", never "pass".';
COMMENT ON COLUMN public.website_health_checks.site_url IS 'Normalized site root, for example https://example.com/.';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['client_domains', 'client_contacts', 'automation_routines', 'website_health_checks'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Grants and row-level security
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.client_domains, public.client_domain_accounts, public.client_contacts,
              public.automation_routines, public.automation_routine_tools, public.website_health_checks
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.client_domains, public.client_domain_accounts, public.client_contacts,
                public.automation_routines, public.automation_routine_tools, public.website_health_checks
  TO authenticated;

ALTER TABLE public.client_domains           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_domain_accounts   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_contacts          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_routines      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_routine_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_health_checks    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Fulfillment staff can read client domains" ON public.client_domains;
CREATE POLICY "Fulfillment staff can read client domains" ON public.client_domains FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()));
DROP POLICY IF EXISTS "Fulfillment staff can read domain accounts" ON public.client_domain_accounts;
CREATE POLICY "Fulfillment staff can read domain accounts" ON public.client_domain_accounts FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()) AND (SELECT public.fulfillment_caller_kind()) IN ('admin', 'fmm'));
DROP POLICY IF EXISTS "Spearlance people can read client contacts" ON public.client_contacts;
CREATE POLICY "Spearlance people can read client contacts" ON public.client_contacts FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()) AND (SELECT public.fulfillment_caller_kind()) IN ('admin', 'fmm'));
DROP POLICY IF EXISTS "Fulfillment callers can read routines" ON public.automation_routines;
CREATE POLICY "Fulfillment callers can read routines" ON public.automation_routines FOR SELECT TO authenticated
  USING ((client_id IS NULL AND (SELECT public.fulfillment_caller_kind()) IS NOT NULL)
         OR client_id IN (SELECT public.fulfillment_client_ids()));
DROP POLICY IF EXISTS "Fulfillment staff can read routine tools" ON public.automation_routine_tools;
CREATE POLICY "Fulfillment staff can read routine tools" ON public.automation_routine_tools FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_client_ids()) AND (SELECT public.fulfillment_caller_kind()) IN ('admin', 'fmm'));
DROP POLICY IF EXISTS "Website staff can read health checks" ON public.website_health_checks;
CREATE POLICY "Website staff can read health checks" ON public.website_health_checks FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('website')));

-- ---------------------------------------------------------------------------
-- 6. Functions
-- ---------------------------------------------------------------------------

-- The tools and accounts of a client WITHOUT credentials, notes or cost. This
-- is the only way an agent account sees marketing_tools.
CREATE OR REPLACE FUNCTION public.fulfillment_list_tools(_client_id uuid)
RETURNS TABLE (id uuid, name text, category text, url text, owner text, tool_account_id text,
               tool_access_status text, website_execution_platform text, last_verified_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  RETURN QUERY
    SELECT t.id, t.name, t.category, t.url, t.owner, t.tool_account_id, t.tool_access_status,
           t.website_execution_platform, t.last_verified_at
      FROM public.marketing_tools t WHERE t.client_id = _client_id ORDER BY t.name;
END $$;

-- Records what a monitor measured for one site on one day. A second report on
-- the same day updates the same row: a tested result replaces the earlier
-- one, and "unknown" never erases a result that was already tested.
CREATE OR REPLACE FUNCTION public.fulfillment_record_health_check(
  _client_id uuid, _site_url text, _check_date date, _collector text,
  _checks jsonb, _measurements jsonb DEFAULT '{}'::jsonb, _findings jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  h public.website_health_checks;
  v_site text := public.normalize_page_url(_site_url);
  v_host text;
  v_domain uuid;
  v_created boolean;
  v_bad text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'website');
  IF v_site IS NULL OR v_site !~ '^https?://[^/]+/$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The site must be a site root such as https://example.com/.');
  END IF;
  IF _check_date IS NULL OR _check_date > CURRENT_DATE + 1 OR _check_date < CURRENT_DATE - 7 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The check date must be within the last 7 days.');
  END IF;
  IF _checks IS NULL OR jsonb_typeof(_checks) <> 'object' OR jsonb_typeof(COALESCE(_measurements, '{}'::jsonb)) <> 'object'
     OR jsonb_typeof(COALESCE(_findings, '[]'::jsonb)) <> 'array' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'checks and measurements must be objects and findings a list.');
  END IF;
  SELECT key INTO v_bad FROM jsonb_each_text(_checks)
   WHERE key NOT IN ('reachability', 'tls', 'domain_expiry', 'https_redirect', 'robots_txt', 'sitemap', 'homepage_content', 'indexability')
      OR value NOT IN ('pass', 'warn', 'fail', 'unknown') LIMIT 1;
  IF v_bad IS NOT NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown check or result: ' || left(v_bad, 40) || '.');
  END IF;

  v_host := regexp_replace(substring(v_site FROM '^https?://([^/:]+)'), '^www\.', '');
  SELECT id INTO v_domain FROM public.client_domains WHERE client_id = _client_id AND domain = v_host;

  v_created := NOT EXISTS (SELECT 1 FROM public.website_health_checks
                            WHERE client_id = _client_id AND site_url = v_site AND check_date = _check_date);

  BEGIN
    INSERT INTO public.website_health_checks AS w (client_id, site_url, check_date, domain_id, collector,
      reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability,
      http_status, response_time_ms, tls_expires_on, domain_expires_on, findings, created_by)
    VALUES (_client_id, v_site, _check_date, v_domain, _collector,
      COALESCE(_checks->>'reachability', 'unknown'), COALESCE(_checks->>'tls', 'unknown'),
      COALESCE(_checks->>'domain_expiry', 'unknown'), COALESCE(_checks->>'https_redirect', 'unknown'),
      COALESCE(_checks->>'robots_txt', 'unknown'), COALESCE(_checks->>'sitemap', 'unknown'),
      COALESCE(_checks->>'homepage_content', 'unknown'), COALESCE(_checks->>'indexability', 'unknown'),
      (_measurements->>'http_status')::integer, (_measurements->>'response_time_ms')::integer,
      (_measurements->>'tls_expires_on')::date, (_measurements->>'domain_expires_on')::date,
      COALESCE(_findings, '[]'::jsonb), auth.uid())
    ON CONFLICT (client_id, site_url, check_date) DO UPDATE SET
      reachability      = CASE WHEN EXCLUDED.reachability     <> 'unknown' THEN EXCLUDED.reachability     ELSE w.reachability END,
      tls               = CASE WHEN EXCLUDED.tls              <> 'unknown' THEN EXCLUDED.tls              ELSE w.tls END,
      domain_expiry     = CASE WHEN EXCLUDED.domain_expiry    <> 'unknown' THEN EXCLUDED.domain_expiry    ELSE w.domain_expiry END,
      https_redirect    = CASE WHEN EXCLUDED.https_redirect   <> 'unknown' THEN EXCLUDED.https_redirect   ELSE w.https_redirect END,
      robots_txt        = CASE WHEN EXCLUDED.robots_txt       <> 'unknown' THEN EXCLUDED.robots_txt       ELSE w.robots_txt END,
      sitemap           = CASE WHEN EXCLUDED.sitemap          <> 'unknown' THEN EXCLUDED.sitemap          ELSE w.sitemap END,
      homepage_content  = CASE WHEN EXCLUDED.homepage_content <> 'unknown' THEN EXCLUDED.homepage_content ELSE w.homepage_content END,
      indexability      = CASE WHEN EXCLUDED.indexability     <> 'unknown' THEN EXCLUDED.indexability     ELSE w.indexability END,
      http_status       = COALESCE(EXCLUDED.http_status, w.http_status),
      response_time_ms  = COALESCE(EXCLUDED.response_time_ms, w.response_time_ms),
      tls_expires_on    = COALESCE(EXCLUDED.tls_expires_on, w.tls_expires_on),
      domain_expires_on = COALESCE(EXCLUDED.domain_expires_on, w.domain_expires_on),
      findings          = CASE WHEN jsonb_array_length(EXCLUDED.findings) > 0 THEN EXCLUDED.findings ELSE w.findings END,
      domain_id         = COALESCE(w.domain_id, EXCLUDED.domain_id),
      collector         = EXCLUDED.collector,
      reports           = w.reports + 1,
      checked_at        = now()
    RETURNING w.* INTO h;
  EXCEPTION
    WHEN check_violation OR not_null_violation OR invalid_text_representation OR datetime_field_overflow
      OR invalid_datetime_format OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The health record is not valid (collector, measurements and findings size are checked).');
  END;

  -- Keep the domain's expiry date current when the monitor measured it.
  IF h.domain_id IS NOT NULL AND h.domain_expires_on IS NOT NULL THEN
    UPDATE public.client_domains SET expiry_date = h.domain_expires_on, last_verified_at = now(),
           data_source = COALESCE(data_source, _collector)
     WHERE id = h.domain_id AND expiry_date IS DISTINCT FROM h.domain_expires_on;
  END IF;

  RETURN jsonb_build_object('health_check', to_jsonb(h), 'created', v_created,
    'needs_attention', h.overall_status IN ('fail', 'warn'));
END $$;

-- Lets a registered routine say how its last run went. It cannot change a
-- routine's state, schedule or approval.
CREATE OR REPLACE FUNCTION public.fulfillment_report_routine_run(
  _routine_key text, _succeeded boolean, _note text DEFAULT NULL, _client_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r public.automation_routines;
BEGIN
  IF public.fulfillment_caller_kind() IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to the routine register.');
  END IF;
  IF _client_id IS NOT NULL AND NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  SELECT * INTO r FROM public.automation_routines
   WHERE routine_key = _routine_key AND client_id IS NOT DISTINCT FROM _client_id FOR UPDATE;
  IF r.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'No routine is registered under this key.');
  END IF;
  IF r.state NOT IN ('active', 'paused') THEN
    PERFORM public.ff_fail('CONFLICT', 'This routine is not registered as active (state: ' || r.state || '). An admin must register it as active first.');
  END IF;
  UPDATE public.automation_routines SET
    routine_run_status          = CASE WHEN _succeeded THEN 'ok' ELSE 'failed' END,
    routine_last_run_at         = now(),
    routine_last_successful_run = CASE WHEN _succeeded THEN now() ELSE routine_last_successful_run END,
    last_run_note               = left(_note, 500)
  WHERE id = r.id
  RETURNING * INTO r;
  RETURN jsonb_build_object('routine', to_jsonb(r));
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_list_tools(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_report_routine_run(text, boolean, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_tools(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_report_routine_run(text, boolean, text, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Tasks can point at the new record types. The Phase 3 rule is widened,
--    not replaced: the four original source types behave as before.
-- ---------------------------------------------------------------------------
ALTER TABLE public.fulfillment_task_refs DROP CONSTRAINT IF EXISTS fulfillment_task_refs_source;
ALTER TABLE public.fulfillment_task_refs ADD CONSTRAINT fulfillment_task_refs_source CHECK (
  source_type IN ('none', 'buyer_question', 'website_page', 'service',
                  'keyword', 'technical_seo_issue', 'authority_opportunity', 'website_health_check')
  AND ((source_type = 'none') = (source_id IS NULL)));

CREATE OR REPLACE FUNCTION public.ff_source_exists(_client_id uuid, _source_type text, _source_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT CASE _source_type
    WHEN 'buyer_question'        THEN EXISTS (SELECT 1 FROM public.buyer_questions         WHERE id = _source_id AND client_id = _client_id)
    WHEN 'website_page'          THEN EXISTS (SELECT 1 FROM public.website_pages           WHERE id = _source_id AND client_id = _client_id)
    WHEN 'service'               THEN EXISTS (SELECT 1 FROM public.services                WHERE id = _source_id AND client_id = _client_id)
    WHEN 'keyword'               THEN EXISTS (SELECT 1 FROM public.keywords                WHERE id = _source_id AND client_id = _client_id)
    WHEN 'technical_seo_issue'   THEN EXISTS (SELECT 1 FROM public.technical_seo_issues    WHERE id = _source_id AND client_id = _client_id)
    WHEN 'authority_opportunity' THEN EXISTS (SELECT 1 FROM public.authority_opportunities WHERE id = _source_id AND client_id = _client_id)
    WHEN 'website_health_check'  THEN EXISTS (SELECT 1 FROM public.website_health_checks   WHERE id = _source_id AND client_id = _client_id)
    ELSE false END;
$$;
REVOKE ALL ON FUNCTION public.ff_source_exists(uuid, text, uuid) FROM PUBLIC, anon, authenticated;

-- Same function as Phase 3 with one change: the source check calls
-- ff_source_exists, so the new record types are accepted.
CREATE OR REPLACE FUNCTION public.fulfillment_create_task(
  _client_id uuid, _module_key text, _title text, _acceptance_criteria text, _dedupe_key text,
  _description text DEFAULT NULL, _source_type text DEFAULT 'none', _source_id uuid DEFAULT NULL,
  _risk_level text DEFAULT 'standard', _action_scope text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  m public.client_clickup_mappings;
  v_list text;
  t public.fulfillment_task_refs;
BEGIN
  IF NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  IF NOT public.has_fulfillment_module(_client_id, _module_key) THEN
    PERFORM public.ff_fail('MODULE_DISABLED', 'This module is not active for the client.');
  END IF;

  -- Same key again returns the same task: safe to retry.
  SELECT * INTO t FROM public.fulfillment_task_refs WHERE client_id = _client_id AND dedupe_key = _dedupe_key;
  IF t.id IS NOT NULL THEN
    RETURN jsonb_build_object('task', to_jsonb(t), 'duplicate', true);
  END IF;

  SELECT * INTO m FROM public.client_clickup_mappings WHERE client_id = _client_id;
  SELECT list_id INTO v_list FROM public.client_clickup_lists WHERE client_id = _client_id AND module_key = _module_key;
  IF m.id IS NULL OR m.mapping_state <> 'verified' OR m.folder_id IS NULL THEN
    PERFORM public.ff_fail('MAPPING_MISSING', 'This client has no verified ClickUp mapping. An admin must set and verify it.');
  END IF;
  IF v_list IS NULL THEN
    PERFORM public.ff_fail('MAPPING_MISSING', 'No ClickUp list is set for this module on this client.');
  END IF;

  IF _source_type <> 'none' AND NOT COALESCE(public.ff_source_exists(_client_id, _source_type, _source_id), false) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The source record was not found for this client.');
  END IF;

  BEGIN
    INSERT INTO public.fulfillment_task_refs (client_id, module_key, title, description, acceptance_criteria, source_type, source_id,
      dedupe_key, risk_level, action_scope, clickup_list_id, clickup_folder_id, mapping_version, created_by)
    VALUES (_client_id, _module_key, btrim(_title), _description, btrim(_acceptance_criteria), _source_type, _source_id,
      _dedupe_key, _risk_level, _action_scope, v_list, m.folder_id, m.mapping_version, auth.uid())
    RETURNING * INTO t;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT * INTO t FROM public.fulfillment_task_refs WHERE client_id = _client_id AND dedupe_key = _dedupe_key;
      RETURN jsonb_build_object('task', to_jsonb(t), 'duplicate', true);
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The task details are not valid (title, acceptance criteria, key, risk and action scope are checked).');
  END;

  INSERT INTO public.fulfillment_outbox (client_id, task_ref_id, kind, idempotency_key)
  VALUES (_client_id, t.id, 'create_task', 'create:' || t.id::text);

  RETURN jsonb_build_object('task', to_jsonb(t), 'duplicate', false);
END $$;
