# SpearlanceOS Fulfillment: Phase 0 audit and proposed plan

**Date:** 2026-12-09, extended 2026-12-10 · **Branch:** `claude/adoring-fermi-qtfo7a` at `a876533` · **Status:** for Garrett's review. Nothing in this document authorizes Phase 1 code, a migration or any production action.

## 1. Verdict

The Fulfillment area can be added to SpearlanceOS without rebuilding anything that exists. Phase 1 needs four new tables, one feature flag, one sidebar group and one admin settings section. It changes no existing table, route or function.

Four things need a decision or a fix before or alongside that work:

1. **Seven existing tables are open across clients in Dev, including `website_pages`,** which the plan uses as the canonical page inventory. Production is probably the same but was not checked (section 5, risk R1).
2. **Dev does not match production.** The plan counts 155 public tables in production; Dev has 125. The repository's migrations also cannot rebuild Dev, because eight tables exist there with no migration (risk R2).
3. **ClickUp has two client structures,** and neither covers all 48 SpearlanceOS clients. The per-client mapping cannot be built until one is chosen (section 7, decision D6).
4. **The agents' governing documents say the opposite of the game plan** on where data lives: they name ClickUp as the record system and forbid a separate database (section 8, decision D10).

What was done: read the repository, read Dev catalog metadata, read the Master Field Registry and ClickUp. No writes anywhere. Production was not queried.

Companion files in this folder: `TASK-CONSUMERS.md`, `MIGRATIONS-PROPOSED.md`, `registry-mapping.csv`, `PHASE-CHECKLIST.md`, `CHANGELOG.md`, `GAMEPLAN.md`.

## 2. Environment and stack, as verified

| Item | Finding | Source |
|---|---|---|
| Frontend | React 18.3, Vite 5.4, TypeScript 5.8, React Router 6, TanStack Query 5, Tailwind 3.4, shadcn/ui | `.claude/stack.json`, `package.json` |
| Backend | Supabase: Postgres 17, Auth, RLS, 118 Edge Functions in the repo | `supabase/functions/` |
| Deploy | Vercel. No `.github/` directory, so no CI runs tests or lint | repo root |
| Dev database | `zlljsdaxsggkasvympku` responds; 125 public tables; 207 migrations applied, latest `20260910120000`; 5 clients, 4 user roles (test data) | Supabase connector, read-only |
| Production database | `chikljxwgiskyjsnjelf`. Not queried | — |
| Dev to Vercel Preview wiring | Stated in `.claude/CLAUDE.md`. **Not independently verified:** no `.env.local` in this checkout and no Vercel access | `.claude/CLAUDE.md` |
| Supabase CLI default | `supabase/config.toml` has `project_id = "chikljxwgiskyjsnjelf"`. **A CLI command run from this repo targets production by default** | `supabase/config.toml:1` |
| Generated types | `src/integrations/supabase/types.ts` matches Dev (hand-patched in recent commits). No npm script generates it | commit `06b2276` |
| Graph library | None. Only `recharts` | `package.json` |

### Test baseline (before any Fulfillment change)

| Check | Command | Result |
|---|---|---|
| Unit tests | `npx vitest run` | **Pass.** 34 files, 247 tests |
| Build | `npx vite build` | **Pass** |
| Lint | `npx eslint .` | **Fails already.** 863 errors, 96 warnings |
| Typecheck | `npx tsc --noEmit -p tsconfig.app.json` | **Fails already.** 36 errors (`strict` is off) |
| End to end | `npm run test:e2e` | Not run. Needs Dev credentials (`PLAYWRIGHT_TEST_EMAIL`) and writes seed rows to Dev, which Phase 0 forbids |

Lint and typecheck cannot be release gates as they stand. Proposed gate for Fulfillment work: no new lint or type errors in files the work touches, and the two counts above do not rise.

### Existing functionality to reuse

Nothing below is rebuilt or replaced. Brand guides, marketing profiles, business information, services, competitors, goals, reporting, Duda integrations, leads and form submissions stay as they are.

| Need | Reuse | Location |
|---|---|---|
| Selected client | Client switcher and context | `src/contexts/ClientContext.tsx` |
| Rollout switch | Global flags, live-updating, admin toggle screen | `src/contexts/FeatureFlagContext.tsx`, `src/components/admin/FeatureFlagManager.tsx` |
| Role in the UI | `useUserRole` | `src/hooks/useUserRole.ts` |
| Admin client settings | Edit client dialog (already holds the `website_unlocked` switch) | `src/components/admin/EditClientDialog.tsx` |
| UI components | shadcn/ui tables, dialogs, tabs, collapsible sidebar groups; `recharts` for charts | `src/components/ui/` |
| Access checks in SQL | `has_client_access`, `has_role`, `is_internal_staff` | Dev database; `20251011164405_*.sql` |
| Policy template | Four-policy client-scoped pattern | `supabase/migrations/20260910120000_client_locations.sql` |
| Admin audit and rate limiting | `admin_audit_logs`, `admin_rate_limits` | Used by the `admin-*` functions |
| Scheduling and outbound calls | `pg_cron` + `pg_net` + Vault secrets (`project_url`, `service_role_key`) | `windsor-sync-nightly`, `task_qa_dispatch` trigger |
| Per-client inbound webhook tokens | `client_webhook_tokens` | `duda-comments-webhook` |
| Shared-secret check | Constant-time `requireSecret` | `supabase/functions/_shared/reporting.ts` |
| User-token auth with client check | Chat assistant middleware | `supabase/functions/chat-assistant/middleware/auth.ts` |
| External reference on a record | `tasks.external_source`, `tasks.external_ref` pattern | `20260731000000_duda_comments_webhook.sql` |
| QA loop design | Ack, claim, verdict, supersede, reaper for stalled runs | `docs/task-qa-agent-integration.md`, `task-qa-agent` |
| Page inventory and crawl | `website_pages`, `crawl-website-page`, `page_audits` | Section 6 |
| Locations | `client_locations` with Google place and profile IDs | `src/components/clients/ClientLocationsCard.tsx` |
| Performance data | `windsor-sync`, `lighthouse-audit`, `cwv_metrics`, Clarity tables, the `reporting` schema | Existing functions |
| Client knowledge | `client_knowledge_embeddings`, `embed-knowledge` | Read-only reuse |
| Duda site link | `clients.site_id` | Website sidebar "Editor" link |
| SQL test location | `supabase/migrations/tests/*.test.sql` | Existing |
| Dev-only safety check | End-to-end seed refuses to run unless the URL is the Dev project | `e2e/seed.setup.ts` |

## 3. Navigation: current and target

There is no per-client profile page. `src/contexts/ClientContext.tsx` holds one selected client (saved in `localStorage`), and every page reads it. Admins see all clients; everyone else sees the clients in `profiles.associated_client_ids`.

### Current sidebar (`src/components/AppSidebar.tsx`)

