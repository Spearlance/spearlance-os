-- PRODUCTION DATA LOAD. Recorded on Dev without being run there (the clients are production's).
--
-- Finishes the production setup of the hosted agent, as directed by Garrett on 2026-12-12.
--   A. ClickUp location of 11 clients whose folders were created on 2026-12-12 (Clients space
--      1800230000007350, one "Tasks" list each, same statuses and views as the rollout folders).
--      Loaded 'unverified', like 20261219100000.
--   B. The content writer and QA agent accounts are assigned the clients the orchestrator
--      already has, except three that are no longer clients (Creekmore Marketing,
--      Solea Aesthetics, Lyon Brand).
--   C. The Duda site of 27 clients is recorded as an active site (matched by the Duda site id
--      on the client record; dry run of 2026-12-10). Edit permission follows this record.
--      Not loaded: Perry Construction Management (its record holds a different site id),
--      Solea Aesthetics (no longer a client) and the 13 sites with no client record.
-- Nothing is deleted or changed. Safe to run twice.

-- A. ClickUp mappings ---------------------------------------------------------
CREATE TEMP TABLE zz_clickup_map (client_name text PRIMARY KEY, folder_id text, list_id text, board_view_id text) ON COMMIT DROP;
INSERT INTO zz_clickup_map VALUES
    ('Grounded Columbus', '1800230000019449', '1800230000021178', '1k59juukzt0-20514'),
    ('JNA Builds', '1800230000019450', '1800230000021179', '1k59juukzt0-20574'),
    ('Mor-Paving & Grading', '1800230000019452', '1800230000021181', '1k59juukzt0-20694'),
    ('Neologic', '1800230000019453', '1800230000021182', '1k59juukzt0-20754'),
    ('Palladini, Inc.', '1800230000019454', '1800230000021183', '1k59juukzt0-20814'),
    ('Robyn Langevin', '1800230000019455', '1800230000021184', '1k59juukzt0-20874'),
    ('Team Ryan Automotive', '1800230000019456', '1800230000021185', '1k59juukzt0-20934'),
    ('Titanium Construction', '1800230000019457', '1800230000021186', '1k59juukzt0-20994'),
    ('Trophy Excavation', '1800230000019458', '1800230000021187', '1k59juukzt0-21054'),
    ('Veteran Vibes', '1800230000019459', '1800230000021188', '1k59juukzt0-21114'),
    ('WishWell', '1800230000019460', '1800230000021189', '1k59juukzt0-21174');

CREATE TEMP TABLE zz_duda_sites (client_name text, duda_site_id text PRIMARY KEY, site_url text) ON COMMIT DROP;
INSERT INTO zz_duda_sites VALUES
    ('National Signing Services', '222a9c2e', 'https://www.nationalsigningservices.net/'),
    ('MPC Engineering', '8bc4a0d7', 'https://www.mpcengineers.com/'),
    ('Marcus Condo Law', '5517e1f7', 'https://www.marcuscondolaw.com/'),
    ('Mor Sports Group', '18c07821', 'https://www.morsportsgroup.com/'),
    ('Trophy Excavation', 'bacb352f', 'https://www.trophyexcavations.com/'),
    ('MyHomeVineyard.com', '53a37844', 'https://www.myhomevineyard.com/'),
    ('Trophy Electric LLC', 'fa8ffd18', 'https://www.trophyelectricllc.com/'),
    ('Invictus Northwest Group', '1ab0e333', 'https://www.invictusnorthwestgroup.com/'),
    ('Invictus Snowfighters', '0b1870c8', 'https://www.invictussnowfighters.com/'),
    ('EmpireWorks', 'f2eef22e', 'https://www.empireworks.com/'),
    ('Tell My Story', '7a58f29d', 'https://www.tellmystory.org/'),
    ('Baystate Group Builders', '8fc8cfa4', 'https://www.baystatebuilder.com/'),
    ('Mor-Paving & Grading', '0bc38c81', 'https://www.mor-pavingandgrading.com/'),
    ('PPT4kids', 'c19d8483', 'https://www.ppt4kids.com/'),
    ('JNA Builds', '7738b9cd', 'https://www.jnabuildsinc.com/'),
    ('O''Hanlon Construction', '134b2cb1', 'https://www.ohanlonconstruction.us/'),
    ('Arkham Technology', 'ded8dd84', 'https://www.arkhamtechnology.com/'),
    ('Perennial Empire', 'f682e8d7', 'https://www.perennialempire.com/'),
    ('CLE Remodeling', '7676c9f3', 'https://www.cleremodelingco.com/'),
    ('Luxe Designs', '4645f66f', 'https://www.luxedesignsde.com/'),
    ('Game Gen', '1b3968dd', 'https://www.gamegen.com/'),
    ('Sunshine State', '1721648e', 'https://www.sunshinestatepro.net/'),
    ('The Estate at Oak Hollow', '1383dbad', 'https://www.theestateatoakhollow.com/'),
    ('Kassthetics Studio', '9190ed84', 'https://www.kassthetics.com/'),
    ('Spearlance Media', 'e8531a5e', 'https://www.spearlance.com/'),
    ('Oliveira Painting & Carpentry', 'c8b097ad', 'https://www.oliveirapaintingcarpentry.co/'),
    ('www.garretthandley.com', '03b5aabc', 'https://www.garretthandley.com/');

DO $$
DECLARE v text;
BEGIN
  SELECT string_agg(z.client_name, ', ') INTO v FROM zz_clickup_map z
   WHERE (SELECT count(*) FROM public.clients c WHERE c.name = z.client_name) <> 1;
  IF v IS NOT NULL THEN RAISE EXCEPTION 'Not exactly one client named: %', v; END IF;
  SELECT string_agg(z.client_name, ', ') INTO v FROM zz_duda_sites z
   WHERE (SELECT count(*) FROM public.clients c WHERE c.name = z.client_name AND c.site_id = z.duda_site_id) <> 1;
  IF v IS NOT NULL THEN RAISE EXCEPTION 'Client record does not carry this Duda site id: %', v; END IF;
END $$;

INSERT INTO public.client_clickup_mappings (client_id, workspace_id, space_id, folder_id, primary_list_id, board_view_id, board_url, mapping_state)
SELECT c.id, '1800230000000800', '1800230000007350', z.folder_id, z.list_id, z.board_view_id,
       'https://app.clickup.com/1800230000000800/v/l/li/' || z.list_id, 'unverified'
  FROM zz_clickup_map z JOIN public.clients c ON c.name = z.client_name
ON CONFLICT (client_id) DO NOTHING;

INSERT INTO public.client_clickup_lists (client_id, module_key, list_id, list_name)
SELECT c.id, m.key, z.list_id, z.client_name
  FROM zz_clickup_map z
  JOIN public.clients c ON c.name = z.client_name
  JOIN public.client_clickup_mappings cm ON cm.client_id = c.id AND cm.primary_list_id = z.list_id
  CROSS JOIN public.fulfillment_modules m
ON CONFLICT (client_id, module_key) DO NOTHING;

-- B. Writer and QA accounts get the orchestrator's clients -----------------------
INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id)
SELECT a.user_id, oc.client_id
  FROM public.fulfillment_agents a
  JOIN public.fulfillment_agents o ON o.agent_key = 'spearlance-agent'
  JOIN public.fulfillment_agent_clients oc ON oc.agent_user_id = o.user_id
  JOIN public.clients c ON c.id = oc.client_id
 WHERE a.agent_key IN ('spearlance-agent-content', 'spearlance-agent-qa')
   AND c.name NOT IN ('Creekmore Marketing', 'Solea Aesthetics', 'Lyon Brand')
ON CONFLICT DO NOTHING;

-- C. Duda sites ---------------------------------------------------------------
INSERT INTO public.monitored_sites (client_id, site_url, platform, platform_site_id, monitoring_state, data_source, verification_status)
SELECT c.id, public.normalize_page_url(z.site_url), 'duda', z.duda_site_id, 'active',
       'Duda site id on the client record (mapping dry run 2026-12-10)', 'needs_review'
  FROM zz_duda_sites z JOIN public.clients c ON c.name = z.client_name AND c.site_id = z.duda_site_id
ON CONFLICT (client_id, site_url) DO NOTHING;
