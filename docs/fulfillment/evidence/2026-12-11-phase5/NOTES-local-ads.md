# Phase 5 notes: Local SEO and Google Ads (database and service layer)

Scope: tables, write functions, service operations and agent tools for `local_seo` and `google_ads`, on synthetic data. Nothing calls Google. Nothing publishes a post, edits a listing, or changes a campaign or a budget. Every write records what a collector or a person supplied.

## Files

- `supabase/migrations/20261211120000_fulfillment_local_seo_google_ads.sql` (13 tables, 12 functions)
- `supabase/migrations/down/20261211120000_fulfillment_local_seo_google_ads.down.sql`
- `supabase/migrations/tests/20261211120000_fulfillment_local_seo_google_ads.test.sql` (123 checks)
- `supabase/functions/_shared/fulfillment/opsLocalAds.ts` (`localAdsOps`: 14 operations, 12 agent tools)
- `docs/fulfillment/evidence/2026-12-11-phase5/seed_local_ads.sql`

## What was and was not run

Run, on a throwaway local Postgres 16 with a STUB base schema (stub `auth`, `clients`, `profiles`, `website_pages`, `services`, `client_locations`, `marketing_tools`; real extracts of the module catalogue, module guard, agents, caller kind, audit, `ff_fail`, `service_areas`, `keywords`, `maps_listings`, `ff_require_module`, `ff_verification_for_caller`):

- migration up, up again, down, up after down: all clean; 13 tables and 12 functions; grants and one read policy per table confirmed
- test file: all 123 checks passed, rolled back
- seed: refused without the demo client; ran clean with stubbed demo rows; second run changed nothing
- `opsLocalAds.ts`: esbuild bundle clean; `tsc --strict` clean (against the local zod 3.25, not 3.23.8); a Node smoke test of schemas and handlers with fake helpers; every column list and every RPC argument name checked against the local database

Not run: anything on Supabase Dev or Prod; the full Phase 1 to 4 migration chain; Deno type-check; the edge function. The stub schema is narrower than the real one, so a real column or trigger that differs from the stub would not have shown up.

## The lead must decide or do

1. **Modules are still marked not available.** `fulfillment_modules.is_available` is false for both modules and the guard refuses `state = 'active'` while it is. The migration does not change that. The test flips it inside its own transaction. The seed flips it on Dev, which is a global change (all Dev clients), and says so at the top with the undo statements. Promotion to prod needs an explicit owner decision.
2. Register `localAdsOps` in `EXTENSION_FACTORIES` in `core.ts`, and regenerate `src/integrations/supabase/types.ts`. Neither file was touched.
3. Task links: `fulfillment_task_refs_source` and `fulfillment_create_task` were not altered. Natural sources to add: `gbp_profiles`, `gbp_posts`, `ads_campaigns`, `ads_change_proposals`.
4. The seed assumes the Phase 2 and Phase 4 seeds ran (pages by `page_path`, service areas by name, keyword by text, Maps listing by place id). Missing rows only leave links empty.

## Design decisions

- **Change proposals, not receipts.** The table is `ads_change_proposals` (proposed, approved, rejected, applied, cancelled). "Applied" is a person's record of a change they made by hand, with evidence notes, a completion date and an optional link.
- **People approve; agents propose.** Agents cannot approve or reject a post, record a post as published, decide an ads change, or record one as applied. The database refuses; the service refuses first. `decide_ads_change` and `record_ads_change_applied` are operations but not agent tools.
- **A proposer cannot approve their own proposal** (same rule as `fulfillment_decide_approval`). One `IF` in `fulfillment_decide_ads_change`; easy to remove if a one-person team needs it.
- **Spend needs a second yes.** A change that can raise spend is flagged `requires_spend_approval`. It is flagged unless the type is `negative_keyword`, `creative` or `landing_page`, or a status change to paused. A caller can add the flag, never remove it. Approving a flagged change needs `_confirm_spend = true`, otherwise `APPROVAL_REQUIRED`. It is not tied to `approval_records` because that needs a task reference.
- **Extra operation: `cancel_ads_change`.** An agent may cancel only its own proposal and only while proposed; people may also cancel an approved one.
- **Account access state.** Agents can set `not_requested`, `requested`, `unknown` only. `read_only` and `managed` are a person's statement.
- **Customer id** is exactly 10 digits; dashes and spaces are stripped on the way in.
- **Rank runs are keyed on keyword text** (normalised) plus date plus grid, with an optional `keyword_id`, so a client with Local SEO but no SEO Workbook still works. Up to 15 by 15 (225 points). Recording the same run again replaces its points. A point with no rank means "not found".
- **Same-day ads figures replace**, per campaign per day. GBP monthly figures: sent values replace, omitted values are kept.
- **GBP post states** are draft, ready_for_review, approved, published, rejected. Editing a post sends it back to draft; approved and published posts cannot be edited.
- **Audit triggers** on `gbp_profiles`, `gbp_posts`, `ads_accounts`, `ads_campaigns`, `ads_change_proposals`. Not on the bulk measurement tables. Grid points carry no per-point provenance; the run does.
- Existing tables are linked, never altered: `maps_listings`, `client_locations`, `marketing_tools`, `service_areas`, `website_pages`, `keywords`.

## Registry fields (module-extension-sandbox.csv: 71 rows for these lists)

- **65 mapped** to a column or join table. Stored in a typed form rather than as text: Geo Grid Size (`grid_rows`, `grid_cols`), Geo Grid Spacing (`grid_spacing_m`), GBP Business Hours (`hours_observed` jsonb), GBP Additional Categories (text array), Ads Change Before and After (jsonb objects). Average Position is worked out from the points, not taken from the provider. Google Place ID is kept on the profile as well as on the linked Maps listing.
- **2 replaced:** Ads Period Start and Ads Period End. Figures are stored per day (`snapshot_date`); a period is a sum over days.
- **2 deferred:**
  - Related Business Citations (would be a `gbp_profile_citations` join table)
  - Reviews: Reviewed Google Profile (would be `authority_reviews.gbp_profile_id`; that table was off limits, and a review already reaches its profile through the shared `maps_listing_id`)
- **2 not applicable:** the "Shared task membership" rows for Local SEO Reviews and Google Ads Landing Pages (a list-membership rule, not a field).

Also deferred, not registry rows: account-level ads figures (`campaign_id` is required), GBP post states Failed and Expired, per-point provenance.

## Things I am less sure of

- `pg_column_size(...) <= 4096` CHECKs on jsonb follow the existing pattern but measure stored size; the functions pre-check text length (3500) so a caller gets a clear message first.
- `ON DELETE SET NULL (column)` needs Postgres 15 or later (already used by Phase 4).
- The seed inserts straight into audited tables with no signed-in user; on the local database the audit trigger accepted that (14 audit rows). Not checked on Dev.
- The seed has five posts (one per state) rather than four.
