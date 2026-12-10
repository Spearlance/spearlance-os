# Proposed migration list

**Phase 0 deliverable. Proposal only: no SQL has been written or run.** Names are candidates. Each migration is additive, goes to Dev (`zlljsdaxsggkasvympku`) first, and needs Garrett's approval before it is written. Production promotion needs a separate approval for the exact migration set.

Conventions to follow (from the repo): timestamped files in `supabase/migrations/`, a matching rollback in `supabase/migrations/down/`, RLS enabled in the same migration that creates a table, policies built on `has_client_access` / `has_role`, and `src/integrations/supabase/types.ts` regenerated from Dev afterwards.

## Rules for every new table

- `client_id uuid not null references clients(id)`, indexed.
- `unique (client_id, id)` on parents so children can use a composite foreign key `(client_id, parent_id)`. A child row then cannot point at another client's parent.
- RLS enabled, with policies scoped `to authenticated`. No `using (true)` policies. The service role bypasses RLS and needs no policy.
- `revoke all ... from anon` on every new table. Today `anon` holds full grants on 125 public tables in Dev (AUDIT.md risk R1).
- Staff-only in Phase 1: read policies require `is_internal_staff(auth.uid()) and has_client_access(auth.uid(), client_id)`. Client-role users get no policy.
- Provenance columns on collected records: `data_source`, `source_url`, `provider_result_id`, `first_discovered_on`, `last_verified_at`, `verification_status`, `record_key`.
- Provider IDs as `text`. Money with a currency column. Timestamps as `timestamptz`.

## Phase 1: foundation (needs approval after this audit)

| # | Migration | Contents | Depends on |
|---|---|---|---|
| 1.1 | `fulfillment_feature_flag` | One row in `feature_flags`: key `fulfillment`, `enabled = false`, category `fulfillment`. Rollout visibility only, not access control | — |
| 1.2 | `fulfillment_modules` | Global lookup of module keys: `website`, `seo`, `aeo`, `authority`, `ai_visibility`, `local_seo`, `google_ads`. Columns: key, label, sort order, `is_available`. Readable by authenticated staff. `local_seo` and `google_ads` seeded with `is_available = false` | Confirmed 2026-12-10 |
| 1.3 | `client_fulfillment_modules` | Per-client entitlement. `client_id`, `module_key`, `state` (`not_configured`, `configured`, `active`, `paused`, `ended`), `effective_from`, `effective_to`, `readiness` jsonb, `approved_cadence`, `approved_account_scopes`, `updated_by`, timestamps. `unique (client_id, module_key)`. Staff read; admin-only write, with USING and WITH CHECK | 1.2 |
| 1.4 | `client_clickup_mappings` | `client_id` unique, `workspace_id`, `space_id`, `folder_id`, `primary_list_id`, `board_view_id`, `board_url` (all text), `mapping_version`, `mapping_state` (`unverified`, `verified`, `invalid`), `verified_at`, `verified_by`. Check constraint that `board_url` starts with `https://app.clickup.com/`. Staff read; admin-only write | Decision D6 |
| 1.5 | `fulfillment_helpers` | `has_fulfillment_module(_client_id uuid, _module_key text)`: SECURITY DEFINER, `search_path = public`, returns true only for state `active` inside the effective dates. Used by later policies, API checks and workers | 1.3 |
| 1.6 | `fulfillment_audit_log` | Append-only log of entitlement and mapping changes (who, what, before, after). Admin read. Or reuse `admin_audit_logs` if its shape fits (decide when writing) | 1.3, 1.4 |

Phase 1 seeds (Dev only, not migrations): two or more synthetic clients, one user per role, entitlement combinations for the acceptance tests. Extend `e2e/seed.setup.ts`.

## Phase 2: canonical data and the AEO slice

