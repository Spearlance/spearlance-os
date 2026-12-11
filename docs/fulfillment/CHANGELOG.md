# Fulfillment change log

Newest first. Records what changed in the repository and in any environment.

## 2026-12-11: Phase 11 built in Dev (expert interviews, transcripts and the verified knowledge base)

Requested by Garrett. Dev only. Production not contacted. No transcription or AI provider, email, cron job or schedule.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213150000_fulfillment_expert_interviews`: permission type `interview_recording` (superset; `fulfillment_record_expert_permission` re-created from its latest definition); private bucket `expert-interviews` (500 MB, audio and video, no policy for any client role); tables `expert_interviews` (notes and storage path not readable from the table) and `expert_knowledge_items` (generated `is_usable`, guard trigger, one writer `ff_knowledge_apply`); `expert_pitches.knowledge_item_ids`; typed functions for interviews, transcripts, recordings (people only), knowledge proposals, edits, review (people only), lists and purge of expired recordings (people only); `fulfillment_save_pitch_draft` gained an optional list of statements (one signature); `ff_pitch_view` and the pipeline return `knowledge_items` and `unverified_knowledge_count`; portal functions `expert_portal_list_knowledge` and `expert_portal_review_knowledge` (`service_role` only); `ff_portal_profile.waiting_count` now counts pitches plus statements (with `waiting_pitches` and `waiting_knowledge`); record types `expert_interview` and `expert_knowledge_item`; `fulfillment_audit()` no longer copies the transcript or the storage path.
- Deployed `expert-portal` (`list_knowledge`, `review_knowledge`), `fulfillment-api` and `fulfillment-mcp` (seven new MCP tools; `save_pitch_draft` accepts `knowledge_item_ids`; six people-only operations that are not tools).
- Seeded the synthetic interview and knowledge demo (`evidence/2026-12-11-phase11/seed_interviews.sql`). Neither expert's link or password was touched.

**Repository:** migration, rollback and tests, `opsInterviews.ts`, the staff expert panel as tabs (Interviews and Knowledge tabs, wider detail for the Experts table), the pitch panel's statements and warning, the expert page tab "Your knowledge", HTTP tests, unit tests. Three earlier database tests were adjusted: portal (profile keys), images (counts only its own clients) and pitches (new function signature).

**Found on the way:** the images database test and the standalone Phase 9 rollback assume Dev holds no real photo; Alex Example's own photo now exists in Dev (not touched). The standalone Phase 10 rollback is refused while Phase 11 is applied, by design (use the chain).

**Not done:** production; transcription of recordings (the founder-story path is described in `VERIFIED-EXPERTS.md` but not wired up); a schedule for purging expired audio (a person presses the button).

## 2026-12-11: Phase 10 built in Dev (opportunities, pitches and expert approvals)

Requested by Garrett. Dev only. Production not contacted. No external provider (no Featured.com connection of any kind), email, cron job or schedule.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213140000_fulfillment_expert_pitches`: new opportunity columns (provider, kind, outlet, request summary and detail, internal notes, learn-more link) with a partial unique index on (client, provider, provider id) and three new stages (discovered, qualified, closed); table `expert_pitches` with a stage guard trigger, audit, RLS read under Authority; `media_features.pitch_id` and `backlink_id`; task source type `expert_pitch`; the opportunity functions re-created with the new fields (earlier signatures dropped); typed functions to propose a match, save a draft, request approval, approve under a standing permission (people only), record submission and outcome, withdraw (people only), link a task, read the pipeline and read a summary; four portal functions (`service_role` only); `ff_portal_profile` gained `waiting_count`; record type `expert_pitch` for history.
- Deployed `expert-portal` (actions `list_pitches`, `save_pitch_input`, `approve_pitch`, `decline_pitch`; new answer 409 `changed`), `fulfillment-api` and `fulfillment-mcp` (eight new MCP tools; `approve_pitch_under_permission` and `withdraw_pitch` are not tools).
- Seeded the synthetic pitch demo for Demo Construction Co (`evidence/2026-12-10-phase10/seed_pitches.sql`). Neither expert's link or password was touched.

