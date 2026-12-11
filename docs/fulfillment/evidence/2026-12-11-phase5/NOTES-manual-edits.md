# Manual create and edit of Fulfillment records (database and service layer)

Date: 2026-12-10. Status: files written, NOT applied to Dev or Production, not deployed, not committed.

Files:

- `supabase/migrations/20261211110000_fulfillment_manual_edits.sql`
- `supabase/migrations/down/20261211110000_fulfillment_manual_edits.down.sql`
- `supabase/migrations/tests/20261211110000_fulfillment_manual_edits.test.sql` (115 checks)
- `supabase/functions/_shared/fulfillment/opsEdits.ts` (15 operations, 11 agent tools)

## Design

- One path for people and agents. Every write is a typed `SECURITY DEFINER` function that checks client access, the module, the values, and leaves an audit row. No direct-write policy was added to any table.
- Edit by id. Natural keys (keyword text, page address, question wording, entity name, profile address, domain name, tool name) can be corrected. A correction that would duplicate another record of the same client is refused with `CONFLICT`.
- Optimistic concurrency. Each edit takes `_expected_updated_at`; a mismatch is `CONFLICT`. NULL skips the check.
- Verification is a separate, people-only step: `fulfillment_set_verification`, fixed list of 18 record types, records `verified_by`, `last_verified_at` and a row in the closed table `fulfillment_verifications` (status, evidence address, note). A person may also set a status in the same call as an edit.
- "An agent's change to a verified record returns it to needs_review" is a table trigger (`<table>_agent_edit_guard`, 17 tables), not a per-function rule. It therefore also covers every older `fulfillment_upsert_*` function and `fulfillment_record_health_check` without rewriting them. Housekeeping columns do not count, so an agent repeating the same values changes nothing.
- Links (keyword to page, page to service or area, question to page, service or area): a person replaces the set and the links are verified; an agent only adds proposals and cannot remove or downgrade a link a person set (what stayed is returned).
- Nothing is deleted. Archive is a state: page `content_status = archived`, keyword `retired`, question `archived`, entity `retired` or `former`, opportunity `dismissed`, tool `tool_access_status = revoked`, contact `former`.
- Audit. `fulfillment_audit()` now stores the actor kind (admin, fmm, agent, other, system) and never copies `credentials_notes`, `cost_per_month`, `affiliate_url` or `full_content`. Audit triggers were added to 30 tables. `fulfillment_record_history` returns one record's entries with changed fields, plus its verification decisions.
- Staff notes are not columns on `website_pages` or `marketing_tools`, because client users can read their own rows there. Page notes live in `website_page_notes` (staff read only).

## What can be edited, by whom

| Record | Function | Module | Person (admin, account manager) | Agent |
|---|---|---|---|---|
| Website page | `fulfillment_save_website_page` | any of website, seo, aeo | create, edit all listed fields, change address (old one kept as alias), notes, links, archive, verify | same fields; never verified; links are proposals |
| Keyword | `fulfillment_update_keyword` | seo | text, engine, device, locale, market, intent, status, verify | same; never verified |
| Keyword target pages | `fulfillment_set_keyword_target_pages` | seo | replace the set (verified) | add proposals only |
| Buyer question | `fulfillment_save_buyer_question` | aeo | create, wording, stage, intent, topic, priority, status, evidence, links | same; never verified; links are proposals |
| Answer coverage | `fulfillment_set_answer_coverage` | aeo | new evaluation; may mark it verified (partial or adequate then needs the answering page) | new evaluation recorded as needs_review |
| Entity | `fulfillment_update_authority_entity` | authority | name, role, description, status, move the primary mark, verify | same except the primary mark |
| Profile | `fulfillment_update_authority_profile` | authority | platform, address, type, sameAs eligibility, verify | same; never verified |
| Opportunity | `fulfillment_update_authority_opportunity` | authority | all fields and every stage | all fields; not `approved` or `won` |
| Business information | `fulfillment_update_business_info` | any active module | brand name, legal name, industry, city, time zone; one location's name, address, phone, email, hours. Reason required | refused |
| Domain | `fulfillment_save_domain` | website | create, all fields, primary mark, verify | create and edit; not the primary mark; never verified |
| Domain to account links | `fulfillment_set_domain_accounts` | website | replace the set | refused |
| Tool or account | `fulfillment_save_tool` | website | create, owner, account id, permissions, access state, platform, verify | same; never verified |
| Client contact | `fulfillment_save_client_contact` | website | create, edit, approval authority, archive | refused |
| Verification | `fulfillment_set_verification` | module of the record | 18 record types | refused |
| History | `fulfillment_record_history` | module of the record | all types | all types except contact and business information |

