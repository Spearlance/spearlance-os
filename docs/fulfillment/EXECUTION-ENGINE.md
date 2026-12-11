# Spearlance Execution Engine: evaluation

Prepared 2026-12-10 for Garrett. **This is an evaluation. Nothing was built, scheduled, deployed or changed.** No code, database, schedule or repository file was touched. It builds on `docs/fulfillment/MONITORING-ARCHITECTURE.md` and does not contradict it; where it adds to it, the text says so.

Vendor prices and limits below were read from the vendors' own pages on 2026-12-10. Each carries its source. Anything not confirmed is marked "not verified". Estimates show their arithmetic. Client names use the Client A to G labels from the routine inventory seed.

## 1. Recommendation

Build the engine as a thin layer inside the existing Supabase project, not as a new application: a Postgres job table with the same claim, retry and dead-letter pattern the outbox worker already uses, a dispatcher driven by `pg_cron` (with Vault secrets), Edge Functions for TypeScript jobs and model calls, and a GitHub Actions workflow as the runner for Python jobs such as the site check. A cost ledger with a rate card, per-client and per-service budgets, and three kill switches (global, routine, client) are the parts that do not exist today and are the main reason to build it. Running cost is estimated at under about $5 a month beyond what is already paid for, almost all of it model calls on the days something needs a model; build effort is roughly 20 to 26 focused working days in Dev. The site check on its own would fall from about 7,660 Viktor credits a month to an estimated 600 to 2,400 (69% to 92% lower), but that saving does not need the engine: it comes from running the existing script without the agent, which the monitoring architecture already plans. The engine pays for itself only when the roughly nine other deterministic routines move, and when per-client cost becomes visible. What is unknown: what a Viktor credit costs in dollars, what a script-only Viktor run costs, what the other 18 Viktor routines cost per run, whether Viktor's source connections can be reproduced with credentials the engine holds, and whether Viktor can be started by a ClickUp task or a webhook.

**"Vercel Daemons" exists.** It is a Vercel product in public beta on all plans (see section 4). It is a credible second choice, but it runs in production only, which conflicts with the Dev-first rule.

## 2. What exists already, and what is missing

| Need | Already in the repo | Missing for the engine |
|---|---|---|
| Durable queue with retries | `fulfillment_outbox`: `idempotency_key` unique, `attempts`, `max_attempts` (5), `next_attempt_at`, `locked_at`, states `pending, sent, confirmed, reconciling, dead`; claim and settle through database functions `fulfillment_outbox_claim` and `fulfillment_outbox_settle` | The outbox only accepts `create_task` and `close_task` rows tied to a task. It cannot hold a routine job. A second table with the same pattern is needed |
| Worker | `fulfillment-worker` Edge Function, admin only, service role used only to claim and settle, "Run on demand by an admin; it is not scheduled" (its own header) | Nothing calls it on a schedule. No lease expiry for a worker that dies mid-job beyond `locked_at` |
| Reconcile before resend | The worker looks before sending again after any earlier attempt (`outboxWorker.ts`) | Same rule for routine jobs |
| Registry of routines | `automation_routines` (26 inventory rows plus the site check): key, platform, cron text, timezone, `uses_llm`, `estimated_monthly_cost`, `cost_unit`, `registry_status` | It is documentation only ("saving, editing or verifying a row never starts, schedules, pauses or approves anything"). Nothing enforces `paused`. No per-client budget, no tier, no model |
| Run history | `automation_routine_runs`: `run_id` unique per routine, status, items processed, failed, skipped, one `cost` number with one `cost_unit` (`viktor_credits`, `usd`, `none`, `unknown`) | No client id on a run, so cost cannot be split by client. No step-level log. One unit per row, so credits and dollars cannot sit together |
| Receipts | `execution_receipts`: append-only, unique `(client_id, idempotency_key)`, `cost` as JSON | Tied to a task. A routine with no task has no receipt. Cost is free-form JSON, not queryable by service |
| Independent QA | `fulfillment_qa_requests`: one pending per task, the verifier is not the maker | Nothing triggers it for engine work; no rule for which model may verify which |
| Approvals | `approval_records`: scopes `publish, spend, dns, public_reply`, bound to a payload hash, with expiry | Fine for Tier 4. No scope for "exceed a budget" or "run a paid collector" |
| Agent identity | `fulfillment_agents` plus keys `slos_...` (SHA-256 stored, 1 to 365 days, five usable keys per agent, revocable, per-client assignment), decision D11 | One account per runner (for example `engine-runner`, `engine-qa`) still to be created. The long-lived credential question in D11 is still open |
| Rate limits | 120 requests a minute per agent, 300 for people, shared by the API and MCP server | The hourly routines would need batching or their own budget under the limit |
| API operations | `create_client_task`, `record_execution`, `submit_for_qa`, `request_approval`, `report_routine_run`, `record_health_check` | An operation to enqueue and read engine jobs. Cost and budget operations |
| ClickUp | Outbox to ClickUp with wrong-board protection, dead-letter on 4xx, read-back | Nothing for the engine to open an escalation task other than through `create_client_task` |
| Scheduling | Four database cron jobs (`lighthouse-weekly-audit`, `windsor-sync-nightly`, `task-qa-reap` every 5 minutes, `check-trial-expirations-daily`) | The `app.settings` GUCs are unset on both projects; the working pattern is Vault secrets read inside the cron body (project memory note, dated 2026-07-24; Vault secrets then existed on Dev and were still needed on production; not re-checked today) |
| Model access | `_shared/aiClient.ts` calls OpenRouter with `anthropic/claude-sonnet-4.6` for all text | No tier routing, no usage capture, no price table |
| Credentials | Agent keys are hashed. Several service keys are plain table columns (security finding S5) | A rule that jobs never carry secrets, and per-client secrets in Vault |

