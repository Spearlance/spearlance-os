# Fulfillment phase checklist

Status key: `[x]` done and evidenced, `[~]` partly done, `[ ]` not started, `[!]` blocked. A box is ticked only when the evidence exists, not because a file or table exists.

**Environment rule:** Dev (`zlljsdaxsggkasvympku`, Vercel Preview) is the only implementation environment. Nothing in this checklist authorizes a production change.

## Phase 0: audit, no writes

- [x] Branch and environment confirmed: `claude/adoring-fermi-qtfo7a`; Dev project responds as `zlljsdaxsggkasvympku`
- [x] Stack, navigation, component library and conventions inventoried (AUDIT.md sections 2 and 3)
- [x] Roles, RLS, grants, helper functions, cron, storage and views read from Dev (AUDIT.md section 5)
- [x] Task consumers inventoried (TASK-CONSUMERS.md)
- [x] Registry retrieved as a machine-readable extract (`source/registry-rc2.csv`, `source/module-extension-sandbox.csv`)
- [x] Field mapping manifest produced (`registry-mapping.csv`, 513 rows)
- [x] Proposed migration list (MIGRATIONS-PROPOSED.md)
- [x] Skills and governing documents reviewed (AUDIT.md section 8)
- [x] ClickUp structure, API limits and webhook method checked (AUDIT.md section 7); board URL format and workspace plan unverified
- [x] Production schema compared with Dev (read-only catalog metadata, approved 2026-12-10; AUDIT.md section 5 "Production comparison")
- [!] Viktor routine inventory. Blocked: not available from this repository
- [!] Existing operating costs. Blocked: no billing access; only cost drivers are listed
- [ ] **Review gate: Garrett reviews AUDIT.md and answers the decisions in section 12**

## Phase 1: foundation and UI shell (approved 2026-12-10; built in Dev, awaiting review)

- [x] `src/integrations/supabase/types.ts`: regenerated from Dev with the Supabase CLI on 2026-12-10 (25 tables the hand-edited file lacked; none lost). Typecheck unchanged at 36 errors, none in Fulfillment files
- [x] Migrations 1.1 to 1.6 written as one file (`20261210100000_fulfillment_foundation.sql`) with a rollback, applied to Dev only
- [x] Synthetic entitlements seeded in Dev on the existing synthetic clients (`dev-seed.sql`). Synthetic FMM and web designer logins created 2026-12-10
- [x] Admin-only Fulfillment section in the client edit dialog (modules and ClickUp mapping)
- [x] `/fulfillment` routes behind the `fulfillment` flag, showing only active modules
- [x] Open ClickUp board link with safe handling of a missing, unverified or invalid mapping
- [x] Tests: website-only, SEO/AEO, AI Visibility alone, ads-only, local-only, custom, disabled, unconfigured (`src/lib/fulfillment/__tests__/modules.test.ts`)
- [x] Tests: role and tenant isolation by direct database access (49 checks), by direct API as each role (139 checks) and in a browser logged in as FMM, web designer, client user and admin. Results and screenshots in `evidence/2026-12-10-permissions/`
- [~] Regression: no existing route, table or policy changed; all 247 pre-existing unit tests pass. Not done: a click-through of existing routes in a browser
- [x] Test 281 passed (was 247). Build passes. Lint 863 errors and typecheck 36 errors, both unchanged from the baseline
- [~] Migration, rollback and known issues delivered. Vercel Preview deployed from the branch on 2026-12-10: its environment and built bundle reference only the Dev project, and a signed-out visit to `/fulfillment` goes to the login page. Not done: a signed-in click-through on the Preview
- [x] Security fix applied to Dev and to production (sign-up role, profile self-edit, seven open tables, page assets)
- [!] `create-user` and `invite-team-member` not run end to end: Dev has no `RESEND_API_KEY`
- [x] Viktor confirmed his access (direct SQL as `postgres`); unaffected by the fix
- [!] First real invite or user creation in production is the live test of the two redeployed functions
- [ ] **Review gate: Garrett approves before Phase 2**

## Phase 2: canonical data and first vertical slice

