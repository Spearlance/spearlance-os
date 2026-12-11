-- Phase 4 synthetic seed for Dev ONLY (project zlljsdaxsggkasvympku).
-- Client: Demo Construction Co (00000000-0000-0000-0000-0000000000c2), a
-- made-up client. Every name, domain (.invalid), review and number below is
-- invented. Safe to re-run: fixed ids and ON CONFLICT DO NOTHING.
-- Never run against production.

BEGIN;

DO $$ BEGIN
  IF (SELECT count(*) FROM public.fulfillment_modules) <> 7
     OR NOT EXISTS (SELECT 1 FROM public.clients WHERE id = '00000000-0000-0000-0000-0000000000c2' AND name = 'Demo Construction Co') THEN
    RAISE EXCEPTION 'This does not look like the Dev database. Nothing was written.';
  END IF;
END $$;

-- The demo client's Authority module was paused; switch it on for the demo.
UPDATE public.client_fulfillment_modules SET state = 'active'
 WHERE client_id = '00000000-0000-0000-0000-0000000000c2' AND module_key = 'authority';

-- ---- SEO Workbook ---------------------------------------------------------
INSERT INTO public.keywords (id, client_id, keyword, device, target_market, keyword_intent, status, data_source, first_discovered_on, verification_status) VALUES
  ('5eed0000-0000-4000-8000-0000000004a1', '00000000-0000-0000-0000-0000000000c2', 'roof replacement manchester nh', 'desktop', 'manchester nh', 'local', 'tracked', 'synthetic', '2026-11-01', 'verified'),
  ('5eed0000-0000-4000-8000-0000000004a2', '00000000-0000-0000-0000-0000000000c2', 'roof replacement manchester nh', 'mobile',  'manchester nh', 'local', 'tracked', 'synthetic', '2026-11-01', 'verified'),
  ('5eed0000-0000-4000-8000-0000000004a3', '00000000-0000-0000-0000-0000000000c2', 'kitchen remodeling concord nh',  'desktop', 'concord nh',    'local', 'tracked', 'synthetic', '2026-11-01', 'verified'),
  ('5eed0000-0000-4000-8000-0000000004a4', '00000000-0000-0000-0000-0000000000c2', 'home addition contractor nh',    'desktop', '',              'commercial', 'tracked', 'synthetic', '2026-11-08', 'needs_review'),
  ('5eed0000-0000-4000-8000-0000000004a5', '00000000-0000-0000-0000-0000000000c2', 'roof replacement cost',          'desktop', '',              'informational', 'tracked', 'synthetic', '2026-11-08', 'verified'),
  ('5eed0000-0000-4000-8000-0000000004a6', '00000000-0000-0000-0000-0000000000c2', 'deck builder concord nh',        'desktop', 'concord nh',    'local', 'candidate', 'synthetic', '2026-12-01', 'needs_review'),
  ('5eed0000-0000-4000-8000-0000000004a7', '00000000-0000-0000-0000-0000000000c2', 'metal roofing nh',               'desktop', '',              'commercial', 'paused', 'synthetic', '2026-10-15', 'needs_review')
ON CONFLICT DO NOTHING;

INSERT INTO public.keyword_target_pages (client_id, keyword_id, page_id, relation_state, data_source) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004a1', '5eed0000-0000-4000-8000-0000000000a5', 'verified', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004a2', '5eed0000-0000-4000-8000-0000000000a5', 'verified', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004a3', '5eed0000-0000-4000-8000-0000000000a3', 'verified', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004a4', '5eed0000-0000-4000-8000-0000000000a4', 'proposed', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004a5', '5eed0000-0000-4000-8000-0000000000a6', 'verified', 'synthetic')
ON CONFLICT DO NOTHING;