| Group | Items | Conditions |
|---|---|---|
| Top level | Home, Launchpad, Tasks, My Tasks | Launchpad by flag; My Tasks staff only |
| Brand & Content | Avatar, Brand Guide, Mood Board, Assets, Social Media | Flags `brand_guide`, `mood_board`, `social_media` |
| Marketing & Growth | Profile, Services, Ideas, Tools, Flow, Reports, Reporting | Flag `marketing_flow`; web designers see Profile and Services |
| Website | Builds, Editor (Duda link), Form Submissions, Site Comments, Analytics, SEO, Blog Writer | Whole group needs `clients.website_unlocked`; flags `analytics`, `seo`, `blog_writer` |
| Communication | Meetings, Logs, Success Hub | Hidden for web designers; Logs and Success Hub admin and FMM |
| Help & Support | Knowledge Base, Support Tickets, Bug Reports, SOP Library, Support Docs | Mixed |
| Admin | Client Management, Designer Workload, Prompt Templates, Email Templates, User Activity, Bug Reports, Export Data | Admin only |

### Target (Phase 1 adds the highlighted rows only)

| Group | Items | Change |
|---|---|---|
| All groups above | Unchanged | None |
| **Fulfillment** (new, between Communication and Help & Support) | **Overview** `/fulfillment`, then one entry per active module: Website Management `/fulfillment/website`, SEO Workbook `/fulfillment/seo`, AEO Buyer Question Map `/fulfillment/aeo`, Business Authority Map `/fulfillment/authority`, AI Visibility `/fulfillment/ai-visibility`, Local SEO `/fulfillment/local-seo`, Google Ads `/fulfillment/google-ads`, and **Open ClickUp board** (external) | New. Shown when flag `fulfillment` is on, the user is admin or FMM, and the module is active for the selected client |
| Admin → Client Management → Edit client | **Fulfillment modules** section and **ClickUp mapping** fields | New section in `src/components/admin/EditClientDialog.tsx`, beside the existing Website section that holds `website_unlocked` |

Phase 1 module pages are shells: they show the module's state (not configured, no data, and so on) and nothing invented. Real screens arrive in Phases 2 and 4.

### Two facts that shape the build

- **There is no route guard.** `src/App.tsx` wraps every page in `MainLayout`, which checks only that a session exists. Role checks are copied into individual pages (`Admin.tsx:61-80` and others). Hiding a sidebar item protects nothing. Fulfillment needs one reusable guard component for `/fulfillment/*`, and the real boundary must be RLS.
- **Existing SEO pages stay.** `/seo`, `/analytics` and `/blog-writer` under Website are client-visible and keep working. The SEO Workbook is a separate staff screen. Whether they merge later is decision D8.

## 4. Entitlement model

### What exists

| Mechanism | What it is | Fit for per-client modules |
|---|---|---|
| `feature_flags` | Global key/boolean, admin-edited at `/admin` → Features, live-updated | Rollout visibility only. No client column |
| `clients.billing_plan_id` → `billing_plans` | Self-serve plan with price, `features[]`, seat limit | No. Tied to Stripe and pricing |
| `billing_plans.is_portal_only` | Set in seeds | **Never read** by any code |
| `clients.website_unlocked` | Boolean add-on, gates the Website sidebar group | The closest precedent: an admin-set, per-client switch |
| `services` | Services the client sells to its own customers | Not Spearlance's services |

Nothing existing records which Spearlance services a client has contracted. A new table is justified.

### Proposed (migrations 1.1 to 1.6 in `MIGRATIONS-PROPOSED.md`)

- `fulfillment_modules`: global list of module keys.
- `client_fulfillment_modules`: one row per client and module, with `state`, effective dates, readiness, approved cadence and approved account scopes.
- `client_clickup_mappings`: one row per client.
- `has_fulfillment_module(client_id, module_key)`: the single server-side check used by policies, APIs and workers.
- Feature flag `fulfillment`: hides the whole area until rollout.

**States:** `not_configured` → `configured` → `active` ⇄ `paused` → `ended`. Only `active` (inside its dates) shows the module and permits service-specific work. `configured` lets an admin prepare a module without starting collection or edits, which keeps configuration separate from activation. Disabling never deletes data.

**Read versus execute.** Shared records (pages, services, locations, reviews) are readable by staff with client access whether or not a module is active. A module's entitlement gates its screen and its execution, not the shared data. An ads-only client still has page records.

**Who can do what (handoff answers 1 and 2):**

| Role | See Fulfillment | Change modules or mapping |
|---|---|---|
| admin | All clients | Yes |
| fmm | Assigned clients | No |
| web_designer | **Decision D1** (proposed: no in Phase 1) | No |
| client, portal-only | No | No |

### Module list (confirmed by Garrett, 2026-12-10)

| Key | Module | Phase built | Note |
|---|---|---|---|
| `website` | Website Management | 4 | — |
| `seo` | SEO Workbook | 4 | — |
| `aeo` | AEO Buyer Question Map | 2 | — |
| `authority` | Business Authority Map | 4 | — |
| `ai_visibility` | AI Visibility Tracking | 2 | Sold with AEO or standalone |
| `local_seo` | Local SEO / Google Business Profile Management | 4, gated on API access | Key exists from Phase 1, marked unavailable |
| `google_ads` | Google Ads Management | 4, gated on API access | Key exists from Phase 1, marked unavailable |

Each module is enabled or disabled independently per client. All seven keys exist from Phase 1, so adding Local SEO and Google Ads later needs new tables but no restructuring.

**AI Visibility as a standalone service.** The registry puts the AI records (AI Query Observations, AI Citations, AI Brand Mentions, Monthly AI Visibility Reports) inside the AEO area. To sell AI Visibility alone, those tables must not require a buyer question: `ai_query_observations.buyer_question_id` is an optional link, and prompts live in their own `ai_prompt_sets` table. With AEO active, observations link to questions and appear on the map. With only AI Visibility active, the same tables work without questions.

**Stopping routines when a module is disabled.** Every worker, scheduled job and MCP write calls `has_fulfillment_module` before acting and records a `MODULE_DISABLED` result if it fails. Routines owned outside SpearlanceOS (Viktor) must make the same check through the API before running; that is a rule for the skills, and it cannot be enforced from the database alone.

## 5. Security and authorization

### How authorization works today

- **Roles are stored twice.** `profiles.role` is read by the frontend and by `has_client_access`. `user_roles` is read by `has_role` and `is_internal_staff`. `admin-update-user-role` writes both.
- **Client assignment** is the array `profiles.associated_client_ids`. There is no join table.
- **Helpers** (all SECURITY DEFINER, `search_path = public`): `has_role(user, role)`, `has_client_access(user, client)`, `is_internal_staff(user)`.
- **`has_client_access` is true for client users too.** Staff-only tables need `is_internal_staff` as well.
- **Edge Functions** have no shared auth helper. Each copies the same pattern: user client → `auth.getUser()` → service-role client → `has_role` RPC.

