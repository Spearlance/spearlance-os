-- Down for 20261213130000_fulfillment_expert_images.
-- Removes the images table, its functions and the bucket, and restores ff_record_type_info,
-- ff_record_type_for_table, ff_portal_profile and fulfillment_expert_overview as they were.
-- Lost: every image row and the audit-independent photo metadata. The audit log and verification history are kept.
-- The bucket is dropped only if it holds no files (otherwise it stays, so nothing is orphaned): empty it first through the
-- Storage API or Dashboard, then run this file.

DROP FUNCTION IF EXISTS public.expert_portal_begin_image_upload(text, text, text, bigint, text);
DROP FUNCTION IF EXISTS public.expert_portal_get_image_path(text, text, uuid);
DROP FUNCTION IF EXISTS public.expert_portal_confirm_image_upload(text, text, uuid, bigint, text, integer, integer);
DROP FUNCTION IF EXISTS public.expert_portal_update_image(text, text, uuid, text, text, boolean);
DROP FUNCTION IF EXISTS public.expert_portal_remove_image(text, text, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_remove_expert_image(uuid, uuid);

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
        'services',           (SELECT count(*) FROM public.authority_expert_services es WHERE es.client_id = _client_id AND es.entity_id = e.id))
    ) AS expert
    FROM public.authority_entities e
    WHERE e.client_id = _client_id AND e.entity_type = 'expert' AND (_entity_id IS NULL OR e.id = _entity_id)
    ORDER BY lower(e.name), e.id
    LIMIT 200
  ) x;

  RETURN jsonb_build_object('experts', v_experts, 'as_of', CURRENT_DATE);
END $$;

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
  END;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_for_table(text) FROM PUBLIC, anon, authenticated;

DELETE FROM public.fulfillment_verification_rules WHERE table_name = 'authority_expert_images';
DROP TABLE IF EXISTS public.authority_expert_images;
-- Storage blocks direct deletes unless this is set for the transaction. Only an EMPTY bucket is removed:
-- if files remain the delete is skipped (and the bucket stays) rather than orphaning them.
SET LOCAL storage.allow_delete_query = 'true';
DELETE FROM storage.buckets b WHERE b.id = 'expert-media' AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'expert-media');
