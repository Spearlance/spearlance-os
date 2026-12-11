// Agent chat relay (proof of concept).
//
// The SpearlanceOS Agent page talks to the hosted Spearlance agent (an eve
// deployment on Vercel) through this function, so the agent's access secret and
// the Vercel protection bypass never reach the browser.
//
// The agent itself is wired to the Dev Fulfillment server and synthetic
// clients, whichever SpearlanceOS environment this relay runs in.
//
// Authorization: Bearer <a signed-in admin's session token>. The gateway check
// is off; the function checks every caller itself (valid session, admin role).
// It does not depend on the Fulfillment rollout flag.
//
// Only four eve session routes are relayed:
//   POST /agent-chat/session                  start a conversation
//   POST /agent-chat/session/:id              follow-up message or answers
//   POST /agent-chat/session/:id/cancel       stop the running turn
//   GET  /agent-chat/session/:id/stream       NDJSON event stream (startIndex=<line>)
//
// Known limits: a session is addressed by its id alone, so any admin who holds
// an id can read that conversation (ids are unguessable; per-user ownership
// belongs with the conversation store, gap G3). There is no rate limit here.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";

const SESSION_ID = "[A-Za-z0-9_-]{8,80}";
const ROUTES: Array<{ method: string; pattern: RegExp }> = [
  { method: "POST", pattern: /^\/session$/ },
  { method: "POST", pattern: new RegExp(`^/session/${SESSION_ID}$`) },
  { method: "POST", pattern: new RegExp(`^/session/${SESSION_ID}/cancel$`) },
  { method: "GET", pattern: new RegExp(`^/session/${SESSION_ID}/stream$`) },
];
const MAX_BODY_BYTES = 200_000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Expose-Headers": "x-eve-stream-version, x-eve-session-id",
  "Access-Control-Max-Age": "600",
};

function fail(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS },
  });
}

/** Returns null when the caller is a signed-in admin, otherwise the refusal. */
async function refuseUnlessAdmin(req: Request): Promise<Response | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return fail(401, "UNAUTHENTICATED", "A bearer token is required.");
  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await db.auth.getUser(token);
  if (userError || !userData?.user) return fail(401, "UNAUTHENTICATED", "The token is missing, invalid or expired.");
  // The role comes from the database, never from the token's editable metadata.
  const { data: isAdmin, error: roleError } = await db.rpc("has_role", { _user_id: userData.user.id, _role: "admin" });
  if (roleError) {
    console.error("[agent-chat] has_role:", roleError);
    return fail(503, "UPSTREAM_UNAVAILABLE", "Your access could not be checked. Try again.");
  }
  if (isAdmin !== true) return fail(403, "FORBIDDEN", "Only an admin can talk to the agent.");
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const agentUrl = (Deno.env.get("EVE_AGENT_URL") ?? "").replace(/\/+$/, "");
    const agentBearer = Deno.env.get("EVE_AGENT_BEARER") ?? "";
    const bypass = Deno.env.get("EVE_AGENT_VERCEL_BYPASS") ?? "";
    if (!/^https:\/\//.test(agentUrl) || !agentBearer) {
      return fail(503, "NOT_CONFIGURED", "The agent connection is not configured.");
    }

    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*?\/agent-chat/, "") || "/";
    if (!ROUTES.some((r) => r.method === req.method && r.pattern.test(path))) {
      return fail(404, "NOT_FOUND", "Unknown agent route.");
    }

    const refusal = await refuseUnlessAdmin(req);
    if (refusal) return refusal;

    const target = new URL(`${agentUrl}/eve/v1${path}`);
    if (req.method === "GET") {
      const start = url.searchParams.get("startIndex");
      if (start !== null && /^\d{1,9}$/.test(start)) target.searchParams.set("startIndex", start);
      // A bounded catch-up read: stops at the recorded end instead of following.
      if (url.searchParams.get("follow") === "false") target.searchParams.set("follow", "false");
    }

    const headers: Record<string, string> = { Authorization: `Bearer ${agentBearer}` };
    if (bypass) headers["x-vercel-protection-bypass"] = bypass;

    let body: string | undefined;
    if (req.method === "POST") {
      body = await req.text();
      if (body.length > MAX_BODY_BYTES) return fail(413, "INVALID_INPUT", "The message is too long.");
      if (body) headers["Content-Type"] = "application/json";
    }

    // redirect: "manual" so the agent secrets are never forwarded to another host.
    const upstream = await fetch(target, { method: req.method, headers, body, redirect: "manual", signal: req.signal });
    if (upstream.status >= 300 && upstream.status < 400) {
      console.error("[agent-chat] agent redirected; check EVE_AGENT_URL and the bypass secret");
      return fail(502, "UPSTREAM_UNAVAILABLE", "The agent could not be reached.");
    }

    const out = new Headers(CORS);
    out.set("Cache-Control", "no-store, no-transform");
    out.set("Content-Type", upstream.headers.get("content-type") ?? "application/json");
    for (const name of ["x-eve-stream-version", "x-eve-session-id"]) {
      const value = upstream.headers.get(name);
      if (value) out.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return new Response(null, { status: 499, headers: CORS });
    console.error("[agent-chat] unexpected:", e);
    return fail(502, "UPSTREAM_UNAVAILABLE", "The agent could not be reached.");
  }
});