- [x] Migration 2.0 (policy hardening on shared page tables): done as the security fix, released to Dev and production
- [x] Buyer Question stage taxonomy: five fixed stages (Decision D5); client wording kept as text
- [x] Pages, services, service areas extended; provenance and uniqueness enforced (Dev)
- [x] Buyer questions, evidence, evaluations and typed relations (Dev)
- [x] Buyer Question Map (stage map) and table alternative from the same query
- [x] Read-only client-context and page APIs; MCP tools in Dev (`fulfillment-api`, `fulfillment-mcp`)
- [x] Tests: unauthorized, cross-client, disabled-module (92 API/MCP checks, 37 database checks); one page update visible in every related view; unknown coverage kept apart from confirmed gaps
- [x] Query speed checked at 2,000 questions (12 ms after an access-rule fix; 1.4 s before)
- [~] Not done: real MCP client connection, agent credentials, rate limiting, request log, write paths, AI Visibility tables (2.9), Preview check
- [x] **Review gate: Garrett approved moving to Phase 3 (2026-12-10).** Evidence: `evidence/2026-12-10-phase2/README.md`

## Phase 3: work coordination and QA

Started 2026-12-10 on Garrett's instruction (Phase 2 gate approved; ClickUp destination is `Active Clients`). Dev only.

- [x] Task references, outbox, receipts, QA requests, approvals (migration `20261210160000`, applied to Dev)
- [x] One revocable account per agent (D11); agents see only assigned clients
- [x] API and MCP work tools; worker and webhook receiver deployed to Dev (worker not scheduled, webhook not registered)
- [~] End-to-end path in Clients Sandbox with synthetic records: done up to the ClickUp call. **Blocked:** no ClickUp API token in Dev (D9) and no synthetic client folder in `Active Clients`
- [x] Failure tests: replay, duplicate, timeout, wrong board, cross-client, failed QA, expired approval (83 database, 23 worker, 80 API/MCP checks; timeout and wrong board against a fake ClickUp)
- [~] Legacy task entry points listed with a proposed treatment; none changed or removed. **Still to review with Garrett**
- [~] Not done: `update_client_task`, long-lived agent keys, real MCP client connection, rate limiting, request log
- [x] **Review gate: Garrett approved moving to Phase 4 (2026-12-10).** The items marked [~] above stay open. Evidence: `evidence/2026-12-10-phase3/README.md`

## Phase 4: remaining modules

Started 2026-12-10 on Garrett's instruction. Dev only.

- [x] SEO Workbook and Business Authority Map: records, typed writes, read-only screens with table and map views (migrations `20261210180000`, `20261210190000`, applied to Dev)
- [~] Website Management and Daily Health Log: records, rules and screen built and tested on mock responses (migration `20261210200000`). **Not done:** the existing monitor is not connected; it is external and undocumented. No second monitor was built or scheduled
- [ ] Local SEO and Google Ads: **gated, not built.** Waiting on validated API access and contract scope
- [x] Module-specific MCP tools (13 added, 25 in all, narrow upserts only); routine register (12 routines listed, none started)
- [~] Skills manifest: draft in `skills-manifest.json`; nothing approved for execution
- [~] Not done: editing from the screens (read-only for now); real provider data
- [x] **Review gate: Garrett approved moving to Phase 5 (2026-12-10), Dev only.** The items marked [~] above stay open. Evidence: `evidence/2026-12-10-phase4/README.md`

## Phase 5: integration paths, editing, monitoring, pilot preparation

Started 2026-12-10 on Garrett's instruction. Dev only. Evidence: `evidence/2026-12-11-phase5/README.md`.

