// Expert approvals link: the public, no-login endpoint behind the page at /expert.
//
// POST /functions/v1/expert-portal      { "action": "...", ...fields }
//
// Transport (documented choice):
//   Authorization: Bearer <link token>      the link, 43+ URL-safe characters. HEADER ONLY: it is
//                                           never accepted in a path, a query string or the body,
//                                           so it never lands in a server or proxy log line.
//   x-expert-session: <session token>       from sign_in or set_password; needed for every data action.
//   Passwords and setup codes travel in the POST body only.
//
// Actions:
//   check                         link token only. Says only that a valid link needs a password
//                                 (state: password_required) or a first-time setup (setup_required).
//   set_password                  link token + { setup_code, password }. Returns a session.
//   sign_in                       link token + { password }. Returns a session.
//   sign_out                      link token + session.
//   get_profile                   link token + session.
//   update_profile                link token + session + { patch }
//   save_credential               link token + session + { id?, data }
//   save_membership               link token + session + { id?, data }
//   save_profile_url              link token + session + { id?, data }
//   submit_onboarding             link token + session.
//
// This function never queries a table. It calls the SECURITY DEFINER functions expert_portal_*,
// executable only by service_role, which do ALL authorization: link status, expert and client
// state, the Authority module, the feature flag, password and setup code, lockout, sessions and
// the per-link rate limits. It never logs the token, a session, a password, a setup code or a
// request body, and never echoes any of them back.
//
// Errors (the only shapes ever returned):
//   404 {"error":"not_found"}              unknown, revoked, or otherwise not working: one answer
//   401 {"error":"signin_required"}        link fine, no valid session
//   401 {"error":"invalid_credentials"}    wrong password or wrong setup code (same answer for both)
//   429 {"error":"locked"}                 sign-in locked for 15 minutes
//   429 {"error":"rate_limited"}           over 120 reads or 30 writes in the rolling hour
//   400 {"error":"invalid","fields":[...]} field names only
//   405/413/503 for method, size and outage.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import { z } from "https://esm.sh/zod@3.23.8";

// Like the other public functions of this project the answer is open to any origin: the caller is
// identified by headers only (no cookies, no credentials), so an origin check would protect nothing.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, x-expert-session, apikey, x-client-info",
  "Access-Control-Max-Age": "600",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...CORS },
  });
}
const NOT_FOUND = () => json(404, { error: "not_found" });

const MAX_BODY_BYTES = 120_000;

// ---------------------------------------------------------------------------
// Input. Limits match the table constraints; the database checks them again.
// ---------------------------------------------------------------------------
const text = (max: number) => z.string().trim().min(1).max(max);
const clearText = (max: number) => z.union([z.string().trim().max(max), z.null()]);
const httpUrl = z.string().trim().min(1).max(2000).regex(/^https?:\/\/[^\s<>"'`\\]+$/i, "url");
const clearUrl = z.union([z.literal(""), z.null(), httpUrl]);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");
const clearDate = z.union([isoDate, z.literal(""), z.null()]);
const optId = z.union([z.string().uuid(), z.null()]).optional();

const CREDENTIAL_TYPES = ["award", "certification", "licence", "accreditation", "other"] as const;
const CREDENTIAL_STATUSES = ["active", "expired", "revoked", "pending", "unknown"] as const;
const RELATIONSHIP_TYPES = ["member", "partner", "sponsor", "board", "accredited", "supplier", "other"] as const;
const MEMBERSHIP_STATUSES = ["active", "lapsed", "pending", "unknown"] as const;
const PROFILE_TYPES = ["social", "directory", "professional", "licensing", "knowledge_base", "review_site", "other", "author_bio", "official_bio", "podcast_profile", "expert_platform"] as const;

const patchSchema = z.object({
  role_title: clearText(200).optional(),
  short_bio: clearText(600).optional(),
  long_bio: clearText(20000).optional(),
  headshot_url: clearUrl.optional(),
  preferred_topics: z.array(z.string().trim().max(100)).max(100).optional(),
  availability_notes: clearText(2000).optional(),
}).strict();

const credentialSchema = z.object({
  credential_name: text(200).optional(),
  credential_type: z.enum(CREDENTIAL_TYPES).optional(),
  issuer: text(200).optional(),
  credential_number: clearText(120).optional(),
  credential_status: z.enum(CREDENTIAL_STATUSES).optional(),
  issued_date: clearDate.optional(),
  expiry_date: clearDate.optional(),
  evidence_url: clearUrl.optional(),
}).strict();

const membershipSchema = z.object({
  organization: text(200).optional(),
  relationship_type: z.enum(RELATIONSHIP_TYPES).optional(),
  membership_status: z.enum(MEMBERSHIP_STATUSES).optional(),
}).strict();

const profileUrlSchema = z.object({
  platform_name: text(200).optional(),
  profile_type: z.enum(PROFILE_TYPES).optional(),
  profile_url: httpUrl.optional(),
}).strict();

const password = z.string().min(1).max(200);
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("check") }).strict(),
  z.object({ action: z.literal("sign_out") }).strict(),
  z.object({ action: z.literal("get_profile") }).strict(),
  z.object({ action: z.literal("submit_onboarding") }).strict(),
  z.object({ action: z.literal("sign_in"), password }).strict(),
  z.object({ action: z.literal("set_password"), setup_code: z.string().min(1).max(40), password }).strict(),
  z.object({ action: z.literal("update_profile"), patch: patchSchema }).strict(),
  z.object({ action: z.literal("save_credential"), id: optId, data: credentialSchema }).strict(),
  z.object({ action: z.literal("save_membership"), id: optId, data: membershipSchema }).strict(),
  z.object({ action: z.literal("save_profile_url"), id: optId, data: profileUrlSchema }).strict(),
]);

