# Spearlance agent

An [eve](https://github.com/vercel/eve) agent wired to the SpearlanceOS Fulfillment MCP server. Not scheduled, not connected to Slack.

Hosted since 2026-12-11 on Vercel project `spearlance-agent`: a **preview** deployment wired to Dev, and a **production** deployment (`https://spearlance-agent.vercel.app`, `npx vercel deploy --prod --yes`) wired to production. Which one a build talks to is decided in `agent/lib/environment.ts`. Both are reached from the SpearlanceOS Agent page through the `agent-chat` edge function. To redeploy: `npx vercel deploy --yes --target=preview` from this folder, then set `EVE_AGENT_URL` to the new address on both Supabase projects. Memory lives in SpearlanceOS (tables `agent_conversations`, `agent_messages`, `agent_feedback`), reached through the Fulfillment API with the agent keys: see `agent/lib/feedback-memory.ts`. Do not use `eve link` or `eve deploy`: they overwrite `.env.local`, and `eve deploy` targets production. `chat.ps1` opens the terminal chat against the hosted preview.

Background, findings and results: `docs/fulfillment/SPEARLANCE-AGENT-EVE.md`.

## What is here

| Path | Purpose |
|---|---|
| `agent/agent.ts`, `agent/instructions.md` | Orchestrator |
| `agent/subagents/content/` | Writer: maker key, SEO Doctrine and `verified-answer-content-plan` skills |
| `agent/subagents/qa/` | Verifier: a different agent key and a different model |
| `agent/lib/fulfillment.ts` | One Dev-only MCP connection per role, with a tool allow list. Refuses any URL that is not the Dev project |
| `agent/lib/feedback-memory.ts` | Approval-gated feedback memory. **Backed by a local file as a stand-in; not client-isolated; no real client data** |
| `agent/lib/model.ts` | Real model per role, or a fixed script when `POC_MODEL=mock` |
| `agent/channels/eve.ts` | HTTP access: shared bearer secret (`POC_BEARER`) for a built server, open on localhost for `eve dev` |
| `poc/plumbing_test.mjs` | The 15 wiring checks |

## Setup

1. Node 24 or later. `npm ci`.
2. Copy `.env.example` to `.env.local` and fill the three `slos_` keys. Keys are issued in Dev with `fulfillment_issue_agent_key` and shown once. Never commit them.

## Run the wiring test (no model, no cost)

`eve build` fails inside a OneDrive-synced folder (`EPERM` on rename). Copy the project to a folder outside OneDrive first.

```
export POC_MODEL=mock POC_BEARER=<any long random string> PORT=4317
set -a; . ./.env.local; set +a
npx eve build && npx eve start &
node poc/plumbing_test.mjs phase1
# stop the server, start it again
node poc/plumbing_test.mjs phase2
```

## Run with a real model

Not done yet and not free: it needs an approved credential. Unset `POC_MODEL`, then either set `ANTHROPIC_API_KEY`, or run `npx eve dev` and use `/login` (local development only).

## Rules

Local runs and previews are Dev only. Production (approved by Garrett 2026-12-11) is read access for the orchestrator; no service-role key, no publishing. Skills here are copies: the Drive Skills folder governs.
