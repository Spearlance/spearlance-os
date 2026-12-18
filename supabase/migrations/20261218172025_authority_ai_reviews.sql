-- The ledger stays private. A review applies only to the exact revision and
-- source the agent checked, and does not grant a human verification status.
CREATE OR REPLACE FUNCTION public.fulfillment_authority_ai_reviews(_client_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR _client_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.fulfillment_module_client_ids('authority') AS ac(client_id)
    WHERE ac.client_id = _client_id
  ) THEN
    RETURN '{}'::jsonb;
  END IF;

  RETURN (
    WITH records(kind, record_type, id, updated_at, source_url, verification_status, verified_by) AS (
      SELECT 'entity', 'authority_entity', id, updated_at, source_url, verification_status, verified_by
      FROM public.authority_entities WHERE client_id = _client_id
      UNION ALL
      SELECT 'profile', 'authority_profile', id, updated_at, source_url, verification_status, verified_by
      FROM public.authority_entity_profiles WHERE client_id = _client_id
      UNION ALL
      SELECT 'membership', 'authority_membership', id, updated_at, source_url, verification_status, verified_by
      FROM public.authority_memberships WHERE client_id = _client_id
      UNION ALL
      SELECT 'credential', 'authority_credential', id, updated_at, source_url, verification_status, verified_by
      FROM public.authority_credentials WHERE client_id = _client_id
      UNION ALL
      SELECT 'citation', 'business_citation', id, updated_at, source_url, verification_status, verified_by
      FROM public.business_citations WHERE client_id = _client_id
      UNION ALL
      SELECT 'maps_listing', 'maps_listing', id, updated_at, source_url, verification_status, verified_by
      FROM public.maps_listings WHERE client_id = _client_id
      UNION ALL
      SELECT 'media_feature', 'media_feature', id, updated_at, source_url, verification_status, verified_by
      FROM public.media_features WHERE client_id = _client_id
      UNION ALL
      SELECT 'backlink', 'backlink', id, updated_at, source_url, verification_status, verified_by
      FROM public.backlinks WHERE client_id = _client_id
    )
    SELECT coalesce(jsonb_object_agg(r.kind || ':' || r.id::text, jsonb_build_object(
      'evidenceUrl', h.source_url,
      'reviewedAt', h.created_at,
      'reviewNote', btrim(substr(h.note, length('AI verified | ') + 1))
    )), '{}'::jsonb)
    FROM records AS r
    JOIN LATERAL (
      SELECT v.actor_kind, v.source_url, v.note, v.created_at, v.verification_status
      FROM public.fulfillment_verifications AS v
      WHERE v.client_id = _client_id AND v.record_type = r.record_type AND v.record_id = r.id
      ORDER BY v.created_at DESC, v.id DESC
      LIMIT 1
    ) AS h ON h.created_at = r.updated_at AND h.source_url = r.source_url
           AND h.verification_status = r.verification_status
    WHERE r.verified_by IS NULL AND r.verification_status IN ('provider_reported', 'self_reported')
      AND r.source_url ~* '^https?://[^[:space:]]+$'
      AND h.actor_kind = 'agent' AND h.note LIKE 'AI verified | _%'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fulfillment_authority_ai_reviews(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_authority_ai_reviews(uuid) TO authenticated;
