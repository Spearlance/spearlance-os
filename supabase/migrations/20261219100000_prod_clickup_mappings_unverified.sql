-- PRODUCTION DATA LOAD. Recorded on Dev without being run there (Dev has its own
-- synthetic ClickUp folder; one Dev client shares a name with a real client).
--
-- Loads the ClickUp location of 28 clients from the ClickUp rollout map dated
-- 2026-12-11 (workspace 1800230000000800, Clients space 1800230000007350): 24 whose folder name
-- matches the client name exactly and 4 near matches confirmed by Garrett on 2026-12-12.
--
-- Every mapping is loaded as 'unverified'. Nothing can create a task for a client
-- until a person verifies its mapping, and the client has an active module.
-- The rollout uses ONE list per client, so every module points at that list.
-- Clients already mapped are left alone. Safe to run twice.

CREATE TEMP TABLE zz_clickup_map (client_name text PRIMARY KEY, folder_name text, folder_id text, list_id text, board_view_id text, board_url text) ON COMMIT DROP;
INSERT INTO zz_clickup_map VALUES
    ('Invictus Northwest Group', 'Invictus Northwest Group', '1800230000009456', '1800230000010096', '1k59juukzt0-19774', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000010096'),
    ('Invictus Snowfighters', 'Invictus Snowfighters', '1800230000009455', '1800230000010093', '1k59juukzt0-19734', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000010093'),
    ('Tenacious Leadership Institute', 'Tenacious Leadership Institute', '1800230000010043', '1800230000010758', '1k59juukzt0-18234', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000010758'),
    ('Prosperity Tax Advisors', 'Prosperity Tax Advisors', '1800230000010251', '1800230000011071', '1k59juukzt0-18294', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011071'),
    ('Baystate Group Builders', 'Baystate Group Builders', '1800230000010273', '1800230000011086', '1k59juukzt0-18254', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011086'),
    ('CLE Remodeling', 'CLE Remodeling Co', '1800230000010275', '1800230000011088', '1k59juukzt0-18354', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011088'),
    ('Dwyer Property Investment', 'Dwyer Property Investments', '1800230000010277', '1800230000011090', '1k59juukzt0-18614', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011090'),
    ('EmpireWorks', 'EmpireWorks', '1800230000010278', '1800230000011091', '1k59juukzt0-18574', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011091'),
    ('Fairs.com', 'Fairs.com', '1800230000010279', '1800230000011092', '1k59juukzt0-18594', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011092'),
    ('Game Gen', 'Game Gen', '1800230000010280', '1800230000011093', '1k59juukzt0-18674', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011093'),
    ('Indispensable Marketing', 'Indispensable Marketing', '1800230000010281', '1800230000011094', '1k59juukzt0-18654', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011094'),
    ('Luxe Designs', 'Luxe Designs', '1800230000010284', '1800230000011097', '1k59juukzt0-19034', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011097'),
    ('Marcus Condo Law', 'Marcus Condo Law', '1800230000010286', '1800230000011099', '1k59juukzt0-18994', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011099'),
    ('O''Hanlon Construction', 'O''Hanlon Construction', '1800230000010288', '1800230000011101', '1k59juukzt0-18954', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011101'),
    ('PPT4kids', 'PPT4Kids / Progressive Pediatric Therapy', '1800230000010289', '1800230000011102', '1k59juukzt0-19374', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011102'),
    ('Perennial Empire', 'Perennial Empire', '1800230000010290', '1800230000011103', '1k59juukzt0-19354', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011103'),
    ('Perry Construction Management', 'Perry Construction Management', '1800230000010291', '1800230000011104', '1k59juukzt0-19434', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011104'),
    ('Sunshine State', 'Sunshine State Pro', '1800230000010292', '1800230000011105', '1k59juukzt0-19454', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011105'),
    ('Tell My Story', 'Tell My Story', '1800230000010294', '1800230000011107', '1k59juukzt0-19414', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011107'),
    ('Trophy Electric LLC', 'Trophy Electric LLC', '1800230000010296', '1800230000011109', '1k59juukzt0-19894', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000011109'),
    ('Mor Sports Group', 'Mor-Sports Group', '1800230000014294', '1800230000015381', '1k59juukzt0-19854', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000015381'),
    ('Spearlance Media', 'Spearlance', '1800230000016472', '1800230000017794', '1k59juukzt0-19914', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000017794'),
    ('Arkham Technology', 'Arkham Technology', '1800230000018504', '1800230000020180', '1k59juukzt0-19714', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000020180'),
    ('MyHomeVineyard.com', 'MyHomeVineyard.com', '1800230000019365', '1800230000021094', '1k59juukzt0-20094', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000021094'),
    ('Ed Wilkinson', 'Ed Wilkinson', '1800230000019366', '1800230000021095', '1k59juukzt0-20074', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000021095'),
    ('Oliveira Painting & Carpentry', 'Oliveira Painting & Carpentry', '1800230000019367', '1800230000021096', '1k59juukzt0-20174', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000021096'),
    ('The Estate at Oak Hollow', 'The Estate at Oak Hollow', '1800230000019368', '1800230000021097', '1k59juukzt0-20114', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000021097'),
    ('National Signing Services', 'National Signing Services', '1800230000019369', '1800230000021098', '1k59juukzt0-20154', 'https://app.clickup.com/1800230000000800/v/l/li/1800230000021098');

DO $$
DECLARE v_missing text;
BEGIN
  SELECT string_agg(z.client_name, ', ') INTO v_missing FROM zz_clickup_map z
   WHERE (SELECT count(*) FROM public.clients c WHERE c.name = z.client_name) <> 1;
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'Not exactly one client named: %', v_missing; END IF;
END $$;

INSERT INTO public.client_clickup_mappings (client_id, workspace_id, space_id, folder_id, primary_list_id, board_view_id, board_url, mapping_state)
SELECT c.id, '1800230000000800', '1800230000007350', z.folder_id, z.list_id, z.board_view_id, z.board_url, 'unverified'
  FROM zz_clickup_map z JOIN public.clients c ON c.name = z.client_name
ON CONFLICT (client_id) DO NOTHING;

INSERT INTO public.client_clickup_lists (client_id, module_key, list_id, list_name)
SELECT c.id, m.key, z.list_id, z.folder_name
  FROM zz_clickup_map z
  JOIN public.clients c ON c.name = z.client_name
  JOIN public.client_clickup_mappings cm ON cm.client_id = c.id AND cm.primary_list_id = z.list_id
  CROSS JOIN public.fulfillment_modules m
ON CONFLICT (client_id, module_key) DO NOTHING;
