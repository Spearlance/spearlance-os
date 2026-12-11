-- Behaviour and isolation test for 20261211130000_fulfillment_monitoring_registry.
--
-- Self-contained: creates synthetic clients, people and agent accounts INSIDE a
-- transaction, exercises the functions as each of them, and rolls back. Nothing
-- is kept. Any failed expectation raises 'FAILED: <what>'. A clean run ends by
-- raising 'TEST RESULT: all N checks passed; rolled back' (so the result is
-- visible through an API that only returns the last statement) and then rolls
-- back.
--
-- Run against Dev only, after the migration is applied.

BEGIN;

INSERT INTO public.clients (id, name, website_url) VALUES
  ('0f600000-0000-4000-8000-00000000000a', 'ZZ Monitoring Test A', 'https://www.zz-m5a.invalid'),
  ('0f600000-0000-4000-8000-00000000000b', 'ZZ Monitoring Test B', 'https://zz-m5b.invalid');

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('0f600000-0000-4000-8000-000000000001', 'm5-admin@test.invalid',    '{"role":"admin"}'),
  ('0f600000-0000-4000-8000-000000000002', 'm5-fmm-a@test.invalid',    '{"role":"fmm"}'),
  ('0f600000-0000-4000-8000-000000000004', 'm5-client-a@test.invalid', '{"role":"client"}'),
  ('0f600000-0000-4000-8000-000000000005', 'm5-agent-a@test.invalid',  '{"role":"client"}'),
  ('0f600000-0000-4000-8000-000000000007', 'm5-agent-b@test.invalid',  '{"role":"client"}');

UPDATE public.profiles
   SET associated_client_ids = ARRAY['0f600000-0000-4000-8000-00000000000a'::uuid]
 WHERE id IN ('0f600000-0000-4000-8000-000000000002', '0f600000-0000-4000-8000-000000000004');

INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
  ('0f600000-0000-4000-8000-000000000005', 'zz-m5-agent-a', 'Monitoring test agent A'),
  ('0f600000-0000-4000-8000-000000000007', 'zz-m5-agent-b', 'Monitoring test agent B');
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES
  ('0f600000-0000-4000-8000-000000000005', '0f600000-0000-4000-8000-00000000000a'),
  ('0f600000-0000-4000-8000-000000000007', '0f600000-0000-4000-8000-00000000000b');

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('0f600000-0000-4000-8000-00000000000a', 'website', 'active'),
  ('0f600000-0000-4000-8000-00000000000b', 'website', 'active');
INSERT INTO public.client_domains (client_id, domain, is_primary) VALUES
  ('0f600000-0000-4000-8000-00000000000a', 'zz-m5a.invalid', true);

-- A routine written the way Phase 4 wrote them: the older state column only.
INSERT INTO public.automation_routines (routine_key, name, state) VALUES
  ('zz-m5-legacy-active', 'ZZ legacy active', 'active'),
  ('zz-m5-legacy-paused', 'ZZ legacy paused', 'paused');

CREATE TEMP TABLE m5_results (n serial, check_name text) ON COMMIT DROP;
CREATE TEMP TABLE m5_out (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
GRANT ALL ON m5_results, m5_out TO authenticated, anon;
GRANT USAGE ON SEQUENCE m5_results_n_seq TO authenticated, anon;

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  INSERT INTO m5_results (check_name) VALUES (label);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.act_as(uid uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Runs a statement and returns 'OK', the FF error code, or the SQLSTATE.
CREATE OR REPLACE FUNCTION pg_temp.code(stmt text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
    RETURN 'OK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FF|%' THEN RETURN split_part(SQLERRM, '|', 2); END IF;
    RETURN SQLSTATE;
  END;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.keep(_k text, _v jsonb) RETURNS void LANGUAGE sql AS $$
  INSERT INTO m5_out (k, v) VALUES (_k, _v) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$$;
CREATE OR REPLACE FUNCTION pg_temp.got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM m5_out WHERE k = _k $$;

-- Short names used below.
--   A = '0f600000-0000-4000-8000-00000000000a'   B = '...00b'
--   admin 001, account manager (assigned to A) 002, client user 004,
--   agent A 005, agent B 007
--   Site of A: canonical https://www.zz-m5a.invalid/

-- 0. What the migration did to existing rows -----------------------------------
SELECT pg_temp.ok((SELECT registry_status = 'documented' AND state = 'active' AND schedule_cron = '30 7 * * *'
    AND schedule_timezone = 'America/New_York' AND execution_platform = 'viktor' AND trigger_type = 'schedule'
    AND routine_schedule = 'Daily 7:30 AM America/New_York, including weekends'
    AND code_location = '/work/crons/client_site_check/scripts/daily_client_check.py'
    AND estimated_monthly_cost = 7660 AND cost_unit = 'viktor_credits' AND status_verified_at IS NULL
   FROM public.automation_routines WHERE routine_key = 'duda-daily-monitor' AND client_id IS NULL),
  'the existing collector has its real schedule (7:30 AM Eastern), platform, script and cost, and is documented, not verified');
SELECT pg_temp.ok((SELECT registry_status = 'proposed' AND state = 'proposed' AND notes LIKE 'SUPERSEDED.%'
   FROM public.automation_routines WHERE routine_key = 'website-health-daily' AND client_id IS NULL),
  'the second daily monitor stays proposed and is marked superseded');
SELECT pg_temp.ok((SELECT count(*) FROM public.automation_routines WHERE registry_status = 'verified_active') = 0,
  'the migration marks nothing verified active');
SELECT pg_temp.ok((SELECT registry_status FROM public.automation_routines WHERE routine_key = 'zz-m5-legacy-active') = 'documented'
  AND (SELECT registry_status FROM public.automation_routines WHERE routine_key = 'zz-m5-legacy-paused') = 'paused',
  'a row written with only the older state column gets a matching registry status (active becomes documented)');
SELECT pg_temp.ok((SELECT count(*) FROM public.website_check_types) = 16
  AND (SELECT count(*) FROM public.website_check_types WHERE recorded_via = 'record_health_check') = 8
  AND (SELECT count(*) FROM public.website_check_types WHERE rationale IS NULL OR length(rationale) < 20) = 0
  AND (SELECT implemented_by FROM public.website_check_types WHERE key = 'performance') = 'lighthouse-weekly-audit'
  AND (SELECT default_frequency FROM public.website_check_types WHERE key = 'accessibility') = 'monthly'
  AND (SELECT count(*) FROM public.website_check_types WHERE status = 'collected') = 0,
  'the catalogue lists 16 checks (8 daily, 8 others), each with a reason for its frequency; none is claimed as collected');

SET LOCAL ROLE authenticated;

-- 1. Monitored sites -----------------------------------------------------------
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb)$q$) = 'MAPPING_MISSING'
  AND (SELECT count(*) FROM public.monitored_sites) = 0 AND (SELECT count(*) FROM public.website_health_checks) = 0,
  'a report for a site that is not mapped to the client is refused, and no mapping or record is created');
SELECT pg_temp.keep('s1', public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'HTTPS://WWW.ZZ-M5A.invalid',
  _platform => 'duda', _platform_site_id => 'zz5a0001', _data_source => 'ZZ dry run'));
