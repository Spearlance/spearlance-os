-- Fulfillment Phase 10: opportunities, expert pitches and expert approvals.
--
-- Our own agents run the pipeline through the SpearlanceOS API and MCP server: they record an opportunity,
-- match it to an expert, draft a pitch, ask for approval, record the submission and record the outcome. The
-- EXPERT approves each pitch on their password-protected page. An agent can never approve. Staff cannot approve
-- for the expert either, EXCEPT under a recorded, active standing permission of type
-- quote_without_per_pitch_approval, and then only an admin or an FMM (never an agent).
--
-- The rules that matter, held by the database itself:
--   * One transition table (ff_pitch_stage_allowed) used by every writer AND by a trigger on the table.
--   * A pitch is approved for the EXACT text: a hash of the approved text is stored. Any change to the text
--     voids the approval (the trigger returns the pitch to awaiting_approval). Submission needs the hash to match.
--   * Nothing an expert has not approved goes out: approved -> submitted is refused unless the approval is for
--     the text being submitted (and, for a standing permission, the permission is still active).
--   * A published placement becomes a media_features row (the existing canonical record), never a parallel table.
--     It is never 'verified': a person verifies it afterwards with the existing control.
--
-- What is added (all additive; no existing value is removed or narrowed)
--   * authority_opportunities: provider, opportunity_kind, outlet, request_summary, request_detail, internal_notes,
--     source_link; partial unique index on (client_id, provider, provider_result_id); stage list widened
--     (discovered, qualified, closed).
--   * table expert_pitches (+ audit, updated_at, expert-only and stage guard triggers; RLS read under Authority).
--   * media_features.pitch_id and backlink_id; fulfillment_task_refs source type expert_pitch.
--   * typed functions for staff and agents; portal functions (service_role only); two reads.
--   * ff_portal_profile gains waiting_count; record type expert_pitch for the history.
--
-- Applied to Dev only. Production needs a separate approval.
-- Down: supabase/migrations/down/20261213140000_fulfillment_expert_pitches.down.sql
-- Test: supabase/migrations/tests/20261213140000_fulfillment_expert_pitches.test.sql
-- Requires: 20261213130000_fulfillment_expert_images.sql (and everything before it).

-- ---------------------------------------------------------------------------
-- 1. Opportunities: what is being asked, by whom, through which provider
-- ---------------------------------------------------------------------------
ALTER TABLE public.authority_opportunities
  ADD COLUMN IF NOT EXISTS provider         text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS opportunity_kind text,
  ADD COLUMN IF NOT EXISTS outlet           text,
  ADD COLUMN IF NOT EXISTS request_summary  text,
  ADD COLUMN IF NOT EXISTS request_detail   text,
  ADD COLUMN IF NOT EXISTS internal_notes   text,
  ADD COLUMN IF NOT EXISTS source_link      text;

ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_provider;
ALTER TABLE public.authority_opportunities ADD CONSTRAINT authority_opportunities_provider
  CHECK (provider IN ('featured', 'manual', 'review_mining', 'other'));
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_kind;
ALTER TABLE public.authority_opportunities ADD CONSTRAINT authority_opportunities_kind
  CHECK (opportunity_kind IS NULL OR opportunity_kind IN ('media_query', 'podcast', 'byline', 'speaking', 'award', 'other'));
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_request_text;
ALTER TABLE public.authority_opportunities ADD CONSTRAINT authority_opportunities_request_text
  CHECK ((outlet IS NULL OR char_length(outlet) <= 200)
     AND (request_summary IS NULL OR char_length(request_summary) <= 1000)
     AND (request_detail IS NULL OR char_length(request_detail) <= 10000)
     AND (internal_notes IS NULL OR char_length(internal_notes) <= 10000));
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_source_link;
ALTER TABLE public.authority_opportunities ADD CONSTRAINT authority_opportunities_source_link
  CHECK (source_link IS NULL OR source_link = public.normalize_page_url(source_link));
-- Superset of the earlier list: every existing value is kept.
ALTER TABLE public.authority_opportunities DROP CONSTRAINT IF EXISTS authority_opportunities_stage;
ALTER TABLE public.authority_opportunities ADD CONSTRAINT authority_opportunities_stage
  CHECK (opportunity_stage IN ('proposed', 'approved', 'in_progress', 'won', 'lost', 'dismissed', 'discovered', 'qualified', 'closed'));

CREATE UNIQUE INDEX IF NOT EXISTS authority_opportunities_provider_result
  ON public.authority_opportunities (client_id, provider, provider_result_id) WHERE provider_result_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_authority_opportunities_client_deadline
  ON public.authority_opportunities (client_id, opportunity_deadline) WHERE opportunity_deadline IS NOT NULL;

COMMENT ON COLUMN public.authority_opportunities.request_summary IS 'What is being asked, in a sentence or two. Shared with the expert.';
COMMENT ON COLUMN public.authority_opportunities.request_detail  IS 'The full request. Shared with the expert.';
COMMENT ON COLUMN public.authority_opportunities.internal_notes  IS 'Staff and agent notes. NEVER shown to the expert.';
COMMENT ON COLUMN public.authority_opportunities.source_link     IS 'A "learn more" link the expert may open. Shared with the expert.';

-- Administrative columns: a person changing them does not reset verification of the opportunity.
INSERT INTO public.fulfillment_verification_rules (table_name, column_name, reason) VALUES
  ('authority_opportunities', 'internal_notes', 'Internal working notes; not a claim about the business.'),
  ('authority_opportunities', 'provider',       'Which channel the opportunity came through; provenance.'),
  ('media_features',          'pitch_id',       'Which pitch led to the placement; bookkeeping.'),
  ('media_features',          'backlink_id',    'Which backlink the placement produced; bookkeeping.')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Pure helpers
