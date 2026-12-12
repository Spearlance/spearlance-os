-- Down for 20261213150000_fulfillment_expert_interviews.
-- Removes the interview and knowledge tables, every function this migration added, the new column on pitches and the
-- recordings bucket (only when it is empty), and restores the functions this migration replaced
-- (fulfillment_record_expert_permission, fulfillment_audit, ff_record_type_info, ff_record_type_for_table, ff_pitch_view,
-- ff_portal_profile, expert_portal_list_pitches, ff_portal_pitch_run, fulfillment_save_pitch_draft) as they were.
--
-- LOST: every interview (transcripts, notes, recording metadata), every knowledge statement with its confirmations,
-- and expert_pitches.knowledge_item_ids. interview_recording permissions are turned into the permission type "other" with a
-- note (or removed where the expert already has an active "other" permission). The audit log is kept.
-- THE RECORDINGS: delete the stored files first through the Storage API or Dashboard (bucket expert-interviews); the bucket is
-- dropped only when it holds no files, so nothing is orphaned.
--
-- Roll back in reverse order: interviews (this file), pitches (...140000), images (...130000), portal (...110000),
-- expert records (...100000).

-- 1. Functions added by this migration
DROP FUNCTION IF EXISTS public.expert_portal_list_knowledge(text, text);
DROP FUNCTION IF EXISTS public.expert_portal_review_knowledge(text, text, uuid, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.ff_portal_knowledge_run(uuid, uuid, uuid, text, jsonb);
DROP FUNCTION IF EXISTS public.ff_portal_knowledge(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_save_expert_interview(uuid, uuid, uuid, text, date, boolean, text, text, text[], text, text, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_get_expert_interview(uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_list_expert_interviews(uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_set_interview_transcript(uuid, uuid, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_begin_interview_media_upload(uuid, uuid, text, bigint);
DROP FUNCTION IF EXISTS public.fulfillment_confirm_interview_media_upload(uuid, uuid, bigint, text);
DROP FUNCTION IF EXISTS public.fulfillment_remove_interview_media(uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_get_interview_media_path(uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_get_interview_media_pending(uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_purge_expired_interview_media(uuid);
DROP FUNCTION IF EXISTS public.fulfillment_propose_knowledge_items(uuid, uuid, jsonb, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_update_knowledge_item(uuid, uuid, text, text, text, text, text, integer, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_review_knowledge_item(uuid, uuid, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_list_expert_knowledge(uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz, uuid[]);

-- 2. Functions this migration replaced come back as they were (the ones that read the new tables first)
CREATE OR REPLACE FUNCTION public.fulfillment_record_expert_permission(
  _client_id uuid, _entity_id uuid, _permission_type text,
  _evidence_type text DEFAULT NULL, _scope_note text DEFAULT NULL,
  _granted_on date DEFAULT NULL, _expires_on date DEFAULT NULL, _clear_expires_on boolean DEFAULT false,
  _evidence_url text DEFAULT NULL, _record_key text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.expert_permissions;
  v_created boolean := false;
  v_key text := NULLIF(btrim(_record_key), '');
  v_scope text;
  v_ev text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  PERFORM public.ff_require_person('record an expert''s permission');
  IF _permission_type IS NULL OR _permission_type NOT IN
     ('name_and_likeness', 'quote_without_per_pitch_approval', 'ghostwritten_byline', 'headshot_use', 'topics_off_limits', 'other') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Unknown kind of permission.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e
                  WHERE e.client_id = _client_id AND e.id = _entity_id AND e.entity_type = 'expert') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client.');
  END IF;
  IF _granted_on IS NOT NULL AND _granted_on > CURRENT_DATE THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A permission cannot be recorded as granted on a future date.');
  END IF;
  IF v_key IS NOT NULL AND length(v_key) NOT BETWEEN 3 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A record key is 3 to 200 characters.');
  END IF;
  v_ev := public.ff_patch_url(_evidence_url, NULL, 'evidence address');
  v_scope := NULLIF(btrim(_scope_note), '');
  IF length(COALESCE(v_scope, '')) > 1000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The scope note is too long.');
  END IF;

  BEGIN
    SELECT * INTO p FROM public.expert_permissions
     WHERE client_id = _client_id AND entity_id = _entity_id AND permission_type = _permission_type AND status = 'granted'
     FOR UPDATE;
    IF p.id IS NULL AND v_key IS NOT NULL THEN
      SELECT * INTO p FROM public.expert_permissions WHERE client_id = _client_id AND record_key = v_key AND status = 'granted' FOR UPDATE;
    END IF;
    IF _permission_type IN ('topics_off_limits', 'other') AND (CASE WHEN _scope_note IS NULL THEN p.scope_note ELSE v_scope END) IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Say what this permission covers in the scope note.');
    END IF;
    IF p.id IS NULL THEN
      INSERT INTO public.expert_permissions (client_id, entity_id, permission_type, scope_note, status, granted_on, expires_on,
        evidence_type, evidence_url, recorded_by, record_key)
      VALUES (_client_id, _entity_id, _permission_type, v_scope, 'granted', COALESCE(_granted_on, CURRENT_DATE),
        CASE WHEN COALESCE(_clear_expires_on, false) THEN NULL ELSE _expires_on END,
        COALESCE(_evidence_type, 'other'), v_ev, auth.uid(), v_key)
      RETURNING * INTO p;
      v_created := true;
    ELSE
      UPDATE public.expert_permissions SET
        scope_note    = public.ff_patch_text(_scope_note, scope_note),
        granted_on    = COALESCE(_granted_on, granted_on),
        expires_on    = CASE WHEN COALESCE(_clear_expires_on, false) THEN NULL ELSE COALESCE(_expires_on, expires_on) END,
        evidence_type = COALESCE(_evidence_type, evidence_type),
        evidence_url  = COALESCE(v_ev, evidence_url),
        recorded_by   = auth.uid(),
        record_key    = COALESCE(record_key, v_key)
      WHERE id = p.id
      RETURNING * INTO p;
    END IF;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The permission is not valid (type, evidence type and dates are checked; the end date cannot be before the start date).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This permission was recorded by someone else at the same moment, or the key is already used. Try again.');
  END;
  RETURN jsonb_build_object('permission', to_jsonb(p) || jsonb_build_object(
      'is_active', (p.status = 'granted' AND p.granted_on <= CURRENT_DATE AND (p.expires_on IS NULL OR p.expires_on >= CURRENT_DATE)),
      'is_expired', (p.status = 'granted' AND p.expires_on IS NOT NULL AND p.expires_on < CURRENT_DATE)),
    'created', v_created);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_hidden text[] := ARRAY['credentials_notes', 'cost_per_month', 'affiliate_url', 'full_content'];
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) - v_hidden END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) - v_hidden END;
  v_client uuid := COALESCE((v_new ->> 'client_id')::uuid, (v_old ->> 'client_id')::uuid);
BEGIN
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (
    (SELECT c.id FROM public.clients c WHERE c.id = v_client),
    TG_TABLE_NAME,
    COALESCE((v_new ->> 'id')::uuid, (v_old ->> 'id')::uuid),
    TG_OP,
    auth.uid(),
    COALESCE(
      CASE WHEN auth.uid() IS NULL AND current_setting('app.ff_actor_kind', true) = 'expert' THEN 'expert' END,
      public.fulfillment_caller_kind(),
      CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END),
    v_old,
    v_new
  );
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fulfillment_audit() FROM PUBLIC, anon, authenticated;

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
    ('expert_image',          'authority_expert_images',   ARRAY['authority'],             true,  false, false, ARRAY[]::text[], NULL),
    -- History only (not verifiable through fulfillment_set_verification):
    ('expert_permission',     'expert_permissions',        ARRAY['authority'],             false, false, false, ARRAY[]::text[], NULL),
    ('expert_pitch',          'expert_pitches',            ARRAY['authority'],             false, false, false, ARRAY[]::text[], NULL),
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
    WHEN 'expert_pitches'            THEN 'expert_pitch'
  END;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_for_table(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ff_pitch_view(_client_id uuid, _pitch_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT (to_jsonb(p) - 'approved_text_hash') || jsonb_build_object(
    'expert_name', e.name,
    'outlet', o.outlet,
    'opportunity_title', o.title,
    'opportunity_kind', o.opportunity_kind,
    'provider', o.provider,
    'deadline', o.opportunity_deadline,
    'days_until_deadline', CASE WHEN o.opportunity_deadline IS NULL THEN NULL ELSE o.opportunity_deadline - CURRENT_DATE END,
    'is_overdue', (o.opportunity_deadline IS NOT NULL AND o.opportunity_deadline < CURRENT_DATE
                   AND p.stage IN ('matched', 'drafting', 'awaiting_approval', 'approved')),
    'approval_valid', (p.approved_text_hash IS NOT NULL AND p.approved_text_hash = public.ff_pitch_hash(p.draft_text)),
    'approved_by_name', (SELECT pr.name FROM public.profiles pr WHERE pr.id = p.approved_by),
    'standing_permission_active', public.fulfillment_expert_has_permission(p.client_id, p.entity_id, 'quote_without_per_pitch_approval'),
    'standing_permission_id', (SELECT pm.id FROM public.expert_permissions pm
        WHERE pm.client_id = p.client_id AND pm.entity_id = p.entity_id AND pm.permission_type = 'quote_without_per_pitch_approval'
          AND pm.status = 'granted' AND pm.granted_on <= CURRENT_DATE AND (pm.expires_on IS NULL OR pm.expires_on >= CURRENT_DATE)
        ORDER BY pm.created_at DESC LIMIT 1),
    'media_feature_verification', (SELECT mf.verification_status FROM public.media_features mf WHERE mf.client_id = p.client_id AND mf.id = p.media_feature_id)
  )
  FROM public.expert_pitches p
  JOIN public.authority_opportunities o ON o.client_id = p.client_id AND o.id = p.opportunity_id
  JOIN public.authority_entities e ON e.client_id = p.client_id AND e.id = p.entity_id
  WHERE p.client_id = _client_id AND p.id = _pitch_id
$$;
REVOKE ALL ON FUNCTION public.ff_pitch_view(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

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
    'approvals', '[]'::jsonb,
    'waiting_count', (SELECT count(*) FROM public.expert_pitches pt
                       WHERE pt.client_id = _client_id AND pt.entity_id = _entity_id AND pt.stage = 'awaiting_approval')
  )
$$;

CREATE OR REPLACE FUNCTION public.expert_portal_list_pitches(_token text, _session text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'read', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  RETURN jsonb_build_object('ok', true, 'pitches', public.ff_portal_pitches(r.o_client_id, r.o_entity_id),
    'waiting_count', (SELECT count(*) FROM public.expert_pitches pt WHERE pt.client_id = r.o_client_id AND pt.entity_id = r.o_entity_id AND pt.stage = 'awaiting_approval'));
END $$;

CREATE OR REPLACE FUNCTION public.ff_portal_pitch_run(_client_id uuid, _entity_id uuid, _pitch_id uuid, _action text, _args jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF _pitch_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.expert_pitches p
        WHERE p.id = _pitch_id AND p.client_id = _client_id AND p.entity_id = _entity_id AND p.stage <> 'withdrawn') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  BEGIN
    PERFORM public.ff_pitch_apply(_client_id, _pitch_id, _action, 'expert', _args);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.ff_actor_kind', '', true);
    IF SQLERRM LIKE 'FF|CONFLICT|%' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'changed');
    ELSIF SQLERRM LIKE 'FF|%' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array(
        CASE WHEN SQLERRM LIKE '%Type your name%' THEN 'typed_name' WHEN SQLERRM LIKE '%notes%' THEN 'expert_input'
             WHEN SQLERRM LIKE '%wording%' THEN 'draft_text' WHEN SQLERRM LIKE '%reason%' THEN 'reason' ELSE 'pitch' END));
    END IF;
    RAISE;
  END;
  PERFORM set_config('app.ff_actor_kind', '', true);
  RETURN jsonb_build_object('ok', true,
    'pitch', (SELECT x -> 0 FROM public.ff_portal_pitches(_client_id, _entity_id, _pitch_id) x),
    'waiting_count', (SELECT count(*) FROM public.expert_pitches pt WHERE pt.client_id = _client_id AND pt.entity_id = _entity_id AND pt.stage = 'awaiting_approval'));
END $$;
REVOKE ALL ON FUNCTION public.ff_portal_pitch_run(uuid, uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fulfillment_save_pitch_draft(
  _client_id uuid, _pitch_id uuid, _draft_text text, _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  r jsonb;
BEGIN
  PERFORM public.ff_pitch_check(_client_id, _pitch_id, _expected_updated_at);
  r := public.ff_pitch_apply(_client_id, _pitch_id, 'save_draft', v_kind, jsonb_build_object('draft_text', _draft_text));
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, _pitch_id), 'changed', r -> 'changed', 'approval_voided', r -> 'voided');
END $$;
REVOKE ALL ON FUNCTION public.fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.expert_portal_list_pitches(text, text) TO service_role;

DROP FUNCTION IF EXISTS public.ff_portal_waiting(uuid, uuid);
DROP FUNCTION IF EXISTS public.ff_knowledge_apply(uuid, uuid, text, text, jsonb);
DROP FUNCTION IF EXISTS public.ff_knowledge_view(uuid, uuid);
DROP FUNCTION IF EXISTS public.ff_knowledge_check(uuid, uuid, timestamptz);
DROP FUNCTION IF EXISTS public.ff_interview_view(uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.ff_interview_log(uuid, text, uuid, text);
DROP FUNCTION IF EXISTS public.ff_interview_recording_allowed(uuid, uuid);
DROP FUNCTION IF EXISTS public.ff_excerpt_in_transcript(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.ff_norm_text(text);

-- 3. The column on pitches, then the tables
ALTER TABLE public.expert_pitches DROP CONSTRAINT IF EXISTS expert_pitches_knowledge_ids;
ALTER TABLE public.expert_pitches DROP COLUMN IF EXISTS knowledge_item_ids;
DROP TABLE IF EXISTS public.expert_knowledge_items;
DROP TABLE IF EXISTS public.expert_interviews;
DROP FUNCTION IF EXISTS public.ff_knowledge_guard();
DROP FUNCTION IF EXISTS public.ff_knowledge_hash(text);

-- 4. The permission type goes back to the earlier list
UPDATE public.expert_permissions p SET permission_type = 'other',
       scope_note = left(COALESCE(NULLIF(p.scope_note || ' ', ' '), '') || '(was: interview recording)', 1000)
 WHERE p.permission_type = 'interview_recording'
   AND NOT EXISTS (SELECT 1 FROM public.expert_permissions o
                    WHERE o.client_id = p.client_id AND o.entity_id = p.entity_id AND o.permission_type = 'other' AND o.status = 'granted' AND p.status = 'granted');
DELETE FROM public.expert_permissions WHERE permission_type = 'interview_recording';
ALTER TABLE public.expert_permissions DROP CONSTRAINT IF EXISTS expert_permissions_type;
ALTER TABLE public.expert_permissions ADD CONSTRAINT expert_permissions_type CHECK (permission_type IN
  ('name_and_likeness', 'quote_without_per_pitch_approval', 'ghostwritten_byline', 'headshot_use', 'topics_off_limits', 'other'));

-- 5. The bucket (only when empty)
SET LOCAL storage.allow_delete_query = 'true';
DELETE FROM storage.buckets b WHERE b.id = 'expert-interviews' AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'expert-interviews');