- [x] Persistent, revocable agent keys; rate limiting (120 a minute for agents); MCP connection proven with a real client library
- [x] Task lifecycle in SpearlanceOS (edit, assign, comment, complete, history) and client-specific ClickUp board links
- [~] ClickUp round trip: lifecycle proven in the synthetic Clients Sandbox folder through the ClickUp connector. **Proven 2026-12-11:** the worker's own calls for create, edit, assignee set (to none), comment, close and read-back, with `CLICKUP_API_TOKEN` set in Dev (Garrett's personal token, not yet a dedicated integration user; D9). **Not proven:** assigning a real member. **Fixed:** ClickUp answers 401 "Team not authorized" for a list or task the token cannot see; the worker no longer reports that as a refused credential, and a missing list inside a reachable client folder now ends as a dead wrong-board row. Worker not scheduled, webhook not registered. Evidence: `evidence/2026-12-11-clickup-worker/README.md`
- [x] Manual editing for pages, keywords and target pages, buyer questions and coverage, entities, opportunities, business information, domains, tools and accounts; same validation, isolation and audit as agent actions; agent edits never become verified
- [x] Local SEO and Google Ads: tables, tools and screens on synthetic data. Live collection, campaign changes and GBP updates stay gated
- [x] Monitoring: monitored sites, health contract revision 2, 16 check types with frequencies, automation registry with documented / verified active / proposed / paused states (32 routines recorded, none verified active)
- [x] Reporting step for the existing Daily Client Site Check written and proven against Dev with mocked collector output. **Not installed.** The existing schedule is unchanged and no second monitor exists
- [x] Architecture, cost estimate and migration plan for deterministic monitoring (`MONITORING-ARCHITECTURE.md`). No schedule changed
- [x] Dry-run mapping report for the 42 published Duda sites (27 matched, 1 conflict, 1 to review, 13 unmatched; entitlement not confirmed for any)
- [x] TypeScript errors documented (`TYPESCRIPT-ERRORS.md`); health log has no horizontal page scroll at 1280
- [~] Decided 2026-12-10 (AUDIT.md section 12, D12 to D19): a substantive edit resets verification and keeps the history; admins and FMMs with access to the client may edit name, address and phone. Still open: the mapping questions; Viktor's answers on the collector output and key storage
- [x] Pilot client confirmed: O'Hanlon Construction (Garrett, 2026-12-10). Confirmation of the client only; no live import, production change or cutover is approved
- [ ] Dry-run import and reconciliation report for the pilot client
- [ ] Parallel read-only comparison, then bounded approved write pilot
- [ ] Per-client task cutover with fallback flag and rollback runbook
- [ ] Explicit approval for wider rollout

## Phase 6: verification rules for edits, AI Visibility Tracking

Started 2026-12-10 on Garrett's instruction. Dev only. Evidence: `evidence/2026-12-10-phase6/README.md`.

- [x] Owner decisions on editing built: a substantive edit by a person resets a verified record to needs review and keeps the verification history; an administrative change does not; one table holds the rules (`VERIFICATION-RULES.md`); agent rule unchanged. Edit dialogs say what saving does
- [x] Business name, address and phone: admins and FMMs with access to the client could already change them with a reason; tests added for FMM with access, FMM without, client user, web designer, agent and audit
- [~] Open: the "Needs the owner's call" fields in `VERIFICATION-RULES.md` (treated as substantive until decided)
- [x] AI Visibility Tracking: platforms and models, prompt sets, tracked questions, runs (cost hook), observations, brand mentions, citations, monthly reports; standalone (the link to buyer questions is optional); computed overview, trend, citation share and reports (migration `20261212110000`, applied to Dev)
- [x] API and MCP: one read operation and five agent write tools; review of a report and the platform list are people-only
- [x] Screen `/fulfillment/ai-visibility` (read only): summary, trend, share against competitors, tracked questions with a drill-in, monthly reports; loading, empty, error and module-not-active states
- [x] Synthetic seed for Demo Construction Co; module switched on in Dev
- [x] Tests: 35 verification-rule and 68 AI Visibility database checks, 75 API and MCP checks, 18 screen tests; earlier database tests re-run and passed; full frontend suite 853 passed; typecheck at the 36-error baseline with none in Fulfillment files
- [!] Nothing is collected: no provider chosen, no platform approved for paid collection, no collector, no schedule. Needs a decision and separate approval
- [~] Not done: editing AI Visibility records from the screen (read only); a separate verify control for AI records; production
- [ ] **Review gate: Garrett reviews Phase 6 before any production step**

## Phase 10: opportunities, pitches and expert approvals

