# Finishing the Fulfillment setup: game plan

Last updated 2026-12-13. This is the working list: where things stand, what is next, and who each step waits on. `CHANGELOG.md` is the record of what changed; `PHASE-CHECKLIST.md` is the evidence record; `GAMEPLAN.md` is the original brief.

Status key: `[x]` done, `[~]` partly done, `[ ]` not started, `[!]` waiting on Garrett.

Standing rule: anything with the access already on hand gets done, not listed. A write to the production database is staged in full and asked for once.

## Where things stand

**Production (os.spearlance.com)**

- **Fulfillment workspace:** Phases 0 to 6 live. Flag `fulfillment` is on.
- **Verified Experts (Phases 7 to 11):** live since 2026-12-12, hidden. Flag `fulfillment_experts` is off.
- **Agent:** the `/agent` chat talks to the production agent, which has lasting memory.
  - The orchestrator reads all 43 areas of the app and saves drafts in 20 of them, for its 48 clients.
  - The writer and QA accounts have 45 clients each (everyone except Creekmore Marketing, Solea Aesthetics and Lyon Brand, who are no longer clients).
  - QA is a verifier by database rule: it cannot write, and a maker cannot pass its own work.
  - The approval loop is in place: a person's approval carries out the stored change, and publish actions need a QA pass first.
- **Duda:** editing is on for the production writer. 27 client sites are recorded, so those are the sites it can edit as drafts. Each edit is backed up first and logged permanently. Publishing stays with a person.
- **ClickUp:** all 39 current client folders are mapped and verified. The worker runs every two minutes and the webhook is registered on the Clients space.
- **Modules:** Website is active for the 27 clients with a Duda site on record. Sunshine State also has SEO, AEO, authority and AI visibility. Nobody else has any other module.
- **Tasks:** switched on 2026-12-13, including the agent's task tools. Not yet proven with a real task.

**Dev**

- Everything above, plus the full ClickUp loop running every two minutes against the synthetic folder, and task tools for the agent.

**Does not work yet in production, and why**

| What | Why |
|---|---|
| A task for one of the 12 mapped clients with no Duda site on record | They have no active module |
| A task in SEO, AEO, authority or AI visibility for anyone but Sunshine State | Those modules are not assigned |
| Anyone seeing Verified Experts | Flag off |

## Next, in order

### 1. Prove tasks in production

| # | Step | Waits on | Status |
|---|---|---|---|
| 1.1 | Mappings verified, worker, schedule, webhook, agent task tools | | `[x]` 2026-12-13 |
| 1.2 | First real task end to end on Spearlance Media: created by the agent in `/agent`, appears in its ClickUp list, status changed in ClickUp and read back, then closed | Garrett asks the agent (it needs a signed-in admin) | `[ ]` |
| 1.3 | Ask the agent to read a client's Duda site (it failed before the Website module was active) | Same | `[ ]` |
| 1.4 | Assign the other modules (SEO, AEO, authority, AI visibility) per client, and a module for the 12 mapped clients with no Duda site | Garrett: the list, or a rule | `[!]` |

### 2. Prove the agent on real work

| # | Step | Waits on | Status |
|---|---|---|---|
| 2.1 | One draft edit by the production writer on a real site, checked by QA with screenshots, then restored | Nothing | `[ ]` |
| 2.2 | One blog draft with the `blog-writing` skill and an independent `blog-qa` pass, with the token cost measured | Nothing | `[ ]` |
| 2.3 | A screen in SpearlanceOS to read the site edit log | Nothing | `[ ]` |
| 2.4 | Renew the Dev agent keys (issued 2026-12-11 for 14 days) | Nothing; before 2026-12-25 | `[ ]` |

### 3. Clean up the client list

