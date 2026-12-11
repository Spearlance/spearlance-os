-- Fulfillment Phase 11: expert interviews, transcripts and the verified knowledge base.
--
-- A recording or a transcript from ANY tool is attached to the expert's record. Transcripts are kept. Audio and video
-- are deleted after 90 days: media_delete_after holds the date, and a people-only function removes what has expired
-- (nothing is scheduled; a person presses "Remove expired audio"). Our agents may read transcripts of the clients
-- they are assigned to and PROPOSE knowledge items (facts, opinions, stories, statistics, processes, quotes) from them.
--
-- THE RULE: a statement may be used in a pitch only when BOTH a person on the Spearlance team (admin or FMM) has
-- confirmed it AND the expert has confirmed it on their own page. Either side can reject. Any change to the
-- statement text clears both confirmations. An agent can never confirm, by any path (typed function, table or API).
-- An expert may correct the wording on their page: the team then has to confirm the expert's own wording.
--
-- No call to any transcription or AI provider is made anywhere in this phase. A transcript is supplied as text
-- (pasted or read from a .txt/.vtt/.srt/.md file); an audio or video file is only stored, with
-- transcript_status = 'awaiting_transcription'. Interviews are recorded only where the expert has an active
-- interview_recording permission (added here as a superset of the permission types).
--
-- What is added (all additive; no existing value is removed or narrowed)
--   * permission type interview_recording
--   * private bucket expert-interviews (500 MB, audio and video only; NO policy: service role and signed URLs only)
--   * tables expert_interviews and expert_knowledge_items (RLS read under the Authority module; writes only through
--     SECURITY DEFINER functions; audit and updated_at triggers; a guard trigger on the knowledge table)
--   * expert_pitches.knowledge_item_ids (the statements a draft relies on) and unverified_knowledge_count on the pitch view
--   * typed functions for staff and agents, the people-only review / media / purge functions
--   * portal functions expert_portal_list_knowledge and expert_portal_review_knowledge (service_role only)
--   * ff_portal_profile.waiting_count now counts pitches AND knowledge items (waiting_pitches, waiting_knowledge too)
--   * record types expert_interview and expert_knowledge_item (supersets of the 20261213140000 definitions)
--   * fulfillment_audit() no longer copies transcript_text into the audit log (it is far too large and is kept in the row)
--
-- Applied to Dev only. Production needs a separate approval.
-- Down: supabase/migrations/down/20261213150000_fulfillment_expert_interviews.down.sql
-- Test: supabase/migrations/tests/20261213150000_fulfillment_expert_interviews.test.sql
-- Requires: 20261213140000_fulfillment_expert_pitches.sql (and everything before it).

-- ---------------------------------------------------------------------------
-- 1. The recording permission (superset of the earlier list)
-- ---------------------------------------------------------------------------
ALTER TABLE public.expert_permissions DROP CONSTRAINT IF EXISTS expert_permissions_type;
ALTER TABLE public.expert_permissions ADD CONSTRAINT expert_permissions_type CHECK (permission_type IN
  ('name_and_likeness', 'quote_without_per_pitch_approval', 'ghostwritten_byline', 'headshot_use', 'topics_off_limits', 'other',
   'interview_recording'));

-- Same function as 20261213100000 with the new type in its list.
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
     ('name_and_likeness', 'quote_without_per_pitch_approval', 'ghostwritten_byline', 'headshot_use', 'topics_off_limits', 'other',
      'interview_recording') THEN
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

