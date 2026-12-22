-- The keyword identity already includes client, engine, locale, device and market.
-- Keep the date unique for that identity. Legacy rows have no keyword_id and
-- must continue to deduplicate even with null context fields.
SET LOCAL lock_timeout = '3s';
CREATE UNIQUE INDEX IF NOT EXISTS serp_snapshots_context_day
  ON public.serp_snapshots (client_id, keyword_id, snapshot_date)
  WHERE keyword_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS serp_snapshots_unlinked_day
  ON public.serp_snapshots (client_id, keyword, snapshot_date, location, search_engine, device, locale)
  NULLS NOT DISTINCT WHERE keyword_id IS NULL;
ALTER TABLE public.serp_snapshots
  DROP CONSTRAINT IF EXISTS serp_snapshots_client_id_keyword_snapshot_date_key;