-- Ranking history: two dates for some keywords, none for others (never measured).
INSERT INTO public.serp_snapshots (client_id, keyword, keyword_id, location, search_engine, device, locale, position, url, search_volume, keyword_difficulty, cpc, snapshot_date, data_source) VALUES
  ('00000000-0000-0000-0000-0000000000c2', 'roof replacement manchester nh', '5eed0000-0000-4000-8000-0000000004a1', 'Manchester, NH', 'google', 'desktop', 'en-US', 9,  'https://demo-construction.invalid/roof-replacement/manchester-nh', 320, 28, 14.20, '2026-11-10', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', 'roof replacement manchester nh', '5eed0000-0000-4000-8000-0000000004a1', 'Manchester, NH', 'google', 'desktop', 'en-US', 6,  'https://demo-construction.invalid/roof-replacement/manchester-nh', 320, 28, 14.20, '2026-12-08', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', 'kitchen remodeling concord nh',  '5eed0000-0000-4000-8000-0000000004a3', 'Concord, NH',    'google', 'desktop', 'en-US', 4,  'https://demo-construction.invalid/kitchen-remodeling', 210, 24, 11.75, '2026-11-10', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', 'kitchen remodeling concord nh',  '5eed0000-0000-4000-8000-0000000004a3', 'Concord, NH',    'google', 'desktop', 'en-US', 7,  'https://demo-construction.invalid/kitchen-remodeling', 210, 24, 11.75, '2026-12-08', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', 'roof replacement cost',          '5eed0000-0000-4000-8000-0000000004a5', NULL,             'google', 'desktop', 'en-US', 18, 'https://demo-construction.invalid/blog/roof-replacement-cost-guide', 5400, 46, 6.10, '2026-12-08', 'synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.competitors (id, client_id, name, website_url, domain, competitor_type, target_market, data_source, first_discovered_on, verification_status) VALUES
  ('5eed0000-0000-4000-8000-0000000004b1', '00000000-0000-0000-0000-0000000000c2', 'Granite Peak Roofing (synthetic)',  'https://granite-peak-roofing.invalid', 'granite-peak-roofing.invalid', 'direct',         'manchester nh', 'synthetic', '2026-11-01', 'verified'),
  ('5eed0000-0000-4000-8000-0000000004b2', '00000000-0000-0000-0000-0000000000c2', 'Capital City Remodel (synthetic)',  'https://capital-city-remodel.invalid', 'capital-city-remodel.invalid', 'local_pack',     'concord nh',    'synthetic', '2026-11-01', 'needs_review'),
  ('5eed0000-0000-4000-8000-0000000004b3', '00000000-0000-0000-0000-0000000000c2', 'HomeFix Directory (synthetic)',     'https://homefix-directory.invalid',    'homefix-directory.invalid',    'organic_search', NULL,            'synthetic', '2026-11-08', 'provider_reported')
ON CONFLICT DO NOTHING;

INSERT INTO public.competitor_observations (client_id, competitor_id, snapshot_date, estimated_organic_keywords, estimated_organic_traffic, shared_keywords, average_position, data_source) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004b1', '2026-11-10', 410, 1900, 38, 14.2, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004b1', '2026-12-08', 455, 2150, 41, 12.8, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004b3', '2026-12-08', 12800, 96000, 55, 9.1, 'synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.competitor_keyword_gaps (client_id, competitor_id, competitor_domain, keyword, target_market, snapshot_date, organic_position, search_volume, keyword_difficulty, cpc, relevance, data_source) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004b1', 'granite-peak-roofing.invalid', 'roof repair manchester nh',     'manchester nh', '2026-12-08', 3, 260, 22, 12.40, 'high',   'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004b1', 'granite-peak-roofing.invalid', 'emergency roof tarp nh',        '',              '2026-12-08', 5, 90,  15, 9.80,  'medium', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004b2', 'capital-city-remodel.invalid', 'bathroom remodel concord nh',   'concord nh',    '2026-12-08', 2, 170, 20, 10.15, 'low',    'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004b3', 'homefix-directory.invalid',    'best roofing contractors nh',   '',              '2026-12-08', 1, 720, 41, 15.60, 'high',   'synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.technical_seo_issues (id, client_id, issue_type, affected_url, seo_severity, issue_state, http_status, resolved_on, notes, data_source, first_discovered_on, verification_status) VALUES
  ('5eed0000-0000-4000-8000-0000000004c1', '00000000-0000-0000-0000-0000000000c2', 'missing_meta_description', 'https://demo-construction.invalid/financing', 'medium', 'open', 200, NULL, 'Synthetic: no meta description found.', 'synthetic', '2026-12-01', 'verified'),
  ('5eed0000-0000-4000-8000-0000000004c2', '00000000-0000-0000-0000-0000000000c2', 'multiple_h1', 'https://demo-construction.invalid/home-additions', 'high', 'in_progress', 200, NULL, 'Synthetic: two H1 tags.', 'synthetic', '2026-12-01', 'verified'),
  ('5eed0000-0000-4000-8000-0000000004c3', '00000000-0000-0000-0000-0000000000c2', 'broken_internal_link', 'https://demo-construction.invalid/faq', 'high', 'regressed', 200, NULL, 'Synthetic: link to /deck-building returns 404 again.', 'synthetic', '2026-11-12', 'needs_review'),
  ('5eed0000-0000-4000-8000-0000000004c4', '00000000-0000-0000-0000-0000000000c2', 'missing_localbusiness_schema', '', 'critical', 'open', NULL, NULL, 'Synthetic: site-wide, no LocalBusiness schema.', 'synthetic', '2026-12-05', 'needs_review'),
  ('5eed0000-0000-4000-8000-0000000004c5', '00000000-0000-0000-0000-0000000000c2', 'slow_largest_contentful_paint', 'https://demo-construction.invalid/', 'low', 'resolved', 200, '2026-12-06', 'Synthetic: hero image compressed.', 'synthetic', '2026-11-20', 'verified')
ON CONFLICT DO NOTHING;
INSERT INTO public.technical_seo_issue_pages (client_id, issue_id, page_id) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004c1', '5eed0000-0000-4000-8000-0000000000a8'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004c2', '5eed0000-0000-4000-8000-0000000000a4'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004c3', '5eed0000-0000-4000-8000-0000000000a7'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004c5', '5eed0000-0000-4000-8000-0000000000a1')
ON CONFLICT DO NOTHING;

