-- The agent can read a client's locations, add one, and fill in what is missing.
--
-- client_locations is readable only by people (has_client_access), and
-- fulfillment_update_client_context is people-only. These two functions give
-- agent accounts a narrower way in, for the clients they are assigned:
--   * fulfillment_list_client_locations: read.
--   * fulfillment_save_client_location: add a location, or fill blank fields.
--     An agent cannot replace a name, address, phone, hours or Place ID that is
--     already on record (APPROVAL_REQUIRED), delete, or change which location is
--     primary. A verifier agent cannot write at all.
-- People keep the Locations card; they may use these functions too.
-- Every change is logged by the table's own audit trigger. No table changes.
--
-- Down: supabase/migrations/down/20261223100000_fulfillment_client_locations_agent.down.sql
-- Test: supabase/migrations/tests/20261223100000_fulfillment_client_locations_agent.test.sql

CREATE OR REPLACE FUNCTION public.fulfillment_list_client_locations(_client_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  RETURN jsonb_build_object(
    'locations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.id, 'label', l.label, 'is_primary', l.is_primary, 'business_name', l.business_name,
        'phone', l.phone, 'email', l.email, 'address_line1', l.address_line1, 'address_line2', l.address_line2,
        'city', l.city, 'state', l.state, 'postal_code', l.postal_code, 'country', l.country,
        'hours', l.hours, 'hours_note', l.hours_note, 'google_place_id', l.google_place_id,
        'notes', l.notes, 'updated_at', l.updated_at) ORDER BY l.is_primary DESC, l.label, l.id)
      FROM public.client_locations l WHERE l.client_id = _client_id), '[]'::jsonb),
    'can_write', COALESCE(public.ff_agent_role(), 'person') <> 'verifier');
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_save_client_location(_client_id uuid, _values jsonb, _location_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  c_text constant text[] := ARRAY['label', 'business_name', 'phone', 'email', 'address_line1', 'address_line2', 'city', 'state',
                                  'postal_code', 'country', 'hours_note', 'google_place_id', 'notes'];
  v_agent boolean := public.fulfillment_caller_kind() = 'agent';
  v_clean jsonb := '{}'::jsonb;
  v_old jsonb;
  v_place text;
  loc public.client_locations;
  k text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  IF public.ff_agent_role() = 'verifier' THEN
    PERFORM public.ff_fail('FORBIDDEN', 'A QA account checks work and cannot change records.');
  END IF;
  IF _values IS NULL OR jsonb_typeof(_values) <> 'object' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'values must be an object of fields.');
  END IF;

  FOR k IN SELECT jsonb_object_keys(_values) LOOP
    IF k = 'hours' THEN
      IF jsonb_typeof(_values -> k) <> 'object' OR pg_column_size(_values -> k) > 4096 THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Hours must be an object of days, for example {"mon":[{"open":"08:00","close":"17:00"}]}.');
      END IF;
      v_clean := v_clean || jsonb_build_object(k, _values -> k);
    ELSIF k = ANY (c_text) THEN
      IF jsonb_typeof(_values -> k) <> 'string' OR length(_values ->> k) > (CASE WHEN k = 'notes' THEN 2000 ELSE 300 END) THEN
        PERFORM public.ff_fail('INVALID_INPUT', format('%s must be text of a reasonable length.', k));
      END IF;
      -- An empty text means "nothing to say", never "clear this".
      IF btrim(_values ->> k) <> '' THEN v_clean := v_clean || jsonb_build_object(k, btrim(_values ->> k)); END IF;
    ELSE
      PERFORM public.ff_fail('INVALID_INPUT', format('%s cannot be set. Fields: %s, hours.', k, array_to_string(c_text, ', ')));
    END IF;
  END LOOP;

  v_place := v_clean ->> 'google_place_id';
  IF v_place IS NOT NULL AND v_place !~ '^[A-Za-z0-9_-]{10,255}$' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'That is not a Google Place ID. Use find_google_listing to look it up.');
  END IF;
  IF v_place IS NOT NULL AND EXISTS (SELECT 1 FROM public.client_locations l
       WHERE l.client_id = _client_id AND l.google_place_id = v_place AND l.id IS DISTINCT FROM _location_id) THEN
    PERFORM public.ff_fail('CONFLICT', 'Another location of this client already has this Google Place ID.');
  END IF;
  IF v_clean - 'label' - 'country' = '{}'::jsonb AND (_location_id IS NULL OR NOT v_clean ? 'label') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give at least an address, a phone, hours or a Google Place ID.');
  END IF;

  IF _location_id IS NULL THEN
    IF NOT v_clean ? 'label' THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A new location needs a label, such as the town or "Main location".');
    END IF;
    IF EXISTS (SELECT 1 FROM public.client_locations l WHERE l.client_id = _client_id AND lower(l.label) = lower(v_clean ->> 'label')) THEN
      PERFORM public.ff_fail('CONFLICT', 'This client already has a location with that label. Give its location_id to add to it.');
    END IF;
    INSERT INTO public.client_locations (client_id, label) VALUES (_client_id, v_clean ->> 'label') RETURNING * INTO loc;
  ELSE
    SELECT * INTO loc FROM public.client_locations WHERE id = _location_id AND client_id = _client_id FOR UPDATE;
    IF loc.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The location was not found for this client.'); END IF;
    IF v_agent THEN
      v_old := to_jsonb(loc);
      FOR k IN SELECT jsonb_object_keys(v_clean) LOOP
        IF v_old -> k IS DISTINCT FROM v_clean -> k AND COALESCE(v_old ->> k, '') NOT IN ('', '{}') THEN
          PERFORM public.ff_fail('APPROVAL_REQUIRED',
            format('%s is already on record for this location. A person changes it, on the Locations card.', k));
        END IF;
      END LOOP;
    END IF;
  END IF;

  UPDATE public.client_locations SET
    label           = COALESCE(v_clean ->> 'label', label),
    business_name   = COALESCE(v_clean ->> 'business_name', business_name),
    phone           = COALESCE(v_clean ->> 'phone', phone),
    email           = COALESCE(v_clean ->> 'email', email),
    address_line1   = COALESCE(v_clean ->> 'address_line1', address_line1),
    address_line2   = COALESCE(v_clean ->> 'address_line2', address_line2),
    city            = COALESCE(v_clean ->> 'city', city),
    state           = COALESCE(v_clean ->> 'state', state),
    postal_code     = COALESCE(v_clean ->> 'postal_code', postal_code),
    country         = COALESCE(v_clean ->> 'country', country),
    hours           = COALESCE(v_clean -> 'hours', hours),
    hours_note      = COALESCE(v_clean ->> 'hours_note', hours_note),
    google_place_id = COALESCE(v_place, google_place_id),
    notes           = COALESCE(v_clean ->> 'notes', notes)
  WHERE id = loc.id RETURNING * INTO loc;

  RETURN jsonb_build_object('location', to_jsonb(loc) - 'client_id', 'created', _location_id IS NULL);
END $$;

REVOKE ALL ON FUNCTION public.fulfillment_list_client_locations(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_save_client_location(uuid, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_client_locations(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_client_location(uuid, jsonb, uuid) TO authenticated;
