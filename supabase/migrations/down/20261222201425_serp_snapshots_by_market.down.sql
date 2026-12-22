-- Refuse a rollback after two markets have a same-day result. Never discard history.
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.serp_snapshots
  ADD CONSTRAINT serp_snapshots_client_id_keyword_snapshot_date_key
  UNIQUE (client_id, keyword, snapshot_date);
DROP INDEX IF EXISTS public.serp_snapshots_context_day;
DROP INDEX IF EXISTS public.serp_snapshots_unlinked_day;