INSERT INTO public.seo_reports (id, client_id, report_date, average_position, keywords_top_3, keywords_top_10, keywords_top_30, keywords_total, search_engine, organic_clicks, organic_impressions, data_source, verification_status) VALUES
  ('5eed0000-0000-4000-8000-0000000004d1', '00000000-0000-0000-0000-0000000000c2', '2026-11-30', 11.4, 1, 3, 5, 7, 'google', 412, 9800, 'synthetic', 'provider_reported')
ON CONFLICT DO NOTHING;

-- ---- Business Authority Map ----------------------------------------------
INSERT INTO public.authority_entities (id, client_id, entity_type, name, role_title, description, is_primary, data_source, first_discovered_on, verification_status, last_verified_at) VALUES
  ('5eed0000-0000-4000-8000-0000000004e1', '00000000-0000-0000-0000-0000000000c2', 'business', 'Demo Construction Co', NULL, 'Synthetic residential contractor in New Hampshire.', true, 'synthetic', '2026-11-01', 'verified', now()),
  ('5eed0000-0000-4000-8000-0000000004e2', '00000000-0000-0000-0000-0000000000c2', 'expert', 'Alex Example', 'Owner and lead estimator', 'Synthetic person.', false, 'synthetic', '2026-11-01', 'verified', now()),
  ('5eed0000-0000-4000-8000-0000000004e3', '00000000-0000-0000-0000-0000000000c2', 'expert', 'Sam Sample', 'Roofing foreman', 'Synthetic person.', false, 'synthetic', '2026-11-15', 'needs_review', NULL)
ON CONFLICT DO NOTHING;

