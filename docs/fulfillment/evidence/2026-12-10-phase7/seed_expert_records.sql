-- Phase 7 (Step 2: expert records) synthetic seed for Dev ONLY (project zlljsdaxsggkasvympku).
-- Expert records for Demo Construction Co (00000000-0000-0000-0000-0000000000c2), a made-up
-- client in Concord NH, for its two existing synthetic experts (Alex Example and Sam Sample,
-- from the Phase 4 authority seed). Every bio, credential, address (.invalid), permission and
-- date below is invented by this script. Nothing here came from a real person, a provider or
-- an outside service, and nothing was sent anywhere.
-- Dates are relative to the day the seed is run, so the "expired" permission stays expired.
-- Safe to re-run: fixed ids and ON CONFLICT DO NOTHING (rows already present are left alone).
-- Never run against production. The seed writes rows directly, as the database owner, and
-- skips the typed functions (they need a signed-in caller). The rows satisfy the same checks.

BEGIN;

DO $$ BEGIN
  IF (SELECT count(*) FROM public.fulfillment_modules) <> 7
     OR NOT EXISTS (SELECT 1 FROM public.clients WHERE id = '00000000-0000-0000-0000-0000000000c2' AND name = 'Demo Construction Co')
     OR to_regclass('public.authority_expert_details') IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.authority_entities WHERE id = '5eed0000-0000-4000-8000-0000000004e2' AND name = 'Alex Example')
     OR NOT EXISTS (SELECT 1 FROM public.authority_entities WHERE id = '5eed0000-0000-4000-8000-0000000004e3' AND name = 'Sam Sample') THEN
    RAISE EXCEPTION 'This does not look like the Dev database with migration 20261213100000 and the Phase 4 seed. Nothing was written.';
  END IF;
END $$;

-- ---- Module switch (authority is already active for the demo client) -------------------------
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state, notes) VALUES
  ('00000000-0000-0000-0000-0000000000c2', 'authority', 'active', 'Switched on by the Phase 4 synthetic seed.')
ON CONFLICT (client_id, module_key) DO UPDATE SET state = 'active'
  WHERE public.client_fulfillment_modules.state <> 'active';

-- ---- Expert details --------------------------------------------------------------------------
INSERT INTO public.authority_expert_details (id, client_id, entity_id, onboarding_stage, short_bio, long_bio, headshot_url,
  client_contact_id, preferred_topics, availability_notes, data_source, record_key, verification_status, last_verified_at) VALUES
  ('5eed0000-0000-4000-8000-0000000007d1', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'ready',
   'Alex Example is a licensed master roofer who has replaced roofs across Concord NH for 18 years (synthetic).',
   'Alex Example (synthetic) started on a roofing crew at 19 and now leads roof replacement for Demo Construction Co. Alex holds a state roofing licence and a manufacturer installer certification, and has been quoted in the local paper on storm-season roof checks. This long biography is invented for the demo.',
   'https://photos.example.invalid/demo/alex-example.jpg',
   (SELECT id FROM public.client_contacts WHERE client_id = '00000000-0000-0000-0000-0000000000c2' AND full_name = 'Alex Example' LIMIT 1),
   ARRAY['Roof replacement', 'Storm damage', 'Roof inspections'], 'Weekday mornings. Prefers a call over email.',
   'synthetic', 'seed-expert-details-alex', 'verified', now() - interval '20 days'),
  ('5eed0000-0000-4000-8000-0000000007d2', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e3', 'interview_scheduled',
   'Sam Sample (synthetic) leads kitchen and deck projects and has run crews for 11 years.',
   NULL, NULL, NULL,
   ARRAY['Kitchen remodeling', 'Deck building'], 'Interview booked for next week. Afternoons only.',
   'synthetic', 'seed-expert-details-sam', 'needs_review', NULL)
ON CONFLICT DO NOTHING;

