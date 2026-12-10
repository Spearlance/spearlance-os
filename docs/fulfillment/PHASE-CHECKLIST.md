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

## Phase 1: foundation and UI shell (not started; needs Phase 0 sign-off)

- [ ] Regenerate `src/integrations/supabase/types.ts` from Dev
- [ ] Migrations 1.1 to 1.6 written, with rollbacks, applied to Dev only
- [ ] Synthetic clients and users seeded in Dev
- [ ] Admin-only "Fulfillment modules" settings section
- [ ] `/fulfillment` routes behind the `fulfillment` flag, showing only active modules
- [ ] Open ClickUp board link with safe handling of a missing or invalid mapping
- [ ] Tests: website-only, SEO/AEO, ads-only, local-only, custom, disabled, unconfigured
- [ ] Tests: role and tenant isolation through the UI, direct URL and direct database access; client and portal-only users denied
- [ ] Regression: existing Brand, Marketing, Website, Communications and Tasks routes unchanged
- [ ] `npm run lint`, `npm run build`, `npm run test` results recorded
- [ ] Preview deployment, screenshots, migration diff, known issues, rollback plan delivered
- [ ] **Review gate: Garrett approves before Phase 2**

## Phase 2: canonical data and first vertical slice

- [ ] Migration 2.0 (policy hardening on shared page tables) approved and tested
- [ ] Buyer Question stage taxonomy confirmed
- [ ] Pages, services, service areas extended; provenance and uniqueness enforced
- [ ] Buyer questions, evidence, evaluations and typed relations
- [ ] Buyer Question Map (graph) and table alternative from the same query
- [ ] Read-only client-context and page APIs; MCP tools in Dev
- [ ] Tests: unauthorized, cross-client, disabled-module; one page update visible in every related view

## Phase 3: work coordination and QA

- [ ] Task references, outbox, receipts, QA adapter, approvals
- [ ] End-to-end path in Clients Sandbox with synthetic records
- [ ] Failure tests: replay, duplicate, timeout, wrong board, cross-client, failed QA, expired approval
- [ ] Legacy task entry points reviewed with Garrett; none removed

## Phase 4: remaining modules

- [ ] SEO Workbook and Business Authority Map
- [ ] Website Management and Daily Health Log (reusing the existing monitor)
- [ ] Local SEO and Google Ads, only after API access and contract scope are validated
- [ ] Module-specific MCP tools; skills manifest and routine registry

## Phase 5: pilot and migration

- [ ] Pilot client confirmed separately (O'Hanlon Construction proposed)
- [ ] Dry-run import and reconciliation report
- [ ] Parallel read-only comparison, then bounded approved write pilot
- [ ] Per-client task cutover with fallback flag and rollback runbook
- [ ] Explicit approval for wider rollout
