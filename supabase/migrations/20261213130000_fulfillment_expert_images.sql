-- Fulfillment Phase 9: photos for the expert approvals page.
--
-- An expert can upload ONE main photo and up to 19 more through their private page. The files live in a
-- PRIVATE Storage bucket (expert-media) that nobody but the service role can touch: there is no policy on
-- storage.objects for anon or authenticated. The browser uploads straight to Storage with a one-time signed
-- URL that the Edge Function creates for exactly one server-chosen path; the Edge Function then looks at the
-- stored object (real size and first bytes) before the database activates the image. Pages and staff read
-- images through short-lived signed URLs, never through a public address.
--
-- What is added
--   * bucket expert-media (private, 10 MB, jpeg/png/webp only)
--   * table authority_expert_images (RLS: read under the Authority module; no write grant, writes only through
--     the SECURITY DEFINER functions below; audit trigger; agent edit guard; updated_at)
--   * portal functions (service_role only): begin / get path / confirm / update / remove
--   * people function fulfillment_remove_expert_image (admin or FMM; never agents)
--   * record type expert_image in ff_record_type_info / ff_record_type_for_table (supersets of the 20261213100000
--     definitions), so the staff verification control and history work for photos
--   * ff_portal_profile and fulfillment_expert_overview return the active images (supersets of 20261213110000)
--
-- Applied to Dev only. Production needs a separate approval.
-- Down: supabase/migrations/down/20261213130000_fulfillment_expert_images.down.sql
-- Test: supabase/migrations/tests/20261213130000_fulfillment_expert_images.test.sql