INSERT INTO public.authority_entity_profiles (client_id, entity_id, platform_name, profile_type, profile_url, sameas_eligibility, data_source, verification_status) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Facebook', 'social', 'https://social.invalid/demo-construction', 'eligible', 'synthetic', 'verified'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Better Business Bureau', 'directory', 'https://bbb.invalid/nh/demo-construction', 'eligible', 'synthetic', 'verified'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Houzz', 'review_site', 'https://houzz.invalid/pro/demo-construction', 'unknown', 'synthetic', 'needs_review'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'LinkedIn', 'professional', 'https://linkedin.invalid/in/alex-example', 'eligible', 'synthetic', 'verified')
ON CONFLICT DO NOTHING;

INSERT INTO public.authority_memberships (client_id, entity_id, organization, relationship_type, membership_status, data_source, verification_status) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Greater Concord Chamber (synthetic)', 'member', 'active', 'synthetic', 'verified'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'NH Home Builders Association (synthetic)', 'member', 'lapsed', 'synthetic', 'needs_review')
ON CONFLICT DO NOTHING;

INSERT INTO public.authority_credentials (client_id, entity_id, credential_name, credential_type, issuer, credential_status, issued_date, expiry_date, data_source, verification_status) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Certified Roofing Installer (synthetic)', 'certification', 'Example Shingle Co', 'active', '2025-03-01', '2027-03-01', 'synthetic', 'verified'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'Lead-Safe Renovator (synthetic)', 'licence', 'Example State Board', 'active', '2024-06-15', '2029-06-15', 'synthetic', 'self_reported'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Best of Concord 2025 (synthetic)', 'award', 'Example Gazette', 'active', '2025-10-01', NULL, 'synthetic', 'needs_review')
ON CONFLICT DO NOTHING;

INSERT INTO public.business_citations (client_id, entity_id, directory_platform, listing_url, listing_status, nap_status, listed_business_name, listed_phone, data_source, verification_status, record_key) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Yelp (synthetic)', 'https://yelp.invalid/biz/demo-construction', 'claimed', 'consistent', 'Demo Construction Co', '603-555-0100', 'synthetic', 'verified', 'zz-cit-yelp-demo'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Angi (synthetic)', 'https://angi.invalid/demo-construction', 'unclaimed', 'inconsistent', 'Demo Construction Company LLC', '603-555-0199', 'synthetic', 'needs_review', 'zz-cit-angi-demo'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'Yellow Pages (synthetic)', NULL, 'missing', 'unknown', NULL, NULL, 'synthetic', 'not_found', 'zz-cit-yp-demo')
ON CONFLICT DO NOTHING;

INSERT INTO public.maps_listings (id, client_id, is_client, google_place_id, listed_business_name, listed_address, maps_category, maps_claimed, data_source, verification_status, record_key) VALUES
  ('5eed0000-0000-4000-8000-0000000004f1', '00000000-0000-0000-0000-0000000000c2', true,  'zz-place-demo-0001', 'Demo Construction Co', '1 Example St, Concord, NH', 'General contractor', true, 'synthetic', 'verified', 'zz-maps-demo-0001'),
  ('5eed0000-0000-4000-8000-0000000004f2', '00000000-0000-0000-0000-0000000000c2', false, 'zz-place-rival-0002', 'Granite Peak Roofing (synthetic)', '9 Sample Ave, Manchester, NH', 'Roofing contractor', NULL, 'synthetic', 'provider_reported', 'zz-maps-rival-0002')
ON CONFLICT DO NOTHING;
INSERT INTO public.maps_listing_observations (client_id, listing_id, snapshot_date, maps_query, search_center, maps_position, rating, review_count, data_source) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004f1', '2026-12-08', 'roofing contractor', 'Concord, NH', 4, 4.7, 38, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004f2', '2026-12-08', 'roofing contractor', 'Concord, NH', 2, 4.8, 112, 'synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.media_features (client_id, entity_id, publication, feature_url, coverage_type, mentioned_entity, published_date, data_source, verification_status) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'Example Gazette (synthetic)', 'https://gazette.invalid/2026/storm-season-roof-checks', 'interview', 'Alex Example', '2026-09-14', 'synthetic', 'verified'),
  ('00000000-0000-0000-0000-0000000000c2', NULL, 'NH Home Blog (synthetic)', 'https://nh-home-blog.invalid/best-remodelers', 'mention', 'Demo Construction Co', '2026-10-02', 'synthetic', 'needs_review')
