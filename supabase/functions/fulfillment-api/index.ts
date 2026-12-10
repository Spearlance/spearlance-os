// Fulfillment HTTP API.
//
// Authorization: Bearer <a signed-in session token, or an agent key (slos_...)>.
// The gateway check is off for this function so an agent key can be sent as the
// bearer token; the function checks every caller itself.
//
// POST /functions/v1/fulfillment-api
//   { "operation": "list_buyer_questions", "input": { "client_id": "..." } }
//
// Every rule lives in ../_shared/fulfillment/core.ts. This file only turns an
// HTTP request into an operation call and the result into JSON.

import { FulfillmentError, ALL_OPERATION_NAMES, environmentRef, resolveCaller, runOperation } from "../_shared/fulfillment/core.ts";

// The SpearlanceOS screens call this from the browser. Callers are identified
// by the bearer token only (no cookies), so any origin may ask; what it gets
// still depends entirely on the token.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Expose-Headers": "Retry-After",
  "Access-Control-Max-Age": "600",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS },
  });
}

Deno.serve(async (req: Request) => {
  const meta = { request_id: crypto.randomUUID(), environment: environmentRef() };
  try {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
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
      const res = json(e.status, { ok: false, error: { code: e.code, message: e.message, details: e.details }, meta });
      const wait = (e.details as { retry_after_seconds?: number } | undefined)?.retry_after_seconds;
      if (e.code === "RATE_LIMITED" && wait) res.headers.set("Retry-After", String(wait));
      return res;
    }
    console.error("[fulfillment-api] unexpected:", e);
    return json(500, { ok: false, error: { code: "UPSTREAM_UNAVAILABLE", message: "Unexpected error." }, meta });
  }
});