## 3. Proposed architecture

### 3.1 How a job moves

```
 pg_cron (every minute)         Postgres                        runners
 ┌──────────────────┐   ┌──────────────────────────┐   ┌─────────────────────────────┐
 │ engine_dispatch()│──►│ engine_jobs (queue)       │◄──│ Edge Function worker (TS)   │
 │ reads registry   │   │ engine_job_events (log)   │   │ GitHub Actions runner (Py)  │
 │ checks switches  │   │ engine_usage (cost ledger)│   └──────────┬──────────────────┘
 └──────────────────┘   │ engine_budgets, rate card │              │ claim, work, settle
                        └──────────┬────────────────┘              ▼
                                   │              Tier 0 script ─► Tier 1 Haiku ─► Tier 2 Sonnet
                                   │                                  │ escalate when rules say so
                                   ▼                                  ▼
                        fulfillment-api operations         ClickUp task for Viktor (Tier 3)
                        (record_health_check,              approval_records (Tier 4)
                         report_routine_run, ...)          fulfillment_qa_requests (verifier)
```

1. `pg_cron` runs one dispatcher job each minute. It only inserts rows; it never does work. (Supabase says jobs should not run longer than 10 minutes and no more than 8 should run at once: source in section 4.)
2. The dispatcher reads each active routine's cron expression and timezone from the registry, checks the three kill switches and the budget, and inserts a job with an idempotency key such as `<routine_key>:<period>`. Inserting the same period twice does nothing.
3. A worker claims due jobs with the same lock pattern as the outbox, runs the routine, writes events and usage, and settles the job.
4. Results go back through the existing `fulfillment-api` operations, so the health evaluator and the registry stay the only writers of their records.
5. When a rule says judgement is needed, the job is escalated: up a model tier, then to a ClickUp task for Viktor, then to a person.

### 3.2 The owner's evaluation items

| Item | Mechanism | Reuses |
|---|---|---|
| Durable job queue | Table `engine_jobs`: `routine_id`, `client_id` (nullable), `service_key`, `idempotency_key` unique, `state` (`queued, running, succeeded, failed, retry_wait, parked, dead, cancelled`), `attempts`, `max_attempts`, `next_attempt_at`, `locked_at`, `lease_until`, `tier`, `payload` (no secrets), `result_ref` | Outbox columns and claim function pattern |
| Worker execution | TypeScript jobs run in an Edge Function worker. Python jobs run in a GitHub Actions workflow started on a schedule or by `workflow_dispatch`; the runner claims its own job rows through the API. A worker that dies is detected by an expired lease and the job returns to the queue | `fulfillment-worker` structure; agent key for the runner |
| Model routing | A routine declares its default tier. A router function picks the model from a small table and records the choice (section 5) | `aiClient.ts` gateway |
| Scheduled routines | The registry's `schedule_cron` and `schedule_timezone` become the source; the dispatcher evaluates them, so `pg_cron` needs only one job and no time-zone handling in SQL | Registry columns |
| Client-specific budgets | Table `engine_budgets`: `client_id`, optional `service_key`, `period` (month), `limit_usd`, `limit_credits`, `on_limit` (`park` or `ask`). Checked when a job is created and again before each paid step (model call, paid API) | New; approvals for "ask" |
| Cost tracking | Table `engine_usage`, written for every paid step (section 3.3) | `automation_routine_runs.cost` stays as the run total |
| Retry policies | Per error class: transient (network, 5xx, 429 with `Retry-After`) retries with exponential backoff and a cap; client error (4xx) goes to `dead` with the reason; auth or permission failure stops the whole run and escalates to a person; budget exhaustion parks the job. A paid retry counts against the budget | Outbox retry and dead rules; reporter's 429 handling |
| Idempotency | Unique key per job (`routine:period`), stable `run_id` (the site-check reporter already uses `collector:date:hash`), submission ids on health reports, and look-before-send for every external write | Outbox, receipts, reporter |
| Execution logs | Table `engine_job_events`, append-only: claimed, step started, step finished, retry scheduled, escalated, parked, cancelled, with durations and the model used. Run totals still go to `report_routine_run` | `fulfillment_audit` trigger pattern |
| Error handling | Every failure is classified, stored with a short reason, never silent. A routine's own failure is reported separately from what it found (`collection_ok`), as the contract already requires | `collection_ok` in routine runs |
| Agent escalation | Rules in section 5. The engine creates a ClickUp task through `create_client_task` with a context packet (what ran, what was seen, what was tried, what decision is needed). How Viktor is started from that task is not known (open question) | `create_client_task`, outbox |
| Credential management | Jobs carry references, never secrets. The GitHub runner holds one revocable agent key (`engine-runner`) as a repository secret. Third-party keys live in Supabase secrets or Vault, per client where they differ. No service role key leaves Supabase. Do not build on the plain-column secrets in finding S5 | D11 agent accounts, Vault pattern |
| ClickUp task creation | Only through the outbox path, so a task is created once, on the right board, with read-back | Outbox worker |
| Independent QA | Tier 0 output is verified by read-back from the system of record (as the reporter does). Model output is verified by a different actor: a different model from a different tier, using the task's acceptance criteria, recorded as a QA request with `engine-qa` as verifier and the maker never the verifier. High-risk work goes to Viktor or a person | `fulfillment_qa_requests` |
| Kill switches | Section 3.4 | Registry status, entitlement, agent key revocation |
| Manual intervention | An admin screen and matching operations: cancel, retry now, requeue, force escalate, mark resolved with a note, raise a budget once. Each action is audited | `fulfillment_audit` |

