-- Reverses 20261219100000_prod_clickup_mappings_unverified: removes the loaded
-- mappings that nobody has verified since, and their list rows.
DELETE FROM public.client_clickup_lists l USING public.client_clickup_mappings m
 WHERE l.client_id = m.client_id AND m.mapping_state = 'unverified' AND m.space_id = '1800230000007350' AND l.list_id = m.primary_list_id;
DELETE FROM public.client_clickup_mappings WHERE mapping_state = 'unverified' AND space_id = '1800230000007350';
