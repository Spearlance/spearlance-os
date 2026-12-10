-- Synthetic Phase 2 data for Dev only. Invented content for the synthetic
-- clients Demo Construction Co (c2, AEO active) and Sunshine Dental (c3, AEO
-- not granted). Never run against production. Safe to re-run.
-- Remove with: delete from the tables below where id / client rows start 5eed0000-.

-- Pages -----------------------------------------------------------------------
INSERT INTO public.website_pages (id, client_id, page_path, page_title, url, h1, page_type, content_status, index_status, http_status, word_count, is_indexable, data_source, verification_status, first_discovered_on, last_verified_at) VALUES
 ('5eed0000-0000-4000-8000-0000000000a1','00000000-0000-0000-0000-0000000000c2','/','Demo Construction Co | Builders in Concord NH','https://demo-construction.invalid/','Construction Company in Concord NH','home','published','indexed',200,900,true,'synthetic','verified','2026-11-01',now()),
 ('5eed0000-0000-4000-8000-0000000000a2','00000000-0000-0000-0000-0000000000c2','/roof-replacement','Roof Replacement in Concord NH','https://demo-construction.invalid/roof-replacement','Roof Replacement in Concord NH','service','published','indexed',200,1850,true,'synthetic','verified','2026-11-01',now()),
 ('5eed0000-0000-4000-8000-0000000000a3','00000000-0000-0000-0000-0000000000c2','/kitchen-remodeling','Kitchen Remodeling in Concord NH','https://demo-construction.invalid/kitchen-remodeling','Kitchen Remodeling in Concord NH','service','published','indexed',200,1600,true,'synthetic','verified','2026-11-01',now()),
 ('5eed0000-0000-4000-8000-0000000000a4','00000000-0000-0000-0000-0000000000c2','/home-additions','Home Additions in Concord NH','https://demo-construction.invalid/home-additions','Home Additions in Concord NH','service','published','not_indexed',200,700,true,'synthetic','needs_review','2026-11-01',now()),
 ('5eed0000-0000-4000-8000-0000000000a5','00000000-0000-0000-0000-0000000000c2','/roof-replacement/manchester-nh','Roof Replacement in Manchester NH','https://demo-construction.invalid/roof-replacement/manchester-nh','Roof Replacement in Manchester NH','city','published','indexed',200,1300,true,'synthetic','verified','2026-11-05',now()),
 ('5eed0000-0000-4000-8000-0000000000a6','00000000-0000-0000-0000-0000000000c2','/blog/roof-replacement-cost-guide','Roof Replacement Cost Guide','https://demo-construction.invalid/blog/roof-replacement-cost-guide','Roof Replacement Cost in New Hampshire','blog','published','indexed',200,2100,true,'synthetic','verified','2026-11-10',now()),
 ('5eed0000-0000-4000-8000-0000000000a7','00000000-0000-0000-0000-0000000000c2','/faq','Frequently Asked Questions','https://demo-construction.invalid/faq','Construction FAQ','faq','published','indexed',200,1100,true,'synthetic','verified','2026-11-01',now()),
 ('5eed0000-0000-4000-8000-0000000000a8','00000000-0000-0000-0000-0000000000c2','/financing','Financing Options','https://demo-construction.invalid/financing','Financing for Home Projects','support','draft','unknown',NULL,NULL,true,'synthetic','inferred','2026-11-20',NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.website_page_aliases (client_id, page_id, alias_url, reason, data_source) VALUES
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a2','https://demo-construction.invalid/roofing','redirect','synthetic')
ON CONFLICT (client_id, alias_url) DO NOTHING;

-- Services and markets ----------------------------------------------------------
INSERT INTO public.services (id, client_id, name, description, slug, status, target_page_id, data_source, verification_status) VALUES
 ('5eed0000-0000-4000-8000-0000000000b1','00000000-0000-0000-0000-0000000000c2','Roof Replacement','Full tear-off and replacement of residential roofs.','roof-replacement','active','5eed0000-0000-4000-8000-0000000000a2','synthetic','verified'),
 ('5eed0000-0000-4000-8000-0000000000b2','00000000-0000-0000-0000-0000000000c2','Kitchen Remodeling','Design and build of kitchen renovations.','kitchen-remodeling','active','5eed0000-0000-4000-8000-0000000000a3','synthetic','verified'),
 ('5eed0000-0000-4000-8000-0000000000b3','00000000-0000-0000-0000-0000000000c2','Home Additions','Room additions and second storeys.','home-additions','active','5eed0000-0000-4000-8000-0000000000a4','synthetic','self_reported'),
 ('5eed0000-0000-4000-8000-0000000000b4','00000000-0000-0000-0000-0000000000c2','Deck Building','Custom decks and porches.','deck-building','active',NULL,'synthetic','self_reported')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.service_areas (id, client_id, name, market_type, region, city, data_source, verification_status) VALUES
 ('5eed0000-0000-4000-8000-0000000000c1','00000000-0000-0000-0000-0000000000c2','Concord','city','NH','Concord','synthetic','verified'),
 ('5eed0000-0000-4000-8000-0000000000c2','00000000-0000-0000-0000-0000000000c2','Manchester','city','NH','Manchester','synthetic','verified'),
 ('5eed0000-0000-4000-8000-0000000000c3','00000000-0000-0000-0000-0000000000c2','Merrimack County','county','NH',NULL,'synthetic','self_reported')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.website_page_services (client_id, page_id, service_id, relation_state, data_source) VALUES
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a2','5eed0000-0000-4000-8000-0000000000b1','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a5','5eed0000-0000-4000-8000-0000000000b1','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a6','5eed0000-0000-4000-8000-0000000000b1','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a3','5eed0000-0000-4000-8000-0000000000b2','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a4','5eed0000-0000-4000-8000-0000000000b3','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a7','5eed0000-0000-4000-8000-0000000000b2','proposed','synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.website_page_service_areas (client_id, page_id, service_area_id, relation_state, data_source) VALUES
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a2','5eed0000-0000-4000-8000-0000000000c1','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a3','5eed0000-0000-4000-8000-0000000000c1','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000a5','5eed0000-0000-4000-8000-0000000000c2','verified','synthetic')
ON CONFLICT DO NOTHING;

-- Buyer questions ---------------------------------------------------------------
INSERT INTO public.buyer_questions (id, client_id, question_text, stage_key, client_stage_text, intent, topic, priority, data_source, verification_status, first_discovered_on) VALUES
 ('5eed0000-0000-4000-8000-0000000000d1','00000000-0000-0000-0000-0000000000c2','How do I know if my roof needs to be replaced?','problem_awareness','Noticing a problem','informational','Roofing','high','synthetic','verified','2026-11-02'),
 ('5eed0000-0000-4000-8000-0000000000d2','00000000-0000-0000-0000-0000000000c2','How long does an asphalt shingle roof last in New Hampshire?','problem_awareness','Noticing a problem','informational','Roofing','medium','synthetic','verified','2026-11-02'),
 ('5eed0000-0000-4000-8000-0000000000d3','00000000-0000-0000-0000-0000000000c2','Is my kitchen layout worth changing or should I just replace cabinets?','problem_awareness',NULL,'informational','Kitchen','medium','synthetic','inferred','2026-11-03'),
 ('5eed0000-0000-4000-8000-0000000000d4','00000000-0000-0000-0000-0000000000c2','What are the options for replacing a roof?','solution_discovery','Exploring options','informational','Roofing','medium','synthetic','verified','2026-11-02'),
 ('5eed0000-0000-4000-8000-0000000000d5','00000000-0000-0000-0000-0000000000c2','Is a metal roof better than shingles?','solution_discovery','Exploring options','commercial','Roofing','medium','synthetic','verified','2026-11-04'),
 ('5eed0000-0000-4000-8000-0000000000d6','00000000-0000-0000-0000-0000000000c2','Should I build an addition or move to a bigger house?','solution_discovery',NULL,'informational','Additions','low','synthetic','inferred','2026-11-06'),
 ('5eed0000-0000-4000-8000-0000000000d7','00000000-0000-0000-0000-0000000000c2','Who are the best roofing contractors in Concord NH?','provider_comparison','Choosing a contractor','local','Roofing','high','synthetic','verified','2026-11-02'),
 ('5eed0000-0000-4000-8000-0000000000d8','00000000-0000-0000-0000-0000000000c2','What should I ask a contractor before hiring them?','provider_comparison','Choosing a contractor','commercial','General','high','synthetic','verified','2026-11-05'),
 ('5eed0000-0000-4000-8000-0000000000d9','00000000-0000-0000-0000-0000000000c2','Is Demo Construction licensed and insured in New Hampshire?','provider_comparison','Choosing a contractor','navigational','General','medium','synthetic','verified','2026-11-08'),
 ('5eed0000-0000-4000-8000-0000000000da','00000000-0000-0000-0000-0000000000c2','How much does a roof replacement cost in Concord NH?','purchase_decision','Ready to buy','commercial','Roofing','high','synthetic','verified','2026-11-02'),
 ('5eed0000-0000-4000-8000-0000000000db','00000000-0000-0000-0000-0000000000c2','Do you offer financing for a roof replacement?','purchase_decision','Ready to buy','transactional','Roofing','high','synthetic','verified','2026-11-09'),
 ('5eed0000-0000-4000-8000-0000000000dc','00000000-0000-0000-0000-0000000000c2','How long does a kitchen remodel take?','purchase_decision','Ready to buy','commercial','Kitchen','medium','synthetic','verified','2026-11-07'),
 ('5eed0000-0000-4000-8000-0000000000dd','00000000-0000-0000-0000-0000000000c2','What does the roof warranty cover?','post_purchase','After the job','informational','Roofing','medium','synthetic','verified','2026-11-10'),
 ('5eed0000-0000-4000-8000-0000000000de','00000000-0000-0000-0000-0000000000c2','How do I maintain my new roof?','post_purchase','After the job','informational','Roofing','low','synthetic','inferred','2026-11-12'),
 ('5eed0000-0000-4000-8000-0000000000df','00000000-0000-0000-0000-0000000000c2','Do I need a permit for a deck in Concord NH?',NULL,NULL,'local','Decks','medium','synthetic','needs_review','2026-11-15'),
 ('5eed0000-0000-4000-8000-0000000000e0','00000000-0000-0000-0000-0000000000c2','Can I stay in my house during a kitchen remodel?',NULL,'Planning',NULL,'Kitchen','low','synthetic','inferred','2026-11-18'),
 -- A question for another client. It must never appear for Demo Construction.
 ('5eed0000-0000-4000-8000-0000000000f1','00000000-0000-0000-0000-0000000000c3','How much do dental implants cost?','purchase_decision',NULL,'commercial','Implants','high','synthetic','verified','2026-11-02')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.buyer_question_evidence (id, client_id, question_id, evidence_type, original_wording, source_description, observed_on, data_source) VALUES
 ('5eed0000-0000-4000-8000-000000000101','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d1','heard','how do i know when its time for a new roof','Sales call notes (synthetic)','2026-11-02','synthetic'),
 ('5eed0000-0000-4000-8000-000000000102','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d1','searched','signs you need a new roof','Search query report (synthetic)','2026-11-20','synthetic'),
 ('5eed0000-0000-4000-8000-000000000103','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d2','searched','how long does a shingle roof last nh','Search query report (synthetic)','2026-11-20','synthetic'),
 ('5eed0000-0000-4000-8000-000000000104','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d3','inferred',NULL,'Competitor FAQ review (synthetic)','2026-11-03','synthetic'),
 ('5eed0000-0000-4000-8000-000000000105','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d4','searched','roof replacement options','Search query report (synthetic)','2026-11-20','synthetic'),
 ('5eed0000-0000-4000-8000-000000000106','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d5','heard','is metal worth it over shingles','Sales call notes (synthetic)','2026-11-04','synthetic'),
 ('5eed0000-0000-4000-8000-000000000107','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d6','inferred',NULL,'Team brainstorm (synthetic)','2026-11-06','synthetic'),
 ('5eed0000-0000-4000-8000-000000000108','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d7','searched','best roofers concord nh','Search query report (synthetic)','2026-11-20','synthetic'),
 ('5eed0000-0000-4000-8000-000000000109','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d8','heard','what should i be asking you guys','Sales call notes (synthetic)','2026-11-05','synthetic'),
 ('5eed0000-0000-4000-8000-00000000010a','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d9','heard','are you licensed and insured','Contact form (synthetic)','2026-11-08','synthetic'),
 ('5eed0000-0000-4000-8000-00000000010b','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000da','heard','ballpark price for a new roof','Sales call notes (synthetic)','2026-11-02','synthetic'),
 ('5eed0000-0000-4000-8000-00000000010c','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000da','searched','roof replacement cost concord nh','Search query report (synthetic)','2026-11-20','synthetic'),
 ('5eed0000-0000-4000-8000-00000000010d','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000db','heard','do you do payment plans','Sales call notes (synthetic)','2026-11-09','synthetic'),
 ('5eed0000-0000-4000-8000-00000000010e','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000dc','searched','how long does kitchen remodel take','Search query report (synthetic)','2026-11-20','synthetic'),
 ('5eed0000-0000-4000-8000-00000000010f','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000dd','heard','what does the warranty actually cover','Customer email (synthetic)','2026-11-10','synthetic'),
 ('5eed0000-0000-4000-8000-000000000110','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000de','inferred',NULL,'Team brainstorm (synthetic)','2026-11-12','synthetic'),
 ('5eed0000-0000-4000-8000-000000000111','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000df','searched','deck permit concord nh','Search query report (synthetic)','2026-11-20','synthetic')
ON CONFLICT (id) DO NOTHING;

-- Evaluations. d3, d6, de, df and e0 have none on purpose: coverage is unknown.
INSERT INTO public.buyer_question_evaluations (id, client_id, question_id, evaluated_at, coverage, answer_score, rationale, method, method_version) VALUES
 ('5eed0000-0000-4000-8000-000000000201','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d1','2026-11-25T15:00:00Z','adequate',3,'Roof replacement page lists the warning signs clearly.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-000000000202','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d2','2026-11-25T15:00:00Z','partial',2,'Cost guide mentions lifespan in passing; no direct answer.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-000000000203','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d4','2026-11-25T15:00:00Z','adequate',4,'Service page compares tear-off and overlay.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-000000000204','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d5','2026-11-25T15:00:00Z','unanswered',0,'No page on the site compares metal and shingles.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-000000000205','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d7','2026-11-25T15:00:00Z','partial',2,'Home page claims experience but gives no proof points.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-000000000206','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d8','2026-11-25T15:00:00Z','unanswered',0,'Checked every published page; nothing addresses this.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-000000000207','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d9','2026-11-25T15:00:00Z','needs_review',NULL,'FAQ says licensed; insurance statement could not be confirmed.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-000000000208','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000da','2026-11-10T15:00:00Z','unanswered',0,'No pricing content at the time.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-000000000209','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000da','2026-11-25T15:00:00Z','adequate',4,'Cost guide published; gives local price ranges.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-00000000020a','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000db','2026-11-25T15:00:00Z','unanswered',0,'Financing page is still a draft and not published.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-00000000020b','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000dc','2026-11-25T15:00:00Z','partial',1,'FAQ gives a vague range with no stages.','manual_review','synthetic-1'),
 ('5eed0000-0000-4000-8000-00000000020c','00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000dd','2026-11-25T15:00:00Z','partial',2,'FAQ names the warranty but not what it excludes.','manual_review','synthetic-1')
ON CONFLICT (id) DO NOTHING;

-- Question relations. The roof replacement page (a2) answers several questions,
-- belongs to one service and one market: the "one record, many views" case.
INSERT INTO public.buyer_question_pages (client_id, question_id, page_id, relation_type, relation_state, data_source) VALUES
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d1','5eed0000-0000-4000-8000-0000000000a2','answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d4','5eed0000-0000-4000-8000-0000000000a2','answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000da','5eed0000-0000-4000-8000-0000000000a2','partially_answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000da','5eed0000-0000-4000-8000-0000000000a6','answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d2','5eed0000-0000-4000-8000-0000000000a6','partially_answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d7','5eed0000-0000-4000-8000-0000000000a1','partially_answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d9','5eed0000-0000-4000-8000-0000000000a7','partially_answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000dc','5eed0000-0000-4000-8000-0000000000a7','partially_answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000dd','5eed0000-0000-4000-8000-0000000000a7','partially_answers','verified','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000db','5eed0000-0000-4000-8000-0000000000a8','candidate','proposed','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d5','5eed0000-0000-4000-8000-0000000000a2','candidate','proposed','synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.buyer_question_services (client_id, question_id, service_id, data_source)
SELECT '00000000-0000-0000-0000-0000000000c2', q.id, s.id, 'synthetic'
FROM public.buyer_questions q
JOIN public.services s ON s.client_id = q.client_id
 AND ((q.topic = 'Roofing' AND s.slug = 'roof-replacement') OR (q.topic = 'Kitchen' AND s.slug = 'kitchen-remodeling')
   OR (q.topic = 'Additions' AND s.slug = 'home-additions') OR (q.topic = 'Decks' AND s.slug = 'deck-building'))
WHERE q.client_id = '00000000-0000-0000-0000-0000000000c2' AND q.id::text LIKE '5eed0000-%'
ON CONFLICT DO NOTHING;

INSERT INTO public.buyer_question_service_areas (client_id, question_id, service_area_id, data_source) VALUES
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d7','5eed0000-0000-4000-8000-0000000000c1','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000da','5eed0000-0000-4000-8000-0000000000c1','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000df','5eed0000-0000-4000-8000-0000000000c1','synthetic'),
 ('00000000-0000-0000-0000-0000000000c2','5eed0000-0000-4000-8000-0000000000d2','5eed0000-0000-4000-8000-0000000000c3','synthetic')
ON CONFLICT DO NOTHING;
