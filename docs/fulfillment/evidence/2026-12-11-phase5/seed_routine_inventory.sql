-- Automation registry seed for Dev ONLY (project zlljsdaxsggkasvympku).
-- Writes down the scheduled routines listed in section 10 of the Viktor
-- monitoring inventory dated 2026-12-10, so that every known automation has
-- one registry entry. Needs migration 20261211130000 (monitoring registry).
--
-- THIS IS DOCUMENTATION. It starts, schedules, pauses and approves nothing.
--   * A routine the inventory calls Active is recorded as 'documented'
--     (state 'active' = "its source says it is running"). Nothing here is
--     marked 'verified_active': nobody has confirmed any of them inside
--     SpearlanceOS. Only an admin can do that, one entry at a time.
--   * A routine the inventory calls Paused is recorded as 'paused'.
--   * An entry that already exists keeps its status, its run history and its
--     verification. Only its description fields are filled in, and only while
--     the entry has no source of record or still carries this seed's source
--     ('Viktor inventory 2026-12-10'). An entry a person has since re-sourced
--     is left alone.
--   * 'duda-daily-monitor' (the one daily website monitor) is described by the
--     migration itself and is not touched here. 'website-health-daily',
--     'auto-blogger', 'fulfillment-outbox-worker', 'task-qa-agent' and
--     'google-ads-review' are not in the inventory's schedule tables and are
--     not touched either.
--
-- What is deliberately NOT in this file: credentials, tokens, keys, chat
-- channel or user ids, people's names, and client names. Access needs are
-- described in words. Clients are written as "Client A" to "Client G"; that
-- label also replaces the client name inside routine keys and Viktor paths, so
-- those paths are not the literal ones. The key to the labels is kept outside
-- the repository.
--
-- Schedules: 'schedule_cron' is the raw expression where the inventory gives
-- one (the four database jobs). For the Viktor routines the inventory gives
-- the schedule in words; the expression here is that wording written as cron
-- and is NULL where the wording does not fix it (for example "hourly" with no
-- minute). Viktor times are America/New_York unless stated. The database jobs
-- run on the database's cron clock: GMT on production; the Dev setting was not
-- verified, so no time zone is recorded for them.
--
-- Costs: the inventory measured one routine only (the daily site check, about
-- 255 Viktor credits a run, about 7,660 a month; recorded by the migration).
-- Every other cost is 'unknown', not zero.
--
-- All entries are global (no client id). Where a routine serves one client or
-- a few, 'applies_to' says so; the client links (automation_routine_clients)
-- are left for a person to add, because this file must not guess client ids.
--
-- Safe to re-run: one row per routine_key, ON CONFLICT updates in place.
-- Never run against production.

BEGIN;

DO $$ BEGIN
  IF (SELECT count(*) FROM public.fulfillment_modules) <> 7
     OR NOT EXISTS (SELECT 1 FROM public.clients WHERE id = '00000000-0000-0000-0000-0000000000c2' AND name = 'Demo Construction Co') THEN
    RAISE EXCEPTION 'This does not look like the Dev database. Nothing was written.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'automation_routines' AND column_name = 'registry_status') THEN
    RAISE EXCEPTION 'Migration 20261211130000 (monitoring registry) is not applied. Nothing was written.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.automation_routines WHERE client_id IS NULL AND routine_key = 'duda-daily-monitor') THEN
    RAISE EXCEPTION 'The duda-daily-monitor registry entry is missing. Nothing was written.';
  END IF;
END $$;

INSERT INTO public.automation_routines AS r (
  routine_key, name, description, purpose, module_key,
  routine_trigger_owner, execution_platform, code_location, trigger_type,
  routine_schedule, schedule_cron, schedule_timezone,
  state, registry_status, applies_to, uses_llm,
  reads_from, writes_to, data_sources, destination_tables,
  auth_requirements, estimated_cost_note, cost_unit, failure_behavior, dependencies,
  notes, source_of_record, verification_status
)
SELECT
  v.routine_key, v.name, v.description, v.purpose, v.module_key,
  v.owner, v.platform, v.code_location, v.trigger_type,
  v.schedule_text, v.schedule_cron, v.schedule_timezone,
  v.state, v.registry_status, v.applies_to, v.uses_llm,
  array_to_string(v.data_sources, '; '), array_to_string(v.destinations, '; '), v.data_sources, v.destinations,
  v.auth_requirements, 'Not measured in the inventory.', 'unknown', v.failure_behavior, v.dependencies,
  v.notes, 'Viktor inventory 2026-12-10', 'self_reported'