-- ---------------------------------------------------------------------------
-- The one text hash: sha256 of the exact stored text.
CREATE OR REPLACE FUNCTION public.ff_pitch_hash(_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$ SELECT encode(sha256(convert_to(COALESCE(_text, ''), 'UTF8')), 'hex') $$;

-- THE transition table. Used by ff_pitch_apply and by the guard trigger on expert_pitches. Who may make a
-- transition is decided in ff_pitch_apply (and the trigger checks the approval ones again).
CREATE OR REPLACE FUNCTION public.ff_pitch_stage_allowed(_from text, _to text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM (VALUES
    ('matched',           'drafting'),
    ('matched',           'withdrawn'),
    ('drafting',          'awaiting_approval'),
    ('drafting',          'withdrawn'),
    ('awaiting_approval', 'approved'),
    ('awaiting_approval', 'declined'),
    ('awaiting_approval', 'withdrawn'),
    ('approved',          'submitted'),
    ('approved',          'awaiting_approval'),   -- the approval-voiding rule (text changed)
    ('approved',          'withdrawn'),
    ('submitted',         'selected'),
    ('submitted',         'declined'),
    ('submitted',         'expired'),
    ('selected',          'published')
  ) AS t (f, t) WHERE t.f = _from AND t.t = _to)
$$;
REVOKE ALL ON FUNCTION public.ff_pitch_hash(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.ff_pitch_stage_allowed(text, text) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expert_pitches (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id              uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  opportunity_id         uuid NOT NULL,
  entity_id              uuid NOT NULL,
  match_score            integer,
  match_rationale        text,
  draft_text             text,
  draft_last_edited_by   text,
  draft_edited_at        timestamptz,
  expert_input           text,
  stage                  text NOT NULL DEFAULT 'matched',
  approved_at            timestamptz,
  approved_via           text,
  approved_text_hash     text,
  approved_name          text,
  approved_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approval_permission_id uuid,
  declined_at            timestamptz,
  declined_by            text,
  decline_reason         text,
  withdrawn_at           timestamptz,
  withdrawn_reason       text,
  submitted_at           timestamptz,
  submitted_by_kind      text,
  submission_channel     text,
  provider_submission_id text,
  outcome_recorded_at    timestamptz,
  placement_url          text,
  media_feature_id       uuid,
  task_ref_id            uuid,
  data_source            text,
  record_key             text,
  created_by             uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expert_pitches_tenant_key UNIQUE (client_id, id),
  CONSTRAINT expert_pitches_one_per_expert UNIQUE (client_id, opportunity_id, entity_id),
  CONSTRAINT expert_pitches_opportunity_fk FOREIGN KEY (client_id, opportunity_id)
    REFERENCES public.authority_opportunities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT expert_pitches_entity_fk FOREIGN KEY (client_id, entity_id)
    REFERENCES public.authority_entities (client_id, id) ON DELETE CASCADE,
  CONSTRAINT expert_pitches_permission_fk FOREIGN KEY (client_id, approval_permission_id)
    REFERENCES public.expert_permissions (client_id, id) ON DELETE SET NULL (approval_permission_id),
  CONSTRAINT expert_pitches_media_feature_fk FOREIGN KEY (client_id, media_feature_id)
    REFERENCES public.media_features (client_id, id) ON DELETE SET NULL (media_feature_id),
  CONSTRAINT expert_pitches_task_fk FOREIGN KEY (client_id, task_ref_id)
    REFERENCES public.fulfillment_task_refs (client_id, id) ON DELETE SET NULL (task_ref_id),
  CONSTRAINT expert_pitches_stage CHECK (stage IN
    ('matched', 'drafting', 'awaiting_approval', 'approved', 'submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn')),
  CONSTRAINT expert_pitches_score CHECK (match_score IS NULL OR match_score BETWEEN 0 AND 100),
  CONSTRAINT expert_pitches_text CHECK ((draft_text IS NULL OR char_length(draft_text) <= 10000)
    AND (expert_input IS NULL OR char_length(expert_input) <= 10000)
    AND (match_rationale IS NULL OR char_length(match_rationale) <= 2000)
    AND (decline_reason IS NULL OR char_length(decline_reason) <= 2000)
    AND (withdrawn_reason IS NULL OR char_length(withdrawn_reason) <= 2000)
    AND (provider_submission_id IS NULL OR char_length(provider_submission_id) <= 200)),
  CONSTRAINT expert_pitches_approved_via CHECK (approved_via IS NULL OR approved_via IN ('expert_portal', 'standing_permission')),
  CONSTRAINT expert_pitches_approval_together CHECK ((approved_at IS NULL) = (approved_via IS NULL) AND (approved_at IS NULL) = (approved_text_hash IS NULL)),
  CONSTRAINT expert_pitches_hash_shape CHECK (approved_text_hash IS NULL OR approved_text_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT expert_pitches_approved_name CHECK (approved_name IS NULL OR char_length(btrim(approved_name)) BETWEEN 1 AND 200),
  CONSTRAINT expert_pitches_portal_needs_name CHECK (approved_via IS DISTINCT FROM 'expert_portal' OR approved_name IS NOT NULL),
  CONSTRAINT expert_pitches_approved_needs_approval CHECK (stage NOT IN ('approved', 'submitted', 'selected', 'published') OR approved_at IS NOT NULL),
  CONSTRAINT expert_pitches_awaiting_needs_text CHECK (stage <> 'awaiting_approval' OR char_length(btrim(COALESCE(draft_text, ''))) > 0),
  CONSTRAINT expert_pitches_submitted_needs_time CHECK (stage NOT IN ('submitted', 'selected', 'published') OR submitted_at IS NOT NULL),
  CONSTRAINT expert_pitches_published_needs_url CHECK (stage <> 'published' OR placement_url IS NOT NULL),
  CONSTRAINT expert_pitches_placement_url CHECK (placement_url IS NULL OR placement_url = public.normalize_page_url(placement_url)),
  CONSTRAINT expert_pitches_channel CHECK (submission_channel IS NULL OR submission_channel IN ('featured', 'email', 'form', 'other')),
  CONSTRAINT expert_pitches_submitted_by CHECK (submitted_by_kind IS NULL OR submitted_by_kind IN ('admin', 'fmm', 'agent')),
  CONSTRAINT expert_pitches_declined_by CHECK (declined_by IS NULL OR declined_by IN ('expert', 'outlet')),
  CONSTRAINT expert_pitches_draft_editor CHECK (draft_last_edited_by IS NULL OR draft_last_edited_by IN ('admin', 'fmm', 'agent', 'expert'))
);
CREATE INDEX IF NOT EXISTS idx_expert_pitches_client_stage  ON public.expert_pitches (client_id, stage);
CREATE INDEX IF NOT EXISTS idx_expert_pitches_entity        ON public.expert_pitches (client_id, entity_id, stage);
CREATE INDEX IF NOT EXISTS idx_expert_pitches_opportunity   ON public.expert_pitches (client_id, opportunity_id);
CREATE UNIQUE INDEX IF NOT EXISTS expert_pitches_client_record_key
  ON public.expert_pitches (client_id, record_key) WHERE record_key IS NOT NULL;
COMMENT ON TABLE public.expert_pitches IS
  'One pitch of one expert for one opportunity. Stage changes go through ff_pitch_apply only; approval is for the exact text (approved_text_hash). Staff and agents read it; writes only through SECURITY DEFINER functions.';
COMMENT ON COLUMN public.expert_pitches.match_score IS 'Our own 0-100 score of the match. Staff and agents only: NEVER shown to the expert.';
COMMENT ON COLUMN public.expert_pitches.match_rationale IS 'Why we thought of this expert. Shared with the expert.';
COMMENT ON COLUMN public.expert_pitches.expert_input IS 'The expert''s own notes or quote. Written only by the expert through the portal.';

-- Media features can say which pitch (and which backlink) they came from.
ALTER TABLE public.media_features
  ADD COLUMN IF NOT EXISTS pitch_id    uuid,
  ADD COLUMN IF NOT EXISTS backlink_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'media_features_pitch_fk') THEN
    ALTER TABLE public.media_features ADD CONSTRAINT media_features_pitch_fk FOREIGN KEY (client_id, pitch_id)
      REFERENCES public.expert_pitches (client_id, id) ON DELETE SET NULL (pitch_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'media_features_backlink_fk') THEN
    ALTER TABLE public.media_features ADD CONSTRAINT media_features_backlink_fk FOREIGN KEY (client_id, backlink_id)
      REFERENCES public.backlinks (client_id, id) ON DELETE SET NULL (backlink_id);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS media_features_one_per_pitch ON public.media_features (client_id, pitch_id) WHERE pitch_id IS NOT NULL;

-- Tasks can point at a pitch.
ALTER TABLE public.fulfillment_task_refs DROP CONSTRAINT IF EXISTS fulfillment_task_refs_source;
ALTER TABLE public.fulfillment_task_refs ADD CONSTRAINT fulfillment_task_refs_source CHECK (
  source_type IN ('none', 'buyer_question', 'website_page', 'service',
                  'keyword', 'technical_seo_issue', 'authority_opportunity', 'website_health_check', 'expert_pitch')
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
    WHEN 'expert_pitch'          THEN EXISTS (SELECT 1 FROM public.expert_pitches          WHERE id = _source_id AND client_id = _client_id)
    ELSE false END;
$$;
REVOKE ALL ON FUNCTION public.ff_source_exists(uuid, text, uuid) FROM PUBLIC, anon, authenticated;

-- The edit guard must not treat the new link columns as a substantive change to a verified media feature.
-- Same function as 20261212100000 with two names added to the housekeeping list.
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
                         'keyword_normalized', 'normalized_question', 'pitch_id', 'backlink_id'];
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

-- ---------------------------------------------------------------------------
-- 4. Triggers: expert only, updated_at, audit, and the stage guard
-- ---------------------------------------------------------------------------
-- The guard enforces, on the table itself and whoever writes:
--   * a new pitch starts as 'matched' with no approval;
--   * a stage change must be in the transition table;
--   * becoming 'approved' needs the expert's own approval (GUC set by the portal path) or an admin/FMM under a
--     standing permission, and the stored hash must be the hash of the text;
--   * becoming 'submitted' needs the stored hash to equal the hash of the current text;
--   * the text cannot change once submitted; changing it while approved voids the approval;
--   * the approval fields are not editable on their own.
CREATE OR REPLACE FUNCTION public.ff_pitch_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_expert boolean := current_setting('app.ff_actor_kind', true) = 'expert';
  v_kind text := public.fulfillment_caller_kind();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.stage <> 'matched' OR NEW.approved_at IS NOT NULL OR NEW.submitted_at IS NOT NULL OR NEW.placement_url IS NOT NULL
       OR NEW.media_feature_id IS NOT NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A pitch always starts as matched, with no approval or outcome.');
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.client_id <> OLD.client_id OR NEW.opportunity_id <> OLD.opportunity_id OR NEW.entity_id <> OLD.entity_id THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A pitch cannot be moved to another client, opportunity or expert.');
  END IF;

  -- The text.
  IF NEW.draft_text IS DISTINCT FROM OLD.draft_text THEN
    IF OLD.stage IN ('submitted', 'selected', 'published', 'declined', 'expired', 'withdrawn') THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The wording can no longer be changed: the pitch is ' || OLD.stage || '.');
    END IF;
    IF OLD.stage = 'approved' AND NEW.stage = 'approved' THEN
      -- The approval was for the old text. Void it.
      NEW.stage := 'awaiting_approval';
      NEW.approved_at := NULL; NEW.approved_via := NULL; NEW.approved_text_hash := NULL; NEW.approved_name := NULL;
      NEW.approved_by := NULL; NEW.approval_permission_id := NULL;
    END IF;
  END IF;

  IF NEW.stage IS DISTINCT FROM OLD.stage THEN
    IF NOT public.ff_pitch_stage_allowed(OLD.stage, NEW.stage) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A pitch cannot go from ' || OLD.stage || ' to ' || NEW.stage || '.');
    END IF;
    IF OLD.stage = 'approved' AND NEW.stage = 'awaiting_approval' THEN
      NEW.approved_at := NULL; NEW.approved_via := NULL; NEW.approved_text_hash := NULL; NEW.approved_name := NULL;
      NEW.approved_by := NULL; NEW.approval_permission_id := NULL;
    END IF;
    IF NEW.stage = 'approved' THEN
      IF NEW.approved_at IS NULL OR NEW.approved_text_hash IS DISTINCT FROM public.ff_pitch_hash(NEW.draft_text) THEN
        PERFORM public.ff_fail('APPROVAL_REQUIRED', 'The approval must be recorded for the exact wording of the pitch.');
      END IF;
      IF NEW.approved_via = 'expert_portal' THEN
        IF NOT v_expert THEN
          PERFORM public.ff_fail('FORBIDDEN', 'Only the expert can approve a pitch on their page.');
        END IF;
      ELSIF NEW.approved_via = 'standing_permission' THEN
        IF COALESCE(v_kind, '') NOT IN ('admin', 'fmm') THEN
          PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can approve under a standing permission.');
        END IF;
        IF NEW.approval_permission_id IS NULL OR NEW.approved_by IS DISTINCT FROM auth.uid()
           OR NOT public.fulfillment_expert_has_permission(NEW.client_id, NEW.entity_id, 'quote_without_per_pitch_approval') THEN
          PERFORM public.ff_fail('APPROVAL_REQUIRED', 'There is no active standing permission to quote this expert without asking.');
        END IF;
      END IF;
    ELSIF NEW.stage = 'submitted' THEN
      IF NEW.approved_text_hash IS DISTINCT FROM public.ff_pitch_hash(NEW.draft_text) THEN
        PERFORM public.ff_fail('APPROVAL_REQUIRED', 'The approval is not for the wording being submitted.');
      END IF;
    END IF;
  ELSE
    -- No stage change: the approval fields stay as they are (the void above is the only way they clear).
    IF NEW.approved_at IS DISTINCT FROM OLD.approved_at OR NEW.approved_via IS DISTINCT FROM OLD.approved_via
       OR NEW.approved_text_hash IS DISTINCT FROM OLD.approved_text_hash OR NEW.approved_name IS DISTINCT FROM OLD.approved_name
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR (NEW.approval_permission_id IS DISTINCT FROM OLD.approval_permission_id AND NEW.approval_permission_id IS NOT NULL) THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The approval cannot be edited.');
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ff_pitch_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS expert_pitches_expert_only ON public.expert_pitches;
CREATE TRIGGER expert_pitches_expert_only BEFORE INSERT OR UPDATE OF client_id, entity_id ON public.expert_pitches
  FOR EACH ROW EXECUTE FUNCTION public.ff_require_expert_entity();
DROP TRIGGER IF EXISTS expert_pitches_guard ON public.expert_pitches;
CREATE TRIGGER expert_pitches_guard BEFORE INSERT OR UPDATE ON public.expert_pitches
  FOR EACH ROW EXECUTE FUNCTION public.ff_pitch_guard();
DROP TRIGGER IF EXISTS update_expert_pitches_updated_at ON public.expert_pitches;
CREATE TRIGGER update_expert_pitches_updated_at BEFORE UPDATE ON public.expert_pitches
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS expert_pitches_audit ON public.expert_pitches;
CREATE TRIGGER expert_pitches_audit AFTER INSERT OR UPDATE OR DELETE ON public.expert_pitches
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_audit();

REVOKE ALL ON public.expert_pitches FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.expert_pitches TO authenticated;
ALTER TABLE public.expert_pitches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authority staff can read" ON public.expert_pitches;
CREATE POLICY "Authority staff can read" ON public.expert_pitches FOR SELECT TO authenticated
  USING (client_id IN (SELECT public.fulfillment_module_client_ids('authority')));

-- History: the pitch has a record type (not verifiable) so the staff history panel can show it.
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

-- ---------------------------------------------------------------------------
-- 5. Opportunity functions: same behaviour as before, plus the new fields.
--    The earlier signatures are dropped (a second overload would make named calls ambiguous).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text);
DROP FUNCTION IF EXISTS public.fulfillment_update_authority_opportunity(uuid, uuid, text, text, text, text, text, date, boolean, text, uuid, boolean, uuid[], text, text, timestamptz);

CREATE OR REPLACE FUNCTION public.fulfillment_upsert_authority_opportunity(
  _client_id uuid, _record_key text, _opportunity_type text, _title text,
  _organization text DEFAULT NULL, _opportunity_target text DEFAULT NULL, _opportunity_rationale text DEFAULT NULL,
  _opportunity_stage text DEFAULT NULL, _opportunity_deadline date DEFAULT NULL, _entity_id uuid DEFAULT NULL,
  _service_ids uuid[] DEFAULT NULL, _data_source text DEFAULT NULL, _source_url text DEFAULT NULL,
  _provider text DEFAULT NULL, _provider_result_id text DEFAULT NULL, _opportunity_kind text DEFAULT NULL,
  _outlet text DEFAULT NULL, _request_summary text DEFAULT NULL, _request_detail text DEFAULT NULL,
  _internal_notes text DEFAULT NULL, _source_link text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  o public.authority_opportunities;
  v_target text;
  v_link text;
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
  IF _source_link IS NOT NULL AND btrim(_source_link) <> '' THEN
    PERFORM public.ff_check_source_url(_source_link);
    v_link := public.normalize_page_url(_source_link);
    IF v_link IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'The learn-more link must be a full http or https URL.');
    END IF;
  END IF;
  IF _record_key IS NULL OR length(btrim(_record_key)) NOT BETWEEN 8 AND 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity needs a stable key of 8 to 200 characters.');
  END IF;
  IF _service_ids IS NOT NULL AND cardinality(_service_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity can be linked to at most 20 services.');
  END IF;
  IF length(COALESCE(_outlet, '')) > 200 OR length(COALESCE(_request_summary, '')) > 1000
     OR length(COALESCE(_request_detail, '')) > 10000 OR length(COALESCE(_internal_notes, '')) > 10000
     OR length(COALESCE(_provider_result_id, '')) > 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'A text field is too long.');
  END IF;
  BEGIN
    SELECT * INTO o FROM public.authority_opportunities WHERE client_id = _client_id AND record_key = btrim(_record_key) FOR UPDATE;
    IF o.id IS NULL THEN
      INSERT INTO public.authority_opportunities (client_id, entity_id, opportunity_type, title, organization, opportunity_target,
        opportunity_rationale, opportunity_stage, opportunity_deadline, data_source, source_url, first_discovered_on,
        record_key, created_by, provider, provider_result_id, opportunity_kind, outlet, request_summary, request_detail,
        internal_notes, source_link)
      VALUES (_client_id, _entity_id, _opportunity_type, btrim(_title), _organization, v_target, _opportunity_rationale,
        COALESCE(_opportunity_stage, 'proposed'), _opportunity_deadline, _data_source, _source_url, CURRENT_DATE,
        btrim(_record_key), auth.uid(), COALESCE(_provider, 'manual'), NULLIF(btrim(_provider_result_id), ''), _opportunity_kind,
        NULLIF(btrim(_outlet), ''), NULLIF(btrim(_request_summary), ''), NULLIF(btrim(_request_detail), ''),
        NULLIF(btrim(_internal_notes), ''), v_link)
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
        source_url            = COALESCE(_source_url, source_url),
        provider              = COALESCE(_provider, provider),
        provider_result_id    = COALESCE(NULLIF(btrim(_provider_result_id), ''), provider_result_id),
        opportunity_kind      = COALESCE(_opportunity_kind, opportunity_kind),
        outlet                = public.ff_patch_text(_outlet, outlet),
        request_summary       = public.ff_patch_text(_request_summary, request_summary),
        request_detail        = public.ff_patch_text(_request_detail, request_detail),
        internal_notes        = public.ff_patch_text(_internal_notes, internal_notes),
        source_link           = COALESCE(v_link, source_link)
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
      PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity is not valid (type, title, stage, provider and kind are checked).');
    WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This opportunity (or its provider id) was saved by someone else at the same moment, or already exists. Try again.');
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
  _expected_updated_at timestamptz DEFAULT NULL,
  _provider text DEFAULT NULL, _opportunity_kind text DEFAULT NULL, _outlet text DEFAULT NULL,
  _request_summary text DEFAULT NULL, _request_detail text DEFAULT NULL, _internal_notes text DEFAULT NULL,
  _source_link text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  o public.authority_opportunities;
  v_agent boolean := public.fulfillment_caller_kind() = 'agent';
  v_title text; v_type text; v_target text; v_link text;
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF v_agent AND _opportunity_stage IN ('approved', 'won') THEN
    PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can approve an opportunity or mark it won.');
  END IF;
  PERFORM public.ff_check_source_url(_source_url);
  IF _service_ids IS NOT NULL AND cardinality(_service_ids) > 20 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'An opportunity can be linked to at most 20 services.');
  END IF;
  IF length(COALESCE(_organization, '')) > 200 OR length(COALESCE(_opportunity_rationale, '')) > 4000
     OR length(COALESCE(_outlet, '')) > 200 OR length(COALESCE(_request_summary, '')) > 1000
     OR length(COALESCE(_request_detail, '')) > 10000 OR length(COALESCE(_internal_notes, '')) > 10000 THEN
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
  v_link := o.source_link;
  IF _source_link IS NOT NULL THEN
    IF btrim(_source_link) = '' THEN
      v_link := NULL;
    ELSE
      PERFORM public.ff_check_source_url(_source_link);
      v_link := public.normalize_page_url(_source_link);
      IF v_link IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The learn-more link must be a full http or https URL.');
      END IF;
    END IF;
  END IF;
  v_title := COALESCE(NULLIF(btrim(_title), ''), o.title);
  v_type  := COALESCE(_opportunity_type, o.opportunity_type);
  IF (lower(v_title) <> lower(btrim(o.title)) OR v_type <> o.opportunity_type)
     AND EXISTS (SELECT 1 FROM public.authority_opportunities x
                  WHERE x.client_id = _client_id AND x.id <> o.id AND x.opportunity_type = v_type
                    AND lower(btrim(x.title)) = lower(v_title)
                    AND x.opportunity_stage NOT IN ('lost', 'dismissed', 'closed')) THEN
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
      source_url            = COALESCE(NULLIF(btrim(_source_url), ''), source_url),
      provider              = COALESCE(_provider, provider),
      opportunity_kind      = COALESCE(_opportunity_kind, opportunity_kind),
      outlet                = public.ff_patch_text(_outlet, outlet),
      request_summary       = public.ff_patch_text(_request_summary, request_summary),
      request_detail        = public.ff_patch_text(_request_detail, request_detail),
      internal_notes        = public.ff_patch_text(_internal_notes, internal_notes),
      source_link           = v_link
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
      PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity is not valid (type, title, stage, provider and kind are checked).');
  END;
  RETURN jsonb_build_object('opportunity', to_jsonb(o),
    'service_ids', COALESCE((SELECT jsonb_agg(service_id) FROM public.authority_opportunity_services WHERE opportunity_id = o.id), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------------------
-- 6. ff_pitch_apply: the ONE place a pitch changes
--    Internal: executable by nobody through the API. Callers (the typed functions below and the portal
--    functions) check the client, module, role and rate limit first and pass the actor.
--    Actions: save_draft, request_approval, approve_expert, decline_expert, approve_permission, submit,
--             outcome, withdraw, save_input. Repeating an action that already happened changes nothing.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ff_pitch_apply(
  _client_id uuid, _pitch_id uuid, _action text, _actor text, _args jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  p public.expert_pitches;
  p2 public.expert_pitches;
  o public.authority_opportunities;
  mf public.media_features;
  e_name text;
  v_text text;
  v_name text;
  v_changed boolean := true;
  v_voided boolean := false;
  v_perm uuid;
  v_url text;
  v_outcome text;
  v_channel text;
  v_cover text;
  v_pub date;
  v_note text;
  v_person boolean := _actor IN ('admin', 'fmm');
  v_staff boolean := _actor IN ('admin', 'fmm', 'agent');
BEGIN
  IF _actor NOT IN ('admin', 'fmm', 'agent', 'expert') THEN
    RAISE EXCEPTION 'ff_pitch_apply: unknown actor';
  END IF;
  IF _actor = 'expert' THEN PERFORM set_config('app.ff_actor_kind', 'expert', true); END IF;

  SELECT * INTO p FROM public.expert_pitches WHERE id = _pitch_id AND client_id = _client_id FOR UPDATE;
  IF p.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The pitch was not found for this client.');
  END IF;
  SELECT * INTO o FROM public.authority_opportunities WHERE client_id = _client_id AND id = p.opportunity_id;

  CASE _action
    -- ---------------------------------------------------------------------------------------------
    WHEN 'save_draft' THEN
      v_text := btrim(COALESCE(_args ->> 'draft_text', ''));
      IF v_text = '' OR char_length(v_text) > 10000 THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The wording must be between 1 and 10,000 characters.');
      END IF;
      IF _actor = 'expert' THEN
        IF p.stage <> 'awaiting_approval' THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'The wording can only be edited while the pitch is waiting for your approval.');
        END IF;
      ELSIF p.stage NOT IN ('matched', 'drafting', 'awaiting_approval', 'approved') THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The wording can no longer be changed: the pitch is ' || p.stage || '.');
      END IF;
      IF p.draft_text IS NOT DISTINCT FROM v_text THEN
        v_changed := false;
      ELSE
        UPDATE public.expert_pitches SET
          draft_text = v_text,
          stage = CASE p.stage WHEN 'matched' THEN 'drafting' ELSE p.stage END,   -- 'approved' stays: the guard voids it
          draft_last_edited_by = _actor, draft_edited_at = now()
        WHERE id = p.id RETURNING * INTO p2;
        v_voided := (p.stage = 'approved' AND p2.stage = 'awaiting_approval');
        IF v_voided THEN
          PERFORM public.ff_pitch_log(_client_id, p.id, 'approval voided: text changed', _actor);
        END IF;
        p := p2;
      END IF;

    -- ---------------------------------------------------------------------------------------------
    WHEN 'request_approval' THEN
      IF NOT v_staff THEN PERFORM public.ff_fail('FORBIDDEN', 'Only staff or an agent request an expert''s approval.'); END IF;
      IF p.stage = 'awaiting_approval' THEN
        v_changed := false;
      ELSIF p.stage = 'matched' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Save a draft of the pitch first, then ask for approval.');
      ELSIF p.stage <> 'drafting' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Approval can only be requested for a pitch that is being drafted (this one is ' || p.stage || ').');
      ELSIF btrim(COALESCE(p.draft_text, '')) = '' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Save the wording of the pitch before asking for approval.');
      ELSE
        UPDATE public.expert_pitches SET stage = 'awaiting_approval' WHERE id = p.id RETURNING * INTO p;
      END IF;

    -- ---------------------------------------------------------------------------------------------
    WHEN 'approve_expert' THEN
      IF _actor <> 'expert' THEN
        PERFORM public.ff_fail('FORBIDDEN', 'Only the expert can approve a pitch on their approvals page.');
      END IF;
      v_name := btrim(COALESCE(_args ->> 'typed_name', ''));
      IF char_length(v_name) NOT BETWEEN 2 AND 200 THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Type your name to approve.');
      END IF;
      IF p.stage = 'approved' AND p.approved_via = 'expert_portal'
         AND p.approved_text_hash = public.ff_pitch_hash(btrim(COALESCE(_args ->> 'shown_text', ''))) THEN
        v_changed := false;
      ELSIF p.stage <> 'awaiting_approval' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'This pitch is not waiting for your approval.');
      ELSIF btrim(COALESCE(_args ->> 'shown_text', '')) <> p.draft_text THEN
        PERFORM public.ff_fail('CONFLICT', 'The wording changed since you opened it.');
      ELSE
        UPDATE public.expert_pitches SET
          stage = 'approved', approved_at = now(), approved_via = 'expert_portal',
          approved_text_hash = public.ff_pitch_hash(draft_text), approved_name = v_name,
          approved_by = NULL, approval_permission_id = NULL
        WHERE id = p.id RETURNING * INTO p;
      END IF;

    WHEN 'decline_expert' THEN
      IF _actor <> 'expert' THEN
        PERFORM public.ff_fail('FORBIDDEN', 'Only the expert can decline a pitch on their approvals page.');
      END IF;
      v_note := NULLIF(btrim(COALESCE(_args ->> 'reason', '')), '');
      IF v_note IS NOT NULL AND char_length(v_note) > 2000 THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The reason is too long.');
      END IF;
      IF p.stage = 'declined' AND p.declined_by = 'expert' THEN
        v_changed := false;
      ELSIF p.stage <> 'awaiting_approval' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'This pitch is not waiting for your approval.');
      ELSE
        UPDATE public.expert_pitches SET stage = 'declined', declined_at = now(), declined_by = 'expert', decline_reason = v_note
         WHERE id = p.id RETURNING * INTO p;
      END IF;

    -- ---------------------------------------------------------------------------------------------
    WHEN 'approve_permission' THEN
      IF NOT v_person THEN
        PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team (never an agent) can approve under a standing permission.');
      END IF;
      IF p.stage = 'approved' AND p.approved_via = 'standing_permission' THEN
        v_changed := false;
      ELSIF p.stage <> 'awaiting_approval' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Only a pitch that is waiting for approval can be approved (this one is ' || p.stage || ').');
      ELSE
        IF NOT public.fulfillment_expert_has_permission(_client_id, p.entity_id, 'quote_without_per_pitch_approval') THEN
          PERFORM public.ff_fail('APPROVAL_REQUIRED', 'This expert has no active standing permission to be quoted without approving each pitch. They must approve it themselves.');
        END IF;
        SELECT pm.id INTO v_perm FROM public.expert_permissions pm
         WHERE pm.client_id = _client_id AND pm.entity_id = p.entity_id AND pm.permission_type = 'quote_without_per_pitch_approval'
           AND pm.status = 'granted' AND pm.granted_on <= CURRENT_DATE AND (pm.expires_on IS NULL OR pm.expires_on >= CURRENT_DATE)
         ORDER BY pm.created_at DESC LIMIT 1;
        UPDATE public.expert_pitches SET
          stage = 'approved', approved_at = now(), approved_via = 'standing_permission',
          approved_text_hash = public.ff_pitch_hash(draft_text), approved_name = NULL,
          approved_by = auth.uid(), approval_permission_id = v_perm
        WHERE id = p.id RETURNING * INTO p;
      END IF;

    -- ---------------------------------------------------------------------------------------------
    WHEN 'submit' THEN
      IF NOT v_staff THEN PERFORM public.ff_fail('FORBIDDEN', 'Only staff or an agent record a submission.'); END IF;
      v_channel := COALESCE(_args ->> 'submission_channel', 'other');
      IF v_channel NOT IN ('featured', 'email', 'form', 'other') THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The submission channel must be featured, email, form or other.');
      END IF;
      IF p.stage IN ('submitted', 'selected', 'published') THEN
        v_changed := false;
      ELSIF p.stage <> 'approved' THEN
        PERFORM public.ff_fail('APPROVAL_REQUIRED', 'A pitch cannot be submitted until the expert has approved it (this one is ' || p.stage || ').');
      ELSIF p.approved_text_hash IS DISTINCT FROM public.ff_pitch_hash(p.draft_text) THEN
        PERFORM public.ff_fail('APPROVAL_REQUIRED', 'The approval is not for the wording being submitted.');
      ELSIF p.approved_via = 'standing_permission'
            AND NOT public.fulfillment_expert_has_permission(_client_id, p.entity_id, 'quote_without_per_pitch_approval') THEN
        PERFORM public.ff_fail('APPROVAL_REQUIRED', 'The standing permission this approval relied on is no longer active. The expert must approve this pitch themselves.');
      ELSE
        UPDATE public.expert_pitches SET
          stage = 'submitted', submitted_at = COALESCE((_args ->> 'submitted_at')::timestamptz, now()), submitted_by_kind = _actor,
          submission_channel = v_channel, provider_submission_id = NULLIF(btrim(COALESCE(_args ->> 'provider_submission_id', '')), '')
        WHERE id = p.id RETURNING * INTO p;
      END IF;

    -- ---------------------------------------------------------------------------------------------
    WHEN 'outcome' THEN
      IF NOT v_staff THEN PERFORM public.ff_fail('FORBIDDEN', 'Only staff or an agent record an outcome.'); END IF;
      v_outcome := _args ->> 'outcome';
      v_note := NULLIF(btrim(COALESCE(_args ->> 'note', '')), '');
      IF v_outcome NOT IN ('selected', 'declined', 'expired', 'published') THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The outcome must be selected, declined, expired or published.');
      END IF;
      IF v_note IS NOT NULL AND char_length(v_note) > 2000 THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'The note is too long.');
      END IF;
      IF v_outcome = 'selected' THEN
        IF p.stage IN ('selected', 'published') THEN v_changed := false;
        ELSIF p.stage <> 'submitted' THEN PERFORM public.ff_fail('INVALID_INPUT', 'Only a submitted pitch can be selected (this one is ' || p.stage || ').');
        ELSE UPDATE public.expert_pitches SET stage = 'selected', outcome_recorded_at = now() WHERE id = p.id RETURNING * INTO p; END IF;
      ELSIF v_outcome = 'declined' THEN
        IF p.stage = 'declined' AND p.declined_by = 'outlet' THEN v_changed := false;
        ELSIF p.stage <> 'submitted' THEN PERFORM public.ff_fail('INVALID_INPUT', 'Only a submitted pitch can be declined by the outlet (this one is ' || p.stage || ').');
        ELSE UPDATE public.expert_pitches SET stage = 'declined', declined_at = now(), declined_by = 'outlet', decline_reason = v_note,
               outcome_recorded_at = now() WHERE id = p.id RETURNING * INTO p; END IF;
      ELSIF v_outcome = 'expired' THEN
        IF p.stage = 'expired' THEN v_changed := false;
        ELSIF p.stage <> 'submitted' THEN PERFORM public.ff_fail('INVALID_INPUT', 'Only a submitted pitch can expire (this one is ' || p.stage || ').');
        ELSE UPDATE public.expert_pitches SET stage = 'expired', outcome_recorded_at = now() WHERE id = p.id RETURNING * INTO p; END IF;
      ELSE
        -- published
        IF p.stage = 'published' THEN
          v_changed := false;
        ELSIF p.stage <> 'selected' THEN
          PERFORM public.ff_fail('INVALID_INPUT', 'Record "selected" first: only a selected pitch can be published (this one is ' || p.stage || ').');
        ELSE
          v_url := public.normalize_page_url(NULLIF(btrim(COALESCE(_args ->> 'placement_url', '')), ''));
          IF v_url IS NULL OR char_length(v_url) > 2000 OR v_url !~* '^https?://[^[:space:]]+$' THEN
            PERFORM public.ff_fail('INVALID_INPUT', 'A published pitch needs the address of the placement (a full http or https URL).');
          END IF;
          v_cover := COALESCE(NULLIF(_args ->> 'coverage_type', ''), 'expert_quote');
          IF v_cover NOT IN ('expert_quote', 'earned_editorial') THEN
            PERFORM public.ff_fail('INVALID_INPUT', 'The coverage type must be expert_quote or earned_editorial.');
          END IF;
          v_pub := COALESCE(NULLIF(_args ->> 'published_date', '')::date, CURRENT_DATE);
          SELECT e.name INTO e_name FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = p.entity_id;
          SELECT * INTO mf FROM public.media_features WHERE client_id = _client_id AND feature_url = v_url
             AND entity_id IS NOT DISTINCT FROM p.entity_id FOR UPDATE;
          IF mf.id IS NOT NULL AND mf.pitch_id IS NOT NULL AND mf.pitch_id <> p.id THEN
            PERFORM public.ff_fail('CONFLICT', 'That placement is already recorded for another pitch.');
          END IF;
          IF mf.id IS NULL THEN
            INSERT INTO public.media_features (client_id, entity_id, publication, feature_url, coverage_type, mentioned_entity,
                                               published_date, data_source, first_discovered_on, verification_status, record_key,
                                               created_by, pitch_id)
            VALUES (_client_id, p.entity_id, left(COALESCE(NULLIF(btrim(o.outlet), ''), NULLIF(btrim(o.organization), ''), btrim(o.title)), 200),
                    v_url, v_cover, left(e_name, 300), v_pub, COALESCE(o.provider, 'manual'), CURRENT_DATE,
                    CASE WHEN _actor = 'agent' THEN 'provider_reported' ELSE 'needs_review' END, 'pitch:' || p.id::text,
                    auth.uid(), p.id)
            RETURNING * INTO mf;
          ELSE
            UPDATE public.media_features SET pitch_id = p.id WHERE id = mf.id RETURNING * INTO mf;
          END IF;
          UPDATE public.expert_pitches SET stage = 'published', placement_url = v_url, media_feature_id = mf.id, outcome_recorded_at = now()
           WHERE id = p.id RETURNING * INTO p;
          UPDATE public.authority_opportunities SET opportunity_stage = 'won' WHERE client_id = _client_id AND id = p.opportunity_id;
        END IF;
      END IF;

    -- ---------------------------------------------------------------------------------------------
    WHEN 'withdraw' THEN
      IF NOT v_person THEN PERFORM public.ff_fail('FORBIDDEN', 'Only a person on the Spearlance team can withdraw a pitch.'); END IF;
      IF p.stage = 'withdrawn' THEN
        v_changed := false;
      ELSIF p.stage NOT IN ('matched', 'drafting', 'awaiting_approval', 'approved') THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'A pitch can only be withdrawn before it is submitted (this one is ' || p.stage || ').');
      ELSE
        v_note := NULLIF(btrim(COALESCE(_args ->> 'reason', '')), '');
        IF v_note IS NOT NULL AND char_length(v_note) > 2000 THEN PERFORM public.ff_fail('INVALID_INPUT', 'The reason is too long.'); END IF;
        UPDATE public.expert_pitches SET stage = 'withdrawn', withdrawn_at = now(), withdrawn_reason = v_note WHERE id = p.id RETURNING * INTO p;
      END IF;

    -- ---------------------------------------------------------------------------------------------
    WHEN 'save_input' THEN
      IF _actor <> 'expert' THEN PERFORM public.ff_fail('FORBIDDEN', 'Only the expert writes their own notes.'); END IF;
      IF p.stage NOT IN ('matched', 'drafting', 'awaiting_approval') THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Your notes can only be changed before you approve.');
      END IF;
      v_text := NULLIF(btrim(COALESCE(_args ->> 'expert_input', '')), '');
      IF v_text IS NOT NULL AND char_length(v_text) > 10000 THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Your notes are too long.');
      END IF;
      IF p.expert_input IS NOT DISTINCT FROM v_text THEN
        v_changed := false;
      ELSE
        UPDATE public.expert_pitches SET expert_input = v_text WHERE id = p.id RETURNING * INTO p;
      END IF;

    ELSE
      RAISE EXCEPTION 'ff_pitch_apply: unknown action %', _action;
  END CASE;

  IF _actor = 'expert' THEN PERFORM set_config('app.ff_actor_kind', '', true); END IF;
  RETURN jsonb_build_object('id', p.id, 'changed', v_changed, 'voided', v_voided, 'stage', p.stage);
