# Connecting an agent to Fulfillment

How Viktor, ChatGPT and Claude reach the fulfillment system. **Dev only** until a
production release is approved. Nothing here gives an agent database access: an
agent only ever gets the named, client-scoped tools.

## What an agent needs

| Item | Value |
|------|-------|
| MCP server URL | `https://<project-ref>.supabase.co/functions/v1/fulfillment-mcp` |
| HTTP API URL (same operations, plain JSON) | `https://<project-ref>.supabase.co/functions/v1/fulfillment-api` |
| Header | `Authorization: Bearer slos_...` (the agent key) |
| Transport | MCP Streamable HTTP, JSON responses, no session state |

The Dev project ref is `zlljsdaxsggkasvympku`.

## Agent keys

- One agent account per agent (Viktor, ChatGPT, Claude). A key stands for that
  account and nothing else: it can only do what the account can do, on the
  clients and modules the account is assigned to.
- An admin issues a key with `fulfillment_issue_agent_key(agent_user_id, label,
  expires_in_days)`. The key is shown **once**. Only a SHA-256 hash is stored;
  it cannot be recovered. Lost key = revoke and issue another.
- Keys last 1 to 365 days (default 90). At most five usable keys per agent, so
  a key can be rotated without downtime: issue the new one, switch the agent,
  revoke the old one.
- `fulfillment_revoke_agent_key(key_id)` stops a key on the very next request.
- The key is checked on every request. Issue, revoke and use are logged
  (`fulfillment_audit_log`, `fulfillment_agent_keys.last_used_at`).
- Put the key in the agent platform's secret store. Never in a prompt, a
  repository, a chat message or a ClickUp task.

## Limits

- 120 requests a minute per agent account (300 for people). Over the limit the
  answer is HTTP 429, error code `RATE_LIMITED`, with a `Retry-After` header in
  seconds. Wait that long and retry; do not loop.
- The limit is shared between the MCP server and the HTTP API.

## Per platform

**Claude Code / Claude Agent SDK / any MCP client that accepts headers**

```
claude mcp add --transport http spearlance-fulfillment \
  https://<project-ref>.supabase.co/functions/v1/fulfillment-mcp \
  --header "Authorization: Bearer $SLOS_AGENT_KEY"
```

**Viktor (or any script runner)**: either an MCP client as above, or plain HTTP:

```
curl -s https://<project-ref>.supabase.co/functions/v1/fulfillment-api \
  -H "Authorization: Bearer $SLOS_AGENT_KEY" -H "Content-Type: application/json" \
  -d '{"operation":"list_assigned_clients","input":{}}'
```

**ChatGPT**: through the API (Responses API remote MCP tool, which accepts a
bearer header) or a custom GPT Action pointed at the HTTP API with "API key,
Bearer" authentication.

**Not built:** the sign-in flow (OAuth) that the claude.ai and chatgpt.com
*web* connector screens require. Those screens cannot send a fixed bearer key.
Agents running through an API, an SDK, Claude Code or a script are covered;
adding a web connector means building OAuth and is a separate piece of work.

## What agents cannot do

- No raw SQL, no generic "update any table" tool, no service-role access.
- No reading or writing another client's records; a client an agent is not
  assigned to looks the same as one that does not exist.
- Nothing an agent writes becomes "verified" on its say-so.
- No publishing, budget, DNS, GBP or campaign change: those operations are
  record-only or need a recorded human approval.

## Checking a connection

`evidence/2026-12-11-phase5/mcp_client_test.mjs` connects with the official MCP
client library and runs the basic checks. `evidence/2026-12-11-phase5/api_tests.py`
covers keys, revocation, limits and the task lifecycle.
