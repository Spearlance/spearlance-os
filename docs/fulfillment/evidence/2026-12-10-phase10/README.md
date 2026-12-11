# Phase 10 evidence: opportunities, pitches and expert approvals (Dev only)

> No screenshots are kept in the repository.

Date: 2026-12-11. Environment: Dev Supabase `zlljsdaxsggkasvympku`.
Production: not contacted. No external provider (no Featured.com connection of any kind), email, SMS or ClickUp call. No routine, schedule, cron job or webhook started.
Synthetic data only. Design and rules: `docs/fulfillment/VERIFIED-EXPERTS.md` (Opportunities, pitches and expert approvals).

## What was built

| Piece | Where |
|---|---|
| Opportunity fields and stages, `expert_pitches`, stage guard, typed functions, portal functions, record type, task source, `media_features.pitch_id` and `backlink_id` | migration `20261213140000_fulfillment_expert_pitches` (+ down, + tests) |
| Eight MCP tools and two people-only operations; opportunity operations accept the new fields | `supabase/functions/_shared/fulfillment/opsPitches.ts`, `core.ts`, `opsEdits.ts` |
| Portal actions `list_pitches`, `save_pitch_input`, `approve_pitch`, `decline_pitch` (409 `changed`) | `supabase/functions/expert-portal/index.ts` |
| Expert Approvals tab, waiting count on Overview | `src/components/expert-portal/Approvals.tsx`, `Sections.tsx`, `src/lib/expertPortal.ts` |
| Staff Pitches view, summary strip, opportunity columns and form fields, pitches on the expert page | `src/components/fulfillment/authority/pitches/PitchesView.tsx`, `AuthorityRecords.tsx`, `AuthorityForms.tsx`, `ExpertPanel.tsx`, `src/lib/fulfillment/pitches.ts`, `src/hooks/usePitches.ts` |
| Synthetic demo | `seed_pitches.sql` |

## Applied to Dev

- Migration `20261213140000_fulfillment_expert_pitches` applied and recorded in `supabase_migrations.schema_migrations` (re-recorded once after a fix, see "Defect found").
- Deployed to Dev only: `expert-portal`, `fulfillment-api`, `fulfillment-mcp`.
- Regenerated `src/integrations/supabase/types.ts` from Dev (additions only).
- Seed applied (idempotent; applied several times). Final state: Sam Sample has two pitches awaiting approval (one due in 3 days, one overdue), one submitted, one published (with a synthetic media feature); Alex Example has one matched, one approved, one declined.

## Checks run and results

| Check | Result |
|---|---|
| Database test `tests/20261213140000_fulfillment_expert_pitches.test.sql` (Dev, rolled back) | `all 154 checks passed` |
| Rollback `down/...pitches.down.sql` (`run_down_test.py`) | `all 14 checks passed` |
| Chain rollback (pitches, images, portal, expert records, in that order) | `down migration chain applied cleanly; all 5 checks passed` |
| Earlier database tests re-run | foundation 48, canonical data 37, work coordination 83, Phase 4 modules 79, access and lifecycle 93, manual edits 115, Local SEO and Google Ads 123, monitoring registry 100, verification rules 35, AI Visibility 68, expert records 130, expert portal 123, expert images 90 |
| Earlier rollback tests re-run | Phase 8 (portal) 7, Phase 9 (images) 9. The Phase 7 (expert records) rollback run ALONE now fails because a later migration depends on its tables; it is covered by the chain, in the documented order |
| HTTP tests `api_tests.py` (live over the deployed functions) | 122 of 122 |
| Phase 8 HTTP tests re-run | 93 of 93 |
| Phase 9 HTTP tests re-run | 77 of 77 |
| Frontend | see the final report: full suite 1024 of 1025 in 71 files, exit code 1 |
| `tsc --noEmit -p tsconfig.app.json` | 36 errors, none in a Fulfillment or expert file (baseline) |

The one failing frontend test is `WebsiteMonitoring.test.tsx > asks for the client's last 30 days`: it computes "30 days ago" in a different timezone from the code (expects 2026-11-11, gets 2026-11-12) and fails around the UTC day boundary. It does not touch anything built here.

