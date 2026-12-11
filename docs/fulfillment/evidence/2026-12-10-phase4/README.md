# Phase 4 evidence: remaining modules (Dev only)

> Screenshots named in this file are stored in Google Drive, not in the repository. See [`../SCREENSHOTS.md`](../SCREENSHOTS.md).

Date: 2026-12-10. Environment: Dev Supabase `zlljsdaxsggkasvympku`. Production was not contacted. Nothing was written to ClickUp. No routine was started or scheduled.

## What was built

| Piece | Where |
|---|---|
| SEO Workbook records: keywords, target pages, competitor observations, keyword gaps, technical issues | migration `20261210180000_fulfillment_seo_workbook` |
| Business Authority Map records: entities, profiles, memberships, credentials, citations, maps listings, media features, projects, reviews, backlinks, baselines, opportunities, and one graph function | migration `20261210190000_fulfillment_authority_map` |
| Website Management records: domains, client contacts, routine register (12 routines listed), Daily Health Log | migration `20261210200000_fulfillment_website_management` |
| Rollbacks and one database test for all three | `supabase/migrations/down/`, `supabase/migrations/tests/20261210200000_fulfillment_phase4_modules.test.sql` |
| Health rules (measurements in, pass / warn / fail / not tested out) | `supabase/functions/_shared/fulfillment/healthEvaluator.ts` |
| 13 new API and MCP operations | `_shared/fulfillment/core.ts`, `fulfillment-api` v3, `fulfillment-mcp` v3 (server version 0.4.0) |
| Three screens (read-only) | `src/components/fulfillment/{seo,authority,website}/` |
| Draft skills manifest | `docs/fulfillment/skills-manifest.json` |

MCP tools now offered (25): the 12 from Phase 3 plus `get_seo_workbook`, `upsert_keyword`, `upsert_technical_issue`, `get_authority_map`, `list_authority_records`, `upsert_authority_entity`, `upsert_authority_profile`, `upsert_authority_opportunity`, `get_website_overview`, `get_website_health`, `record_health_check`, `list_routines`, `report_routine_run`. There is still no SQL tool, no generic update tool, no delete tool and no approve or publish tool.

Not built, by design: **Local SEO** and **Google Ads**. Both wait on validated API access and contract scope. Their pages say so.

## Rules the database enforces

- Every new table carries the client and can be read only by callers who hold that client and that module. All writes go through typed functions.
- Nothing an agent writes is marked verified. An agent that asks for "verified" is refused.
- An agent can propose an authority opportunity and move it to in progress. Only a person can mark it approved or won.
- A client has one primary business entity.
- A technical issue that was resolved and is reported again becomes "came back", on the same record.
- Health: one record per site per day. A check that was not run is "not tested", which is never a pass. A later report the same day adds results and cannot erase a tested one. Measurements decide the result; a stated result only fills a check nothing measured.
- The routine register is a list. Reporting a run does not change a routine's state, and a routine that is only proposed cannot report a run. No tool changes a routine's state.
- Client contacts are shown to people on the team, not to agents. Tool listings never include credentials, notes or cost.

## Checks run

| Check | Result |
|---|---|
| Database behaviour and client isolation (`...phase4_modules.test.sql`, rolled back) | 79 of 79 passed, first run |
| Health rules against mock provider responses (`healthEvaluator.test.ts`) | 27 of 27 passed |
| API and MCP against the deployed Dev functions (`api_tests.py`, results in `api-results.json`) | 106 of 106 passed on the third run |
| Full front-end test suite | 53 files, 528 tests passed (was 43 files, 400 tests) |
| Type check | 36 errors before and after, none in new files |
| Browser, signed in as the synthetic admin, Demo Construction Co | 17 screenshots in `screenshots/`, desktop and mobile; no horizontal page overflow on mobile |
| Deployed function files | byte-identical to the repository; both answer 401 without a valid token |

About the API run: the first run scored 104 of 106 and the second 103 of 106. All the failures were mistakes in the test script, not the API. It upper-cased a URL path and then expected it to match a lower-case page (paths are case-sensitive, and the API was right to keep it), and one check assumed a first run. The script was corrected and passed in full.

The API test leaves rows behind. After the runs these were removed from Dev by hand: 3 test tasks, 3 keywords, 2 issues, 3 opportunities, 1 expert and its profile, 6 health records. The test had also marked the real "Daily Duda monitor" entry as having run today; that was reset to "not reported". The demo client is back to exactly the seeded counts.

One expected non-result: creating a task that points at an SEO issue answered `MAPPING_MISSING`, because the demo client's fake ClickUp mapping has no SEO list. The same path was proven with a website health record.

## Synthetic data in Dev

`seed.sql` (run once, unedited) gives Demo Construction Co 7 keywords, 5 ranking readings, 3 competitors, 4 keyword gaps, 5 technical issues, 3 authority entities with 4 profiles, 2 memberships, 3 credentials, 3 citations, 2 maps listings, 2 media features, 2 projects, 4 reviews, 3 backlinks, 5 baselines, 4 opportunities, 2 domains, 2 tools, 2 contacts and 14 days of health log (7 pass, 6 warning, 1 fail). It also switches that client's Authority module to active. Every name and address is invented (`.invalid`).

## Limits and what is not proven

- **No real monitor is connected.** Viktor's Duda monitor runs outside this repository and is undocumented. "Reusing the monitor" here means it has one place to report to (`record_health_check`); no second monitor was built or scheduled. The health rules were tested on mock responses only. No live site was probed.
- The screens are read-only. People cannot yet add or edit a keyword, entity or opportunity from the screen; writes exist only through the API and MCP tools.
- The Google Ads and Local SEO screenshot shows the "module not active" notice, because neither module is switched on for the demo client. The "waiting on API access" text is covered by a render test only.
- The health table is wider than the page on a laptop and scrolls sideways inside its card.
- The skills manifest is a draft. Nothing in it is approved for execution.
- Still open from Phase 3: ClickUp token and synthetic folder (D9), `update_client_task`, long-lived agent credentials, a real MCP client connection, rate limiting.

## Rollback

Run the three files in `supabase/migrations/down/` in the order `20261210200000`, `20261210190000`, `20261210180000`, then redeploy the Phase 3 versions of `fulfillment-api` and `fulfillment-mcp` from commit `4140c32`.