### Findings (Dev database, read 2026-12-09)

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| S1 | **High** | Seven tables have policies named "Service role can manage…" that apply to **every** role with `USING (true)`: `website_pages`, `page_audits`, `serp_snapshots`, `client_service_locations`, `dataforseo_configs`, `optimization_cycles`, `optimization_recommendations`. Combined with S2, anyone holding the public key can read and write these across all clients | `pg_policies` in Dev; `supabase/migrations/20251101155530_*.sql:48-50` for `website_pages` |
| S2 | **High** | The `anon` role has SELECT, INSERT, UPDATE and DELETE grants on all 125 public tables. RLS is the only barrier, so every policy mistake is exposed to unauthenticated callers | `information_schema.role_table_grants` in Dev |
| S3 | **High, structure confirmed in prod, exploit not tested** | "Users can update their own profile" has no WITH CHECK and no column restriction, and `authenticated` holds UPDATE on `profiles.role` and `profiles.associated_client_ids`. A logged-in user appears able to set their own `role` to `admin` or add any client ID, which `has_client_access` would then honour. No trigger on `profiles` prevents it. **Not tested**, because testing is a write | `pg_policies`, column grants and triggers on `profiles` in Dev |
| S4 | Medium | Similar open INSERT/UPDATE policies on `clarity_daily_pages`, `clarity_daily_sources`, `conversion_events`, `web_events`, `task_recurrence_history`; open access for any logged-in user on `website_page_assets` | `pg_policies` in Dev |
| S5 | Medium | Secrets in plain table columns: `clarity_configs.api_token`, `ga4_configs.api_secret`, `profiles.cal_access_token` and `cal_refresh_token`, and free-text `marketing_tools.credentials_notes` | Dev column list |
| S6 | Medium | Edge Functions that take `client_id` from the request and use the service role with no access check: `recommend-tasks`, `generate-daily-action-plan` | `TASK-CONSUMERS.md` T2 |
| S7 | Medium | Email functions callable by anyone: `send-daily-task-summary`, `send-weekly-task-summary` (gateway JWT off, no in-function auth) | `TASK-CONSUMERS.md` T1 |
| S8 | Low | `tasks` UPDATE policy has no WITH CHECK | `TASK-CONSUMERS.md` |
| S9 | **Critical** (found 2026-12-10) | The new-user trigger `handle_new_user` takes the role from sign-up metadata, which the browser controls. A sign-up request that sends `role: 'admin'` creates an admin. Not tested against the live sign-up endpoint | Function definition in Dev; `src/pages/Auth.tsx:91`. Fix drafted in `SECURITY-FIX-PROPOSED.md` |

S1 to S3 exist independently of Fulfillment. They matter here because Fulfillment builds on `website_pages` and on `has_client_access`. None was changed. Handling: decision D3 (approved 2026-12-10).

### Production comparison (read 2026-12-10, approved under D3 and D7)

Catalog metadata only: table names, column definitions, policies, grants, triggers, scheduled jobs, migration versions and function definitions. No row data was read and nothing was written.

| Check | Production | Dev | Result |
|---|---|---|---|
| Public tables | 155, all with RLS on | 125, all with RLS on | 30 production-only tables, listed below. None relates to Fulfillment |
| S1: open `USING (true)` policies for every role | Present on the same seven tables | Present | **Confirmed in production** |
| S2: `anon` table grants | SELECT and write grants on all 155 tables | All 125 | **Confirmed in production** |
| S3: `profiles` self-update | Same policy with no WITH CHECK; `authenticated` and `anon` hold UPDATE on `role` and `associated_client_ids`; no triggers on `profiles` | Same | **Structure confirmed in production.** Not exploit-tested, because the test is a write |
| S4: lesser open policies | Same tables, plus `api_error_logs` and support feedback inserts | Same | Confirmed |
| Helper functions `has_role`, `has_client_access`, `is_internal_staff` | — | — | Definitions identical (matching hashes) |
| Columns of the 26 tables Fulfillment reuses | — | — | 25 identical. `tasks` differs by one column: production has `sop_url`, Dev does not |
| Scheduled jobs | `check-trial-expirations-daily`, `lighthouse-weekly-audit`, `task-qa-reap`, `windsor-sync-nightly` | Same four | Identical. No schedule in either database for Clarity sync, blog scheduling, task summaries or recurring tasks, so those run from somewhere else or not at all |
| Migrations applied | 219, latest `20260910120000` | 207, latest the same | Six production migrations from August are missing from Dev: `20260810013050`, `20260817022006`, `20260817132049`, `20260817143029`, `20260819153145`, `20260821014703`. Four July migrations carry different version stamps in each database |
| Tables with RLS on and no policy | `campfire_channels`, `campfire_duda_anchors` | Tables absent | Closed to API callers; not a risk |

Production-only tables (30): 16 capacity-planning tables (`cap_*`), 10 deal and proposal tables (`deal*`, `deals`), `campfire_channels`, `campfire_duda_anchors`, `task_templates`, `task_template_items`. The repository holds 203 migration files, so some of these were created outside it.

What this means for the build:

1. Fulfillment migrations touch none of the production-only tables, so the gap does not block Phase 1. The names `task_templates` and `task_template_items` are taken in production; Fulfillment must not reuse them.
2. Dev is a fair test bed for the tables Fulfillment extends, with the single exception of `tasks.sop_url`.
3. Before any production release, Dev should be brought level with production (the six August migrations), as a separately approved Dev change.

### Strategy for Fulfillment

1. **New tables are closed by default.** RLS on, policies `to authenticated` only, `revoke all from anon`, staff check plus client check, admin-only writes with both USING and WITH CHECK. Composite `(client_id, id)` foreign keys so a child row cannot reference another client's parent.
2. **One server-side entitlement check,** `has_fulfillment_module`, used by RLS, the API and workers. The UI only reflects it.
3. **Tests go through the database, not just the UI.** Two synthetic clients, one user per role, and attempts to read and write across clients with each role's own token, including the client and portal-only roles.
4. **Agents get their own identities.** A distinct Supabase Auth user per agent (Viktor, Claude, ChatGPT) with an agent role and explicit client assignments. No shared service-role key, no use of Garrett's account. This needs a new role value or a separate `agent_identities` table: decide in Phase 2.
5. **The API never trusts a supplied `client_id`.** It resolves the caller, checks assignment and entitlement, then acts.
6. **Secrets stay in Supabase Vault** (already used: `project_url`, `service_role_key`) and Edge Function secrets. The ClickUp token never reaches the browser or an MCP client.

## 6. Data: registry versus current schema

### The registry

"Spearlance SEO/AEO Master Field Registry", version `2.0.0-rc.2`, marked **Candidate, not approved for imports**. Extracted read-only into `source/registry-rc2.csv` and `source/module-extension-sandbox.csv`; three rows were re-read from the sheet and matched exactly.

| Tab | Rows | Content |
|---|---|---|
| Registry | 409 fields | 28 record types across AEO Buyer Questions Map (5), Business Authority Map (13), SEO Workbook (10) |
| Module extension (sandbox) | 104 | Google Ads (4 lists), Operations (4), Local SEO (5), Website (3), one Authority addition |
| Relationship bindings | 84 | 14 relationship fields × 6 clients |
| Record Key audit | 168 | 1,562 home records; **486 keyed, 1,068 with no record key** |
| Field repair queue | 1,498 | Repair actions on the six clients' ClickUp lists |

Six clients have registry data in ClickUp: Dwyer Property Investments, M&P Consulting Engineers, O'Hanlon Construction, Progressive Pediatric Therapy, Spearlance, Sunshine State Pro.

### Mapping result (`registry-mapping.csv`, 513 rows)

| Treatment | Fields | Meaning |
|---|---|---|
| Existing column | 18 | Maps to a column that exists today |
| Proposed column on an existing table | 55 | Additive column |
| Column on a proposed table | 396 | New table |
| Join table | 20 | Typed relation with tenant-aware keys |
| Computed projection | 19 | A view, not stored twice (Blogs and Location Pages are views of pages) |
| Not applicable | 3 | ClickUp shared-membership rules; unnecessary with one canonical table |
| Deferred | 1 | Needs a decision |
| Not migrated | 1 | Stays in ClickUp |