FROM (VALUES
  -- ---- Search and visibility ------------------------------------------------
  ('seo-watch', 'SEO Watch (weekly)',
   'Weekly comparison of 28-day Search Console periods, brand and query movement, and selected local search results.',
   'Spot search movement worth a person''s attention each week. Overlaps the SEO workbook, rankings and reporting.',
   'seo', 'viktor', 'viktor',
   'Viktor path /seo_watch. Scripts: /work/skills/seo_watch/scripts/ and /work/crons/seo_watch/scripts/',
   'schedule', 'Mondays 9:00 AM America/New_York', '0 9 * * 1', 'America/New_York',
   'active', 'documented', 'unknown', NULL::boolean,
   ARRAY['Google Search Console', 'DataForSEO (selected local search results)'],
   ARRAY['Viktor local JSON and state files', 'Private report to the owner'],
   'Viktor''s managed Search Console and DataForSEO connections. It does not sign in to SpearlanceOS.',
   'On 2026-12-07 Search Console access was disabled and DataForSEO needed reconnecting; the routine recorded the blockers and did not substitute a stale comparison. Retry behaviour is not documented.',
   ARRAY[]::text[],
   'Does not write SEO records to Supabase. Do not add a second autonomous writer for the same rankings without a decision.'),

  ('seo-review-mining', 'SEO review mining (monthly)',
   'Monthly mining of owned and competitor reviews, with FAQ, blog and Business Profile suggestions, title proposals, follow-up checks and striking-distance research.',
   'Turn reviews and near-ranking queries into proposals. Proposals are not published changes.',
   NULL, 'viktor', 'viktor',
   'Viktor path /seo/review-mining. Scripts: /work/skills/seo_review_mining/scripts/, /work/crons/seo/review-mining/discover.py and collect.py',
   'schedule', 'First Monday of the month, 9:00 AM America/New_York (the scheduler ticks on days 1 to 7 and the routine exits unless it is Monday)', '0 9 1-7 * *', 'America/New_York',
   'active', 'documented', 'unknown', NULL,
   ARRAY['Owned and competitor reviews', 'Google Search Console'],
   ARRAY['Proposals for a person (ClickUp by current policy; older instructions name a spreadsheet)'],
   'Viktor''s managed connections to the review and search sources. It does not sign in to SpearlanceOS.',
   'On 2026-12-07 source failures prevented a fresh collection. Retry behaviour is not documented.',
   ARRAY[]::text[],
   'Serves several modules (Buyer Questions, SEO, Business Authority reviews and opportunities), so no single module is set.'),

  ('bing-weekly-technical', 'Bing weekly technical collection',
   'Weekly Bing crawl, issue, sitemap and homepage-index evidence for six properties across four organisations.',
   'Keep Bing technical evidence for the Search Visibility workflow.',
   'seo', 'viktor', 'viktor', 'Viktor path /seo/bing-technical-weekly',
   'schedule', 'Mondays 8:30 AM America/New_York (paused)', '30 8 * * 1', 'America/New_York',
   'paused', 'paused', 'listed_clients', NULL,
   ARRAY['Bing Webmaster Tools'],
   ARRAY['Private collection receipt'],
   'Viktor''s managed Bing Webmaster Tools connection.',
   'Paused. Do not resume automatically.',
   ARRAY[]::text[],
   'Paused in the scheduler. Six properties; the client links are not recorded here.'),

  ('bing-monthly-performance', 'Bing monthly search performance',
   'Prior-month Bing clicks and impressions, with separate weekly page and query coverage, for the same six properties.',
   'Monthly Bing performance for SEO reporting.',
   'seo', 'viktor', 'viktor', 'Viktor path /seo/bing-performance-monthly',
   'schedule', '8th of each month, 8:30 AM America/New_York (paused)', '30 8 8 * *', 'America/New_York',
   'paused', 'paused', 'listed_clients', NULL,
   ARRAY['Bing Webmaster Tools'],
   ARRAY['Private collection receipt'],
   'Viktor''s managed Bing Webmaster Tools connection.',
   'Paused. Do not resume automatically.',
   ARRAY['bing-weekly-technical'],
   'Paused in the scheduler. Creates no new workbook and writes no fulfillment records.'),

  -- ---- One-client reporting feeds --------------------------------------------
  ('client-a-clickup-daily-metrics', 'Client A ClickUp daily metrics',
   'Deterministic daily Search Console and Google Ads metric feeds for the two Client A brands into existing ClickUp reporting records.',
   'Keep the client''s ClickUp reporting records current.',
   NULL, 'viktor', 'viktor',
   'Viktor path /clients/client-a-clickup/daily-metrics. Scripts: /work/skills/integrations/clickup/data/client_a_setup/sync/ (daily_metrics.py, scheduled_entry.py, run_sync.py)',
   'schedule', 'Daily 8:00 AM America/New_York', '0 8 * * *', 'America/New_York',
   'active', 'documented', 'single_client', false,
   ARRAY['Google Search Console', 'Google Ads'],
   ARRAY['ClickUp reporting records (existing)'],
   'Viktor''s managed Search Console, Google Ads and ClickUp connections.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Serves SEO and Google Ads reporting, so no single module is set.'),

  ('client-a-clickup-hourly-submissions', 'Client A ClickUp hourly form submissions',
   'Hourly Duda form-submission feeds for the two Client A brands into ClickUp.',
   'Report form submissions. It is not an end-to-end form-delivery test and does not show that leads are qualified.',
   'website', 'viktor', 'viktor',
   'Viktor path /clients/client-a-clickup/hourly-submissions. Scripts: /work/skills/integrations/clickup/data/client_a_setup/sync/ (hourly_submissions.py, scheduled_entry.py, run_sync.py)',
   'schedule', 'Hourly (minute not documented)', NULL, 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Duda form submissions'],
   ARRAY['ClickUp reporting records (existing)'],
   'Viktor''s managed Duda and ClickUp connections.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Not a result for the forms check in the website check catalogue: it reports submissions, it does not test delivery.'),

  ('client-a-clickup-weekly-pages', 'Client A ClickUp weekly page metrics',
   'Weekly refresh of Search Console page metrics on the existing canonical ClickUp workbook pages.',
   'Keep page metrics current on the existing workbook pages.',
   'seo', 'viktor', 'viktor',
   'Viktor path /clients/client-a-clickup/weekly-pages. Scripts: /work/skills/integrations/clickup/data/client_a_setup/sync/ (weekly_pages.py, scheduled_entry.py, run_sync.py)',
   'schedule', 'Mondays 8:30 AM America/New_York', '30 8 * * 1', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Google Search Console'],
   ARRAY['ClickUp workbook pages (existing)'],
   'Viktor''s managed Search Console and ClickUp connections.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Do not duplicate these page records in another autonomous writer.'),

  ('client-a-weekly-kpi', 'Client A weekly KPI draft',
   'Drafts a weekly website, search, ads and leads summary for the owner to review.',
   'Prepare the weekly client summary as a draft. It never sends the client email itself.',
   NULL, 'viktor', 'viktor', 'Viktor path /clients/client-a-weekly-kpi',
   'schedule', 'Fridays 8:00 AM America/New_York', '0 8 * * 5', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Sources also read by the Client A ClickUp feeds (search, ads, form submissions)'],
   ARRAY['Draft summary for the owner'],
   'Viktor''s managed connections to the same sources as the Client A ClickUp feeds.',
   'Not documented in the inventory.',
   ARRAY['client-a-clickup-daily-metrics', 'client-a-clickup-hourly-submissions', 'client-a-clickup-weekly-pages'],
   'Draft only. A person sends anything that goes to the client.'),

  ('client-b-gbp-weekly', 'Client B Business Profile weekly',
   'Weekly matched-window Google Business Profile interactions per clinic, kept as private snapshots with a readout.',
   'Local performance reporting. It does not import profiles or reviews into the Business Authority map.',
   'local_seo', 'viktor', 'viktor', 'Viktor path /clients/client-b-gbp-weekly',
   'schedule', 'Mondays 9:00 AM America/New_York', '0 9 * * 1', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Google Business Profile performance'],
   ARRAY['Private snapshots and readout'],
   'Viktor''s managed Google Business Profile connection.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   NULL),

  ('client-health-pass', 'Weekly client health pass',
   'Weekly assessment of delivery, contact, billing and account health, one row per client and week.',
   'Account health for the owner. It is not the daily website health log.',
   NULL, 'viktor', 'viktor',
   'Viktor path /clients/health-pass. Scripts: /work/crons/clients/health-pass/scripts/ (including upsert_logs.py)',
   'schedule', 'Mondays 8:30 AM America/New_York', '30 8 * * 1', 'America/New_York',
   'active', 'documented', 'unknown', NULL,
   ARRAY['Delivery, contact, billing and account records'],
   ARRAY['client_success_logs (production)', 'Private report to the owner'],
   'Writes the production client_success_logs table through Viktor''s Supabase SQL connection. That access is outside the fulfillment API and should be reviewed before any production cutover.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Not a fulfillment module routine. Recorded because it writes a SpearlanceOS table on a schedule.'),

  ('client-c-comment-watch', 'Client C website comment watch',
   'Every 15 minutes, when its condition is met, reads the canonical Duda-comment tasks and sends private change alerts, keeping local delivery receipts.',
   'Follow through on website change requests. It is not an uptime check and does not show that every source notification arrived.',
   'website', 'viktor', 'viktor', 'Viktor path /clients/client-c-comment-watch',
   'condition', 'Every 15 minutes, condition-gated', '*/15 * * * *', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['SpearlanceOS Duda-comment tasks'],
   ARRAY['Private change alerts', 'Viktor local delivery receipts'],
   'Reads SpearlanceOS task records; how it signs in is not documented in the inventory.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   NULL),

  ('client-d-worklog-sync', 'Client D work log sync',
   'Daily copy of verified executed work into the existing Client D Marketing Hub work log, with a local cursor and duplicate check.',
   'Keep the client''s work log current.',
   NULL, 'viktor', 'viktor', 'Viktor path /client-d/worklog-sync',
   'schedule', 'Daily 6:00 PM America/New_York', '0 18 * * *', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Verified executed work (website, content, reporting)'],
   ARRAY['Client D Marketing Hub work log (existing)'],
   'Not documented in the inventory.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Do not replace or double-write this log without a migration decision.'),

  ('client-e-daily-funnel', 'Client E daily funnel report',
   'Daily private report of leads, bookings and wins.',
   'Reporting only. Not website health.',
   NULL, 'viktor', 'viktor', 'Viktor path /clients/client-e-daily-funnel',
   'schedule', 'Daily 7:00 AM America/New_York', '0 7 * * *', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['GoHighLevel leads, bookings and wins'],
   ARRAY['Private report'],
   'Viktor''s managed GoHighLevel connection.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   NULL),

  -- ---- Paid media --------------------------------------------------------------
  ('client-ads-check', 'Client ads check (daily)',
   'Daily portfolio check of ad performance exceptions, with reporting.',
   'Catch ad performance exceptions. It is not an SEO or website health collector.',
   'google_ads', 'viktor', 'viktor', 'Viktor path /client_ads_check',
   'schedule', 'Daily 8:00 AM America/New_York', '0 8 * * *', 'America/New_York',
   'active', 'documented', 'unknown', NULL,
   ARRAY['Ad platform performance data'],
   ARRAY['Private report'],
   'Viktor''s managed ad platform connections.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Covers a portfolio of accounts; which platforms and clients is not listed in the inventory. Reconcile with google-ads-review before either writes fulfillment records.'),

  ('client-e-daily-fb', 'Client E daily paid social report',
   'Daily paid-media report for one client.',
   'Paid-media reporting inside existing approval boundaries. Not an input to the daily health log.',
   NULL, 'viktor', 'viktor', 'Viktor path /clients/client-e-daily-fb',
   'schedule', 'Daily 5:00 PM America/New_York', '0 17 * * *', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Paid social performance data'],
   ARRAY['Private report'],
   'Viktor''s managed ad platform connection.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   NULL),

  ('client-e-media-buyer', 'Client E media buyer',
   'Paid-media decision workflow for one client, three mornings a week.',
   'Paid-media decisions inside existing approval boundaries. Not an input to the daily health log.',
   NULL, 'viktor', 'viktor', 'Viktor path /clients/client-e-media-buyer',
   'schedule', 'Monday, Wednesday and Friday 7:00 AM America/New_York', '0 7 * * 1,3,5', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Paid media performance data'],
   ARRAY['Private report and proposed decisions'],
   'Viktor''s managed ad platform connection.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Changes to accounts stay behind the existing approval boundaries.'),

  ('client-f-ads-tracker', 'Client F ads tracker',
   'Hourly account reporting tracker for one client.',
   'Adjacent reporting. Not a site health check.',
   NULL, 'viktor', 'viktor', 'Viktor path /clients/client-f-ads-tracker',
   'schedule', 'Hourly at 10 minutes past, America/New_York', '10 * * * *', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Ad account performance data'],
   ARRAY['Existing account reporting tracker'],
   'Viktor''s managed ad platform connection.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   NULL),

  ('client-g-ads-tracker', 'Client G ads tracker',
   'Hourly account reporting tracker for one client.',
   'Adjacent reporting. Not a site health check.',
   NULL, 'viktor', 'viktor', 'Viktor path /clients/client-g-ads-tracker',
   'schedule', 'Hourly at 5 minutes past, America/New_York', '5 * * * *', 'America/New_York',
   'active', 'documented', 'single_client', NULL,
   ARRAY['Ad account performance data'],
   ARRAY['Existing account reporting tracker'],
   'Viktor''s managed ad platform connection.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   NULL),

  -- ---- Internal ------------------------------------------------------------------
  ('pm-eod', 'Project management end-of-day report',
   'Weekday report of completions, QA and client commitments from ClickUp and supporting systems.',
   'End-of-day delivery reporting. Do not build a parallel website-work queue beside it.',
   NULL, 'viktor', 'viktor', 'Viktor path /pm/eod',
   'schedule', 'Weekdays 4:30 PM America/New_York', '30 16 * * 1-5', 'America/New_York',
   'active', 'documented', 'internal', NULL,
   ARRAY['ClickUp', 'Supporting delivery systems'],
   ARRAY['Private report'],
   'Viktor''s managed ClickUp connection.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   NULL),

  ('pm-morning', 'Project management morning queues (legacy)',
   'Legacy weekday morning queues and reporting.',
   'Legacy. Remains paused.',
   NULL, 'viktor', 'viktor', 'Viktor path /pm/morning',
   'schedule', 'Weekdays 8:15 AM America/New_York (paused)', '15 8 * * 1-5', 'America/New_York',
   'paused', 'paused', 'internal', NULL,
   ARRAY['ClickUp'],
   ARRAY['Private report'],
   'Viktor''s managed ClickUp connection.',
   'Paused.',
   ARRAY[]::text[],
   'Paused in the scheduler.'),

  ('viktor-heartbeat', 'Viktor heartbeat',
   'Twice-daily opportunistic QA, SEO and lead-flow research and reporting.',
   'Opportunistic research. It is not guaranteed coverage of any check and its instructions avoid duplicating the dedicated site and SEO monitors.',
   NULL, 'viktor', 'viktor', 'Viktor path /heartbeat. Reusable audit scripts: /work/skills/duda-site-qa/scripts/',
   'schedule', 'Daily at 13:18 and 19:18 UTC (the scheduler''s time zone is unset)', '18 13,19 * * *', 'UTC',
   'active', 'documented', 'internal', NULL,
   ARRAY['Varies by run'],
   ARRAY['Private report'],
   'Viktor''s managed connections, as each run needs.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Never count a heartbeat run as a result for a catalogue check.'),

  ('workflow-discovery', 'Viktor workflow discovery',
   'Twice-weekly opportunistic research into QA, SEO and lead-flow workflows, with reporting.',
   'Opportunistic research. It is not guaranteed coverage of any check.',
   NULL, 'viktor', 'viktor', 'Viktor path /workflow_discovery',
   'schedule', 'Tuesday and Thursday 09:18 UTC (the scheduler''s time zone is unset)', '18 9 * * 2,4', 'UTC',
   'active', 'documented', 'internal', NULL,
   ARRAY['Varies by run'],
   ARRAY['Private report'],
   'Viktor''s managed connections, as each run needs.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   NULL),

  -- ---- Database-scheduled jobs (already in the registry; description only) -------
  ('lighthouse-weekly-audit', 'Lighthouse weekly audit',
   'Weekly technical and performance audits of client websites.',
   'The one weekly Lighthouse collector. Do not schedule a duplicate. It is the routine that could report the catalogue''s performance check.',
   'website', 'supabase_cron', 'supabase_cron', 'Database cron job lighthouse-weekly-audit',
   'schedule', 'Weekly, Sunday 03:00 on the database cron clock (GMT on production: Saturday 10 PM EST / 11 PM EDT). Dev clock not verified.', '0 3 * * 0', NULL,
   'active', 'documented', 'unknown', false,
   ARRAY['PageSpeed / Lighthouse'],
   ARRAY['Not re-audited in the inventory'],
   'Runs inside the database project; its access was not re-audited in the inventory.',
   'Not documented in the inventory. Successful execution was not re-audited.',
   ARRAY[]::text[],
   'Configured in both Dev and production on 2026-12-10. Whether it succeeds and exactly where it writes was not re-audited.'),

  ('windsor-sync-nightly', 'Windsor nightly sync',
   'Nightly reporting data sync.',
   'Existing reporting sync. Reconcile its metric destinations before adding another writer of provider data.',
   NULL, 'supabase_cron', 'supabase_cron', 'Database cron job windsor-sync-nightly',
   'schedule', 'Daily 09:00 on the database cron clock (GMT on production: 4 AM EST / 5 AM EDT). Dev clock not verified.', '0 9 * * *', NULL,
   'active', 'documented', 'unknown', false,
   ARRAY['Windsor.ai'],
   ARRAY['Not re-audited in the inventory'],
   'Runs inside the database project; its access was not re-audited in the inventory.',
   'Not documented in the inventory. Successful execution was not re-audited.',
   ARRAY[]::text[],
   'Configured in both Dev and production on 2026-12-10.'),

  ('task-qa-reap', 'Task QA reaper',
   'Recovers QA runs that stopped part-way.',
   'QA run recovery. Not a site probe.',
   NULL, 'supabase_cron', 'supabase_cron', 'Database cron job task-qa-reap',
   'schedule', 'Every 5 minutes', '*/5 * * * *', NULL,
   'active', 'documented', 'internal', false,
   ARRAY['QA run records'],
   ARRAY['QA run records'],
   'Runs inside the database project.',
   'Not documented in the inventory.',
   ARRAY['task-qa-agent'],
   'Configured in both Dev and production on 2026-12-10.'),

  ('check-trial-expirations-daily', 'Trial expiry check',
   'Daily trial expiry check.',
   'Subscription administration. No overlap with website health or SEO.',
   NULL, 'supabase_cron', 'supabase_cron', 'Database cron job check-trial-expirations-daily',
   'schedule', 'Daily 10:00 on the database cron clock (GMT on production). Dev clock not verified.', '0 10 * * *', NULL,
   'active', 'documented', 'internal', false,
   ARRAY['clients'],
   ARRAY['clients'],
   'Runs inside the database project.',
   'Not documented in the inventory.',
   ARRAY[]::text[],
   'Configured in both Dev and production on 2026-12-10.')
) AS v(routine_key, name, description, purpose, module_key, owner, platform, code_location, trigger_type,
       schedule_text, schedule_cron, schedule_timezone, state, registry_status, applies_to, uses_llm,
       data_sources, destinations, auth_requirements, failure_behavior, dependencies, notes)
ON CONFLICT ((COALESCE(client_id, '00000000-0000-0000-0000-000000000000'::uuid)), routine_key) DO UPDATE SET
  -- Description only. state, registry_status, run fields, approval and any
  -- 'verified' mark are never changed for an entry that already exists.
  name                  = EXCLUDED.name,
  description           = EXCLUDED.description,
  purpose               = EXCLUDED.purpose,
  module_key            = EXCLUDED.module_key,
  routine_trigger_owner = EXCLUDED.routine_trigger_owner,
  execution_platform    = EXCLUDED.execution_platform,
  code_location         = EXCLUDED.code_location,
  trigger_type          = EXCLUDED.trigger_type,
  routine_schedule      = EXCLUDED.routine_schedule,
  schedule_cron         = EXCLUDED.schedule_cron,
  schedule_timezone     = EXCLUDED.schedule_timezone,
  applies_to            = EXCLUDED.applies_to,
  uses_llm              = COALESCE(EXCLUDED.uses_llm, r.uses_llm),
  reads_from            = EXCLUDED.reads_from,
  writes_to             = EXCLUDED.writes_to,
  data_sources          = EXCLUDED.data_sources,
  destination_tables    = EXCLUDED.destination_tables,
  auth_requirements     = EXCLUDED.auth_requirements,
  estimated_cost_note   = EXCLUDED.estimated_cost_note,
  cost_unit             = EXCLUDED.cost_unit,
  failure_behavior      = EXCLUDED.failure_behavior,
  dependencies          = EXCLUDED.dependencies,
  notes                 = EXCLUDED.notes,
  source_of_record      = EXCLUDED.source_of_record,
  verification_status   = CASE WHEN r.verification_status = 'needs_review' THEN EXCLUDED.verification_status ELSE r.verification_status END
WHERE r.source_of_record IS NULL OR r.source_of_record = 'Viktor inventory 2026-12-10';

COMMIT;

-- To read the result:
--   SELECT routine_key, registry_status, state, execution_platform, routine_schedule, schedule_cron, schedule_timezone, module_key, applies_to
--     FROM public.automation_routines WHERE client_id IS NULL ORDER BY execution_platform, routine_key;