ON CONFLICT DO NOTHING;

INSERT INTO public.authority_projects (id, client_id, project_code, title, project_summary, project_location, completion_date, publication_permission, case_study_page_id, data_source, verification_status) VALUES
  ('5eed0000-0000-4000-8000-000000000501', '00000000-0000-0000-0000-0000000000c2', 'DC-2026-014', 'Full roof replacement, colonial home', 'Synthetic: tear-off and architectural shingles.', 'Manchester, NH', '2026-08-20', 'granted', NULL, 'synthetic', 'verified'),
  ('5eed0000-0000-4000-8000-000000000502', '00000000-0000-0000-0000-0000000000c2', 'DC-2026-021', 'Kitchen remodel with island', 'Synthetic: full gut and rebuild.', 'Concord, NH', '2026-10-05', 'unknown', NULL, 'synthetic', 'needs_review')
ON CONFLICT DO NOTHING;
INSERT INTO public.authority_project_services (client_id, project_id, service_id) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000501', '5eed0000-0000-4000-8000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000502', '5eed0000-0000-4000-8000-0000000000b2')
ON CONFLICT DO NOTHING;
INSERT INTO public.authority_project_service_areas (client_id, project_id, service_area_id) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000501', '5eed0000-0000-4000-8000-0000000000c2'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000502', '5eed0000-0000-4000-8000-0000000000c1')
ON CONFLICT DO NOTHING;

