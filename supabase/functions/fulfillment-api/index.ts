// Fulfillment HTTP API (Phase 2 reads, Phase 3 work coordination).
//
// POST /functions/v1/fulfillment-api
//   { "operation": "list_buyer_questions", "input": { "client_id": "..." } }
//
// Every rule lives in ../_shared/fulfillment/core.ts. This file only turns an
// HTTP request into an operation call and the result into JSON.

import { FulfillmentError, ALL_OPERATION_NAMES, environmentRef, resolveCaller, runOperation } from "../_shared/fulfillment/core.ts";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req: Request) => {
  const meta = { request_id: crypto.randomUUID(), environment: environmentRef() };
  try {
    if (req.method !== "POST") {
      return json(405, { ok: false, error: { code: "INVALID_INPUT", message: "Use POST." }, meta });
    }
    const caller = await resolveCaller(req);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw new FulfillmentError("INVALID_INPUT", "The request body must be JSON.");
    }
    const b = body as { operation?: unknown; input?: unknown };
    if (!b || typeof b !== "object" || typeof b.operation !== "string") {
      throw new FulfillmentError("INVALID_INPUT", "Send { operation, input }.", { available: ALL_OPERATION_NAMES });
    }
    const extra = Object.keys(b).filter((k) => k !== "operation" && k !== "input");
    if (extra.length) {
      throw new FulfillmentError("INVALID_INPUT", "Unknown top-level fields.", { fields: extra });
    }

    const data = await runOperation(caller, b.operation, b.input);
    return json(200, { ok: true, data, meta });
  } catch (e) {
    if (e instanceof FulfillmentError) {
      return json(e.status, { ok: false, error: { code: e.code, message: e.message, details: e.details }, meta });
    }
    console.error("[fulfillment-api] unexpected:", e);
    return json(500, { ok: false, error: { code: "UPSTREAM_UNAVAILABLE", message: "Unexpected error." }, meta });
  }
});
