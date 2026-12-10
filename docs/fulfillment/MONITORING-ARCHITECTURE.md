# Website monitoring: recommended architecture, cost and migration

Prepared 2026-12-10 from Viktor's monitoring inventory of the same date and the
Phase 5 work in Dev. **This is a recommendation. Nothing here has been
scheduled, activated or changed.** The existing Daily Client Site Check keeps
running exactly as it does today until Garrett approves each step.

## 1. Where we are

| | Today |
|---|---|
| Collector | Viktor's Daily Client Site Check, 7:30 AM Eastern, every day |
| Scope | Whatever is published in the connected Duda account (42 sites on 2026-12-10). No client or entitlement filter. Non-Duda sites are not covered |
| What it checks | Reachability on four entry points, HTTPS redirects, certificate expiry, domain registration expiry |
| What starts it | An AI agent, every day, which then runs a Python script |
| Where results go | Local JSON files and a private Slack message to Garrett |
| Cost | About 255 Viktor credits a run, about 7,660 a month (range 156 to 502 a run) |
| In SpearlanceOS | Nothing yet. The Daily Health Log exists in Dev but is not connected |

The script does the measuring. The agent's cost comes from starting the script,
reading its output, re-checking candidates and writing the message. On a clean
day none of that needs reasoning.

## 2. Target architecture

```
  site list            collectors                 SpearlanceOS                    people and agents
 (SpearlanceOS)   (plain scripts, scheduled)   (records + rules)

 monitored sites ──► availability collector ──► health log ──► rules ──┬─► nothing (all clear)
   any platform      weekly/monthly checks      check results          ├─► "needs investigation" ──► agent ──► ClickUp task
                     (links, forms, …)          run history            └─► alert policy (unchanged, Garrett only)
```

1. **SpearlanceOS owns the list of sites to monitor**, per client, with a
   canonical address and platform (Duda, Astro, WordPress, other). Collectors
   ask SpearlanceOS for the list instead of asking Duda. That is what makes
   monitoring platform-independent and stops unpublished, former-client and
   internal sites being monitored by accident.
2. **Scripts collect.** They make requests, read certificates and registry
   records, and report raw measurements with a run id. No AI is involved.
3. **SpearlanceOS stores and classifies.** The rules that turn measurements
   into pass, warn, fail or unknown live in one place (the health evaluator),
   so a collector cannot mark its own homework. Untested stays unknown.
4. **Agents are called only when a rule says something needs judgement**: a
   new failure that survived the re-check, a recovery to confirm, a pattern
   across sites. The agent diagnoses, and opens a ClickUp task through
   `create_client_task` when work is needed.
5. **ClickUp holds the corrective work.** The health log links to the task.

## 3. Where the scripts could run

| Option | Fit | Running cost at today's volume | Notes |
|---|---|---|---|
| **A. Keep Viktor's agent starting every run, add reporting** | Works now | About 7,660 credits a month, plus a little for reporting | No saving. This is the first step only because it changes nothing else |
| **B. Viktor runs the script without the agent; agent only on findings** | Good, if Viktor's scheduler can run a script-only or condition-gated routine (the inventory shows condition scripts exist on other routines) | Unknown until Viktor measures a script-only run. Agent cost falls to anomaly days only | Smallest change. Evidence stays where it is. Needs Viktor to confirm what a script-only run costs |
| **C. GitHub Actions scheduled workflow runs the collector** (recommended end state) | Good. Runs the same Python unchanged, has raw network access for certificates, and can run a headless browser for the later checks | Expected $0: a few minutes a day is roughly 100 to 150 minutes a month against the 2,000 free minutes of a private repository. To be confirmed against the account's plan | Schedules can start a few minutes late. Secrets live in GitHub's secret store. No Duda credential needed once the site list comes from SpearlanceOS |
| **D. Supabase scheduled Edge Function** | Partial. Fine for plain web requests (reachability, redirects, robots, sitemap, registry lookups) | Expected to stay inside the existing plan | Not confirmed that it can read a certificate's expiry date, and it cannot run a browser, so it cannot be the only runner |
| **E. Vercel scheduled function** | Weak | Plan-dependent | Short time limits, no browser. Not recommended |

**Recommendation:** B as soon as Viktor confirms it is possible, then C as the
long-term home for all deterministic collectors, with D used only for trivial
web-request checks if that proves simpler. One runner per check: when a check
moves, the old one is switched off in the same change, never run in parallel.

## 4. Estimated cost

All figures are estimates from six observed runs; no dollar value per credit is
known here.

| Stage | Agent runs a month | Estimated Viktor credits a month | Change |
|---|---:|---:|---|
| Today | 30 | about 7,660 | baseline |
| Step 1: add reporting to the existing run | 30 | about 7,700 to 8,300 | slightly up (one batch of submissions and a read-back) |
| Step 2: script runs alone, agent only when rules flag something | about 4 to 8 | about 1,200 to 3,200 | roughly 60% to 85% lower |
| Step 3: collector on GitHub Actions; agent only for diagnosis | about 2 to 6 | about 600 to 2,400 | roughly 70% to 90% lower |

