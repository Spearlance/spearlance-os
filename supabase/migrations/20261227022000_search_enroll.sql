-- Owner-approved recurring coverage. Only accounts enrolled during the rollout.
update public.ai_platforms set approved_for_paid_collection=true,collection_method='provider_api',
notes='Standard queue. Limited to enrolled accounts with a shared USD 50 monthly cap.' where platform_key in ('chatgpt','gemini','google_ai') and model_key='default';
update public.client_fulfillment_modules m set approved_cadence='Weekly sample and monthly full set' where module_key='ai_visibility' and state='active' and approved_cadence is null and exists(select from public.search_plans where client_id=m.client_id);
update public.search_plans set enabled=true;
select public.search_plan_due();
