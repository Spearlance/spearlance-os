# Phase 7 evidence: expert records, Step 2 of Verified Expert and Authority Building (Dev only)

> No screenshots are kept in the repository.

Date: 2026-12-10. Environment: Dev Supabase `zlljsdaxsggkasvympku`.
Production: not contacted. No external provider, AI platform, ClickUp or Vercel call was made.
No routine, schedule, cron job or webhook was started. Nothing was activated outside Dev.
Synthetic data only. Plain-language description of the design: `docs/fulfillment/VERIFIED-EXPERTS.md`.

## What was built

| Piece | Where |
|---|---|
| Tables `authority_expert_details` (one row per expert), `expert_permissions`, `authority_expert_services`; `authority_credentials.evidence_url`; two widened value lists; three partial unique indexes on `record_key`; feature flag `fulfillment_experts` | migration `20261213100000_fulfillment_expert_records` (+ down, + tests) |
| Typed writes: save details, upsert and update credential, upsert and update membership, upsert and update media feature, set expert services, record and revoke permission (people only); reads: `fulfillment_expert_overview`, `fulfillment_expert_has_permission` | same migration |
| Verification control and record history cover expert details; history covers permissions (`ff_record_type_info` and `ff_record_type_for_table` re-created as supersets; administrative-column rules for expert details) | same migration |
| Twelve API operations and ten MCP tools (the two permission operations are people only and not offered as tools) | `supabase/functions/_shared/fulfillment/opsExperts.ts`, wired in `core.ts`; profile, verification and history enums widened in `core.ts` and `opsEdits.ts` |
| Experts view, expert page (profile and bio, profiles, credentials, memberships, permissions, services, media features), add and edit forms on the Credentials, Memberships and Media features tabs, all behind the flag | `src/components/fulfillment/authority/experts/`, `AuthorityRecords.tsx`, `BusinessAuthorityMap.tsx`, `src/hooks/useExperts.ts`, `src/lib/fulfillment/experts.ts` |
| Synthetic seed for Demo Construction Co | `seed_expert_records.sql` |

## Applied to Dev

- Migration `20261213100000_fulfillment_expert_records` applied and recorded in `supabase_migrations.schema_migrations`.
- `fulfillment-api` v8 and `fulfillment-mcp` v8 deployed (`--no-verify-jwt`, as before). `fulfillment-worker` unchanged (v2).
- Flag `fulfillment_experts` set to `enabled = true` in Dev only (the migration inserts it as false).
- Seed applied for Demo Construction Co: details for its two experts, five permissions (in force, expiring, expired, revoked, off-limits topic), four service links, four credentials with three evidence addresses, one membership, two profiles of the new types, two media features of the new coverage types.
- Regenerated `src/integrations/supabase/types.ts` from Dev (376 lines added, none removed).

## Checks run and results

| Check | Where it ran | Result |
|---|---|---|
| Database test for this migration (`tests/20261213100000_fulfillment_expert_records.test.sql`): structure, one details row per expert, details refused for a business (function and table), field limits, normalization, tenant isolation for admin, FMM, agent, client user, web designer and anonymous, module paused, no direct write path, agent rules (cannot verify, cannot set the contact, cannot record or revoke), verification reset rules, permission in force, expired and revoked, one active grant, widened lists accept new values and reject junk, idempotent upserts by natural key and by `record_key`, conflicts, contact privacy in the overview, cascades, audit | Dev, rolled back | 130 of 130 |
| Down migration (`down/...down.sql`, test `tests/...down.test.sql`, runner `run_down_test.py`) applied inside a transaction on Dev's current data, then rolled back | Dev | 13 of 13 |
| Earlier database tests re-run after the migration: foundation 48, canonical data 37, work coordination 83, Phase 4 modules 79, access and lifecycle 93, manual edits 115, Local SEO and Google Ads 123, monitoring registry 100, verification rules 35, AI Visibility 68 | Dev, rolled back | all passed |
| API and MCP tests over HTTP as admin, FMM, agent, client user (`api_tests.py`, `api-results.json`); includes a check that nothing is left behind | Dev, live, deployed `fulfillment-api` v8 and `fulfillment-mcp` v8 | 126 of 126 |
| Frontend unit tests: `lib/fulfillment/__tests__/experts.test.ts` 19, `components/fulfillment/__tests__/Experts.test.tsx` 47 | local | passed |
| Whole frontend suite | local | 919 of 919 in 66 files, exit 0, with dummy `VITE_SUPABASE_*` values (the worktree has no `.env`) |
| `tsc --noEmit -p tsconfig.app.json` | local | 36 errors, none in a Fulfillment file (the baseline) |