The range depends on how often something really needs a look. The December 8
run (502 credits) shows what an investigation day costs; clean days are where
the saving is. The estimate assumes 2 to 8 investigation days a month at 300 to
400 credits each. Measure for two weeks in step 2 before trusting it.

Reporting volume: one submission per site per day is about 42 calls, well
inside the 120 a minute agent limit. A batch operation is not needed yet.

## 5. Checks and how often

Daily checks stay cheap and scripted. Heavier checks run less often or when a
site is published. "Existing" means a collector already produces it.

| Check | Frequency | Method | Cost | Status |
|---|---|---|---|---|
| Reachability (all entry points), off-domain redirects | Daily | Script | None | Existing collector |
| HTTPS redirect | Daily | Script | None | Existing collector |
| Certificate expiry | Daily | Script | None | Existing collector |
| Domain registration expiry | Daily | Script (registry lookup) | None | Existing collector |
| robots.txt present and not blocking the site | Daily | Script | None | Accepted by the log; not collected yet |
| Sitemap reachable and valid | Daily | Script | None | Accepted by the log; not collected yet |
| Homepage content markers, indexability of the homepage | Daily | Script | None | Accepted by the log; not collected yet |
| Indexability changes across pages (noindex, canonical) | Weekly | Script over the page inventory | Low | Planned |
| Website inventory changes (pages added, removed, redirected) | Weekly | Script over the sitemap, compared with stored pages | Low | Planned |
| Broken pages and links | Weekly | Script crawl, capped per site | Low to medium | Planned |
| Analytics and tracking present and firing | Weekly, and after publish | Headless browser | Medium | Planned |
| Forms render, submit and deliver | Weekly synthetic submission, and after publish | Headless browser plus delivery check | Medium; needs a test inbox and client agreement | Planned |
| Performance | Weekly | Existing `lighthouse-weekly-audit` job | Existing | Existing job; not yet written to the log |
| Accessibility | Monthly | Automated scan in a headless browser | Medium | Planned |
| Visual regression | After publish, and weekly | Headless browser screenshots compared | Medium to high (storage) | Planned |

None of these depend on the site builder. Platform-specific extras (for
example Duda publish events to trigger "after publish" checks) are optional
triggers on top.

## 6. Compatibility issues from Viktor's inventory and how each is handled

| Issue | Handling |
|---|---|
| Canonical website identity (apex vs www, multi-site clients) | A site must be recorded as a monitored site for a client, with one canonical address and its alternate hosts, before any report is accepted. Unknown sites are refused; nothing is guessed or auto-created |
| Several HTTP entry points, one status field | Reports carry every entry point. A failed apex is a failure even when www is healthy |
| Off-domain redirect that answers 200 | Compared against the site's own hosts. Landing elsewhere is a failure, never a pass |
| Partial coverage reading as "verified" | Every result shows how many checks were tested. Untested stays unknown, and a partly tested site is never shown as fully verified |
| Monitoring-network failure | A report can be marked untrusted. Its network checks are stored as unknown, it cannot produce a pass or a failure, and it does not overwrite trusted results from earlier that day |
| Retries and duplicates | Each submission carries an id. Sending the same one again changes nothing and is not counted twice |
| Same-day recovery | The day shows the latest state and when it failed and recovered. Earlier findings stay in the history, not on the current state |
| Different thresholds (log warns at under 14 days for certificates and under 30 for domains; Viktor alerts at 5 and 7) | Kept separate on purpose. The log classifies; the alert policy stays Viktor's and Garrett's, unchanged |
| Domain expiry also updating the domain record | Kept, only from trusted registry evidence. Listed here so it is part of what is approved |
| Collection health vs site health | A routine run is reported with its own status, separate from what it found |

The exact fields are in `HEALTH-REPORTING-CONTRACT.md`.

## 7. Migration plan

Each step needs its own approval. Steps 0 and 1 are Dev only.