Every registry row has a treatment. All mappings are **candidates**: the registry itself is unapproved, and column names are generated by rule where no existing column matches. Regenerate with `source/build_mapping.py`.

### Reuse assessment of existing tables

| Table | Prod rows (per plan) | Verdict | Why |
|---|---:|---|---|
| `website_pages` | 9 | **Reuse and extend, after fixing S1** | Right grain (one row per client and path). Key is `page_path`; registry key is normalized canonical URL. Written by `crawl-website-page`; read by blog and analysis functions |
| `website_builds`, `website_build_pages` | 23, 149 | Keep separate | Build planning records, no URL. Link to a canonical page only on verified identity |
| `services` | 115 | Reuse and extend | Add slug, status, target page. Used by about 10 screens and functions |
| `competitors` | 30 | Reuse and extend | Profile fields today. Add domain, type, market; metrics go to an observation table |
| `seo_reports`, `seo_keywords` | 3, 147 | Keep as legacy report records | `seo_keywords` requires a report ID, so it is per-report, not a keyword identity. New `keywords` table for identity |
| `serp_snapshots` | 0 | Candidate for rank observations | Unique key lacks engine, device and locale. No code in the repo uses it. Has S1 |
| `client_locations` | 0 | Reuse | Canonical NAP, with `google_place_id` and `gbp_location_id` already present. Added September 2026 |
| `client_service_locations` | 0 | **Decision D4** | Service × city matrix: a different grain from the registry's Service Areas. No code uses it. Has S1 |
| `page_audits` | — | Reuse as crawl observation | Holds H1, schema flags and page type per URL. No repo consumer. Has S1 |
| `optimization_*`, `dataforseo_configs` | — | Leave alone | No repo consumer; something outside the repo may write them. Has S1 |
| `marketing_tools` | 1 | Reuse with care | Audit `credentials_notes` before extending (S5) |
| `task_qa_runs` | 141 | Do not adapt | NOT NULL FK to `tasks.id`. New QA reference in Phase 3 |
| `client_knowledge_embeddings` | 5,408 | Reuse read-only later | Not exposed raw through any agent tool |

### Data issues to settle before Phase 2

- **Page identity.** Existing key is `(client_id, page_path)`. The registry wants a normalized canonical URL. A client with two hosts or a microsite breaks the path-only key. Proposed: keep `page_path`, add `canonical_url` and a host, and define the normalization rule in writing first.
- **Three stage fields.** Buyer Questions has `Buyer Journey Stage`, `Buyer Stage` and `Buyer Journey Stage Text`. Resolved by D5: `Buyer Stage` is the canonical stage; the other two are kept as client wording.
- **Two-thirds of existing ClickUp records have no record key** (1,068 of 1,562). Any import must generate keys from the natural-key rule and quarantine collisions. This is Phase 5 work and stays paused.
- **Read me and Sheet1 disagree** on unbound relationship fields (56 versus 0). Sheet1 looks newer. Needs confirming with whoever maintains the registry.

## 7. ClickUp

Read-only check of workspace `1800230000000800` (confirmed, the only workspace the connector exposes).

### Structure found

| Space | What is there |
|---|---|
| `Clients` (production) | 30 folders: 28 client entries, one internal, one template, one test. Most clients have one `Tasks` list. Six have the registry module subfolders. Two clients sit as subfolders under "Invictus" |
| `Clients Sandbox` | `Active Clients` folder with 26 client subfolders, service-named lists (Google Ads, SEO/AI visibility, Website Build…) and a **Board view on every client folder**. Also `MASTER | Client Template`: 7 modules, 44 lists, as the plan states |
| `Completed` | Archived client folders |

### What this means

- **Two candidate destinations per client.** Production has a `Tasks` list but almost no board views (only one client folder has one). The sandbox has boards and service lists but is named a sandbox. The plan's default of "one primary task list per client" matches production; the "Open ClickUp board" link matches the sandbox. Decision D6.
- **ClickUp shows about 28 clients, SpearlanceOS has 48.** Names differ between spaces ("Dwyer Property Investments" / "Dwyer Property Investment"). Mapping must be entered and verified per client by ID, never matched by name.
- **Statuses differ per list.** Production `Tasks` has 11 statuses; sandbox service lists have 10 different ones (including `internal qa`, `needs review`, `client approval`); the template has 3. The worker must read a list's statuses, not hard-code names. The plan's lifecycle maps most naturally onto the sandbox service lists.
- **No custom fields** at workspace level or on the lists sampled. A field for the de-duplication key would have to be created.
- **Board URL format is unconfirmed.** The API returns no URL for views. Store the URL an admin pastes, validated against `https://app.clickup.com/1800230000000800/`, not a constructed one.

### API facts (developer.clickup.com, read 2026-12-09)

| Topic | Fact | Design consequence |
|---|---|---|
| Rate limit | 100 requests/minute per token on Free, Unlimited and Business; 1,000 on Business Plus; 10,000 on Enterprise. HTTP 429 with `X-RateLimit-*` headers. **Workspace plan not verified** | Outbox worker with a rate budget and backoff |
| Auth | Personal token (`pk_`, no expiry) or OAuth. No scopes below workspace: a token sees what its user sees | A dedicated ClickUp user with restricted sharing is the only way to narrow access |
| Create task | `POST /api/v2/list/{list_id}/task`. **No idempotency key.** A timed-out create may have succeeded | Persist intent first; on timeout, search before retry |
| Reconcile | Filter tasks by custom field with exact match (`==`) | Needs a "SpearlanceOS key" custom field on each destination list |
| Webhooks | Created per workspace, optionally scoped to one space, folder, list or task. Signed: `X-Signature`, HMAC-SHA256 of the raw body. De-duplication key `{webhook_id}:{history_item_id}` | Verify signature on raw body; store event keys |
| Webhook health | Fails after 7 seconds or non-2xx; 5 retries then dropped; suspended at 100 failures; **no notice on suspension** | Acknowledge fast, process async, and run a periodic reconcile poll |
| Custom fields | No endpoint attaches an existing field to another list | Confirms the plan's reason for moving data out of ClickUp |
| IDs | 16-digit numbers, safe in JSON today | Store as `text` |

## 8. Skills and routines

Read-only review of the governing documents in Google Drive. The shared Skills folder is "Spearlance Claude Skills" (`1RrESm8v1hf9H5Fk80bWZBpEOGxr9QmXO`).

### The governing documents conflict with the game plan on where data lives

| Document | Status | What it says |
|---|---|---|
| `seo-aeo-execution-protocol` v1.1 (2026-12-08) | In force for ChatGPT, Claude and Viktor | "ClickUp is the single operational source of truth for client records, research, and reports." Each keyword, page, question and observation "is its own row and its own ClickUp task." "Do not make parallel workbooks, Lists, dashboards or records." |
| Website Operations brief (2026-12-09) | Proposed, not activated | "ClickUp remains the source of truth." "Do not introduce a separate database or duplicate page inventory." |
| Client OS Module Skills (2026-12-09) | Draft, sandbox only | "ClickUp is the management record system." Exact List and field IDs; "stop if schema or scope differs." |
| Game plan (2026-12-09) | Architecture candidate | SpearlanceOS owns marketing data and evidence. ClickUp owns tasks and approvals only |

The game plan reverses the data-ownership rule that agents are operating under today. If SpearlanceOS becomes the record system, these three documents must be revised and re-approved, or agents will be told two opposite things. **Decision D10.** Until then, the protocol's import pause and its rules stay in force, and nothing in Phase 1 conflicts with them.