Dev only. Evidence: `evidence/2026-12-10-phase10/README.md`. Design: `VERIFIED-EXPERTS.md` (Pitches and approvals).

- [x] Opportunity fields (provider, provider id, kind, outlet, request summary and detail, internal notes, learn-more link), unique provider id per client, stages discovered, qualified, closed (migration `20261213140000`, applied to Dev)
- [x] `expert_pitches`: one stage machine (a transition table used by every writer and by a trigger on the table), approval for the exact text (hash), any text change voids it, submission needs a matching hash
- [x] The expert approves on their page; an agent can never approve; staff approve only under an active standing permission (admin or FMM, people only)
- [x] Published placements become media features (provider_reported by an agent, needs_review by a person, never verified), idempotent
- [x] Portal: `list_pitches`, `save_pitch_input`, `approve_pitch` (typed name, exact text), `decline_pitch`; no internal notes, match score, staff names or other experts' pitches
- [x] API and MCP: eight tools; approve-under-permission and withdraw are people only and not tools; approval request opens a linked task when the client has a verified ClickUp mapping (best effort)
- [x] Expert Approvals tab (needs approval, in progress, published, not going ahead), checked in a browser at 1440 and 390 wide against Dev with the synthetic expert Sam Sample
- [x] Staff: Pitches view with summary strip, opportunity columns and form fields, pitches on the expert page
- [x] Tests: 154 database checks, rollback 14, chain 5, 122 HTTP checks, earlier suites re-run, unit tests
- [~] Not done: a browser check of the staff screens (no working Dev staff login; unit tests only); production; link delivery; provider connections
- [ ] **Review gate: Garrett reviews Phase 10 before any production step**

## Phase 11: expert interviews, transcripts and the verified knowledge base

Dev only. Evidence: `evidence/2026-12-11-phase11/README.md`. Design: `VERIFIED-EXPERTS.md` (Phase 11).

- [x] `interview_recording` permission type (superset); private bucket `expert-interviews`; recordings only with the permission, only by people (migration `20261213150000`, applied to Dev)
- [x] `expert_interviews`: transcripts as text (pasted or read from .txt/.vtt/.srt/.md), kept; audio and video deleted after 90 days (`media_delete_after`, people-only purge function, no schedule, "Remove expired audio" button)
- [x] `expert_knowledge_items`: usable only when the team AND the expert both confirmed; text edit clears both; agents propose and edit but never confirm; the expert confirms with a typed name, corrects the wording or rejects
- [x] Pitch drafts can list the statements they rely on; staff see `unverified_knowledge_count` and a warning (a pitch is not blocked)
- [x] Portal: `list_knowledge`, `review_knowledge`; waiting count = pitches plus statements
- [x] API and MCP: seven tools; review, recordings and purge are people only and not tools
- [x] Staff expert panel as tabs; Interviews and Knowledge tabs; expert page tab "Your knowledge"; checked in a browser at 1440 and 390 wide with a working Dev staff login and the synthetic expert Sam Sample
- [x] Tests: database, rollback, chain, HTTP, unit; earlier suites re-run (see the evidence README for totals)
- [~] Not done: automatic transcription (by instruction; the reuse path is documented); production; link delivery; provider connections
- [ ] **Review gate: Garrett reviews Phase 11 before any production step**

## Phase 9: expert page redesign and photos

Started 2026-12-10 on Garrett's instruction. Dev only. Evidence: `evidence/2026-12-10-phase9/README.md`. Design and threat model: `VERIFIED-EXPERTS.md` (Photos).

- [x] Private bucket `expert-media`, table `authority_expert_images`, portal and people functions, record type `expert_image` (migration `20261213130000`, applied to Dev)
- [x] Upload by one-time signed URL; the Edge Function checks the stored object (real size, first bytes) before activation; wrong files are refused and deleted
- [x] Page redesigned: sign-in and setup screens, header band, six tabs (Overview, Profile, Photos, Credentials, Links & features, Approvals), guided first visit using the same forms
- [x] Staff expert page: Photos section with verification control, history and people-only Remove; agents read photos with signed URLs, cannot verify or remove
- [x] Tests: 90 database checks and 9 rollback checks; 77 HTTP checks; the Phase 8 HTTP suite still 93 of 93; full frontend suite 990 passed; typecheck at the 36-error baseline
- [x] Looked at in a browser on localhost against Dev at 1440 and 390 wide (screenshots kept outside the repository)
- [~] Not done: staff upload of photos; image moderation beyond staff review; production
- [ ] **Review gate: Garrett reviews Phase 9 before any production step**