-- ---------------------------------------------------------------------------
-- 2. The private bucket for recordings
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('expert-interviews', 'expert-interviews', false, 524288000, ARRAY[
  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg', 'audio/aac',
  'video/mp4', 'video/quicktime', 'video/webm'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 524288000, allowed_mime_types = ARRAY[
  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg', 'audio/aac',
  'video/mp4', 'video/quicktime', 'video/webm'];
-- Deliberately NO policy on storage.objects for this bucket: only the service role (Edge Functions) can read or write it.

-- ---------------------------------------------------------------------------
-- 3. Interviews
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expert_interviews (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id           uuid NOT NULL,
  title               text NOT NULL,
  interview_date      date,
  interviewer_name    text,
  format              text NOT NULL DEFAULT 'call',
  topics              text[] NOT NULL DEFAULT ARRAY[]::text[],
  status              text NOT NULL DEFAULT 'completed',
  transcript_text     text,
  transcript_source   text,
  transcript_status   text NOT NULL DEFAULT 'none',
  media_path          text,
  media_mime          text,
  media_bytes         bigint,
  media_uploaded_at   timestamptz,
  media_delete_after  date,
  media_purged_at     timestamptz,
  notes               text,
  data_source         text,
  record_key          text,
  created_by_kind     text,
  created_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expert_interviews_tenant_key UNIQUE (client_id, id),
  CONSTRAINT expert_interviews_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT expert_interviews_title CHECK (char_length(btrim(title)) BETWEEN 1 AND 300),
  CONSTRAINT expert_interviews_interviewer CHECK (interviewer_name IS NULL OR char_length(interviewer_name) <= 200),
  CONSTRAINT expert_interviews_notes CHECK (notes IS NULL OR char_length(notes) <= 10000),
  CONSTRAINT expert_interviews_format CHECK (format IN ('call', 'video', 'in_person', 'written', 'other')),
  CONSTRAINT expert_interviews_status CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  CONSTRAINT expert_interviews_topics CHECK (cardinality(topics) <= 30),
  CONSTRAINT expert_interviews_transcript_size CHECK (transcript_text IS NULL OR char_length(transcript_text) BETWEEN 1 AND 500000),
  CONSTRAINT expert_interviews_transcript_source CHECK (transcript_source IS NULL OR transcript_source IN ('pasted', 'uploaded_file', 'transcribed')),
  CONSTRAINT expert_interviews_transcript_status CHECK (transcript_status IN ('none', 'awaiting_transcription', 'ready')),
  CONSTRAINT expert_interviews_transcript_together CHECK ((transcript_status = 'ready') = (transcript_text IS NOT NULL)
    AND (transcript_text IS NULL) = (transcript_source IS NULL)),
  CONSTRAINT expert_interviews_media_mime CHECK (media_mime IS NULL OR media_mime IN
    ('audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg', 'audio/aac',
     'video/mp4', 'video/quicktime', 'video/webm')),
  CONSTRAINT expert_interviews_media_bytes CHECK (media_bytes IS NULL OR media_bytes BETWEEN 1 AND 524288000),
  CONSTRAINT expert_interviews_media_path CHECK (media_path IS NULL OR (media_mime IS NOT NULL AND media_path ~
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp3|m4a|wav|webm|ogg|aac|mp4|mov)$')),
  CONSTRAINT expert_interviews_media_dates CHECK ((media_uploaded_at IS NULL) = (media_delete_after IS NULL)),
  CONSTRAINT expert_interviews_media_purged CHECK ((media_purged_at IS NULL OR media_path IS NULL)
    AND (media_path IS NOT NULL OR media_uploaded_at IS NULL OR media_purged_at IS NOT NULL)),
  CONSTRAINT expert_interviews_awaiting CHECK (transcript_status <> 'awaiting_transcription'
    OR (media_path IS NOT NULL AND media_uploaded_at IS NOT NULL)),
  CONSTRAINT expert_interviews_created_by_kind CHECK (created_by_kind IS NULL OR created_by_kind IN ('admin', 'fmm', 'agent'))
);
CREATE UNIQUE INDEX IF NOT EXISTS expert_interviews_path_key ON public.expert_interviews (media_path) WHERE media_path IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS expert_interviews_client_record_key ON public.expert_interviews (client_id, record_key) WHERE record_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_expert_interviews_entity ON public.expert_interviews (client_id, entity_id, interview_date DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_expert_interviews_expiring ON public.expert_interviews (client_id, media_delete_after) WHERE media_path IS NOT NULL;
COMMENT ON TABLE public.expert_interviews IS
  'One interview (or written Q and A) with one expert. The transcript text is kept; audio or video lives in the private bucket expert-interviews and is deleted after 90 days (media_delete_after). Writes only through SECURITY DEFINER functions.';
COMMENT ON COLUMN public.expert_interviews.media_path IS 'Path inside the private bucket expert-interviews. Never returned by any API or shown on a screen; people get a short-lived signed URL.';
COMMENT ON COLUMN public.expert_interviews.notes IS 'Our own notes. People only: no agent and never the expert.';
COMMENT ON COLUMN public.expert_interviews.transcript_text IS 'The transcript as text, supplied by a person or an agent (pasted or read from a text file). Not copied into the audit log.';

DROP TRIGGER IF EXISTS expert_interviews_expert_only ON public.expert_interviews;
CREATE TRIGGER expert_interviews_expert_only BEFORE INSERT OR UPDATE OF client_id, entity_id ON public.expert_interviews
  FOR EACH ROW EXECUTE FUNCTION public.ff_require_expert_entity();
DROP TRIGGER IF EXISTS update_expert_interviews_updated_at ON public.expert_interviews;
CREATE TRIGGER update_expert_interviews_updated_at BEFORE UPDATE ON public.expert_interviews
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS expert_interviews_audit ON public.expert_interviews;
CREATE TRIGGER expert_interviews_audit AFTER INSERT OR UPDATE OR DELETE ON public.expert_interviews
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

REVOKE ALL ON public.expert_interviews FROM PUBLIC, anon, authenticated;
-- Column grant: notes (people only, through the typed function) and media_path are never readable straight from the table.
GRANT SELECT (id, client_id, entity_id, title, interview_date, interviewer_name, format, topics, status, transcript_text,
  transcript_source, transcript_status, media_mime, media_bytes, media_uploaded_at, media_delete_after, media_purged_at,
  data_source, record_key, created_by_kind, created_by, created_at, updated_at) ON public.expert_interviews TO authenticated;
ALTER TABLE public.expert_interviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authority staff can read" ON public.expert_interviews;
CREATE POLICY "Authority staff can read" ON public.expert_interviews FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('authority')));

-- ---------------------------------------------------------------------------
-- 4. Knowledge items
-- ---------------------------------------------------------------------------
-- The one text hash for a statement: sha256 of the lower-cased text with whitespace collapsed (two spellings of the same
-- sentence are one statement).
CREATE OR REPLACE FUNCTION public.ff_knowledge_hash(_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$ SELECT encode(sha256(convert_to(lower(regexp_replace(btrim(COALESCE(_text, '')), '\s+', ' ', 'g')), 'UTF8')), 'hex') $$;
REVOKE ALL ON FUNCTION public.ff_knowledge_hash(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.expert_knowledge_items (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id             uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_id             uuid NOT NULL,
  interview_id          uuid,
  statement             text NOT NULL,
  topic                 text,
  item_type             text NOT NULL DEFAULT 'fact',
  source_excerpt        text,
  source_offset         integer,
  sensitivity           text NOT NULL DEFAULT 'public',
  team_status           text NOT NULL DEFAULT 'proposed',
  team_confirmed_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  team_confirmed_at     timestamptz,
  expert_status         text NOT NULL DEFAULT 'not_asked',
  expert_asked_at       timestamptz,
  expert_confirmed_at   timestamptz,
  expert_confirmed_name text,
  reject_reason         text,
  rejected_by           text,
  rejected_at           timestamptz,
  proposed_by_kind      text NOT NULL,
  last_edited_by_kind   text,
  statement_hash        text NOT NULL,
  is_usable             boolean GENERATED ALWAYS AS (team_status = 'confirmed' AND expert_status = 'confirmed' AND sensitivity <> 'never') STORED,
  data_source           text,
  record_key            text,
  created_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expert_knowledge_items_tenant_key UNIQUE (client_id, id),
  CONSTRAINT expert_knowledge_items_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT expert_knowledge_items_interview_fk FOREIGN KEY (client_id, interview_id)
    REFERENCES public.expert_interviews (client_id, id) ON DELETE SET NULL (interview_id),
  CONSTRAINT expert_knowledge_items_unique_statement UNIQUE (client_id, entity_id, statement_hash),
  CONSTRAINT expert_knowledge_items_statement CHECK (char_length(btrim(statement)) BETWEEN 1 AND 4000),
  CONSTRAINT expert_knowledge_items_topic CHECK (topic IS NULL OR char_length(topic) <= 200),
  CONSTRAINT expert_knowledge_items_type CHECK (item_type IN ('fact', 'opinion', 'story', 'statistic', 'process', 'quote')),
  CONSTRAINT expert_knowledge_items_excerpt CHECK (source_excerpt IS NULL OR char_length(source_excerpt) <= 4000),
  CONSTRAINT expert_knowledge_items_offset CHECK (source_offset IS NULL OR source_offset >= 0),
  CONSTRAINT expert_knowledge_items_sensitivity CHECK (sensitivity IN ('public', 'ask_first', 'never')),
  CONSTRAINT expert_knowledge_items_team_status CHECK (team_status IN ('proposed', 'confirmed', 'rejected')),
  CONSTRAINT expert_knowledge_items_expert_status CHECK (expert_status IN ('not_asked', 'awaiting', 'confirmed', 'rejected')),
  CONSTRAINT expert_knowledge_items_team_together CHECK ((team_status = 'confirmed') = (team_confirmed_at IS NOT NULL)),
  CONSTRAINT expert_knowledge_items_expert_together CHECK ((expert_status = 'confirmed') = (expert_confirmed_at IS NOT NULL)
    AND (expert_status = 'confirmed') = (expert_confirmed_name IS NOT NULL)),
  CONSTRAINT expert_knowledge_items_name CHECK (expert_confirmed_name IS NULL OR char_length(btrim(expert_confirmed_name)) BETWEEN 2 AND 200),
  CONSTRAINT expert_knowledge_items_reject_reason CHECK (reject_reason IS NULL OR char_length(reject_reason) <= 2000),
  CONSTRAINT expert_knowledge_items_rejected_by CHECK (rejected_by IS NULL OR rejected_by IN ('team', 'expert')),
  CONSTRAINT expert_knowledge_items_proposed_by CHECK (proposed_by_kind IN ('admin', 'fmm', 'agent')),
  CONSTRAINT expert_knowledge_items_edited_by CHECK (last_edited_by_kind IS NULL OR last_edited_by_kind IN ('admin', 'fmm', 'agent', 'expert')),
  CONSTRAINT expert_knowledge_items_hash_shape CHECK (statement_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX IF NOT EXISTS idx_expert_knowledge_items_entity ON public.expert_knowledge_items (client_id, entity_id, team_status, expert_status);
CREATE INDEX IF NOT EXISTS idx_expert_knowledge_items_interview ON public.expert_knowledge_items (client_id, interview_id);
CREATE UNIQUE INDEX IF NOT EXISTS expert_knowledge_items_client_record_key ON public.expert_knowledge_items (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.expert_knowledge_items IS
  'A statement an expert said or holds, proposed from a transcript. Usable in a pitch only when the team AND the expert have both confirmed it (is_usable). Changing the statement clears both confirmations. Changes go through ff_knowledge_apply only; an agent can never confirm.';
COMMENT ON COLUMN public.expert_knowledge_items.is_usable IS 'True only when team_status and expert_status are both confirmed and sensitivity is not never.';

-- The guard: the rules hold on the table itself, whoever writes.
CREATE OR REPLACE FUNCTION public.ff_knowledge_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_expert boolean := current_setting('app.ff_actor_kind', true) = 'expert';
  v_kind text := public.fulfillment_caller_kind();
  v_person boolean;
  v_text_changed boolean;
BEGIN
  v_person := COALESCE(v_kind, '') IN ('admin', 'fmm');
  NEW.statement_hash := public.ff_knowledge_hash(NEW.statement);

  -- The interview, when given, belongs to the same expert.
  IF NEW.interview_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.interview_id IS DISTINCT FROM OLD.interview_id) THEN
    IF NOT EXISTS (SELECT 1 FROM public.expert_interviews i WHERE i.client_id = NEW.client_id AND i.id = NEW.interview_id AND i.entity_id = NEW.entity_id) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The interview was not found for this expert.');
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.team_status <> 'proposed' OR NEW.expert_status <> 'not_asked' OR NEW.team_confirmed_at IS NOT NULL OR NEW.expert_confirmed_at IS NOT NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A statement always starts as proposed and not yet asked of the expert.');
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.client_id <> OLD.client_id OR NEW.entity_id <> OLD.entity_id THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A statement cannot be moved to another client or expert.');
  END IF;
  IF NEW.interview_id IS DISTINCT FROM OLD.interview_id AND NEW.interview_id IS NOT NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A statement cannot be moved to another interview.');
  END IF;

  -- A statement that can no longer be used (sensitivity never) is not waiting on the expert.
  IF NEW.sensitivity = 'never' AND NEW.expert_status = 'awaiting' THEN
    NEW.expert_status := 'not_asked'; NEW.expert_asked_at := NULL;
  END IF;

  v_text_changed := NEW.statement IS DISTINCT FROM OLD.statement;
  IF v_text_changed THEN
    -- Any change to the words clears the team's confirmation and any rejection. The expert's confirmation is
    -- cleared too, except when the expert themselves changed the wording (then it is their own wording, confirmed).
    NEW.team_status := 'proposed'; NEW.team_confirmed_by := NULL; NEW.team_confirmed_at := NULL;
    NEW.reject_reason := NULL; NEW.rejected_by := NULL; NEW.rejected_at := NULL;
    IF v_expert THEN
      IF NEW.expert_status <> 'confirmed' OR NEW.expert_confirmed_at IS NULL OR NEW.expert_confirmed_name IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The expert''s corrected wording must come with their confirmation.');
      END IF;
    ELSE
      NEW.expert_status := 'not_asked'; NEW.expert_asked_at := NULL; NEW.expert_confirmed_at := NULL; NEW.expert_confirmed_name := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- The team's side.
  IF NEW.team_status IS DISTINCT FROM OLD.team_status THEN
    IF NOT ((OLD.team_status = 'proposed' AND NEW.team_status IN ('confirmed', 'rejected'))
         OR (OLD.team_status = 'confirmed' AND NEW.team_status = 'rejected')) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A statement cannot go from ' || OLD.team_status || ' to ' || NEW.team_status || ' (change its wording to start again).');
    END IF;
    IF NOT v_person THEN
      PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can confirm or reject a statement.');
    END IF;
    IF NEW.team_status = 'confirmed' AND (NEW.team_confirmed_at IS NULL OR NEW.team_confirmed_by IS DISTINCT FROM auth.uid()) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The confirmation must record who confirmed and when.');
    END IF;
  ELSIF NEW.team_confirmed_at IS DISTINCT FROM OLD.team_confirmed_at OR NEW.team_confirmed_by IS DISTINCT FROM OLD.team_confirmed_by THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The team''s confirmation cannot be edited.');
  END IF;

  -- The expert's side.
  IF NEW.expert_status IS DISTINCT FROM OLD.expert_status THEN
    IF OLD.expert_status IN ('not_asked', 'rejected') AND NEW.expert_status = 'awaiting' THEN
      IF NOT v_person THEN PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can ask the expert.'); END IF;
      IF NEW.team_status <> 'confirmed' THEN PERFORM public.ff_fail('INVALID_INPUT', 'Confirm the statement yourself before asking the expert.'); END IF;
      IF NEW.sensitivity = 'never' THEN PERFORM public.ff_fail('INVALID_INPUT', 'A statement marked never to use is not put to the expert.'); END IF;
    ELSIF OLD.expert_status = 'awaiting' AND NEW.expert_status = 'not_asked' THEN
      IF NOT (NEW.team_status = 'rejected' OR NEW.sensitivity = 'never') THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'A question to the expert is only withdrawn when the statement is rejected or marked never to use.');
      END IF;
    ELSIF (OLD.expert_status = 'awaiting' AND NEW.expert_status IN ('confirmed', 'rejected'))
       OR (OLD.expert_status = 'confirmed' AND NEW.expert_status = 'rejected') THEN
      IF NOT v_expert THEN
        PERFORM public.ff_fail('FORBIDDEN', 'Only the expert can confirm or reject a statement on their page.');
      END IF;
    ELSE
      PERFORM public.ff_fail('INVALID_INPUT', 'A statement cannot go from ' || OLD.expert_status || ' to ' || NEW.expert_status || ' for the expert.');
    END IF;
  ELSIF NEW.expert_confirmed_at IS DISTINCT FROM OLD.expert_confirmed_at OR NEW.expert_confirmed_name IS DISTINCT FROM OLD.expert_confirmed_name THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert''s confirmation cannot be edited.');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ff_knowledge_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS expert_knowledge_items_expert_only ON public.expert_knowledge_items;
CREATE TRIGGER expert_knowledge_items_expert_only BEFORE INSERT OR UPDATE OF client_id, entity_id ON public.expert_knowledge_items
  FOR EACH ROW EXECUTE FUNCTION public.ff_require_expert_entity();
DROP TRIGGER IF EXISTS expert_knowledge_items_guard ON public.expert_knowledge_items;
CREATE TRIGGER expert_knowledge_items_guard BEFORE INSERT OR UPDATE ON public.expert_knowledge_items
  FOR EACH ROW EXECUTE FUNCTION public.ff_knowledge_guard();
DROP TRIGGER IF EXISTS update_expert_knowledge_items_updated_at ON public.expert_knowledge_items;
CREATE TRIGGER update_expert_knowledge_items_updated_at BEFORE UPDATE ON public.expert_knowledge_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS expert_knowledge_items_audit ON public.expert_knowledge_items;
CREATE TRIGGER expert_knowledge_items_audit AFTER INSERT OR UPDATE OR DELETE ON public.expert_knowledge_items
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

REVOKE ALL ON public.expert_knowledge_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.expert_knowledge_items TO authenticated;
ALTER TABLE public.expert_knowledge_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authority staff can read" ON public.expert_knowledge_items;
CREATE POLICY "Authority staff can read" ON public.expert_knowledge_items FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('authority')));

-- Pitches say which statements the wording relies on.
ALTER TABLE public.expert_pitches ADD COLUMN IF NOT EXISTS knowledge_item_ids uuid[];
ALTER TABLE public.expert_pitches DROP CONSTRAINT IF EXISTS expert_pitches_knowledge_ids;
ALTER TABLE public.expert_pitches ADD CONSTRAINT expert_pitches_knowledge_ids CHECK (knowledge_item_ids IS NULL OR cardinality(knowledge_item_ids) <= 50);
COMMENT ON COLUMN public.expert_pitches.knowledge_item_ids IS 'The knowledge statements the draft relies on. Staff see a warning when any is not confirmed by both the team and the expert; the expert never sees this list.';

-- The audit log no longer receives the transcript (it stays in the row). Same function as 20261213110000 with one name added.
CREATE OR REPLACE FUNCTION public.fulfillment_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_hidden text[] := ARRAY['credentials_notes', 'cost_per_month', 'affiliate_url', 'full_content', 'transcript_text', 'media_path'];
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

-- History: record types (supersets of the 20261213140000 definitions).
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
    ('expert_interview',      'expert_interviews',         ARRAY['authority'],             false, false, true,  ARRAY[]::text[], NULL),
    ('expert_knowledge_item', 'expert_knowledge_items',    ARRAY['authority'],             false, false, false, ARRAY[]::text[], NULL),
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
    WHEN 'expert_interviews'         THEN 'expert_interview'
    WHEN 'expert_knowledge_items'    THEN 'expert_knowledge_item'
  END;
$$;
REVOKE ALL ON FUNCTION public.ff_record_type_for_table(text) FROM PUBLIC, anon, authenticated;

-- The pitch view also says which statements the wording relies on and how many are not yet usable.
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
    'knowledge_items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', k.id, 'statement', k.statement, 'topic', k.topic,
        'team_status', k.team_status, 'expert_status', k.expert_status, 'is_usable', k.is_usable) ORDER BY u.ord)
        FROM unnest(COALESCE(p.knowledge_item_ids, ARRAY[]::uuid[])) WITH ORDINALITY u(kid, ord)
        JOIN public.expert_knowledge_items k ON k.client_id = p.client_id AND k.id = u.kid), '[]'::jsonb),
    'unverified_knowledge_count', (SELECT count(*) FROM unnest(COALESCE(p.knowledge_item_ids, ARRAY[]::uuid[])) u(kid)
        WHERE NOT EXISTS (SELECT 1 FROM public.expert_knowledge_items k WHERE k.client_id = p.client_id AND k.id = u.kid AND k.is_usable)),
    'media_feature_verification', (SELECT mf.verification_status FROM public.media_features mf WHERE mf.client_id = p.client_id AND mf.id = p.media_feature_id)
  )
  FROM public.expert_pitches p
  JOIN public.authority_opportunities o ON o.client_id = p.client_id AND o.id = p.opportunity_id
  JOIN public.authority_entities e ON e.client_id = p.client_id AND e.id = p.entity_id
  WHERE p.client_id = _client_id AND p.id = _pitch_id