### Rules from these documents that the build should keep

- **Evidence states:** "pass, fail, not tested and unavailable" are distinct. Nulls are preserved, never turned into zero.
- **Write discipline:** look up by stable key first; on an uncertain write, read before retrying; stop on multiple matches.
- **Stable keys** in the protocol agree with the registry's key logic (keyword + market + language; backlink source + target + anchor; page canonical URL; and so on).
- **Page identity for Duda:** site ID + page UUID; dynamic pages by template or collection identity plus item identity. "Page URL is observed; Canonical URL is separately verified."
- **Triggers:** "One owner per event; no overlapping recurring schedules." ClickUp owns task events and approvals; Viktor owns scheduled collection. Each routine is registered before activation.
- **Publishing:** "Publishing requires direct authorization for the exact pending change set." Duda `publish_site` publishes all recent site changes, not only the requested edit, and collection writes may go live immediately.
- **Task lifecycle** in the Website brief: To Do, In Progress, QA, Awaiting Approval, Complete. This matches the game plan.
- **Ads arithmetic:** CTR, CPC, CPA and ROAS return "unavailable" when a denominator is zero or data is absent.

### Buyer Question Map taxonomy: three stage schemes, not reconciled

| Scheme | Values | Where |
|---|---|---|
| `Buyer Stage` dropdown | Problem Awareness, Solution Discovery, Provider Comparison, Purchase Decision, Post-Purchase | `v1-research-contract.json` in the rc.2 release |
| Per-client question-named stages | Four to six per client, named "as the question in the prospect's head". Healthcare example: Is something wrong? / What does this mean? / What about the future? / What about school? / What can help? / What do I do now? | `question-coverage-audit` skill |
| `Buyer Journey Stage` dropdown and `Buyer Journey Stage Text` | Stores the per-client stages; the dropdown exists for Sunshine State Pro only | Registry |

**Resolved 2026-12-10 (D5):** the five fixed stages are canonical. `buyer_journey_stages` is a global five-row lookup and the map lays out by it. Client-specific stage wording from the registry is kept as text on each question so nothing is lost, but it is not a second taxonomy. The `question-coverage-audit` skill needs updating to match (see D10).

Other confirmed vocabularies:

- **Evidence Type:** Heard, Searched, Inferred. "When a question is both heard and searched, use H. When unsure between two letters, pick the weaker one."
- **Answer Coverage:** Unanswered, Partial, Adequate, Needs Review. **Answer Score:** 0 to 4, rubric not defined anywhere read.
- **Verification Status:** Verified, Self-reported, Provider-reported, Inferred, Needs review, Not found, Stale.

### Skills inventory

| Skill | Status | Note |
|---|---|---|
| `seo-aeo-execution-protocol` | In force, v1.1 | Sections 1 to 8 and section 9 contradict each other on staging; section 9 says it supersedes |
| `question-coverage-audit`, `verified-answer-content-plan` | Current | Build the Buyer Question Map and answers |
| `seo-site-audit`, `seo-worksheet`, `dataforseo` | Current | Diagnosis, row IDs, endpoint selection |
| `duda-site-editing` v2.1.1 | Current | Covers much of the planned website QA |
| `client-provisioning`, `client-operations`, `google-ads-management`, `google-ads-reporting`, `local-seo-management` | Draft candidates, one document | "Not authorized for production execution or import" |
| `windsor-google-ads`, `paid-search-lead-quality-audit`, two older Google Ads packages | Current | Overlap with the two Ads candidates |
| `website-orchestrator`, `website-task-management`, `website-health-monitor`, `website-qa` | **Named in the brief, not written** | — |
| SEO Doctrine | Three copies: `.claude/rules/seo-doctrine.md` in this repo, a June 2026 copy in Drive, and a "November 2026" ClickUp doc described as current | Which is authoritative is unconfirmed; the repo copy may be stale |
| `supabase-prod-guard` | Exists | Not read; relevant to the Dev-first rule |

No skill manifest exists in source control. The eight capabilities in the game plan (project management, task management, delegation, client context, QA, execution logging, client communication, exception management) have no written skills yet.

### Routines

**No inventory of Viktor's routines exists in Drive or in this repository** (blocker B2). What is documented:

| Routine | Owner | State | Known | Unknown |
|---|---|---|---|---|
| Daily Duda monitor | Viktor | Active | Checks reachability, TLS and domain expiry. Does not write health records | Run time, alert destination, script location |
| Two Bing collection routines | Viktor | Paused | Weekly technical and monthly search performance for four clients | Names, schedules |
| Auto Blogger | Claude routine | Held (`HOLD_ALL = true`) | Hourly; reads production Supabase, Duda, Tavily, DataForSEO; writes only `blog_topics` | — |
| Google Ads routine | Claude routine | Documented | 72-hour, weekly, monthly, quarterly; Windsor and DataForSEO; humans make all account changes | Whether it is scheduled |
| QA agent | Viktor | Live | Calls `task-qa-agent` | Hosting |
| Uptime checks, daily health collection, weekly deep checks | — | Proposed only | — | — |

The intended registry is the ClickUp sandbox list `Operations / Automations`. Its records were not read.

Scheduled jobs visible in Dev: `task-qa-reap` (5 min), `windsor-sync-nightly`, `lighthouse-weekly-audit`, `check-trial-expirations-daily`. Several functions are written as scheduled jobs but have no schedule in the repo or Dev (`clarity-sync-daily`, `blog-schedule-check`, `send-weekly-performance-emails`, both task summaries, `generate-recurring-tasks`). Whether production schedules them is unknown.

## 9. ClickUp, MCP and agent workflow architecture

### 9.1 Ownership (confirmed by Garrett, 2026-12-10)

| System | Owns | Does not own |
|---|---|---|
| SpearlanceOS | Client intelligence, fulfillment data, research, reporting, execution evidence, module entitlements | Task status, assignment, dates, comments |
| ClickUp | Tasks: status, assignee, dates, dependencies, comments, recorded approvals | Research records, metrics, evidence |
| External platforms (Duda, Google Ads, GBP) | Their own live state | — |

There is no two-way synchronization. Each fact has one home, and the other system holds a link to it.

### 9.2 ClickUp integration

**Per-client mapping** (`client_clickup_mappings`, Phase 1). All IDs stored as text:

| Field | Purpose |
|---|---|
| `workspace_id` | Must equal the configured workspace `1800230000000800` |
| `space_id`, `folder_id` | The client's folder; rejects a folder already mapped to another client |
| `primary_list_id` | Where new tasks are created |
| `board_view_id`, `board_url` | The board opened from SpearlanceOS. URL pasted by an admin and validated against the workspace |
| `mapping_state`, `verified_at`, `verified_by`, `mapping_version` | Unverified mappings are never used for writes |

**Outbound: creating a task** (Phase 3)

1. An agent or user calls `create_client_task` with source record IDs, scope, acceptance criteria and an idempotency key.
2. The service checks identity, client access, module entitlement and the verified mapping.
3. In one database transaction it writes a `fulfillment_task_refs` row (state pending) and a `fulfillment_outbox` row. No network call happens inside the transaction.
4. A scheduled worker picks up outbox rows within a rate budget and calls ClickUp's create-task endpoint, writing the de-duplication key into a custom field on the task.
5. On a confirmed response it stores the ClickUp task ID and URL and marks the reference confirmed.
6. On a timeout it searches the list for the de-duplication key before retrying. After bounded retries the row goes to a visible dead-letter state.