| Step | What | Changes to the existing routine | Gate |
|---|---|---|---|
| 0 | Build and test the reporting contract in Dev with synthetic clients and mocked collector output, including every failure case in the inventory | None | Done in Phase 5 |
| 1 | Viktor installs the reporting step after the existing collector, pointed at Dev, with his own revocable key. Compare the log with his own evidence for a week | Adds one step after collection. Schedule, checks and alerts unchanged | Garrett approves; Viktor confirms |
| 2 | Decide the 42-site mapping: which sites belong to which client and which are entitled. Record the approved sites | None | Garrett answers the mapping report |
| 3 | Production release of the Fulfillment schema and functions, then live reporting for approved sites only | None | Separate production approval |
| 4 | Run the script without the agent; agent only when the rules flag something. Measure credits for two weeks | Trigger changes; schedule time and checks do not | Separate approval; Viktor confirms it is possible |
| 5 | Site list comes from SpearlanceOS instead of Duda, bringing non-Duda sites into scope | Input source changes | Separate approval |
| 6 | Move the collector to the long-term runner; switch the Viktor routine off in the same change | Replaces the trigger | Separate approval |
| 7 | Add weekly and monthly checks one at a time, cheapest first (robots, sitemap, inventory, links), then browser-based ones | New collectors, each registered before it runs | One approval per check |

Rollback at every step is "stop reporting": the collector and its Slack alerts
do not depend on SpearlanceOS, so switching the reporting step off returns to
today's behaviour.

## 8. Existing routines and the modules they should feed

Principle: reuse the collector that already exists, give each kind of record
exactly one writer, and move structured results into SpearlanceOS while ClickUp
keeps the tasks, approvals and work history. Nothing below is switched on.

| Existing routine | State | Feeds module | How it should connect | Do not |
|---|---|---|---|---|
| Daily Client Site Check | Active | Website Management | Reporting step to `record_health_check` (this document) | Start `website-health-daily` alongside it |
| `lighthouse-weekly-audit` (Supabase job) | Active | Website Management (performance) | Write its result as the weekly performance check for mapped sites | Add a second Lighthouse collector |
| SEO Watch (weekly) | Active, sources partly disconnected | SEO Workbook | Report keywords and technical issues through the existing workbook operations once its sources are reconnected. Ranking positions already have one writer (the existing rank tracker); SEO Watch should read those, not write a second set | Add a second rank or Search Console collector |
| Review mining (monthly) | Active, sources failed on Dec 7 | Buyer Questions, Business Authority (reviews, opportunities), SEO Workbook | Submit candidate questions, reviews and opportunities as unverified records; proposals become ClickUp tasks | Treat proposals as published changes; keep writing a separate sheet |
| Bing technical weekly, Bing performance monthly | Paused | SEO Workbook (technical issues, snapshots) | When resumed, report into the workbook instead of a separate store | Resume automatically |
| Client A ClickUp daily metrics, hourly submissions, weekly pages | Active | SEO Workbook, Google Ads, Website (form submissions) | Leave as they are for now. Later, either point them at SpearlanceOS and let ClickUp read from it, or keep ClickUp as the only store for those figures. One or the other | Write the same figures to both |
| Client A weekly KPI draft | Active | Reporting | Later reads from SpearlanceOS instead of re-reading sources | Auto-send |
| Client B GBP weekly | Active | Local SEO | Report monthly profile figures through `record_gbp_metrics` once Local SEO is live for that client | Import profiles or reviews without review |
| Client ads check (daily), Client F and Client G ads trackers (hourly), Client E media routines | Active | Google Ads | Later report daily figures through `record_ads_metrics`. Proposed changes go through `propose_ads_change` and stay proposals | Let any of them change campaigns through SpearlanceOS |
| `windsor-sync-nightly` (Supabase job) | Active | Google Ads, reporting | Reconcile what it already stores before any other writer of ads figures is added | Add a parallel provider-data writer |
| Client health pass (weekly) | Active | Account success (not the health log) | Unchanged. It writes account-success logs, a different record | Confuse it with the Daily Health Log |
| PM end of day, PM morning | Active, paused | Work coordination | Unchanged; ClickUp remains the task tool | Build a parallel work queue |
| Client C comment watch, Client D worklog sync, Client E daily funnel | Active | Client-specific | Unchanged | Double-write |
| Heartbeat, workflow discovery | Active | Cross-module | Unchanged; findings can open tasks | Rely on them for guaranteed coverage |
| `seo-orchestrator`, `keyword-serp-check` (production functions), Auto Blogger | Not verified as scheduled / held | SEO Workbook | Reconcile before any production cutover (see `SEO-TABLE-WRITERS.md`) | Assume they are idle |

No existing routine maintains the Business Authority Map as a whole. That
stays agent-and-person maintained through the module's own operations until a
collector is justified.

Order of connection, by value for effort: site check (now), Lighthouse result,
Client B GBP figures, ads daily figures, SEO Watch, review mining.

## 9. Open questions for Viktor

1. Can a routine run the collector script on schedule without dispatching the
   agent, or with a condition script that dispatches the agent only when the
   script reports findings? What does such a run cost?
2. Can the collector write a machine-readable "run valid / not valid" flag and
   the second-pass results into its JSON? The reporting step needs both.
3. Where should the agent key live in Viktor's environment so the script can
   read it and no prompt or log ever contains it?
4. Is the collector's code something that can be copied into this repository,
   so a second runner can execute the identical script later?