Not covered here (no edit-by-id function; the older upsert functions remain the way in): technical SEO issues, memberships, credentials, citations, maps listings, media features, projects, reviews, backlinks. They do get the audit trigger, the demotion trigger, `set_verification` and history. Local SEO and Google Ads records (migration 20261211120000) are not in the verification list.

## Pre-existing objects changed

All additive. No existing `fulfillment_upsert_*` function was replaced.

- `fulfillment_audit_log`: `+actor_kind`, `+idx_fulfillment_audit_log_record`.
- `fulfillment_audit()`: replaced (actor kind; four columns never copied; client reference left empty when the client row is gone).
- `buyer_question_evaluations`: `+verification_status`, `+answer_page_id`, `+evaluator_kind`, three constraints; coverage check widened to allow `unknown`.
- View `buyer_question_current`: four columns added at the end.
- `keyword_target_pages`: `+id` (unique), `+last_verified_at`, `+verified_by`.
- `marketing_tools`: `+verification_status` (with check), `+verified_by`.
- `+verified_by` on: keywords, technical_seo_issues, website_pages, buyer_questions, authority_entities, authority_entity_profiles, authority_memberships, authority_credentials, business_citations, maps_listings, media_features, authority_projects, authority_reviews, backlinks, authority_opportunities, client_domains, client_contacts.
- New `<table>_audit` triggers on 30 tables, including the older tables `website_pages`, `marketing_tools` and `client_locations`.
- New `<table>_agent_edit_guard` triggers on 17 tables.

## What was run

On a local throwaway Postgres 16 with a hand-written stand-in for the pre-Fulfillment schema, not on Dev:

- the migration applies cleanly; the new test passes (115 checks);
- the four older Fulfillment test files still pass (48, 37, 83, 79);
- up, down, up: after the down file the schema matches the baseline (functions, columns, triggers, constraints, indexes, views, grants, policies);
- `opsEdits.ts` bundles with esbuild; a smoke script confirmed each handler sends exactly the parameters its database function has.

Not run: anything on Dev or Production, PostgREST, the edge function, a Deno type check. The stand-in does not have the real `clients` and `profiles` definitions, their triggers, the security hardening migration, or migrations 20261211100000 and 20261211120000.

## To do by the lead

- Register the module: add `editOps` to `EXTENSION_FACTORIES` in `core.ts`.
- Regenerate `src/integrations/supabase/types.ts` after applying.
- The test file fixture sets `clients.stripe_customer_id`; confirm the column exists on Dev.

## Open questions

1. Website pages accept any of website, seo, aeo (same rule as reading pages). The brief said "website". Narrow it?
2. Business information leaves out the website address, the account name and the service area text. The SEO doctrine says a brand name or NAP change is escalated to the owner; today an account manager can make it with a reason. Should it be admin only, or need an approval record?
3. An account manager can set a contact's approval authority. Admin only?
4. The audit trigger on `website_pages` writes one row per crawler write (page body excluded). Acceptable volume?
5. `fulfillment_upsert_keyword` (older) still lets an agent replace a keyword's target pages, including ones a person set. The removal is now audited, not prevented.
6. Opportunity duplicate rule is new: same title and type among opportunities that are not lost or dismissed.
7. `clients.updated_at` is also moved by other writers (billing sync), so `expected_updated_at` on business information can refuse an edit nobody else made. The location has its own check.
8. Domains have no archive state. A page address is not required to be on the client's own domain.
9. The existing Marketing Profile and locations card still write `clients` and `client_locations` directly; that path is unchanged, and only the location writes are audited by trigger.