SELECT pg_temp.ok((pg_temp.got('s1')->>'created')::boolean AND pg_temp.got('s1')->'site'->>'monitoring_state' = 'proposed'
  AND pg_temp.got('s1')->'site'->>'site_url' = 'https://www.zz-m5a.invalid/' AND pg_temp.got('s1')->'site'->>'verification_status' = 'needs_review'
  AND pg_temp.got('s1')->'site'->>'domain_id' IS NOT NULL,
  'an agent can propose a monitored site; it is stored normalized, proposed, unverified and linked to its domain');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', _monitoring_state => 'active')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', _verification_status => 'verified')$q$) = 'FORBIDDEN',
  'an agent cannot make a site active and cannot mark the mapping verified');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb)$q$) = 'MAPPING_MISSING',
  'a report for a site that is only proposed is refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000b', 'https://zz-m5b.invalid/')$q$) = 'FORBIDDEN',
  'agent A cannot record a site for client B');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/some/page')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', _alternate_hosts => ARRAY['not a host'])$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', _platform => 'geocities')$q$) = 'INVALID_INPUT',
  'a page address, a malformed alternate host and an unknown platform are refused');

SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('s2', public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/',
  _monitoring_state => 'active', _alternate_hosts => ARRAY['ZZ-M5A-Old.invalid', 'www.zz-m5a.invalid', 'https://zz-m5a-old.invalid/x'], _verification_status => 'verified'));
SELECT pg_temp.ok(NOT (pg_temp.got('s2')->>'created')::boolean AND pg_temp.got('s2')->'site'->>'monitoring_state' = 'active'
  AND pg_temp.got('s2')->'site'->'alternate_hosts' = '["zz-m5a-old.invalid"]'::jsonb
  AND pg_temp.got('s2')->'site'->>'state_changed_by' = '0f600000-0000-4000-8000-000000000002'
  AND pg_temp.got('s2')->'site'->>'verified_by' = '0f600000-0000-4000-8000-000000000002'
  AND pg_temp.got('s2')->'site'->>'id' = pg_temp.got('s1')->'site'->>'id',
  'a person activates the same site; alternate hosts are cleaned (the canonical host and duplicates are dropped)');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://zz-m5a.invalid/')$q$) = 'CONFLICT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://zz-m5a-old.invalid/')$q$) = 'CONFLICT',
  'the apex twin or an alternate host cannot become a second monitored site of the same client');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', _alternate_hosts => ARRAY['parked.invalid'])$q$) = 'FORBIDDEN',
  'an agent cannot change an active site (for example add a host that would hide an off-domain redirect)');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://shop.zz-m5a.invalid/', _platform => 'duda', _platform_site_id => 'zz5a0001')$q$) = 'CONFLICT',
  'one platform site id cannot be mapped to two sites');
SELECT pg_temp.keep('s3', public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://hub.zz-m5a.invalid/', _platform => 'wordpress'));
SELECT pg_temp.ok((pg_temp.got('s3')->>'created')::boolean AND (SELECT count(*) FROM public.monitored_sites) = 2,
  'a true subdomain on another platform is a separate monitored site of the same client');

SELECT pg_temp.keep('f1', public.fulfillment_find_monitored_site('duda', 'zz5a0001'));
SELECT pg_temp.keep('f2', public.fulfillment_find_monitored_site(_host => 'zz-m5a.invalid'));
SELECT pg_temp.keep('f3', public.fulfillment_find_monitored_site(_host => 'https://ZZ-M5A-OLD.invalid/page'));
SELECT pg_temp.ok((pg_temp.got('f1')->>'count')::int = 1 AND pg_temp.got('f1')->'sites'->0->>'client_id' = '0f600000-0000-4000-8000-00000000000a'
  AND (pg_temp.got('f1')->'sites'->0->>'accepts_reports')::boolean AND pg_temp.got('f1')->'sites'->0->>'matched_on' = 'platform_site_id'
  AND pg_temp.got('f2')->'sites'->0->>'matched_on' = 'twin_host' AND pg_temp.got('f3')->'sites'->0->>'matched_on' = 'alternate_host'
  AND pg_temp.got('f3')->'sites'->0->>'site_url' = 'https://www.zz-m5a.invalid/',
  'a site is found by platform id, by its apex twin and by an alternate host, always as its canonical address');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_find_monitored_site('duda', 'zz5a0001', 'zz-m5a.invalid')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_find_monitored_site()$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_find_monitored_site(_platform_site_id => 'zz5a0001')$q$) = 'INVALID_INPUT',
  'a lookup needs exactly one of: platform with site id, or host');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((public.fulfillment_find_monitored_site('duda', 'zz5a0001')->>'count')::int = 0
  AND (public.fulfillment_find_monitored_site(_host => 'www.zz-m5a.invalid')->>'count')::int = 0
  AND (SELECT count(*) FROM public.monitored_sites) = 0,
  'agent B cannot find or read client A''s sites, by id or by host');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000004');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_find_monitored_site(_host => 'www.zz-m5a.invalid')$q$) = 'FORBIDDEN'
  AND (SELECT count(*) FROM public.monitored_sites) = 0, 'a client user cannot look sites up or read them');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.monitored_sites (client_id, site_url, monitoring_state) VALUES ('0f600000-0000-4000-8000-00000000000a', 'https://x.zz-m5a.invalid/', 'active')$q$) = '42501'
  AND pg_temp.code($q$UPDATE public.monitored_sites SET monitoring_state = 'active'$q$) = '42501',
  'nobody can write monitored sites directly');

-- 2. Health reports: identity, idempotency, recovery ----------------------------
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
-- 07:31-style failure, reported against the apex twin.
SELECT pg_temp.keep('h1', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"reachability":"fail","tls":"pass"}'::jsonb, '{"http_status":503}'::jsonb,
  '[{"check":"reachability","result":"fail","kind":"http_error","entry_point":"https_apex","detail":"https_apex ended in HTTP 503."}]'::jsonb,
  _submission_id => 'zz-run-0731:site-a', _observed_at => now() - interval '3 hours',
  _entry_points => '[{"label":"https_apex","requested_url":"https://zz-m5a.invalid/","http_status":503,"state":"fail","off_domain":false},{"label":"https_www","requested_url":"https://www.zz-m5a.invalid/","http_status":200,"state":"pass","off_domain":false}]'::jsonb));
SELECT pg_temp.ok((pg_temp.got('h1')->>'created')::boolean AND NOT (pg_temp.got('h1')->>'duplicate')::boolean AND (pg_temp.got('h1')->>'applied')::boolean
  AND pg_temp.got('h1')->'health_check'->>'site_url' = 'https://www.zz-m5a.invalid/' AND pg_temp.got('h1')->'site'->>'reported_as' = 'https://zz-m5a.invalid/'
  AND pg_temp.got('h1')->'health_check'->>'site_id' = pg_temp.got('s1')->'site'->>'id',
  'a report sent for the apex is stored under the site''s one canonical address');
SELECT pg_temp.ok(pg_temp.got('h1')->'health_check'->>'overall_status' = 'fail' AND pg_temp.got('h1')->>'summary' = 'fail'
  AND pg_temp.got('h1')->'health_check'->>'first_failed_at' IS NOT NULL AND pg_temp.got('h1')->'health_check'->>'recovered_at' IS NULL
  AND pg_temp.got('h1')->'health_check'->>'worst_state_today' = 'fail'
  AND jsonb_array_length(pg_temp.got('h1')->'health_check'->'entry_points') = 2,
  'a healthy www does not hide the failed apex: the day fails, the failure time and both entry points are kept');
SELECT pg_temp.ok((pg_temp.got('h1')->'coverage'->>'checks_tested')::int = 2 AND (pg_temp.got('h1')->'coverage'->>'checks_total')::int = 8
  AND NOT (pg_temp.got('h1')->'coverage'->>'fully_tested')::boolean AND pg_temp.got('h1')->'coverage'->>'coverage_label' = '2 of 8 checks tested'
  AND pg_temp.got('h1')->'coverage'->'untested' = '["domain_expiry","https_redirect","robots_txt","sitemap","homepage_content","indexability"]'::jsonb,
  'the answer says how much was tested and names the checks that were not');