## Where the build went beyond the brief

| Addition | Why |
|---|---|
| `expert_permissions.revoked_reason` | The brief names `revoked_at` and `revoked_by`; a reason makes the history readable. Optional. |
| Partial unique indexes on `(client_id, record_key)` for credentials, memberships and media features | "Idempotent upserts by `record_key`" needs the key to be unique. Dev had no duplicates. A client with duplicate non-null keys would make the migration fail loudly rather than guess. |
| Helpers `ff_patch_url`, `ff_require_expert_entity`, `ff_keep_expert_entity_type` and two triggers | Normalizing addresses like sibling columns; refusing expert-only rows for a business; stopping an expert with expert records from being turned into a business. |
| `fulfillment_expert_overview` is `SECURITY DEFINER` (reads with explicit client filters after checking access and module) | So contact names can be limited to people while agents still get the rest; it never selects a contact's email or phone. |
| History type `expert_permission` (not verifiable) and `expert_details` (verifiable) | The brief asks for the verification control and history to cover expert details; permissions have history only. |
| `expert_details` and `expert_permission` added to the verification and history enums of the API; the four profile types added to `PROFILE_TYPES` in `core.ts`, `opsEdits.ts` and `src/lib/fulfillment/edits.ts` | Otherwise the widened lists would not be reachable through the API or the profile form. |
| `EditDialog` prop `hideVerificationNote`, and `useOptionalFeatureFlag` in `FeatureFlagContext.tsx` | A permission is not verified, so the "goes back to needs review" note would mislead; the Authority screen must work without a flag provider and look unchanged when the flag is off. |
| Operations name the expert `entity_id` (not `expert_id`) | Same as `upsert_authority_profile`. |

## Defects found by these checks

| Defect | Status |
|---|---|
| A blank publication name was accepted for a media feature (the table only has NOT NULL) | Fixed in the function (1 to 200 characters); covered by the database and API tests |
| Clearing the scope note of a `topics_off_limits` permission would have passed the "scope required" check | Fixed; covered by a database check |
| The first version of the screen tests did not switch tabs (Radix tabs switch on mouse down), so two "flag off" checks passed without checking anything | Fixed with a tab-opening helper; the checks now look at the open tab |

## Not done, and not proven

- The screens were checked with unit tests on mock responses. They were not opened in a browser against Dev (no dev server was started, by instruction).
- Choosing the client contact for an expert is not on screen: a person can set it through the API (`save_expert_details` with `client_contact_id`), and the screen shows the linked contact's name.
- No permission is enforced anywhere yet: nothing reads `fulfillment_expert_has_permission` (pitching, publishing and quoting do not exist yet). Step 2 only records the permission.
- Adding or changing a credential's evidence address counts as a substantive change, so it resets a verified credential to needs review. Make it administrative in `fulfillment_verification_rules` if that is too strict.
- Intake forms, interviews, transcripts, knowledge items, pitches, share links, Featured.com, reporting, collectors, schedules: out of scope.
- Production: nothing was applied or deployed. The migration, the two functions and the flag need separate approval there.

## Left in Dev

- Migration `20261213100000`, recorded in the migration history; `fulfillment_experts` enabled.
- `fulfillment-api` v8, `fulfillment-mcp` v8.
- The Demo Construction Co seed above. The database tests roll back and leave nothing; the API test created and removed its own synthetic clients and people ("zz p7 ...") and its audit and verification rows (the last check confirms none are left).