END $$;
REVOKE ALL ON FUNCTION public.ff_pitch_apply(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- A named audit event for a pitch (no secrets; the text itself is already in the row history).
CREATE OR REPLACE FUNCTION public.ff_pitch_log(_client_id uuid, _pitch_id uuid, _event text, _kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (_client_id, 'expert_pitches', _pitch_id, 'UPDATE', auth.uid(),
          COALESCE(NULLIF(_kind, ''), public.fulfillment_caller_kind(), CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'other' END),
          NULL, jsonb_build_object('event', _event));
END $$;
REVOKE ALL ON FUNCTION public.ff_pitch_log(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. What staff and agents read
-- ---------------------------------------------------------------------------
-- One pitch with everything staff and agents need. Never returns the stored hash itself, only whether the approval
-- still covers the current text. Internal.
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

-- ---------------------------------------------------------------------------
-- 8. Typed functions for staff and agents
-- ---------------------------------------------------------------------------
-- Opens a call: the caller must hold the client and the Authority module and be admin, FMM or an agent.
CREATE OR REPLACE FUNCTION public.ff_pitch_caller(_client_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE v_kind text := public.fulfillment_caller_kind();
BEGIN
  PERFORM public.ff_require_module(_client_id, 'authority');
  IF v_kind IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to this client.');
  END IF;
  RETURN v_kind;
END $$;
REVOKE ALL ON FUNCTION public.ff_pitch_caller(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Checks the pitch exists for the client and, optionally, that it has not changed since the caller read it.
CREATE OR REPLACE FUNCTION public.ff_pitch_check(_client_id uuid, _pitch_id uuid, _expected timestamptz)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE v_updated timestamptz;
BEGIN
  SELECT updated_at INTO v_updated FROM public.expert_pitches WHERE client_id = _client_id AND id = _pitch_id;
  IF v_updated IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The pitch was not found for this client.');
  END IF;
  PERFORM public.ff_check_expected(v_updated, _expected);
END $$;
REVOKE ALL ON FUNCTION public.ff_pitch_check(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fulfillment_propose_expert_match(
  _client_id uuid, _opportunity_id uuid, _entity_id uuid,
  _match_score integer DEFAULT NULL, _match_rationale text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  o public.authority_opportunities;
  p public.expert_pitches;
  v_created boolean := false;
  v_rationale text := NULLIF(btrim(COALESCE(_match_rationale, '')), '');
BEGIN
  IF _match_score IS NOT NULL AND _match_score NOT BETWEEN 0 AND 100 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The match score must be between 0 and 100.');
  END IF;
  IF v_rationale IS NOT NULL AND char_length(v_rationale) > 2000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The reason for the match is too long (2,000 characters at most).');
  END IF;
  SELECT * INTO o FROM public.authority_opportunities WHERE client_id = _client_id AND id = _opportunity_id;
  IF o.id IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The opportunity was not found for this client.');
  END IF;
  IF o.opportunity_stage IN ('lost', 'dismissed', 'closed') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'This opportunity is closed (' || o.opportunity_stage || '). Nobody can be matched to it.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.authority_entities e WHERE e.client_id = _client_id AND e.id = _entity_id
                  AND e.entity_type = 'expert' AND e.status = 'active') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The expert was not found for this client (or is no longer active).');
  END IF;
  SELECT * INTO p FROM public.expert_pitches WHERE client_id = _client_id AND opportunity_id = _opportunity_id AND entity_id = _entity_id FOR UPDATE;
  IF p.id IS NULL THEN
    BEGIN
      INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score, match_rationale, data_source, record_key, created_by)
      VALUES (_client_id, _opportunity_id, _entity_id, _match_score, v_rationale,
              CASE WHEN v_kind = 'agent' THEN 'agent' ELSE 'staff' END, 'pitch:' || _opportunity_id::text || ':' || _entity_id::text, auth.uid())
      RETURNING * INTO p;
      v_created := true;
    EXCEPTION WHEN unique_violation THEN
      PERFORM public.ff_fail('CONFLICT', 'This match was recorded at the same moment by someone else. Try again.');
    END;
  ELSIF p.stage IN ('matched', 'drafting', 'awaiting_approval') THEN
    UPDATE public.expert_pitches SET
      match_score = COALESCE(_match_score, match_score),
      match_rationale = COALESCE(v_rationale, match_rationale)
    WHERE id = p.id RETURNING * INTO p;
  END IF;
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, p.id), 'created', v_created);
END $$;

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

CREATE OR REPLACE FUNCTION public.fulfillment_request_pitch_approval(
  _client_id uuid, _pitch_id uuid, _expected_updated_at timestamptz DEFAULT NULL)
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
  r := public.ff_pitch_apply(_client_id, _pitch_id, 'request_approval', v_kind);
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, _pitch_id), 'changed', r -> 'changed');
END $$;

-- PEOPLE ONLY (admin or FMM), and only under a recorded, active standing permission.
CREATE OR REPLACE FUNCTION public.fulfillment_approve_pitch_under_permission(
  _client_id uuid, _pitch_id uuid, _expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  r jsonb;
BEGIN
  PERFORM public.ff_require_person('approve a pitch under a standing permission');
  PERFORM public.ff_pitch_check(_client_id, _pitch_id, _expected_updated_at);
  r := public.ff_pitch_apply(_client_id, _pitch_id, 'approve_permission', v_kind);
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, _pitch_id), 'changed', r -> 'changed');
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_record_pitch_submission(
  _client_id uuid, _pitch_id uuid, _submission_channel text DEFAULT 'other',
  _provider_submission_id text DEFAULT NULL, _submitted_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  r jsonb;
BEGIN
  PERFORM public.ff_pitch_check(_client_id, _pitch_id, NULL);
  IF char_length(COALESCE(_provider_submission_id, '')) > 200 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The provider submission id is too long.');
  END IF;
  r := public.ff_pitch_apply(_client_id, _pitch_id, 'submit', v_kind, jsonb_build_object(
         'submission_channel', COALESCE(_submission_channel, 'other'), 'provider_submission_id', _provider_submission_id,
         'submitted_at', _submitted_at));
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, _pitch_id), 'changed', r -> 'changed');
END $$;