**Inbound: status and approvals** (Phase 3)

1. One workspace-level webhook posts to a `clickup-webhook` function.
2. The function verifies the `X-Signature` HMAC over the raw body, rejects unknown workspace IDs, stores the event key `{webhook_id}:{history_item_id}` to drop replays, and returns within the 7-second limit.
3. Processing happens afterwards: it reads the task's current state from ClickUp instead of trusting event order, then updates only the small cached state on the task reference.
4. A periodic reconcile job covers dropped events and a silently suspended webhook.

**What SpearlanceOS caches from ClickUp:** task ID, URL, status name, status type and a timestamp. Nothing else. Comments, assignees, due dates and history are read through on demand.

**Tasks navigation**

| Stage | Behaviour |
|---|---|
| Phase 1 | Existing Tasks entry unchanged. "Open ClickUp board" inside Fulfillment when the mapping is verified |
| Phase 3 | New Fulfillment work is created in ClickUp. Legacy task creation paths unchanged |
| Phase 5, per client, behind a flag | The Tasks entry opens the client's ClickUp board. Legacy tasks remain reachable read-only at an archive route. No legacy task is copied into ClickUp or deleted |

How historical task records are preserved is settled in Phase 5. The proposed default is to keep the existing tables untouched and read-only.

### 9.3 Dedicated SpearlanceOS MCP server

**Evaluation: recommended.** A thin MCP adapter over the same service layer the UI uses gives Viktor, Claude and ChatGPT one controlled way in, without knowledge of the schema and without database credentials.

| Question | Assessment |
|---|---|
| Is it needed? | Yes. The alternative is agents using the Supabase management connector or the service-role key, which gives full database access and bypasses client isolation |
| Where does it run? | A Supabase Edge Function, `fulfillment-mcp`, using streamable HTTP. No new hosting and no new vendor |
| What does it cost to run? | Function invocations only; see section 10 |
| What is the main unknown? | Whether each agent client can connect to a remote MCP server at a Supabase function URL with the chosen authentication. This must be tested per client at the start of Phase 2. If one of them requires OAuth-based MCP authorization, a small proxy may be needed |
| What are the limits? | Edge Function time and memory limits suit request/response tools and short batches. Long crawls and bulk imports run as scripts or workers, not as MCP calls |

**Layers**

| Layer | Choice |
|---|---|
| Business service layer | TypeScript modules in `supabase/functions/_shared/fulfillment/`. The only place business rules live |
| Auth module | `_shared/fulfillment/auth.ts`: resolve caller → role → client access → module entitlement. No shared auth helper exists today |
| HTTP API | One Edge Function, `fulfillment-api`, with internal routing. Avoids adding a dozen functions to the existing 118 |
| MCP adapter | `fulfillment-mcp`, calling the same service layer |
| Worker | `pg_cron` + `pg_net` calling a worker function. Both already installed and in use |
| Validation | Zod (already a dependency), rejecting unknown fields |

**Identity.** Each agent is a separate Supabase Auth user with its own revocable credential, an agent role and explicit client assignments. The server derives the caller from the token and never trusts a `client_id` in the request beyond checking it against that caller's assignments. No agent holds the service-role key.

**Tools, by phase**

| Tool | Phase | Access |
|---|---|---|
| `list_clients`, `get_client_context` | 2 | Read. No credentials, no raw leads, no raw vectors |
| `list_website_pages`, `list_buyer_questions`, `list_ai_observations` | 2 | Read |
| `get_service_workflow` | 2 | Read: the approved skill version and execution policy for a module |
| `get_client_tasks` | 3 | Read through to ClickUp |
| `create_client_task`, `update_client_task` | 3 | Scoped write; allow-listed fields |
| `record_execution`, `submit_for_qa`, `get_run_status` | 3 | Append-only receipts and QA requests |
| `list_authority_records`, `get_client_performance` | 4 | Read |
| Typed per-module upserts (for example `upsert_buyer_question`, `record_health_check`) | 2 to 4, as each module's mapping is approved | Scoped write with validation |

**Never exposed:** arbitrary SQL, a generic `update_record(table, payload)` tool, credentials, another client's records, internal prompts or cost records to client-facing roles.

**Errors** are structured and never disguised as success: `FORBIDDEN`, `MODULE_DISABLED`, `MAPPING_MISSING`, `INVALID_INPUT`, `CONFLICT`, `RATE_LIMITED`, `UPSTREAM_UNAVAILABLE`, `APPROVAL_REQUIRED`, `PENDING_RECONCILIATION`.

**Programmatic access rule.** Every Fulfillment capability is built service-first: the service function and its tool exist before the screen that calls them. No routine operation requires a person to click through the UI. The Phase 1 exceptions are admin-only by design: enabling modules and verifying a ClickUp mapping.

### 9.4 Agent execution workflow

Standard path for one piece of fulfillment work:

1. **Context.** The agent calls `get_client_context` and `get_service_workflow`. Missing context is a blocker or a research task, never a guess.
2. **Plan.** The agent identifies work from records (for example an unanswered buyer question) and calls `create_client_task` with source IDs and acceptance criteria.
3. **Execute.** The agent works in the external platform's staging state within the approved scope.
4. **Record.** `record_execution` stores what changed, external IDs, evidence and observable cost.
5. **Verify.** `submit_for_qa` hands the work to a verifier that is not the maker. The verifier checks the live or staged result against the acceptance criteria.
6. **Approve.** High-risk actions (publishing, spend, DNS, public replies) need an approval record bound to the exact target and payload. A task status alone is not approval.
7. **Complete.** The ClickUp task closes only with a passing QA result and any required approval. The receipt stays in SpearlanceOS.
8. **Exceptions.** Bounded retries for safe failures; access, permission, quality or scope problems go to a named human with a specific decision requested.

**Who does what**

| Work | Done by | Why |
|---|---|---|
| Health checks, crawls, rank and metric collection, calculations, reconciliation, de-duplication | Scripts and backend functions, on a schedule | Deterministic, cheap, testable |
| Interpreting exceptions, prioritizing, planning tasks | Agents | Reasoning |
| Copy, answers, page changes, campaign recommendations | Agents | Creation and implementation |
| Checking a deliverable against its criteria | A second agent | Independent verification |
| Approvals, client relationship, unusual creative work, scope and budget | Humans | Judgment and accountability |

An LLM is never started per row or per routine health check. Agents are invoked on exceptions and on work items.

**Shared standards.** One versioned skill set in source control (`docs/fulfillment/skills/` with a manifest), mirrored to the shared Drive folder, read by all three agents through `get_service_workflow`. This replaces per-agent copies. The current governing documents name ClickUp as the record system, so they need revising first (decision D10 below).

### 9.5 Existing automation dependencies