SELECT pg_temp.keep('h1dup', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"reachability":"fail","tls":"pass"}'::jsonb, '{"http_status":503}'::jsonb,
  '[{"check":"reachability","result":"fail","kind":"http_error","entry_point":"https_apex","detail":"https_apex ended in HTTP 503."}]'::jsonb,
  _submission_id => 'zz-run-0731:site-a', _observed_at => now() - interval '3 hours',
  _entry_points => '[{"label":"https_apex","requested_url":"https://zz-m5a.invalid/","http_status":503,"state":"fail","off_domain":false},{"label":"https_www","requested_url":"https://www.zz-m5a.invalid/","http_status":200,"state":"pass","off_domain":false}]'::jsonb));
SELECT pg_temp.ok((pg_temp.got('h1dup')->>'duplicate')::boolean AND NOT (pg_temp.got('h1dup')->>'created')::boolean AND (pg_temp.got('h1dup')->>'same_content')::boolean
  AND (pg_temp.got('h1dup')->'health_check'->>'reports')::int = 1 AND (SELECT count(*) FROM public.website_health_reports) = 1
  AND pg_temp.got('h1dup')->'health_check'->>'updated_at' = pg_temp.got('h1')->'health_check'->>'updated_at'
  AND pg_temp.got('h1dup')->'submission'->>'id' = pg_temp.got('h1')->'submission'->>'id',
  'the same submission again changes nothing at all and is not counted twice');
SELECT pg_temp.keep('h1dup2', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"reachability":"pass","tls":"pass"}'::jsonb, _submission_id => 'zz-run-0731:site-a'));
SELECT pg_temp.ok((pg_temp.got('h1dup2')->>'duplicate')::boolean AND NOT (pg_temp.got('h1dup2')->>'same_content')::boolean
  AND pg_temp.got('h1dup2')->'health_check'->>'reachability' = 'fail' AND (pg_temp.got('h1dup2')->'health_check'->>'reports')::int = 1,
  'a different report under a used submission id is not applied, and the answer says the content differs');

-- 09:10-style recovery.
SELECT pg_temp.keep('h2', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"reachability":"pass","sitemap":"unknown"}'::jsonb, '{"http_status":200}'::jsonb,
  '[{"check":"sitemap","result":"unknown","kind":"not_collected","detail":"Sitemap not collected by this monitor."}]'::jsonb,
  _submission_id => 'zz-run-0910:site-a', _observed_at => now() - interval '2 hours', _confirmed => true));
SELECT pg_temp.ok(pg_temp.got('h2')->'health_check'->>'reachability' = 'pass' AND pg_temp.got('h2')->'health_check'->>'overall_status' = 'pass'
  AND NOT (pg_temp.got('h2')->>'needs_attention')::boolean
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h2')->'health_check'->'findings') f WHERE f->>'check' = 'reachability'),
  'same-day recovery: the day shows the latest state and the earlier failure text is gone from it');
SELECT pg_temp.ok(pg_temp.got('h2')->'health_check'->>'first_failed_at' = pg_temp.got('h1')->'health_check'->>'first_failed_at'
  AND pg_temp.got('h2')->'health_check'->>'recovered_at' IS NOT NULL AND pg_temp.got('h2')->'health_check'->>'worst_state_today' = 'fail'
  AND (pg_temp.got('h2')->'health_check'->>'recovered_at')::timestamptz > (pg_temp.got('h2')->'health_check'->>'first_failed_at')::timestamptz
  AND (pg_temp.got('h2')->'health_check'->>'reports')::int = 2 AND (pg_temp.got('h2')->'health_check'->>'confirmed')::boolean,
  '"failed, then recovered" stays visible: first failure time, recovery time and the worst state of the day');
SELECT pg_temp.ok(pg_temp.got('h2')->>'summary' = 'partial_pass' AND pg_temp.got('h2')->'health_check'->>'health_summary' = 'partial_pass'
  AND NOT (pg_temp.got('h2')->'health_check'->>'fully_tested')::boolean AND pg_temp.got('h2')->'health_check'->>'tls' = 'pass'
  AND pg_temp.got('h2')->'health_check'->>'sitemap' = 'unknown',
  'two passing checks out of eight is a partial pass, never "pass"; unknown did not erase the tested TLS result');
SELECT pg_temp.ok((SELECT count(*) FROM public.website_health_reports) = 2
  AND (SELECT r.overall_status = 'fail' AND r.findings->0->>'detail' LIKE '%503%' AND r.applied
         FROM public.website_health_reports r WHERE r.submission_id = 'zz-run-0731:site-a')
  AND jsonb_array_length(pg_temp.got('h2')->'health_check'->'entry_points') = 2,
  'the history keeps the earlier failure with its finding; the day keeps the last measured entry points');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h2')->'health_check'->'findings') f WHERE f->>'check' = 'sitemap'),
  'a note on a check that was not tested is kept while that check is still unknown');

SELECT pg_temp.keep('h3', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"sitemap":"pass","domain_expiry":"pass"}'::jsonb, '{"domain_expires_on":"2027-08-01","domain_expiry_source":"rdap"}'::jsonb,
  _submission_id => 'zz-run-0930:site-a', _observed_at => now() - interval '90 minutes'));
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.got('h3')->'health_check'->'findings') f WHERE f->>'check' = 'sitemap')
  AND pg_temp.got('h3')->'health_check'->>'reachability' = 'pass' AND (pg_temp.got('h3')->'coverage'->>'checks_tested')::int = 4,
  'once the check is tested its "not collected" note leaves the day row; results from different reports add up');
RESET ROLE;
SELECT pg_temp.ok((SELECT expiry_date FROM public.client_domains WHERE domain = 'zz-m5a.invalid') = DATE '2027-08-01',
  'a trusted registry expiry date updates the domain record');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('h3b', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"domain_expiry":"pass"}'::jsonb, '{"domain_expires_on":"2031-01-01","domain_expiry_source":"other"}'::jsonb,
  _submission_id => 'zz-run-0935:site-a', _observed_at => now() - interval '85 minutes'));
RESET ROLE;
SELECT pg_temp.ok((SELECT expiry_date FROM public.client_domains WHERE domain = 'zz-m5a.invalid') = DATE '2027-08-01',
  'an expiry date that did not come from the registry does not touch the domain record');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');

-- 3. Collection validity --------------------------------------------------------
SELECT pg_temp.keep('u1', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"reachability":"fail","tls":"fail","domain_expiry":"pass"}'::jsonb, '{"http_status":0,"domain_expires_on":"2030-01-01"}'::jsonb,
  '[{"check":"reachability","detail":"All routes unreachable."}]'::jsonb,
  _submission_id => 'zz-run-1000:site-a', _observed_at => now() - interval '60 minutes',
  _collection_status => 'untrusted', _collection_reason => 'Mass failure: 31 of 42 sites unreachable; neutral controls also failed.'));
SELECT pg_temp.ok(pg_temp.got('u1')->>'summary' = 'collection_failed' AND NOT (pg_temp.got('u1')->>'applied')::boolean
  AND NOT (pg_temp.got('u1')->>'needs_attention')::boolean AND (pg_temp.got('u1')->>'collection_failed')::boolean
  AND pg_temp.got('u1')->'submission'->>'overall_status' = 'unknown',
  'an untrusted collection is neither a pass nor a failure: its answer is collection_failed');
SELECT pg_temp.ok(pg_temp.got('u1')->'health_check'->>'reachability' = 'pass' AND pg_temp.got('u1')->'health_check'->>'tls' = 'pass'
  AND (pg_temp.got('u1')->'health_check'->>'collection_failed')::boolean AND pg_temp.got('u1')->'health_check'->>'collection_reason' LIKE 'Mass failure%'
  AND pg_temp.got('u1')->'health_check'->>'health_summary' = 'collection_failed' AND pg_temp.got('u1')->'health_check'->>'worst_state_today' = 'fail'
  AND (pg_temp.got('u1')->'health_check'->>'reports')::int = 5,
  'it does not overwrite the trusted results of earlier that day; the day is flagged and its summary is not a pass');
