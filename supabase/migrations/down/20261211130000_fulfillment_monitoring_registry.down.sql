-- Down for 20261211130000_fulfillment_monitoring_registry.sql.
--
-- Lost when this runs: the monitored-site records (which site belongs to which
-- client, platform ids, alternate hosts), the health report history
-- (website_health_reports), the results of the non-daily checks, the check
-- catalogue, the run history of routines, and every registry field added by
-- that migration (purpose, platform, code location, cron, clients, sources,
-- destinations, access, cost, failure behaviour, dependencies, registry
-- status). Export first if any of it matters.
--
-- Kept: the Daily Health Log day rows (without the added columns), the routine
-- rows with their Phase 4 columns, and audit rows already written.
--
-- The two functions the migration replaced are put back exactly as
-- 20261210200000_fulfillment_website_management.sql wrote them. The schedule
-- text and notes of 'duda-daily-monitor' and the notes of 'website-health-daily'
-- are put back to their Phase 4 wording.
--
-- The Fulfillment edge function must be on a version that calls the Phase 4
-- forms (no submission_id, entry_points or collection) when this runs, and
-- must not be offering the monitoring operations (opsMonitoring.ts).
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261211130000';

-- 1. Functions added or replaced.
DROP FUNCTION IF EXISTS public.fulfillment_routine_history(text, uuid, integer, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_report_routine_run(text, boolean, text, uuid, text, text, timestamptz, timestamptz, boolean, integer, integer, numeric, text, text, integer);
DROP FUNCTION IF EXISTS public.fulfillment_save_routine(text, uuid, text, text, text, text, boolean, text, text, text, text, text, text, text, uuid[], text[], text[], text, text, numeric, text, text, text[], boolean, text, boolean, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_latest_site_checks(uuid, text);
DROP FUNCTION IF EXISTS public.fulfillment_record_site_check(uuid, text, text, date, text, text, text, jsonb, integer, integer, text, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_health_reports(uuid, text, date, integer, text);
DROP FUNCTION IF EXISTS public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb, text, jsonb, text, text, boolean, timestamptz, jsonb);
DROP FUNCTION IF EXISTS public.ff_health_response(public.website_health_checks);
DROP FUNCTION IF EXISTS public.fulfillment_find_monitored_site(text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_save_monitored_site(uuid, text, uuid, text, text, text[], text, text, text, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.ff_require_monitored_site(uuid, text);
DROP FUNCTION IF EXISTS public.ff_resolve_monitored_site(uuid, text);

-- 2. Registry: triggers, tables and columns.
DROP TRIGGER IF EXISTS automation_routines_audit ON public.automation_routines;
DROP TRIGGER IF EXISTS automation_routines_status_sync ON public.automation_routines;
DROP FUNCTION IF EXISTS public.fulfillment_audit_routine();
DROP FUNCTION IF EXISTS public.ff_routine_status_sync();
DROP TABLE IF EXISTS public.automation_routine_runs;
DROP TABLE IF EXISTS public.automation_routine_clients;

UPDATE public.automation_routines SET
  name = 'Daily Duda monitor',
  description = 'Checks each Duda site for reachability, TLS and domain expiry.',
  routine_schedule = 'Daily; time not documented',
  uses_llm = NULL,
  reads_from = 'Duda sites',
  writes_to = 'Nothing in SpearlanceOS yet',
  notes = 'Existing monitor. To fill the Daily Health Log it should report through record_health_check; do not build a second monitor. Run time, alert destination and script location are undocumented.',
  verification_status = 'needs_review'
 WHERE client_id IS NULL AND routine_key = 'duda-daily-monitor' AND source_of_record = 'Viktor inventory 2026-12-10';
UPDATE public.automation_routines SET
  notes = 'Proposed only. Prefer extending duda-daily-monitor over a second schedule.'
 WHERE client_id IS NULL AND routine_key = 'website-health-daily' AND notes LIKE 'SUPERSEDED.%';

ALTER TABLE public.automation_routines
  DROP CONSTRAINT IF EXISTS automation_routines_registry_status,
  DROP CONSTRAINT IF EXISTS automation_routines_status_agrees,
  DROP CONSTRAINT IF EXISTS automation_routines_platform,
  DROP CONSTRAINT IF EXISTS automation_routines_trigger_type,
  DROP CONSTRAINT IF EXISTS automation_routines_applies_to,
  DROP CONSTRAINT IF EXISTS automation_routines_text_sizes,
  DROP COLUMN IF EXISTS purpose,
  DROP COLUMN IF EXISTS execution_platform,
  DROP COLUMN IF EXISTS code_location,
  DROP COLUMN IF EXISTS trigger_type,
  DROP COLUMN IF EXISTS schedule_cron,
  DROP COLUMN IF EXISTS schedule_timezone,
  DROP COLUMN IF EXISTS applies_to,
  DROP COLUMN IF EXISTS data_sources,
  DROP COLUMN IF EXISTS destination_tables,
  DROP COLUMN IF EXISTS auth_requirements,
  DROP COLUMN IF EXISTS estimated_cost_note,
  DROP COLUMN IF EXISTS estimated_monthly_cost,
  DROP COLUMN IF EXISTS cost_unit,
  DROP COLUMN IF EXISTS failure_behavior,
  DROP COLUMN IF EXISTS dependencies,
  DROP COLUMN IF EXISTS source_of_record,
  DROP COLUMN IF EXISTS registry_status,
  DROP COLUMN IF EXISTS status_verified_at,
  DROP COLUMN IF EXISTS status_verified_by,
  DROP COLUMN IF EXISTS last_run_status;
COMMENT ON TABLE public.automation_routines IS
  'Register of routines. A row does not start, schedule or approve anything.';
COMMENT ON COLUMN public.automation_routines.state IS NULL;
COMMENT ON COLUMN public.automation_routines.routine_last_successful_run IS NULL;

-- 3. Non-daily checks and the catalogue.
DROP TABLE IF EXISTS public.website_check_results;
DROP TABLE IF EXISTS public.website_check_types;

-- 4. Health log: history and the added columns.
DROP TABLE IF EXISTS public.website_health_reports;
DROP FUNCTION IF EXISTS public.ff_append_only();
DROP FUNCTION IF EXISTS public.ff_routine_run_guard();
ALTER TABLE public.website_health_checks
  DROP CONSTRAINT IF EXISTS website_health_checks_site_fk,
  DROP CONSTRAINT IF EXISTS website_health_checks_collection,
  DROP COLUMN IF EXISTS health_summary,
  DROP COLUMN IF EXISTS coverage_label,
  DROP COLUMN IF EXISTS fully_tested,
  DROP COLUMN IF EXISTS site_id,
  DROP COLUMN IF EXISTS entry_points,
  DROP COLUMN IF EXISTS collection_status,
  DROP COLUMN IF EXISTS collection_reason,
  DROP COLUMN IF EXISTS collection_failed,
  DROP COLUMN IF EXISTS last_collection_failed_at,
  DROP COLUMN IF EXISTS confirmed,
  DROP COLUMN IF EXISTS last_submission_id,
  DROP COLUMN IF EXISTS last_observed_at,
  DROP COLUMN IF EXISTS first_failed_at,
  DROP COLUMN IF EXISTS recovered_at,
  DROP COLUMN IF EXISTS worst_state_today;
COMMENT ON COLUMN public.website_health_checks.reports IS NULL;

-- 5. Monitored sites and the small helpers.
DROP TABLE IF EXISTS public.monitored_sites;
DROP FUNCTION IF EXISTS public.ff_valid_hosts(text[]);
DROP FUNCTION IF EXISTS public.ff_twin_host(text);
DROP FUNCTION IF EXISTS public.ff_url_host(text);
DROP FUNCTION IF EXISTS public.ff_check_rank(text);

-- 6. The two Phase 4 functions, exactly as 20261210200000 wrote them.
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

REVOKE ALL ON FUNCTION public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_report_routine_run(text, boolean, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_health_check(uuid, text, date, text, jsonb, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_report_routine_run(text, boolean, text, uuid) TO authenticated;
