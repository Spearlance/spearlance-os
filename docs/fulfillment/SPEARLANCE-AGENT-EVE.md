# Spearlance agent on Vercel eve: research and proof of concept

Prepared 2026-12-11 for Garrett. Dev only. Nothing was deployed, no production system was touched, no Viktor routine was changed, no model provider was called and no money was spent. What was changed is listed in section 11.

How to read the evidence labels:

- **Verified**: read in the vendor's own docs or source today, or run here. Source linked.
- **Tested**: run in this repo against the Dev project. Results in `evidence/2026-12-11-eve-poc/`.
- **Not tested**: read but not run. Treat as the vendor's claim.

eve facts come from the `vercel/eve` repository at v1.11.0 and the docs bundled in the npm package. Prices and terms were read on 2026-12-11.

## 1. Executive recommendation

**Build it, in stages, on eve, with API billing. Do not plan around subscriptions for the hosted agent.**

1. **eve fits.** It natively has what the brief asks for: durable sessions, Slack threads as sessions, subagents with their own tools and models, skills loaded on demand, MCP connections with a bearer key, schedules and human approvals. It is open source (Apache-2.0) and runs outside Vercel.
2. **It connects to what we built.** A local eve server read a synthetic client through the Dev Fulfillment MCP server with a restricted agent key, was refused another client, delegated to a subagent and kept its conversation across a process restart: 15 of 15 checks (section 11). No Fulfillment code changed.
3. **Subscriptions cannot power it.** Anthropic, OpenAI and Google each prohibit routing a hosted app's or bot's requests through a subscription login (section 3). The hosted agent must use an API key. At the volumes assumed in section 10 that is roughly $25 to $125 a month in model cost.
4. **eve does not hand work to Claude Code or Codex.** That is a separate experimental package. It is not needed for this build.
5. **eve's own storage must not be the memory.** Sessions expire, and on self-hosted storage they cannot resume after an eve upgrade. Conversation history, feedback and cost have to be written to Supabase through the Fulfillment API. That needs three small additions, which need your approval (section 9).
6. **What is not proven yet:** anything that needs a real model (writing quality, skill use, a real fulfillment write) and Slack. Both wait on decisions in section 14.

## 2. eve: verified capabilities and limits

| Capability | Status | What it means for us |
|---|---|---|
| Persistent sessions, resumption | Supported. One session ID per conversation; survives restarts and redeploys. **Tested** across a restart | Idle sessions end after 30 days by default (configurable). Caller cannot choose the session ID |
| Sessions after an eve upgrade | **Limit.** On the local and Postgres stores, existing sessions cannot resume after a version upgrade (Postgres with deployment routing excepted) | "Come back in a month" cannot rest on eve sessions. We need our own conversation record |
| Long-term memory | Supported as "memory slots": recall before each turn, capture after, tools for the model. Built-in file memory is one small document per scope | Good contract, thin built-in store |
| Custom memory provider | Supported, documented interface (`defineMemoryProvider`). **Tested** to build; recall not exercised | No Postgres or Supabase provider ships. We write one |
| Supabase/Postgres for session state | **Experimental** (`experimental.workflow.world`, `@workflow/world-postgres`). Stores inputs, outputs and streams unencrypted. Not tested against Supabase | Do not depend on it yet |
| Subagents | Supported. A subagent inherits nothing from the parent: its own instructions, tools, connections, skills, model. **Tested** | Strong isolation. Shared skills must be given to each subagent |
| Skills, progressive disclosure | Supported. Agent Skills format (`SKILL.md`); only name and description are in the prompt until the model loads one | Our Drive skills import unchanged |
| Skills from a remote source at runtime | Possible through dynamic skills; no first-class remote loader. An experimental user-authored skills extension exists | We should not use runtime loading (section 7) |
| MCP client | Supported: Streamable HTTP, bearer token from env, per-connection tool allow list, per-tool approval. **Tested** against Dev | Direct fit with `fulfillment-mcp` |
| Slack | Supported: `eve add channel/slack`, bot token and signing secret, one thread is one session, approvals as buttons | Not tested here (no Slack app yet) |
| Schedules, events | Supported: cron files, webhooks through channels. Schedules cannot ask a person anything | Fine for a daily update. Not for deterministic collection (section 8) |
| Durable execution | Supported: resumes from the last completed step. External effects are not exactly-once | Our idempotency keys already cover this |
| Model routing | Supported per agent and subagent. AI Gateway is optional; a direct Anthropic or OpenAI key works | Model per role is one line |
| Approvals | Supported, but **off by default**: a tool with no approval policy runs without asking | Every sensitive tool must be gated explicitly |
| Self-hosting | Supported: plain Node server (`eve build`, `eve start`). **Tested** | Vercel is not required |
| Token usage | Emitted per model call as `usage.recorded` events. **Tested** (event shape only) | Feeds the cost ledger |
| Claude Code / Codex delegation | **Absent in eve.** Separate package `durable-harness` (0.0.x, experimental) runs them only inside a Vercel Sandbox, billed through AI Gateway | Not a path to subscription billing |

