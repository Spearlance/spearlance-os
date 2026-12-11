# Phase 6 evidence: verification rules for edits, and AI Visibility Tracking (Dev only)

> No screenshots are kept in the repository.

Date: 2026-12-10. Environment: Dev Supabase `zlljsdaxsggkasvympku`.
Production: not contacted. No external provider, AI platform or ClickUp call was made.
No routine, schedule, cron job or webhook was started. Nothing was activated.
Synthetic data only.

## What was built

| Piece | Where |
|---|---|
| Part A: a person's substantive edit resets a verified record; one table holds the rules; the reset is written to the verification history; agent rule unchanged | migration `20261212100000_fulfillment_verification_rules`; `docs/fulfillment/VERIFICATION-RULES.md` |
| Part A: edit dialogs and the verification control say what saving does | `src/components/fulfillment/shared/edit/` |
| Part B: AI Visibility tables (platforms, prompt sets, tracked questions, runs, observations, mentions, citations, monthly reports), typed writes, computed overview, trend, citation share, monthly report | migration `20261212110000_fulfillment_ai_visibility` |
| Part B: service operations, API and MCP tools | `supabase/functions/_shared/fulfillment/opsAiVisibility.ts` |
| Part B: cost hook (source, unit count, optional cost and currency per run) | `ai_visibility_runs`, `record_ai_run` |
| Part B: screen `/fulfillment/ai-visibility` (read only) | `src/components/fulfillment/ai-visibility/` |
| Synthetic seed for Demo Construction Co | `seed_ai_visibility.sql` |

## Checks run and results

| Check | Where it ran | Result |
|---|---|---|
| Database test: verification rules (substantive resets, administrative does not, history kept, agent rule, FMM with and without access, client user, audit) | Dev, rolled back | 35 of 35 |
| Database test: AI Visibility (RLS for staff, agent, other client, client user, designer, anonymous, module paused; typed writes; agent rules; append-only; computed figures; reports; audit) | Dev, rolled back | 68 of 68 |
| Earlier database tests re-run after both migrations: manual edits 115, Local SEO and Google Ads 123, access and lifecycle 93, Phase 4 modules 79, work coordination 83, canonical data 37 | Dev, rolled back | all passed |
| API and MCP tests over HTTP as admin, FMM, agent, client user (`api_tests.py`, `api-results.json`) | Dev, live, deployed `fulfillment-api` v7 and `fulfillment-mcp` v7 | 75 of 75 (includes one clean-up check) |
| Frontend unit tests: AI Visibility screen 18, edit dialog and verification control 62 (3 added) | local | passed |
| Whole frontend suite | local | 853 of 853, exit 0, with a dummy `VITE_SUPABASE_URL` (see "Defects") |
| `tsc --noEmit -p tsconfig.app.json` | local | 36 errors, none in a Fulfillment file (the baseline) |

## Defects found by these checks

| Defect | Status |
|---|---|
| Two earlier checks depended on the order of rows written in one transaction (a verification history row, an audit count). Part A adds history rows, which exposed the first | Fixed in the manual edits test (it now looks for the row, not the first row). The monitoring registry test counts every `monitored_sites` audit row on Dev, so it fails once other tests have left rows there: not caused by this work, not changed |
| The screen went back to its loading state when the period was changed | Fixed (the last figures stay until the new ones arrive); covered by a test |
| The worktree has no `.env.local`, so five test files that import the real client fail with "Invalid URL" | Environment only. Passes with any `VITE_SUPABASE_URL` set. Not changed |
| The foundation database test (`20261210100000`) fails on Dev with "column module_key does not exist" | Existing, not touched. It was already noted as not re-run in Phase 5 |

## Where the build went beyond the registry

The registry (`registry-mapping.csv`) names four AI tables: `ai_query_observations`, `ai_brand_mentions`, `ai_citations`, `ai_visibility_reports`. Column names and types follow it where it is specific. Beyond it:

| Addition | Why |
|---|---|
| `ai_platforms`, `ai_prompt_sets`, `ai_tracked_questions`, `ai_visibility_runs` (new tables) | The registry has no lookup of platforms, no tracked-question record and no run or cost record. The proposal (row 2.9) lists `ai_prompt_sets`; the other three were needed for the required coverage |
| Observation columns `response_status`, `client_recommended`, `brand_position`, `prominence`, `sentiment`, `platform_id`, `run_id`, `tracked_question_id`, `observed_at` | Failed answers, "explicit recommendation" (named in the monthly report only), position and prominence, sentiment (the registry has none; optional) and the link to the question and the run |
| `ai_platform` and `ai_model` kept as text on the observation, as in the registry, plus an optional link to the lookup row | Registry types kept; the function requires the platform to exist in the lookup |
| Mentions and citations carry `observation_id` and no copy of platform, model, prompt or response | The registry repeats those on every row; here the observation is the one place. Competitor mentions are rows of `ai_brand_mentions` with `competitor_id` (no separate table) |
| `competitor_id` on mentions and citations, `page_id` on citations | Required: link to `competitors` and to the client's own `website_pages` row |
| Report columns `total_citations`, `mention_rate`, `citation_share`, `average_position`, `competitor_shares`, `report_status`, `computed_at`, `reviewed_by`, `reviewed_at` | Computed figures and a status. The registry's report key includes model, locale and prompt set version; here the key is client, month and platform scope ("all" or one platform), with the version kept as a column |
| `record_key` on every row, with `unique (client_id, record_key)` | As the registry asks; for observations it is the idempotency key |
| `ai_prompt_sets` and `ai_tracked_questions` joined to the Part A verification rule | A person's substantive edit resets them, an agent's change always does |

Names were not changed from the registry anywhere it is specific. Two registry fields are not stored: `first_seen_on` and `last_seen_on` on mentions and citations. A mention or citation belongs to one dated observation and is never re-seen, so the observation's date is both; "first seen" across observations is a query, not a column.

## Not proven

- Nothing was collected. No AI platform or provider was asked anything; there is no collector. The API operation that records an observation is proven with made-up answers.
- The screen was checked with unit tests on mock responses. It was not opened in a browser against Dev in this session.
- Production behaviour. Nothing was applied there.
- The Part A rule for background writers (a crawler) is unchanged: only a person or an agent resets a record.
- A person can mark an AI tracked question or prompt set verified only through the save operation; there is no separate verify control for them, and observations, mentions, citations and reports are not editable at all.
- Performance with large volumes: the seed has 96 observations, 161 mentions, 251 citations.

## Left in Dev

- Migrations `20261212100000` and `20261212110000`, recorded in the migration history.
- Functions `fulfillment-api` v7 and `fulfillment-mcp` v7 (they now offer the AI Visibility operations). `fulfillment-worker` unchanged (v2).
- The AI Visibility module switched on for Demo Construction Co, with the seed: 1 prompt set, 6 tracked questions, 4 runs (zero cost), 96 observations over 2026-08 to 2026-11 on 4 platforms, 161 brand mentions, 251 citations, 4 monthly reports (final, reviewed, draft, draft).
- Six neutral platform rows in `ai_platforms`, none approved for paid collection.
- The API test created and removed its own synthetic clients and people ("zz p6 ..."); the check at its end confirms none are left, and the audit rows it left were removed. Database tests roll back and leave nothing.

## Still needs separate approval

Production migrations or deploys of either migration or the two functions; choosing a collection provider or method, approving any platform for paid collection, building or scheduling a collector; any budget or limit on cost; clients' real tracked questions; anything that changes what an agent may do.
