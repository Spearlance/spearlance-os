-- Phase 5 synthetic seed for Dev ONLY (project zlljsdaxsggkasvympku).
-- Local SEO and Google Ads demo data for Demo Construction Co
-- (00000000-0000-0000-0000-0000000000c2), a made-up client in Concord NH.
-- Every name, domain (.invalid), id, post, rank and number below is invented.
-- Nothing here came from Google and nothing here was sent to Google.
-- Safe to re-run: fixed ids and ON CONFLICT DO NOTHING.
-- Never run against production.
--
-- READ BEFORE RUNNING: this seed changes one GLOBAL setting on Dev. The
-- catalogue marks local_seo and google_ads as not available, and a module
-- that is not available cannot be switched on for any client. The seed sets
-- is_available = true for those two modules so the demo client can use them.
-- That affects every client on Dev, not only the demo client. To undo it:
--   UPDATE public.client_fulfillment_modules SET state = 'paused'
--    WHERE module_key IN ('local_seo', 'google_ads') AND state = 'active';
--   UPDATE public.fulfillment_modules SET is_available = false
--    WHERE key IN ('local_seo', 'google_ads');
--
-- Pages, keywords, service areas, the Maps listing and the tools row are looked
-- up from the earlier seeds (Phase 2 and Phase 4). If one is missing, the link
-- to it is simply left empty; the seed still runs.

BEGIN;

DO $$ BEGIN
  IF (SELECT count(*) FROM public.fulfillment_modules) <> 7
     OR NOT EXISTS (SELECT 1 FROM public.clients WHERE id = '00000000-0000-0000-0000-0000000000c2' AND name = 'Demo Construction Co') THEN
    RAISE EXCEPTION 'This does not look like the Dev database. Nothing was written.';
  END IF;
END $$;

-- ---- Module switches ---------------------------------------------------------
UPDATE public.fulfillment_modules SET is_available = true
 WHERE key IN ('local_seo', 'google_ads') AND NOT is_available;

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state, notes) VALUES
  ('00000000-0000-0000-0000-0000000000c2', 'local_seo',  'active', 'Switched on by the Phase 5 synthetic seed.'),
  ('00000000-0000-0000-0000-0000000000c2', 'google_ads', 'active', 'Switched on by the Phase 5 synthetic seed.')
ON CONFLICT (client_id, module_key) DO UPDATE SET state = 'active'
  WHERE public.client_fulfillment_modules.state <> 'active';

-- ==== Local SEO ===============================================================

-- One Google Business Profile, linked to the client's own Maps listing.
INSERT INTO public.gbp_profiles (id, client_id, record_key, business_name, address_line1, city, region, postal_code, country, phone,
  website_url, gbp_primary_category, gbp_additional_categories, hours_observed, google_place_id, location_resource_id, profile_url,
  gbp_management_status, maps_listing_id, data_source, first_discovered_on, last_verified_at, verification_status)
VALUES ('5eed0000-0000-4000-8000-000000000601', '00000000-0000-0000-0000-0000000000c2', 'zz-gbp-demo-0001',
  'Demo Construction Co (synthetic)', '1 Example St', 'Concord', 'NH', '03301', 'US', '603-555-0100',
  'https://demo-construction.invalid/', 'General contractor', ARRAY['Roofing contractor', 'Kitchen remodeler'],
  '{"mon":"07:00-17:00","tue":"07:00-17:00","wed":"07:00-17:00","thu":"07:00-17:00","fri":"07:00-16:00","sat":"closed","sun":"closed"}'::jsonb,
  'zz-place-demo-0001', 'locations/zz-demo-0001', 'https://maps.invalid/place/zz-place-demo-0001',
  'needs_access',
  (SELECT id FROM public.maps_listings WHERE client_id = '00000000-0000-0000-0000-0000000000c2' AND google_place_id = 'zz-place-demo-0001' LIMIT 1),
  'synthetic', '2026-11-01', now(), 'self_reported')
ON CONFLICT DO NOTHING;

