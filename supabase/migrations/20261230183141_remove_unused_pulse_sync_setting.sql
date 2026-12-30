-- Production removed a temporary, unused setting from the original
-- migration. Fresh setups already use the unchanged connector schema.
-- Keep this migration version aligned without changing any sync jobs.
do $check$
begin
  if has_table_privilege('authenticated','pulse_private.google_ads_sources','select')
    or has_function_privilege('anon','pulse_private.paid_lead_totals(uuid,date,date)','execute') then
    raise exception 'Google Ads source data must remain private';
  end if;
end;
$check$;