## Phase 8: expert approvals link, password and profile (Step 3 of Verified Expert and Authority Building)

Started 2026-12-10 on Garrett's instruction. Dev only. Evidence: `evidence/2026-12-10-phase8/README.md`. Design and threat model: `VERIFIED-EXPERTS.md` (Expert approvals link).

- [x] One continuous private approvals link per expert, created by trigger, backfilled, never expiring, closed table, token and setup code readable only by admin or the client's FMM (migration `20261213110000`, applied to Dev)
- [x] Two factors: link token plus a password the expert chooses with a one-time setup code; bcrypt cost 12; sessions of 12 hours stored as hashes; lockout after 5 failures in 15 minutes; per-link rate limits (120 reads, 30 writes per rolling hour) in the database
- [x] Public Edge Function `expert-portal` (headers-only transport, generic errors, no logging of secrets), portal functions executable by `service_role` only
- [x] Public page `/expert`: sign-in and setup, welcome flow that doubles as onboarding (submit moves invited to intake_received only), profile, credentials, memberships, profile links, read-only permissions and media features, empty Approvals section; no storage, no Supabase client, no-referrer and noindex
- [x] Writes through the link are self_reported, audited as actor kind `expert`, never verified, no deletes
- [x] Staff Approvals link card (copy link, one-time setup code, password status, reset, replace) and four people-only API operations, not MCP tools
- [x] Tests: 123 database checks and 7 rollback checks; every earlier database test re-run and passed; 93 HTTP checks; 35 new frontend tests; full frontend suite 954 passed; typecheck at the 36-error baseline with none in Fulfillment or expert-portal files
- [~] Not done: a browser check of the page and card; delivery of the link (email, SMS); pitches and the approvals list (empty state only); production
- [ ] **Review gate: Garrett reviews Phase 8 before any production step**

## Phase 7: expert records (Step 2 of Verified Expert and Authority Building)

Started 2026-12-10 on Garrett's instruction. Dev only. Evidence: `evidence/2026-12-10-phase7/README.md`. Design: `VERIFIED-EXPERTS.md`.

- [x] Expert details (one row per expert), permissions granted by an expert, and the services an expert speaks to, as typed tables with tenant keys and closed-by-default RLS (migration `20261213100000`, applied to Dev)
- [x] Credentials gain an evidence address; profile types and media coverage types widened; natural-key and `record_key` upserts for credentials, memberships and media features
- [x] Recording and revoking a permission are people only (API, MCP and database); an agent can save expert records but never verifies and never sets the client-contact link
- [x] Verification control and history cover expert details; history covers permissions; administrative-column rules for expert details
- [x] `fulfillment_expert_overview` (never returns a contact's email or phone) and `fulfillment_expert_has_permission`
- [x] API and MCP: twelve operations, ten tools; `fulfillment-api` and `fulfillment-mcp` v8 deployed to Dev
- [x] Experts view, expert page, and add and edit forms for credentials, memberships and media features, behind `fulfillment_experts` (off by default in the migration; on in Dev)
- [x] Tests: 130 database checks and 13 rollback checks; earlier database tests re-run and passed; 126 API and MCP checks; 66 new frontend tests; full frontend suite 919 passed; typecheck at the 36-error baseline with none in Fulfillment files
- [~] Not done: choosing the client contact on screen (API only); a browser check of the new screens; nothing reads `fulfillment_expert_has_permission` yet (pitching and publishing do not exist)
- [ ] Out of scope for this step: intake forms, interviews, transcripts, knowledge items, pitches, share links, Featured.com, reporting, collectors, schedules
- [ ] **Review gate: Garrett reviews Phase 7 before any production step**