**Repository:** migration, rollback and tests (154 checks; rollback 14; chain 5), `opsPitches.ts`, the expert Approvals tab (`src/components/expert-portal/Approvals.tsx`), the staff Pitches view and opportunity fields, HTTP tests (122 checks), unit tests. The earlier portal database test now expects `waiting_count` in the profile.

**Found and fixed on the way:** the first draft of the migration re-created the edit-guard trigger function from an older definition and broke the people-edit rule of `20261212100000`; the verification-rules test caught it and the migration now extends the latest definition.

**Not done:** production; a browser check of the staff screens (no working Dev staff login); delivery of the link to experts; any provider connection. Details and limits: `evidence/2026-12-10-phase10/README.md`.

## 2026-12-10: Phase 9 built in Dev (expert page redesign with tabs, and photo upload)

Requested by Garrett on 2026-12-10 ("needs tabs, needs a main image and additional images, should look prettier"). Dev only. Production not contacted. No external provider, email, cron job or schedule.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213130000_fulfillment_expert_images`: private Storage bucket `expert-media` (10 MB, jpeg/png/webp, no policy for any client role), table `authority_expert_images` (RLS read under the Authority module, no write grant, audit trigger, agent edit guard, updated_at, partial unique index for one active main photo), five portal functions (`expert_portal_begin_image_upload`, `_get_image_path`, `_confirm_image_upload`, `_update_image`, `_remove_image`; `service_role` only), people function `fulfillment_remove_expert_image`, record type `expert_image` (verification control and history), and supersets of `ff_portal_profile` and `fulfillment_expert_overview` that list the active images.
- Deployed `expert-portal` (new actions `begin_image_upload`, `confirm_image_upload`, `update_image`, `remove_image`; `get_profile` carries `images` with one-hour signed read URLs), `fulfillment-api` and `fulfillment-mcp` (`get_expert` returns signed image URLs; people-only `remove_expert_image`, not an MCP tool).

**Repository:** migration, rollback and tests (90 checks; rollback 9), HTTP tests (77), the redesigned page (`src/pages/ExpertPortal.tsx`, `src/components/expert-portal/*`, `src/lib/expertPortalImages.ts`, `expertPortalProgress.ts`), staff Photos section on the expert page, unit tests. The earlier portal database test was adjusted in two places (the profile now has an `images` section; a link whose expert already chose a password is allowed).

**Not done:** staff upload of photos; production. Details and limits: `evidence/2026-12-10-phase9/README.md`.

## 2026-12-10: Phase 8 built in Dev (expert approvals link, password and profile: Step 3 of Verified Expert and Authority Building)

Requested by Garrett on 2026-12-10. Dev only. Production not contacted. No external provider, email or SMS, no routine, schedule, cron job or webhook started.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213110000_fulfillment_expert_portal`. New closed tables (row-level security on, no policy, no grant to any API role): `expert_portal_links` (token, SHA-256 of the token, one-time setup code, bcrypt password hash, counters), `expert_portal_sessions`, `expert_portal_attempts`, `expert_portal_link_hits`. A trigger creates a link for every new expert; the migration backfilled one for each existing expert.
- Ten public functions (`expert_portal_*`, executable by `service_role` only) and four people functions (`fulfillment_get/regenerate/revoke_expert_portal_link`, `fulfillment_reset_expert_portal_password`, admin or FMM for the client; refused for agents).
- Changed existing objects (additive): `fulfillment_audit()` learned the actor kind `expert` (only with no signed-in user and only when a portal function says so); `fulfillment_expert_overview` also returns `has_portal_link` and `portal_last_used_at`.
- Deployed `expert-portal` (new, no gateway JWT check, service role used only to call the portal functions), `fulfillment-api` and `fulfillment-mcp` (four people-only link operations, not tools).

**Repository:** migration, rollback and tests (123 checks; rollback 7), `supabase/functions/expert-portal`, the public page `/expert`, the staff Approvals link card on the expert page, HTTP tests (93 checks), unit tests (35 new), `VERIFIED-EXPERTS.md` (Expert approvals link, threat model), `vercel.json` headers for `/expert`.

**Production, ClickUp and Vercel deploys:** not touched. Details and limits: `evidence/2026-12-10-phase8/README.md`.

## 2026-12-10: Phase 7 built in Dev (expert records: Step 2 of Verified Expert and Authority Building)

Requested by Garrett on 2026-12-10. Dev only. Production not contacted. No external provider, AI platform or ClickUp call, no routine, schedule, cron job or webhook started.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213100000_fulfillment_expert_records`.
- New: tables `authority_expert_details` (one row per expert), `expert_permissions`, `authority_expert_services`; function set for details, credentials, memberships, media features, expert services, permissions (record and revoke are people only) and two reads (`fulfillment_expert_overview`, `fulfillment_expert_has_permission`); feature flag `fulfillment_experts` (inserted as off, then switched on in Dev).
- Changed existing objects (all additive): `authority_credentials` gained `evidence_url`; the profile-type list gained `author_bio`, `official_bio`, `podcast_profile`, `expert_platform` and the media-coverage list gained `earned_editorial` and `expert_quote` (supersets; existing rows comply); three partial unique indexes on `(client_id, record_key)`; `ff_record_type_info()` and `ff_record_type_for_table()` re-created as supersets so the verification control and the history cover expert details and the history covers permissions; seven administrative-column rules for expert details in `fulfillment_verification_rules`; a trigger on `authority_entities` that stops an expert with expert records from becoming a business. No column, row or policy was removed or rewritten.
- Deployed `fulfillment-api` v8 and `fulfillment-mcp` v8: twelve operations, ten of them MCP tools (recording and revoking a permission are people only and not tools). The profile, verification and history enums were widened to match.
- Seeded synthetic expert records for Demo Construction Co (details, permissions in every state, services, credentials with evidence, a membership, two profiles and two media features of the new types).

**Rules decided in the brief:** an agent can save expert records but never verifies and never sets the client-contact link; only a person records or revokes a permission; a permission is in force only while granted, not revoked, started and not past its end date; a client contact's email and phone are never returned with an expert.

**Repository:** migration with rollback and tests (130 checks; rollback test 13), `opsExperts.ts`, the Experts view and expert page behind `fulfillment_experts` (the Authority screen is unchanged with the flag off), add and edit forms for credentials, memberships and media features, hooks and library with tests (66 new), regenerated `src/integrations/supabase/types.ts`, `VERIFIED-EXPERTS.md`, API tests (126 checks) and seed under `evidence/2026-12-10-phase7/`.

**Production, ClickUp and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase7/README.md`.

## 2026-12-10: Phase 6 built in Dev (verification rules for edits, AI Visibility Tracking)

Requested by Garrett on 2026-12-10 (owner decisions on editing and verification; AI Visibility wanted before the AEO pilot). Dev only. Production not contacted. No external provider or AI platform called, no routine, schedule, cron job or webhook started, nothing activated.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261212100000_fulfillment_verification_rules` and `20261212110000_fulfillment_ai_visibility`.
- Changed existing objects: `ff_agent_edit_demotes_verified()` replaced (same name and triggers; it now also resets a verified record when a person makes a substantive change, and writes each reset to `fulfillment_verifications`; an agent's rule is the same). `ff_record_type_for_table()` is new. Two existing database test fixtures were adjusted (one no longer depends on row order). No column, policy or row was removed.
- New: nine tables (`fulfillment_verification_rules`, `ai_platforms`, `ai_prompt_sets`, `ai_tracked_questions`, `ai_visibility_runs`, `ai_query_observations`, `ai_brand_mentions`, `ai_citations`, `ai_visibility_reports`), ten typed write and read functions, two internal figure functions. Observations, mentions and citations cannot be updated.
- Deployed `fulfillment-api` v7 and `fulfillment-mcp` v7 (six AI Visibility tools added; the other two AI operations are people-only and not offered as tools). `fulfillment-worker` unchanged. No secret added. No schedule added.
- Seeded synthetic AI Visibility data for Demo Construction Co (96 observations, four months, four platforms, three competitors) and switched the module on for it. Six platform rows seeded, none approved for paid collection.

**Rules decided:** a person's substantive edit to a verified record resets it to needs review and keeps the earlier verification history; an administrative change does not; the list is one table. FMMs with access to the client may already change business name, address and phone (with a reason); tests added. See `VERIFICATION-RULES.md`.

**Repository:** two migrations with rollbacks and tests, `opsAiVisibility.ts`, the `/fulfillment/ai-visibility` screen (read only) with hook and tests, regenerated `src/integrations/supabase/types.ts`, `VERIFICATION-RULES.md`, API tests and seed under `evidence/2026-12-10-phase6/`. Existing files touched: `core.ts` (one import and one registration), `FulfillmentModule.tsx` and its test, `EditDialog.tsx`, `VerificationControl.tsx`, `RecordEdits.test.tsx`, `types.ts`.

**Production, ClickUp and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase6/README.md`.
## 2026-12-10: PR #62 opened as a draft and cleaned up; review decisions recorded

Requested by Garrett on 2026-12-10 (open the PR, then the review instructions of the same day). Dev only.

**Repository (branch `claude/adoring-fermi-qtfo7a`, draft PR #62):**

- 89 screenshots (about 69 MB) removed from `docs/fulfillment/evidence/` and stored in Google Drive; `evidence/SCREENSHOTS.md` lists them and links the folders. Text evidence, test scripts and results stay in the repository.
- Client names in `seed_routine_inventory.sql` and `MONITORING-ARCHITECTURE.md` replaced with "Client A" to "Client G" (12 routines). The Duda mapping dry run still names real clients and sites: it is the review document for D13.
- `src/integrations/supabase/types.ts` regenerated from Dev with the Supabase CLI. Five test fixtures and the website page column list updated for columns the hand-edited file had missed.
- Test run made clean: `src/test/setup.ts` supplies an in-memory storage where the runtime's own is unusable (Node 25), which removes four unhandled errors; the per-test time limit is 20 seconds, because the largest screen tests took 6 to 10 seconds on a busy machine. 832 of 832 pass with exit code 0, two runs in a row after the change.
- A compiled Python file removed from the Phase 4 evidence.
- Decisions D9, D10 and D12 to D19 recorded in `AUDIT.md` section 12.

**Dev Supabase (`zlljsdaxsggkasvympku`):** the same 12 routines in `automation_routines` relabelled in place to match the seed (key, name and descriptive fields). They had no run history. The audit log keeps the earlier values.

**Google Drive:** new folder "SpearlanceOS Fulfillment Evidence" in Garrett's My Drive with five subfolders and the 89 screenshots. Not shared with anyone.

**Vercel:** one Preview deployment of the branch. Its environment and built bundle reference only the Dev project. Production deployment not touched.

**Production Supabase and ClickUp:** not touched.

## 2026-12-11: Phase 5 built in Dev (agent access, editing, Local SEO and Ads, monitoring and registry)

Requested by Garrett on 2026-12-10 (Phase 5 decisions and the monitoring inventory message). Dev only. Production: one read-only query of the client list for the Duda mapping dry run; no writes. No routine started, scheduled or changed.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261211090000`, `20261211100000_fulfillment_access_and_lifecycle`, `20261211110000_fulfillment_manual_edits`, `20261211120000_fulfillment_local_seo_google_ads` and `20261211130000_fulfillment_monitoring_registry`.
- Changed existing objects: `fulfillment_audit()` replaced (records whether a person or an agent acted; hides sensitive columns); `fulfillment_audit_log` gained `actor_kind`; audit triggers added to 30 tables, including the older `website_pages`, `marketing_tools` and `client_locations` (these three use a non-blocking variant that skips bookkeeping-only updates); edit-guard triggers on 17 tables; `verified_by` added to 17 tables; verification columns added to `marketing_tools`; `buyer_question_evaluations` columns and constraints; view `buyer_question_current`; `keyword_target_pages` gained `id`; `website_health_checks` gained coverage, collection and recovery columns; `automation_routines` gained 20 registry columns; `fulfillment_record_health_check` and `fulfillment_report_routine_run` replaced with wider signatures (old inputs still accepted). The `duda-daily-monitor` entry now documents its real schedule (7:30 AM Eastern daily); `website-health-daily` is marked superseded and stays proposed. No existing column, policy or row was removed.
- Deployed `fulfillment-api` and `fulfillment-mcp` (now with editing, Local SEO, Google Ads and monitoring operations; both check their own keys and tokens). `fulfillment-worker` stays on version 2. No secret added. No schedule added.
- Seeded synthetic Local SEO and Google Ads data for Demo Construction Co and switched those two modules on for it; all seven modules are now available in the Dev catalogue. Loaded the routine inventory (32 routines; none verified active).
- Demo Construction Co's ClickUp mapping now points at the real synthetic folder in Clients Sandbox. One ClickUp member row added for task assignment. A temporary synthetic admin exists until Phase 5 testing ends.

**ClickUp:** one synthetic test task (closed) in the synthetic folder in Clients Sandbox. No real client folder touched. No webhook registered.

**Repository:** five migrations with rollbacks and tests; three operation modules; health rules for entry points, coverage and collection; the reporting step under `tools/site-check-reporter/` (not installed); edit forms, Local SEO, Google Ads, monitoring and registry screens; documents `AGENT-CONNECTION.md`, `MONITORING-ARCHITECTURE.md`, `HEALTH-REPORTING-CONTRACT.md` (revision 2), `TYPESCRIPT-ERRORS.md`. Existing files touched: `core.ts`, `healthEvaluator.ts`, `outboxWorker.ts`, `fulfillment-api/index.ts` (CORS), `App.tsx` (one route), `FulfillmentModule.tsx`, `FulfillmentOverview.tsx`, the Work panel and the Website, SEO, Buyer Question and Authority screens (edit controls added), four earlier database tests (fixtures only).

**Production and Vercel:** not changed.

Results and limits: `evidence/2026-12-11-phase5/README.md`.

## 2026-12-10: Phase 4 built in Dev (SEO Workbook, Authority Map, Website Management)

Requested by Garrett on 2026-12-10 ("Let's do Phase 4"), which also approved the Phase 3 gate. Dev only; production not contacted; nothing written to ClickUp; no routine started or scheduled.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261210180000_fulfillment_seo_workbook`, `20261210190000_fulfillment_authority_map` and `20261210200000_fulfillment_website_management`: 32 new tables, typed write functions, one graph function, 12 routines listed in the register.
- Changed existing objects: nullable columns, constraints and indexes added to `serp_snapshots`, `competitors`, `seo_reports` and `marketing_tools`; three added read policies (competitors, SEO reports, SERP snapshots) for fulfillment SEO callers; the `fulfillment_task_refs_source` check widened to the new record types; `fulfillment_create_task` replaced with the same signature (it now checks the source record belongs to the client). No existing column, policy or row was removed.
- Deployed `fulfillment-api` v3 and `fulfillment-mcp` v3 (13 operations added). No other function changed. No secret added. No schedule added.
- Seeded synthetic SEO, authority and website records for Demo Construction Co and switched its Authority module to active. Rows left by the API test were removed afterwards, and a test-written "last run" on the Daily Duda monitor register entry was reset.

**Repository:** three migrations with rollbacks and a test, health rules with unit tests, service operations, three read-only screens, hand-added types, a draft skills manifest. Existing files touched: `core.ts`, `fulfillment-mcp/index.ts`, `types.ts`, `FulfillmentModule.tsx` (new branches only) and `useBuyerQuestionMap.ts` (two helpers exported).

**Not built:** Local SEO and Google Ads (gated on API access and contract scope).

**Production, ClickUp and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase4/README.md`.

## 2026-12-10: Phase 3 built in Dev (work coordination and QA)

Requested by Garrett on 2026-12-10 ("move on to Phase 3. Use Active Clients"). Dev only; production not contacted; nothing written to ClickUp.

**Decision recorded:** D6, ClickUp destination is the `Active Clients` structure (one folder per client, one list per service).

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261210160000_fulfillment_work_coordination`: nine new tables, typed write functions, worker functions. Changed existing objects: `can_access_fulfillment` now also accepts an active agent assigned to the client; two read policies (module catalogue, journey stages) now also admit agents; two added read policies let agents read assigned clients' pages and services.
- Deployed `fulfillment-api` v2 and `fulfillment-mcp` v2 (work operations added) and two new functions, `fulfillment-worker` and `clickup-webhook`. No other function changed. No secret added. No schedule added.
- Created three synthetic agent accounts, a fake (labelled) ClickUp mapping for Demo Construction Co and six synthetic tasks. A temporary synthetic admin was created and deleted.

**Repository:** migration, rollback, test, service layer, worker logic with unit tests, two new functions, `config.toml` entries, the Work panel, hand-added types.

**Production, ClickUp and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase3/README.md`.

## 2026-12-10: agent sign-in decided (D11)

Garrett agreed: one separate, revocable account per agent; no shared key. Recorded in `AUDIT.md` section 12. Nothing built or changed in any environment.

## 2026-12-10: Phase 2 built in Dev (canonical data, read-only API and MCP, Buyer Question Map)

Requested by Garrett on 2026-12-10. Dev only; production not contacted.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261210140000_fulfillment_canonical_data`: new nullable columns and keys on `website_pages`, `services`, `client_locations`; 12 new tables and one view for service areas, buyer questions, evidence, evaluations and relations. Existing columns, policies and triggers unchanged.
- Loaded synthetic data (`supabase/seeds/fulfillment_phase2_synthetic.sql`).
- Deployed two new Edge Functions: `fulfillment-api` and `fulfillment-mcp` (read-only, sign-in required). No existing function changed.
- Temporary: a synthetic admin and client user (created, then deleted); the AEO module on Demo Construction Co paused for one test run, then set back to active.

**Repository:** migration, rollback, test, seed, service layer and two functions, the Buyer Question Map screen, hand-added types, two `config.toml` entries. `FulfillmentModule.tsx` now shows the new screen for the AEO module only. The Phase 1 isolation test fixture now sets roles through app metadata.

**Production and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase2/README.md`.

## 2026-12-10: security fix released to production

Approved by Garrett on 2026-12-10 (read-only production checks, then apply).

**Production Supabase (`chikljxwgiskyjsnjelf`):**

- Read-only: catalog queries, role counts, API log queries, function source reads.
- Deployed `create-user` and `invite-team-member` (version 12 to 13).
- Applied `20261210120000_security_hardening` and recorded it in the migration history. Two check users were created and deleted inside the migration transaction.
- Nothing else changed: no data, no flags, no schedules, no other functions. The Fulfillment tables and flag are **not** in production.

**Repository:** migration moved from `gated/` to `supabase/migrations/`; `SECURITY-FIX-PROPOSED.md` and `PHASE-CHECKLIST.md` updated.

**Vercel:** not touched. The fix needs no frontend change.

Details and what was not verified: `SECURITY-FIX-PROPOSED.md`.

## 2026-12-10: security fix applied in Dev; permission tests; SEO writer inventory

Approved by Garrett on 2026-12-10, Dev only: apply the security fix, create FMM and web designer test accounts, test permissions by browser and API. Production approval not given and production not contacted.

**Repository:**

- `supabase/functions/create-user/index.ts`, `supabase/functions/invite-team-member/index.ts`: role also passed as app metadata (one line each). Existing files.
- `supabase/migrations/gated/20261210120000_security_hardening.sql`: header updated; SQL unchanged. Stays in `gated/`.
- New: `SEO-TABLE-WRITERS.md`, `evidence/2026-12-10-permissions/` (results, 26 screenshots, three test scripts).
- Updated: `SECURITY-FIX-PROPOSED.md`, `PHASE-CHECKLIST.md`.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Deployed `create-user` and `invite-team-member` (version 11 to 12). Deployed source was compared with the repo first; the role line is the only difference.
- Applied `20261210120000_security_hardening` and recorded it in the migration history.
- Created four synthetic users; kept the FMM and web designer (`zz-ff-fmm@`, `zz-ff-designer@fulfillment-test.invalid`, assigned to Demo Construction Co), deleted the admin and client user after testing.
- Set `website_url` on the synthetic client Demo Construction Co (`https://demo-construction.invalid`) so a test could reach the permission rule.
- Created and deleted: two sign-up probe accounts; one module row and one board link on Sunshine Dental written by a test-script mistake. The fulfillment audit log keeps entries for the test writes (it cannot be edited).
- One confirmation email was sent by Dev to `zz-fulfillment-probe-before@spearlance.com` (not a real mailbox, as far as known).
- New network environment `spearlance-os` for this session, allowing only the Dev host.

**Results:** 139 of 139 direct API checks and 14 of 14 legitimate-flow checks passed; browser behaviour as designed for all four roles. Not run: the two user-creation functions end to end (Dev lacks `RESEND_API_KEY`), and the post-fix sign-up over the public endpoint (Dev email rate limit; verified at database level instead).

**New concerns recorded, not acted on:** six unauthenticated functions that write with the service key; a Dev scheduled job that calls production daily; see `SEO-TABLE-WRITERS.md`.

## 2026-12-10: Phase 1 built in Dev; security fix drafted

Approved by Garrett on 2026-12-10: the Phase 1 scope, and drafting (not applying) the security fix.

**Repository:**

- Migration `supabase/migrations/20261210100000_fulfillment_foundation.sql`, its rollback in `down/`, and an isolation test in `tests/`.
- New: `src/lib/fulfillment/modules.ts`, `src/hooks/useFulfillmentModules.ts`, `src/components/fulfillment/` (guard, ClickUp board link), `src/pages/fulfillment/` (overview, module shell), `src/components/admin/FulfillmentModulesSection.tsx`, tests beside them.
- Edited: `src/App.tsx` (two routes), `src/components/AppSidebar.tsx` (one group), `src/components/admin/EditClientDialog.tsx` (mounts the section), `src/integrations/supabase/types.ts` (new tables and functions added by hand).
- Held, not applied: `supabase/migrations/gated/20261210120000_security_hardening.sql`, its rollback, and `SECURITY-FIX-PROPOSED.md`.
- `docs/fulfillment/dev-seed.sql`.

Everything new is hidden unless the `fulfillment` feature flag is on. The flag row does not exist in production, so production behaviour is unchanged even if this code is deployed there.

**Dev Supabase (`zlljsdaxsggkasvympku`), writes:**

1. Applied `20261210100000_fulfillment_foundation` (four new tables, five new functions, one feature flag row, recorded in the migration history). No existing object changed.
2. Seed: `fulfillment` flag turned on; six entitlement rows on the synthetic clients Demo Construction Co and Sunshine Dental.
3. Three test runs inside transactions that were rolled back (the Phase 1 isolation test, and the security draft with its checks, twice). Verified nothing was left behind.

**Production Supabase:** not touched.

**Not done in Phase 1, and why:** see the `[~]` items in `PHASE-CHECKLIST.md`.

## 2026-12-10: Decisions recorded and production comparison

**Repository:** `AUDIT.md` (production comparison added to section 5; D1, D3, D5, D7 and blockers B1, B3 updated), `MIGRATIONS-PROPOSED.md` (2.5 unblocked), `registry-mapping.csv` and `source/build_mapping.py` (`Buyer Stage` is the canonical stage), `PHASE-CHECKLIST.md`. Documentation only.

**Production Supabase (`chikljxwgiskyjsnjelf`):** read-only catalog metadata queries, approved by Garrett under D3 and D7: table names, column definitions, policies, grants, triggers, scheduled jobs, migration versions, function definitions. No row data read. No writes, migrations, deployments or function calls.

**Dev Supabase (`zlljsdaxsggkasvympku`):** the same read-only queries, for comparison. No writes.

**Decisions recorded (Garrett, 2026-12-10):**

- D1: web designers do not get Fulfillment. Admin and FMM only.
- D3: approved as recommended. Read-only production check first (done), then a separate fix migration through Dev. The migration is not yet written and needs its own approval before it is applied.
- D5: the five buyer stages are fixed.
- D6: ClickUp destination to be determined.
- D7: approved (done).

## 2026-12-10: Phase 0 audit extended

**Repository:** `AUDIT.md` gained a reuse inventory, the confirmed module list, ClickUp integration architecture, MCP server evaluation, agent execution workflow, automation dependencies and cost estimates. `MIGRATIONS-PROPOSED.md` updated to match. Documentation only.

**Environments:** no access to Dev or production in this update.

**Decisions recorded (Garrett, 2026-12-10):**

- Seven modules, each independently enabled per client: Website Management, SEO Workbook, AEO Buyer Question Map, Business Authority Map, AI Visibility Tracking, Local SEO / Google Business Profile Management, Google Ads Management. AI Visibility can be sold standalone. Local SEO and Google Ads are accommodated now and built later.
- SpearlanceOS is the source of truth for client intelligence, fulfillment data, research, reporting and execution evidence. ClickUp becomes the primary task platform. No two-way synchronization.
- Store ClickUp workspace, folder, list and board identifiers per client. Tasks eventually opens the client's ClickUp board. Internal Tasks stay until the integration is validated and historical records are handled.
- Network-style visualizations plus searchable table views for the Buyer Question Map and the Business Authority Map.
- Agent-first: every new capability supports programmatic access. A dedicated MCP server is to be evaluated.
- Deterministic work by scripts and backend functions; agents for reasoning, creation, implementation and QA.
- Dev-first release, staff-only Phase 1, admin-controlled entitlements, O'Hanlon Construction as proposed pilot.

## 2026-12-09: Phase 0 audit

**Repository (branch `claude/adoring-fermi-qtfo7a`):** added `docs/fulfillment/` only.

- `GAMEPLAN.md`: the roadmap, as provided.
- `AUDIT.md`: repo-grounded audit and proposed implementation plan.
- `TASK-CONSUMERS.md`: inventory of everything that uses the internal task system.
- `MIGRATIONS-PROPOSED.md`: proposed migrations by phase. No SQL written.
- `registry-mapping.csv`: 513 registry fields mapped to target tables and columns.
- `source/registry-rc2.csv`, `source/module-extension-sandbox.csv`: read-only extracts of the Master Field Registry (candidate rc.2).
- `source/build_mapping.py`: script that generates the mapping from the extracts.
- `PHASE-CHECKLIST.md`, `CHANGELOG.md`.

**Application code:** none changed.

**Dev Supabase (`zlljsdaxsggkasvympku`):** read-only catalog queries (tables, columns, policies, functions, grants, cron, storage buckets, migration history). No writes, no migrations, no seeds, no function calls.

**Production Supabase (`chikljxwgiskyjsnjelf`):** not queried. The only contact was the project list returned by the Supabase connector.

**Google Drive / Sheets:** read only. **ClickUp:** read only. **Vercel:** not touched.

**Decisions recorded (handoff of 2026-12-09):**

1. Admin and FMM roles access Fulfillment for assigned clients. Only admins enable or disable modules.
2. Staff-only in Phase 1. Client and portal-only access denied, with the permission design leaving room for later client access.
3. Registry source of truth is the Google Drive registry and shared Skills folder.
4. Synthetic clients and users in Dev. No sensitive production records copied to Dev.
5. Viktor routine inventory required before any automation is duplicated or replaced.
6. Existing Tasks stay. Open ClickUp board link added inside Fulfillment once the mapping exists. No cutover until validated.
7. O'Hanlon Construction is the proposed pilot; a live pilot needs separate confirmation.