CREATE OR REPLACE FUNCTION public.fulfillment_record_pitch_outcome(
  _client_id uuid, _pitch_id uuid, _outcome text, _placement_url text DEFAULT NULL,
  _published_date date DEFAULT NULL, _coverage_type text DEFAULT NULL, _note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  r jsonb;
  v_feature uuid;
BEGIN
  PERFORM public.ff_pitch_check(_client_id, _pitch_id, NULL);
  r := public.ff_pitch_apply(_client_id, _pitch_id, 'outcome', v_kind, jsonb_build_object(
         'outcome', _outcome, 'placement_url', _placement_url, 'published_date', _published_date,
         'coverage_type', _coverage_type, 'note', _note));
  SELECT media_feature_id INTO v_feature FROM public.expert_pitches WHERE client_id = _client_id AND id = _pitch_id;
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, _pitch_id), 'changed', r -> 'changed',
    'media_feature', (SELECT to_jsonb(mf) FROM public.media_features mf WHERE mf.client_id = _client_id AND mf.id = v_feature));
END $$;

-- PEOPLE ONLY.
CREATE OR REPLACE FUNCTION public.fulfillment_withdraw_pitch(_client_id uuid, _pitch_id uuid, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  r jsonb;
BEGIN
  PERFORM public.ff_require_person('withdraw a pitch');
  PERFORM public.ff_pitch_check(_client_id, _pitch_id, NULL);
  r := public.ff_pitch_apply(_client_id, _pitch_id, 'withdraw', v_kind, jsonb_build_object('reason', _reason));
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, _pitch_id), 'changed', r -> 'changed');
END $$;

