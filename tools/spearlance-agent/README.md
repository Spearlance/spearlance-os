# Spearlance agent

An [eve](https://github.com/vercel/eve) agent wired to the SpearlanceOS Fulfillment MCP server. Not scheduled, not connected to Slack.

Hosted since 2026-12-11 on Vercel project `spearlance-agent`: a **preview** deployment wired to Dev, and a **production** deployment (`https://spearlance-agent.vercel.app`, `npx vercel deploy --prod --yes`) wired to production. Which one a build talks to is decided in `agent/lib/environment.ts`. Both are reached from the SpearlanceOS Agent page through the `agent-chat` edge function. To redeploy: `npx vercel deploy --yes --target=preview` from this folder, then set `EVE_AGENT_URL` to the new address on both Supabase projects. Memory lives in SpearlanceOS (tables `agent_conversations`, `agent_messages`, `agent_feedback`), reached through the Fulfillment API with the agent keys: see `agent/lib/feedback-memory.ts`. Do not use `eve link` or `eve deploy`: they overwrite `.env.local`, and `eve deploy` targets production. `chat.ps1` opens the terminal chat against the hosted preview.

Background, findings and results: `docs/fulfillment/SPEARLANCE-AGENT-EVE.md`.

## What is here

| Path | Purpose |
|---|---|
| `agent/instructions.md` | The agent's permanent identity (Soul, version 1.0). The one canonical copy |
| `agent/instructions/capabilities.md` | What is actually connected today. Edit this, not the Soul, when a capability is added or removed |
| `agent/agent.ts` | Orchestrator. No shell or file tools (`defaultTools: false`); web fetch and web search only |
| `agent/tools/resolve_client.ts` | Resolves a name, partial name or domain to an assigned client ID and sets the conversation's client scope |
| `agent/lib/duda.ts`, `tools/duda_read.ts` (all three agents) | Read-only Duda access (GET only). The site comes from the client's **active** monitored site in SpearlanceOS, never from the model. Needs `DUDA_API_KEY` in the deployment's environment; without it the tool reports that Duda is not connected |
| `agent/lib/client-match.ts` | Client matching, pure functions. Tested by `npm test` |
| `agent/subagents/content/` | Writer: maker key, SEO Doctrine and `verified-answer-content-plan` skills. Website rules do not apply to email |
| `agent/subagents/qa/` | Verifier: a different agent key and a different model |
| `agent/lib/fulfillment.ts` | One MCP connection per role with a tool allow list. Read tools for every role; task coordination for the orchestrator on Dev only |
| `agent/lib/environment.ts` | Chooses Dev or production. Production is reachable only from the production deployment |
| `agent/lib/feedback-memory.ts` | Memory in SpearlanceOS through the Fulfillment API: recalls the client scope and approved feedback each turn, records finished turns, proposes feedback |
| `agent/lib/model.ts` | Real model per role, or a fixed script when `POC_MODEL=mock` |
| `agent/channels/eve.ts` | HTTP access: shared bearer secret (`POC_BEARER`) for a built server, open on localhost for `eve dev` |
| `poc/plumbing_test.mjs` | Wiring checks against a built server in mock mode: `phase1`, `phase2` (after a restart) and `v2` (client scope by name) |
| `tests/` | Unit tests, no model and no network: `npm test` |

## How a client is resolved

Nobody has to type a client ID. Each turn the memory provider lists the clients the agent's key is assigned, finds the latest message from a person that names one (by name, distinctive word, domain or ID), and recalls that client's approved feedback together with a `[client scope]` note. A follow-up that names nobody keeps the scope. A nickname or partial name goes through `resolve_client`. A client the key is not assigned can never match, and no other client's feedback is requested. Subagents do not see the conversation: a delegation must carry the client ID.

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

After `phase2`, `node poc/plumbing_test.mjs v2` checks client scope by name.

## Run with a real model

Not free: it needs an approved credential. Unset `POC_MODEL`, then either set `ANTHROPIC_API_KEY`, or run `npx eve dev` and use `/login` (local development only).

## Rules

Local runs and previews are Dev only. Production (approved by Garrett 2026-12-11) is read access for the orchestrator; no service-role key, no publishing. Skills here are copies: the Drive Skills folder governs.
