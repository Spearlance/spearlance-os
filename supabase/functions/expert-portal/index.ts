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
//   begin_image_upload            link token + session + { mime_type, size_bytes, image_kind }. Returns a ONE-TIME
//                                 signed upload URL for exactly one server-chosen path in the private bucket.
//   confirm_image_upload          link token + session + { image_id, width?, height? }. The function itself looks at
//                                 the stored object (real size, first bytes) and refuses and deletes anything that is
//                                 not a real JPEG, PNG or WebP of at most 10 MB; the client's type is never trusted.
//   update_image                  link token + session + { image_id, caption?, alt_text?, make_main? }
//   remove_image                  link token + session + { image_id }. Soft delete; the stored object is deleted.
//   list_pitches                  link token + session. This expert's own pitches only (see below).
//   save_pitch_input              link token + session + { pitch_id, expert_input?, draft_text? }. The expert's own notes, and/or
//                                 their edit of the wording while it waits for approval.
//   approve_pitch                 link token + session + { pitch_id, typed_name, shown_text }. shown_text is the exact wording the
//                                 expert was looking at: if it is no longer the current wording nothing is approved (409 changed).
//   decline_pitch                 link token + session + { pitch_id, reason? }.
//   list_knowledge               link token + session. The statements put to THIS expert (needing them, confirmed by them, or
//                                 rejected by them): the words, topic, type, the passage and interview they came from. NEVER our
//                                 notes, who proposed it, its sensitivity or status columns, the team's own rejections, statements
//                                 not yet asked, or another expert's statements.
//   review_knowledge              link token + session + { item_id, decision: confirm | reject | correct, typed_name?, shown_text?,
//                                 statement?, reason? }. confirm needs typed_name and shown_text (the exact words the expert was
//                                 looking at: if they changed, nothing is confirmed, 409 changed). correct needs typed_name,
//                                 shown_text and the corrected statement: the expert's own wording is confirmed by them, and our
//                                 team must still confirm it before it can be used. reject takes an optional reason.
//                                 A statement that is not this expert's, or not shown to them, is the generic 404.
//   A pitch that is not this expert's is the generic 404. What the expert sees of a pitch: the outlet, kind, what is asked, the
//   deadline, why we thought of them, the wording (not while it is still being prepared), their own notes, the dates and the
//   placement address. NEVER internal notes, the match score, staff names, another expert's pitches or another opportunity.
//   get_profile now carries `images`: id, kind, caption, alt_text, review, width, height and a 1-hour signed READ URL.
//   The storage path and bucket name are never returned (only inside the signed URLs themselves).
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
//   409 {"error":"changed"}                the wording changed since the expert opened it; nothing was approved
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
const BUCKET = "expert-media";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const READ_URL_SECONDS = 3600;
const IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;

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

const imageId = z.string().uuid();
const dimension = z.number().int().min(1).max(20000).optional();
const imageText = z.union([z.string().trim().max(300), z.null()]).optional();

const pitchId = z.string().uuid();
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
  z.object({ action: z.literal("begin_image_upload"), mime_type: z.enum(IMAGE_MIMES), size_bytes: z.number().int().min(1).max(MAX_IMAGE_BYTES), image_kind: z.enum(["main", "additional"]) }).strict(),
  z.object({ action: z.literal("confirm_image_upload"), image_id: imageId, width: dimension, height: dimension }).strict(),
  z.object({ action: z.literal("update_image"), image_id: imageId, caption: imageText, alt_text: imageText, make_main: z.boolean().optional() }).strict(),
  z.object({ action: z.literal("remove_image"), image_id: imageId }).strict(),
  z.object({ action: z.literal("list_pitches") }).strict(),
  z.object({ action: z.literal("save_pitch_input"), pitch_id: pitchId, expert_input: z.union([z.string().max(10000), z.null()]).optional(), draft_text: z.string().min(1).max(10000).optional() }).strict(),
  z.object({ action: z.literal("approve_pitch"), pitch_id: pitchId, typed_name: z.string().min(1).max(200), shown_text: z.string().min(1).max(10000) }).strict(),
  z.object({ action: z.literal("decline_pitch"), pitch_id: pitchId, reason: z.union([z.string().max(2000), z.null()]).optional() }).strict(),
  z.object({ action: z.literal("list_knowledge") }).strict(),
  z.object({
    action: z.literal("review_knowledge"), item_id: z.string().uuid(), decision: z.enum(["confirm", "reject", "correct"]),
    typed_name: z.string().max(200).optional(), shown_text: z.string().min(1).max(4000).optional(), statement: z.string().min(1).max(4000).optional(),
    reason: z.union([z.string().max(2000), z.null()]).optional(),
  }).strict(),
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

// deno-lint-ignore no-explicit-any
type Db = any;