-- ---- Services each expert speaks to ----------------------------------------------------------------------
INSERT INTO public.authority_expert_services (client_id, entity_id, service_id)
SELECT '00000000-0000-0000-0000-0000000000c2', e.entity_id, s.id
  FROM (VALUES ('5eed0000-0000-4000-8000-0000000004e2'::uuid, 'Roof Replacement'),
               ('5eed0000-0000-4000-8000-0000000004e2'::uuid, 'Home Additions'),
               ('5eed0000-0000-4000-8000-0000000004e3'::uuid, 'Kitchen Remodeling'),
               ('5eed0000-0000-4000-8000-0000000004e3'::uuid, 'Deck Building')) AS e (entity_id, service_name)
  JOIN public.services s ON s.client_id = '00000000-0000-0000-0000-0000000000c2' AND s.name = e.service_name
ON CONFLICT DO NOTHING;

-- ---- Permissions: active, expiring, expired, revoked, and an off-limits topic ------------------------------
INSERT INTO public.expert_permissions (id, client_id, entity_id, permission_type, scope_note, status, granted_on, expires_on,
  evidence_type, evidence_url, record_key, revoked_at, revoked_reason) VALUES
  ('5eed0000-0000-4000-8000-0000000008a1', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'name_and_likeness',
   'Name and photo on the website and in published articles.', 'granted', CURRENT_DATE - 60, NULL,
   'signed_form', 'https://forms.example.invalid/demo/alex-likeness-signed', 'seed-perm-alex-likeness', NULL, NULL),
  ('5eed0000-0000-4000-8000-0000000008a2', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'quote_without_per_pitch_approval',
   'May be quoted on roofing topics without approving each pitch. Expires at the end of the year.', 'granted', CURRENT_DATE - 45, CURRENT_DATE + 25,
   'email', NULL, 'seed-perm-alex-quote', NULL, NULL),
  ('5eed0000-0000-4000-8000-0000000008a3', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'headshot_use',
   'The 2025 headshot only.', 'granted', CURRENT_DATE - 400, CURRENT_DATE - 35,
   'email', NULL, 'seed-perm-alex-headshot', NULL, NULL),
  ('5eed0000-0000-4000-8000-0000000008a4', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2', 'ghostwritten_byline',
   'Bylined articles written with the expert and reviewed by them.', 'revoked', CURRENT_DATE - 90, NULL,
   'recorded_statement', NULL, 'seed-perm-alex-byline', now() - interval '10 days', 'Asked to approve each article first (synthetic).'),
  ('5eed0000-0000-4000-8000-0000000008a5', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e3', 'topics_off_limits',
   'Does not want to comment on pricing or on named competitors.', 'granted', CURRENT_DATE - 5, NULL,
   'recorded_statement', NULL, 'seed-perm-sam-offlimits', NULL, NULL)
ON CONFLICT DO NOTHING;

-- ---- Credentials with evidence ----------------------------------------------------------------------------------
INSERT INTO public.authority_credentials (id, client_id, entity_id, credential_name, credential_type, issuer, credential_id,
  credential_status, issued_date, expiry_date, evidence_url, data_source, first_discovered_on, verification_status, record_key) VALUES
  ('5eed0000-0000-4000-8000-0000000009c1', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2',
   'Master Roofer Licence (synthetic)', 'licence', 'Example State Roofing Board', 'ESRB-0001-DEMO', 'active', DATE '2012-04-01', DATE '2028-03-31',
   'https://licence-lookup.example.invalid/esrb/ESRB-0001-DEMO', 'synthetic', CURRENT_DATE - 30, 'verified', 'seed-cred-alex-licence'),
  ('5eed0000-0000-4000-8000-0000000009c2', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2',
   'Storm Damage Assessor (synthetic)', 'certification', 'Example Insurance Institute', 'EII-77-DEMO', 'expired', DATE '2021-09-15', DATE '2026-09-14',
   'https://certs.example.invalid/eii/EII-77-DEMO', 'synthetic', CURRENT_DATE - 30, 'needs_review', 'seed-cred-alex-assessor'),
  ('5eed0000-0000-4000-8000-0000000009c3', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e3',
   'Certified Deck Builder (synthetic)', 'certification', 'Example Deck Council', 'EDC-5521-DEMO', 'active', DATE '2019-06-01', NULL,
   'https://decks.example.invalid/council/EDC-5521-DEMO', 'synthetic', CURRENT_DATE - 30, 'self_reported', 'seed-cred-sam-deck'),
  ('5eed0000-0000-4000-8000-0000000009c4', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e3',
   'Kitchen Remodeler of the Year 2024 (synthetic)', 'award', 'Example Remodelers Network', NULL, 'active', DATE '2024-11-01', NULL,
   NULL, 'synthetic', CURRENT_DATE - 30, 'needs_review', 'seed-cred-sam-award')
