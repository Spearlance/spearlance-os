# Search performance

The authenticated Reporting page has an AI & Bing tab. No changes to shared reports, Windsor standard traffic, Ads or prompts. Apply the migrations in order and deploy search-performance-sync with JWT verification enabled. The reporting schema is already exposed to PostgREST. Service requests require the existing Vault project_url and service_role_key. Cron invokes only the deployed function.

## Source definitions

* google_ai uses Windsor WINDSOR_API_KEY, searchconsole search_type web and gen_ai_clicks / gen_ai_impressions. It excludes Discover and multimodal rows. Site totals overlap with ordinary search. No exact AI queries or position. History begins May 18, 2026. Refresh the last 14 days daily.
* bing_search uses BING_WEBMASTER_API_KEY when present, otherwise Windsor bing_webmaster. Supply a verified account in one place. Site totals include multiple surfaces. Top weekly pages and queries cover seven days. The first pull requests up to 16 months, subject to provider retention. Later updates recheck four weeks. An expired key must be fixed in Edge Function Secrets.
* bing_ai is a separate Bing Webmaster Tools AI Performance export. Administrators select the client and verify the root site, dates and file. Use unfiltered UTF-8 CSV. Date and Citations with optional Cited Pages form daily rows. Page URL and Citations or Grounding Query and Citations preserve the selected period. Do not add overlapping intervals together. Never infer citations from Bing clicks.

## Evidence and operation

Use reporting.search_performance filtered by client_id, provider, property, report and inclusive period boundaries. Read daily data for totals, with CTR equal to total clicks divided by total impressions. Suppress CTR on zero impressions. Check actual dates and reporting.search_sync_status separately. A status describes only the most recent check for each report. Missing dates are unknown. The primary key makes reruns safe. Only update mapped properties, and review changes in property coverage before combining date ranges.

Only active managed clients are eligible. A single verified domain comes from the client record, existing connector, monitored site, Business Profile or reporting.search_site_bindings. Ambiguous client links and shared domains are skipped. Windsor property selection prefers the domain property then a secure www property. Do not bind extra brands to a parent without separate verification.

To rerun an authorized window from the server, POST to search-performance-sync with the project service JWT and JSON containing action sync, provider google_ai or bing_search, report daily, page or Bing query, start and end as inclusive ISO dates, and optional hosts as an array of bare domains. Use small host batches and month windows for large page reports. Never log provider URLs with credentials. Check pg_net responses and stored dates after the run. If a new client joins after the initial Google backfill, request its full window explicitly.

For local parsing and mapping tests run node --test supabase/functions/search-performance-sync/*.test.mjs on Node 24.
