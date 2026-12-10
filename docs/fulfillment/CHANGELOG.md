# Fulfillment change log

Newest first. Records what changed in the repository and in any environment.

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
