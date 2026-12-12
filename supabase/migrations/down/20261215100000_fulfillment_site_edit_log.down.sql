-- Removes the site edit log. This deletes the permanent record of agent edits:
-- export it first. The immutability triggers go with the table.
DROP FUNCTION IF EXISTS public.fulfillment_list_site_edits(uuid, text, integer, timestamptz, boolean);
DROP FUNCTION IF EXISTS public.fulfillment_record_site_edit(uuid, text, uuid, text, text, text, text, text, text, text, jsonb, text, text);
DROP FUNCTION IF EXISTS public.ff_site_edit_json(public.site_edit_log, boolean);
DROP TABLE IF EXISTS public.site_edit_log;
DROP FUNCTION IF EXISTS public.ff_site_edit_log_immutable();