SELECT pg_temp.ok((SELECT r.checks = '{"reachability":"unknown","tls":"unknown","domain_expiry":"unknown","https_redirect":"unknown","robots_txt":"unknown","sitemap":"unknown","homepage_content":"unknown","indexability":"unknown"}'::jsonb
      AND NOT r.applied AND r.collection_status = 'untrusted' AND r.findings = '[]'::jsonb AND r.measurements = '{}'::jsonb
     FROM public.website_health_reports r WHERE r.submission_id = 'zz-run-1000:site-a'),
  'whatever an untrusted report sent, every check of it is stored as unknown');
RESET ROLE;
SELECT pg_temp.ok((SELECT expiry_date FROM public.client_domains WHERE domain = 'zz-m5a.invalid') = DATE '2027-08-01',
  'an untrusted report never updates the domain record');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb, _collection_status => 'untrusted')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb, _collection_status => 'fine')$q$) = 'INVALID_INPUT',
  'an untrusted or partial collection needs a reason; an unknown collection status is refused');

-- An untrusted report on a day with nothing else.
SELECT pg_temp.keep('u2', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE - 2, 'duda-daily-monitor',
  '{"reachability":"pass","tls":"pass","domain_expiry":"pass","https_redirect":"pass","robots_txt":"pass","sitemap":"pass","homepage_content":"pass","indexability":"pass"}'::jsonb,
  _submission_id => 'zz-run-d2:site-a', _observed_at => (CURRENT_DATE - 2) + interval '12 hours',
  _collection_status => 'untrusted', _collection_reason => 'Monitoring network blocked.'));
SELECT pg_temp.ok((pg_temp.got('u2')->>'created')::boolean AND pg_temp.got('u2')->'health_check'->>'overall_status' = 'unknown'
  AND (pg_temp.got('u2')->'health_check'->>'checks_tested')::int = 0 AND pg_temp.got('u2')->'health_check'->>'health_summary' = 'collection_failed'
  AND pg_temp.got('u2')->>'summary' = 'collection_failed' AND pg_temp.got('u2')->'health_check'->>'first_failed_at' IS NULL,
  'an untrusted report that claims eight passes stores eight unknowns: never a pass, never a failure');

-- A later trusted report clears the flag.
SELECT pg_temp.keep('u3', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"reachability":"pass","tls":"pass"}'::jsonb, _submission_id => 'zz-run-1030:site-a', _observed_at => now() - interval '30 minutes',
  _collection_status => 'partial', _collection_reason => 'Registry lookup unavailable.'));
SELECT pg_temp.ok(NOT (pg_temp.got('u3')->'health_check'->>'collection_failed')::boolean AND pg_temp.got('u3')->'health_check'->>'collection_status' = 'partial'
  AND pg_temp.got('u3')->'health_check'->>'health_summary' = 'partial_pass' AND (pg_temp.got('u3')->>'applied')::boolean,
  'a later trusted report clears the collection flag; a partial collection is applied and labelled partial');

-- A late delivery of an older report.
SELECT pg_temp.keep('o1', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor',
  '{"tls":"fail"}'::jsonb, '{}'::jsonb, '[{"check":"tls","detail":"Old TLS failure."}]'::jsonb,
  _submission_id => 'zz-run-0600:site-a', _observed_at => now() - interval '5 hours'));
SELECT pg_temp.ok(NOT (pg_temp.got('o1')->>'applied')::boolean AND NOT (pg_temp.got('o1')->>'duplicate')::boolean
  AND pg_temp.got('o1')->'health_check'->>'tls' = 'pass'
  AND (pg_temp.got('o1')->'health_check'->>'first_failed_at')::timestamptz < (pg_temp.got('h1')->'health_check'->>'first_failed_at')::timestamptz
  AND (SELECT NOT r.applied AND r.overall_status = 'fail' FROM public.website_health_reports r WHERE r.submission_id = 'zz-run-0600:site-a'),
  'a report older than the state already shown goes into the history without replacing the newer state');

-- A backlog delivered days late carries the time it was measured.
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE - 5, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb, _submission_id => 'zz-backlog-0:site-a')$q$) = 'INVALID_INPUT'
  AND (SELECT count(*) FROM public.website_health_checks WHERE check_date = CURRENT_DATE - 5) = 0,
  'a report for an older day without observed_at is refused rather than dated now');
SELECT pg_temp.keep('b1', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE - 5, 'duda-daily-monitor',
  '{"tls":"pass","reachability":"pass"}'::jsonb, _submission_id => 'zz-backlog-2:site-a', _observed_at => (CURRENT_DATE - 5)::timestamptz + interval '14 hours'));
SELECT pg_temp.keep('b2', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE - 5, 'duda-daily-monitor',
  '{"reachability":"fail"}'::jsonb, '{}'::jsonb, '[{"check":"reachability","detail":"Down at 07:31."}]'::jsonb,
  _submission_id => 'zz-backlog-1:site-a', _observed_at => (CURRENT_DATE - 5)::timestamptz + interval '7 hours 31 minutes'));
SELECT pg_temp.ok((pg_temp.got('b1')->>'created')::boolean AND (pg_temp.got('b1')->>'applied')::boolean
  AND NOT (pg_temp.got('b2')->>'applied')::boolean AND NOT (pg_temp.got('b2')->>'duplicate')::boolean
  AND pg_temp.got('b2')->'health_check'->>'reachability' = 'pass' AND pg_temp.got('b2')->'health_check'->>'worst_state_today' = 'fail'
  AND (pg_temp.got('b2')->'health_check'->>'first_failed_at')::timestamptz = (CURRENT_DATE - 5)::timestamptz + interval '7 hours 31 minutes'
  AND (pg_temp.got('b2')->'health_check'->>'reports')::int = 2,
  'a backlog with its original observed_at is accepted for an older day; the older of two goes to the history only');

-- Full coverage.
SELECT pg_temp.keep('c1', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE - 1, 'duda-daily-monitor',
  '{"reachability":"pass","tls":"pass","domain_expiry":"pass","https_redirect":"pass","robots_txt":"pass","sitemap":"pass","homepage_content":"pass","indexability":"pass"}'::jsonb));
SELECT pg_temp.ok(pg_temp.got('c1')->>'summary' = 'pass' AND (pg_temp.got('c1')->'coverage'->>'fully_tested')::boolean
  AND pg_temp.got('c1')->'coverage'->>'coverage_label' = '8 of 8 checks tested' AND pg_temp.got('c1')->'coverage'->'untested' = '[]'::jsonb,
  'only a day with all eight checks tested and passing is summarised as pass');
SELECT pg_temp.keep('c2', public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE - 1, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb));
SELECT pg_temp.ok((pg_temp.got('c2')->'health_check'->>'reports')::int = 2 AND NOT (pg_temp.got('c2')->>'duplicate')::boolean
  AND (SELECT count(*) FROM public.website_health_reports WHERE check_date = CURRENT_DATE - 1) = 2,
  'without a submission id every call is a new report, as before');