ON CONFLICT DO NOTHING;

-- ---- A membership, an official bio profile and earned coverage (the widened lists) ------------------------
INSERT INTO public.authority_memberships (id, client_id, entity_id, organization, relationship_type, membership_status,
  data_source, first_discovered_on, verification_status, record_key) VALUES
  ('5eed0000-0000-4000-8000-0000000009d1', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2',
   'Concord Roofing Contractors Guild (synthetic)', 'board', 'active', 'synthetic', CURRENT_DATE - 30, 'needs_review', 'seed-mem-alex-guild')
ON CONFLICT DO NOTHING;

INSERT INTO public.authority_entity_profiles (id, client_id, entity_id, platform_name, profile_type, profile_url, sameas_eligibility,
  data_source, first_discovered_on, verification_status, record_key) VALUES
  ('5eed0000-0000-4000-8000-0000000009e1', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2',
   'Concord Home Trades directory', 'official_bio', 'https://trades.example.invalid/people/alex-example', 'eligible',
   'synthetic', CURRENT_DATE - 30, 'needs_review', 'seed-profile-alex-officialbio'),
  ('5eed0000-0000-4000-8000-0000000009e2', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e3',
   'Local Experts Network', 'expert_platform', 'https://experts.example.invalid/sam-sample', 'unknown',
   'synthetic', CURRENT_DATE - 30, 'needs_review', 'seed-profile-sam-platform')
ON CONFLICT DO NOTHING;

INSERT INTO public.media_features (id, client_id, entity_id, publication, feature_url, coverage_type, mentioned_entity, published_date,
  data_source, first_discovered_on, verification_status, record_key) VALUES
  ('5eed0000-0000-4000-8000-0000000009f1', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e2',
   'Concord Daily Example (synthetic)', 'https://daily.example.invalid/2026/11/how-to-check-your-roof-after-a-storm', 'expert_quote',
   'Alex Example, Demo Construction Co', CURRENT_DATE - 25, 'synthetic', CURRENT_DATE - 25, 'needs_review', 'seed-media-alex-quote'),
  ('5eed0000-0000-4000-8000-0000000009f2', '00000000-0000-0000-0000-0000000000c2', '5eed0000-0000-4000-8000-0000000004e3',
   'NH Builders Review (synthetic)', 'https://builders-review.example.invalid/2026/decks-that-last', 'earned_editorial',
   'Sam Sample, Demo Construction Co', CURRENT_DATE - 50, 'synthetic', CURRENT_DATE - 50, 'needs_review', 'seed-media-sam-editorial')
ON CONFLICT DO NOTHING;

INSERT INTO public.media_feature_services (client_id, media_feature_id, service_id)
SELECT '00000000-0000-0000-0000-0000000000c2', m.id, s.id
  FROM (VALUES ('5eed0000-0000-4000-8000-0000000009f1'::uuid, 'Roof Replacement'),
               ('5eed0000-0000-4000-8000-0000000009f2'::uuid, 'Deck Building')) AS m (id, service_name)
  JOIN public.services s ON s.client_id = '00000000-0000-0000-0000-0000000000c2' AND s.name = m.service_name
ON CONFLICT DO NOTHING;

COMMIT;
