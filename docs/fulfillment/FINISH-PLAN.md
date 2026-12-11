# Finishing the Fulfillment setup: game plan

Written 2026-12-11. This is the working list for getting from "built and hidden" to "in use". `PHASE-CHECKLIST.md` stays the evidence record; this file is the order of work and who each step waits on.

Status key: `[x]` done, `[~]` in progress, `[ ]` not started, `[!]` waiting on a decision from Garrett.

Standing rule, unchanged: Dev first. Every production migration, flag change, live-client import, schedule and credential change needs its own yes.

## Where things stand

- **Fulfillment workspace:** Phases 0 to 5 are in `main` and on production, hidden (flag `fulfillment` off). Phase 6 (AI Visibility, verification rules) is in `main`; awaiting review.
- **Verified Experts** (interviews, knowledge base, expert panel): built on Dev, on branch `feat/fulfillment-verified-experts`, not in `main`.
- **ClickUp:** on Dev the full loop runs on its own against the synthetic folder with Garrett's token: the worker is scheduled every two minutes and the webhook is registered and proven. Nothing on production.
- **Spearlance agent:** hosted on Vercel (preview, wired to Dev, synthetic clients). Chat page `/agent` is live for admins on production. Since 2026-12-11 production's chat talks to a production agent with lasting memory; its orchestrator can read every client, its writer and QA accounts are assigned none. Dev and previews keep the synthetic clients. No Slack.

## Track 1: catch the repository up

| # | Step | Status |
|---|---|---|
| 1.1 | Commit the worker fix, manifest reconciliation, eve report, agent project and evidence; PR to `main` | `[~]` PR #65, awaiting merge |
| 1.2 | PR for `feat/fulfillment-verified-experts`; Garrett reviews before merge | `[~]` draft PR #66 (five migrations, a public `/expert` route) |
| 1.3 | Delete merged branches `feat/fulfillment-ai-visibility` and `claude/adoring-fermi-qtfo7a` | `[ ]` |
| 1.4 | Bring `dev` level with `main` (merge, never force-push) | `[x]` 2026-12-11; repeat after #65 and #66 merge |
| 1.5 | Redeploy the production front end after 1.1 and 1.2 merge | `[ ]` |

Exit: `main` holds everything that runs on Dev; the repo is `main` plus `dev` again.

## Track 2: make Fulfillment live

| # | Step | Waits on | Status |
|---|---|---|---|
| 2.1 | Review gates: Phase 6, the "needs the owner's call" fields in `VERIFICATION-RULES.md`, legacy task entry points | Garrett | `[!]` |
| 2.2 | Dedicated ClickUp integration user and token (replaces the personal token; decision D9) | Garrett creates the user | `[~]` Garrett's own account is used for now (his decision, 2026-12-11); a dedicated user can replace it later |
| 2.3 | Pilot dry run for O'Hanlon Construction: import and reconciliation report. Read-only against production data, writes nothing | Approval to read the pilot client's production records | `[ ]` on hold: no client work until setup is finished (Garrett, 2026-12-11) |
| 2.4 | Duda mapping review: 1 conflict, 1 to review, 13 unmatched of 42 sites | Garrett, with the dry-run report | `[ ]` |
| 2.5 | Production: deploy `fulfillment-worker` and the changed `clickup-webhook`, store the token, register the webhook | 2.2, then approval | `[~]` done on Dev (schedule and webhook, PR #67); production needs approval |
| 2.6 | Pilot: parallel read-only comparison, then a bounded write pilot on O'Hanlon only | 2.3 to 2.5, then approval | `[ ]` |
| 2.7 | Turn the `fulfillment` flag on in production | 2.6 passing, then approval | `[ ]` |
| 2.8 | Per-client task cutover with a fallback flag and rollback runbook; then wider rollout | Approval per client | `[ ]` |

Exit: staff run the pilot client's fulfillment from SpearlanceOS and ClickUp, with a tested way back.

## Track 3: collection and monitoring (can run alongside Track 2)

| # | Step | Waits on | Status |
|---|---|---|---|
| 3.1 | Connect the existing Daily Client Site Check to the health log (reporting step is written and proven on mocks) | Viktor's answers on collector output and key storage | `[!]` |
| 3.2 | AI Visibility collection: choose provider, platforms, frequency, monthly cost ceiling | Garrett | `[!]` |
| 3.3 | Local SEO and Google Ads live collection | Validated API access and contract scope | `[!]` |
| 3.4 | Execution Engine Phase 1: cost ledger, rate card, kill switches | Allocation rule; dollar value of a Viktor credit | `[!]` |

## Track 4: make the agent useful

| # | Step | Waits on | Status |
|---|---|---|---|
| 4.1 | Renew the Dev agent keys (issued 2026-12-11 for 14 days) and give each role its own named account | Nothing; before 2026-12-25 | `[ ]` |
| 4.2 | Agent can read brand voice, locations and preferences, and search client history (gaps G1, G2; no new tables) | Approval | `[!]` |
| 4.3 | Conversation and feedback tables, and a Supabase-backed memory provider (gaps G3, G4). The chat page then lists conversations from the server and enforces per-user ownership | Approval of the new tables | `[~]` built and proven on Dev (PR #67); production needs the migration and a relay update |
| 4.4 | Finish the proof: skill loading, a blog draft with independent QA, one record written and read back, measured token cost | 4.1 | `[ ]` |
| 4.5 | Stable agent address (so the relay secret stops changing on every deploy) and a decision on the idle production deployment | Hosting decision | `[!]` |
| 4.6 | Slack: app, private test channel, one thread per session | Garrett creates the Slack app | `[!]` |
| 4.7 | Real client data for the agent | Track 2 pilot | `[ ]` |

## Suggested order

1. Track 1, all of it. Nothing else is safe to build on until `main` matches Dev.
2. Step 2.3, the O'Hanlon dry run. It writes nothing and shows how clean the real data is.
3. Steps 4.1 and 4.4. They need no decisions and prove the agent can do real work.
4. Then the decision-gated steps, in the order Garrett answers them.

## Decisions needed from Garrett

1. Review and merge Verified Experts (1.2).
2. Approve reading O'Hanlon's production records for the dry run (2.3).
3. Create the ClickUp integration user (2.2).
4. Approve the agent's new tables and read operations (4.2, 4.3).
5. AI Visibility: provider, platforms, frequency, cost ceiling (3.2).
6. Hosting for the agent: keep the Vercel preview, or give it a stable address (4.5).
7. Slack app (4.6).
8. The open fields in `VERIFICATION-RULES.md` and the legacy task entry points (2.1).
