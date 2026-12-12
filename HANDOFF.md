# Handoff: pick up here

Written 2026-12-12. Prompt to give a new session:

> Read HANDOFF.md and docs/fulfillment/FINISH-PLAN.md, then carry on from "Next step".

## Goal in progress

Make tasks work in production for the hosted Spearlance agent, and let it read clients' Duda sites.

## What is already true in production

- Verified Experts is deployed, hidden (flag `fulfillment_experts` off).
- The agent reads the whole app and saves drafts. Writer and QA accounts have 45 clients each.
- 39 clients have a ClickUp folder mapped (all still `unverified`). 27 clients have their Duda site on record.
- Duda editing is switched on for the production agent, with a working credential.

## Why two things still fail

- **Duda read ("unable to access Duda"):** the agent finds a client's site through `list_monitored_sites`, which requires the client's **Website module** to be active. In production only Sunshine State has modules, and not that one.
- **Tasks:** a task needs an active module for the client, a `verified` ClickUp mapping, and the worker running. None of the three is in place.

## Next step (all staged, none run)

Each of these changes production and needs Garrett's yes naming production.

1. Deploy `fulfillment-worker` and `clickup-webhook` to production (`chikljxwgiskyjsnjelf`).
2. Register a ClickUp webhook on the Clients space (`1800230000007350`, workspace `1800230000000800`) pointing at `https://chikljxwgiskyjsnjelf.supabase.co/functions/v1/clickup-webhook`, with the same seven task events as the Dev webhook. Store the secret it returns as `CLICKUP_WEBHOOK_SECRET` on production. `CLICKUP_API_TOKEN` is already there.
3. Run `supabase/migrations/20261221100000_prod_tasks_on.sql` on production (marks the 39 mappings verified; activates the Website module for the 27 clients with a Duda site). Record it on Dev without running it.
4. Run `supabase/migrations/20261214100000_fulfillment_worker_schedule.sql` on production (worker every two minutes; Vault secrets `project_url` and `service_role_key` already exist there).
5. Set `TASK_TOOLS=on` on the agent's Vercel production environment and redeploy it from `tools/spearlance-agent` with `npx vercel deploy --prod --yes`. Never `eve deploy`.
6. Prove it on Spearlance Media (the internal client): create one task as the agent, see it appear in its ClickUp list, change its status in ClickUp, confirm the status comes back, then close it. Then ask the agent to read a client's Duda site.
7. Update `docs/fulfillment/CHANGELOG.md` and `FINISH-PLAN.md`.

## Still Garrett's call

- Which other modules (SEO, AEO, authority, AI visibility) each client has. Only Website is being switched on, and only where a Duda site is on record.
- Mark Creekmore Marketing, Solea Aesthetics and Lyon Brand as former clients in production (they are still `active` and still on the orchestrator).
- Kassthetics Studio and MPC Engineering: confirm their ClickUp folders. Perry Construction Management: which Duda site id is right.

## What a phone or cloud session cannot do

Steps 1 to 5 need things that live only on Garrett's computer: the Supabase and ClickUp keys in `.env`, the helper scripts in `.claude/tmp/`, and the Vercel login. A cloud session can read the repo, plan, review and edit code and docs, but it cannot run the production steps. Run those from the desktop session.

## Rules that apply

- Production database writes need an explicit yes that names production (`supabase-prod-guard`).
- Branch first, squash-merge, push with `env -u GITHUB_TOKEN`.
- `.claude/tmp/applymig_prod.sh` fails on large files; post the file with `jq -Rs '{query:.}'` instead.