| # | Migration | Contents |
|---|---|---|
| 2.0 | `harden_shared_page_tables` | **Prerequisite, needs its own approval.** Replace the open `using (true)` policies on `website_pages` and the other tables in AUDIT.md risk R1 with `to service_role` or tenant-scoped policies. Changes behaviour of existing tables, so it must be tested against the crawlers that write to them |
| 2.1 | `website_pages_extend` | Add `canonical_url`, `url`, `h1`, `http_status`, `index_status`, `page_type`, `content_status`, `classification_status`, `discovery_method`, `published_on`, `content_topic`, provenance columns, `unique (client_id, id)`. Keep `page_path` and its unique key. Add `website_page_aliases` for URL history |
| 2.2 | `services_extend` | Add `slug`, `status`, `target_page_id`, provenance, `unique (client_id, id)`. Add `service_slug_aliases` |
| 2.3 | `service_areas` | New table (or extension of an existing one, Decision D4): country, state/region, city, market type, status, optional `client_location_id` |
| 2.4 | `page_relations` | `website_page_services`, `website_page_service_areas` with composite tenant-aware keys |
| 2.5 | `buyer_journey_stages` | Global lookup with five fixed rows: Problem Awareness, Solution Discovery, Provider Comparison, Purchase Decision, Post-Purchase (Decision D5, resolved 2026-12-10). Client-specific stage wording is kept as text on the question, not as a second taxonomy |
| 2.6 | `buyer_questions` | Identity: question text, normalized text, locale, intent, topic, stage, priority, `record_key`. `unique (client_id, normalized_question, locale, intent_discriminator)` |
| 2.7 | `buyer_question_evidence`, `buyer_question_evaluations` | Dated observations and evaluations. Current state is a view over the latest evaluation |
| 2.8 | `buyer_question_relations` | `buyer_question_pages`, `buyer_question_services`, `buyer_question_service_areas` |
| 2.9 | `ai_visibility` | `ai_prompt_sets`, `ai_query_observations`, `ai_citations`, `ai_brand_mentions`, `ai_visibility_reports`. Each keeps its own grain. The link to `buyer_questions` is optional so AI Visibility works as a standalone module |

## Phase 3: work coordination

| # | Migration | Contents |
|---|---|---|
| 3.1 | `fulfillment_task_refs` | External task reference: client, source entity type and ID, originating run, `dedupe_key` (unique per client), ClickUp task ID and URL, mapping version, minimal cached state with timestamp |
| 3.2 | `fulfillment_outbox` | Job intent, idempotency key, state (`pending`, `sent`, `confirmed`, `reconciling`, `dead`), attempts, last error, next attempt time |
| 3.3 | `execution_receipts` | Append-only: run ID, task reference, evidence, result, cost metadata, idempotency key |
| 3.4 | `fulfillment_qa_requests` | QA reference for ClickUp-backed work. Does not reuse `task_qa_runs.task_id` (see TASK-CONSUMERS.md) |
| 3.5 | `approval_records` | Approval bound to action scope, target, payload hash, actor and expiry |
| 3.6 | `clickup_webhook_events` | Received event IDs for de-duplication and replay protection |

## Phase 4: remaining modules

| # | Migration | Contents |
|---|---|---|
| 4.1 | `seo_workbook` | `keywords`, `keyword_target_pages`, extend `serp_snapshots` (engine, device, locale), `competitor_observations`, `competitor_keyword_gaps`, `technical_seo_issues`, `technical_seo_issue_pages`, extend `competitors` and `seo_reports` |
| 4.2 | `authority_map` | `authority_entities`, `authority_entity_profiles`, `authority_memberships`, `authority_credentials`, `authority_baselines`, `authority_opportunities`, `backlinks`, `backlink_observations`, `business_citations`, `maps_listings`, `maps_listing_observations`, `media_features`, `projects`, `reviews`, and their typed join tables |
| 4.3 | `website_management` | `website_health_checks` (one row per site per day), `client_domains`, `client_contacts`, `automation_routines`, extend `marketing_tools` |
| 4.4 | `local_seo` (gated on GBP API access) | `gbp_profiles`, `gbp_posts`, `local_rank_runs`, `local_rank_grid_points`, `gbp_metric_reports` |
| 4.5 | `google_ads` (gated on Ads access) | `ads_campaigns`, `ads_campaign_pages`, `ads_metric_snapshots`, `ads_change_receipts` |

The field-level mapping for every table above is in `registry-mapping.csv`.

## Not proposed

- No change to `tasks`, `task_comments`, `task_qa_runs` or any existing task table.
- No change to `billing_plans` or the Stripe fields on `clients`.
- No table is dropped or renamed. No existing column changes type.
- No ClickUp field IDs as schema dependencies. They are kept in the mapping manifest as lineage only.