-- ---------------------------------------------------------------------------
-- 1. The private bucket
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('expert-media', 'expert-media', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760, allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
-- Deliberately NO policy on storage.objects for this bucket: only the service role (Edge Functions) can read or write it.

-- ---------------------------------------------------------------------------
-- 2. The table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.authority_expert_images (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id           uuid NOT NULL,
  storage_path        text NOT NULL,
  image_kind          text NOT NULL DEFAULT 'additional',
  caption             text,
  alt_text            text,
  mime_type           text NOT NULL,
  size_bytes          bigint NOT NULL,
  width               integer,
  height              integer,
  status              text NOT NULL DEFAULT 'pending',
  sort_order          integer NOT NULL DEFAULT 0,
  data_source         text,
  verification_status text NOT NULL DEFAULT 'needs_review',
  verified_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_verified_at    timestamptz,
  uploaded_by_kind    text NOT NULL DEFAULT 'expert',
  record_key          text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT authority_expert_images_tenant_key UNIQUE (client_id, id),
  CONSTRAINT authority_expert_images_path_key UNIQUE (storage_path),
  CONSTRAINT authority_expert_images_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT authority_expert_images_path_shape CHECK (storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'),
  CONSTRAINT authority_expert_images_kind CHECK (image_kind IN ('main', 'additional')),
  CONSTRAINT authority_expert_images_status CHECK (status IN ('pending', 'active', 'removed')),
  CONSTRAINT authority_expert_images_mime CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT authority_expert_images_size CHECK (size_bytes BETWEEN 1 AND 10485760),
  CONSTRAINT authority_expert_images_dims CHECK ((width IS NULL OR width BETWEEN 1 AND 20000) AND (height IS NULL OR height BETWEEN 1 AND 20000)),
  CONSTRAINT authority_expert_images_caption CHECK (caption IS NULL OR char_length(caption) <= 300),
  CONSTRAINT authority_expert_images_alt CHECK (alt_text IS NULL OR char_length(alt_text) <= 300),
  CONSTRAINT authority_expert_images_uploaded_by CHECK (uploaded_by_kind IN ('expert', 'admin', 'fmm', 'agent')),
  CONSTRAINT authority_expert_images_verification_status CHECK (verification_status IN
    ('verified', 'self_reported', 'provider_reported', 'inferred', 'needs_review', 'not_found', 'stale'))
);
-- At most ONE active main photo per expert. (The 20-photo cap is enforced in the functions.)
CREATE UNIQUE INDEX IF NOT EXISTS authority_expert_images_one_main
  ON public.authority_expert_images (client_id, entity_id) WHERE image_kind = 'main' AND status = 'active';
CREATE INDEX IF NOT EXISTS idx_authority_expert_images_entity ON public.authority_expert_images (client_id, entity_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS authority_expert_images_client_record_key
  ON public.authority_expert_images (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.authority_expert_images IS
  'Photos an expert uploaded through their approvals page (one main, the rest additional). Files are in the private bucket expert-media at storage_path (server-chosen: client/entity/uuid.ext). Verifiable; status pending (upload not confirmed), active, removed (soft delete).';
COMMENT ON COLUMN public.authority_expert_images.storage_path IS
  'Path inside the private bucket expert-media. Never shown to the expert or on a screen; staff and agents get short-lived signed URLs.';

DROP TRIGGER IF EXISTS authority_expert_images_expert_only ON public.authority_expert_images;
CREATE TRIGGER authority_expert_images_expert_only BEFORE INSERT OR UPDATE OF client_id, entity_id ON public.authority_expert_images
  FOR EACH ROW EXECUTE FUNCTION public.ff_require_expert_entity();
DROP TRIGGER IF EXISTS authority_expert_images_audit ON public.authority_expert_images;
CREATE TRIGGER authority_expert_images_audit AFTER INSERT OR UPDATE OR DELETE ON public.authority_expert_images
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();
DROP TRIGGER IF EXISTS update_authority_expert_images_updated_at ON public.authority_expert_images;
CREATE TRIGGER update_authority_expert_images_updated_at BEFORE UPDATE ON public.authority_expert_images
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS authority_expert_images_agent_edit_guard ON public.authority_expert_images;
CREATE TRIGGER authority_expert_images_agent_edit_guard BEFORE UPDATE ON public.authority_expert_images
  FOR EACH ROW EXECUTE FUNCTION public.ff_agent_edit_demotes_verified();

REVOKE ALL ON public.authority_expert_images FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.authority_expert_images TO authenticated;
ALTER TABLE public.authority_expert_images ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authority staff can read" ON public.authority_expert_images;
CREATE POLICY "Authority staff can read" ON public.authority_expert_images FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('authority')));

-- Technical and bookkeeping columns: a person changing them does not reset verification.
INSERT INTO public.fulfillment_verification_rules (table_name, column_name, reason) VALUES
  ('authority_expert_images', 'record_key',       'Internal key; says nothing about the photo.'),
  ('authority_expert_images', 'data_source',      'Label of where the record came from; not a claim about the photo.'),
  ('authority_expert_images', 'created_by',       'Who created the row; bookkeeping.'),
  ('authority_expert_images', 'created_at',       'When the row was created; bookkeeping.'),
  ('authority_expert_images', 'sort_order',       'Display order only.'),
  ('authority_expert_images', 'uploaded_by_kind', 'Who uploaded the file; bookkeeping.'),
  ('authority_expert_images', 'width',            'Technical size of the file; not a claim.'),
  ('authority_expert_images', 'height',           'Technical size of the file; not a claim.'),
  ('authority_expert_images', 'size_bytes',       'Technical size of the file; not a claim.')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. The portal functions (service_role only; the Edge Function does the storage work)
-- ---------------------------------------------------------------------------
-- Begin: validates the declared type, size and kind and records a PENDING row with a server-chosen
-- path. The path goes to the Edge Function only; it never reaches the page. stale_paths lists pending
-- rows older than an hour that this call retired, so the Edge Function can delete what they left behind.
CREATE OR REPLACE FUNCTION public.expert_portal_begin_image_upload(_token text, _session text, _mime_type text, _size_bytes bigint, _image_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  v_bad text[] := ARRAY[]::text[];
  v_id uuid := gen_random_uuid();
  v_ext text;
  v_path text;
  v_recent integer;
  v_live integer;
  v_stale text[];
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  IF _mime_type IS NULL OR _mime_type NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN v_bad := array_append(v_bad, 'mime_type'); END IF;
  IF _size_bytes IS NULL OR _size_bytes < 1 OR _size_bytes > 10485760 THEN v_bad := array_append(v_bad, 'size_bytes'); END IF;
  IF _image_kind IS NULL OR _image_kind NOT IN ('main', 'additional') THEN v_bad := array_append(v_bad, 'image_kind'); END IF;
  IF cardinality(v_bad) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', (SELECT to_jsonb(array_agg(f ORDER BY f)) FROM unnest(v_bad) f));
  END IF;

  -- At most 20 uploads per rolling hour per expert (counted from the rows themselves).
  SELECT count(*) INTO v_recent FROM public.authority_expert_images
   WHERE client_id = r.o_client_id AND entity_id = r.o_entity_id AND uploaded_by_kind = 'expert' AND created_at > clock_timestamp() - interval '1 hour';
  IF v_recent >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'rate_limited');
  END IF;
  -- At most 20 photos in place (a fresh pending upload counts: it is about to be one).
  SELECT count(*) INTO v_live FROM public.authority_expert_images
   WHERE client_id = r.o_client_id AND entity_id = r.o_entity_id
     AND (status = 'active' OR (status = 'pending' AND created_at > clock_timestamp() - interval '1 hour'));
  IF v_live >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('images'));
  END IF;

  v_ext := CASE _mime_type WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' ELSE 'webp' END;
  v_path := r.o_client_id::text || '/' || r.o_entity_id::text || '/' || v_id::text || '.' || v_ext;

  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  WITH s AS (
    UPDATE public.authority_expert_images SET status = 'removed'
     WHERE client_id = r.o_client_id AND entity_id = r.o_entity_id AND status = 'pending' AND created_at <= clock_timestamp() - interval '1 hour'
     RETURNING storage_path)
  SELECT COALESCE(array_agg(storage_path), ARRAY[]::text[]) INTO v_stale FROM s;
  INSERT INTO public.authority_expert_images (id, client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status,
                                              data_source, verification_status, uploaded_by_kind)
  VALUES (v_id, r.o_client_id, r.o_entity_id, v_path, _image_kind, _mime_type, _size_bytes, 'pending',
          'expert_portal', 'self_reported', 'expert');
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'image_id', v_id, 'storage_path', v_path, 'stale_paths', to_jsonb(v_stale));
END $$;