What the database test covers (154): privileges (closed table, no API write, portal functions `service_role` only, internal helpers executable by nobody); the transition table (14 of 100 pairs, terminal stages, no skipping, the only backward move); opportunity fields, provider uniqueness per client, widened lists, agent limits; match, draft, request approval, the expert's page (preparing without wording, no internal notes, match score, hash or staff names; other experts and other clients see nothing); the expert's notes and edits; approval with typed name and exact-text check (`changed`); idempotent approval; text change voids the approval (audited); direct table writes refused (skipped stage, edited approval fields, moving a pitch, inserting as approved, business entity, tenant mismatch); all 76 illegal stage pairs from a pitch in each of the ten stages; submission, selection, publication (exactly one media feature, never verified, idempotent, links a verified existing feature without demoting it, conflict on a placement already taken); declines, expiry, withdrawal; standing permission (agent refused, no permission refused, expired and wrong type refused, FMM of another client, client user and web designer refused, anon refused, an active permission allows an FMM, revoked or expired blocks submission, re-granting allows it); an agent cannot approve through the engine, the table or any API role; tenant isolation, module gating, flag off; pipeline, filters, overdue, counts that add up; summary; task link; history; audit actor kinds; a scan of every secret the test produced against the audit log and every answer.

What the HTTP test covers (122): the tool list (eight tools added; the two people-only operations are not tools; no approve tool exists), the agent recording an opportunity and every refusal around it, match, draft and request approval, the task answer with and without a verified ClickUp mapping (one task per pitch, no wording in it, one outbox row, no duplicate on a second request), the expert's page over HTTP (transport, both factors, other experts and other clients getting the generic 404 for save, approve and decline, unknown fields by name, `changed`), approval, text change and re-approval, submission refusals, an agent trying every path to approve (operation, MCP tools, direct table update, direct engine and portal calls with the agent's token and with the anon key), selection and publication (media feature fields), summary, reads and filters, the standing-permission path, withdrawal, flag off and paused module, decline, a scan of every public response and of the audit log for secrets, audit actor kinds, and full cleanup (rows, people, audit, tasks, outbox).

## Looked at in a browser

The Vite dev server ran on localhost (port 5201) against Dev with a Playwright script, at 1440 by 900 and 390 by 844, three review-and-fix rounds, and was stopped afterwards. Only the synthetic expert Sam Sample was used. The script generated a test password in memory (never printed), set it with Sam's setup code, and walked: Overview with the waiting count, the Approvals tab, editing the wording, adding notes, the approve confirm step (exact words and typed name), the result, declining the other card, the In progress, Published and Not going ahead sections, and the empty state (the list answered empty locally). After the run Sam's link was restored to setup required with the original setup code and counters (compared field by field with a copy taken before), the test's sessions and hits were removed, the audit rows of the test were removed, `.env.local` was deleted and the server stopped. Alex Example's link was not touched. The seed was re-applied so the pitches are back to their seeded stages.

Found and fixed by looking: a card re-created itself after saving an edit and lost the confirmation and any unsaved notes; the request text under each card was spaced too loosely; finished pitches repeated the whole request; the waiting count sat below the checklist on Overview. The staff screens were NOT opened in a browser (no working staff login in Dev); they are covered by unit tests only.

## Defect found by the earlier test suite

My first version of the migration re-created `ff_agent_edit_demotes_verified` from the `20261211110000` definition instead of the later `20261212100000` one, which removed the rule that a person's substantive edit resets verification. The verification-rules database test (35 checks) failed, the migration was corrected to extend the latest definition, re-applied, re-recorded, and the down file now restores the `20261212100000` version. All suites above were re-run after the fix.

## Not done, and not proven

- Staff screens: unit tests only; never opened in a browser.
- No production step of any kind; no Vercel deploy.
- No provider connection (by instruction); no delivery of links to experts.
- The task on approval request was built but only tested against synthetic clients; with the Demo client's real verified mapping it would queue an outbox row (the seed does not go through the API, so none was created).
- Contrast was chosen to pass AA and looked at in screenshots, not audited with a tool.