-- Refusals.
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"reachability":"pass"}'::jsonb,
    _entry_points => '[{"label":"https_apex","requested_url":"https://zz-m5a.invalid/","http_status":200,"final_url":"https://parked.invalid/","state":"fail","off_domain":true}]'::jsonb)$q$) = 'INVALID_INPUT',
  'reachability cannot be stored as a pass next to an entry point that left the site');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb, _entry_points => '[{"label":"ftp_apex","requested_url":"https://zz-m5a.invalid/"}]'::jsonb)$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb, _entry_points => (SELECT jsonb_agg(jsonb_build_object('label', 'https_host', 'requested_url', 'https://www.zz-m5a.invalid/')) FROM generate_series(1, 9)))$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb, '{}'::jsonb, '[{"detail":"no check named"}]'::jsonb)$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb, _submission_id => 'short')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{}'::jsonb, _observed_at => now() + interval '2 hours')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'Not A Key', '{}'::jsonb)$q$) = 'INVALID_INPUT',
  'an unknown entry point label, more than 8 entry points, a finding without its check, a short submission id, a future time and a malformed collector are refused');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://other.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb)$q$) = 'MAPPING_MISSING'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://hub.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb)$q$) = 'MAPPING_MISSING'
  AND pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000b', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb)$q$) = 'FORBIDDEN',
  'an unknown host, a site that is only proposed, and another client are all refused');

SELECT pg_temp.keep('hr', public.fulfillment_health_reports('0f600000-0000-4000-8000-00000000000a', 'https://zz-m5a.invalid/', CURRENT_DATE));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('hr')->'reports') = 7 AND (pg_temp.got('hr')->>'total')::int = 7
  AND pg_temp.got('hr')->>'site_url' = 'https://www.zz-m5a.invalid/'
  AND NOT (pg_temp.got('hr')->'reports'->0 ? 'reported')
  AND (pg_temp.got('hr')->'reports'->0->>'received_at')::timestamptz >= (pg_temp.got('hr')->'reports'->6->>'received_at')::timestamptz,
  'the reports of a day can be read back, newest first, with the total');
SELECT pg_temp.keep('hr2', public.fulfillment_health_reports('0f600000-0000-4000-8000-00000000000a', 'https://zz-m5a.invalid/', CURRENT_DATE, _limit => 2));
SELECT pg_temp.keep('hr3', public.fulfillment_health_reports('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, _submission_id => 'zz-run-0731:site-a'));
SELECT pg_temp.keep('hr4', public.fulfillment_health_reports('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, _limit => 1000, _submission_id => 'zz-never-sent'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('hr2')->'reports') = 2 AND (pg_temp.got('hr2')->>'total')::int = 7
  AND pg_temp.got('hr2')->'reports'->0->>'id' = pg_temp.got('hr')->'reports'->0->>'id'
  AND jsonb_array_length(pg_temp.got('hr3')->'reports') = 1 AND (pg_temp.got('hr3')->>'total')::int = 1
  AND pg_temp.got('hr3')->'reports'->0->>'submission_id' = 'zz-run-0731:site-a'
  AND jsonb_array_length(pg_temp.got('hr4')->'reports') = 0 AND (pg_temp.got('hr4')->>'total')::int = 0,
  'the report list takes a limit, and a submission id returns exactly that submission whatever else the day holds');
SELECT pg_temp.ok(pg_temp.code($q$INSERT INTO public.website_health_reports (client_id, site_url, check_date, collector, observed_at, overall_status, checks, content_hash) VALUES ('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'zz-direct', now(), 'pass', '{}'::jsonb, 'x')$q$) = '42501'
  AND pg_temp.code($q$UPDATE public.website_health_checks SET reachability = 'pass'$q$) = '42501',
  'nobody can write the health log or its history directly');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.website_health_reports) = 0 AND (SELECT count(*) FROM public.website_health_checks) = 0
  AND pg_temp.code($q$SELECT public.fulfillment_health_reports('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE)$q$) = 'FORBIDDEN',
  'agent B reads none of client A''s health records or report history');
RESET ROLE;
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.website_health_reports SET overall_status = 'pass'$q$) = 'P0001',
  'the report history cannot be rewritten, even by the database owner');
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_audit_log WHERE table_name = 'monitored_sites' AND client_id::text LIKE '0f600000-%' AND actor_kind = 'agent') >= 2
  AND (SELECT count(*) FROM public.fulfillment_audit_log WHERE table_name = 'monitored_sites' AND client_id::text LIKE '0f600000-%' AND actor_kind = 'fmm' AND action = 'UPDATE') = 1,
  'every change to a monitored site is in the audit log with who made it');
SET LOCAL ROLE authenticated;

-- A paused site stops accepting reports.
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.keep('s4', public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', _site_id => (pg_temp.got('s3')->'site'->>'id')::uuid, _monitoring_state => 'active'));
SELECT pg_temp.keep('s5', public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', _site_id => (pg_temp.got('s3')->'site'->>'id')::uuid, _monitoring_state => 'paused'));
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://hub.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb)$q$) = 'MAPPING_MISSING',
  'a paused site does not accept reports');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://new.zz-m5a.invalid/', _site_id => '$q$ || (pg_temp.got('s1')->'site'->>'id') || $q$')$q$) = 'CONFLICT',
  'the address of a site that already has health records cannot be changed');
SELECT pg_temp.keep('s6', public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', _site_id => (pg_temp.got('s3')->'site'->>'id')::uuid, _monitoring_state => 'active'));

-- 4. Checks that do not run daily -----------------------------------------------
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.ok((SELECT count(*) FROM public.website_check_types) = 16
  AND pg_temp.code($q$UPDATE public.website_check_types SET status = 'collected'$q$) = '42501',
  'a fulfillment caller reads the check catalogue and cannot change it');
SELECT pg_temp.keep('k1', public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://zz-m5a.invalid/', 'broken_links', CURRENT_DATE - 3, 'zz-link-crawl', 'fail',
  '3 of 120 internal links return 404.', '{"broken":[{"url":"https://www.zz-m5a.invalid/old","status":404}]}'::jsonb, 120, 3, 'zz-links-w50:site-a'));
SELECT pg_temp.ok((pg_temp.got('k1')->>'created')::boolean AND pg_temp.got('k1')->'check_result'->>'state' = 'fail'
  AND pg_temp.got('k1')->'check_result'->>'site_url' = 'https://www.zz-m5a.invalid/' AND (pg_temp.got('k1')->'check_result'->>'items_failed')::int = 3
  AND (pg_temp.got('k1')->>'needs_attention')::boolean,
  'a weekly check result is recorded against the canonical site with its counts and evidence');
SELECT pg_temp.keep('k1d', public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'broken_links', CURRENT_DATE - 3, 'zz-link-crawl', 'pass',
  _submission_id => 'zz-links-w50:site-a'));
SELECT pg_temp.ok((pg_temp.got('k1d')->>'duplicate')::boolean AND pg_temp.got('k1d')->'check_result'->>'state' = 'fail'
  AND (pg_temp.got('k1d')->'check_result'->>'reports')::int = 1, 'the same submission again changes nothing');
SELECT pg_temp.keep('k1u', public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'broken_links', CURRENT_DATE - 3, 'zz-link-crawl', 'pass',
  _submission_id => 'zz-links-w50b:site-a', _collection_status => 'untrusted', _collection_reason => 'Crawler was rate limited.'));
SELECT pg_temp.ok(NOT (pg_temp.got('k1u')->>'applied')::boolean AND pg_temp.got('k1u')->'check_result'->>'state' = 'fail'
  AND (pg_temp.got('k1u')->'check_result'->>'reports')::int = 2, 'an untrusted run does not replace a tested result');
SELECT pg_temp.keep('k2', public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'forms', CURRENT_DATE, 'zz-forms', 'pass',
  _collection_status => 'untrusted', _collection_reason => 'Browser did not start.'));
SELECT pg_temp.ok(pg_temp.got('k2')->'check_result'->>'state' = 'unknown' AND pg_temp.got('k2')->'check_result'->>'collection_status' = 'untrusted',
  'an untrusted run that claims a pass is stored as unknown');