-- The server-held path of one of the expert's own pending or active images. Edge Function only.
CREATE OR REPLACE FUNCTION public.expert_portal_get_image_path(_token text, _session text, _image_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  i public.authority_expert_images;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'read', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  SELECT * INTO i FROM public.authority_expert_images
   WHERE id = _image_id AND client_id = r.o_client_id AND entity_id = r.o_entity_id AND status IN ('pending', 'active');
  IF i.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  RETURN jsonb_build_object('ok', true, 'storage_path', i.storage_path, 'mime_type', i.mime_type, 'status', i.status);
END $$;

-- Confirm: the Edge Function has fetched the object and checked its real size and first bytes; this
-- records what it found and activates the image. A new main image demotes the previous one.
-- (Counted against the read bucket: the upload already spent one write at begin.)
CREATE OR REPLACE FUNCTION public.expert_portal_confirm_image_upload(
  _token text, _session text, _image_id uuid, _actual_size bigint, _actual_mime text, _width integer, _height integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  i public.authority_expert_images;
  v_bad text[] := ARRAY[]::text[];
  v_active integer;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'read', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  SELECT * INTO i FROM public.authority_expert_images
   WHERE id = _image_id AND client_id = r.o_client_id AND entity_id = r.o_entity_id AND status = 'pending'
     AND created_at > clock_timestamp() - interval '1 hour'
   FOR UPDATE;
  IF i.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF _actual_mime IS NULL OR _actual_mime <> i.mime_type THEN v_bad := array_append(v_bad, 'mime_type'); END IF;
  IF _actual_size IS NULL OR _actual_size < 1 OR _actual_size > 10485760 THEN v_bad := array_append(v_bad, 'size_bytes'); END IF;
  IF _width IS NOT NULL AND (_width < 1 OR _width > 20000) THEN v_bad := array_append(v_bad, 'width'); END IF;
  IF _height IS NOT NULL AND (_height < 1 OR _height > 20000) THEN v_bad := array_append(v_bad, 'height'); END IF;
  IF cardinality(v_bad) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', (SELECT to_jsonb(array_agg(f ORDER BY f)) FROM unnest(v_bad) f));
  END IF;
  SELECT count(*) INTO v_active FROM public.authority_expert_images
   WHERE client_id = r.o_client_id AND entity_id = r.o_entity_id AND status = 'active';
  IF v_active >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('images'));
  END IF;

  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  IF i.image_kind = 'main' THEN
    UPDATE public.authority_expert_images SET image_kind = 'additional'
     WHERE client_id = r.o_client_id AND entity_id = r.o_entity_id AND status = 'active' AND image_kind = 'main';
  END IF;
  UPDATE public.authority_expert_images SET
    status = 'active', size_bytes = _actual_size, mime_type = _actual_mime, width = _width, height = _height,
    sort_order = COALESCE((SELECT max(x.sort_order) FROM public.authority_expert_images x
                            WHERE x.client_id = r.o_client_id AND x.entity_id = r.o_entity_id AND x.status = 'active'), 0) + 1
  WHERE id = i.id;
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'saved_id', i.id, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

-- Caption, alternative text and "make this the main photo". NULL leaves a field alone; an empty string clears it.
CREATE OR REPLACE FUNCTION public.expert_portal_update_image(_token text, _session text, _image_id uuid, _caption text, _alt_text text, _make_main boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  i public.authority_expert_images;
  v_bad text[] := ARRAY[]::text[];
  v_promote boolean;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  SELECT * INTO i FROM public.authority_expert_images
   WHERE id = _image_id AND client_id = r.o_client_id AND entity_id = r.o_entity_id AND status = 'active'
   FOR UPDATE;
  IF i.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF _caption IS NOT NULL AND char_length(btrim(_caption)) > 300 THEN v_bad := array_append(v_bad, 'caption'); END IF;
  IF _alt_text IS NOT NULL AND char_length(btrim(_alt_text)) > 300 THEN v_bad := array_append(v_bad, 'alt_text'); END IF;
  IF cardinality(v_bad) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', (SELECT to_jsonb(array_agg(f ORDER BY f)) FROM unnest(v_bad) f));
  END IF;
  v_promote := COALESCE(_make_main, false) AND i.image_kind <> 'main';
  IF _caption IS NULL AND _alt_text IS NULL AND NOT v_promote THEN
    RETURN jsonb_build_object('ok', true, 'saved_id', i.id, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
  END IF;

  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  IF v_promote THEN
    UPDATE public.authority_expert_images SET image_kind = 'additional'
     WHERE client_id = r.o_client_id AND entity_id = r.o_entity_id AND status = 'active' AND image_kind = 'main';
  END IF;
  UPDATE public.authority_expert_images SET
    caption    = CASE WHEN _caption IS NULL THEN caption ELSE NULLIF(btrim(_caption), '') END,
    alt_text   = CASE WHEN _alt_text IS NULL THEN alt_text ELSE NULLIF(btrim(_alt_text), '') END,
    image_kind = CASE WHEN v_promote THEN 'main' ELSE image_kind END,
    data_source = 'expert_portal', verification_status = 'self_reported', verified_by = NULL
  WHERE id = i.id;
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'saved_id', i.id, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

-- Remove = soft delete (status 'removed'; the row and its history stay). A pending upload can be removed too.
-- The path goes to the Edge Function, which deletes the stored object.
CREATE OR REPLACE FUNCTION public.expert_portal_remove_image(_token text, _session text, _image_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  i public.authority_expert_images;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  SELECT * INTO i FROM public.authority_expert_images
   WHERE id = _image_id AND client_id = r.o_client_id AND entity_id = r.o_entity_id AND status IN ('pending', 'active')
   FOR UPDATE;
  IF i.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  PERFORM set_config('app.ff_actor_kind', 'expert', true);
  UPDATE public.authority_expert_images SET status = 'removed', data_source = 'expert_portal' WHERE id = i.id;
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true, 'storage_path', i.storage_path, 'profile', public.ff_portal_profile(r.o_client_id, r.o_entity_id));
END $$;

-- People only (admin, or FMM with the client's Authority module). Returns the path so the API layer
-- can delete the stored object; the path is never shown on a screen.
CREATE OR REPLACE FUNCTION public.fulfillment_remove_expert_image(_client_id uuid, _image_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_path text;
BEGIN
  PERFORM public.ff_require_person('remove an expert''s photo');
  PERFORM public.ff_require_module(_client_id, 'authority');
  UPDATE public.authority_expert_images SET status = 'removed'
   WHERE id = _image_id AND client_id = _client_id AND status IN ('pending', 'active')
   RETURNING storage_path INTO v_path;
  IF v_path IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The photo was not found for this client.');
  END IF;
  RETURN jsonb_build_object('image_id', _image_id, 'storage_path', v_path);
END $$;

-- ---------------------------------------------------------------------------
-- 5. Record type expert_image: supersets of the 20261213100000 definitions
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ff_record_type_info(_record_type text)
RETURNS TABLE (table_name text, module_keys text[], verifiable boolean, has_source_url boolean,
               people_only boolean, child_tables text[], child_key text)
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT x.table_name, x.module_keys, x.verifiable, x.has_source_url, x.people_only, x.child_tables, x.child_key
  FROM (VALUES
    ('keyword',               'keywords',                  ARRAY['seo'],                   true,  true,  false, ARRAY['keyword_target_pages'], 'keyword_id'),
    ('keyword_target_page',   'keyword_target_pages',      ARRAY['seo'],                   true,  false, false, ARRAY[]::text[], NULL),
    ('technical_seo_issue',   'technical_seo_issues',      ARRAY['seo'],                   true,  true,  false, ARRAY[]::text[], NULL),
    ('website_page',          'website_pages',             ARRAY['website', 'seo', 'aeo'], true,  true,  false,
       ARRAY['website_page_aliases', 'website_page_services', 'website_page_service_areas', 'website_page_notes'], 'page_id'),
    ('buyer_question',        'buyer_questions',           ARRAY['aeo'],                   true,  true,  false,
       ARRAY['buyer_question_evaluations', 'buyer_question_evidence', 'buyer_question_pages', 'buyer_question_services',
             'buyer_question_service_areas'], 'question_id'),
    ('authority_entity',      'authority_entities',        ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_profile',     'authority_entity_profiles', ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_membership',  'authority_memberships',     ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_credential',  'authority_credentials',     ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('business_citation',     'business_citations',        ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('maps_listing',          'maps_listings',             ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('media_feature',         'media_features',            ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_project',     'authority_projects',        ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_review',      'authority_reviews',         ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('backlink',              'backlinks',                 ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('authority_opportunity', 'authority_opportunities',   ARRAY['authority'],             true,  true,  false,
       ARRAY['authority_opportunity_services'], 'opportunity_id'),
    ('client_domain',         'client_domains',            ARRAY['website'],               true,  true,  false, ARRAY['client_domain_accounts'], 'domain_id'),
    ('tool',                  'marketing_tools',           ARRAY['website'],               true,  false, false, ARRAY[]::text[], NULL),
    ('expert_details',        'authority_expert_details',  ARRAY['authority'],             true,  true,  false, ARRAY[]::text[], NULL),
    ('expert_image',         'authority_expert_images',   ARRAY['authority'],             true,  false, false, ARRAY[]::text[], NULL),
    -- History only (not verifiable through fulfillment_set_verification):
    ('expert_permission',     'expert_permissions',        ARRAY['authority'],             false, false, false, ARRAY[]::text[], NULL),
    ('client_contact',        'client_contacts',           ARRAY['website'],               false, false, true,  ARRAY[]::text[], NULL),
    ('business_info',         'business_info',
       ARRAY['website', 'seo', 'aeo', 'authority', 'ai_visibility', 'local_seo', 'google_ads'],
                                                                                           false, false, true,  ARRAY['client_locations'], 'client_id')
  ) AS x (record_type, table_name, module_keys, verifiable, has_source_url, people_only, child_tables, child_key)
  WHERE x.record_type = _record_type;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_info(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ff_record_type_for_table(_table_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT CASE _table_name
    WHEN 'keywords'                  THEN 'keyword'
    WHEN 'technical_seo_issues'      THEN 'technical_seo_issue'
    WHEN 'website_pages'             THEN 'website_page'
    WHEN 'buyer_questions'           THEN 'buyer_question'
    WHEN 'authority_entities'        THEN 'authority_entity'
    WHEN 'authority_entity_profiles' THEN 'authority_profile'
    WHEN 'authority_memberships'     THEN 'authority_membership'
    WHEN 'authority_credentials'     THEN 'authority_credential'
    WHEN 'business_citations'        THEN 'business_citation'
    WHEN 'maps_listings'             THEN 'maps_listing'
    WHEN 'media_features'            THEN 'media_feature'
    WHEN 'authority_projects'        THEN 'authority_project'
    WHEN 'authority_reviews'         THEN 'authority_review'
    WHEN 'backlinks'                 THEN 'backlink'
    WHEN 'authority_opportunities'   THEN 'authority_opportunity'
    WHEN 'client_domains'            THEN 'client_domain'
    WHEN 'marketing_tools'           THEN 'tool'
    WHEN 'ai_prompt_sets'            THEN 'ai_prompt_set'
    WHEN 'ai_tracked_questions'      THEN 'ai_tracked_question'
    WHEN 'authority_expert_details'  THEN 'expert_details'
    WHEN 'expert_permissions'        THEN 'expert_permission'
    WHEN 'authority_expert_images'   THEN 'expert_image'
  END;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_for_table(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. What the expert, staff and agents read: supersets of the 20261213110000 definitions
--    (each adds the active images; storage_path is for the Edge Functions, which turn it into
--    a short-lived signed URL and never pass the path on)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ff_portal_profile(_client_id uuid, _entity_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT jsonb_build_object(
    'business_name', (SELECT COALESCE(NULLIF(btrim(c.company_name), ''), c.name) FROM public.clients c WHERE c.id = _client_id),
    'expert', (SELECT jsonb_build_object('name', e.name, 'role_title', e.role_title, 'description', e.description,
                         'review', CASE WHEN e.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id),
    'details', COALESCE((SELECT jsonb_build_object('short_bio', d.short_bio, 'long_bio', d.long_bio, 'headshot_url', d.headshot_url,
                           'preferred_topics', to_jsonb(d.preferred_topics), 'availability_notes', d.availability_notes,
                           'review', CASE WHEN d.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                 FROM public.authority_expert_details d WHERE d.client_id = _client_id AND d.entity_id = _entity_id),
               jsonb_build_object('short_bio', NULL, 'long_bio', NULL, 'headshot_url', NULL, 'preferred_topics', '[]'::jsonb, 'availability_notes', NULL, 'review', 'awaiting_review')),
    'onboarding_submitted', COALESCE((SELECT d.onboarding_stage <> 'invited' FROM public.authority_expert_details d
                 WHERE d.client_id = _client_id AND d.entity_id = _entity_id), false),
    'credentials', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'credential_name', c.credential_name, 'credential_type', c.credential_type,
                           'issuer', c.issuer, 'credential_number', c.credential_id, 'credential_status', c.credential_status,
                           'issued_date', c.issued_date, 'expiry_date', c.expiry_date, 'evidence_url', c.evidence_url,
                           'review', CASE WHEN c.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                           ORDER BY c.credential_name, c.id)
                 FROM public.authority_credentials c WHERE c.client_id = _client_id AND c.entity_id = _entity_id), '[]'::jsonb),
    'memberships', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'organization', m.organization,
                           'relationship_type', m.relationship_type, 'membership_status', m.membership_status,
                           'review', CASE WHEN m.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                           ORDER BY m.organization, m.id)
                 FROM public.authority_memberships m WHERE m.client_id = _client_id AND m.entity_id = _entity_id), '[]'::jsonb),
    'profile_links', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'platform_name', p.platform_name,
                           'profile_type', p.profile_type, 'profile_url', p.profile_url,
                           'review', CASE WHEN p.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                           ORDER BY p.platform_name, p.id)
                 FROM public.authority_entity_profiles p WHERE p.client_id = _client_id AND p.entity_id = _entity_id), '[]'::jsonb),
    'permissions', COALESCE((SELECT jsonb_agg(jsonb_build_object('permission_type', pm.permission_type,
                           'status', CASE WHEN pm.status = 'revoked' THEN 'revoked'
                                          WHEN pm.expires_on IS NOT NULL AND pm.expires_on < CURRENT_DATE THEN 'expired'
                                          WHEN pm.granted_on > CURRENT_DATE THEN 'not_started'
                                          ELSE 'in_force' END,
                           'granted_on', pm.granted_on, 'expires_on', pm.expires_on)
                           ORDER BY pm.permission_type, pm.created_at, pm.id)
                 FROM public.expert_permissions pm WHERE pm.client_id = _client_id AND pm.entity_id = _entity_id), '[]'::jsonb),
    'media_features', COALESCE((SELECT jsonb_agg(jsonb_build_object('publication', mf.publication, 'feature_url', mf.feature_url,
                           'coverage_type', mf.coverage_type, 'published_date', mf.published_date)
                           ORDER BY mf.published_date DESC NULLS LAST, mf.id)
                 FROM public.media_features mf WHERE mf.client_id = _client_id AND mf.entity_id = _entity_id), '[]'::jsonb),
    'images', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.image_kind, 'caption', i.caption, 'alt_text', i.alt_text,
                           'width', i.width, 'height', i.height, 'storage_path', i.storage_path,
                           'review', CASE WHEN i.verification_status = 'verified' THEN 'confirmed' ELSE 'awaiting_review' END)
                           ORDER BY (i.image_kind = 'main') DESC, i.sort_order, i.created_at, i.id)
                 FROM public.authority_expert_images i WHERE i.client_id = _client_id AND i.entity_id = _entity_id AND i.status = 'active'), '[]'::jsonb),
    'approvals', '[]'::jsonb
  )