// The database hands this function storage paths; the page gets signed read URLs and nothing else.
async function publicImages(db: Db, images: unknown): Promise<unknown[]> {
  if (!Array.isArray(images) || images.length === 0) return [];
  const rows = images.filter((i): i is Record<string, unknown> => !!i && typeof i === "object" && typeof (i as Record<string, unknown>).storage_path === "string");
  const paths = rows.map((i) => i.storage_path as string);
  const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, READ_URL_SECONDS);
  const byPath = new Map<string, string>();
  for (const d of (data ?? []) as { path: string | null; signedUrl: string | null }[]) if (d.path && d.signedUrl) byPath.set(d.path, d.signedUrl);
  const expires = new Date(Date.now() + READ_URL_SECONDS * 1000 - 5000).toISOString();
  return rows.map((i) => ({
    id: i.id, kind: i.kind, caption: i.caption ?? null, alt_text: i.alt_text ?? null, width: i.width ?? null, height: i.height ?? null,
    review: i.review, url: byPath.get(i.storage_path as string) ?? null, url_expires_at: expires,
  }));
}

async function answer(env: Envelope | null, db: Db): Promise<Response> {
  if (!env || typeof env !== "object") return json(503, { error: "unavailable" });
  if (env.ok === true) {
    // Never pass a path on: only the profile's images (turned into signed URLs) leave this function.
    const { ok: _ok, storage_path: _p, stale_paths: _s, ...rest } = env as Record<string, unknown>;
    const profile = rest.profile as Record<string, unknown> | undefined;
    if (profile && typeof profile === "object") rest.profile = { ...profile, images: await publicImages(db, profile.images) };
    return json(200, { ok: true, ...rest });
  }
  switch (env.code) {
    case "not_found": return NOT_FOUND();
    case "rate_limited": return json(429, { error: "rate_limited" });
    case "changed": return json(409, { error: "changed" });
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

// ---------------------------------------------------------------------------
// Images. The bucket is private and has no policy for any client role: only this function (service role)
// touches it. The browser gets a one-time signed upload URL for one server-chosen path; before an image is
// activated this function looks at the stored object itself.
// ---------------------------------------------------------------------------
// deno-lint-ignore no-explicit-any
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<any>;

async function dropObjects(db: Db, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    await db.storage.from(BUCKET).remove(paths);
  } catch (_e) {
    console.error("[expert-portal] object cleanup failed");
  }
}

/** What the first bytes say the file really is. The declared type and the file name are never trusted. */
function sniffImage(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

async function firstBytes(db: Db, path: string, n: number): Promise<Uint8Array | null> {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) return null;
  const res = await fetch(data.signedUrl, { headers: { Range: `bytes=0-${n - 1}` } });
  if (!res.ok || !res.body) return null;
  const reader = res.body.getReader();
  const out = new Uint8Array(n);
  let got = 0;
  while (got < n) {
    const { value, done } = await reader.read();
    if (done || !value) break;
    const take = Math.min(value.length, n - got);
    out.set(value.subarray(0, take), got);
    got += take;
  }
  try { await reader.cancel(); } catch { /* done reading */ }
  return out.subarray(0, got);
}

/** The object's real size, from Storage's own metadata (null when it does not exist). */
async function objectSize(db: Db, path: string): Promise<number | null> {
  const slash = path.lastIndexOf("/");
  const { data, error } = await db.storage.from(BUCKET).list(path.slice(0, slash), { limit: 5, search: path.slice(slash + 1) });
  if (error || !Array.isArray(data)) return null;
  const hit = data.find((o: { name: string }) => o.name === path.slice(slash + 1));
  const size = hit?.metadata?.size;
  return typeof size === "number" ? size : null;
}

async function beginUpload(db: Db, rpc: Rpc, token: string, session: string | null,
  input: { mime_type: string; size_bytes: number; image_kind: string }): Promise<Response> {
  const out = await rpc("expert_portal_begin_image_upload", {
    _token: token, _session: session, _mime_type: input.mime_type, _size_bytes: input.size_bytes, _image_kind: input.image_kind,
  });
  if (!out || out.ok !== true) return answer(out, db);
  if (Array.isArray(out.stale_paths)) await dropObjects(db, out.stale_paths.filter((p: unknown): p is string => typeof p === "string"));
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(out.storage_path);
  if (error || !data?.signedUrl) {
    console.error("[expert-portal] signed upload url failed");
    await rpc("expert_portal_remove_image", { _token: token, _session: session, _image_id: out.image_id });
    return json(503, { error: "unavailable" });
  }
  return json(200, { ok: true, image_id: out.image_id, upload_url: data.signedUrl, max_bytes: MAX_IMAGE_BYTES });
}

async function confirmUpload(db: Db, rpc: Rpc, token: string, session: string | null,
  input: { image_id: string; width?: number; height?: number }): Promise<Response> {
  const found = await rpc("expert_portal_get_image_path", { _token: token, _session: session, _image_id: input.image_id });
  if (!found || found.ok !== true) return answer(found, db);
  const path = found.storage_path as string;
  const refuse = async () => {
    // Delete what was uploaded and retire the pending row. The expert only learns that the file was not accepted.
    await dropObjects(db, [path]);
    await rpc("expert_portal_remove_image", { _token: token, _session: session, _image_id: input.image_id });
    return json(400, { error: "invalid", fields: ["file"] });
  };
  const size = await objectSize(db, path);
  if (size === null || size < 1 || size > MAX_IMAGE_BYTES) return await refuse();
  const head = await firstBytes(db, path, 16);
  const real = head ? sniffImage(head) : null;
  if (!real || real !== found.mime_type) return await refuse();
  const out = await rpc("expert_portal_confirm_image_upload", {
    _token: token, _session: session, _image_id: input.image_id, _actual_size: size, _actual_mime: real,
    _width: input.width ?? null, _height: input.height ?? null,
  });
  if (out && out.ok === false && (out.code === "invalid")) return await refuse();
  return answer(out, db);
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
    const answerOf = (env: Envelope | null) => answer(env, db);
    switch (input.action) {
      case "check": return answerOf(await rpc("expert_portal_check", { _token: token }));
      case "sign_in": return answerOf(await rpc("expert_portal_sign_in", { _token: token, _password: input.password }));
      case "set_password":
        return answerOf(await rpc("expert_portal_set_password", { _token: token, _setup_code: input.setup_code, _password: input.password }));
      case "sign_out": return answerOf(await rpc("expert_portal_sign_out", { _token: token, _session: s }));
      case "get_profile": return answerOf(await rpc("expert_portal_get_profile", { _token: token, _session: s }));
      case "submit_onboarding": return answerOf(await rpc("expert_portal_submit_onboarding", { _token: token, _session: s }));
      case "update_profile": return answerOf(await rpc("expert_portal_update_profile", { _token: token, _session: s, _patch: input.patch }));
      case "save_credential":
        return answerOf(await rpc("expert_portal_save_credential", { _token: token, _session: s, _id: input.id ?? null, _data: input.data }));
      case "save_membership":
        return answerOf(await rpc("expert_portal_save_membership", { _token: token, _session: s, _id: input.id ?? null, _data: input.data }));
      case "save_profile_url":
        return answerOf(await rpc("expert_portal_save_profile_url", { _token: token, _session: s, _id: input.id ?? null, _data: input.data }));
      case "begin_image_upload": return await beginUpload(db, rpc, token, s, input);
      case "confirm_image_upload": return await confirmUpload(db, rpc, token, s, input);
      case "update_image":
        return answerOf(await rpc("expert_portal_update_image", {
          _token: token, _session: s, _image_id: input.image_id, _caption: input.caption ?? null, _alt_text: input.alt_text ?? null, _make_main: input.make_main ?? false,
        }));
      case "list_pitches": return answerOf(await rpc("expert_portal_list_pitches", { _token: token, _session: s }));
      case "save_pitch_input": {
        const patch: Record<string, unknown> = {};
        if (input.expert_input !== undefined) patch.expert_input = input.expert_input;
        if (input.draft_text !== undefined) patch.draft_text = input.draft_text;
        return answerOf(await rpc("expert_portal_save_pitch_input", { _token: token, _session: s, _pitch_id: input.pitch_id, _patch: patch }));
      }
      case "approve_pitch":
        return answerOf(await rpc("expert_portal_approve_pitch", { _token: token, _session: s, _pitch_id: input.pitch_id, _typed_name: input.typed_name, _shown_text: input.shown_text }));
      case "decline_pitch":
        return answerOf(await rpc("expert_portal_decline_pitch", { _token: token, _session: s, _pitch_id: input.pitch_id, _reason: input.reason ?? null }));
      case "list_knowledge": return answerOf(await rpc("expert_portal_list_knowledge", { _token: token, _session: s }));
      case "review_knowledge":
        return answerOf(await rpc("expert_portal_review_knowledge", {
          _token: token, _session: s, _item_id: input.item_id, _action: input.decision, _typed_name: input.typed_name ?? null,
          _shown_text: input.shown_text ?? null, _statement: input.statement ?? null, _reason: input.reason ?? null,
        }));
      case "remove_image": {
        const out = await rpc("expert_portal_remove_image", { _token: token, _session: s, _image_id: input.image_id });
        if (out && out.ok === true && typeof out.storage_path === "string") await dropObjects(db, [out.storage_path]);
        return answerOf(out);
      }
    }
  } catch (_e) {
    // Nothing from the request is logged.
    console.error("[expert-portal] unexpected error");
    return json(503, { error: "unavailable" });
  }
});
