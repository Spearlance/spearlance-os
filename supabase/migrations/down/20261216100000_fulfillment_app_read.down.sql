-- Reverses 20261216100000_fulfillment_app_read. Functions only; no data.
DROP FUNCTION IF EXISTS public.fulfillment_read_app_records(text, uuid, uuid, uuid, text, integer, timestamptz);
DROP FUNCTION IF EXISTS public.fulfillment_list_app_areas(uuid);
DROP FUNCTION IF EXISTS public.ff_app_trim(jsonb, text[], integer);
DROP FUNCTION IF EXISTS public.ff_app_areas();
