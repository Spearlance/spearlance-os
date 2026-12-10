-- Dev-only seed for Fulfillment Phase 1 (project zlljsdaxsggkasvympku).
-- Synthetic clients only. Idempotent. Never run against production: the
-- guard below stops unless all three synthetic Dev clients exist by ID and name.

DO $$
BEGIN
  IF (SELECT count(*) FROM public.clients
       WHERE (id, name) IN (
         ('00000000-0000-0000-0000-0000000000c1'::uuid, 'ABC Company'),
         ('00000000-0000-0000-0000-0000000000c2'::uuid, 'Demo Construction Co'),
         ('00000000-0000-0000-0000-0000000000c3'::uuid, 'Sunshine Dental'))) <> 3 THEN
    RAISE EXCEPTION 'Synthetic Dev clients not found: refusing to seed';
  END IF;
END $$;

UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment';

-- Demo Construction Co: website + SEO + AEO active, authority paused.
-- Sunshine Dental:      AI Visibility alone (standalone case), Google Ads prepared but not offered yet.
-- ABC Company:          nothing (unconfigured case).
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
  ('00000000-0000-0000-0000-0000000000c2', 'website',       'active'),
  ('00000000-0000-0000-0000-0000000000c2', 'seo',           'active'),
  ('00000000-0000-0000-0000-0000000000c2', 'aeo',           'active'),
  ('00000000-0000-0000-0000-0000000000c2', 'authority',     'paused'),
  ('00000000-0000-0000-0000-0000000000c3', 'ai_visibility', 'active'),
  ('00000000-0000-0000-0000-0000000000c3', 'google_ads',    'configured')
ON CONFLICT (client_id, module_key) DO NOTHING;