INSERT INTO public.gbp_profile_service_areas (client_id, gbp_profile_id, service_area_id)
SELECT sa.client_id, '5eed0000-0000-4000-8000-000000000601', sa.id
  FROM public.service_areas sa
 WHERE sa.client_id = '00000000-0000-0000-0000-0000000000c2' AND sa.name IN ('Concord', 'Manchester')
   AND EXISTS (SELECT 1 FROM public.gbp_profiles WHERE id = '5eed0000-0000-4000-8000-000000000601')
ON CONFLICT DO NOTHING;

INSERT INTO public.gbp_profile_pages (client_id, gbp_profile_id, page_id)
SELECT p.client_id, '5eed0000-0000-4000-8000-000000000601', p.id
  FROM public.website_pages p
 WHERE p.client_id = '00000000-0000-0000-0000-0000000000c2' AND p.page_path IN ('/', '/kitchen-remodeling')
   AND EXISTS (SELECT 1 FROM public.gbp_profiles WHERE id = '5eed0000-0000-4000-8000-000000000601')
ON CONFLICT DO NOTHING;

-- Five posts, one in each state (draft, waiting for review, approved, published, rejected).
-- "Published" here is a person's record that the post went live; nothing was published by this system.
INSERT INTO public.gbp_posts (id, client_id, gbp_profile_id, record_key, post_type, gbp_post_content, cta_type, cta_url, landing_page_id,
  state, submitted_at, decided_at, decision_note, gbp_post_id, published_url, published_date, published_recorded_at, evidence_notes,
  data_source, first_discovered_on, verification_status)
SELECT v.id::uuid, '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000601', v.record_key, v.post_type, v.content,
  v.cta_type, v.cta_url,
  (SELECT id FROM public.website_pages WHERE client_id = '00000000-0000-0000-0000-0000000000c2' AND page_path = v.page_path LIMIT 1),
  v.state, v.submitted_at::timestamptz, v.decided_at::timestamptz, v.decision_note, v.gbp_post_id, v.published_url, v.published_date::date,
  v.published_recorded_at::timestamptz, v.evidence_notes, 'synthetic', '2026-11-20', 'self_reported'