### 3.3 Data for per-client, per-service cost

The owner wants the actual cost of fulfilling each service for each client. That needs a ledger row for every paid step, written when it happens, with the price in force at the time.

| Table | Key columns | Purpose |
|---|---|---|
| `engine_rate_card` | `kind` (model, api, compute), `name`, `unit`, `price_usd`, `effective_from`, `source_url` | The price per million tokens or per call, kept as history so old costs do not change when a price changes |
| `engine_usage` | `job_id`, `run_id`, `client_id`, `service_key`, `routine_id`, `tier`, `provider`, `model`, `input_tokens`, `output_tokens`, `cached_tokens`, `units`, `cost_usd`, `viktor_credits`, `is_estimate`, `allocation_basis`, `created_at` | One row per paid step. Cost is computed from the rate card at insert |
| `engine_budgets` | as above | Limits |
| `engine_client_service_cost` (view) | month, client, service, tier, usd, credits | The owner's report |

Rules that make the numbers honest:

- Unknown cost is stored as unknown, never zero (the Fulfillment audit already requires this).
- Viktor credits stay in credits until the owner supplies a dollar value per credit. The ledger keeps a separate credits column so both can be shown.
- A run that serves many clients (the site check covers 42 sites in one run) is split by a stated rule, stored in `allocation_basis`: for example equal share per site reported. At 255 credits for 42 sites that is about 6.1 credits a site a day, about 182 a site a month (255 / 42 = 6.07; 7,660 / 42 = 182). That is an allocation, not a measurement.
- Fixed costs (Supabase plan, any host) are shown as one overhead line, not spread silently over clients.
- Viktor's per-run credits are only visible if Viktor can report them. Today the one figure came from observed runs. Whether his platform exposes credits per run through an API is an open question.

Existing places that can carry totals meanwhile: `automation_routine_runs.cost` for the run, `execution_receipts.cost` for task work.

### 3.4 Kill switches

| Level | Switch | Enforced where | Effect |
|---|---|---|---|
| Global | One row `engine_settings.enabled`. Hard stop: unschedule the dispatcher job and revoke the `engine-runner` key | Dispatcher before inserting; worker before claiming; runner at start | No new jobs, no claims. Running jobs finish their current step then stop at the next check |
| Routine | New enforced column `automation_routines.engine_enabled`, plus the existing `paused` and `held` statuses made binding for engine routines | Dispatcher, worker, and again before any external write | That routine's queued jobs park; others continue |
| Client | `engine_client_controls.paused` per client, and a module being off in the existing entitlement model | Dispatcher, worker, and before each paid step | That client's jobs park; reason shown in the admin screen |

The check happens at claim time and again before any write or paid call, not only when the job is created, because a job can wait in the queue for hours. A parked job keeps its place and can be resumed. Resuming after a global stop is a deliberate act by an admin, never automatic.

## 4. Hosting comparison

Expected volume used in the "monthly cost" column (assumptions, from the inventory): the site check once a day, 3 to 5 minutes a run; three hourly routines (Client A submissions, Client F and G trackers) at 24 x 30 = 720 runs each; about 6 other daily routines; weekly routines; model calls on a small share of runs.