SELECT pg_temp.keep('k3', public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'broken_links', CURRENT_DATE - 3, 'zz-link-crawl', 'pass', 'All 120 links answer.', _items_checked => 120, _items_failed => 0));
SELECT pg_temp.ok(pg_temp.got('k3')->'check_result'->>'state' = 'pass' AND (pg_temp.got('k3')->>'applied')::boolean
  AND (SELECT count(*) FROM public.website_check_results WHERE check_key = 'broken_links') = 1,
  'a later trusted run the same day replaces the result on the one row for that site, check and day');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'tls', CURRENT_DATE, 'zz-links', 'pass')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'astrology', CURRENT_DATE, 'zz-links', 'pass')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'forms', CURRENT_DATE, 'zz-links', 'excellent')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'forms', CURRENT_DATE, 'zz-links', 'pass', _evidence => jsonb_build_object('x', (SELECT string_agg(md5(i::text), '') FROM generate_series(1, 400) i)))$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://nowhere.invalid/', 'forms', CURRENT_DATE, 'zz-links', 'pass')$q$) = 'MAPPING_MISSING'
  AND pg_temp.code($q$SELECT public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000b', 'https://www.zz-m5a.invalid/', 'forms', CURRENT_DATE, 'zz-links', 'pass')$q$) = 'FORBIDDEN',
  'a daily check, an unknown check, an unknown result, oversized evidence, an unmapped site and another client are refused');
SELECT pg_temp.keep('l1', public.fulfillment_latest_site_checks('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('l1')->'sites') = 1 AND jsonb_array_length(pg_temp.got('l1')->'sites'->0->'results') = 2
  AND pg_temp.got('l1')->'sites'->0->'results'->0->>'check_key' = 'broken_links' AND pg_temp.got('l1')->'sites'->0->'results'->0->>'state' = 'pass'
  AND jsonb_array_length(pg_temp.got('l1')->'sites'->0->'not_tested') = 7 AND pg_temp.got('l1')->'sites'->0->'not_tested' ? 'forms',
  'the latest results list what was tested and name the seven checks that were not (an unknown result counts as not tested)');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.website_check_results) = 0
  AND pg_temp.code($q$SELECT public.fulfillment_latest_site_checks('0f600000-0000-4000-8000-00000000000a')$q$) = 'FORBIDDEN',
  'agent B reads none of client A''s check results');

-- 5. The automation registry ------------------------------------------------------
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('r1', public.fulfillment_save_routine('zz-m5-seo-watch', _name => 'ZZ SEO watch', _purpose => 'Weekly search comparison.',
  _module_key => 'seo', _execution_platform => 'viktor', _code_location => '/work/zz/seo_watch', _trigger_type => 'schedule',
  _schedule_text => 'Monday 9:00 AM America/New_York', _schedule_cron => '0 9 * * 1', _schedule_timezone => 'America/New_York',
  _applies_to => 'all_clients', _data_sources => ARRAY['Search Console'], _destination_tables => ARRAY['none'],
  _auth_requirements => 'Managed Search Console connection, read only.', _estimated_cost_note => 'Not measured.', _cost_unit => 'viktor_credits',
  _failure_behavior => 'No retry; reports the blocker.', _dependencies => ARRAY['duda-daily-monitor'], _registry_status => 'documented',
  _source_of_record => 'ZZ inventory'));
SELECT pg_temp.ok((pg_temp.got('r1')->>'created')::boolean AND pg_temp.got('r1')->'routine'->>'registry_status' = 'documented'
  AND pg_temp.got('r1')->'routine'->>'state' = 'unknown' AND pg_temp.got('r1')->'routine'->>'routine_trigger_owner' = 'viktor'
  AND pg_temp.got('r1')->'routine'->>'schedule_cron' = '0 9 * * 1' AND pg_temp.got('r1')->'routine'->>'status_verified_at' IS NULL
  AND pg_temp.got('r1')->'routine'->'dependencies' = '["duda-daily-monitor"]'::jsonb,
  'an agent can document a routine with all its fields; it is documented, not active and not verified');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-m5-seo-watch', true)$q$) = 'CONFLICT',
  'recording a routine does not let it report runs: a person has to say it is running first');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _registry_status => 'verified_active')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _registry_status => 'paused')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _registry_status => 'proposed')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _reported_running => true)$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-new', _name => 'ZZ new', _registry_status => 'verified_active')$q$) = 'FORBIDDEN',
  'an agent cannot verify, pause or re-status an entry, and cannot say a routine is running');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-legacy-paused', _purpose => 'zz')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _purpose => 'Weekly search comparison, corrected.')$q$) = 'OK',
  'an agent can correct a documented entry but cannot touch a paused one');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _auth_requirements => 'api_key: zz-not-real')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _execution_platform => 'mainframe')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _module_key => 'astrology')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-x', _purpose => 'no name')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('Bad Key', _name => 'x')$q$) = 'INVALID_INPUT',
  'something that looks like a credential, an unknown platform or module, a new entry without a name and a malformed key are refused');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.automation_routines SET registry_status = 'verified_active', state = 'active' WHERE routine_key = 'zz-m5-seo-watch'$q$) = '42501'
  AND pg_temp.code($q$INSERT INTO public.automation_routine_runs (routine_id, status) SELECT id, 'succeeded' FROM public.automation_routines LIMIT 1$q$) = '42501',
  'nobody can write the registry or its run history directly');

SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _registry_status => 'verified_active')$q$) = 'FORBIDDEN',
  'an account manager cannot mark a routine verified active');
SELECT pg_temp.keep('r2', public.fulfillment_save_routine('zz-m5-seo-watch', _reported_running => true, _applies_to => 'listed_clients',
  _client_ids => ARRAY['0f600000-0000-4000-8000-00000000000a'::uuid]));
SELECT pg_temp.ok(pg_temp.got('r2')->'routine'->>'state' = 'active' AND pg_temp.got('r2')->'routine'->>'registry_status' = 'documented'
  AND pg_temp.got('r2')->'client_ids' = '["0f600000-0000-4000-8000-00000000000a"]'::jsonb
  AND pg_temp.got('r2')->'routine'->>'purpose' = 'Weekly search comparison, corrected.',
  'a person records that the source says it is running and which clients it covers; it stays documented');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _client_ids => ARRAY['0f600000-0000-4000-8000-00000000000b'::uuid])$q$) = 'FORBIDDEN',
  'a routine cannot be linked to a client the caller cannot work on');

-- Run reports.
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('n1', public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'partial', _note => 'Collected 40 of 42; delivery ok.',
  _run_id => 'zz-run-2026-12-10', _started_at => now() - interval '3 hours', _finished_at => now() - interval '170 minutes',
  _collection_ok => false, _items_processed => 42, _items_failed => 2, _cost => 255, _cost_unit => 'viktor_credits', _evidence_url => 'https://evidence.invalid/run/1'));
SELECT pg_temp.ok(NOT (pg_temp.got('n1')->>'duplicate')::boolean AND pg_temp.got('n1')->'run'->>'status' = 'partial'
  AND NOT (pg_temp.got('n1')->'run'->>'collection_ok')::boolean AND pg_temp.got('n1')->'routine'->>'last_run_status' = 'partial'
  AND pg_temp.got('n1')->'routine'->>'routine_run_status' = 'unknown' AND pg_temp.got('n1')->'routine'->>'routine_last_run_at' IS NOT NULL
  AND pg_temp.got('n1')->'routine'->>'routine_last_successful_run' IS NULL AND pg_temp.got('n1')->'routine'->>'registry_status' = 'documented'
  AND NOT (pg_temp.got('n1')->>'updated')::boolean AND (pg_temp.got('n1')->'run'->>'revision')::int = 1,
  'a partial run whose collection did not work is recorded with collection health and cost; the older run status reads unknown, not failed, and the status of the entry is untouched');
-- The same run id again.
SELECT pg_temp.keep('n1d', public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'partial', _note => 'Collected 40 of 42; delivery ok.',
  _run_id => 'zz-run-2026-12-10', _collection_ok => false, _items_processed => 42, _items_failed => 2));