// Field names only. Never the offending value.
function fieldNames(error: z.ZodError): string[] {
  const names = new Set<string>();
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const k of issue.keys) names.add(k);
    } else {
      const last = [...issue.path].reverse().find((p) => typeof p === "string");
      names.add(typeof last === "string" ? last : "request");
    }
  }
  return [...names].sort().slice(0, 20);
}

// ---------------------------------------------------------------------------
// The database's answer becomes an HTTP answer.
// ---------------------------------------------------------------------------
type Envelope = { ok?: boolean; code?: string; fields?: unknown } & Record<string, unknown>;

function answer(env: Envelope | null): Response {
  if (!env || typeof env !== "object") return json(503, { error: "unavailable" });
  if (env.ok === true) {
    const { ok: _ok, ...rest } = env;
    return json(200, { ok: true, ...rest });
  }
  switch (env.code) {
    case "not_found": return NOT_FOUND();
    case "rate_limited": return json(429, { error: "rate_limited" });
    case "locked": return json(429, { error: "locked" });
    case "unauthorized": return json(401, { error: "signin_required" });
    case "invalid_credentials": return json(401, { error: "invalid_credentials" });
    case "invalid": {
      const fields = Array.isArray(env.fields) ? env.fields.filter((f): f is string => typeof f === "string").slice(0, 20) : [];
      return json(400, { error: "invalid", fields });
    }
    default: return NOT_FOUND();
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  try {
    // The link token: header only.
    const auth = req.headers.get("authorization") ?? "";
    const m = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(auth);
    if (!m) return NOT_FOUND();
    const token = m[1];
    const session = req.headers.get("x-expert-session");
    if (session !== null && !/^[A-Za-z0-9_-]{43,128}$/.test(session)) return json(401, { error: "signin_required" });

    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return json(413, { error: "too_large" });
    let parsedJson: unknown;
    try {
      parsedJson = raw.trim() === "" ? {} : JSON.parse(raw);
    } catch {
      return json(400, { error: "invalid", fields: ["request"] });
    }
    const parsed = body.safeParse(parsedJson);
    if (!parsed.success) return json(400, { error: "invalid", fields: fieldNames(parsed.error) });
    const input = parsed.data;

    const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // deno-lint-ignore no-explicit-any
    const rpc = async (fn: string, args: Record<string, unknown>): Promise<any> => {
      const { data, error } = await db.rpc(fn, args);
      if (error) {
        // The code only: error text and arguments may carry what the caller sent.
        console.error(`[expert-portal] ${fn} failed (${error.code ?? "unknown"})`);
        return null;
      }
      return data;
    };
    const s = session ?? null;
    switch (input.action) {
      case "check": return answer(await rpc("expert_portal_check", { _token: token }));
      case "sign_in": return answer(await rpc("expert_portal_sign_in", { _token: token, _password: input.password }));
      case "set_password":
        return answer(await rpc("expert_portal_set_password", { _token: token, _setup_code: input.setup_code, _password: input.password }));
      case "sign_out": return answer(await rpc("expert_portal_sign_out", { _token: token, _session: s }));
      case "get_profile": return answer(await rpc("expert_portal_get_profile", { _token: token, _session: s }));
      case "submit_onboarding": return answer(await rpc("expert_portal_submit_onboarding", { _token: token, _session: s }));
      case "update_profile": return answer(await rpc("expert_portal_update_profile", { _token: token, _session: s, _patch: input.patch }));
      case "save_credential":
        return answer(await rpc("expert_portal_save_credential", { _token: token, _session: s, _id: input.id ?? null, _data: input.data }));
      case "save_membership":
        return answer(await rpc("expert_portal_save_membership", { _token: token, _session: s, _id: input.id ?? null, _data: input.data }));
      case "save_profile_url":
        return answer(await rpc("expert_portal_save_profile_url", { _token: token, _session: s, _id: input.id ?? null, _data: input.data }));
    }
  } catch (_e) {
    // Nothing from the request is logged.
    console.error("[expert-portal] unexpected error");
    return json(503, { error: "unavailable" });
  }
});
