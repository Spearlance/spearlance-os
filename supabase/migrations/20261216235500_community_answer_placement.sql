ALTER TABLE public.buyer_question_pages
  ADD COLUMN IF NOT EXISTS answer_format text CHECK (answer_format IN ('faq','paragraph','table','list','video','other')),
  ADD COLUMN IF NOT EXISTS answer_locator text;

ALTER TABLE public.buyer_question_evidence DROP CONSTRAINT buyer_question_evidence_type,
  ADD CONSTRAINT buyer_question_evidence_type CHECK (evidence_type IN ('heard','searched','community','inferred'));

-- Preserve the installed RPC, grants and view columns. Abort on unexpected definitions.
DO $migration$
DECLARE
  v text := pg_get_viewdef('public.buyer_question_current'::regclass,true);
  f text := pg_get_functiondef('public.fulfillment_save_buyer_question'::regproc);
BEGIN
  IF position($s$WHEN 'community'$s$ in v) = 0 THEN
    v := regexp_replace(v, $s$WHEN 'searched'::text THEN 2\s+ELSE 3$s$, $s$WHEN 'searched'::text THEN 2 WHEN 'community'::text THEN 3 ELSE 4$s$);
    v := replace(v, $s$WHEN 3 THEN 'inferred'::text$s$, $s$WHEN 3 THEN 'community'::text WHEN 4 THEN 'inferred'::text$s$);
    IF position($s$WHEN 'community'::text THEN 3$s$ in v)=0 OR position($s$WHEN 4 THEN 'inferred'$s$ in v)=0 THEN
      RAISE EXCEPTION 'Unexpected buyer question ranking';
    END IF;
    EXECUTE 'CREATE OR REPLACE VIEW public.buyer_question_current WITH (security_invoker=true) AS ' || v;
  END IF;
  f := replace(f, $s$_evidence_type NOT IN ('heard', 'searched', 'inferred')$s$, $s$_evidence_type NOT IN ('heard', 'searched', 'community', 'inferred')$s$);
  IF position($s$_evidence_type NOT IN ('heard', 'searched', 'community', 'inferred')$s$ in f)=0 THEN
    RAISE EXCEPTION 'Unexpected evidence validation';
  END IF;
  EXECUTE replace(f, 'heard, searched or inferred.', 'heard, searched, community or inferred.');
END
$migration$;