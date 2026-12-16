// Fulfillment MCP endpoint (Phase 2 read tools, Phase 3 work tools).
//
// Model Context Protocol over plain HTTP POST (stateless JSON-RPC 2.0):
//   initialize, ping, tools/list, tools/call
// The caller is identified by the same bearer token as the HTTP API, and every
// tool call goes through the same service layer (../_shared/fulfillment/core.ts).
// Write tools are typed, scoped to one client and replay-safe. There is no
// generic update tool, no approve tool, no resources and no prompts.

import { FulfillmentError, TOOLS, environmentRef, resolveCaller, runOperation, type Caller } from "../_shared/fulfillment/core.ts";

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "spearlance-fulfillment", version: "0.5.0" };

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const rpcError = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const rpcResult = (id: RpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });

async function handle(caller: Caller, msg: RpcRequest): Promise<unknown | null> {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(msg?.id, -32600, "Invalid request.");
  }
  // Notifications carry no id and get no reply.
  if (msg.id === undefined) return null;

  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return rpcResult(msg.id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          `SpearlanceOS Fulfillment, environment ${environmentRef()}. ` +
          "Start with list_clients, then get_client_context. A client_id only filters; access comes from your account. " +
          "Coverage 'unknown' means not evaluated and is not a gap. " +
          "Work flow: create_client_task, record_execution, submit_for_qa; a different account records the QA result. " +
          "Retries are safe when you reuse the same dedupe_key or idempotency_key. " +
          "Before any publish, spend, DNS change or public reply: request_approval, wait for a person, then check_approval with the exact payload." +
          " Module records: every upsert_ tool writes one record of one fixed type; nothing you write is 'verified' until a person confirms it, and an opportunity is a proposal, not a fact. " +
          "In the health log 'unknown' means not tested. Use record_health_check to report measurements; it never runs a check. " +
          "list_routines is a register only: being listed does not start or approve a routine. " +
          "Tasks live in ClickUp: update_client_task, assign_client_task and add_task_comment are queued for the ClickUp task, and get_task_history shows what happened. " +
          "Local SEO and Google Ads tools record and read data: no post is published, no listing edited and no campaign changed from here. " +
          "find_google_listing, sync_google_listing and collect_local_rank_run are paid lookups: run them when a person asks, and say what they cost. " +
          "If a call answers RATE_LIMITED, wait the stated seconds before retrying.",
      });
    }
    case "ping":
      return rpcResult(msg.id, {});
    case "tools/list":
      return rpcResult(msg.id, { tools: TOOLS });
    case "tools/call": {
      const name = msg.params?.name;
      if (typeof name !== "string" || !TOOLS.some((t) => t.name === name)) {
        return rpcError(msg.id, -32602, "Unknown tool.");
      }
      try {
        const data = await runOperation(caller, name, msg.params?.arguments ?? {});
        return rpcResult(msg.id, {
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent: data,
          isError: false,
        });
      } catch (e) {
        if (e instanceof FulfillmentError) {
          const error = { code: e.code, message: e.message, details: e.details };
          return rpcResult(msg.id, {
            content: [{ type: "text", text: JSON.stringify({ error }) }],
            structuredContent: { error },
            isError: true,
          });
        }
        console.error("[fulfillment-mcp] unexpected:", e);
        return rpcError(msg.id, -32603, "Unexpected error.");
      }
    }
    default:
      return rpcError(msg.id, -32601, "Method not found.");
  }
}

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    // No server-initiated stream and no sessions.
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }

  let caller: Caller;
  try {
    caller = await resolveCaller(req);
  } catch (e) {
    if (e instanceof FulfillmentError) {
      const wait = (e.details as { retry_after_seconds?: number } | undefined)?.retry_after_seconds;
      const headers: Record<string, string> = e.status === 401 ? { "WWW-Authenticate": "Bearer" } : e.code === "RATE_LIMITED" && wait ? { "Retry-After": String(wait) } : {};
      return json(e.status, rpcError(null, -32001, `${e.code}: ${e.message}`), headers);
    }
    console.error("[fulfillment-mcp] unexpected:", e);
    return json(500, rpcError(null, -32603, "Unexpected error."));
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, rpcError(null, -32700, "Parse error."));
  }

  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > 20) return json(400, rpcError(null, -32600, "Invalid batch."));
    const replies = (await Promise.all(body.map((m) => handle(caller, m as RpcRequest)))).filter((r) => r !== null);
    return replies.length ? json(200, replies) : new Response(null, { status: 202 });
  }

  const reply = await handle(caller, body as RpcRequest);
  return reply === null ? new Response(null, { status: 202 }) : json(200, reply);
});