SELECT pg_temp.ok((pg_temp.got('n1d')->>'duplicate')::boolean AND NOT (pg_temp.got('n1d')->>'updated')::boolean
  AND pg_temp.got('n1d')->'routine'->>'last_run_status' = 'partial' AND (pg_temp.got('n1d')->'run'->>'revision')::int = 1
  AND pg_temp.got('n1d')->'run'->>'finished_at' = pg_temp.got('n1')->'run'->>'finished_at'
  AND (SELECT count(*) FROM public.automation_routine_runs WHERE created_at >= now()) = 1,
  'the same run id again with nothing different changes nothing, even when it leaves values out');
SELECT pg_temp.keep('n1u', public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'partial', _note => '42 seen, 27 reported, 15 not mapped.',
  _run_id => 'zz-run-2026-12-10', _collection_ok => true, _items_processed => 27, _items_failed => 0, _items_skipped => 15));
SELECT pg_temp.ok(NOT (pg_temp.got('n1u')->>'duplicate')::boolean AND (pg_temp.got('n1u')->>'updated')::boolean
  AND pg_temp.got('n1u')->'run'->>'id' = pg_temp.got('n1')->'run'->>'id' AND (pg_temp.got('n1u')->'run'->>'revision')::int = 2
  AND (pg_temp.got('n1u')->'run'->>'items_skipped')::int = 15 AND (pg_temp.got('n1u')->'run'->>'items_failed')::int = 0
  AND (pg_temp.got('n1u')->'run'->>'cost')::numeric = 255 AND pg_temp.got('n1u')->'run'->>'evidence_url' = 'https://evidence.invalid/run/1'
  AND pg_temp.got('n1u')->'run'->>'updated_at' IS NOT NULL
  AND pg_temp.got('n1u')->'routine'->>'routine_run_status' = 'ok' AND pg_temp.got('n1u')->'routine'->>'last_run_status' = 'partial'
  AND pg_temp.got('n1u')->'routine'->>'last_run_note' = '42 seen, 27 reported, 15 not mapped.'
  AND pg_temp.got('n1u')->'routine'->>'routine_last_successful_run' IS NULL
  AND (SELECT count(*) FROM public.automation_routine_runs WHERE created_at >= now()) = 1,
  'the same run with changed counts updates the same row and keeps what was not sent again; a partial run whose collection worked reads ok, and skipped items are counted apart from failures');
SELECT pg_temp.keep('n1s', public.fulfillment_report_routine_run('zz-m5-seo-watch', true, 'All 42 delivered after retries.', _run_id => 'zz-run-2026-12-10', _items_processed => 42, _items_skipped => 0));
SELECT pg_temp.ok((pg_temp.got('n1s')->>'updated')::boolean AND pg_temp.got('n1s')->'run'->>'status' = 'succeeded' AND (pg_temp.got('n1s')->'run'->>'revision')::int = 3
  AND pg_temp.got('n1s')->'routine'->>'routine_run_status' = 'ok' AND pg_temp.got('n1s')->'routine'->>'last_run_status' = 'succeeded'
  AND pg_temp.got('n1s')->'routine'->>'routine_last_successful_run' = pg_temp.got('n1s')->'run'->>'finished_at'
  AND (SELECT count(*) FROM public.automation_routine_runs WHERE created_at >= now()) = 1,
  'partial then succeeded: the same run is upgraded and becomes the last successful run');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'failed', _note => 'changed my mind', _run_id => 'zz-run-2026-12-10')$q$) = 'CONFLICT'
  AND pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'partial', _run_id => 'zz-run-2026-12-10')$q$) = 'CONFLICT'
  AND (SELECT status = 'succeeded' AND revision = 3 FROM public.automation_routine_runs WHERE run_id = 'zz-run-2026-12-10'),
  'a report that makes a recorded run worse without a later finish time is refused');
SELECT pg_temp.keep('n1w', public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'failed', _note => 'Delivery found broken afterwards.',
  _run_id => 'zz-run-2026-12-10', _finished_at => now() - interval '165 minutes', _collection_ok => false));
SELECT pg_temp.ok((pg_temp.got('n1w')->>'updated')::boolean AND pg_temp.got('n1w')->'run'->>'status' = 'failed' AND (pg_temp.got('n1w')->'run'->>'revision')::int = 4
  AND pg_temp.got('n1w')->'routine'->>'routine_run_status' = 'failed' AND pg_temp.got('n1w')->'routine'->>'routine_last_successful_run' IS NULL
  AND (SELECT count(*) FROM public.automation_routine_runs WHERE created_at >= now()) = 1,
  'a later report of the same run can make it worse, and it then stops being the last successful run');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000001');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.automation_routine_runs SET status = 'succeeded'$q$) IN ('P0001', '42501')
  AND (SELECT status = 'failed' FROM public.automation_routine_runs WHERE run_id = 'zz-run-2026-12-10'),
  'a run row cannot be changed directly');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.keep('n1p', public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'partial', _note => 'no collection flag', _run_id => 'zz-run-2026-12-10p', _finished_at => now() - interval '160 minutes'));
SELECT pg_temp.ok(pg_temp.got('n1p')->'routine'->>'routine_run_status' = 'unknown' AND pg_temp.got('n1p')->'routine'->>'last_run_status' = 'partial',
  'a partial run that does not say whether collection worked reads unknown');
SELECT pg_temp.keep('n2', public.fulfillment_report_routine_run('zz-m5-seo-watch', true, 'All good.', _run_id => 'zz-run-2026-12-10b', _finished_at => now() - interval '2 hours', _collection_ok => true));
SELECT pg_temp.keep('n3', public.fulfillment_report_routine_run('zz-m5-seo-watch', false, 'Source unavailable.', _run_id => 'zz-run-2026-12-10c', _finished_at => now() - interval '1 hour'));
SELECT pg_temp.ok(pg_temp.got('n3')->'routine'->>'routine_run_status' = 'failed' AND pg_temp.got('n3')->'routine'->>'last_run_status' = 'failed'
  AND pg_temp.got('n3')->'routine'->>'routine_last_successful_run' = pg_temp.got('n2')->'routine'->>'routine_last_successful_run'
  AND (pg_temp.got('n3')->'routine'->>'routine_last_run_at')::timestamptz > (pg_temp.got('n3')->'routine'->>'routine_last_successful_run')::timestamptz,
  'the last successful run is kept separately from the last run');
SELECT pg_temp.keep('n4', public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'skipped', _note => 'Not a Monday.', _run_id => 'zz-run-2026-12-10d', _finished_at => now() - interval '30 minutes'));
SELECT pg_temp.keep('n5', public.fulfillment_report_routine_run('zz-m5-seo-watch', true, 'Late report of an old run.', _run_id => 'zz-run-2026-12-09', _finished_at => now() - interval '26 hours'));
SELECT pg_temp.ok(pg_temp.got('n4')->'routine'->>'routine_run_status' = 'failed' AND pg_temp.got('n4')->'routine'->>'last_run_status' = 'skipped'
  AND pg_temp.got('n5')->'routine'->>'last_run_status' = 'skipped' AND pg_temp.got('n5')->'routine'->>'routine_last_run_at' = pg_temp.got('n4')->'routine'->>'routine_last_run_at'
  AND pg_temp.got('n5')->'routine'->>'routine_last_successful_run' = pg_temp.got('n2')->'routine'->>'routine_last_successful_run',
  'a skipped run does not change the routine''s health, and a late report of an older run does not move "last run" backwards');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-m5-seo-watch', true, _status => 'failed')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-m5-seo-watch')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-m5-seo-watch', _status => 'great')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-m5-seo-watch', true, _cost => -1)$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_report_routine_run('zz-m5-seo-watch', true, _run_id => 'x')$q$) = 'INVALID_INPUT'
  AND pg_temp.code($q$SELECT public.fulfillment_report_routine_run('website-health-daily', true)$q$) = 'CONFLICT',
  'contradictory, empty or malformed run reports are refused, and a proposed routine still cannot report runs');