Dates are 2026-12-10 unless a page's own date is given. "Not verified" means I could not confirm it from the vendor's page today.

| Option | Fits "no standalone app" | Scheduling | Max run time | Python | Queue | Secrets | Monthly cost at this volume | Operational burden | Main risk |
|---|---|---|---|---|---|---|---|---|---|
| **A. Supabase native** (`pg_cron`, Postgres job table, Edge Functions) | Yes. Same project, same database | `pg_cron`: every second to once a year; keep jobs under 10 minutes, at most 8 at once | Edge Functions: 150 s free plan, 400 s paid plan wall clock; 2 s CPU; 256 MB memory | No. Edge Functions run TypeScript on Deno (runtime not re-checked today) | Postgres table (owned); Supabase Queues built on `pgmq` also exists, its status and plan limits are not stated on its page | Supabase secrets and Vault | Pro plan from $25 a month with 2 million invocations and $10 compute credit; extra invocations $2 per million. The volume above is about 3,000 to 5,000 invocations a month. Expected incremental cost $0 | Low. Already operated | A site check in TypeScript cannot be assumed to read certificate expiry (monitoring architecture, option D). No browser |
| **B. GitHub Actions** (scheduled workflow) | Yes. It is a runner, not a store. State stays in Supabase | Every 5 minutes at best; runs can be late, especially at the top of the hour; default branch only; UTC unless a time zone is set | 6 hours a job; 35 days a workflow | Yes | None; it claims jobs from Supabase | Repository and environment secrets | Private repository: $12 (Free plan) or $18 (Team) of included usage a month, which is about 2,000 or 3,000 minutes at $0.006 a minute. Site check about 90 to 150 minutes a month (monitoring architecture estimate; 30 runs x 3 to 5 minutes). Three hourly jobs at 1 minute each would add 2,160 minutes, so hourly jobs should not run here. Expected $0 for the site check; plan and repository visibility not verified | Low to medium. Workflows are code in the repo | Late or dropped schedules under GitHub load; minutes cost if the repository is private on a small plan |
| **C. Vercel Functions with Schedules or Cron Jobs** | Yes, same project | Cron Jobs (legacy): 100 per project, Hobby once a day with up to 59 minutes of drift, Pro once a minute. Schedules (beta): any time zone, queue and private-function targets, 1 to 15 minute jitter | 300 s Hobby; Pro 800 s, with 1,800 s in beta | Yes, Python runtime, 500 MB bundle limit | Vercel Queues exist (not evaluated) | Vercel environment variables | Plan dependent; the Vercel plan in use was not verified. Function pricing is active CPU plus memory time | Low | Short limits; no browser without a Chromium bundle; production and preview split means Dev runs need care |
| **D. Vercel Daemons** (public beta) | Mostly. Same project and dashboard, but it is a container with its own image | Not a scheduler: a daemon is a loop that runs all the time, so it needs its own timer or a queue | No limit (restarted if it exits) | Yes (any container) | Polls queues (Vercel Queues, SQS, Kafka, Redis) or an API | Project environment variables; OIDC token | Beta. Hobby quota 420 GB-hours of memory a month: one 1 GiB instance running 24 hours uses 720 GB-hours a month, so Hobby stops it after about 17.5 days (420 / 24). Pro billed for Active CPU and Provisioned Memory; daemon-specific rates not verified. If Fluid function rates apply ($0.0106 per GB-hour in iad1), one 1 GiB instance is about 730 x 0.0106 = $7.74 a month for memory plus CPU. Estimate | Medium. Docker image, restarts, no autoscaling | Production only: no preview deployments, no `vercel dev`. That conflicts with Preview = Dev. Beta limits can change |
| **E. Vercel Workflows** (durable) | No. A second place for run state | Started from a Schedule | Unlimited, with pauses | TypeScript, and Python in beta | Built on Vercel Queues | Vercel | Usage priced on events and data stored; rates not verified | Medium | State lives in Vercel, not in the Supabase registry. Fails the reuse constraint |
| **F. Existing DigitalOcean droplet** | No. Another host, shared with another product | Linux `cron` or systemd | Unlimited | Yes | None; claims from Supabase | Files or an environment on the host | Plans list at $4 (512 MiB), $6 (1 GiB), $12 (2 GiB), $18 (2 GiB, 2 vCPU) a month. Spare capacity on the existing droplet: $0 extra; a new one $6 | High. Patching, backups, monitoring, access. Another product's blast radius | One failure takes down two products; secrets on disk |
| **G. Cloudflare Workers and Queues** | No. A second platform with its own state | Cron Triggers: 5 on the free plan, 1,000 on paid | 15 minutes per cron trigger | Not confirmed on the limits page | Queues: 1 million operations a month included on paid, then $0.40 per million; free plan 10,000 a day; paid plan base fee not stated on that page | Cloudflare | Probably low; paid plan fee not verified | Medium | New vendor, new secrets store |
| **H. Inngest** | No. External control plane | Cron in its functions | Steps are durable | Python SDK exists (not verified today) | Built in | Inngest plus yours | Free 50,000 executions a month; Pro from $99 a month with 1 million | Low to medium | $99 a month at Pro; job state outside Supabase |
| **I. Trigger.dev** | No. External control plane | Cron | No maximum by default | Yes, through a build extension that runs Python scripts from TypeScript tasks | Built in | Trigger.dev | Free includes $5 credit; Hobby $10 a month with $10 credit; run price $0.000025; Small 1x machine $0.0000338 a second. Site check at 300 s: 300 x 0.0000338 = $0.010 a run, $0.30 a month | Low to medium | Same: state and secrets outside Supabase |