$$;

CREATE OR REPLACE FUNCTION public.fulfillment_expert_overview(_client_id uuid, _entity_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_person boolean := COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm');
  v_experts jsonb;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF _entity_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id AND e.entity_type = 'expert') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client.');
  END IF;

  SELECT COALESCE(jsonb_agg(x.expert ORDER BY x.name, x.id), '[]'::jsonb) INTO v_experts
  FROM (
    SELECT e.id, lower(e.name) AS name, jsonb_build_object(
      'entity', to_jsonb(e),
      'details', (SELECT to_jsonb(d) || CASE WHEN v_person THEN jsonb_build_object('client_contact_name',
                    (SELECT c.full_name FROM public.client_contacts c WHERE c.client_id = _client_id AND c.id = d.client_contact_id))
                  ELSE '{}'::jsonb END
                  FROM public.authority_expert_details d WHERE d.client_id = _client_id AND d.entity_id = e.id),
      'profiles', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.platform_name, p.id)
                  FROM public.authority_entity_profiles p WHERE p.client_id = _client_id AND p.entity_id = e.id), '[]'::jsonb),
      'credentials', COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.credential_name, c.id)
                  FROM public.authority_credentials c WHERE c.client_id = _client_id AND c.entity_id = e.id), '[]'::jsonb),
      'memberships', COALESCE((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.organization, m.id)
                  FROM public.authority_memberships m WHERE m.client_id = _client_id AND m.entity_id = e.id), '[]'::jsonb),
      'permissions', COALESCE((SELECT jsonb_agg(to_jsonb(pm) || jsonb_build_object(
                    'is_active', (pm.status = 'granted' AND pm.granted_on <= CURRENT_DATE AND (pm.expires_on IS NULL OR pm.expires_on >= CURRENT_DATE)),
                    'is_expired', (pm.status = 'granted' AND pm.expires_on IS NOT NULL AND pm.expires_on < CURRENT_DATE))
                    ORDER BY pm.permission_type, pm.created_at, pm.id)
                  FROM public.expert_permissions pm WHERE pm.client_id = _client_id AND pm.entity_id = e.id), '[]'::jsonb),
      'services', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) ORDER BY s.name, s.id)
                  FROM public.authority_expert_services es
                  JOIN public.services s ON s.client_id = es.client_id AND s.id = es.service_id
                  WHERE es.client_id = _client_id AND es.entity_id = e.id), '[]'::jsonb),
      'media_features', COALESCE((SELECT jsonb_agg(to_jsonb(mf) || jsonb_build_object('service_ids',
                    COALESCE((SELECT jsonb_agg(mfs.service_id) FROM public.media_feature_services mfs
                               WHERE mfs.client_id = _client_id AND mfs.media_feature_id = mf.id), '[]'::jsonb))
                    ORDER BY mf.published_date DESC NULLS LAST, mf.id)
                  FROM public.media_features mf WHERE mf.client_id = _client_id AND mf.entity_id = e.id), '[]'::jsonb),
      'images', COALESCE((SELECT jsonb_agg(to_jsonb(im) ORDER BY (im.image_kind = 'main') DESC, im.sort_order, im.created_at, im.id)
                  FROM public.authority_expert_images im WHERE im.client_id = _client_id AND im.entity_id = e.id AND im.status = 'active'), '[]'::jsonb),
      'has_portal_link', EXISTS (SELECT 1 FROM public.expert_portal_links l WHERE l.client_id = _client_id AND l.entity_id = e.id AND l.status = 'active'),
      'portal_last_used_at', (SELECT max(l.last_used_at) FROM public.expert_portal_links l WHERE l.client_id = _client_id AND l.entity_id = e.id),
      'counts', jsonb_build_object(
        'profiles',           (SELECT count(*) FROM public.authority_entity_profiles p WHERE p.client_id = _client_id AND p.entity_id = e.id),
        'credentials',        (SELECT count(*) FROM public.authority_credentials c WHERE c.client_id = _client_id AND c.entity_id = e.id),
        'memberships',        (SELECT count(*) FROM public.authority_memberships m WHERE m.client_id = _client_id AND m.entity_id = e.id),
        'media_features',     (SELECT count(*) FROM public.media_features mf WHERE mf.client_id = _client_id AND mf.entity_id = e.id),
        'permissions',        (SELECT count(*) FROM public.expert_permissions pm WHERE pm.client_id = _client_id AND pm.entity_id = e.id),
        'permissions_active', (SELECT count(*) FROM public.expert_permissions pm WHERE pm.client_id = _client_id AND pm.entity_id = e.id
                                 AND pm.status = 'granted' AND pm.granted_on <= CURRENT_DATE AND (pm.expires_on IS NULL OR pm.expires_on >= CURRENT_DATE)),
        'images',             (SELECT count(*) FROM public.authority_expert_images im WHERE im.client_id = _client_id AND im.entity_id = e.id AND im.status = 'active'),
        'services',           (SELECT count(*) FROM public.authority_expert_services es WHERE es.client_id = _client_id AND es.entity_id = e.id))
    ) AS expert
    FROM public.authority_entities e
    WHERE e.client_id = _client_id AND e.entity_type = 'expert' AND (_entity_id IS NULL OR e.id = _entity_id)
    ORDER BY lower(e.name), e.id
    LIMIT 200
  ) x;

  RETURN jsonb_build_object('experts', v_experts, 'as_of', CURRENT_DATE);
END $$;

-- ---------------------------------------------------------------------------
-- 7. Function privileges
-- ---------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'expert_portal_begin_image_upload(text, text, text, bigint, text)',
    'expert_portal_get_image_path(text, text, uuid)',
    'expert_portal_confirm_image_upload(text, text, uuid, bigint, text, integer, integer)',
    'expert_portal_update_image(text, text, uuid, text, text, boolean)',
    'expert_portal_remove_image(text, text, uuid)',
    'fulfillment_remove_expert_image(uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.expert_portal_begin_image_upload(text, text, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_get_image_path(text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_confirm_image_upload(text, text, uuid, bigint, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_update_image(text, text, uuid, text, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_remove_image(text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_remove_expert_image(uuid, uuid) TO authenticated;