FROM (VALUES
  ('5eed0000-0000-4000-8000-000000000611', 'zz-gbp-post-0001', 'update',
   '(synthetic) Winter is a good time to plan a kitchen remodel in Concord NH. Book a free design visit for January.',
   'book', 'https://demo-construction.invalid/kitchen-remodeling', '/kitchen-remodeling',
   'draft', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('5eed0000-0000-4000-8000-000000000612', 'zz-gbp-post-0002', 'offer',
   '(synthetic) Free roof inspection for Concord and Manchester homeowners through the end of December.',
   'learn_more', 'https://demo-construction.invalid/roof-replacement', '/roof-replacement',
   'ready_for_review', '2026-12-08 14:00+00', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('5eed0000-0000-4000-8000-000000000613', 'zz-gbp-post-0003', 'update',
   '(synthetic) We just finished a home addition in Concord NH. See what a second-floor addition involves.',
   'learn_more', 'https://demo-construction.invalid/home-additions', '/home-additions',
   'approved', '2026-12-05 15:00+00', '2026-12-06 13:30+00', '(synthetic) Approved. Post it Monday morning.', NULL, NULL, NULL, NULL, NULL),
  ('5eed0000-0000-4000-8000-000000000614', 'zz-gbp-post-0004', 'update',
   '(synthetic) How much does a roof replacement cost in New Hampshire? Our guide walks through materials, labor and timing.',
   'learn_more', 'https://demo-construction.invalid/blog/roof-replacement-cost-guide', '/blog/roof-replacement-cost-guide',
   'published', '2026-11-24 15:00+00', '2026-11-25 13:00+00', '(synthetic) Approved.', 'zz-localpost-0004',
   'https://posts.invalid/zz-localpost-0004', '2026-11-26', '2026-11-26 16:10+00',
   '(synthetic) Posted by hand in the Business Profile manager; link checked the same day.'),
  ('5eed0000-0000-4000-8000-000000000615', 'zz-gbp-post-0005', 'event',
   '(synthetic) Join us for an open house at our Concord showroom this Saturday.',
   NULL, NULL, NULL,
   'rejected', '2026-12-01 15:00+00', '2026-12-02 13:00+00', '(synthetic) Rejected: the client has no showroom. Do not post.', NULL, NULL, NULL, NULL, NULL)
) AS v(id, record_key, post_type, content, cta_type, cta_url, page_path, state, submitted_at, decided_at, decision_note,
       gbp_post_id, published_url, published_date, published_recorded_at, evidence_notes)
WHERE EXISTS (SELECT 1 FROM public.gbp_profiles WHERE id = '5eed0000-0000-4000-8000-000000000601')
ON CONFLICT DO NOTHING;

-- Two local rank runs for the same keyword on a 5 by 5 grid around Concord NH,
-- four weeks apart, so the grid view has something to compare.
INSERT INTO public.local_rank_runs (id, client_id, keyword, keyword_id, gbp_profile_id, snapshot_date, grid_key, grid_rows, grid_cols,
  grid_spacing_m, center_lat, center_lng, geo_grid_run_id, collector, report_url, data_source, first_discovered_on, verification_status)
SELECT v.id::uuid, '00000000-0000-0000-0000-0000000000c2', 'kitchen remodeling concord nh',
  (SELECT id FROM public.keywords WHERE client_id = '00000000-0000-0000-0000-0000000000c2'
      AND keyword_normalized = 'kitchen remodeling concord nh' AND device = 'desktop' LIMIT 1),
  (SELECT id FROM public.gbp_profiles WHERE id = '5eed0000-0000-4000-8000-000000000601'),
  v.snapshot_date::date, '5x5@1600m', 5, 5, 1600, 43.208100, -71.537600, v.run_ref, 'synthetic-seed',
  'https://reports.invalid/geo-grid/' || v.run_ref, 'synthetic', v.snapshot_date::date, 'provider_reported'
FROM (VALUES
  ('5eed0000-0000-4000-8000-000000000621', '2026-11-10', 'zz-grid-run-0001'),
  ('5eed0000-0000-4000-8000-000000000622', '2026-12-08', 'zz-grid-run-0002')
) AS v(id, snapshot_date, run_ref)
ON CONFLICT DO NOTHING;

-- 25 points per run. Rank worsens with distance from the centre; the first run
-- is not found (no rank) at the four corners, the second run is found everywhere.
INSERT INTO public.local_rank_grid_points (client_id, run_id, row_index, col_index, lat, lng, maps_position)
SELECT r.client_id, r.id, g.r, g.c,
  43.208100 + (2 - g.r) * 0.014400,
  -71.537600 + (g.c - 2) * 0.019700,
  CASE
    WHEN r.id = '5eed0000-0000-4000-8000-000000000621' AND abs(g.r - 2) + abs(g.c - 2) = 4 THEN NULL
    WHEN r.id = '5eed0000-0000-4000-8000-000000000621' THEN 4 + 4 * (abs(g.r - 2) + abs(g.c - 2)) + ((g.r + 2 * g.c) % 3)
    ELSE 2 + 2 * (abs(g.r - 2) + abs(g.c - 2)) + ((g.r + g.c) % 2)
  END
FROM public.local_rank_runs r
CROSS JOIN (SELECT r, c FROM generate_series(0, 4) AS r, generate_series(0, 4) AS c) AS g
WHERE r.id IN ('5eed0000-0000-4000-8000-000000000621', '5eed0000-0000-4000-8000-000000000622')
ON CONFLICT DO NOTHING;

-- Run summaries are worked out from the points, the same way the service does it.
UPDATE public.local_rank_runs r
   SET points_recorded = s.n, points_found = s.found, average_position = s.avg_pos, best_position = s.best
  FROM (SELECT run_id, count(*)::int AS n, count(maps_position)::int AS found,
               round(avg(maps_position), 2) AS avg_pos, min(maps_position) AS best
          FROM public.local_rank_grid_points
         WHERE run_id IN ('5eed0000-0000-4000-8000-000000000621', '5eed0000-0000-4000-8000-000000000622')
         GROUP BY run_id) s
 WHERE r.id = s.run_id AND r.points_recorded = 0;

-- Six months of profile figures (June to November 2026).
INSERT INTO public.gbp_metric_reports (client_id, gbp_profile_id, reporting_month, gbp_calls, gbp_direction_requests, gbp_website_clicks,
  gbp_profile_views, gbp_searches, review_count, average_rating, report_url, data_source, first_discovered_on, verification_status)
SELECT '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000601', m::date,
  18 + n * 3 + (n % 2) * 2,
  9 + n * 2,
  41 + n * 6 - (n % 3) * 4,
  620 + n * 85,
  410 + n * 60 + (n % 2) * 25,
  31 + n * 2,
  CASE WHEN n < 3 THEN 4.6 ELSE 4.7 END,
  'https://reports.invalid/gbp/' || to_char(m, 'YYYY-MM'), 'synthetic', (m + interval '1 month')::date, 'provider_reported'
FROM generate_series(DATE '2026-06-01', DATE '2026-11-01', interval '1 month') WITH ORDINALITY AS t(m, ord)
CROSS JOIN LATERAL (SELECT (t.ord - 1)::int AS n) AS x
WHERE EXISTS (SELECT 1 FROM public.gbp_profiles WHERE id = '5eed0000-0000-4000-8000-000000000601')
ON CONFLICT DO NOTHING;

-- ==== Google Ads ==============================================================

-- One account. Access is "requested": no one has been given the keys.
INSERT INTO public.ads_accounts (id, client_id, customer_id, manager_customer_id, account_name, currency_code, time_zone, access_state, notes,
  data_source, first_discovered_on, last_verified_at, verification_status)
VALUES ('5eed0000-0000-4000-8000-000000000641', '00000000-0000-0000-0000-0000000000c2', '9990001234', '9990000001',
  'Demo Construction Co (synthetic)', 'USD', 'America/New_York', 'requested',
  '(synthetic) Made-up account. The customer id is not a real Google Ads account.', 'synthetic', '2026-11-01', now(), 'self_reported')
ON CONFLICT DO NOTHING;

-- Three campaigns: two running, one paused.
INSERT INTO public.ads_campaigns (id, client_id, account_id, google_ads_campaign_id, campaign_name, google_ads_campaign_type,
  google_ads_campaign_status, campaign_daily_budget, budget_currency, campaign_bid_strategy, start_date, data_source,
  first_discovered_on, last_verified_at, verification_status)
SELECT v.id::uuid, '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000641', v.provider_id, v.name, v.ctype,
  v.status, v.budget, 'USD', v.bidding, v.start_date::date, 'synthetic', '2026-11-01', now(), 'provider_reported'
FROM (VALUES
  ('5eed0000-0000-4000-8000-000000000651', '9000000001', 'Roof Replacement - Search (synthetic)',     'search',          'enabled', 60.00, 'maximize_conversions', '2026-09-01'),
  ('5eed0000-0000-4000-8000-000000000652', '9000000002', 'Kitchen Remodeling - Search (synthetic)',   'search',          'enabled', 45.00, 'target_cpa',           '2026-09-15'),
  ('5eed0000-0000-4000-8000-000000000653', '9000000003', 'All Services - Performance Max (synthetic)', 'performance_max', 'paused',  30.00, 'maximize_conversion_value', '2026-10-01')
) AS v(id, provider_id, name, ctype, status, budget, bidding, start_date)
WHERE EXISTS (SELECT 1 FROM public.ads_accounts WHERE id = '5eed0000-0000-4000-8000-000000000641')
ON CONFLICT DO NOTHING;

INSERT INTO public.ads_campaign_pages (client_id, campaign_id, page_id)
SELECT p.client_id, v.campaign_id::uuid, p.id
FROM (VALUES
  ('5eed0000-0000-4000-8000-000000000651', '/roof-replacement'),
  ('5eed0000-0000-4000-8000-000000000651', '/roof-replacement/manchester-nh'),
  ('5eed0000-0000-4000-8000-000000000652', '/kitchen-remodeling'),
  ('5eed0000-0000-4000-8000-000000000653', '/')
) AS v(campaign_id, page_path)
JOIN public.website_pages p ON p.client_id = '00000000-0000-0000-0000-0000000000c2' AND p.page_path = v.page_path
JOIN public.ads_campaigns c ON c.id = v.campaign_id::uuid
ON CONFLICT DO NOTHING;

-- Thirty days of daily figures (10 November to 9 December 2026). The paused
-- campaign stops having rows after 24 November, the day it was paused.
INSERT INTO public.ads_metric_snapshots (client_id, account_id, campaign_id, snapshot_date, ads_impressions, ads_clicks, ads_spend,
  ads_reporting_currency, ads_conversions, ads_conversion_value, collector, data_source, first_discovered_on, verification_status)
SELECT c.client_id, c.account_id, c.id, d::date,
  k.imp_base + (extract(day FROM d)::int * 13) % 90 - CASE WHEN extract(isodow FROM d) >= 6 THEN k.imp_base / 4 ELSE 0 END,
  k.click_base + (extract(day FROM d)::int * 7) % 9 - CASE WHEN extract(isodow FROM d) >= 6 THEN k.click_base / 3 ELSE 0 END,
  round((k.click_base + (extract(day FROM d)::int * 7) % 9 - CASE WHEN extract(isodow FROM d) >= 6 THEN k.click_base / 3 ELSE 0 END) * k.cpc, 2),
  'USD',
  ((extract(day FROM d)::int + k.click_base) % 4)::numeric * k.conv_step,
  ((extract(day FROM d)::int + k.click_base) % 4)::numeric * k.conv_step * k.conv_value,
  'synthetic-seed', 'synthetic', d::date, 'provider_reported'
FROM generate_series(DATE '2026-11-10', DATE '2026-12-09', interval '1 day') AS d
JOIN (VALUES
  ('5eed0000-0000-4000-8000-000000000651', 520, 21, 2.85, 1.0, 450.00, DATE '2026-12-09'),
  ('5eed0000-0000-4000-8000-000000000652', 380, 15, 3.10, 0.5, 600.00, DATE '2026-12-09'),
  ('5eed0000-0000-4000-8000-000000000653', 900, 12, 1.40, 0.5, 300.00, DATE '2026-11-24')
) AS k(campaign_id, imp_base, click_base, cpc, conv_step, conv_value, last_day) ON d::date <= k.last_day
JOIN public.ads_campaigns c ON c.id = k.campaign_id::uuid
ON CONFLICT DO NOTHING;

-- Four change proposals, one in each state that matters: waiting, approved (not yet
-- applied), applied (a person's record of what they did by hand) and rejected.
-- No change was made in Google Ads by this system.
INSERT INTO public.ads_change_proposals (id, client_id, account_id, record_key, ads_change_type, title, rationale, ads_change_before,
  ads_change_after, requires_spend_approval, state, proposed_by_kind, decided_at, decision_note, spend_confirmed, applied_recorded_at,
  completion_date, evidence_notes, evidence_url, data_source, first_discovered_on, verification_status, created_at)
SELECT v.id::uuid, '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000641', v.record_key, v.change_type, v.title,
  v.rationale, v.before_value::jsonb, v.after_value::jsonb, v.needs_spend, v.state, v.kind, v.decided_at::timestamptz, v.decision_note,
  v.spend_confirmed, v.applied_at::timestamptz, v.completion_date::date, v.evidence_notes, v.evidence_url, 'synthetic',
  v.created_at::date, 'self_reported', v.created_at::timestamptz
FROM (VALUES
  ('5eed0000-0000-4000-8000-000000000661', 'zz-ads-change-0001', 'budget',
   '(synthetic) Raise the Roof Replacement daily budget',
   '(synthetic) The campaign ran out of budget before 3 pm on 9 of the last 14 weekdays and has the lowest cost per lead.',
   '{"campaign_daily_budget":"60.00","currency":"USD"}', '{"campaign_daily_budget":"75.00","currency":"USD"}',
   true, 'proposed', 'agent', NULL, NULL, false, NULL, NULL, NULL, NULL, '2026-12-09 15:00+00'),
  ('5eed0000-0000-4000-8000-000000000662', 'zz-ads-change-0002', 'negative_keyword',
   '(synthetic) Add negative keywords for job seekers',
   '(synthetic) Search terms such as "roofing jobs" and "roofer salary" took 41 clicks in 30 days with no leads.',
   '{"negative_keywords":"none"}', '{"negative_keywords":"jobs, salary, hiring, careers","match_type":"phrase"}',
   false, 'approved', 'agent', '2026-12-08 14:00+00', '(synthetic) Approved. Add them at campaign level.', false, NULL, NULL, NULL, NULL,
   '2026-12-07 15:00+00'),
  ('5eed0000-0000-4000-8000-000000000663', 'zz-ads-change-0003', 'status',
   '(synthetic) Pause the Performance Max campaign',
   '(synthetic) Performance Max spent 22 percent of the budget for 6 percent of the leads over four weeks.',
   '{"google_ads_campaign_status":"enabled"}', '{"google_ads_campaign_status":"paused"}',
   false, 'applied', 'fmm', '2026-11-24 14:00+00', '(synthetic) Approved.', false, '2026-11-24 16:30+00', '2026-11-24',
   '(synthetic) Paused by hand in the Google Ads screen; the campaign showed as paused when checked afterwards.',
   'https://reports.invalid/ads/change-0003', '2026-11-23 15:00+00'),
  ('5eed0000-0000-4000-8000-000000000664', 'zz-ads-change-0004', 'bidding',
   '(synthetic) Switch Kitchen Remodeling to maximize conversions',
   '(synthetic) Target CPA has limited impressions since mid November; removing the target may raise volume.',
   '{"campaign_bid_strategy":"target_cpa"}', '{"campaign_bid_strategy":"maximize_conversions"}',
   true, 'rejected', 'agent', '2026-12-03 14:00+00', '(synthetic) Rejected: the client wants cost per lead held through year end.', false,
   NULL, NULL, NULL, NULL, '2026-12-02 15:00+00')
) AS v(id, record_key, change_type, title, rationale, before_value, after_value, needs_spend, state, kind, decided_at, decision_note,
       spend_confirmed, applied_at, completion_date, evidence_notes, evidence_url, created_at)
WHERE EXISTS (SELECT 1 FROM public.ads_accounts WHERE id = '5eed0000-0000-4000-8000-000000000641')
ON CONFLICT DO NOTHING;

INSERT INTO public.ads_change_proposal_campaigns (client_id, proposal_id, campaign_id)
SELECT c.client_id, pr.id, c.id
FROM (VALUES
  ('5eed0000-0000-4000-8000-000000000661', '5eed0000-0000-4000-8000-000000000651'),
  ('5eed0000-0000-4000-8000-000000000662', '5eed0000-0000-4000-8000-000000000651'),
  ('5eed0000-0000-4000-8000-000000000662', '5eed0000-0000-4000-8000-000000000652'),
  ('5eed0000-0000-4000-8000-000000000663', '5eed0000-0000-4000-8000-000000000653'),
  ('5eed0000-0000-4000-8000-000000000664', '5eed0000-0000-4000-8000-000000000652')
) AS v(proposal_id, campaign_id)
JOIN public.ads_change_proposals pr ON pr.id = v.proposal_id::uuid
JOIN public.ads_campaigns c ON c.id = v.campaign_id::uuid
ON CONFLICT DO NOTHING;

COMMIT;