INSERT INTO public.authority_reviews (client_id, platform, platform_review_id, maps_listing_id, reviewer, rating, review_text, published_date, response_status, data_source) VALUES
  ('00000000-0000-0000-0000-0000000000c2', 'google', 'zz-rev-0001', '5eed0000-0000-4000-8000-0000000004f1', 'J. Example', 5.0, 'Synthetic review: crew was on time and the roof looks great.', '2026-11-20', 'responded', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', 'google', 'zz-rev-0002', '5eed0000-0000-4000-8000-0000000004f1', 'P. Sample', 4.0, 'Synthetic review: good work, scheduling took a while.', '2026-11-28', 'not_responded', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', 'google', 'zz-rev-0003', '5eed0000-0000-4000-8000-0000000004f1', 'R. Placeholder', 2.0, 'Synthetic review: cleanup could have been better.', '2026-12-03', 'not_responded', 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', 'houzz',  'zz-rev-0004', NULL, 'K. Demo', 5.0, 'Synthetic review: love the new kitchen.', '2026-10-18', 'unknown', 'synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.backlinks (id, client_id, linking_url, destination_url, referring_domain, anchor_text, link_type, link_quality, target_page_id, first_seen_on, last_seen_on, review_flag, data_source) VALUES
  ('5eed0000-0000-4000-8000-000000000511', '00000000-0000-0000-0000-0000000000c2', 'https://gazette.invalid/2026/storm-season-roof-checks', 'https://demo-construction.invalid/roof-replacement', 'gazette.invalid', 'Demo Construction', 'follow', 'high', '5eed0000-0000-4000-8000-0000000000a2', '2026-09-15', '2026-12-08', 'keep', 'synthetic'),
  ('5eed0000-0000-4000-8000-000000000512', '00000000-0000-0000-0000-0000000000c2', 'https://concord-chamber.invalid/members/contractors', 'https://demo-construction.invalid/', 'concord-chamber.invalid', 'Demo Construction Co', 'follow', 'medium', '5eed0000-0000-4000-8000-0000000000a1', '2026-06-01', '2026-12-08', NULL, 'synthetic'),
  ('5eed0000-0000-4000-8000-000000000513', '00000000-0000-0000-0000-0000000000c2', 'https://cheap-links.invalid/page-77', 'https://demo-construction.invalid/', 'cheap-links.invalid', 'best roofing cheap', 'nofollow', 'toxic', '5eed0000-0000-4000-8000-0000000000a1', '2026-11-02', '2026-12-08', 'disavow_candidate', 'synthetic')
ON CONFLICT DO NOTHING;
INSERT INTO public.backlink_observations (client_id, backlink_id, snapshot_date, link_status, provider_domain_rank, provider_spam_score, source_http_status, target_http_status, data_source) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000511', '2026-12-08', 'live', 412, 2, 200, 200, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000512', '2026-12-08', 'live', 233, 1, 200, 200, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000513', '2026-12-08', 'live', 12, 78, 200, 200, 'synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.authority_baselines (client_id, reporting_month, metric_name, platform, measurement_scope, metric_value, data_source) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '2026-11-01', 'referring_domains', 'synthetic', 'whole site', 21, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '2026-12-01', 'referring_domains', 'synthetic', 'whole site', 24, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '2026-11-01', 'google_review_count', 'google', 'primary listing', 35, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '2026-12-01', 'google_review_count', 'google', 'primary listing', 38, 'synthetic'),
  ('00000000-0000-0000-0000-0000000000c2', '2026-12-01', 'google_average_rating', 'google', 'primary listing', 4.7, 'synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.authority_opportunities (id, client_id, entity_id, opportunity_type, title, organization, opportunity_target, opportunity_rationale, opportunity_stage, opportunity_deadline, data_source, first_discovered_on, record_key) VALUES
  ('5eed0000-0000-4000-8000-000000000521', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'membership', 'Rejoin the NH Home Builders Association', 'NH Home Builders Association (synthetic)', 'https://nhhba.invalid/join', 'Synthetic: membership lapsed; member directory links to members.', 'proposed', '2027-01-31', 'synthetic', '2026-12-02', 'zz-opp-nhhba-rejoin'),
  ('5eed0000-0000-4000-8000-000000000522', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'media_feature', 'Pitch winter roof safety piece', 'Example Gazette (synthetic)', 'https://gazette.invalid/contact', 'Synthetic: the outlet interviewed the owner before.', 'approved', NULL, 'synthetic', '2026-12-03', 'zz-opp-gazette-winter'),
  ('5eed0000-0000-4000-8000-000000000523', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e1', 'citation', 'Claim the Angi listing and fix the phone number', 'Angi (synthetic)', 'https://angi.invalid/demo-construction', 'Synthetic: listing is unclaimed and shows a different phone number.', 'in_progress', NULL, 'synthetic', '2026-12-04', 'zz-opp-angi-claim'),
  ('5eed0000-0000-4000-8000-000000000524', '00000000-0000-0000-0000-0000000000c2', NULL, 'backlink', 'Supplier partner page link', 'Example Shingle Co', 'https://example-shingle.invalid/installers', 'Synthetic: certified installers are listed with a link.', 'won', NULL, 'synthetic', '2026-10-10', 'zz-opp-shingle-installers')
ON CONFLICT DO NOTHING;
INSERT INTO public.authority_opportunity_services (client_id, opportunity_id, service_id) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000522', '5eed0000-0000-4000-8000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000524', '5eed0000-0000-4000-8000-0000000000b1')
ON CONFLICT DO NOTHING;

-- ---- Website Management ---------------------------------------------------
INSERT INTO public.marketing_tools (id, client_id, name, category, url, owner, tool_account_id, tool_access_status, website_execution_platform, last_verified_at) VALUES
  ('5eed0000-0000-4000-8000-000000000531', '00000000-0000-0000-0000-0000000000c2', 'Duda (synthetic)', 'website', 'https://duda.invalid', 'Spearlance', 'zz-site-0001', 'active', 'duda', now()),
  ('5eed0000-0000-4000-8000-000000000532', '00000000-0000-0000-0000-0000000000c2', 'Example Registrar (synthetic)', 'domain', 'https://registrar.invalid', 'Client', 'zz-acct-7781', 'pending', NULL, NULL)
ON CONFLICT DO NOTHING;

INSERT INTO public.client_domains (id, client_id, domain, is_primary, domain_registrar, dns_provider, hosting_provider, domain_nameservers, domain_auto_renewal, expiry_date, data_source, verification_status) VALUES
  ('5eed0000-0000-4000-8000-000000000541', '00000000-0000-0000-0000-0000000000c2', 'demo-construction.invalid', true, 'Example Registrar', 'Example DNS', 'Duda', ARRAY['ns1.example-dns.invalid', 'ns2.example-dns.invalid'], 'on', '2027-01-02', 'synthetic', 'verified'),
  ('5eed0000-0000-4000-8000-000000000542', '00000000-0000-0000-0000-0000000000c2', 'democonstructionnh.invalid', false, 'Example Registrar', NULL, NULL, NULL, 'unknown', NULL, 'synthetic', 'needs_review')
ON CONFLICT DO NOTHING;
INSERT INTO public.client_domain_accounts (client_id, domain_id, tool_id, account_role) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000541', '5eed0000-0000-4000-8000-000000000532', 'registrar'),
  ('00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-000000000541', '5eed0000-0000-4000-8000-000000000531', 'hosting')
ON CONFLICT DO NOTHING;

INSERT INTO public.client_contacts (client_id, full_name, client_contact_role, client_contact_email, phone, approval_authority, is_primary) VALUES
  ('00000000-0000-0000-0000-0000000000c2', 'Alex Example', 'Owner', 'alex@demo-construction.invalid', '603-555-0100', 'all', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Jordan Placeholder', 'Office manager', 'office@demo-construction.invalid', '603-555-0101', 'content', false)
ON CONFLICT DO NOTHING;

-- Fourteen days of health log. The existing monitor measures reachability, TLS
-- and domain expiry only, so the other checks stay unknown on most days.
INSERT INTO public.website_health_checks (client_id, site_url, check_date, domain_id, reachability, tls, domain_expiry,
  https_redirect, robots_txt, sitemap, homepage_content, indexability, http_status, response_time_ms, tls_expires_on, domain_expires_on, findings, collector)
SELECT '00000000-0000-0000-0000-0000000000c2', 'https://demo-construction.invalid/', d::date, '5eed0000-0000-4000-8000-000000000541',
  CASE WHEN d::date = DATE '2026-12-04' THEN 'fail' WHEN d::date = DATE '2026-12-07' THEN 'warn' ELSE 'pass' END,
  CASE WHEN d::date >= DATE '2026-12-06' THEN 'warn' ELSE 'pass' END,
  CASE WHEN d::date >= DATE '2026-12-04' THEN 'warn' ELSE 'pass' END,
  CASE WHEN d::date = DATE '2026-12-09' THEN 'pass' ELSE 'unknown' END,
  CASE WHEN d::date = DATE '2026-12-09' THEN 'pass' ELSE 'unknown' END,
  CASE WHEN d::date = DATE '2026-12-09' THEN 'warn' ELSE 'unknown' END,
  'unknown', 'unknown',
  CASE WHEN d::date = DATE '2026-12-04' THEN 503 ELSE 200 END,
  CASE WHEN d::date = DATE '2026-12-07' THEN 6200 ELSE 380 + (extract(day from d)::int * 7) END,
  DATE '2026-12-19', DATE '2027-01-02',
  (CASE WHEN d::date = DATE '2026-12-04' THEN '[{"check":"reachability","result":"fail","detail":"The homepage returned HTTP 503."}]'
        WHEN d::date = DATE '2026-12-07' THEN '[{"check":"reachability","result":"warn","detail":"The homepage answered in 6200 ms."}]'
        WHEN d::date = DATE '2026-12-09' THEN '[{"check":"sitemap","result":"warn","detail":"No sitemap was found."},{"check":"tls","result":"warn","detail":"The TLS certificate expires on 2026-12-19 (10 days)."}]'
        WHEN d::date >= DATE '2026-12-06' THEN '[{"check":"tls","result":"warn","detail":"The TLS certificate expires on 2026-12-19."}]'
        ELSE '[]' END)::jsonb,
  'duda-daily-monitor'
FROM generate_series(DATE '2026-11-27', DATE '2026-12-10', interval '1 day') AS d
ON CONFLICT DO NOTHING;

COMMIT;