SELECT pg_temp.keep('n6', public.fulfillment_report_routine_run('duda-daily-monitor', true, 'ZZ old form'));
SELECT pg_temp.ok(pg_temp.got('n6')->'routine'->>'routine_run_status' = 'ok' AND pg_temp.got('n6')->'run'->>'status' = 'succeeded'
  AND pg_temp.got('n6')->'routine'->>'registry_status' = 'documented' AND pg_temp.got('n6')->'routine'->>'state' = 'active',
  'the Phase 4 form of a run report still works, and reporting a run does not verify the routine');
SELECT pg_temp.keep('y1', public.fulfillment_routine_history('zz-m5-seo-watch', _limit => 3));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.got('y1')->'runs') = 3 AND pg_temp.got('y1')->'runs'->0->>'run_id' = 'zz-run-2026-12-10d'
  AND (pg_temp.got('y1')->'totals'->>'runs_30_days')::int = 6 AND (pg_temp.got('y1')->'totals'->>'succeeded_30_days')::int = 2
  AND (pg_temp.got('y1')->'totals'->>'failed_30_days')::int = 2 AND (pg_temp.got('y1')->'totals'->>'partial_30_days')::int = 1
  AND pg_temp.got('y1')->'runs'->0 ? 'items_skipped'
  AND (pg_temp.got('y1')->'totals'->>'cost_30_days')::numeric = 255 AND pg_temp.got('y1')->>'last_successful_run_at' IS NOT NULL
  AND NOT (pg_temp.got('y1')->'runs'->0 ? 'reported_by'),
  'the run history is read newest first with 30-day totals');
SELECT pg_temp.ok((SELECT count(*) FROM public.automation_routine_runs WHERE created_at >= now()) = 7 AND (SELECT count(*) FROM public.automation_routine_clients WHERE client_id::text LIKE '0f600000-%') = 1,
  'a fulfillment caller reads the run history and the client links of clients it can work on');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000007');
SELECT pg_temp.ok((SELECT count(*) FROM public.automation_routine_clients) = 0, 'agent B does not see that the routine covers client A');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000004');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_routine_history('zz-m5-seo-watch')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-c', _name => 'x')$q$) = 'FORBIDDEN'
  AND (SELECT count(*) FROM public.automation_routine_runs) = 0 AND (SELECT count(*) FROM public.automation_routines) = 0,
  'a client user cannot read or write the registry or its run history');

-- Verification is an admin's statement.
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('v1', public.fulfillment_save_routine('zz-m5-seo-watch', _registry_status => 'verified_active'));
SELECT pg_temp.ok(pg_temp.got('v1')->'routine'->>'registry_status' = 'verified_active' AND pg_temp.got('v1')->'routine'->>'state' = 'active'
  AND pg_temp.got('v1')->'routine'->>'status_verified_by' = '0f600000-0000-4000-8000-000000000001' AND pg_temp.got('v1')->'routine'->>'status_verified_at' IS NOT NULL
  AND pg_temp.got('v1')->>'note' LIKE '%Nothing was started%',
  'an admin marks a routine verified active; who and when are recorded, and nothing is started by it');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _registry_status => 'paused')$q$) = 'FORBIDDEN'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _notes => 'ZZ note from the account manager')$q$) = 'OK',
  'an account manager can annotate a verified entry but cannot change its status');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000005');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _purpose => 'agent edit')$q$) = 'FORBIDDEN',
  'an agent cannot change a verified entry');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000001');
SELECT pg_temp.keep('v2', public.fulfillment_save_routine('zz-m5-seo-watch', _registry_status => 'paused'));
SELECT pg_temp.ok(pg_temp.got('v2')->'routine'->>'registry_status' = 'paused' AND pg_temp.got('v2')->'routine'->>'state' = 'paused'
  AND pg_temp.got('v2')->'routine'->>'status_verified_at' IS NULL AND pg_temp.got('v2')->'routine'->>'status_verified_by' IS NULL,
  'pausing an entry keeps both status columns in step and clears the verification');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-m5-seo-watch', _notes => 'stale', _expected_updated_at => '2020-01-01T00:00:00Z')$q$) = 'CONFLICT'
  AND pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', _notes => 'stale', _expected_updated_at => '2020-01-01T00:00:00Z')$q$) = 'CONFLICT',
  'an edit based on an older copy of the entry is refused');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.fulfillment_audit_log WHERE table_name = 'automation_routines'
                    AND record_id = (pg_temp.got('r1')->'routine'->>'id')::uuid) = 6
  AND (SELECT count(*) FROM public.fulfillment_audit_log WHERE table_name = 'automation_routines'
        AND record_id = (pg_temp.got('r1')->'routine'->>'id')::uuid AND after->>'registry_status' = 'verified_active' AND actor_kind = 'admin') >= 1,
  'registry edits are in the audit log (six of them here); run reports are not, they have their own history');
SELECT pg_temp.ok(pg_temp.code($q$UPDATE public.automation_routine_runs SET status = 'succeeded'$q$) = 'P0001'
  AND pg_temp.code($q$UPDATE public.automation_routines SET registry_status = 'verified_active' WHERE routine_key = 'zz-m5-legacy-paused'$q$) = '23514',
  'run history cannot be rewritten, and the two status columns cannot be made to disagree');

-- 6. Module switch ---------------------------------------------------------------
UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '0f600000-0000-4000-8000-00000000000a';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000002');
SELECT pg_temp.ok(pg_temp.code($q$SELECT public.fulfillment_record_health_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE, 'duda-daily-monitor', '{"tls":"pass"}'::jsonb)$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_record_site_check('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', 'forms', CURRENT_DATE, 'zz-forms', 'pass')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_save_monitored_site('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', _notes => 'zz')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_latest_site_checks('0f600000-0000-4000-8000-00000000000a')$q$) = 'MODULE_DISABLED'
  AND pg_temp.code($q$SELECT public.fulfillment_health_reports('0f600000-0000-4000-8000-00000000000a', 'https://www.zz-m5a.invalid/', CURRENT_DATE)$q$) = 'MODULE_DISABLED'
  AND (public.fulfillment_find_monitored_site(_host => 'www.zz-m5a.invalid')->>'count')::int = 0
  AND (SELECT count(*) FROM public.monitored_sites) = 0 AND (SELECT count(*) FROM public.website_health_reports) = 0
  AND (SELECT count(*) FROM public.website_check_results) = 0,
  'with Website Management paused for the client, every monitoring write is refused and its records are hidden');
SELECT pg_temp.act_as('0f600000-0000-4000-8000-000000000004');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.ok(pg_temp.code('SELECT count(*) FROM public.monitored_sites') = '42501' AND pg_temp.code('SELECT count(*) FROM public.website_health_reports') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.website_check_types') = '42501' AND pg_temp.code('SELECT count(*) FROM public.website_check_results') = '42501'
  AND pg_temp.code('SELECT count(*) FROM public.automation_routine_runs') = '42501' AND pg_temp.code('SELECT count(*) FROM public.automation_routine_clients') = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_find_monitored_site(_host => 'www.zz-m5a.invalid')$q$) = '42501'
  AND pg_temp.code($q$SELECT public.fulfillment_save_routine('zz-anon', _name => 'x')$q$) = '42501',
  'anonymous callers can read none of the new tables and call none of the new functions');

RESET ROLE;
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM m5_results;
  RAISE EXCEPTION 'TEST RESULT: all % checks passed; rolled back', n;
END $$;
ROLLBACK;
