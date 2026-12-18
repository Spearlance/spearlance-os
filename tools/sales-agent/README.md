# Sales decisions for SpearlanceOS Dev

This Eve app handles one research or writing decision at a time. The worker owns the spending checks, HTTP calls, evidence validation, contact verification and saved state. Run this app separately from the fulfillment agent. It has no tools, client access, schedule or sending credentials. Never give it a Supabase key, a client API key or a contact list.

## Offline verification

Use Node 26 and npm. From this directory run the following commands.

```sh
npm ci
npm run typecheck
npm run build
npm test
```

The test wrapper starts a built server on loopback port 4359 with a new random bearer, uses a scripted model and stops the server afterward. The HTTP tests exercise the actual session API. They do not measure the quality of a live model's decisions. Eve may warn about an unavailable sandbox provider on a machine without Docker. The app has no file or command tools and makes no sandbox calls.

## Server configuration

Set `SALES_EVE_BEARER` to an independent random server secret, such as 32 random bytes encoded as hex. Supply the same value on the worker. Never include it in a browser build. Start the built server with `npm start` on loopback. Use a private connection and HTTPS for any remote worker.

| Mode | Server environment | Required POST header |
| --- | --- | --- |
| Scripted decisions | `SALES_EVE_MOCK=true` | `X-Sales-Eve-Mode: mock` |
| Paid Dev decisions | `SALES_EVE_MOCK=false`, `SALES_EVE_MODEL` set to a direct Anthropic model ID, and `ANTHROPIC_API_KEY` | `X-Sales-Eve-Mode: model` |

The server rejects missing or mismatched modes and Vercel production sessions. The mock never needs a provider key. A real model incurs charges. Set a provider spending limit and confirm the worker's allowance before enabling it. Eve blocks further model calls once the session reports token usage. This is a per-session control, separate from the billing limit.

## Worker contract

The worker posts a single `message` containing the serialized task to `/eve/v1/session` with the matching mode and bearer. The entire envelope must fit in 16 KiB. Read the returned session's event stream with the same bearer and use the reply belonging to that delivery only. Validate every decision again in the worker. Each additional decision uses a fresh session. Follow-up turns, forwarded principals, stubs and unrelated tasks are refused.

- Research receives a company, market, missing evidence, candidate path names and a flag for a permitted owner search. The response selects up to three page indices, proposes a search or holds the practice.
- Writing receives company and market plus approved openings, measured findings and corresponding next steps. The response selects an opening and two matching IDs. The worker builds the final copy and rejects unsupported selections.

Keep recipient names, addresses, private notes, full web pages and secrets out of these requests. Review path names for public identifiers. Sessions time out after two minutes of inactivity and request deletion at completion. Actual retention depends on the configured Eve storage backend, logs and model provider.
