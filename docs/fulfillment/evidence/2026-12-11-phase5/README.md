# Phase 5 evidence: integration paths, editing, monitoring and registry (Dev only)

> Screenshots named in this file are stored in Google Drive, not in the repository. See [`../SCREENSHOTS.md`](../SCREENSHOTS.md).

Dates: 2026-12-10 to 2026-12-11. Environment: Dev Supabase `zlljsdaxsggkasvympku`.
Production: one read-only query of the client list for the Duda mapping dry run;
no writes. ClickUp: one synthetic test task in the approved synthetic folder in
Clients Sandbox. No routine was started, scheduled or changed. No webhook was
registered. Nothing was installed on Viktor's side.

## What was built

| Piece | Where |
|---|---|
| Persistent, revocable agent keys; rate limit; browser access to the API | migrations `20261211090000`, `20261211100000`; `docs/fulfillment/AGENT-CONNECTION.md` |
| Task lifecycle: edit, assign, comment, complete, history; ClickUp board links | `20261211100000`; `src/components/fulfillment/work/` |
| Manual editing with validation, client isolation, audit and verification | `20261211110000_fulfillment_manual_edits`; `opsEdits.ts`; `src/components/fulfillment/shared/edit/` |
| Local SEO and Google Ads: tables, tools, screens (synthetic data; live actions gated) | `20261211120000_fulfillment_local_seo_google_ads`; `opsLocalAds.ts` |
| Monitored sites, health contract revision 2, other check types, automation registry | `20261211130000_fulfillment_monitoring_registry`; `opsMonitoring.ts`; `docs/fulfillment/HEALTH-REPORTING-CONTRACT.md` |
| Reporting step for the existing site check collector (not installed) | `tools/site-check-reporter/` |
| Architecture, cost and migration plan for monitoring | `docs/fulfillment/MONITORING-ARCHITECTURE.md` |
| Routine inventory (32 routines, none verified active) | `seed_routine_inventory.sql` |
| Dry-run mapping of the 42 published Duda sites | `DUDA-SITE-MAPPING-DRY-RUN.md`, `duda-site-mapping-dry-run.csv` |

## Checks run and results

| Check | Where it ran | Result |
|---|---|---|
| Database tests: monitoring registry 100, manual edits 115, Local SEO and Ads 123, access and lifecycle 93, work coordination 83, Phase 4 modules 79, canonical data 37 | Dev, each rolled back | all passed |
| Foundation test (48) | Dev, before the Local SEO seed | passed; its fixture was changed afterwards so it no longer depends on seed state; not re-run on Dev since |
| API: keys and browser access 29, task lifecycle 27 | Dev, live | 56 of 56 |
| API: rate limit | Dev, live (current function version 6) | 5 of 5: exactly 120 allowed of 150 in a minute |
| API: manual edits 102, Local SEO and Ads 96, monitoring 92 | Dev, live | 290 of 290 (`api-results-extended.json`) |
| API after the reachability fix was deployed (version 6): keys 29, lifecycle 27, monitoring 93 (one check added: eight stated passes with no measurement) | Dev, live | 149 of 149 |
| MCP client (official SDK) with a real issued key | Dev, live (current function version 6) | 12 of 12 (`mcp-client-results.json`) |
| Reporting step against a fake API | local | 70 of 70 |
| Reporting step against Dev with mocked collector files | Dev, live | all seven scenarios as expected (`NOTES-reporter-live-run.md`) |
| Frontend unit tests (fulfillment) | local | 645 of 645 |
| Browser check of every new screen at 1280 and 1440 | local app against Dev | all loaded with data, no page overflow, no failed API call; defects below (`screens/`) |
| ClickUp task lifecycle through the ClickUp connector | Clients Sandbox synthetic folder | create, edit, status, assign, comment, complete, read back all worked (`NOTES-clickup-connector-check.md`) |

## Defects found by these checks

| Defect | Status |
|---|---|
| A health report that only stated eight passes, with no measurement, read as fully tested | Fixed, deployed to Dev and proven live: a stated reachability pass without a measured request stays "not tested" |
| First Cancel click was swallowed on some "Add" dialogs | Fixed in code; unit tests pass; not re-checked in the browser |
| Editing a verified record leaves it verified | Open: needs a decision |
| Raw internal values shown in three columns (check method, bid strategy, evaluation method) | Open, minor |
| Business information history lists field groups, not the exact field | Open, minor |
| Authority map labels can overlap with long names | Open, minor |
| Local SEO and Google Ads screens repeat their first read 3 to 4 times | Open, minor |
| Any agent assigned to a client can correct a site that is still proposed | Kept; tool text corrected. A person must still activate a site |
| `record_health_check` accepts a collector name that is not in the registry | Open, low |

## Not proven

- The worker's own HTTP calls to ClickUp. There is no ClickUp API token in Dev, so the queue has not been delivered by the worker. The lifecycle was proven through the ClickUp connector instead. The deployed worker is still version 2 (it has the marker fix; it is not scheduled).
- The reporting step against the real collector's output. Field names for the four entry points come from Viktor's inventory and need his confirmation.
- Saving through most edit forms in the browser. One page edit, one verification and one business information edit were saved end to end; the other forms were opened and their operations were proven through the API tests.
- Logins other than the admin in the browser.
- `src/integrations/supabase/types.ts` was not regenerated for the three new migrations. The new screens read through the API, not through typed table access.

## Left in Dev

Synthetic records only, all on the demo client and named "zz p5" or on
`.invalid` addresses: archived or retired test pages, keywords, questions,
entities, tools, sites and routines from the API tests; five monitored sites
with 20 reports from the reporting step run; one proposed registry entry
"zz p5 browser check"; revoked test keys; the temporary synthetic admin
account (to be removed when Phase 5 testing ends). Routine names in the
registry seed include client business names taken from Viktor's inventory.

## Still needs separate approval

Production migrations or deploys, live client imports, activating or changing
any routine or schedule, installing the reporting step in Viktor's routine,
registering the ClickUp webhook, scheduling the worker, any notification
change, and live Local SEO or Google Ads actions.