$$;
REVOKE ALL ON FUNCTION public.ff_pitch_view(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. ff_knowledge_apply: the ONE place a knowledge item changes
--    Internal: executable by nobody through the API. Callers (the typed functions below and the portal functions)
--    check the client, module and role first and pass the actor.
--    Actions: edit, team_confirm, team_reject, ask_expert, expert_confirm, expert_reject, expert_correct.
--    Repeating an action that already happened changes nothing.
-- ---------------------------------------------------------------------------
-- The text of a transcript with whitespace collapsed and lower-cased, for finding where an excerpt came from.
CREATE OR REPLACE FUNCTION public.ff_norm_text(_t text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$ SELECT lower(regexp_replace(btrim(COALESCE(_t, '')), '\s+', ' ', 'g')) $$;
REVOKE ALL ON FUNCTION public.ff_norm_text(text) FROM PUBLIC, anon, authenticated, service_role;

-- Is the excerpt (whitespace and case ignored) in the interview's transcript?
CREATE OR REPLACE FUNCTION public.ff_excerpt_in_transcript(_client_id uuid, _interview_id uuid, _excerpt text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT COALESCE((SELECT position(public.ff_norm_text(_excerpt) IN public.ff_norm_text(i.transcript_text)) > 0
                     FROM public.expert_interviews i WHERE i.client_id = _client_id AND i.id = _interview_id
                      AND i.transcript_text IS NOT NULL), false)
$$;
REVOKE ALL ON FUNCTION public.ff_excerpt_in_transcript(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ff_knowledge_apply(
  _client_id uuid, _item_id uuid, _action text, _actor text, _args jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  k public.expert_knowledge_items;
  k2 public.expert_knowledge_items;
  v_changed boolean := true;
  v_person boolean := _actor IN ('admin', 'fmm');
  v_staff boolean := _actor IN ('admin', 'fmm', 'agent');
  v_text text;
  v_name text;
  v_reason text;
  v_shown text;
  v_rank_old integer;
  v_rank_new integer;
BEGIN
  IF _actor NOT IN ('admin', 'fmm', 'agent', 'expert') THEN
    RAISE EXCEPTION 'ff_knowledge_apply: unknown actor';
  END IF;
  IF _actor = 'expert' THEN PERFORM set_config('app.ff_actor_kind', 'expert', true); END IF;

  SELECT * INTO k FROM public.expert_knowledge_items WHERE id = _item_id AND client_id = _client_id FOR UPDATE;
  IF k.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The statement was not found for this client.');
  END IF;

  BEGIN
    CASE _action
      -- -------------------------------------------------------------------------------------------
      WHEN 'edit' THEN
        IF NOT v_staff THEN PERFORM public.ff_fail('FORBIDDEN', 'Only the team or an agent edit a statement.'); END IF;
        v_text := CASE WHEN _args ? 'statement' THEN btrim(COALESCE(_args ->> 'statement', '')) ELSE k.statement END;
        IF char_length(v_text) NOT BETWEEN 1 AND 4000 THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'The statement must be between 1 and 4,000 characters.');
        END IF;
        IF _args ? 'sensitivity' THEN
          IF COALESCE(_args ->> 'sensitivity', '') NOT IN ('public', 'ask_first', 'never') THEN
            PERFORM public.ff_fail('INVALID_INPUT', 'Sensitivity is public, ask_first or never.');
          END IF;
          -- An agent can only make a statement MORE restricted, never loosen it.
          IF _actor = 'agent' THEN
            v_rank_old := array_position(ARRAY['public', 'ask_first', 'never'], k.sensitivity);
            v_rank_new := array_position(ARRAY['public', 'ask_first', 'never'], _args ->> 'sensitivity');
            IF v_rank_new < v_rank_old THEN
              PERFORM public.ff_fail('FORBIDDEN', 'An agent cannot loosen how a statement may be used. A person decides that.');
            END IF;
          END IF;
        END IF;
        IF _args ? 'source_excerpt' AND NULLIF(btrim(COALESCE(_args ->> 'source_excerpt', '')), '') IS NOT NULL AND k.interview_id IS NOT NULL
           AND NOT public.ff_excerpt_in_transcript(_client_id, k.interview_id, _args ->> 'source_excerpt') THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'That passage is not in the interview''s transcript.');
        END IF;
        k2 := k;
        k2.statement := v_text;
        IF _args ? 'topic' THEN k2.topic := NULLIF(btrim(COALESCE(_args ->> 'topic', '')), ''); END IF;
        IF _args ? 'item_type' THEN k2.item_type := COALESCE(_args ->> 'item_type', k.item_type); END IF;
        IF _args ? 'sensitivity' THEN k2.sensitivity := _args ->> 'sensitivity'; END IF;
        IF _args ? 'source_excerpt' THEN k2.source_excerpt := NULLIF(btrim(COALESCE(_args ->> 'source_excerpt', '')), ''); END IF;
        IF _args ? 'source_offset' THEN k2.source_offset := NULLIF(_args ->> 'source_offset', '')::integer; END IF;
        v_changed := (k2.statement, k2.topic, k2.item_type, k2.sensitivity, k2.source_excerpt, k2.source_offset)
          IS DISTINCT FROM (k.statement, k.topic, k.item_type, k.sensitivity, k.source_excerpt, k.source_offset);
        IF v_changed THEN
          UPDATE public.expert_knowledge_items SET
            statement = k2.statement, topic = k2.topic, item_type = k2.item_type, sensitivity = k2.sensitivity,
            source_excerpt = k2.source_excerpt, source_offset = k2.source_offset, last_edited_by_kind = _actor
           WHERE id = k.id RETURNING * INTO k;
        END IF;

      -- -------------------------------------------------------------------------------------------
      WHEN 'team_confirm' THEN
        IF NOT v_person THEN
          PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can confirm a statement. An agent cannot.');
        END IF;
        IF k.team_status = 'confirmed' THEN
          v_changed := false;
        ELSIF k.team_status <> 'proposed' THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'A rejected statement cannot be confirmed. Change its wording to start again.');
        ELSE
          UPDATE public.expert_knowledge_items SET team_status = 'confirmed', team_confirmed_by = auth.uid(), team_confirmed_at = now()
           WHERE id = k.id RETURNING * INTO k;
        END IF;

      -- -------------------------------------------------------------------------------------------
      WHEN 'team_reject' THEN
        IF NOT v_person THEN
          PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can reject a statement.');
        END IF;
        v_reason := NULLIF(btrim(COALESCE(_args ->> 'reason', '')), '');
        IF v_reason IS NOT NULL AND char_length(v_reason) > 2000 THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'The reason is too long.');
        END IF;
        IF k.team_status = 'rejected' THEN
          v_changed := false;
        ELSE
          UPDATE public.expert_knowledge_items SET
            team_status = 'rejected', team_confirmed_by = NULL, team_confirmed_at = NULL,
            reject_reason = v_reason, rejected_by = 'team', rejected_at = now(),
            expert_status = CASE WHEN expert_status = 'awaiting' THEN 'not_asked' ELSE expert_status END,
            expert_asked_at = CASE WHEN expert_status = 'awaiting' THEN NULL ELSE expert_asked_at END
           WHERE id = k.id RETURNING * INTO k;
        END IF;

      -- -------------------------------------------------------------------------------------------
      WHEN 'ask_expert' THEN
        IF NOT v_person THEN
          PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can ask the expert to confirm a statement.');
        END IF;
        IF k.team_status <> 'confirmed' THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'Confirm the statement yourself before asking the expert.');
        ELSIF k.sensitivity = 'never' THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'A statement marked never to use is not put to the expert.');
        ELSIF k.expert_status IN ('awaiting', 'confirmed') THEN
          v_changed := false;
        ELSE
          UPDATE public.expert_knowledge_items SET expert_status = 'awaiting', expert_asked_at = now(),
            reject_reason = CASE WHEN rejected_by = 'expert' THEN NULL ELSE reject_reason END,
            rejected_by = CASE WHEN rejected_by = 'expert' THEN NULL ELSE rejected_by END,
            rejected_at = CASE WHEN rejected_by = 'expert' THEN NULL ELSE rejected_at END
           WHERE id = k.id RETURNING * INTO k;
        END IF;

      -- -------------------------------------------------------------------------------------------
      WHEN 'expert_confirm' THEN
        IF _actor <> 'expert' THEN
          PERFORM public.ff_fail('FORBIDDEN', 'Only the expert can confirm a statement on their page.');
        END IF;
        v_name := btrim(COALESCE(_args ->> 'typed_name', ''));
        IF char_length(v_name) NOT BETWEEN 2 AND 200 THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'Type your name to confirm.');
        END IF;
        v_shown := btrim(COALESCE(_args ->> 'shown_text', ''));
        IF k.expert_status = 'confirmed' AND k.statement = v_shown THEN
          v_changed := false;
        ELSIF k.expert_status <> 'awaiting' OR k.team_status <> 'confirmed' THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'This statement is not waiting for you.');
        ELSIF k.statement <> v_shown THEN
          PERFORM public.ff_fail('CONFLICT', 'The wording changed since you opened it.');
        ELSE
          UPDATE public.expert_knowledge_items SET expert_status = 'confirmed', expert_confirmed_at = now(), expert_confirmed_name = v_name,
            reject_reason = NULL, rejected_by = NULL, rejected_at = NULL
           WHERE id = k.id RETURNING * INTO k;
        END IF;

      -- -------------------------------------------------------------------------------------------
      WHEN 'expert_reject' THEN
        IF _actor <> 'expert' THEN
          PERFORM public.ff_fail('FORBIDDEN', 'Only the expert can say a statement is not right.');
        END IF;
        v_reason := NULLIF(btrim(COALESCE(_args ->> 'reason', '')), '');
        IF v_reason IS NOT NULL AND char_length(v_reason) > 2000 THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'The reason is too long.');
        END IF;
        IF k.expert_status = 'rejected' THEN
          v_changed := false;
        ELSIF k.expert_status NOT IN ('awaiting', 'confirmed') THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'This statement is not waiting for you.');
        ELSE
          UPDATE public.expert_knowledge_items SET expert_status = 'rejected', expert_confirmed_at = NULL, expert_confirmed_name = NULL,
            reject_reason = v_reason, rejected_by = 'expert', rejected_at = now()
           WHERE id = k.id RETURNING * INTO k;
        END IF;

      -- -------------------------------------------------------------------------------------------
      WHEN 'expert_correct' THEN
        IF _actor <> 'expert' THEN
          PERFORM public.ff_fail('FORBIDDEN', 'Only the expert can correct the wording on their page.');
        END IF;
        v_name := btrim(COALESCE(_args ->> 'typed_name', ''));
        IF char_length(v_name) NOT BETWEEN 2 AND 200 THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'Type your name to confirm the corrected wording.');
        END IF;
        v_text := btrim(COALESCE(_args ->> 'statement', ''));
        IF char_length(v_text) NOT BETWEEN 1 AND 4000 THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'The corrected wording must be between 1 and 4,000 characters.');
        END IF;
        v_shown := btrim(COALESCE(_args ->> 'shown_text', ''));
        IF k.expert_status NOT IN ('awaiting', 'confirmed') THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'This statement is not waiting for you.');
        ELSIF k.statement <> v_shown THEN
          PERFORM public.ff_fail('CONFLICT', 'The wording changed since you opened it.');
        ELSIF v_text = k.statement THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'That is the same wording. Change the wording, or just confirm it.');
        ELSE
          -- The guard clears the team's confirmation: our team has to confirm the expert's own wording.
          UPDATE public.expert_knowledge_items SET statement = v_text, expert_status = 'confirmed', expert_confirmed_at = now(),
            expert_confirmed_name = v_name, last_edited_by_kind = 'expert'
           WHERE id = k.id RETURNING * INTO k;
        END IF;

      ELSE
        PERFORM public.ff_fail('INVALID_INPUT', 'Unknown action.');
    END CASE;
  EXCEPTION
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'Another statement with these words already exists for this expert.');
    WHEN check_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The statement is not valid (type, sensitivity, lengths and offset are checked).');
  END;
  RETURN jsonb_build_object('item_id', k.id, 'changed', v_changed);