Sources, all read 2026-12-10:
- Vercel Daemons: https://vercel.com/docs/daemons and https://vercel.com/docs/daemons/limits (the pages show a placeholder `last_updated` of 2018-10-20, so their own date is not reliable; the pages say "Public Beta on all plans").
- Vercel Cron Jobs: https://vercel.com/docs/cron-jobs/usage-and-pricing (last updated 2026-07-15). Schedules: https://vercel.com/docs/schedules (2026-10-26). Function limits: https://vercel.com/docs/functions/limitations (2026-08-24). Function pricing: https://vercel.com/docs/functions/usage-and-pricing (2026-06-16). Workflows: https://vercel.com/docs/workflows (2026-09-04).
- Supabase: https://supabase.com/docs/guides/functions/limits, https://supabase.com/docs/guides/cron, https://supabase.com/docs/guides/queues, https://supabase.com/pricing. These pages carry no date.
- GitHub: https://docs.github.com/en/billing/concepts/product-billing/github-actions, https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows, https://docs.github.com/en/actions/reference/limits.
- DigitalOcean: https://www.digitalocean.com/pricing/droplets. Cloudflare: https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/queues/platform/pricing/. Inngest: https://www.inngest.com/pricing. Trigger.dev: https://trigger.dev/pricing.

