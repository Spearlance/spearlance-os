-- PRODUCTION DATA CHANGE. Recorded on Dev without being run there.
--
-- Lets tasks be created in production, as directed by Garrett on 2026-12-12 ("make tasks work").
--   A. The 39 ClickUp mappings become 'verified'. Each was checked against ClickUp on
--      2026-12-12: the list exists, is not archived, sits in the mapped folder in the Clients
--      space, and has the mapped board view. verified_by stays empty (no signed-in person ran this).
--   B. The Website module becomes active for every client that has an active Duda site on
--      record (27 clients). Garrett's rule of 2026-12-12: an agent may work on a site it has
--      access to. Without this the agent cannot read or edit any Duda site, and no task can be
--      created for these clients. Other modules are not touched; they are Garrett's to assign.
-- Run 20261214100000 (worker schedule) after this. Safe to run twice.
-- To undo: set mapping_state back to 'unverified'; set the added module rows to 'paused'.

UPDATE public.client_clickup_mappings
   SET mapping_state = 'verified'
 WHERE mapping_state = 'unverified' AND folder_id IS NOT NULL AND board_url IS NOT NULL;

INSERT INTO public.client_fulfillment_modules (client_id, module_key, state, notes)
SELECT DISTINCT s.client_id, 'website', 'active', 'Active Duda site on record (2026-12-12)'
  FROM public.monitored_sites s
 WHERE s.platform = 'duda' AND s.monitoring_state = 'active'
ON CONFLICT (client_id, module_key) DO NOTHING;