| Automation | Trigger | Owner | Touches | Status |
|---|---|---|---|---|
| `task-qa-reap` | Cron, every 5 min | SpearlanceOS database | `task_qa_runs`, `tasks.qa_state` | Active in Dev |
| `windsor-sync-nightly` | Cron, 09:00 UTC | SpearlanceOS database | Reporting data via Windsor | Active in Dev |
| `lighthouse-weekly-audit` | Cron, Sunday 03:00 UTC | SpearlanceOS database | `lighthouse_audits`, `cwv_metrics` | Active in Dev |
| `check-trial-expirations-daily` | Cron, 10:00 UTC | SpearlanceOS database | Billing state. **Dev job calls the production URL** | Active in Dev |
| `task_qa_dispatch` | Database trigger on `tasks` | SpearlanceOS database | Calls `task-qa-dispatch`, then the external QA agent | Live |
| `embed_knowledge_tasks` | Database trigger on `tasks` | SpearlanceOS database | Calls `embed-knowledge` (OpenAI) | Live |
| Task notification triggers | Database triggers on `tasks` | SpearlanceOS database | `notifications` | Live |
| `duda-form-webhook`, `duda-comments-webhook` | Inbound from Duda / Zapier | Duda | `website_form_submissions`, `leads`, `tasks` | Live. **Must not change** |
| `stripe-webhook`, `cal-webhook-handler`, `front-webhook-handler`, `late-webhook-handler` | Inbound webhooks | Third parties | Billing, meetings, communications, social | Live. Unrelated |
| `clarity-sync-daily`, `blog-schedule-check`, `send-weekly-performance-emails`, task summaries, `generate-recurring-tasks` | Written as scheduled jobs | Unknown | Various | **No schedule found in the repo or Dev** |
| QA agent | Calls `task-qa-agent` | Viktor | Task QA | Live |
| Daily Duda monitor | Daily | Viktor | Reachability, TLS, domain expiry | Active; details undocumented |
| Two Bing collection routines | Weekly, monthly | Viktor | Registry lists in ClickUp | Paused |
| Auto Blogger | Hourly | Claude routine | `blog_topics` in production | On hold |
| Tables with no writer in the repo (`page_audits`, `serp_snapshots`, `optimization_*`, `dataforseo_configs`, `client_service_locations`) | Unknown | Unknown | Possibly the `optimization-*` and `dataforseo-sync` functions deployed in production but absent from this repo | **Unverified** |

Rule going forward: one owner per recurring job, registered before activation, and no new collector until the existing one for the same data is identified.

## 10. Estimated infrastructure and recurring costs

No billing data was accessible. These are volume estimates with stated assumptions. Dollar figures use published list prices as best known and must be checked against the actual invoices before any decision relies on them.

### Infrastructure

| Item | Phases 1 to 3 | Basis |
|---|---|---|
| New hosting or vendors | None | Everything runs in the existing Supabase project and Vercel |
| Supabase plan | No change expected | New tables are small. Supabase Pro lists at about $25 a month plus compute; the Dev branch is billed as extra compute |
| Edge Function invocations | About 50,000 to 100,000 a month added | Outbox worker once a minute (about 43,000), reconcile every 15 minutes (about 3,000), webhooks and API calls. Pro includes 2 million a month at list |
| Database storage | Tens of megabytes | Observation tables grow slowly at 48 clients |
| ClickUp API | No fee | Bounded by the plan's rate limit, 100 requests a minute on most plans. Expected use is far below that |
| MCP server | No separate cost | Runs as an Edge Function |

### Recurring execution, at 48 clients

| Routine | Method | Monthly volume | Cost character |
|---|---|---|---|
| Daily website health check | Script: a few HTTP requests per site | About 1,500 runs | Negligible. No LLM |
| Page inventory crawl | Script, weekly | About 200 site crawls | Negligible compute. No LLM |
| Keyword rankings | DataForSEO, monthly cohort | Depends on tracked keywords per client | **Largest variable cost in SEO.** Needs a per-client keyword cap |
| AI visibility observations | Provider or model API calls: prompts × platforms × clients, monthly | Example: 50 prompts × 3 platforms × 20 clients = 3,000 calls | **Largest variable cost overall.** Needs a prompt cap per client |
| Local rank grids | Geo-grid provider | Grid points × keywords × locations | Can be expensive; gated |
| Google Ads reporting | Windsor (existing) | Existing sync | No new cost expected |
| ClickUp task creation and reconcile | API | Hundreds to low thousands of calls | None |
| Agent reasoning | LLM, on exceptions and work items only | Scales with tasks, not with rows or checks | Controlled by per-client and per-module limits |
| Knowledge embeddings | Existing trigger on `tasks` | Unchanged | Unchanged, because Fulfillment does not write to `tasks` |

### Cost controls built in

- Per-client and per-module budgets and concurrency limits, with a pause when a budget is exhausted or failures repeat.
- Token and API cost recorded on each execution receipt where the provider reports it. Unknown cost is recorded as unknown, never as zero.
- Enabling a module never starts collection by itself. Activation is a separate, explicit step.
- Batch reads and cached unchanged context before any LLM call.

### Needed to turn this into dollar figures

Current monthly invoices for Supabase, OpenAI, OpenRouter, DataForSEO and Windsor; the ClickUp plan; the number of tracked keywords and prompts you intend per client.

## 11. Risk register

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Cross-client exposure through open policies and `anon` grants (S1, S2), possible self-promotion to admin (S3) | High; S1 and S2 confirmed in production 2026-12-10, S3 confirmed structurally | High | Decision D3 approved: fix as a separate migration, written and tested in Dev, with its own approval before it is applied anywhere. New tables never inherit the pattern |
| R2 | Dev differs from production (125 versus 155 tables); eight Dev tables have no migration | Certain | Low for Fulfillment after comparison | **Compared 2026-12-10** (section 5). The 30 production-only tables are unrelated to Fulfillment; reused tables match except `tasks.sop_url`. Bring Dev level before any production release |
| R3 | Dev reaches production: the Dev cron job `check-trial-expirations-daily` posts to the production function URL (hard-coded in `20260228140000_fix-post-migration-issues.sql:14`) | Certain | Medium | Report only; fixing it is a Dev write. Check every new job uses the Vault `project_url` secret |
| R4 | Supabase CLI defaults to production (`config.toml`) | Medium | High | Always pass the Dev project reference explicitly. Consider a guard script |
| R5 | ClickUp task duplicated after a timeout (no idempotency key) | Medium | Medium | Outbox, de-duplication key in a custom field, search before retry |
| R6 | ClickUp webhook silently suspended | Medium | Medium | Periodic reconcile poll and a visible health state |
| R7 | Wrong client mapped to a ClickUp folder | Medium | High | Mapping entered by ID, verified by an admin, validated on every write. Never matched by name |
| R8 | Legacy task consumers break if tasks move (11 triggers, 12 functions, about 30 files) | High if rushed | High | No consumer changes until Phase 3; per-consumer cutover |
| R9 | Registry is an unapproved candidate; 68% of records lack keys | Certain | Medium | Mapping stays a candidate. Imports stay paused |
| R10 | No CI; lint and typecheck already fail | Certain | Medium | Manual gate per phase: tests pass, build passes, error counts do not rise |
| R11 | Two role stores drift apart | Low | High | New policies use `user_roles` helpers only; no new code writes roles |
| R12 | Scope creep into a second project-management product | Medium | Medium | Task state stays in ClickUp. SpearlanceOS stores references and evidence only |

## 12. Decisions needed from Garrett