END $$;
REVOKE ALL ON FUNCTION public.ff_knowledge_apply(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- One statement as staff and agents read it. Internal.
CREATE OR REPLACE FUNCTION public.ff_knowledge_view(_client_id uuid, _item_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT (to_jsonb(k) - 'statement_hash') || jsonb_build_object(
    'expert_name', e.name,
    'interview_title', i.title,
    'interview_date', i.interview_date,
    'team_confirmed_by_name', (SELECT pr.name FROM public.profiles pr WHERE pr.id = k.team_confirmed_by))
  FROM public.expert_knowledge_items k
  JOIN public.authority_entities e ON e.client_id = k.client_id AND e.id = k.entity_id
  LEFT JOIN public.expert_interviews i ON i.client_id = k.client_id AND i.id = k.interview_id
  WHERE k.client_id = _client_id AND k.id = _item_id
$$;
REVOKE ALL ON FUNCTION public.ff_knowledge_view(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ff_knowledge_check(_client_id uuid, _item_id uuid, _expected timestamptz)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE v_updated timestamptz;
BEGIN
  SELECT updated_at INTO v_updated FROM public.expert_knowledge_items WHERE client_id = _client_id AND id = _item_id;
  IF v_updated IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The statement was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(v_updated, _expected);
END $$;
REVOKE ALL ON FUNCTION public.ff_knowledge_check(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated, service_role;

-- A named audit event (no secrets; never the transcript).
CREATE OR REPLACE FUNCTION public.ff_interview_log(_client_id uuid, _table text, _record_id uuid, _event text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (_client_id, _table, _record_id, 'UPDATE', auth.uid(),
          COALESCE(public.fulfillment_caller_kind(), CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END),
          NULL, jsonb_build_object('event', _event));
END $$;
REVOKE ALL ON FUNCTION public.ff_interview_log(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- What staff and agents read of one interview. NEVER the storage path. Notes only for a person; the transcript only when asked.
CREATE OR REPLACE FUNCTION public.ff_interview_view(_client_id uuid, _interview_id uuid, _with_transcript boolean DEFAULT false)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT (to_jsonb(i) - 'media_path' - 'notes' - 'transcript_text' - 'record_key') || jsonb_build_object(
    'expert_name', e.name,
    'transcript_chars', CASE WHEN i.transcript_text IS NULL THEN 0 ELSE char_length(i.transcript_text) END,
    'has_media', (i.media_path IS NOT NULL AND i.media_uploaded_at IS NOT NULL),
    'media_pending', (i.media_path IS NOT NULL AND i.media_uploaded_at IS NULL),
    'media_expired', (i.media_path IS NOT NULL AND i.media_uploaded_at IS NOT NULL AND i.media_delete_after <= CURRENT_DATE),
    'days_until_media_deleted', CASE WHEN i.media_path IS NOT NULL AND i.media_uploaded_at IS NOT NULL THEN i.media_delete_after - CURRENT_DATE END,
    'knowledge_counts', (SELECT jsonb_build_object('total', count(*),
        'proposed', count(*) FILTER (WHERE k.team_status = 'proposed'),
        'waiting_expert', count(*) FILTER (WHERE k.team_status = 'confirmed' AND k.expert_status <> 'confirmed' AND k.expert_status <> 'rejected'),
        'usable', count(*) FILTER (WHERE k.is_usable),
        'rejected', count(*) FILTER (WHERE k.team_status = 'rejected' OR k.expert_status = 'rejected'))
        FROM public.expert_knowledge_items k WHERE k.client_id = i.client_id AND k.interview_id = i.id)
  )
  || CASE WHEN _with_transcript THEN jsonb_build_object('transcript_text', i.transcript_text) ELSE '{}'::jsonb END
  || CASE WHEN COALESCE(public.fulfillment_caller_kind(), '') IN ('admin', 'fmm') THEN jsonb_build_object('notes', i.notes) ELSE '{}'::jsonb END
  FROM public.expert_interviews i
  JOIN public.authority_entities e ON e.client_id = i.client_id AND e.id = i.entity_id
  WHERE i.client_id = _client_id AND i.id = _interview_id
$$;
REVOKE ALL ON FUNCTION public.ff_interview_view(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Interview functions (staff and agents unless marked PEOPLE ONLY)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fulfillment_save_expert_interview(
  _client_id uuid, _entity_id uuid, _interview_id uuid DEFAULT NULL,
  _title text DEFAULT NULL, _interview_date date DEFAULT NULL, _clear_interview_date boolean DEFAULT false,
  _interviewer_name text DEFAULT NULL, _format text DEFAULT NULL, _topics text[] DEFAULT NULL,
  _status text DEFAULT NULL, _notes text DEFAULT NULL, _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  i public.expert_interviews;
  v_created boolean := false;
  v_title text := NULLIF(btrim(COALESCE(_title, '')), '');
  v_topics text[];
BEGIN
  IF _notes IS NOT NULL AND v_kind NOT IN ('admin', 'fmm') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Interview notes are for people on the Spearlance team. An agent cannot write them.');
  END IF;
  IF _topics IS NOT NULL THEN
    SELECT COALESCE(array_agg(t ORDER BY ord), ARRAY[]::text[]) INTO v_topics
      FROM (SELECT btrim(x) AS t, ord FROM unnest(_topics) WITH ORDINALITY u(x, ord)) s WHERE t <> '';
    IF cardinality(v_topics) > 30 OR EXISTS (SELECT 1 FROM unnest(v_topics) t WHERE char_length(t) > 100) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Up to 30 topics of at most 100 characters each.');
    END IF;
  END IF;
  IF _interview_id IS NULL THEN
    IF v_title IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'An interview needs a title.'); END IF;
    IF NOT EXISTS (SELECT 1 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id
                    AND e.entity_type = 'expert' AND e.status = 'active') THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client (or is no longer active).');
    END IF;
    BEGIN
      INSERT INTO public.expert_interviews (client_id, entity_id, title, interview_date, interviewer_name, format, topics, status,
                                            notes, data_source, created_by_kind, created_by)
      VALUES (_client_id, _entity_id, v_title, _interview_date, NULLIF(btrim(COALESCE(_interviewer_name, '')), ''),
              COALESCE(_format, 'call'), COALESCE(v_topics, ARRAY[]::text[]), COALESCE(_status, 'completed'),
              NULLIF(btrim(COALESCE(_notes, '')), ''), CASE WHEN v_kind = 'agent' THEN 'agent' ELSE 'staff' END, v_kind, auth.uid())
      RETURNING * INTO i;
      v_created := true;
    EXCEPTION WHEN check_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The interview is not valid (format, status, lengths and topics are checked).');
    END;
  ELSE
    SELECT * INTO i FROM public.expert_interviews WHERE client_id = _client_id AND id = _interview_id FOR UPDATE;
    IF i.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The interview was not found for this client.'); END IF;
    PERFORM public.ff_check_expected(i.updated_at, _expected_updated_at);
    BEGIN
      UPDATE public.expert_interviews SET
        title = COALESCE(v_title, title),
        interview_date = CASE WHEN COALESCE(_clear_interview_date, false) THEN NULL ELSE COALESCE(_interview_date, interview_date) END,
        interviewer_name = public.ff_patch_text(_interviewer_name, interviewer_name),
        format = COALESCE(_format, format),
        topics = COALESCE(v_topics, topics),
        status = COALESCE(_status, status),
        notes = public.ff_patch_text(_notes, notes)
      WHERE id = i.id RETURNING * INTO i;
      -- The recording is kept for 90 days from the recording date: a changed date moves the deletion date.
      IF i.media_uploaded_at IS NOT NULL AND i.media_purged_at IS NULL THEN
        UPDATE public.expert_interviews SET media_delete_after = COALESCE(i.interview_date, i.media_uploaded_at::date) + 90
         WHERE id = i.id AND media_delete_after IS DISTINCT FROM COALESCE(i.interview_date, i.media_uploaded_at::date) + 90;
      END IF;
    EXCEPTION WHEN check_violation THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The interview is not valid (format, status, lengths and topics are checked).');
    END;
  END IF;
  RETURN jsonb_build_object('interview', public.ff_interview_view(_client_id, i.id, false), 'created', v_created);
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_get_expert_interview(_client_id uuid, _interview_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  v jsonb;
BEGIN
  v := public.ff_interview_view(_client_id, _interview_id, true);
  IF v IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The interview was not found for this client.'); END IF;
  RETURN jsonb_build_object('interview', v);
END $$;

-- No transcript text: lengths and status only.
CREATE OR REPLACE FUNCTION public.fulfillment_list_expert_interviews(_client_id uuid, _entity_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
BEGIN
  RETURN jsonb_build_object('interviews', COALESCE((
    SELECT jsonb_agg(public.ff_interview_view(i.client_id, i.id, false) ORDER BY i.interview_date DESC NULLS LAST, i.created_at DESC, i.id)
      FROM (SELECT * FROM public.expert_interviews i0
             WHERE i0.client_id = _client_id AND (_entity_id IS NULL OR i0.entity_id = _entity_id)
             ORDER BY i0.interview_date DESC NULLS LAST, i0.created_at DESC, i0.id LIMIT 300) i), '[]'::jsonb));
END $$;

-- Sets (or replaces) the transcript. Text only: supplied by a person or an agent. Nothing is transcribed here.
CREATE OR REPLACE FUNCTION public.fulfillment_set_interview_transcript(
  _client_id uuid, _interview_id uuid, _transcript text, _source text DEFAULT 'pasted', _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  i public.expert_interviews;
  v_text text := btrim(COALESCE(_transcript, ''));
BEGIN
  IF _source IS NULL OR _source NOT IN ('pasted', 'uploaded_file', 'transcribed') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The source is pasted, uploaded_file or transcribed.');
  END IF;
  IF v_text = '' THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The transcript is empty.');
  END IF;
  IF char_length(v_text) > 500000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The transcript is too long (500,000 characters at most).');
  END IF;
  SELECT * INTO i FROM public.expert_interviews WHERE client_id = _client_id AND id = _interview_id FOR UPDATE;
  IF i.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The interview was not found for this client.'); END IF;
  PERFORM public.ff_check_expected(i.updated_at, _expected_updated_at);
  UPDATE public.expert_interviews SET transcript_text = v_text, transcript_source = _source, transcript_status = 'ready'
   WHERE id = i.id RETURNING * INTO i;
  PERFORM public.ff_interview_log(_client_id, 'expert_interviews', i.id, 'transcript set (' || char_length(v_text) || ' characters, ' || _source || ')');
  RETURN jsonb_build_object('interview', public.ff_interview_view(_client_id, i.id, false));
END $$;

-- ---- Recordings: PEOPLE ONLY, and only where the expert has an active interview_recording permission ----
CREATE OR REPLACE FUNCTION public.ff_interview_recording_allowed(_client_id uuid, _entity_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.expert_permissions p
     WHERE p.client_id = _client_id AND p.entity_id = _entity_id AND p.permission_type = 'interview_recording'
       AND p.status = 'granted' AND p.granted_on <= CURRENT_DATE AND (p.expires_on IS NULL OR p.expires_on >= CURRENT_DATE))
$$;
REVOKE ALL ON FUNCTION public.ff_interview_recording_allowed(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fulfillment_begin_interview_media_upload(
  _client_id uuid, _interview_id uuid, _mime_type text, _size_bytes bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  i public.expert_interviews;
  v_ext text;
  v_path text;
  v_stale text;
BEGIN
  PERFORM public.ff_require_person('store an interview recording');
  PERFORM public.ff_require_module(_client_id, 'authority');
  v_ext := CASE _mime_type
    WHEN 'audio/mpeg' THEN 'mp3' WHEN 'audio/mp4' THEN 'm4a' WHEN 'audio/x-m4a' THEN 'm4a' WHEN 'audio/wav' THEN 'wav'
    WHEN 'audio/x-wav' THEN 'wav' WHEN 'audio/webm' THEN 'webm' WHEN 'audio/ogg' THEN 'ogg' WHEN 'audio/aac' THEN 'aac'
    WHEN 'video/mp4' THEN 'mp4' WHEN 'video/quicktime' THEN 'mov' WHEN 'video/webm' THEN 'webm' END;
  IF v_ext IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Only audio and video files can be stored (mp3, m4a, wav, webm, ogg, aac, mp4, mov).');
  END IF;
  IF _size_bytes IS NULL OR _size_bytes NOT BETWEEN 1 AND 524288000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The recording must be between 1 byte and 500 MB.');
  END IF;
  SELECT * INTO i FROM public.expert_interviews WHERE client_id = _client_id AND id = _interview_id FOR UPDATE;
  IF i.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The interview was not found for this client.'); END IF;
  IF NOT public.ff_interview_recording_allowed(_client_id, i.entity_id) THEN
    PERFORM public.ff_fail('APPROVAL_REQUIRED', 'This expert has not given permission to be recorded. Record their interview_recording permission first. You can still paste notes or a transcript.');
  END IF;
  IF i.media_path IS NOT NULL AND i.media_uploaded_at IS NOT NULL THEN
    PERFORM public.ff_fail('CONFLICT', 'This interview already has a recording. Remove it first.');
  END IF;
  v_stale := i.media_path;   -- an earlier upload that was never confirmed
  v_path := _client_id::text || '/' || i.entity_id::text || '/' || gen_random_uuid()::text || '.' || v_ext;
  UPDATE public.expert_interviews SET media_path = v_path, media_mime = _mime_type, media_bytes = _size_bytes,
         media_uploaded_at = NULL, media_delete_after = NULL, media_purged_at = NULL
   WHERE id = i.id;
  RETURN jsonb_build_object('interview_id', i.id, 'storage_path', v_path, 'stale_path', v_stale);
END $$;

-- Called after the file is in storage; the API layer checks the stored object first and passes what it found.
CREATE OR REPLACE FUNCTION public.fulfillment_confirm_interview_media_upload(
  _client_id uuid, _interview_id uuid, _actual_size bigint, _actual_mime text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  i public.expert_interviews;
BEGIN
  PERFORM public.ff_require_person('store an interview recording');
  PERFORM public.ff_require_module(_client_id, 'authority');
  SELECT * INTO i FROM public.expert_interviews WHERE client_id = _client_id AND id = _interview_id FOR UPDATE;
  IF i.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The interview was not found for this client.'); END IF;
  IF i.media_path IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'No upload was started for this interview.'); END IF;
  IF i.media_uploaded_at IS NOT NULL THEN
    RETURN jsonb_build_object('interview', public.ff_interview_view(_client_id, i.id, false), 'changed', false);
  END IF;
  IF _actual_size IS NULL OR _actual_size NOT BETWEEN 1 AND 524288000 OR _actual_mime IS DISTINCT FROM i.media_mime THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The stored file is not the recording that was announced.');
  END IF;
  IF NOT public.ff_interview_recording_allowed(_client_id, i.entity_id) THEN
    PERFORM public.ff_fail('APPROVAL_REQUIRED', 'This expert has not given permission to be recorded.');
  END IF;
  UPDATE public.expert_interviews SET
    media_bytes = _actual_size, media_uploaded_at = now(),
    media_delete_after = COALESCE(interview_date, CURRENT_DATE) + 90,
    transcript_status = CASE WHEN transcript_status = 'none' THEN 'awaiting_transcription' ELSE transcript_status END
   WHERE id = i.id RETURNING * INTO i;
  RETURN jsonb_build_object('interview', public.ff_interview_view(_client_id, i.id, false), 'changed', true);
END $$;

-- Removes one recording now (people only). Returns the path so the API layer deletes the stored file.
CREATE OR REPLACE FUNCTION public.fulfillment_remove_interview_media(_client_id uuid, _interview_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  i public.expert_interviews;
  v_path text;
BEGIN
  PERFORM public.ff_require_person('remove an interview recording');
  PERFORM public.ff_require_module(_client_id, 'authority');
  SELECT * INTO i FROM public.expert_interviews WHERE client_id = _client_id AND id = _interview_id FOR UPDATE;
  IF i.id IS NULL THEN PERFORM public.ff_fail('INVALID_INPUT', 'The interview was not found for this client.'); END IF;
  v_path := i.media_path;
  IF v_path IS NOT NULL THEN
    UPDATE public.expert_interviews SET
      media_path = NULL,
      media_purged_at = CASE WHEN media_uploaded_at IS NOT NULL THEN now() END,
      transcript_status = CASE WHEN transcript_status = 'awaiting_transcription' THEN 'none' ELSE transcript_status END
     WHERE id = i.id;
    -- An upload that was never confirmed leaves nothing behind but the (now deleted) file.
    UPDATE public.expert_interviews SET media_mime = NULL, media_bytes = NULL
     WHERE id = i.id AND media_uploaded_at IS NULL;
  END IF;
  RETURN jsonb_build_object('interview_id', i.id, 'storage_path', v_path);
END $$;

-- A short-lived way to listen: returns the path to the API layer, which signs it. Audited. People only.
CREATE OR REPLACE FUNCTION public.fulfillment_get_interview_media_path(_client_id uuid, _interview_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  i public.expert_interviews;
BEGIN
  PERFORM public.ff_require_person('listen to an interview recording');
  PERFORM public.ff_require_module(_client_id, 'authority');
  SELECT * INTO i FROM public.expert_interviews WHERE client_id = _client_id AND id = _interview_id;
  IF i.id IS NULL OR i.media_path IS NULL OR i.media_uploaded_at IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'There is no stored recording for this interview.');
  END IF;
  PERFORM public.ff_interview_log(_client_id, 'expert_interviews', i.id, 'recording link created');
  RETURN jsonb_build_object('interview_id', i.id, 'storage_path', i.media_path, 'mime_type', i.media_mime);
END $$;

-- The upload that was started and not yet confirmed: the API layer looks at the stored object before confirming. People only.
CREATE OR REPLACE FUNCTION public.fulfillment_get_interview_media_pending(_client_id uuid, _interview_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  i public.expert_interviews;
BEGIN
  PERFORM public.ff_require_person('store an interview recording');
  PERFORM public.ff_require_module(_client_id, 'authority');
  SELECT * INTO i FROM public.expert_interviews WHERE client_id = _client_id AND id = _interview_id;
  IF i.id IS NULL OR i.media_path IS NULL OR i.media_uploaded_at IS NOT NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'No upload is waiting to be confirmed for this interview.');
  END IF;
  RETURN jsonb_build_object('interview_id', i.id, 'storage_path', i.media_path, 'mime_type', i.media_mime);
END $$;

-- Removes every recording of the client whose date has passed. PEOPLE ONLY. Nothing runs this on a schedule.
-- The transcript is kept. Returns the paths so the API layer deletes the stored files.
CREATE OR REPLACE FUNCTION public.fulfillment_purge_expired_interview_media(_client_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_paths text[] := ARRAY[]::text[];
  r record;
BEGIN
  PERFORM public.ff_require_person('remove expired interview recordings');
  PERFORM public.ff_require_module(_client_id, 'authority');
  FOR r IN SELECT id, media_path FROM public.expert_interviews
            WHERE client_id = _client_id AND media_path IS NOT NULL AND media_uploaded_at IS NOT NULL AND media_delete_after <= CURRENT_DATE
            ORDER BY id FOR UPDATE LOOP
    v_paths := array_append(v_paths, r.media_path);
    UPDATE public.expert_interviews SET
      media_path = NULL, media_purged_at = now(),
      transcript_status = CASE WHEN transcript_status = 'awaiting_transcription' THEN 'none' ELSE transcript_status END
     WHERE id = r.id;
  END LOOP;
  RETURN jsonb_build_object('purged', COALESCE(cardinality(v_paths), 0), 'storage_paths', to_jsonb(v_paths));
END $$;

-- ---------------------------------------------------------------------------
-- 7. Knowledge item functions
-- ---------------------------------------------------------------------------
-- Staff and agents propose a batch of statements, usually from one interview's transcript. The same statement again (same
-- words, whitespace and case ignored) is not added twice: it comes back under existing. A statement that is invalid is
-- skipped with a reason; the others are still added. When an interview is given and a source passage is given, the passage
-- has to be in the interview's transcript.
CREATE OR REPLACE FUNCTION public.fulfillment_propose_knowledge_items(
  _client_id uuid, _entity_id uuid, _items jsonb, _interview_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  v_created jsonb := '[]'::jsonb;
  v_existing jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
  e record;
  v_id uuid;
  v_statement text;
  v_type text;
  v_sens text;
  v_excerpt text;
  v_offset integer;
  v_topic text;
  v_reason text;
BEGIN
  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) NOT BETWEEN 1 AND 50 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Send between 1 and 50 statements.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities x WHERE x.client_id = _client_id AND x.id = _entity_id
                  AND x.entity_type = 'expert' AND x.status = 'active') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client (or is no longer active).');
  END IF;
  IF _interview_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.expert_interviews i
        WHERE i.client_id = _client_id AND i.id = _interview_id AND i.entity_id = _entity_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The interview was not found for this expert.');
  END IF;

  FOR e IN SELECT x.value AS v, (x.ord - 1)::integer AS idx FROM jsonb_array_elements(_items) WITH ORDINALITY x(value, ord) LOOP
    v_reason := NULL;
    IF jsonb_typeof(e.v) <> 'object' THEN
      v_reason := 'not_an_object';
    ELSE
      v_statement := btrim(COALESCE(e.v ->> 'statement', ''));
      v_type := COALESCE(NULLIF(e.v ->> 'item_type', ''), 'fact');
      v_sens := COALESCE(NULLIF(e.v ->> 'sensitivity', ''), 'public');
      v_excerpt := NULLIF(btrim(COALESCE(e.v ->> 'source_excerpt', '')), '');
      v_topic := NULLIF(btrim(COALESCE(e.v ->> 'topic', '')), '');
      BEGIN
        v_offset := NULLIF(e.v ->> 'source_offset', '')::integer;
      EXCEPTION WHEN OTHERS THEN
        v_offset := -1;
      END;
      IF v_statement = '' THEN v_reason := 'empty_statement';
      ELSIF char_length(v_statement) > 4000 THEN v_reason := 'statement_too_long';
      ELSIF v_type NOT IN ('fact', 'opinion', 'story', 'statistic', 'process', 'quote') THEN v_reason := 'bad_item_type';
      ELSIF v_sens NOT IN ('public', 'ask_first', 'never') THEN v_reason := 'bad_sensitivity';
      ELSIF v_topic IS NOT NULL AND char_length(v_topic) > 200 THEN v_reason := 'topic_too_long';
      ELSIF v_excerpt IS NOT NULL AND char_length(v_excerpt) > 4000 THEN v_reason := 'excerpt_too_long';
      ELSIF v_offset IS NOT NULL AND v_offset < 0 THEN v_reason := 'bad_offset';
      ELSIF v_excerpt IS NOT NULL AND _interview_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM public.expert_interviews i WHERE i.id = _interview_id AND i.transcript_text IS NOT NULL) THEN
        v_reason := 'no_transcript';
      ELSIF v_excerpt IS NOT NULL AND _interview_id IS NOT NULL
            AND NOT public.ff_excerpt_in_transcript(_client_id, _interview_id, v_excerpt) THEN
        v_reason := 'excerpt_not_in_transcript';
      END IF;
    END IF;
    IF v_reason IS NOT NULL THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('index', e.idx, 'reason', v_reason));
      CONTINUE;
    END IF;
    v_id := NULL;
    INSERT INTO public.expert_knowledge_items (client_id, entity_id, interview_id, statement, topic, item_type, source_excerpt, source_offset,
                                               sensitivity, proposed_by_kind, last_edited_by_kind, statement_hash, data_source, created_by)
    VALUES (_client_id, _entity_id, _interview_id, v_statement, v_topic, v_type, v_excerpt, v_offset, v_sens, v_kind, NULL,
            public.ff_knowledge_hash(v_statement), CASE WHEN v_kind = 'agent' THEN 'agent' ELSE 'staff' END, auth.uid())
    ON CONFLICT (client_id, entity_id, statement_hash) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN
      v_created := v_created || jsonb_build_array(public.ff_knowledge_view(_client_id, v_id));
    ELSE
      SELECT k.id INTO v_id FROM public.expert_knowledge_items k
       WHERE k.client_id = _client_id AND k.entity_id = _entity_id AND k.statement_hash = public.ff_knowledge_hash(v_statement);
      v_existing := v_existing || jsonb_build_array(public.ff_knowledge_view(_client_id, v_id));
    END IF;
  END LOOP;
  RETURN jsonb_build_object('created', v_created, 'existing', v_existing, 'skipped', v_skipped);
END $$;

-- Edit the words, topic, type, passage or sensitivity. Staff and agents. Any change to the WORDS clears both confirmations.
-- An agent can make a statement more restricted but never loosen it.
CREATE OR REPLACE FUNCTION public.fulfillment_update_knowledge_item(
  _client_id uuid, _item_id uuid, _statement text DEFAULT NULL, _topic text DEFAULT NULL, _item_type text DEFAULT NULL,
  _sensitivity text DEFAULT NULL, _source_excerpt text DEFAULT NULL, _source_offset integer DEFAULT NULL,
  _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  v_args jsonb := '{}'::jsonb;
  r jsonb;
BEGIN
  PERFORM public.ff_knowledge_check(_client_id, _item_id, _expected_updated_at);
  IF _statement IS NOT NULL THEN v_args := v_args || jsonb_build_object('statement', _statement); END IF;
  IF _topic IS NOT NULL THEN v_args := v_args || jsonb_build_object('topic', _topic); END IF;
  IF _item_type IS NOT NULL THEN v_args := v_args || jsonb_build_object('item_type', _item_type); END IF;
  IF _sensitivity IS NOT NULL THEN v_args := v_args || jsonb_build_object('sensitivity', _sensitivity); END IF;
  IF _source_excerpt IS NOT NULL THEN v_args := v_args || jsonb_build_object('source_excerpt', _source_excerpt); END IF;
  IF _source_offset IS NOT NULL THEN v_args := v_args || jsonb_build_object('source_offset', _source_offset); END IF;
  r := public.ff_knowledge_apply(_client_id, _item_id, 'edit', v_kind, v_args);
  RETURN jsonb_build_object('item', public.ff_knowledge_view(_client_id, _item_id), 'changed', r -> 'changed');
END $$;

-- PEOPLE ONLY (admin or FMM): confirm, reject or ask the expert. Never an agent.
CREATE OR REPLACE FUNCTION public.fulfillment_review_knowledge_item(
  _client_id uuid, _item_id uuid, _action text, _reason text DEFAULT NULL, _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  r jsonb;
BEGIN
  IF v_kind NOT IN ('admin', 'fmm') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can confirm, reject or ask the expert about a statement. An agent cannot.');
  END IF;
  IF _action IS NULL OR _action NOT IN ('confirm', 'reject', 'ask_expert') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The action is confirm, reject or ask_expert.');
  END IF;
  PERFORM public.ff_knowledge_check(_client_id, _item_id, _expected_updated_at);
  r := public.ff_knowledge_apply(_client_id, _item_id,
         CASE _action WHEN 'confirm' THEN 'team_confirm' WHEN 'reject' THEN 'team_reject' ELSE 'ask_expert' END,
         v_kind, jsonb_build_object('reason', _reason));
  RETURN jsonb_build_object('item', public.ff_knowledge_view(_client_id, _item_id), 'changed', r -> 'changed');
END $$;

-- Filters (all optional): interview_id, team_status, expert_status, item_type, usable_only (boolean), topic (contains).
-- counts are for the whole expert (or client) whatever the filters say.
CREATE OR REPLACE FUNCTION public.fulfillment_list_expert_knowledge(
  _client_id uuid, _entity_id uuid DEFAULT NULL, _filters jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  f jsonb := COALESCE(_filters, '{}'::jsonb);
  v_interview uuid := NULLIF(f ->> 'interview_id', '')::uuid;
  v_team text := NULLIF(f ->> 'team_status', '');
  v_expert text := NULLIF(f ->> 'expert_status', '');
  v_type text := NULLIF(f ->> 'item_type', '');
  v_topic text := NULLIF(f ->> 'topic', '');
  v_usable boolean := COALESCE((f ->> 'usable_only')::boolean, false);
  v_items jsonb;
  v_counts jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(public.ff_knowledge_view(x.client_id, x.id) ORDER BY x.created_at DESC, x.id), '[]'::jsonb) INTO v_items
    FROM (SELECT k.client_id, k.id, k.created_at FROM public.expert_knowledge_items k
           WHERE k.client_id = _client_id AND (_entity_id IS NULL OR k.entity_id = _entity_id)
             AND (v_interview IS NULL OR k.interview_id = v_interview)
             AND (v_team IS NULL OR k.team_status = v_team)
             AND (v_expert IS NULL OR k.expert_status = v_expert)
             AND (v_type IS NULL OR k.item_type = v_type)
             AND (v_topic IS NULL OR k.topic ILIKE '%' || v_topic || '%')
             AND (NOT v_usable OR k.is_usable)
           ORDER BY k.created_at DESC, k.id LIMIT 500) x;
  SELECT jsonb_build_object('total', count(*),
      'proposed', count(*) FILTER (WHERE k.team_status = 'proposed'),
      'waiting_expert', count(*) FILTER (WHERE k.team_status = 'confirmed' AND k.expert_status IN ('not_asked', 'awaiting')),
      'usable', count(*) FILTER (WHERE k.is_usable),
      'rejected', count(*) FILTER (WHERE k.team_status = 'rejected' OR k.expert_status = 'rejected'))
    INTO v_counts
    FROM public.expert_knowledge_items k WHERE k.client_id = _client_id AND (_entity_id IS NULL OR k.entity_id = _entity_id);
  RETURN jsonb_build_object('items', v_items, 'counts', v_counts);
END $$;

-- ---------------------------------------------------------------------------
-- 8. Pitches: the statements a draft relies on
-- ---------------------------------------------------------------------------
-- Same function as 20261213140000 plus an optional list of knowledge statements (NULL keeps the list; an empty list clears it).
-- Every statement must belong to the pitch's expert. The pitch is NOT blocked when a statement is not usable: the pitch
-- view says how many are not confirmed by both sides (unverified_knowledge_count) so staff can see it.
DROP FUNCTION IF EXISTS public.fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz);
CREATE OR REPLACE FUNCTION public.fulfillment_save_pitch_draft(
  _client_id uuid, _pitch_id uuid, _draft_text text, _expected_updated_at timestamptz DEFAULT NULL, _knowledge_item_ids uuid[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  r jsonb;
  v_ids uuid[];
  v_entity uuid;
  v_stage text;
BEGIN
  PERFORM public.ff_pitch_check(_client_id, _pitch_id, _expected_updated_at);
  IF _knowledge_item_ids IS NOT NULL THEN
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::uuid[]) INTO v_ids FROM unnest(_knowledge_item_ids) x WHERE x IS NOT NULL;
    IF cardinality(v_ids) > 50 THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A pitch can rely on at most 50 statements.');
    END IF;
    SELECT p.entity_id, p.stage INTO v_entity, v_stage FROM public.expert_pitches p WHERE p.client_id = _client_id AND p.id = _pitch_id;
    IF v_stage NOT IN ('matched', 'drafting', 'awaiting_approval', 'approved') THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The statements can no longer be changed: the pitch is ' || v_stage || '.');
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(v_ids) x
                WHERE NOT EXISTS (SELECT 1 FROM public.expert_knowledge_items k WHERE k.client_id = _client_id AND k.id = x AND k.entity_id = v_entity)) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Every statement must belong to this pitch''s expert.');
    END IF;
  END IF;
  r := public.ff_pitch_apply(_client_id, _pitch_id, 'save_draft', v_kind, jsonb_build_object('draft_text', _draft_text));
  IF _knowledge_item_ids IS NOT NULL THEN
    UPDATE public.expert_pitches SET knowledge_item_ids = CASE WHEN cardinality(v_ids) = 0 THEN NULL ELSE v_ids END
     WHERE client_id = _client_id AND id = _pitch_id AND knowledge_item_ids IS DISTINCT FROM (CASE WHEN cardinality(v_ids) = 0 THEN NULL ELSE v_ids END);
  END IF;
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, _pitch_id), 'changed', r -> 'changed', 'approval_voided', r -> 'voided');
END $$;

-- ---------------------------------------------------------------------------
-- 9. The expert's side (service_role only; the Edge Function calls these)
-- ---------------------------------------------------------------------------
-- Pitches and statements waiting for this expert.
CREATE OR REPLACE FUNCTION public.ff_portal_waiting(_client_id uuid, _entity_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT jsonb_build_object('pitches', a.n, 'knowledge', b.n, 'total', a.n + b.n)
  FROM (SELECT count(*)::integer AS n FROM public.expert_pitches pt
         WHERE pt.client_id = _client_id AND pt.entity_id = _entity_id AND pt.stage = 'awaiting_approval') a,
       (SELECT count(*)::integer AS n FROM public.expert_knowledge_items k
         WHERE k.client_id = _client_id AND k.entity_id = _entity_id AND k.expert_status = 'awaiting'
           AND k.team_status = 'confirmed' AND k.sensitivity <> 'never') b
$$;
REVOKE ALL ON FUNCTION public.ff_portal_waiting(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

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
    'waiting_count', (public.ff_portal_waiting(_client_id, _entity_id) ->> 'total')::integer,
    'waiting_pitches', (public.ff_portal_waiting(_client_id, _entity_id) ->> 'pitches')::integer,
    'waiting_knowledge', (public.ff_portal_waiting(_client_id, _entity_id) ->> 'knowledge')::integer
  )
$$;

-- What the expert may see of their own statements. NEVER: our notes, who proposed it, other experts' statements, the team's
-- own rejections, statements marked never to use, sensitivity, hashes or internal ids of the interview.
CREATE OR REPLACE FUNCTION public.ff_portal_knowledge(_client_id uuid, _entity_id uuid, _item_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT COALESCE(jsonb_agg(x.v ORDER BY x.rank, x.sort_at DESC, x.id), '[]'::jsonb)
  FROM (
    SELECT k.id, COALESCE(k.expert_asked_at, k.updated_at) AS sort_at,
           CASE k.expert_status WHEN 'awaiting' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END AS rank,
           jsonb_build_object(
             'id', k.id,
             'statement', k.statement,
             'topic', k.topic,
             'item_type', k.item_type,
             'source_excerpt', k.source_excerpt,
             'interview_title', i.title,
             'interview_date', i.interview_date,
             'state', CASE k.expert_status WHEN 'awaiting' THEN 'needs_you' WHEN 'confirmed' THEN 'confirmed' ELSE 'not_right' END,
             'team_review_pending', (k.expert_status = 'confirmed' AND k.team_status = 'proposed'),
             'confirmed_at', k.expert_confirmed_at,
             'reject_reason', CASE WHEN k.expert_status = 'rejected' AND k.rejected_by = 'expert' THEN k.reject_reason END,
             'updated_at', k.updated_at
           ) AS v
      FROM public.expert_knowledge_items k
      LEFT JOIN public.expert_interviews i ON i.client_id = k.client_id AND i.id = k.interview_id
     WHERE k.client_id = _client_id AND k.entity_id = _entity_id
       AND k.expert_status <> 'not_asked' AND k.team_status <> 'rejected' AND k.sensitivity <> 'never'
       AND (_item_id IS NULL OR k.id = _item_id)
     LIMIT 300
  ) x
$$;
REVOKE ALL ON FUNCTION public.ff_portal_knowledge(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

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
    'waiting_count', (public.ff_portal_waiting(r.o_client_id, r.o_entity_id) ->> 'total')::integer,
    'waiting_pitches', (public.ff_portal_waiting(r.o_client_id, r.o_entity_id) ->> 'pitches')::integer,
    'waiting_knowledge', (public.ff_portal_waiting(r.o_client_id, r.o_entity_id) ->> 'knowledge')::integer);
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
    'waiting_count', (public.ff_portal_waiting(_client_id, _entity_id) ->> 'total')::integer,
    'waiting_pitches', (public.ff_portal_waiting(_client_id, _entity_id) ->> 'pitches')::integer,
    'waiting_knowledge', (public.ff_portal_waiting(_client_id, _entity_id) ->> 'knowledge')::integer);
END $$;
REVOKE ALL ON FUNCTION public.ff_portal_pitch_run(uuid, uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.expert_portal_list_knowledge(_token text, _session text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  w jsonb;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'read', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  w := public.ff_portal_waiting(r.o_client_id, r.o_entity_id);
  RETURN jsonb_build_object('ok', true, 'items', public.ff_portal_knowledge(r.o_client_id, r.o_entity_id),
    'waiting_count', (w ->> 'total')::integer, 'waiting_pitches', (w ->> 'pitches')::integer, 'waiting_knowledge', (w ->> 'knowledge')::integer);
END $$;

-- Runs one expert action on one of THEIR statements (the link and session are already resolved by the caller). A statement
-- that is not this expert's, or that is not shown to them, is the generic not_found. Internal.
CREATE OR REPLACE FUNCTION public.ff_portal_knowledge_run(_client_id uuid, _entity_id uuid, _item_id uuid, _action text, _args jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE w jsonb;
BEGIN
  IF _item_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.expert_knowledge_items k
        WHERE k.id = _item_id AND k.client_id = _client_id AND k.entity_id = _entity_id
          AND k.expert_status <> 'not_asked' AND k.team_status <> 'rejected' AND k.sensitivity <> 'never') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  BEGIN
    PERFORM public.ff_knowledge_apply(_client_id, _item_id, _action, 'expert', _args);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.ff_actor_kind', '', true);
    IF SQLERRM LIKE 'FF|CONFLICT|%wording changed%' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'changed');
    ELSIF SQLERRM LIKE 'FF|CONFLICT|%' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('statement'));
    ELSIF SQLERRM LIKE 'FF|%' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array(
        CASE WHEN SQLERRM LIKE '%Type your name%' THEN 'typed_name' WHEN SQLERRM LIKE '%reason%' THEN 'reason'
             WHEN SQLERRM LIKE '%wording%' THEN 'statement' ELSE 'item' END));
    END IF;
    RAISE;
  END;
  PERFORM set_config('app.ff_actor_kind', '', true);
  w := public.ff_portal_waiting(_client_id, _entity_id);
  RETURN jsonb_build_object('ok', true,
    'item', (SELECT x -> 0 FROM public.ff_portal_knowledge(_client_id, _entity_id, _item_id) x),
    'waiting_count', (w ->> 'total')::integer, 'waiting_pitches', (w ->> 'pitches')::integer, 'waiting_knowledge', (w ->> 'knowledge')::integer);
END $$;
REVOKE ALL ON FUNCTION public.ff_portal_knowledge_run(uuid, uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- _action: confirm (typed_name + shown_text), reject (reason optional), correct (typed_name + shown_text + statement).
CREATE OR REPLACE FUNCTION public.expert_portal_review_knowledge(
  _token text, _session text, _item_id uuid, _action text,
  _typed_name text DEFAULT NULL, _shown_text text DEFAULT NULL, _statement text DEFAULT NULL, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  IF _action IS NULL OR _action NOT IN ('confirm', 'reject', 'correct') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('action'));
  END IF;
  IF _action IN ('confirm', 'correct') AND (_shown_text IS NULL OR btrim(_shown_text) = '' OR char_length(_shown_text) > 4000) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('shown_text'));
  END IF;
  IF _typed_name IS NOT NULL AND char_length(_typed_name) > 200 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('typed_name'));
  END IF;
  IF _statement IS NOT NULL AND char_length(_statement) > 4000 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('statement'));
  END IF;
  RETURN public.ff_portal_knowledge_run(r.o_client_id, r.o_entity_id, _item_id,
    CASE _action WHEN 'confirm' THEN 'expert_confirm' WHEN 'reject' THEN 'expert_reject' ELSE 'expert_correct' END,
    jsonb_build_object('typed_name', _typed_name, 'shown_text', _shown_text, 'statement', _statement, 'reason', _reason));
END $$;

-- ---------------------------------------------------------------------------
-- 10. Function privileges
-- ---------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'fulfillment_save_expert_interview(uuid, uuid, uuid, text, date, boolean, text, text, text[], text, text, timestamptz)',
    'fulfillment_get_expert_interview(uuid, uuid)',
    'fulfillment_list_expert_interviews(uuid, uuid)',
    'fulfillment_set_interview_transcript(uuid, uuid, text, text, timestamptz)',
    'fulfillment_begin_interview_media_upload(uuid, uuid, text, bigint)',
    'fulfillment_confirm_interview_media_upload(uuid, uuid, bigint, text)',
    'fulfillment_remove_interview_media(uuid, uuid)',
    'fulfillment_get_interview_media_path(uuid, uuid)',
    'fulfillment_get_interview_media_pending(uuid, uuid)',
    'fulfillment_purge_expired_interview_media(uuid)',
    'fulfillment_propose_knowledge_items(uuid, uuid, jsonb, uuid)',
    'fulfillment_update_knowledge_item(uuid, uuid, text, text, text, text, text, integer, timestamptz)',
    'fulfillment_review_knowledge_item(uuid, uuid, text, text, timestamptz)',
    'fulfillment_list_expert_knowledge(uuid, uuid, jsonb)',
    'fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz, uuid[])',
    'expert_portal_list_knowledge(text, text)',
    'expert_portal_review_knowledge(text, text, uuid, text, text, text, text, text)',
    'expert_portal_list_pitches(text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_expert_interview(uuid, uuid, uuid, text, date, boolean, text, text, text[], text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_get_expert_interview(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_expert_interviews(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_set_interview_transcript(uuid, uuid, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_begin_interview_media_upload(uuid, uuid, text, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_confirm_interview_media_upload(uuid, uuid, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_remove_interview_media(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_get_interview_media_path(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_get_interview_media_pending(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_purge_expired_interview_media(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_propose_knowledge_items(uuid, uuid, jsonb, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_knowledge_item(uuid, uuid, text, text, text, text, text, integer, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_review_knowledge_item(uuid, uuid, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_expert_knowledge(uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.expert_portal_list_knowledge(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_review_knowledge(text, text, uuid, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_list_pitches(text, text) TO service_role;
