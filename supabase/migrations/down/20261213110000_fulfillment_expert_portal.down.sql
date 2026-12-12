-- Down for 20261213110000_fulfillment_expert_portal.
-- Removes the approvals links, their sessions, attempts and hits, the portal functions and the
-- trigger, and restores fulfillment_audit() and fulfillment_expert_overview() as they were.
-- Lost: every link, setup code, password hash and session (experts would need new ones).
-- Edits experts made through their link are ordinary records and are kept, as is the audit log.

DROP TRIGGER IF EXISTS authority_entities_portal_link ON public.authority_entities;

DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND (p.proname LIKE 'expert\_portal\_%' OR p.proname LIKE 'ff\_portal\_%'
                   OR p.proname IN ('fulfillment_get_expert_portal_link', 'fulfillment_regenerate_expert_portal_link',
                                    'fulfillment_revoke_expert_portal_link', 'fulfillment_reset_expert_portal_password')) LOOP
    EXECUTE 'DROP FUNCTION ' || f.sig;
  END LOOP;
END $$;

DROP TABLE IF EXISTS public.expert_portal_attempts;
DROP TABLE IF EXISTS public.expert_portal_sessions;
DROP TABLE IF EXISTS public.expert_portal_link_hits;
DROP TABLE IF EXISTS public.expert_portal_links;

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
    COALESCE(public.fulfillment_caller_kind(), CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END),
    v_old,
    v_new
  );
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fulfillment_audit() FROM PUBLIC, anon, authenticated;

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
