-- Down for 20261213140000_fulfillment_expert_pitches.
-- Removes the pitch table, its functions and the new columns, and restores the functions this migration
-- replaced (ff_portal_profile, ff_record_type_info, ff_record_type_for_table, ff_agent_edit_demotes_verified,
-- ff_source_exists, fulfillment_upsert_authority_opportunity, fulfillment_update_authority_opportunity) as they were.
--
-- LOST: every pitch (drafts, approvals, submissions, outcomes), the new opportunity columns (provider, kind, outlet,
-- request text, internal notes, learn-more link, provider id), and media_features.pitch_id and backlink_id.
-- KEPT: the media features that placements created (they are ordinary records), the audit log and the verification history.
-- REWRITTEN so the earlier lists can be restored: opportunity stage 'discovered' and 'qualified' become 'proposed',
-- 'closed' becomes 'dismissed'; a task whose source is a pitch becomes a task with no source.
--
-- Roll back in reverse order: pitches (this file), images (...130000), portal (...110000), expert records (...100000).

-- 1. Functions added by this migration
DROP FUNCTION IF EXISTS public.expert_portal_list_pitches(text, text);
DROP FUNCTION IF EXISTS public.expert_portal_save_pitch_input(text, text, uuid, jsonb);
DROP FUNCTION IF EXISTS public.expert_portal_approve_pitch(text, text, uuid, text, text);
DROP FUNCTION IF EXISTS public.expert_portal_decline_pitch(text, text, uuid, text);
DROP FUNCTION IF EXISTS public.ff_portal_pitch_run(uuid, uuid, uuid, text, jsonb);
DROP FUNCTION IF EXISTS public.ff_portal_pitches(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_propose_expert_match(uuid, uuid, uuid, integer, text);
DROP FUNCTION IF EXISTS public.fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_request_pitch_approval(uuid, uuid, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_approve_pitch_under_permission(uuid, uuid, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_record_pitch_submission(uuid, uuid, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_record_pitch_outcome(uuid, uuid, text, text, date, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_withdraw_pitch(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.fulfillment_link_pitch_task(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_pitch_pipeline(uuid, jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_authority_building_summary(uuid, date, date);
DROP FUNCTION IF EXISTS public.ff_pitch_apply(uuid, uuid, text, text, jsonb);
DROP FUNCTION IF EXISTS public.ff_pitch_log(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.ff_pitch_view(uuid, uuid);
DROP FUNCTION IF EXISTS public.ff_pitch_caller(uuid);
DROP FUNCTION IF EXISTS public.ff_pitch_check(uuid, uuid, timestamptz);

-- 2. Functions this migration replaced: back to what they were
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


CREATE OR REPLACE FUNCTION public.ff_agent_edit_demotes_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  -- Housekeeping for everyone. updated_at and the verification columns are
  -- bookkeeping; the two generated columns are not yet computed in a BEFORE trigger.
  v_skip text[] := ARRAY['updated_at', 'last_verified_at', 'verification_status', 'verified_by',
                         'keyword_normalized', 'normalized_question'];
  v_kind text;
  v_admin text[];
  v_changed text[];
BEGIN
  -- Nested so the cheap checks come first: most writes stop at the first line.
  IF OLD.verification_status = 'verified' AND NEW.verification_status = 'verified' THEN
    v_kind := public.fulfillment_caller_kind();
    IF v_kind = 'agent' THEN
      -- Unchanged rule: any change beyond housekeeping, including internal fields.
      v_changed := ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW)) AS k
                          WHERE NOT (k = ANY (v_skip)) AND (to_jsonb(NEW) -> k) IS DISTINCT FROM (to_jsonb(OLD) -> k)
                          ORDER BY k);
    ELSIF v_kind IN ('admin', 'fmm') THEN
      -- A save that moves last_verified_at is a person re-verifying: leave it verified.
      IF NEW.last_verified_at IS NOT DISTINCT FROM OLD.last_verified_at THEN
        v_admin := ARRAY(SELECT r.column_name FROM public.fulfillment_verification_rules r WHERE r.table_name = TG_TABLE_NAME);
        v_changed := ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW)) AS k
                            WHERE NOT (k = ANY (v_skip)) AND NOT (k = ANY (v_admin))
                              AND (to_jsonb(NEW) -> k) IS DISTINCT FROM (to_jsonb(OLD) -> k)
                            ORDER BY k);
      END IF;
    END IF;
    IF COALESCE(cardinality(v_changed), 0) > 0 THEN
      NEW.verification_status := 'needs_review';
      NEW.verified_by := NULL;
      -- last_verified_at is kept: it still says when a person last checked it.
      PERFORM public.ff_log_verification(NEW.client_id, public.ff_record_type_for_table(TG_TABLE_NAME), NEW.id, 'needs_review', NULL,
        'Reset by edit (' || v_kind || '). Changed: ' || array_to_string(v_changed, ', '));
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ff_agent_edit_demotes_verified() FROM PUBLIC, anon, authenticated;


-- Tasks that point at a pitch lose their source (the earlier rule needs a source type it knows).
UPDATE public.fulfillment_task_refs SET source_type = 'none', source_id = NULL WHERE source_type = 'expert_pitch';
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


-- 3. The table and the columns that point at it
ALTER TABLE public.media_features DROP CONSTRAINT IF EXISTS media_features_pitch_fk;
ALTER TABLE public.media_features DROP CONSTRAINT IF EXISTS media_features_backlink_fk;
DROP INDEX IF EXISTS public.media_features_one_per_pitch;
ALTER TABLE public.media_features DROP COLUMN IF EXISTS pitch_id, DROP COLUMN IF EXISTS backlink_id;
DROP TABLE IF EXISTS public.expert_pitches;
DROP FUNCTION IF EXISTS public.ff_pitch_guard();
DROP FUNCTION IF EXISTS public.ff_pitch_stage_allowed(text, text);
DROP FUNCTION IF EXISTS public.ff_pitch_hash(text);

-- 4. Opportunities: the earlier functions and columns
DROP FUNCTION IF EXISTS public.fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text, text, text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_update_authority_opportunity(uuid, uuid, text, text, text, text, text, date, boolean, text, uuid, boolean, uuid[], text, text, timestamptz, text, text, text, text, text, text, text);
CREATE OR REPLACE FUNCTION public.fulfillment_upsert_authority_opportunity(
  _client_id uuid, _record_key text, _opportunity_type text, _title text,
  _organization text DEFAULT NULL, _opportunity_target text DEFAULT NULL, _opportunity_rationale text DEFAULT NULL,
  _opportunity_stage text DEFAULT NULL, _opportunity_deadline date DEFAULT NULL, _entity_id uuid DEFAULT NULL,
  _service_ids uuid[] DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  o public.authority_opportunities;
  v_target text;
  v_created boolean := false;
  v_agent boolean := public.fulfillment_caller_kind() = 'agent';
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF v_agent AND _opportunity_stage IN ('approved', 'won') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can approve an opportunity or mark it won.');
  END IF;
  IF _opportunity_target IS NOT NULL THEN
    v_target := public.normalize_page_url(_opportunity_target);
    IF v_target IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The target must be a full http or https URL.');
    END IF;
  END IF;
  IF _record_key IS NULL OR length(btrim(_record_key)) NOT BETWEEN 8 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity needs a stable key of 8 to 200 characters.');
  END IF;
  IF _service_ids IS NOT NULL AND cardinality(_service_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity can be linked to at most 20 services.');
  END IF;
  BEGIN
    SELECT * INTO o FROM public.authority_opportunities WHERE client_id = _client_id AND record_key = btrim(_record_key) FOR UPDATE;
    IF o.id IS NULL THEN
      INSERT INTO public.authority_opportunities (client_id, entity_id, opportunity_type, title, organization, opportunity_target,
        opportunity_rationale, opportunity_stage, opportunity_deadline, data_source, source_url, first_discovered_on,
        record_key, created_by)
      VALUES (_client_id, _entity_id, _opportunity_type, btrim(_title), _organization, v_target, _opportunity_rationale,
        COALESCE(_opportunity_stage, 'proposed'), _opportunity_deadline, _data_source, _source_url, CURRENT_DATE,
        btrim(_record_key), auth.uid())
      RETURNING * INTO o;
      v_created := true;
    ELSE
      UPDATE public.authority_opportunities SET
        entity_id             = COALESCE(_entity_id, entity_id),
        opportunity_type      = COALESCE(_opportunity_type, opportunity_type),
        title                 = COALESCE(NULLIF(btrim(_title), ''), title),
        organization          = COALESCE(_organization, organization),
        opportunity_target    = COALESCE(v_target, opportunity_target),
        opportunity_rationale = COALESCE(_opportunity_rationale, opportunity_rationale),
        opportunity_stage     = COALESCE(_opportunity_stage, opportunity_stage),
        opportunity_deadline  = COALESCE(_opportunity_deadline, opportunity_deadline),
        data_source           = COALESCE(_data_source, data_source),
        source_url            = COALESCE(_source_url, source_url)
      WHERE id = o.id
      RETURNING * INTO o;
    END IF;
    IF _service_ids IS NOT NULL THEN
      DELETE FROM public.authority_opportunity_services WHERE opportunity_id = o.id AND NOT (service_id = ANY (_service_ids));
      INSERT INTO public.authority_opportunity_services (client_id, opportunity_id, service_id)
      SELECT _client_id, o.id, s FROM unnest(_service_ids) AS s
      ON CONFLICT (opportunity_id, service_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The entity or a service was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity is not valid (type, title and stage are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This opportunity was saved by someone else at the same moment. Try again.');
  END;
  RETURN jsonb_build_object('opportunity', to_jsonb(o), 'created', v_created,
    'service_ids', COALESCE((SELECT jsonb_agg(service_id) FROM public.authority_opportunity_services WHERE opportunity_id = o.id), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_update_authority_opportunity(
  _client_id uuid, _opportunity_id uuid,
  _title text DEFAULT NULL, _opportunity_type text DEFAULT NULL, _opportunity_target text DEFAULT NULL,
  _organization text DEFAULT NULL, _opportunity_rationale text DEFAULT NULL,
  _opportunity_deadline date DEFAULT NULL, _clear_deadline boolean DEFAULT false,
  _opportunity_stage text DEFAULT NULL, _entity_id uuid DEFAULT NULL, _clear_entity boolean DEFAULT false,
  _service_ids uuid[] DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  o public.authority_opportunities;
  v_agent boolean := public.fulfillment_caller_kind() = 'agent';
  v_title text; v_type text; v_target text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF v_agent AND _opportunity_stage IN ('approved', 'won') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can approve an opportunity or mark it won.');
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF _service_ids IS NOT NULL AND cardinality(_service_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity can be linked to at most 20 services.');
  END IF;
  IF length(COALESCE(_organization, '')) > 200 OR length(COALESCE(_opportunity_rationale, '')) > 4000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;

  SELECT * INTO o FROM public.authority_opportunities WHERE id = _opportunity_id AND client_id = _client_id FOR UPDATE;
  IF o.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(o.updated_at, _expected_updated_at);

  v_target := o.opportunity_target;
  IF _opportunity_target IS NOT NULL THEN
    IF btrim(_opportunity_target) = '' THEN
      v_target := NULL;
    ELSE
      v_target := public.normalize_page_url(_opportunity_target);
      IF v_target IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The target must be a full http or https URL.');
      END IF;
    END IF;
  END IF;
  v_title := COALESCE(NULLIF(btrim(_title), ''), o.title);
  v_type  := COALESCE(_opportunity_type, o.opportunity_type);
  IF (lower(v_title) <> lower(btrim(o.title)) OR v_type <> o.opportunity_type)
     AND EXISTS (SELECT 1 FROM public.authority_opportunities x
                  WHERE x.client_id = _client_id AND x.id <> o.id AND x.opportunity_type = v_type
                    AND lower(btrim(x.title)) = lower(v_title)
                    AND x.opportunity_stage NOT IN ('lost', 'dismissed')) THEN
    PERFORM public.ff_fail('CONFLICT', 'This client already has an open opportunity of that type with that title.');
  END IF;

  BEGIN
    UPDATE public.authority_opportunities SET
      title                 = v_title,
      opportunity_type      = v_type,
      opportunity_target    = v_target,
      organization          = public.ff_patch_text(_organization, organization),
      opportunity_rationale = public.ff_patch_text(_opportunity_rationale, opportunity_rationale),
      opportunity_deadline  = CASE WHEN COALESCE(_clear_deadline, false) THEN NULL ELSE COALESCE(_opportunity_deadline, opportunity_deadline) END,
      opportunity_stage     = COALESCE(_opportunity_stage, opportunity_stage),
      entity_id             = CASE WHEN COALESCE(_clear_entity, false) THEN NULL ELSE COALESCE(_entity_id, entity_id) END,
      data_source           = COALESCE(NULLIF(btrim(_data_source), ''), data_source),
      source_url            = COALESCE(NULLIF(btrim(_source_url), ''), source_url)
    WHERE id = o.id
    RETURNING * INTO o;
    IF _service_ids IS NOT NULL THEN
      DELETE FROM public.authority_opportunity_services WHERE opportunity_id = o.id AND NOT (service_id = ANY (_service_ids));
      INSERT INTO public.authority_opportunity_services (client_id, opportunity_id, service_id)
      SELECT _client_id, o.id, s FROM unnest(_service_ids) AS s
      ON CONFLICT (opportunity_id, service_id) DO NOTHING;
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The entity or a service was not found for this client.');
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity is not valid (type, title and stage are checked).');
  END;
  RETURN jsonb_build_object('opportunity', to_jsonb(o),
    'service_ids', COALESCE((SELECT jsonb_agg(service_id) FROM public.authority_opportunity_services WHERE opportunity_id = o.id), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_update_authority_opportunity(uuid, uuid, text, text, text, text, text, date, boolean, text, uuid, boolean, uuid[], text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_authority_opportunity(uuid, uuid, text, text, text, text, text, date, boolean, text, uuid, boolean, uuid[], text, text, timestamptz) TO authenticated;

UPDATE public.authority_opportunities SET opportunity_stage = 'proposed' WHERE opportunity_stage IN ('discovered', 'qualified');
UPDATE public.authority_opportunities SET opportunity_stage = 'dismissed' WHERE opportunity_stage = 'closed';
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_stage;
ALTER TABLE public.authority_opportunities ADD CONSTRAINT authority_opportunities_stage CHECK (opportunity_stage IN
  ('proposed', 'approved', 'in_progress', 'won', 'lost', 'dismissed'));
DROP INDEX IF EXISTS public.authority_opportunities_provider_result;
DROP INDEX IF EXISTS public.idx_authority_opportunities_client_deadline;
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_provider;
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_kind;
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_request_text;
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_source_link;
ALTER TABLE public.authority_opportunities
  DROP COLUMN IF EXISTS provider, DROP COLUMN IF EXISTS opportunity_kind, DROP COLUMN IF EXISTS outlet,
  DROP COLUMN IF EXISTS request_summary, DROP COLUMN IF EXISTS request_detail, DROP COLUMN IF EXISTS internal_notes,
  DROP COLUMN IF EXISTS source_link;

DELETE FROM public.fulfillment_verification_rules
 WHERE (table_name, column_name) IN (('authority_opportunities', 'internal_notes'), ('authority_opportunities', 'provider'),
                                     ('media_features', 'pitch_id'), ('media_features', 'backlink_id'));