-- Remembers which task was created for a pitch (the task itself is created by fulfillment_create_task).
CREATE OR REPLACE FUNCTION public.fulfillment_link_pitch_task(_client_id uuid, _pitch_id uuid, _task_ref_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
BEGIN
  PERFORM public.ff_pitch_check(_client_id, _pitch_id, NULL);
  IF NOT EXISTS (SELECT 1 FROM public.fulfillment_task_refs t WHERE t.client_id = _client_id AND t.id = _task_ref_id
                  AND t.source_type = 'expert_pitch' AND t.source_id = _pitch_id) THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'That task was not created for this pitch.');
  END IF;
  UPDATE public.expert_pitches SET task_ref_id = _task_ref_id WHERE client_id = _client_id AND id = _pitch_id AND task_ref_id IS DISTINCT FROM _task_ref_id;
  RETURN jsonb_build_object('pitch', public.ff_pitch_view(_client_id, _pitch_id));
END $$;

-- ---------------------------------------------------------------------------
-- 9. Reads
-- ---------------------------------------------------------------------------
-- Opportunities with their pitches, expert names, stages, deadlines and overdue flags, plus counts by stage.
-- _filters (all optional): provider, opportunity_stage, entity_id, opportunity_id, pitch_id, stages (array of
-- pitch stages), only_overdue (boolean), include_without_pitches (boolean, default true).
-- Staff and agents only: this includes internal_notes and match_score.
CREATE OR REPLACE FUNCTION public.fulfillment_pitch_pipeline(_client_id uuid, _filters jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  f jsonb := COALESCE(_filters, '{}'::jsonb);
  v_provider text := NULLIF(f ->> 'provider', '');
  v_ostage text := NULLIF(f ->> 'opportunity_stage', '');
  v_entity uuid := NULLIF(f ->> 'entity_id', '')::uuid;
  v_opp uuid := NULLIF(f ->> 'opportunity_id', '')::uuid;
  v_pitch uuid := NULLIF(f ->> 'pitch_id', '')::uuid;
  v_stages text[] := CASE WHEN jsonb_typeof(f -> 'stages') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(f -> 'stages')) END;
  v_overdue boolean := COALESCE((f ->> 'only_overdue')::boolean, false);
  v_without boolean := COALESCE((f ->> 'include_without_pitches')::boolean, true);
  v_opps jsonb;
  v_counts jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(x.o ORDER BY x.deadline NULLS LAST, x.created_at DESC, x.id), '[]'::jsonb) INTO v_opps
  FROM (
    SELECT o.id, o.opportunity_deadline AS deadline, o.created_at,
           jsonb_build_object(
             'id', o.id, 'record_key', o.record_key, 'title', o.title, 'organization', o.organization, 'outlet', o.outlet,
             'provider', o.provider, 'provider_result_id', o.provider_result_id, 'opportunity_kind', o.opportunity_kind,
             'opportunity_type', o.opportunity_type, 'opportunity_stage', o.opportunity_stage, 'opportunity_deadline', o.opportunity_deadline,
             'request_summary', o.request_summary, 'request_detail', o.request_detail, 'internal_notes', o.internal_notes,
             'source_link', o.source_link, 'opportunity_rationale', o.opportunity_rationale,
             'created_at', o.created_at, 'updated_at', o.updated_at,
             'pitches', COALESCE((SELECT jsonb_agg(public.ff_pitch_view(p.client_id, p.id) ORDER BY p.created_at, p.id)
                                    FROM public.expert_pitches p
                                   WHERE p.client_id = o.client_id AND p.opportunity_id = o.id
                                     AND (v_entity IS NULL OR p.entity_id = v_entity)
                                     AND (v_pitch IS NULL OR p.id = v_pitch)
                                     AND (v_stages IS NULL OR p.stage = ANY (v_stages))
                                     AND (NOT v_overdue OR (o.opportunity_deadline < CURRENT_DATE
                                          AND p.stage IN ('matched', 'drafting', 'awaiting_approval', 'approved')))), '[]'::jsonb)
           ) AS o
      FROM public.authority_opportunities o
     WHERE o.client_id = _client_id
       AND (v_provider IS NULL OR o.provider = v_provider)
       AND (v_ostage IS NULL OR o.opportunity_stage = v_ostage)
       AND (v_opp IS NULL OR o.id = v_opp)
       AND (EXISTS (SELECT 1 FROM public.expert_pitches p WHERE p.client_id = o.client_id AND p.opportunity_id = o.id
                       AND (v_entity IS NULL OR p.entity_id = v_entity)
                       AND (v_pitch IS NULL OR p.id = v_pitch)
                       AND (v_stages IS NULL OR p.stage = ANY (v_stages))
                       AND (NOT v_overdue OR (o.opportunity_deadline < CURRENT_DATE
                            AND p.stage IN ('matched', 'drafting', 'awaiting_approval', 'approved'))))
            OR (v_without AND v_entity IS NULL AND v_pitch IS NULL AND v_stages IS NULL AND NOT v_overdue
                AND (o.opportunity_kind IS NOT NULL OR o.opportunity_stage IN ('discovered', 'qualified'))))
     ORDER BY o.opportunity_deadline NULLS LAST, o.created_at DESC, o.id
     LIMIT 300
  ) x;

  SELECT COALESCE(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) INTO v_counts
    FROM (SELECT p.stage, count(*) AS n FROM public.expert_pitches p WHERE p.client_id = _client_id GROUP BY p.stage) s;

  RETURN jsonb_build_object('opportunities', v_opps, 'counts_by_stage', v_counts, 'as_of', CURRENT_DATE);