| # | Step | Waits on | Status |
|---|---|---|---|
| 3.1 | Mark Creekmore Marketing, Solea Aesthetics and Lyon Brand as former clients and take them off the orchestrator | A yes for the production change | `[!]` |
| 3.2 | Kassthetics Studio and MPC Engineering: confirm they belong to the existing folders "Kassthetics / Soléa Aesthetics & Wellness" and "M&P Consulting Engineers, PLLC" | Garrett | `[!]` |
| 3.3 | Perry Construction Management: its client record holds a different Duda site id from the live site | Garrett: which is right | `[!]` |
| 3.4 | 13 published Duda sites with no client record (list in `evidence/2026-12-11-phase5/DUDA-SITE-MAPPING-DRY-RUN.md`) | Garrett: former client, second site of a client, or missing client | `[!]` |
| 3.5 | Five ClickUp folders with no client in the app: CC Evans-Puglise, Comfort ADU, Kathleen Thompson, Michael Tougias, Trevie Research | Garrett: add the client, or leave | `[!]` |

### 4. Switch on what is built

| # | Step | Waits on | Status |
|---|---|---|---|
| 4.1 | Verified Experts: turn `fulfillment_experts` on in production | Garrett says when; test the expert page with one real link first | `[!]` |
| 4.2 | Phase 6 review, including the "needs the owner's call" fields in `VERIFICATION-RULES.md` | Garrett | `[!]` |
| 4.3 | Confirm the agent may read leads and form submissions with name, email and phone | Garrett | `[!]` |

### 5. Collection and monitoring

| # | Step | Waits on | Status |
|---|---|---|---|
| 5.1 | Connect the Daily Client Site Check to the health log (reporting step written, proven on mocks) | Viktor's answers on collector output and key storage | `[!]` |
| 5.2 | AI Visibility collection: provider, platforms, frequency, monthly cost ceiling | Garrett | `[!]` |
| 5.3 | Local rank grids through DataForSEO: on demand from the Rankings tab, proven on Dev 2026-12-16 | A yes for production: the two secrets, the API deploy, the Local SEO module and each client's Business Profile record | `[~]` |
| 5.3a | Google Business Profile and Google Ads live collection | Validated API access and contract scope | `[!]` |
| 5.4 | Execution Engine Phase 1: cost ledger, rate card, kill switches | Allocation rule; dollar value of a Viktor credit | `[!]` |

### 6. Later

- Slack for the agent: app, private test channel, one thread per session. Waits on Garrett creating the Slack app.
- A dedicated ClickUp integration user to replace Garrett's own token.
- Per-client cutover from the old task board, with a way back. The old board is read-only for the agent already.

## Housekeeping (no decision needed)

- [ ] Merge `main` into `dev` (never force-push).
- [ ] Delete the squash-merged remote branches from 2026-12-11 and 2026-12-12.
- [ ] Draft PR #60 (Fairs comment events to Viktor), open since October: finish or close.
- [ ] Replace `.claude/tmp/applymig_prod.sh`, which fails on large migration files.

## Decisions needed from Garrett, shortest first

2. Mark the three former clients inactive in production? (3.1)
3. Kassthetics Studio and MPC Engineering: are those their folders? (3.2)
4. May the agent read lead contact details? (4.3)
5. Which other modules does each client have? (1.4)
6. Perry's Duda site, the 13 unmatched sites, the five unmatched folders. (3.3 to 3.5)
7. When to show Verified Experts. (4.1)
8. AI Visibility provider and cost ceiling. (5.2)

## Done since the last version of this plan (2026-12-11)

- `main` holds everything that runs on Dev, including Verified Experts (PR #66).
- Agent: identity and client scope, Duda read, draft edit, styling and screenshot tools, the permanent site edit log with guarded restore, blog writing and QA skills (PRs #70 to #77).
- Agent across the whole app: read of 43 areas, draft writes in 20, the approval loop, QA as a database rule (PRs #78 to #82), all promoted to production.
- ClickUp: 28 rollout mappings loaded (PR #83); 11 client folders created and mapped (PR #84).
- Production: writer and QA accounts given clients; 27 Duda sites recorded; Duda editing on (PR #84).