| ID | Decision | Recommendation | Blocks |
|---|---|---|---|
| D1 | Do web designers see Fulfillment? | **Resolved 2026-12-10:** no. Admin and FMM only | — |
| D2 | Module list | **Resolved 2026-12-10:** seven modules, each independently enabled; AI Visibility can be sold standalone; Local SEO and Google Ads accommodated but built later | — |
| D3 | The security findings S1 to S3. Options: (a) approve a read-only check of production policies now, then a separate fix migration through Dev; (b) fix inside Phase 2; (c) defer | **Approved 2026-12-10:** option (a). Production check done (section 5). Next step is drafting the fix migration for Dev, which needs its own go-ahead before it is applied | Phase 2; advisable before Phase 1 ships |
| D4 | Service Areas: new `service_areas` table, or adapt the unused `client_service_locations`? | New table; leave the old one untouched | Phase 2 |
| D5 | Buyer Question stages: the fixed five-stage `Buyer Stage` list, or per-client question-named stages (section 8)? This decides the schema and the map layout | **Resolved 2026-12-10:** the five fixed stages are canonical | — |
| D6 | ClickUp destination. Confirmed 2026-12-10: store workspace, folder, list and board identifiers per client | **Decided** (Garrett, 2026-12-10): the `Active Clients` structure in the `Clients Sandbox` space. Each client has its own folder with one list per service, so the mapping holds one folder per client and one list per client per module (`client_clickup_lists`). No real client is mapped yet; mapping is entered by ID and verified by an admin | Mapping real clients needs a ClickUp API token for a dedicated user (D9) |
| D7 | Approve a read-only comparison of production schema metadata (table names, columns, policies, cron; no row data)? | **Approved and done 2026-12-10** (section 5) | — |
| D8 | Should the client-visible `/seo` page and the staff SEO Workbook merge eventually? | Keep separate for now | Phase 4 |
| D10 | Data ownership | **Resolved in principle 2026-12-10:** SpearlanceOS is the source of truth for client intelligence, fulfillment data, research, reporting and evidence; ClickUp is for tasks. Still open: who revises the execution protocol, Website brief and module skills, which currently say the opposite | Phase 2 |
| D9 | ClickUp plan and whether a dedicated ClickUp user can be created for the integration | Needed for rate budget and access scope | Phase 3 |
| D11 | Agent sign-in | **Decided 2026-12-10 (Garrett):** each agent (Viktor, Claude, ChatGPT) gets its own separate, revocable account. No shared key and no service role key for agents. Access follows the account's role and client assignments, the same as a staff user. Not yet built: how each agent holds a long-lived credential, and how one is revoked and rotated | Phase 3 |

### Decisions of 2026-12-10 (Garrett's review of Phase 5 and PR #62)

| # | Decision |
|---|---|
| D9 | **Answered.** The workspace is on ClickUp Business Plus. A dedicated integration identity is approved in concept, provided its permissions are restricted and any extra seat cost is known first. Integration testing uses a clearly labelled synthetic client folder; if `Active Clients` is needed to prove the real structure, that folder must be isolated from live client reporting and automations |
| D10 | **Answered.** Claude coordinates the revision of the execution protocol, the Website brief and the module skills. The shared Drive Skills folder stays the source of truth. Principle: SpearlanceOS owns client intelligence, research, fulfillment records, performance data and execution evidence; ClickUp owns actionable tasks, assignments, deadlines, approvals and work history; agents manage and execute work according to shared skills; people can intervene and approve sensitive actions. Viktor, ChatGPT and Claude work to the same standards |
| D12 | Pilot client: O'Hanlon Construction, confirmed as intended |
| D13 | Duda mapping is reviewed together with Garrett from the dry-run report. No client identity or service entitlement is assigned from a matching domain name alone |
| D14 | A substantive edit to a verified record resets its verification and keeps the earlier verification history. An administrative change that does not affect the accuracy of the information does not reset it |
| D15 | Admins and authorized FMMs may edit business name, address and phone, subject to client-specific permissions, validation and audit logging |
| D16 | Existing task entry points stay until the ClickUp replacement is tested and the proposed treatment of each legacy consumer is reviewed |
| D17 | AI Visibility Tracking is built before the AEO pilot, on synthetic data first. No paid collection until sources, pricing and collection frequencies are approved |
| D18 | Proceed on estimated cost limits for now. Cost tracking becomes a permanent part of the fulfillment infrastructure: the actual cost of fulfilling each service for each client |
| D19 | New workstream, the Spearlance Execution Engine: a low-cost execution layer inside SpearlanceOS with five tiers (deterministic, low-cost model, capable model, Viktor or frontier model, human). Evaluation first; the Daily Client Site Check is the first candidate. It is not migrated or duplicated yet |

**Release restriction (unchanged):** Dev only. No production migration, live client import, production feature activation, routine change, credential revocation or task cutover is approved.

## 13. Blockers

| ID | Blocker | Affects |
|---|---|---|
| B1 | **Cleared 2026-12-10.** Production compared with Dev (section 5) | — |
| B2 | No inventory of Viktor's routines exists in Drive or the repo. Schedules, triggers, owners and outputs are undocumented, including the daily Duda monitor's run time and alert destination | Website Management, Daily Health Log, any collector, the routine registry |
| B3 | **Cleared 2026-12-10.** Five fixed stages (D5) | — |
| B4 | ClickUp destination structure undecided (D6) | Board link, task creation |
| B5 | Operating costs and ClickUp plan unknown | Cost limits, rate budget |
| B6 | Dev-to-Preview wiring not independently verified (no Vercel access from this session) | Preview deployment evidence in Phase 1 |
| B7 | Google Ads and GBP API access not validated | Those two modules |

None of B1 to B7 blocks writing Phase 1 code in Dev, except B4 for the board link, which Phase 1 can ship in its "mapping missing" state.

## 14. Proposed Phase 1 scope

For approval. Dev only. Nothing below is started.

**Database (Dev):** migrations 1.1 to 1.6 with rollbacks; regenerate types; seed synthetic clients and users.

**New files**

| Path | Purpose |
|---|---|
| `src/pages/fulfillment/FulfillmentOverview.tsx` | Module cards with real states only |
| `src/pages/fulfillment/FulfillmentModule.tsx` | Shell page per module |
| `src/components/fulfillment/FulfillmentGuard.tsx` | Flag, role and entitlement guard for `/fulfillment/*` |
| `src/components/fulfillment/OpenClickUpBoard.tsx` | Verified link or an actionable "not configured" state |
| `src/components/admin/FulfillmentModulesSection.tsx` | Admin-only module and mapping editor |
| `src/hooks/useFulfillmentModules.ts` | Reads entitlements for the selected client |
| `src/lib/fulfillment/modules.ts` | Module keys, labels, routes |
| Tests beside each, plus `supabase/migrations/tests/` SQL isolation tests | Acceptance gates |

**Edited files**

| Path | Change |
|---|---|
| `src/App.tsx` | Add `/fulfillment` routes above the catch-all |
| `src/components/AppSidebar.tsx` | Add one collapsible group |
| `src/components/admin/EditClientDialog.tsx` | Mount the new section |
| `src/integrations/supabase/types.ts` | Regenerated from Dev |
| `e2e/seed.setup.ts` | Synthetic entitlement fixtures |
| `.claude/CLAUDE.md` | Durable rules, once accepted |

**Not in Phase 1:** any data screen, graph, API, MCP tool, ClickUp write, webhook, collector, change to Tasks, or change to an existing table or policy.

**Evidence to be delivered:** preview URL, screenshots, migration diff, test output for the role and tenant matrix (including direct database attempts), regression check of existing routes, known issues and a rollback plan.
