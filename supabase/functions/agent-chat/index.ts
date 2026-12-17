// Staff-only relay. The client is a requested filter, never a grant.
// New sessions must be claimed before the agent may use its connections.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";

const SESSION = /^[A-Za-z0-9_-]{8,80}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validScope = (s: unknown): s is string => typeof s === "string" && (s === "agency" || UUID.test(s));
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-eve-scope",
  "Access-Control-Expose-Headers": "x-eve-stream-version, x-eve-session-id",
  "Access-Control-Max-Age": "600",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
const fail = (status: number, code: string, message: string) => json({ ok: false, error: { code, message } }, status);
const denied = () => fail(403, "FORBIDDEN", "Check your selected account and access, or start a new conversation.");
const unavailable = () => fail(503, "CHECK_UNAVAILABLE", "Account access could not be verified. Try again.");
const invalid = () => fail(400, "INVALID_INPUT", "Select an account and send a valid message.");

type Access = { allowed: boolean; modules?: string[]; client_name?: string; permissions?: Record<string, string> };
async function check(db: SupabaseClient, user: string, scope: string, session: string | null, claim = false): Promise<Access> {
  const { data, error } = await db.rpc("eve_check_scope", {
    _user_id: user, _scope: scope, _session_key: session, _claim: claim,
  });
  if (error || typeof data?.allowed !== "boolean") throw new Error("Scope verification unavailable");
  return data;
}

// Called by the hosted agent immediately before access, including background
// work. Resolve indirect task and QA targets without passing records to Eve.
async function agentCallback(req: Request, db: SupabaseClient, bearer: string, recall: boolean) {
  const hash = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const expected = await hash("Bearer " + bearer);
  const actual = await hash(req.headers.get("authorization") ?? "");
  if (expected.reduce((n, byte, i) => n | (byte ^ actual[i]), 0)) return denied();
  const body = await req.json();
  const { user, scope, session, task, qa, receipt, client } = body;
  if (typeof user !== "string" || !UUID.test(user) || !validScope(scope)
    || typeof session !== "string" || !SESSION.test(session)) return denied();
  if (recall) {
    // Only the orchestrator supplies its authenticated session binding.
    // The RPC verifies it and selects excerpts in the same database call.
    if (scope === "agency" || typeof body.query !== "string" || body.query.length > 120 ||
        Object.keys(body).some(k => !["user", "scope", "session", "query"].includes(k))) return denied();
    const { data, error } = await db.rpc("eve_recall_history", {
      _user_id: user, _scope: scope, _session_key: session, _query: body.query.trim(),
    });
    if (error || typeof data?.allowed !== "boolean") return unavailable();
    if (!data.allowed) return denied();
    if (!Array.isArray(data.messages) || data.messages.length > 4) return unavailable();
    return json({ allowed: true, messages: data.messages.map(({ role, content, at, seq, thread }: Record<string,unknown>) =>
      ({ role, content, at, seq, thread })) });
  }
  let access = await check(db, user, scope, session);
  if (!access.allowed) return json({ allowed: false });
  if (client !== undefined) {
    if (scope !== "agency" || typeof client !== "string" || !UUID.test(client)) return denied();
    access = await check(db, user, client, null);
    if (!access.allowed) return json({ allowed: false });
  }
  if (task !== undefined || qa !== undefined || receipt !== undefined) {
    if (scope === "agency" || (qa !== undefined && (task !== undefined || receipt !== undefined))) return denied();
    let id = task;
    for (const [key, table] of [[qa, "fulfillment_qa_requests"], [receipt, "execution_receipts"]]) {
      if (key === undefined) continue;
      if (typeof key !== "string" || !UUID.test(key)) return denied();
      const row = await db.from(table).select("client_id, task_ref_id").eq("id", key).maybeSingle();
      if (row.error || row.data?.client_id !== scope || (table === "execution_receipts" && row.data.task_ref_id !== task)) return denied();
      id = row.data.task_ref_id;
    }
    if (typeof id !== "string" || !UUID.test(id)) return denied();
    const { data, error } = await db.from("fulfillment_task_refs").select("client_id, module_key").eq("id", id).maybeSingle();
    if (error || data?.client_id !== scope || !access.modules?.includes(data.module_key)) return denied();
  }
  return json({ allowed: true, modules: access.modules, client_name: access.client_name, permissions: access.permissions });
}

