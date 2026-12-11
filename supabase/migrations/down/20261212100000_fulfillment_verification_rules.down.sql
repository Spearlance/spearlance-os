-- Down for 20261212100000_fulfillment_verification_rules.sql.
--
-- Restores the Phase 5 trigger function (only an agent's change resets a
-- verified record). Lost: the administrative-column list. The 'Reset by edit'
-- rows already written in fulfillment_verifications stay (they are history).
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261212100000';

CREATE OR REPLACE FUNCTION public.ff_agent_edit_demotes_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_skip text[] := ARRAY['updated_at', 'last_verified_at', 'verification_status', 'verified_by',
                         'keyword_normalized', 'normalized_question'];
BEGIN
  IF OLD.verification_status = 'verified' AND NEW.verification_status = 'verified' THEN
    IF public.fulfillment_caller_kind() = 'agent' THEN
      IF (to_jsonb(NEW) - v_skip) IS DISTINCT FROM (to_jsonb(OLD) - v_skip) THEN
        NEW.verification_status := 'needs_review';
        NEW.verified_by := NULL;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ff_agent_edit_demotes_verified() FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.ff_record_type_for_table(text);
DROP TABLE IF EXISTS public.fulfillment_verification_rules;