**On "Vercel Daemons".** A product with that name exists. Vercel's documentation describes it as long-running background processes from container images (queue consumers, workflow workers, job runners), in public beta on all plans, running on Fluid compute. Trade press reported it was introduced at Vercel's Ship conference in October 2026 (https://thenewstack.io/vercel-faces-its-daemons/; I saw only the search summary, not the article). Beta limits that matter here: production deployments only, no preview deployments, no autoscaling, no persistent local storage, no inbound traffic, 50 instances per environment, Hobby quota as above.

**Recommendation.** Use **A plus B**: Supabase as the control plane and for TypeScript jobs, GitHub Actions as the runner for Python jobs that run daily or less often. This matches the monitoring architecture (its options C and D), keeps all state, secrets policy and the kill switches in Supabase, and adds no vendor. **Runner-up: Vercel Daemons**, for the work GitHub Actions is poor at: hourly jobs and anything needing a steady process. It lives in the project you already deploy from, but I would not adopt it until Vercel supports preview deployments, because the rule is Preview = Dev and a daemon cannot be tested there. Until then, hourly routines run as Supabase Edge Function jobs (they are short web calls). The existing droplet is the weakest fit: it is not part of this project.

## 5. Model routing

| Tier | Kind of work | Default model, price per million tokens (input / output) | Notes |
|---|---|---|---|
| 0 | Anything with a known answer: HTTP and TLS checks, registry lookups, API reads, metric pulls, rule evaluation, de-duplication, templated alerts | None | Direct API, script or SQL. No tokens |
| 1 | Classification, extraction, tagging, short summaries of structured input, "is this failure new or known", draft titles | `claude-haiku-5-5`: $0.10 / $0.50 for prompts up to 100,000 tokens; $0.50 / $2.50 above that; batch half price | Output must pass a schema check |
| 2 | Drafting reports and client summaries, multi-source comparison, diagnosing a failure from evidence, checking Tier 1 output | `claude-sonnet-5-5`: $2 / $10 | Cache hits $0.10 |
| 3 | Strategy, implementation, troubleshooting, project management, advanced QA | Viktor (his model and per-run cost are not known to this repository). If the engine itself must make a frontier call: `claude-opus-5-5` $4 / $20; `Claude Fable 5.2` $8 / $40 is the dearer option | Reached through a ClickUp task, not a direct call, unless an admin turns on direct calls |
| 4 | Publishing, spend, DNS, public replies, budget raises, anything irreversible | A person | `approval_records`, bound to the payload |

Source: https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-10. Claude 4.7 and later models use a newer tokenizer that makes about 30% more tokens for the same text, so token estimates below are rough until measured. I did not price non-Anthropic low-cost models (for example open-weight models through OpenRouter) and OpenRouter's own fee is not verified. The existing code still names Sonnet 4.6 ($3 / $15 on the same page).

**Escalation rule.**
1. A job starts at the tier its routine declares. Most start at 0.
2. Escalate one tier when: the output fails its schema check twice; the model reports low confidence on a field the routine marks required; the input is larger than the tier's cap; a Tier 0 rule returns "needs judgement" (for example a new failure that survived the re-check).
3. Escalate straight to Tier 3 when: the work needs a change to a client's live system, the failure class has never been seen, or two tiers disagree.
4. Escalate to Tier 4 whenever the next step is in an approval scope, or the budget needs raising.
5. Never escalate in a loop. Each escalation is one row in `engine_job_events`; a job may climb at most twice before it parks for a person.
6. The cheap tier checks first, but a cheaper model never overrules a higher one.

**Recorded per run:** `tier`, `provider`, `model` and its exact version string, prompt version, input and output tokens, cached tokens, the rate-card row used, cost, the reason for each escalation, and the verifier's model. All are columns in `engine_usage` and `engine_job_events`, so a result can be traced to the model that made it.

## 6. Cost estimates

**Measured.** Daily Client Site Check: about 255 Viktor credits a run, about 7,660 a month (range 156 to 502 a run, six observed runs). From `seed_routine_inventory.sql` and `MONITORING-ARCHITECTURE.md`. **A Viktor credit has no dollar value in this repository. The owner needs to supply it.** Savings are therefore in credits.

**Site check on the proposed engine (estimate).**

| Item | Arithmetic | Result |
|---|---|---|
| Runner time | 30 runs x 3 to 5 minutes = 90 to 150 minutes; at $0.006 a minute = $0.54 to $0.90 if none were free | $0 inside the included allowance (assumes a private repository on a plan with $12 or more of included usage; not verified) |
| Supabase calls | About 127 requests a run x 30 = 3,810 a month, against 2 million included invocations | About $0 |
| Tier 1 triage | 40 flagged-site events a month x (3,000 input x $0.10 + 500 output x $0.50) / 1,000,000 = 40 x $0.00055 | $0.022 |
| Tier 2 diagnosis | 8 events x (8,000 x $2 + 1,000 x $10) / 1,000,000 = 8 x $0.026 | $0.21 |
| Tier 3 (Viktor) on investigation days | 2 to 8 days x 300 to 400 credits (assumption from the monitoring architecture) | 600 to 3,200 credits a month |
| Result | Credits | 600 to 3,200 |

The monitoring architecture gives 600 to 2,400 credits for its step 3 (2 to 6 agent runs a month). Using that range: saving is 7,660 - 2,400 = 5,260 to 7,660 - 600 = 7,060 credits a month, 69% to 92% lower. Using the wider 600 to 3,200 range: 4,460 to 7,060, or 58% to 92%. The size of the investigation-day count is the main unknown. Measure it for two weeks before relying on it (as the architecture says).

Not included: build effort, and that a script-only Viktor run (step 2 in the architecture) was never measured.

**Other routines, by how deterministic they are.** The inventory marks `uses_llm` unknown for all but one routine, and no per-run cost beyond the site check was measured. Descriptions were used to group them. Run counts are monthly (30-day month; weekly = 4.3; weekdays = 22).

| Group | Routines (count) | Runs a month | Viktor credits today | On the engine (estimate) |
|---|---|---|---|---|
| A. Described as deterministic feeds (Tier 0 candidates) | Client A daily metrics, hourly submissions, weekly pages; Client D work log sync; Client E daily funnel; Client F and G hourly trackers; Client B weekly Business Profile; Client C comment watch (9) | Daily x 3 = 90; hourly x 3 = 2,160; weekly x 2 = 9; Client C every 15 minutes when its condition is met (up to 2,880; actual not known). About 2,260 plus Client C | Unknown. Illustration only, not measured: at 10 credits a run, 2,260 x 10 = 22,600 credits a month, about three times the site check | Edge Function jobs, about 2,300 invocations a month against 2 million included: $0 extra. Needs the engine to hold its own credentials to the sources Viktor connects today |
| B. Collect with a script, then summarize or judge (Tier 0 plus Tier 1 or 2) | Client A weekly KPI draft; Client E daily paid social; client ads check; SEO Watch; PM end of day; weekly client health pass; review mining (7) | About 4.3 + 30 + 30 + 4.3 + 22 + 4.3 + 1 = 96 | Unknown | Model per run at 15,000 input and 2,000 output tokens: Haiku 5.5 = (15,000 x 0.10 + 2,000 x 0.50) / 1,000,000 = $0.0025; Sonnet 5.5 = (15,000 x 2 + 2,000 x 10) / 1,000,000 = $0.05. For 96 runs: $0.24 to $4.80 a month. Client-facing drafts should use Sonnet |
| C. Judgement or open research (stay Tier 3) | Client E media buyer; Viktor heartbeat; workflow discovery (3) | 13 + 60 + 9 = 82 | Unknown | No saving. Engine adds cost tracking only, plus a budget cap |
| Paused | Bing weekly, Bing monthly, PM morning (3) | 0 | 0 | Stay paused |
| Already on Supabase | Lighthouse, Windsor, task QA reaper, trial expiry (4) | n/a | Not Viktor | Candidates to register in the ledger for visibility; no change |

The point of the table is where to measure first. Three hourly routines run about 2,160 times a month; if even one of them costs credits on every run, it dwarfs the site check. Ask Viktor for per-run credits on groups A and B before choosing the second routine to move.

**Engine infrastructure total (estimate):** $0 incremental for hosting inside existing plans; under about $5 a month for model calls (site check about $0.23, group B up to $4.80). If a Vercel Daemon is later used: about $7.74 a month for one 1 GiB instance (estimate, see section 4).

## 7. First candidate: Daily Client Site Check

Do not migrate or duplicate it yet. Everything below is analysis and a plan to approve.

**What it does today.** At 7:30 AM Eastern every day, Viktor's routine reads whatever is published in the connected Duda account (42 sites on 2026-12-10, no client or entitlement filter), checks reachability on four entry points, HTTPS redirects, certificate expiry and domain registration expiry with a Python script, then the agent starts the script, reads output, re-checks candidates and writes a private Slack message to Garrett. Results stay in local JSON files. Alerts at 5 days (certificate) and 7 days (domain) are Viktor's and Garrett's policy and stay unchanged.

**Already deterministic:** the four-entry-point probes, HTTPS redirect check, certificate expiry read, domain expiry lookup, the pass, warn, fail and unknown classification (the health evaluator in SpearlanceOS), the second-pass re-check (it is a second probe, which a script can do from another network), the "run valid or not" decision (the reporter already has a mass-network-block rule), reporting to `record_health_check` and `report_routine_run`, and the Slack alert text for known cases, which is a template.

**Still needs a model, and only sometimes:** deciding why a new failure happened when the evidence is ambiguous (for example an off-domain redirect that answers 200, or a block by the site's own firewall); writing the investigation summary for a failure that survived the re-check; deciding whether a ClickUp task is worth opening when the rules do not say. On a clean day nothing needs a model.

**What must be true before it moves.**
1. The collector's code is copied into this repository so the same script runs on the new runner (open question 4 in the architecture).
2. The real collector JSON is seen. The reporter was written against guessed field names for the four entry points; if the real names do not contain `http`, `https`, `www`, `apex`, `bare` or `root`, no entry points are sent (`NOTES-site-check-reporter.md`, assumption 1).
3. The collector writes a machine-readable run-valid flag and the second-pass results (open question 2).
4. The registrable-domain bug is fixed: the collector takes the last two labels of a host, which is wrong for names such as `example.co.uk`, and domain expiry dates are written through to `client_domains.expiry_date`. A deterministic job that runs unattended must not write a wrong date.
5. The 42-site mapping is decided: which sites belong to which client and which are entitled (step 2 of the migration plan; Garrett answers the dry-run mapping report).
6. The Fulfillment schema and functions are released to production with a separate approval, and the agent key location is settled (open question 3, and decision D11's open part).
7. Viktor has measured what a script-only run costs and confirmed whether it can run without dispatching the agent (open question 1).
8. The reporter's ambiguities are settled: the two meanings of `CONFLICT` for a repeated run, what counts as skipped, and `confirmed` as one flag (`NOTES-site-check-reporter.md`, "Still ambiguous").
9. The owner supplies the dollar value of a credit, so the saving can be stated in dollars.
10. How the Slack alert is sent without Viktor (a webhook credential) is decided; the inventory does not say.

**Open questions for Viktor, from the docs** (`MONITORING-ARCHITECTURE.md` section 9, plus the reporter notes): script-only or condition-gated runs and their cost; the machine-readable valid flag and second pass; where the agent key lives so no prompt or log holds it; whether the collector code can be copied into the repository; the real field names; whether his platform exposes credits per run; whether a ClickUp task or webhook can start him for an escalation.

**Parallel-run plan that neither migrates nor duplicates.** The architecture's rule is one runner per check and never two in parallel. This plan keeps it.
1. **Replay.** Take saved outputs of the existing collector from Viktor's own past runs (at least 7 days, including the December 8 investigation day) and feed them through the engine's job in Dev on synthetic clients. No website is probed; Viktor's routine is untouched. Compare the engine's classification and decisions with what Viktor concluded on those days. Exit: every difference explained.
2. **Dry-run schedule in Dev.** The dispatcher creates the site-check job daily in Dev, but the job reads a fixture file and sends nothing outside Dev.
3. **Decision.** If steps 1 and 2 pass and the preconditions above are met, ask for approval to cut over: the engine's runner takes the collection and Viktor's routine is switched off in the same change (architecture step 6). There is no period with two collectors.
4. **Rollback** is the architecture's: stop reporting and re-enable Viktor's routine.

## 8. Implementation plan

Everything in Dev first. Production needs a separate approval for each step. Effort is rough, in focused working days of building and testing, and is an estimate.

| Phase | Scope | Needs from the owner | Effort | Exit test |
|---|---|---|---|---|
| 0. Answers | Credit dollar value; Viktor's answers (section 7); which source connections can be reproduced with engine-held credentials; GitHub plan and repository visibility; Supabase plan | Answers, one decision on tier-3 hand-off | 0 build; 1 to 2 weeks elapsed | The list in section 9 has an owner for every item |
| 1. Ledger, rate card, switches | Tables `engine_rate_card`, `engine_usage`, `engine_budgets`, `engine_settings`, `engine_client_controls`; registry enforcement column; cost view; no execution | Approve the allocation rule for shared runs | 3 to 4 | A synthetic run with cost for two clients produces the right monthly rollup; global, routine and client switches each flip in a test; an unknown cost shows as unknown |
| 2. Queue, dispatcher, worker | `engine_jobs`, `engine_job_events`, claim and settle functions, dispatcher on `pg_cron` with Vault, Edge Function worker, retry classes, leases | Vault secrets created in Dev | 5 to 7 | Duplicate enqueue creates one job; a worker killed mid-job is recovered after the lease; a 429 waits `Retry-After`; a global stop prevents all claims; a budget stop parks a job |
| 3. Python runner | GitHub Actions workflow, `engine-runner` agent key, adapter claiming jobs, site-check job definition replaying saved outputs | One repository secret; saved collector outputs from Viktor | 3 to 4 | Replay of at least 7 real days matches Viktor's findings; run reported once, stable `run_id` |
| 4. Model router, escalation, QA | Tier 1 and 2 calls with usage capture, schema checks, escalation to a ClickUp task via the outbox, verifier request | A model provider key; the tier-3 hand-off decision | 5 to 6 | A synthetic anomaly climbs tiers and ends as one ClickUp task in the Dev list; the verifier is a different actor and model; a spent budget parks the job |
| 5. Admin screen | Per client and service cost, kill switches, dead and parked jobs, manual actions with audit | UI review | 4 to 5 | An admin can stop one client and see the effect; every action is in the audit log |
| 6. Production and first cutover | Promote schema and functions; site check cutover (section 7); then move group A routines one at a time, each with its own approval | Production approval per step | 2 to 3 for the first; 1 to 2 each after | The site check runs for two weeks on the engine; credits fall as estimated; no second collector exists |

Total build in Dev, phases 1 to 5: about 20 to 26 working days. Phase 1 has value alone: it gives cost visibility and enforceable switches even if nothing else is built.

## 9. Risks and open questions

| Item | Who can answer |
|---|---|
| What is a Viktor credit worth in dollars? | Owner |
| What does a script-only Viktor run cost, and can a routine run a script without the agent? | Viktor |
| What does each of the other 18 active Viktor routines cost per run, and which use a model at all? | Viktor |
| Can the engine hold credentials for Duda, Search Console, Google Ads, GoHighLevel, ClickUp and Slack, or must those stay in Viktor's managed connections? If they must stay, group A cannot leave Viktor | Owner and Viktor |
| Can a ClickUp task or a webhook start Viktor for an escalation? | Viktor |
| Does Viktor's platform report credits per run through an API (needed for per-client cost)? | Viktor |
| GitHub plan, repository visibility, and whether late schedules are acceptable for the daily check | Owner |
| Supabase plan (assumed Pro), and whether Supabase Queues (`pgmq`) is enabled and worth using instead of an owned table | Owner; Supabase dashboard |
| Time zone of the `pg_cron` clock on Dev (production is GMT; Dev was not verified) | Checked in Phase 2 |
| Vault secrets on production (project memory says needed at promotion; not re-checked) | Checked in Phase 2 |
| Agent keys last 1 to 365 days; a lapsed key stops the runner silently | Alert on key expiry (design item) |
| The 120 requests a minute limit shared by all agents; the hourly trio plus site check could contend | Batch operations or separate agent accounts per runner |
| Shared runs split across clients by an allocation rule, not measured. Owner must accept the rule | Owner |
| Duplicate writers: the engine must not write what Viktor's routines already write (rule in the monitoring architecture, section 8) | Enforced in registry |
| A model call can leak client data into a prompt; scope inputs per client and log only references | Design item |
| Hourly jobs on GitHub Actions would exceed the free minutes; do not place them there | Section 4 |
| Vercel Daemons are beta; limits and rates may change; daemon-specific prices not verified | Re-check before adopting |
| Low-cost non-Anthropic models and OpenRouter fees were not priced | Optional follow-up |
| Is a thin engine worth it for one routine? Not by itself: the site-check saving does not need it | Owner; decide after Phase 1 shows the cost picture |