END $$;

-- Simple counts, worked out from the records when asked. Nothing is stored.
--   opportunities_recorded  opportunities created in the range
--   pitches_by_stage        the current stage of pitches created in the range
--   approvals               pitches approved in the range (by the expert, and under a standing permission)
--   submissions             pitches submitted in the range
--   selection_rate          selected-or-published out of submitted pitches that have an outcome (null when none)
--   placements              pitches published in the range;  placements_verified: of those, media features a person verified
CREATE OR REPLACE FUNCTION public.fulfillment_authority_building_summary(_client_id uuid, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_kind text := public.ff_pitch_caller(_client_id);
  v_to date := COALESCE(_to, CURRENT_DATE);
  v_from date := COALESCE(_from, COALESCE(_to, CURRENT_DATE) - 90);
  v_stages jsonb;
  v_decided integer; v_won integer;
BEGIN
  IF v_from > v_to THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The start date is after the end date.');
  END IF;
  SELECT COALESCE(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) INTO v_stages
    FROM (SELECT p.stage, count(*) AS n FROM public.expert_pitches p
           WHERE p.client_id = _client_id AND p.created_at::date BETWEEN v_from AND v_to GROUP BY p.stage) s;
  SELECT count(*) FILTER (WHERE p.stage IN ('selected', 'published', 'declined', 'expired') AND p.outcome_recorded_at IS NOT NULL),
         count(*) FILTER (WHERE p.stage IN ('selected', 'published'))
    INTO v_decided, v_won
    FROM public.expert_pitches p WHERE p.client_id = _client_id AND p.submitted_at IS NOT NULL AND p.submitted_at::date BETWEEN v_from AND v_to;
  RETURN jsonb_build_object(
    'from', v_from, 'to', v_to,
    'opportunities_recorded', (SELECT count(*) FROM public.authority_opportunities o WHERE o.client_id = _client_id AND o.created_at::date BETWEEN v_from AND v_to),
    'pitches_by_stage', v_stages,
    'approvals', jsonb_build_object(
      'total', (SELECT count(*) FROM public.expert_pitches p WHERE p.client_id = _client_id AND p.approved_at::date BETWEEN v_from AND v_to),
      'by_expert', (SELECT count(*) FROM public.expert_pitches p WHERE p.client_id = _client_id AND p.approved_via = 'expert_portal' AND p.approved_at::date BETWEEN v_from AND v_to),
      'under_standing_permission', (SELECT count(*) FROM public.expert_pitches p WHERE p.client_id = _client_id AND p.approved_via = 'standing_permission' AND p.approved_at::date BETWEEN v_from AND v_to)),
    'submissions', (SELECT count(*) FROM public.expert_pitches p WHERE p.client_id = _client_id AND p.submitted_at::date BETWEEN v_from AND v_to),
    'selected', v_won,
    'with_outcome', v_decided,
    'selection_rate', CASE WHEN v_decided > 0 THEN round(v_won::numeric / v_decided, 3) END,
    'placements', (SELECT count(*) FROM public.expert_pitches p WHERE p.client_id = _client_id AND p.stage = 'published' AND p.outcome_recorded_at::date BETWEEN v_from AND v_to),
    'placements_verified', (SELECT count(*) FROM public.expert_pitches p JOIN public.media_features mf ON mf.client_id = p.client_id AND mf.id = p.media_feature_id
                              WHERE p.client_id = _client_id AND p.stage = 'published' AND p.outcome_recorded_at::date BETWEEN v_from AND v_to
                                AND mf.verification_status = 'verified'),
    'overdue_now', (SELECT count(*) FROM public.expert_pitches p JOIN public.authority_opportunities o ON o.client_id = p.client_id AND o.id = p.opportunity_id
                     WHERE p.client_id = _client_id AND o.opportunity_deadline < CURRENT_DATE AND p.stage IN ('matched', 'drafting', 'awaiting_approval', 'approved')),
    'waiting_for_expert_now', (SELECT count(*) FROM public.expert_pitches p WHERE p.client_id = _client_id AND p.stage = 'awaiting_approval'));
END $$;

-- ---------------------------------------------------------------------------
-- 10. The expert's side (service_role only; the Edge Function calls these)
-- ---------------------------------------------------------------------------
-- What the expert may see of their own pitches. NEVER: internal_notes, match_score, staff names, other experts'
-- pitches or other opportunities. A pitch still being prepared is shown without its wording. Withdrawn pitches are hidden.
CREATE OR REPLACE FUNCTION public.ff_portal_pitches(_client_id uuid, _entity_id uuid, _pitch_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT COALESCE(jsonb_agg(x.v ORDER BY x.rank, x.deadline NULLS LAST, x.updated_at DESC, x.id), '[]'::jsonb)
  FROM (
    SELECT p.id, p.updated_at, o.opportunity_deadline AS deadline,
           CASE WHEN p.stage = 'awaiting_approval' THEN 0 WHEN p.stage IN ('matched', 'drafting') THEN 1 ELSE 2 END AS rank,
           jsonb_build_object(
             'id', p.id,
             'stage', CASE WHEN p.stage IN ('matched', 'drafting') THEN 'preparing' WHEN p.stage = 'awaiting_approval' THEN 'needs_approval' ELSE p.stage END,
             'outlet', COALESCE(NULLIF(btrim(o.outlet), ''), NULLIF(btrim(o.organization), '')),
             'kind', o.opportunity_kind,
             'request_summary', o.request_summary,
             'request_detail', o.request_detail,
             'source_link', o.source_link,
             'deadline', o.opportunity_deadline,
             'is_overdue', (o.opportunity_deadline IS NOT NULL AND o.opportunity_deadline < CURRENT_DATE
                            AND p.stage IN ('matched', 'drafting', 'awaiting_approval', 'approved')),
             'match_rationale', p.match_rationale,
             'draft_text', CASE WHEN p.stage IN ('matched', 'drafting') THEN NULL ELSE p.draft_text END,
             'expert_input', p.expert_input,
             'approved_at', p.approved_at,
             'approved_name', CASE WHEN p.approved_via = 'expert_portal' THEN p.approved_name END,
             'approved_by_standing_permission', (p.approved_via = 'standing_permission'),
             'declined_at', p.declined_at,
             'declined_by', p.declined_by,
             'decline_reason', CASE WHEN p.declined_by = 'expert' THEN p.decline_reason END,
             'submitted_at', p.submitted_at,
             'outcome_recorded_at', p.outcome_recorded_at,
             'placement_url', p.placement_url,
             'updated_at', p.updated_at
           ) AS v
      FROM public.expert_pitches p
      JOIN public.authority_opportunities o ON o.client_id = p.client_id AND o.id = p.opportunity_id
     WHERE p.client_id = _client_id AND p.entity_id = _entity_id AND p.stage <> 'withdrawn'
       AND (_pitch_id IS NULL OR p.id = _pitch_id)
     LIMIT 100
  ) x
$$;
REVOKE ALL ON FUNCTION public.ff_portal_pitches(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Same as the 20261213130000 definition, with waiting_count added.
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

-- Runs one expert action on one of THEIR pitches (the link and session are already resolved by the caller). A pitch that
-- is not this expert's is the generic not_found. Internal.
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

-- _patch keys (at least one): expert_input (empty clears), draft_text (only while waiting for approval).
CREATE OR REPLACE FUNCTION public.expert_portal_save_pitch_input(_token text, _session text, _pitch_id uuid, _patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  r record;
  v_bad text[] := ARRAY[]::text[];
  v_out jsonb;
BEGIN
  SELECT * INTO r FROM public.ff_portal_resolve(_token, 'write', _session);
  IF r.o_code <> 'ok' THEN
    RETURN jsonb_build_object('ok', false, 'code', r.o_code);
  END IF;
  IF _patch IS NULL OR jsonb_typeof(_patch) <> 'object' OR _patch = '{}'::jsonb THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', jsonb_build_array('patch'));
  END IF;
  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_bad FROM jsonb_object_keys(_patch) AS k WHERE k NOT IN ('expert_input', 'draft_text');
  IF _patch ? 'expert_input' AND NOT public.ff_portal_str_ok(_patch, 'expert_input', 0, 10000, true) THEN v_bad := array_append(v_bad, 'expert_input'); END IF;
  IF _patch ? 'draft_text' AND NOT public.ff_portal_str_ok(_patch, 'draft_text', 1, 10000, false) THEN v_bad := array_append(v_bad, 'draft_text'); END IF;
  IF cardinality(v_bad) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'fields', (SELECT to_jsonb(array_agg(DISTINCT f ORDER BY f)) FROM unnest(v_bad) f));
  END IF;
  IF _patch ? 'draft_text' THEN
    v_out := public.ff_portal_pitch_run(r.o_client_id, r.o_entity_id, _pitch_id, 'save_draft', jsonb_build_object('draft_text', _patch ->> 'draft_text'));
    IF NOT COALESCE((v_out ->> 'ok')::boolean, false) THEN RETURN v_out; END IF;
  END IF;
  IF _patch ? 'expert_input' THEN
    v_out := public.ff_portal_pitch_run(r.o_client_id, r.o_entity_id, _pitch_id, 'save_input',
      jsonb_build_object('expert_input', CASE WHEN jsonb_typeof(_patch -> 'expert_input') = 'null' THEN '' ELSE _patch ->> 'expert_input' END));
  END IF;
  RETURN v_out;
END $$;

CREATE OR REPLACE FUNCTION public.expert_portal_approve_pitch(_token text, _session text, _pitch_id uuid, _typed_name text, _shown_text text)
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
  RETURN public.ff_portal_pitch_run(r.o_client_id, r.o_entity_id, _pitch_id, 'approve_expert',
    jsonb_build_object('typed_name', _typed_name, 'shown_text', _shown_text));
END $$;

CREATE OR REPLACE FUNCTION public.expert_portal_decline_pitch(_token text, _session text, _pitch_id uuid, _reason text DEFAULT NULL)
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
  RETURN public.ff_portal_pitch_run(r.o_client_id, r.o_entity_id, _pitch_id, 'decline_expert', jsonb_build_object('reason', _reason));
END $$;

-- ---------------------------------------------------------------------------
-- 11. Function privileges
-- ---------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text, text, text, text, text, text, text, text, text)',
    'fulfillment_update_authority_opportunity(uuid, uuid, text, text, text, text, text, date, boolean, text, uuid, boolean, uuid[], text, text, timestamptz, text, text, text, text, text, text, text)',
    'fulfillment_propose_expert_match(uuid, uuid, uuid, integer, text)',
    'fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz)',
    'fulfillment_request_pitch_approval(uuid, uuid, timestamptz)',
    'fulfillment_approve_pitch_under_permission(uuid, uuid, timestamptz)',
    'fulfillment_record_pitch_submission(uuid, uuid, text, text, timestamptz)',
    'fulfillment_record_pitch_outcome(uuid, uuid, text, text, date, text, text)',
    'fulfillment_withdraw_pitch(uuid, uuid, text)',
    'fulfillment_link_pitch_task(uuid, uuid, uuid)',
    'fulfillment_pitch_pipeline(uuid, jsonb)',
    'fulfillment_authority_building_summary(uuid, date, date)',
    'expert_portal_list_pitches(text, text)',
    'expert_portal_save_pitch_input(text, text, uuid, jsonb)',
    'expert_portal_approve_pitch(text, text, uuid, text, text)',
    'expert_portal_decline_pitch(text, text, uuid, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.fulfillment_upsert_authority_opportunity(uuid, text, text, text, text, text, text, text, date, uuid, uuid[], text, text, text, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_update_authority_opportunity(uuid, uuid, text, text, text, text, text, date, boolean, text, uuid, boolean, uuid[], text, text, timestamptz, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_propose_expert_match(uuid, uuid, uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_save_pitch_draft(uuid, uuid, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_request_pitch_approval(uuid, uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_approve_pitch_under_permission(uuid, uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_pitch_submission(uuid, uuid, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_pitch_outcome(uuid, uuid, text, text, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_withdraw_pitch(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_link_pitch_task(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_pitch_pipeline(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_authority_building_summary(uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.expert_portal_list_pitches(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_save_pitch_input(text, text, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_approve_pitch(text, text, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expert_portal_decline_pitch(text, text, uuid, text) TO service_role;