// Reconstruct the wire payload. No browser-provided auth, stubs, model
// metadata, extra messages or session attributes may reach the agent.
function payload(raw: string, start: boolean): string | null {
  let value;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== "object" || Object.keys(value).length !== 1) return null;
  if (typeof value.message === "string" && value.message.trim()) {
    if (/(?:\bBearer\s+\S{8,}|\b(?:slos_|sk-)[A-Za-z0-9_-]{10,}|-----BEGIN [^\n]*PRIVATE KEY-----)/i.test(value.message)) return null;
    return JSON.stringify({ message: value.message });
  }
  if (start || !Array.isArray(value.answers) || value.answers.length !== 1) return null;
  const a = value.answers[0];
  if (!a || Object.keys(a).length !== 2 || ![a.interactionId, a.optionId].every(s => typeof s === "string" && s && s.length <= 512)) return null;
  return JSON.stringify({ answers: [{ interactionId: a.interactionId, optionId: a.optionId }] });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const agent = (Deno.env.get("EVE_AGENT_URL") ?? "").replace(/\/+$/, "");
    const bearer = Deno.env.get("EVE_AGENT_BEARER");
    const project = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!agent.startsWith("https://") || !bearer || !project || !key) return unavailable();
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*?\/agent-chat/, "");
    const options = { auth: { persistSession: false, autoRefreshToken: false } };
    // Never attach a browser's access token to the service client.
    const db = createClient(project, key, options);
    if ((path === "/check" || path === "/recall") && req.method === "POST") {
      return await agentCallback(req, db, bearer, path === "/recall");
    }
    const parts = /^\/session(?:\/([a-zA-Z0-9_-]{8,80})(?:\/(stream|cancel))?)?$/.exec(path);
    if (!parts || req.method !== (parts[2] === "stream" ? "GET" : "POST")) return fail(404, "NOT_FOUND", "Unknown agent route.");
    const session = parts[1] || null;
    const token = /^Bearer (\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    const unauthenticated = () => fail(401, "UNAUTHENTICATED", "Sign in again.");
    if (!token) return unauthenticated();
    const caller = createClient(project, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      ...options, global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data, error } = await caller.auth.getUser(token);
    if (error || !data?.user) return unauthenticated();
    const user = data.user.id;
    const role = await caller.rpc("has_role", { _user_id: user, _role: "admin" });
    if (role.error) return unavailable();
    if (role.data !== true) return denied();
    const scope = req.headers.get("x-eve-scope");
    if (!validScope(scope)) return invalid();
    const access = await check(db, user, scope, session);
    if (!access.allowed) return denied();

    const target = new URL(agent + "/eve/v1" + path);
    const headers: Record<string, string> = {
      Authorization: "Bearer " + bearer, "x-eve-user": user, "x-eve-scope": scope,
      "x-eve-project": new URL(project).hostname.split(".")[0],
    };
    const bypass = Deno.env.get("EVE_AGENT_VERCEL_BYPASS");
    if (bypass) headers["x-vercel-protection-bypass"] = bypass;
    let body: string | undefined;
    if (req.method === "GET") {
      const start = url.searchParams.get("startIndex");
      if (start !== null && /^\d{1,9}$/.test(start)) target.searchParams.set("startIndex", start);
      if (url.searchParams.get("follow") === "false") target.searchParams.set("follow", "false");
    } else {
      const raw = await req.text();
      if (new TextEncoder().encode(raw).length > 200_000) return fail(413, "INVALID_INPUT", "The message is too long.");
      if (parts[2] === "cancel") {
        if (raw) return invalid();
      } else {
        const safe = payload(raw, !session);
        if (!safe) return invalid();
        // Only reconstructed, structured answers can authorize a tool. Eve can
        // interpret ordinary text (including "1") as an answer on its own.
        // Do not forward any decision headers supplied by the browser.
        const { message, answers } = JSON.parse(safe);
        const answer = answers?.[0];
        if (answer && ["approve", "deny"].includes(answer.optionId)) {
          headers["x-eve-decision"] = encodeURIComponent(JSON.stringify([session, answer.interactionId, answer.optionId]));
        }
        // Native specialist dispatch has no tool-level response callback.
        // Quote ambiguous chat replies when delegation needs consent. Match
        // Eve's option IDs, labels and Number() parsing, including "1.0".
        const ambiguous = session && access.permissions?.content === "ask" && typeof message === "string" &&
          (["approve", "deny", "approve once", "reject"].includes(message.trim().toLowerCase()) ||
           [1, 2].includes(Number(message)));
        body = ambiguous ? JSON.stringify({ message: JSON.stringify(message) }) : safe;
        headers["Content-Type"] = "application/json";
      }
    }
    const upstream = await fetch(target, { method: req.method, headers, body, redirect: "manual", signal: req.signal });
    if (!upstream.ok) return fail(upstream.status >= 400 ? upstream.status : 502, "AGENT_ERROR", "Eve could not complete this request.");
    const out = new Headers(CORS);
    out.set("Cache-Control", "no-store, no-transform");
    out.set("Content-Type", upstream.headers.get("content-type") ?? "application/json");
    const id = upstream.headers.get("x-eve-session-id");
    if (session && id && id !== session) return denied();
    if (id) out.set("x-eve-session-id", id);
    const version = upstream.headers.get("x-eve-stream-version");
    if (version) out.set("x-eve-stream-version", version);
    if (req.method === "GET") return new Response(upstream.body, {status:upstream.status,headers:out});
    const accepted = await upstream.json();
    const created = accepted?.sessionId;
    if (typeof created !== "string" || !SESSION.test(created) || typeof accepted.deliveryId !== "string"
      || (id && id !== created) || (session && session !== created)) return denied();
    if (!session && !(await check(db, user, scope, created, true)).allowed) return denied();
    return Response.json({sessionId:created,deliveryId:accepted.deliveryId}, {status:upstream.status,headers:out});
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return new Response(null, { status: 499, headers: CORS });
    return unavailable();
  }
});