Maturity: first released June 2026, 257 releases, 341 open issues, semver with stable APIs outside `experimental`. It is young and moving fast. Pin the version.

Two things found by running it here:

- `eve build` fails inside this OneDrive-synced folder (`EPERM` on its final rename). It builds normally outside OneDrive.
- A subagent runs as a background task. Its result arrives in the parent's session afterwards, not in the same reply.

Sources: [repo](https://github.com/vercel/eve), [sessions and durability](https://github.com/vercel/eve/blob/main/docs/concepts/execution-model-and-durability.mdx), [storage worlds](https://github.com/vercel/eve/blob/main/docs/guides/deployment/workflow-worlds.md), [memory](https://github.com/vercel/eve/blob/main/docs/memory/index.mdx), [custom provider](https://github.com/vercel/eve/blob/main/docs/memory/custom-provider.md), [subagents](https://github.com/vercel/eve/blob/main/docs/subagents/index.mdx), [skills](https://github.com/vercel/eve/blob/main/docs/skills.mdx), [MCP](https://github.com/vercel/eve/blob/main/docs/connections/mcp.mdx), [Slack](https://github.com/vercel/eve/blob/main/docs/channels/slack/index.mdx), [schedules](https://github.com/vercel/eve/blob/main/docs/schedules.mdx), [approvals](https://github.com/vercel/eve/blob/main/docs/human-in-the-loop.md), [models](https://github.com/vercel/eve/blob/main/docs/agent-config.md), [self-hosting](https://github.com/vercel/eve/blob/main/docs/guides/deployment/self-hosting/index.md), [security model](https://github.com/vercel/eve/blob/main/docs/concepts/security-model.md), [harnesses](https://ai-sdk.dev/providers/ai-sdk-harnesses), [durable-harness](https://vercel.com/blog/making-every-harness-durable).

## 3. Subscription compatibility

The governing rule, quoted from Anthropic and checked verbatim today: "Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users." The same page: "Developers building products or services that interact with Claude's capabilities, including those using the Agent SDK, should use API key authentication." ([source](https://code.claude.com/docs/en/legal-and-compliance)). OpenAI: "App-server authentication has never been permitted for commercial or hosted services." ([source](https://learn.chatgpt.com/docs/app-server)).

| Option | Headless officially supported | Auth | Unattended | Can back our hosted Slack agent | Billing | Can eve delegate to it |
|---|---|---|---|---|---|---|
| Claude Code on Pro/Max/Ultra | Yes (`claude -p`, Agent SDK) | Login, or one-year token from `claude setup-token` | Documented for one person's own jobs; limits assume "ordinary, individual usage" | **No, prohibited** | Subscription. A stray `ANTHROPIC_API_KEY` silently switches `-p` runs to API billing | No native path |
| Claude Team / Enterprise seats | Yes | Same | Same; token is tied to one person | **No** (credential sharing and intermediation barred) | Seat, plus monthly API credits (below) | No |
| Codex on ChatGPT Plus/Pro/Business | Yes (`codex exec`, SDK) | ChatGPT sign-in or API key | "Trusted private automation" only; API key is "the recommended option for most CI/CD jobs" | **No, prohibited** | Plan credits, or API rates with a key | No. eve's `chatgpt()` model works in local dev only and "can't run in a deployment" |
| GitHub Copilot | Yes (CLI, SDK) | Token, per-user OAuth, or org app token | Yes | Per-user OAuth or an org app token is the sanctioned route; a shared login is not | AI credits, then per-credit overage | Listed as an AI SDK harness; experimental, not tested |
| Google AI Pro/Ultra (Antigravity CLI, Jules) | Yes | Cached interactive login | Headless permitted | **No**: entitlements may not be used inside third-party software or pooled | Plan quota | Not stated |
| Cursor (now Grok Build) | Yes | Keys, service accounts | Yes | Not stated; terms not read | Plan pool; third-party models at API rates | Listed as a harness; not tested |
| Vercel AI Gateway | n/a (it is an API) | Key or OIDC | Yes | Yes | Provider list price, "no markup and no platform fee on tokens" | Native |
| Vercel Token Pass | n/a | Gateway key | Yes | Yes, for six open-weight models only | $30 a month for $150 of credit, Pro teams, Early Access | Native |
| Anthropic / OpenAI / Google API keys | Yes | Key | Yes | **Yes, the sanctioned route** | Per token | Native |

Credential expiry: Claude `setup-token` lasts one year; a Claude login ends on a fixed date and use does not extend it; Codex refreshes about every 8 days; our own `slos_` agent keys last 1 to 365 days.

**The legitimate way to use what we already pay for:** Claude Max, Ultra and Team plans include monthly API credits ($100 Max, $200 Ultra, $20 or $100 per Team seat, pool capped at $500). They pay for API and Agent SDK use through an API key from the linked Console organization, and they expire monthly ([source](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans)). The Claude account signed in on this machine is an Ultra account, so $200 a month of API credit may already be available. That would cover the estimate in section 10. Needs confirming in the Console.

Not read, so not relied on: GitHub's Generative AI Services Terms, the Grok terms, Gemini CLI auth docs. No subscription login was tested, and no workaround was attempted.

## 4. Hosting recommendation

| Option | For | Against | Verdict |
|---|---|---|---|
| **Vercel-hosted eve, direct provider key** | Managed durable sessions, no experimental storage. Preview deployments exist, which fits Preview = Dev. Same vendor account we already operate | Session state sits in Vercel. Usage-priced (Workflow $0.02 per 1,000 events). This repo's auto-deploy is unreliable | **Recommended** for the hosted agent |
| Vercel-hosted eve with AI Gateway | No token markup; per-request reporting | One more hop; add-on fees exist | Optional. Decide when cost reporting is built |
| Self-hosted eve on DigitalOcean | Flat cost ($6 to $12 a month). Full control | Local store is single-process; sessions cannot resume after an eve upgrade; Postgres store is experimental; patching and uptime are ours | Fallback. Viable, more work |
| Vercel eve plus separately hosted workers | Keeps deterministic work off the agent | Already our plan: Supabase cron and GitHub Actions per `EXECUTION-ENGINE.md` | **Recommended** as the split, not as a new host |
| Durable Claude Code / Codex harnesses | Coding-agent behaviour | Experimental (0.0.x), Vercel Sandbox only, API-billed, built for code not fulfillment | Not now |
| Hybrid: API models, scripts, plus one person's own subscription seat | Cheapest correct mix | Subscription lane is personal use only, cannot be the bot | **Recommended**: API for the agent, scripts for collection, subscription seats for people's own interactive work |

Vercel is recommended because preview deployments give a real Dev environment and the durable session store is the supported one, not because eve is a Vercel product. Because our memory lives in Supabase (section 6), moving to self-hosting later loses nothing but in-flight sessions.

## 5. Proposed agent architecture

```
Slack thread ──► eve orchestrator (one session per thread)
                  │  reads: Fulfillment MCP (read-only key)
                  │  recalls: conversation history, approved feedback (Supabase, via API)
                  ├─► content subagent ── maker key ── writes draft records
                  ├─► seo / aeo / authority / reporting subagents (own keys, own skills)
                  └─► qa subagent ── verifier key, different model ── records QA result
Supabase cron / GitHub Actions ──► deterministic collectors ──► Fulfillment API
ClickUp ◄── fulfillment_outbox (existing) ◄── create_client_task
```

| Role | Form | Why |
|---|---|---|
| Primary agent | eve root agent | Slack, memory, delegation |
| Content, SEO, AEO, Business Authority, Reporting | Native eve subagents, each with its own Fulfillment agent account, tool allow list, skills and model | Isolation is native; tools are scoped per subagent |
| QA | Native subagent with a **different agent account and a different model** | The Fulfillment API already refuses a QA result from the account that did the work. Separate accounts make that rule bind here too |
| Website | Subagent for investigation and QA; Duda edits stay behind existing approval scopes | Publishing is a person's decision |
| Operations | Mostly the orchestrator plus existing tools (`create_client_task`, `get_client_tasks`, `list_routines`) | A separate subagent adds little until volume grows |

Not eight deployed applications: one eve project. Start with three roles (orchestrator, content, QA), which is what the proof of concept has. Each role is a Fulfillment agent account, so permissions, client assignments, rate limits (120 requests a minute each) and revocation all use what exists.

## 6. Persistent memory recommendation

Principle: **eve holds a working copy; Supabase holds the record; the Fulfillment API is the only door.** No agent gets a database connection.

| Memory | Where it lives | Status |
|---|---|---|
| Client facts (services, areas, pages, questions, keywords, authority, experts) | Existing fulfillment tables, read through existing tools | Exists. Read live every time, never copied into agent memory |
| Client voice, locations, business model, preferences | `client_brand_voice`, `brand_guides`, `blog_ai_preferences`, `client_locations`, `client_business_model` | Exists, but **agents cannot read them** and `get_client_context` does not return them. Gap G1 |
| Client history search | `client_knowledge_embeddings` (pgvector, 9 source tables already embedded) | Exists, but admin and FMM only. Gap G2 |
| Execution memory | `execution_receipts`, `fulfillment_qa_requests`, `approval_records`, `automation_routine_runs`, `fulfillment_task_comments`, audit log | Exists. Reuse as is |
| Agency memory (processes, Doctrine, methodology) | Drive skills, synced into the agent as skills | Exists. Sync to build (section 7) |
| Conversation memory (messages, tool-call references, Slack thread link) | Nothing suitable. `chat_conversations` is tied to app user profiles and auto-deletes after 30 days | **Gap G3** |
| Feedback memory (corrections, approved examples, reasons) | Nothing | **Gap G4** |
| Verified Expert knowledge | `list_expert_knowledge`, `propose_knowledge_items` on Dev | Exists on Dev. A working precedent for "propose, then a person approves" |

How retrieval works: the memory provider recalls a small, relevant set per turn (approved feedback for the client in question, plus a search of that conversation's history), and the agent pulls more through tools when it needs it. It never loads all history. Client isolation is enforced by the API using the agent's key and client assignments, the same check that refused the cross-client read in the test.

eve's native persistence cannot use Supabase directly for memory. An adapter is needed: a custom memory provider (about 100 lines; a file-backed stand-in is in the proof of concept) that calls new Fulfillment API operations.

## 7. Skills and training

- **Drive stays the governing source.** A sync step exports each approved Drive skill to `SKILL.md` in the agent project, recording the Drive file ID, modified time and content hash. It runs when a person asks, and the result is a git diff a person reviews. That review is the approval gate.
- **Only skills marked `approved_for_execution: true` in `skills-manifest.json` are shipped.** Draft candidates are not in the build, so the agent cannot load them.
- **No runtime skill loading and no self-modification.** eve's dynamic skills and custom-skills extension are deliberately not used. The agent cannot rewrite a skill. Feedback goes to the feedback store, proposed by the agent and approved by a person; promoting feedback into a skill is a person editing Drive.
- **Per-subagent skills.** Because subagents inherit nothing, each role gets only the skills for its work.

**Manifest reconciliation (done today, in `skills-manifest.json`):**

- Tool lists now match the live Dev MCP server: 92 tools (the manifest listed about 25).
- `verified-expert-entity-authority` (new in Drive 2026-12-10) added to the authority module as **not approved**.
- Six skills edited in Drive after the manifest date are flagged for re-review. `seo-aeo-execution-protocol` gained sections 11 to 13 without a version change.
- No approval flag was changed. Ten skills were approved before and the same ten after.
- Still unresolved: three copies of the SEO Doctrine, and none is in the Drive Skills folder. Three Drive skills are not in the manifest (`seo-case-study`, `spearlance-client-deck`, `spearlanceos-launchpad`).

## 8. Intelligent work versus deterministic automation

`EXECUTION-ENGINE.md` stands, with one change.

| Keep | Change |
|---|---|
| Phase 1: cost ledger, rate card, budgets, three kill switches | The ledger also records agent sessions (role, client, model, tokens) from eve's usage events |
| Phases 2 and 3: job queue, dispatcher on `pg_cron`, Edge Function and GitHub Actions runners for deterministic collection | None. Rankings, backlinks, SSL, uptime, analytics, normalizing and de-duplicating never touch eve |
| Tier 0 (scripts) and Tier 4 (a person, `approval_records`) | None |
| Tiers 1 to 3 as single model calls from Edge Functions, with Viktor as Tier 3 | **Intelligent work runs as an eve session**, with memory, skills and tools. A queued job of kind "agent" starts a session; results come back through the Fulfillment API. Tier 3 moves from Viktor to the eve agent one routine at a time |

eve schedules are for the agent's own prompts (the daily operations update). They are not a second scheduler for collectors: one trigger owner per routine, registered in `automation_routines`.

## 9. Reuse inventory and gaps

**Reused unchanged:** Fulfillment API and MCP server (92 tools), agent accounts, keys, client assignments and rate limits, module entitlements, `execution_receipts`, QA requests with maker/verifier separation, `approval_records`, the ClickUp outbox, `automation_routines` and run history, `ai_visibility_runs` cost fields, the audit log, `client_knowledge_embeddings`, and `tools/site-check-reporter` as the pattern for an out-of-app client.

**Required integrations:** Slack app (bot token, signing secret); a model provider key; three or more Fulfillment agent accounts; Drive read access for the skill sync.

**Gaps. Each needs your approval before anything is built:**

| # | Gap | Smallest fix |
|---|---|---|
| G1 | Agents cannot read brand voice, locations, preferences | Extend `get_client_context` (or add one read operation). No new table |
| G2 | Agents cannot search client history | One read operation over `client_knowledge_embeddings`, scoped by the agent's client assignments. No new table |
| G3 | No agent conversation store | **New tables**: conversations (Slack thread, eve session, client, participants) and messages (with tool-call references). Plus read and write operations |
| G4 | No feedback store | **New table**: feedback with client (nullable), kind, text, reason, state (proposed, approved, rejected), approver. Agents propose; only people approve |
| G5 | No token or cost ledger. Existing model calls in `aiClient.ts` discard usage | Already proposed as `engine_usage` and `engine_rate_card` in `EXECUTION-ENGINE.md`. Build that, do not design a second one |
| G6 | Agent accounts and keys are created only by SQL | Admin screen or operation; not urgent |
| G7 | `get_service_workflow` (planned in the audit) was never built | Superseded by eve skills. Drop it |

## 10. Estimated operating cost

Assumptions, all adjustable: Sonnet 5.5 at $2 / $10 per million tokens with cached input at $0.10; Opus 5.5 at $4 / $20 with cached input assumed at $0.40 (not verified); 22 working days; newer Claude tokenizers produce about 30% more tokens than older estimates.

| Work | Volume a month | Arithmetic per unit | Monthly |
|---|---|---|---|
| Slack turns with the orchestrator | 440 (20 a day) | 25k cached x $0.10 + 5k new x $2 + 1k out x $10, per million = $0.0225 | $9.90 |
| Blog or email draft (content, Sonnet) | 40 | 80k cached + 40k new + 5k out = $0.138 | $5.52 |
| Independent QA of each draft (Opus) | 40 | 20k cached + 40k new + 2k out = $0.208 | $8.32 |
| Daily operations update | 22 | about $0.05 | $1.10 |
| **Model total** | | | **about $25** |
| With five times the volume or token use | | | about $125 |
| Vercel Workflow events | about 20,000 | $0.02 per 1,000 | $0.40 |
| Vercel functions, or a $6 to $12 droplet | | | $0 to $12 |

These are estimates, not measurements. Nothing has been run with a real model. Viktor's cost cannot be compared in dollars because the dollar value of a Viktor credit is still unknown (open since `EXECUTION-ENGINE.md`). External API costs (DataForSEO and others) are unchanged by this project and stay behind their existing approvals.

## 11. Proof of concept and test results

**Built** in `tools/spearlance-agent/` (an eve project): orchestrator, `content` and `qa` subagents; a Dev-only Fulfillment MCP connection per role with its own key and tool allow list; two existing skills (SEO Doctrine from the repo, `verified-answer-content-plan`); an approval-gated feedback memory provider backed by a local file; bearer-protected HTTP access; a scripted model mode that needs no provider.

**Changed in Dev:** three 14-day agent keys issued for existing synthetic accounts (`zz-claude` twice, `zz-viktor` once), labelled `eve-poc`. One further key was issued and revoked immediately. Keys are in a gitignored `.env.local`. No schema change, no deploy, no records written.

**Changed in the repo (uncommitted):** this report, `tools/spearlance-agent/`, `evidence/2026-12-11-eve-poc/`, and the reconciled `skills-manifest.json`.

| # | Requirement | Result |
|---|---|---|
| 1 | Functioning eve agent | **Tested** with the scripted model: builds, serves, completes turns. Not run with a real model |
| 2 | Slack or another test interface | HTTP interface **tested**. Slack **not done**: needs a Slack app |
| 3 | Dev Fulfillment MCP with a restricted key | **Tested** |
| 4 | Retrieval of client context | **Tested**: synthetic client and its modules returned through eve |
| 5 | Loading and applying our skills | Skills packaged and accepted by the build. Loading and applying **not tested** (needs a model) |
| 6 | Delegation to a subagent | **Tested**: task started, result returned to the parent session |
| 7 | History across sessions and a restart | Restart **tested**: same session continued with history intact after the process was killed. Memory across separate sessions **not tested** |
| 8 | Retrieval of approved feedback | Built. **Not tested** |
| 9 | High-quality blog or email draft | **Not run** (needs a model) |
| 10 | Test fulfillment record written and read back | **Not run** through the agent. The maker key and allow list are in place |
| 11 | Execution logging and measurable usage | Usage events **tested** for shape; the numbers are the script's estimates, not real tokens |
| 12 | Unauthorized and cross-client handling | **Tested**: no credential 401, wrong credential 401, unassigned client refused with nothing returned. Tool allow lists not separately probed |

15 of 15 scripted checks passed (`evidence/2026-12-11-eve-poc/plumbing-results.json`). **By the brief's own standard this is not yet a successful proof of concept.** It proves the wiring. Items 5, 8, 9 and 10, and the quality comparison against Claude Code and Codex, need a real model and are the next step.

## 12. Security considerations

- **Approvals are off by default in eve.** Any tool without a policy runs unasked. Every write-capable tool needs an explicit policy, and the Fulfillment API's own approval records stay the real gate for publish, spend, DNS and public replies.
- **Delegation is not a permission boundary.** Permissions come from each subagent's own agent key and allow list, not from which agent asked.
- **Least privilege by construction:** the orchestrator's key is used read-only; only the maker can record work; only the verifier can record QA.
- **No service-role key and no database connection** anywhere in the agent. Keys are read from the environment at connect time and never enter the model's context or session state.
- **Prompt injection:** client websites, reviews and forum threads are untrusted input. Recalled memory enters as user content, never as system instructions. The feedback store is approval-gated so injected text cannot become standing guidance.
- **Session data at rest** sits in the session store (Vercel, or unencrypted in Postgres if self-hosted). Keep client data in transcripts to what the task needs.
- **The proof of concept's file-backed feedback store is not client-isolated** and must not hold real client data. The real store is isolated by the API.
- **Rate limits:** each agent account is limited to 120 requests a minute; a runaway loop hits that wall and a revoked key stops on the next request.
- **Open item inherited:** security finding S5 (secrets in plain columns) is unrelated to this build but should not be built upon.

## 13. Phased roadmap

| Phase | Scope | Needs from you | Exit test |
|---|---|---|---|
| A. Finish the proof of concept | Real model on the synthetic client: skill loading, feedback recall, a blog draft with independent QA, one record written and read back, measured tokens. Slack test channel | A model credential; a Slack app | Items 2, 5, 8, 9, 10 and 11 pass with real output you have read |
| B. Memory | G1 to G4 in Dev: context extension, knowledge search, conversation and feedback tables and operations; Supabase-backed memory provider | Approval of the three new tables | A question about a month-old synthetic conversation is answered from the record after a full redeploy; a second client's feedback never appears |
| C. Cost | Execution Engine Phase 1 (ledger, rate card, switches) with eve usage feeding it | Allocation rule; dollar value of a Viktor credit | Cost per session, client and activity visible; a budget stop parks a session |
| D. Roles and skills | Drive skill sync; SEO, AEO, Authority, Reporting subagents; one agent account per role | Rulings on the Doctrine copies and the flagged skills | Each role passes a synthetic task with independent QA |
| E. Hosted Dev | Deploy to a Vercel preview wired to Dev; daily operations update | Hosting decision | Runs unattended for two weeks in Dev |
| F. Production and Viktor hand-over | One routine at a time, each with its own approval, never two runners for one routine | Approval per step | Per `EXECUTION-ENGINE.md` section 7 |

## 14. Decisions needed from you

1. **Model credential for Phase A.** Options: an Anthropic API key (check whether the Ultra plan's $200 monthly API credit is available in the Console), or AI Gateway. Any real-model run is paid API use, so it needs your approval.
2. **Slack.** Create a Slack app and a private test channel, or approve finishing Phase A over the HTTP interface first.
3. **New tables** for conversations and feedback (G3, G4). Approve, change or reject.
4. **Hosting.** Vercel-hosted (recommended) or self-hosted.
5. **Where the agent lives.** It is in `tools/spearlance-agent/` now. It needs its own Vercel project either way. Stay in this repo (recommended while it depends on Fulfillment changes) or move to its own.
6. **Which SEO Doctrine copy governs**, and whether it moves into the Drive Skills folder.
7. **Re-review** the six skills edited since 2026-12-10 and the new Verified Expert skill.
8. **Dollar value of a Viktor credit**, so savings can be stated.
9. **Agent account naming.** The test used the synthetic `zz-claude` and `zz-viktor` accounts. Real roles need their own accounts.
