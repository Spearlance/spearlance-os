# Handoff: pick up here

Written 2026-12-13. Prompt to give a new session:

> Read HANDOFF.md and docs/fulfillment/FINISH-PLAN.md, then carry on from "Next step".

## Where it stands

Tasks are switched on in production for the hosted Spearlance agent:

- 39 client ClickUp folders mapped and verified; worker every two minutes; webhook on the Clients space.
- Website module active for the 27 clients with a Duda site on record, so the agent can read and draft-edit those sites and create Website tasks for them.
- The agent's task tools are on (`TASK_TOOLS=on` on its Vercel production deployment).
- Verified Experts is deployed, hidden (flag `fulfillment_experts` off).

None of this has been proven with a real task or a real Duda read yet. The production agent keys live only in Vercel, so the test has to go through the `/agent` chat as a signed-in admin.

## Next step

1. In os.spearlance.com `/agent`, ask: "Create a test task for Spearlance Media in the Website module titled 'Test: task pipeline check', low risk, then tell me its ClickUp link." Confirm it shows in the Spearlance folder in ClickUp within about two minutes. Change its status in ClickUp, ask the agent for the task's status, then close it.
2. Ask the agent to read the home page of a client's Duda site (for example O'Hanlon Construction).
3. If either fails, the refusal names the cause (module, mapping or access). Record it in `docs/fulfillment/CHANGELOG.md`.

## Still Garrett's call

- Which other modules (SEO, AEO, authority, AI visibility) each client has, and a module for the 12 mapped clients with no Duda site on record. Until then no task can be created for those.
- Mark Creekmore Marketing, Solea Aesthetics and Lyon Brand as former clients in production (still `active`, still on the orchestrator).
- Kassthetics Studio and MPC Engineering: confirm their ClickUp folders. Perry Construction Management: which Duda site id is right.
- When to turn Verified Experts on.

## What a phone or cloud session cannot do

Anything that changes production needs what lives only on Garrett's computer: the Supabase and ClickUp keys in `.env`, the helper scripts in `.claude/tmp/`, and the Vercel login. A cloud session can read the repo, plan, review and edit code and docs.

## Rules that apply

- Production database writes need an explicit yes that names production (`supabase-prod-guard`).
- Branch first, squash-merge, push with `env -u GITHUB_TOKEN`.
- `.claude/tmp/applymig_prod.sh` fails on large files; post the file with `jq -Rs '{query:.}'` instead.
- To stop the production worker: `select cron.unschedule('fulfillment-worker-run');`
