// Fulfillment service layer (Phase 2 reads, Phase 3 work coordination,
// Phase 4 module reads and narrow typed writes).
//
// One place for every rule an agent or the HTTP API must obey:
//   * The caller is whoever the bearer token says. A client_id in the request
//     is a filter, never proof of access.
//   * All data is read with the caller's own token, so row-level security in
//     the database applies as well.
//   * The service role key is used for one thing only: to check an agent key
//     (slos_...) and exchange it for that agent account's own short-lived
//     session. Every read and write after that runs as the agent, under
//     row-level security. The service client never touches client data.
//   * Every request is counted against a per-caller limit.
//   * Typed operations only. There is no generic query or update operation.
//   * Writes go through typed database functions that check access, the
//     module, duplicates, maker/verifier separation and approvals themselves.
//   * Explicit columns only. No credentials or free-form settings are returned.
//
// Used by supabase/functions/fulfillment-api and supabase/functions/fulfillment-mcp.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import { z } from "https://esm.sh/zod@3.23.8";
import { COLLECTION_STATUSES, ENTRY_POINT_LABELS, evaluateReport, HEALTH_CHECKS, MAX_ENTRY_POINTS, resolveSite, type HealthCheckName, type MonitoredSiteRef } from "./healthEvaluator.ts";
import type { OpsFactory, OpsHelpers, OpsModule } from "./opsKit.ts";
import { editOps } from "./opsEdits.ts";
import { aiVisibilityOps } from "./opsAiVisibility.ts";
import { agentMemoryOps } from "./opsAgentMemory.ts";
import { siteEditOps } from "./opsSiteEdits.ts";
import { appReadOps } from "./opsAppRead.ts";
import { appWriteOps } from "./opsAppWrite.ts";
import { expertOps } from "./opsExperts.ts";
import { pitchOps } from "./opsPitches.ts";
import { interviewOps } from "./opsInterviews.ts";
import { localAdsOps } from "./opsLocalAds.ts";
import { monitoringOps } from "./opsMonitoring.ts";

// Operation modules. Each file exports one factory (see opsKit.ts).
const EXTENSION_FACTORIES: OpsFactory[] = [editOps, localAdsOps, monitoringOps, aiVisibilityOps, agentMemoryOps, siteEditOps, appReadOps, appWriteOps, expertOps, pitchOps, interviewOps];

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "MODULE_DISABLED"
  | "INVALID_INPUT"
  | "UNKNOWN_OPERATION"
  | "MAPPING_MISSING"
  | "CONFLICT"
  | "APPROVAL_REQUIRED"
  | "RATE_LIMITED"
  | "UPSTREAM_UNAVAILABLE";

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  MODULE_DISABLED: 403,
  INVALID_INPUT: 400,
  UNKNOWN_OPERATION: 404,
  MAPPING_MISSING: 409,
  CONFLICT: 409,
  APPROVAL_REQUIRED: 403,
  RATE_LIMITED: 429,
  UPSTREAM_UNAVAILABLE: 503,
};

export class FulfillmentError extends Error {
  code: ErrorCode;
  status: number;
  details?: unknown;
  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

/** Never leak database error text to a caller; log it and return a fixed message. */
function upstream(where: string, error: unknown): FulfillmentError {
  console.error(`[fulfillment] ${where}:`, error);
  return new FulfillmentError("UPSTREAM_UNAVAILABLE", "The data store could not be read. Try again.");
}

/**
 * Typed database functions refuse with 'FF|CODE|message'. Those are safe to
 * show. Anything else is logged and hidden.
 */
function fromRpc(where: string, error: { message?: string }): FulfillmentError {
  const m = /^FF\|([A-Z_]+)\|(.*)$/s.exec(error?.message ?? "");
  if (m && Object.prototype.hasOwnProperty.call(STATUS, m[1])) {
    return new FulfillmentError(m[1] as ErrorCode, m[2]);
  }
  return upstream(where, error);
}

// ---------------------------------------------------------------------------
// Caller
// ---------------------------------------------------------------------------
export interface Caller {
  userId: string;
  role: "admin" | "fmm" | "agent";
  db: SupabaseClient;
}

export function environmentRef(): string {
  try {
    return new URL(Deno.env.get("SUPABASE_URL") ?? "").hostname.split(".")[0];
  } catch {
    return "unknown";
  }
}

// ---------------------------------------------------------------------------
// Agent keys. A key (slos_...) stands for one agent account. It is checked on
// every request, so revoking it works at once. The session it is exchanged for
// is the agent's own and is kept in memory only, until shortly before it expires.
// ---------------------------------------------------------------------------
const AGENT_KEY = /^slos_[0-9a-f]{64}$/;
const keySessions = new Map<string, { token: string; expiresAtMs: number }>();

async function sha256Hex(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function tokenForAgentKey(key: string): Promise<string> {
  const refused = new FulfillmentError("UNAUTHENTICATED", "The token is missing, invalid or expired.");
  if (!AGENT_KEY.test(key)) throw refused;
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!serviceKey) throw new FulfillmentError("UPSTREAM_UNAVAILABLE", "Agent keys are not available in this environment.");
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const hash = await sha256Hex(key);
  const { data, error } = await service.rpc("fulfillment_resolve_agent_key", { _key_hash: hash });
  if (error) throw upstream("fulfillment_resolve_agent_key", error);
  const row = (Array.isArray(data) ? data[0] : data) as { agent_user_id?: string; agent_email?: string } | undefined;
  if (!row?.agent_user_id || !row.agent_email) {
    keySessions.delete(hash);
    throw refused;
  }

  const cached = keySessions.get(hash);
  if (cached && cached.expiresAtMs - Date.now() > 120_000) return cached.token;

  // Exchange for the agent's own session: a one-time sign-in link is created
  // and used here, inside the function. Nothing is emailed.
  const link = await service.auth.admin.generateLink({ type: "magiclink", email: row.agent_email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) throw upstream("agent key exchange (link)", link.error ?? "no token");
  const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
  const verified = await anon.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  const session = verified.data?.session;
  if (verified.error || !session?.access_token || session.user?.id !== row.agent_user_id) {
    throw upstream("agent key exchange (verify)", verified.error ?? "no session");
  }
  keySessions.set(hash, { token: session.access_token, expiresAtMs: (session.expires_at ?? 0) * 1000 });
  return session.access_token;
}

export async function resolveCaller(req: Request): Promise<Caller> {
  const header = req.headers.get("Authorization") ?? "";
  let token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    throw new FulfillmentError("UNAUTHENTICATED", "A bearer token is required.");
  }
  if (token.startsWith("slos_")) {
    token = await tokenForAgentKey(token);
  }

  const db = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );

  const { data: userData, error: userError } = await db.auth.getUser(token);
  if (userError || !userData?.user) {
    throw new FulfillmentError("UNAUTHENTICATED", "The token is missing, invalid or expired.");
  }
  const userId = userData.user.id;

  // One database call answers: who this is (from the database, never from the
  // token's editable metadata), whether Fulfillment is switched on, and
  // whether the caller is within its request limit.
  const { data: entry, error: entryError } = await db.rpc("fulfillment_enter");
  if (entryError) throw upstream("fulfillment_enter", entryError);
  const e = (entry ?? {}) as { kind?: string | null; enabled?: boolean; allowed?: boolean; limit_per_minute?: number; retry_after_seconds?: number };
  const role = e.kind === "admin" || e.kind === "fmm" || e.kind === "agent" ? e.kind : null;
  if (!role) {
    throw new FulfillmentError("FORBIDDEN", "This account cannot use Fulfillment.");
  }
  if (!e.enabled) {
    throw new FulfillmentError("FORBIDDEN", "Fulfillment is not switched on in this environment.");
  }
  if (!e.allowed) {
    throw new FulfillmentError("RATE_LIMITED", `Too many requests. The limit is ${e.limit_per_minute} a minute for this account.`, {
      retry_after_seconds: e.retry_after_seconds ?? 60,
    });
  }

  return { userId, role, db };
}

/** Same answer for "no such client" and "not your client": existence is not revealed. */
async function assertClientAccess(caller: Caller, clientId: string): Promise<void> {
  const { data, error } = await caller.db.rpc("can_access_fulfillment", {
    _user_id: caller.userId,
    _client_id: clientId,
  });
  if (error) throw upstream("can_access_fulfillment", error);
  if (data !== true) {
    throw new FulfillmentError("FORBIDDEN", "You do not have access to this client.");
  }
}

async function moduleActive(caller: Caller, clientId: string, moduleKey: string): Promise<boolean> {
  const { data, error } = await caller.db.rpc("has_fulfillment_module", {
    _client_id: clientId,
    _module_key: moduleKey,
  });
  if (error) throw upstream("has_fulfillment_module", error);
  return data === true;
}

async function assertAnyModule(caller: Caller, clientId: string, moduleKeys: string[]): Promise<void> {
  const results = await Promise.all(moduleKeys.map((k) => moduleActive(caller, clientId, k)));
  if (!results.some(Boolean)) {
    throw new FulfillmentError(
      "MODULE_DISABLED",
      `This client does not have an active module for this request (needs one of: ${moduleKeys.join(", ")}).`,
      { required_any_of: moduleKeys },
    );
  }
}

// ---------------------------------------------------------------------------
// Input schemas (strict: unknown fields are refused)
// ---------------------------------------------------------------------------
const uuid = z.string().uuid();
const limit = z.number().int().min(1).max(200).default(50);
const cursor = z.string().max(64).optional();
const search = z.string().trim().min(1).max(200).optional();

const STAGES = ["problem_awareness", "solution_discovery", "provider_comparison", "purchase_decision", "post_purchase"] as const;
const COVERAGE = ["unknown", "unanswered", "partial", "adequate", "needs_review"] as const;
const EVIDENCE = ["heard", "searched", "community", "inferred"] as const;

const MODULES = ["website", "seo", "aeo", "authority", "ai_visibility", "local_seo", "google_ads"] as const;
const WORK_STATES = ["open", "in_qa", "qa_failed", "awaiting_approval", "complete", "cancelled"] as const;
const SYNC_STATES = ["pending", "confirmed", "dead"] as const;
const SCOPES = ["publish", "spend", "dns", "public_reply"] as const;
const SOURCE_TYPES = ["none", "buyer_question", "website_page", "service", "keyword", "technical_seo_issue", "authority_opportunity", "website_health_check"] as const;
const VERIFICATION = ["verified", "self_reported", "provider_reported", "inferred", "needs_review", "not_found", "stale"] as const;
const SEO_SECTIONS = ["summary", "keywords", "rankings", "competitors", "keyword_gaps", "technical_issues", "reports"] as const;
const ENGINES = ["google", "bing", "youtube", "other"] as const;
const DEVICES = ["desktop", "mobile", "not_applicable"] as const;
const INTENTS = ["informational", "navigational", "commercial", "transactional", "local", "unknown"] as const;
const KEYWORD_STATUS = ["tracked", "candidate", "paused", "retired"] as const;
const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
const ISSUE_STATES = ["open", "in_progress", "resolved", "ignored", "regressed"] as const;
const AUTHORITY_TYPES = ["entities", "profiles", "memberships", "credentials", "citations", "maps_listings", "media_features", "projects", "reviews", "backlinks", "baselines", "opportunities"] as const;
const PROFILE_TYPES = ["social", "directory", "professional", "licensing", "knowledge_base", "review_site", "other", "author_bio", "official_bio", "podcast_profile", "expert_platform"] as const;
const OPPORTUNITY_TYPES = ["backlink", "citation", "media_feature", "membership", "credential", "review", "profile", "other"] as const;
const OPPORTUNITY_STAGES = ["proposed", "approved", "in_progress", "won", "lost", "dismissed", "discovered", "qualified", "closed"] as const;
const OPPORTUNITY_PROVIDERS = ["featured", "manual", "review_mining", "other"] as const;
const OPPORTUNITY_KINDS = ["media_query", "podcast", "byline", "speaking", "award", "other"] as const;
const CHECK_RESULTS = ["pass", "warn", "fail", "unknown"] as const;
const REGISTRY_STATUSES = ["documented", "verified_active", "proposed", "paused", "held", "retired"] as const;
const RUN_STATUSES = ["succeeded", "partial", "failed", "skipped"] as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const httpUrl = z.string().trim().max(2000).regex(/^https?:\/\/[^\s]+$/i, "Use a full http or https URL.");
const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]{2,79}$/, "Use lower-case letters, digits, dash or underscore (3 to 80 characters).");
const provenance = {
  data_source: z.string().trim().min(1).max(120).optional(),
  source_url: httpUrl.optional(),
  verification_status: z.enum(VERIFICATION).optional(),
};
const key = z.string().trim().min(8).max(200).regex(/^[A-Za-z0-9._:\-]+$/, "Use letters, digits, dot, colon, dash or underscore.");
const text = (max: number) => z.string().trim().min(1).max(max);
// Free-form JSON is size-limited so a receipt cannot be used to store bulk data.
const smallJson = <T extends z.ZodTypeAny>(shape: T, maxBytes: number) =>
  shape.refine((v) => JSON.stringify(v ?? null).length <= maxBytes, `Must be under ${maxBytes} bytes of JSON.`);
const jsonObject = z.record(z.unknown());

const schemas = {
  get_client_tasks: z.object({
    client_id: uuid,
    module_key: z.enum(MODULES).optional(),
    work_state: z.enum(WORK_STATES).optional(),
    sync_state: z.enum(SYNC_STATES).optional(),
    limit,
    cursor,
  }).strict(),
  create_client_task: z.object({
    client_id: uuid,
    module_key: z.enum(MODULES),
    title: text(200),
    acceptance_criteria: text(4000),
    dedupe_key: key,
    description: z.string().trim().max(8000).optional(),
    source_type: z.enum(SOURCE_TYPES).default("none"),
    source_id: uuid.optional(),
    risk_level: z.enum(["standard", "high"]).default("standard"),
    action_scope: z.enum(SCOPES).optional(),
  }).strict(),
  record_execution: z.object({
    task_id: uuid,
    run_id: text(200),
    idempotency_key: key,
    result: z.enum(["succeeded", "partial", "failed"]),
    summary: text(4000),
    changes: smallJson(z.array(jsonObject).max(100), 32_000).default([]),
    external_ids: smallJson(z.record(z.string().max(500)), 8_000).default({}),
    evidence: smallJson(z.array(jsonObject).max(100), 32_000).default([]),
    cost: smallJson(jsonObject, 4_000).default({}),
  }).strict(),
  submit_for_qa: z.object({ task_id: uuid, receipt_id: uuid }).strict(),
  record_qa_result: z.object({
    qa_request_id: uuid,
    passed: z.boolean(),
    notes: text(4000),
    checks: smallJson(z.array(jsonObject).max(100), 32_000).default([]),
  }).strict(),
  request_approval: z.object({
    task_id: uuid,
    action_scope: z.enum(SCOPES),
    target: text(1000),
    payload: smallJson(jsonObject, 64_000),
    expires_in_minutes: z.number().int().min(5).max(10080).default(1440),
  }).strict(),
  check_approval: z.object({
    task_id: uuid,
    action_scope: z.enum(SCOPES),
    target: text(1000),
    payload: smallJson(jsonObject, 64_000),
  }).strict(),
  decide_approval: z.object({
    approval_id: uuid,
    approve: z.boolean(),
    reason: z.string().trim().max(2000).optional(),
  }).strict(),
  get_run_status: z.object({ task_id: uuid }).strict(),
  update_client_task: z.object({
    task_id: uuid,
    title: text(300).optional(),
    description: z.string().max(8000).optional(),
    acceptance_criteria: text(4000).optional(),
    due_date: isoDate.optional(),
    clear_due_date: z.boolean().default(false),
    expected_revision: z.number().int().min(0).optional(),
  }).strict(),
  assign_client_task: z.object({ task_id: uuid, assignee_ids: z.array(z.string().regex(/^[0-9]{1,20}$/)).max(10) }).strict(),
  add_task_comment: z.object({ task_id: uuid, body: text(5000), idempotency_key: key }).strict(),
  get_task_history: z.object({ task_id: uuid }).strict(),
  list_task_assignees: z.object({}).strict(),
  get_seo_workbook: z.object({
    client_id: uuid,
    section: z.enum(SEO_SECTIONS).default("summary"),
    status: z.string().trim().min(1).max(40).optional(),
    search,
    limit,
    cursor,
  }).strict(),
  upsert_keyword: z.object({
    client_id: uuid,
    keyword: text(300),
    search_engine: z.enum(ENGINES).default("google"),
    device: z.enum(DEVICES).default("desktop"),
    locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, "Use a locale such as en-US.").default("en-US"),
    target_market: z.string().trim().max(120).default(""),
    keyword_intent: z.enum(INTENTS).optional(),
    status: z.enum(KEYWORD_STATUS).optional(),
    target_page_ids: z.array(uuid).max(20).optional(),
    ...provenance,
  }).strict(),
  upsert_technical_issue: z.object({
    client_id: uuid,
    issue_type: z.string().regex(/^[a-z0-9_]{3,80}$/, "Use lower-case letters, digits and underscore (3 to 80 characters)."),
    affected_url: httpUrl.optional(),
    seo_severity: z.enum(SEVERITIES).optional(),
    issue_state: z.enum(ISSUE_STATES).optional(),
    http_status: z.number().int().min(100).max(599).optional(),
    h1: z.string().trim().max(500).optional(),
    on_page_score: z.number().min(0).max(100).optional(),
    notes: z.string().trim().max(4000).optional(),
    ...provenance,
  }).strict(),
  get_authority_map: z.object({ client_id: uuid }).strict(),
  list_authority_records: z.object({
    client_id: uuid,
    record_type: z.enum(AUTHORITY_TYPES),
    search,
    limit,
    cursor,
  }).strict(),
  upsert_authority_entity: z.object({
    client_id: uuid,
    entity_type: z.enum(["business", "expert"]),
    name: text(200),
    role_title: z.string().trim().max(200).optional(),
    description: z.string().trim().max(4000).optional(),
    is_primary: z.boolean().optional(),
    status: z.enum(["active", "former", "retired"]).optional(),
    ...provenance,
  }).strict(),
  upsert_authority_profile: z.object({
    client_id: uuid,
    entity_id: uuid,
    platform_name: text(120),
    profile_url: httpUrl,
    profile_type: z.enum(PROFILE_TYPES).optional(),
    sameas_eligibility: z.enum(["eligible", "not_eligible", "unknown"]).optional(),
    ...provenance,
  }).strict(),
  upsert_authority_opportunity: z.object({
    client_id: uuid,
    record_key: key,
    opportunity_type: z.enum(OPPORTUNITY_TYPES),
    title: text(300),
    organization: z.string().trim().max(200).optional(),
    opportunity_target: httpUrl.optional(),
    opportunity_rationale: z.string().trim().max(4000).optional(),
    opportunity_stage: z.enum(OPPORTUNITY_STAGES).optional(),
    opportunity_deadline: isoDate.optional(),
    entity_id: uuid.optional(),
    service_ids: z.array(uuid).max(20).optional(),
    data_source: provenance.data_source,
    source_url: provenance.source_url,
    provider: z.enum(OPPORTUNITY_PROVIDERS).optional(),
    provider_result_id: z.string().trim().min(1).max(200).optional(),
    opportunity_kind: z.enum(OPPORTUNITY_KINDS).optional(),
    outlet: z.string().trim().max(200).optional(),
    request_summary: z.string().trim().max(1000).optional(),
    request_detail: z.string().trim().max(10000).optional(),
    internal_notes: z.string().trim().max(10000).optional(),
    source_link: httpUrl.optional(),
  }).strict(),
  get_website_overview: z.object({ client_id: uuid }).strict(),
  get_website_health: z.object({
    client_id: uuid,
    site_url: httpUrl.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    overall_status: z.enum(CHECK_RESULTS).optional(),
    // Also return every report received for the days listed (the history).
    include_reports: z.boolean().optional(),
    limit,
    cursor,
  }).strict(),
  record_health_check: z.object({
    client_id: uuid,
    site_url: httpUrl,
    check_date: isoDate,
    collector: slug,
    // Idempotency key: the same id for the same site and day is accepted once.
    submission_id: key.optional(),
    // When the measurements were taken. Defaults to the time of the call.
    observed_at: z.string().datetime({ offset: true }).optional(),
    entry_points: smallJson(z.array(z.object({
      label: z.enum(ENTRY_POINT_LABELS),
      requested_url: httpUrl,
      ok: z.boolean().optional(),
      http_status: z.number().int().min(100).max(599).optional(),
      final_url: httpUrl.optional(),
      error: z.string().trim().max(300).optional(),
      redirect_hops: z.number().int().min(0).max(50).optional(),
      skipped: z.boolean().optional(),
    }).strict()).max(MAX_ENTRY_POINTS), 6_000).default([]),
    collection: z.object({
      status: z.enum(COLLECTION_STATUSES),
      reason: z.string().trim().min(3).max(500).optional(),
    }).strict().refine((c) => c.status === "ok" || !!c.reason, "A partial or untrusted collection needs a reason.").optional(),
    // An independent second look (another network or a browser) agreed.
    confirmed: z.boolean().optional(),
    probe: z.object({
      error: z.enum(["timeout", "dns", "connection", "tls"]).optional(),
      http_status: z.number().int().min(100).max(599).optional(),
      response_time_ms: z.number().min(0).max(600_000).optional(),
      tls_valid: z.boolean().optional(),
      tls_expires_on: isoDate.optional(),
      domain_expires_on: isoDate.optional(),
      domain_expiry_source: z.enum(["rdap", "whois", "registrar_account", "other"]).optional(),
      domain_lookup_error: z.string().trim().min(1).max(200).optional(),
      tls_lookup_error: z.string().trim().min(1).max(200).optional(),
      redirects_to_https: z.boolean().optional(),
      robots_txt_status: z.number().int().min(100).max(599).optional(),
      robots_blocks_all: z.boolean().optional(),
      sitemap_status: z.number().int().min(100).max(599).optional(),
      sitemap_url_count: z.number().int().min(0).max(10_000_000).optional(),
      homepage_marker_found: z.boolean().optional(),
      homepage_noindex: z.boolean().optional(),
    }).strict().default({}),
    checks: z.object(Object.fromEntries(HEALTH_CHECKS.map((c) => [c, z.enum(CHECK_RESULTS).optional()])) as Record<HealthCheckName, z.ZodOptional<z.ZodEnum<["pass", "warn", "fail", "unknown"]>>>).strict().default({}),
    notes: smallJson(z.array(z.object({ check: z.enum(HEALTH_CHECKS), detail: text(300) }).strict()).max(20), 6_000).default([]),
  }).strict(),
  list_routines: z.object({
    client_id: uuid.optional(),
    registry_status: z.enum(REGISTRY_STATUSES).optional(),
    module_key: z.string().trim().min(1).max(40).optional(),
    execution_platform: z.string().trim().min(1).max(40).optional(),
  }).strict(),
  report_routine_run: z.object({
    routine_key: slug,
    // Kept from the first version. Give succeeded, status, or both (they must agree).
    succeeded: z.boolean().optional(),
    status: z.enum(RUN_STATUSES).optional(),
    note: z.string().trim().max(500).optional(),
    client_id: uuid.optional(),
    // Idempotency key: the same run id for the same routine is accepted once.
    run_id: key.optional(),
    started_at: z.string().datetime({ offset: true }).optional(),
    finished_at: z.string().datetime({ offset: true }).optional(),
    // Did the routine itself work (collect and deliver)? Separate from what it found.
    collection_ok: z.boolean().optional(),
    items_processed: z.number().int().min(0).max(10_000_000).optional(),
    items_failed: z.number().int().min(0).max(10_000_000).optional(),
    // Items deliberately out of scope (for example sites not mapped to a client). Not failures.
    items_skipped: z.number().int().min(0).max(10_000_000).optional(),
    cost: z.number().min(0).max(100_000_000).optional(),
    cost_unit: z.enum(["viktor_credits", "usd", "none", "unknown"]).optional(),
    evidence_url: httpUrl.optional(),
  }).strict().refine((i) => i.succeeded !== undefined || i.status !== undefined, "Give succeeded or status.")
    .refine((i) => i.succeeded === undefined || i.status === undefined || i.succeeded === (i.status === "succeeded"),
      "succeeded and status disagree: succeeded is true only for the status \"succeeded\"."),
  list_clients: z.object({}).strict(),
  get_client_context: z.object({ client_id: uuid }).strict(),
  list_website_pages: z.object({
    client_id: uuid,
    page_type: z.string().trim().min(1).max(60).optional(),
    service_id: uuid.optional(),
    service_area_id: uuid.optional(),
    search,
    limit,
    cursor,
  }).strict(),
  list_buyer_questions: z.object({
    client_id: uuid,
    stage_key: z.enum([...STAGES, "unstaged"]).optional(),
    coverage_state: z.enum(COVERAGE).optional(),
    evidence_type: z.enum(EVIDENCE).optional(),
    service_id: uuid.optional(),
    service_area_id: uuid.optional(),
    page_id: uuid.optional(),
    search,
    limit,
    cursor,
  }).strict(),
};

export type OperationName = keyof typeof schemas;
export const OPERATION_NAMES = Object.keys(schemas) as OperationName[];

function decodeCursor(value: string | undefined): number {
  if (!value) return 0;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000) {
    throw new FulfillmentError("INVALID_INPUT", "The cursor is not valid.");
  }
  return n;
}

function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// An id filter that matches nothing, used when a join filter returns no ids.
const NO_MATCH = "00000000-0000-0000-0000-000000000000";

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------
async function listClients(caller: Caller) {
  // Returns id, name and website only, for the clients this caller may work on.
  const { data: clients, error } = await caller.db.rpc("fulfillment_list_clients");
  if (error) throw upstream("fulfillment_list_clients", error);

  const { data: modules, error: modError } = await caller.db
    .from("client_fulfillment_modules")
    .select("client_id, module_key, state, effective_from, effective_to");
  if (modError) throw upstream("client_fulfillment_modules", modError);

  const byClient = new Map<string, unknown[]>();
  for (const m of modules ?? []) {
    const list = byClient.get(m.client_id) ?? [];
    list.push({ module_key: m.module_key, state: m.state, effective_from: m.effective_from, effective_to: m.effective_to });
    byClient.set(m.client_id, list);
  }

  // The database limits this to what the caller may see: all clients for an
  // admin, assigned clients for an account manager or an agent account.
  return {
    clients: (clients ?? []).map((c: { id: string; name: string; website_url: string | null }) => ({
      id: c.id,
      name: c.name,
      website_url: c.website_url,
      modules: byClient.get(c.id) ?? [],
    })),
    note: "A module is usable only when its state is active and today is inside its effective dates. Use get_client_context for the checked answer.",
  };
}

async function getClientContext(caller: Caller, input: z.infer<typeof schemas.get_client_context>) {
  const clientId = input.client_id;
  await assertClientAccess(caller, clientId);

  const [client, catalogue, entitlements, services, areas, pageCount] = await Promise.all([
    caller.db.rpc("fulfillment_list_clients").then((r: { data: Array<{ id: string }> | null; error: unknown }) => ({
      data: (r.data ?? []).find((c) => c.id === clientId) ?? null,
      error: r.error,
    })),
    caller.db.from("fulfillment_modules").select("key, label, sort_order, is_available").order("sort_order"),
    caller.db.from("client_fulfillment_modules").select("module_key, state, effective_from, effective_to, approved_cadence").eq("client_id", clientId),
    caller.db.from("services").select("id, name, slug, status, target_page_id, verification_status").eq("client_id", clientId).order("name"),
    caller.db.from("service_areas").select("id, name, market_type, region, city, country, status, verification_status").eq("client_id", clientId).order("name"),
    caller.db.from("website_pages").select("id", { count: "exact", head: true }).eq("client_id", clientId),
  ]);
  for (const [name, r] of Object.entries({ client, catalogue, entitlements, services, areas, pageCount })) {
    if (r.error) throw upstream(name, r.error);
  }
  if (!client.data) {
    throw new FulfillmentError("FORBIDDEN", "You do not have access to this client.");
  }

  const rows = new Map((entitlements.data ?? []).map((e: { module_key: string }) => [e.module_key, e]));
  const modules = await Promise.all(
    (catalogue.data ?? []).map(async (m: { key: string; label: string; is_available: boolean }) => {
      const e = rows.get(m.key) as { state: string; effective_from: string | null; effective_to: string | null; approved_cadence: string | null } | undefined;
      const active = e?.state === "active" ? await moduleActive(caller, clientId, m.key) : false;
      return {
        module_key: m.key,
        label: m.label,
        available: m.is_available,
        state: e?.state ?? "not_configured",
        active,
        effective_from: e?.effective_from ?? null,
        effective_to: e?.effective_to ?? null,
        approved_cadence: e?.approved_cadence ?? null,
      };
    }),
  );

  const aeoActive = modules.some((m) => m.module_key === "aeo" && m.active);
  let buyerQuestions: Record<string, number> | null = null;
  if (aeoActive) {
    const { data, error } = await caller.db.from("buyer_question_current").select("coverage_state").eq("client_id", clientId);
    if (error) throw upstream("buyer_question_current", error);
    buyerQuestions = { total: 0, unknown: 0, unanswered: 0, partial: 0, adequate: 0, needs_review: 0 };
    for (const q of data ?? []) {
      buyerQuestions.total += 1;
      buyerQuestions[q.coverage_state] = (buyerQuestions[q.coverage_state] ?? 0) + 1;
    }
  }

  return {
    client: client.data,
    modules,
    services: services.data ?? [],
    service_areas: areas.data ?? [],
    counts: {
      website_pages: pageCount.count ?? 0,
      // null = the AEO module is not active for this client, so this is not reported.
      buyer_questions_by_coverage: buyerQuestions,
    },
    coverage_meaning: {
      unknown: "Never evaluated. Not a gap.",
      unanswered: "Evaluated; no adequate answer found. A confirmed gap.",
    },
  };
}

async function listWebsitePages(caller: Caller, input: z.infer<typeof schemas.list_website_pages>) {
  const clientId = input.client_id;
  await assertClientAccess(caller, clientId);
  await assertAnyModule(caller, clientId, ["website", "seo", "aeo"]);

  let idFilter: string[] | null = null;
  const narrow = (ids: string[]) => {
    idFilter = idFilter === null ? ids : idFilter.filter((id) => ids.includes(id));
  };
  if (input.service_id) {
    const { data, error } = await caller.db.from("website_page_services").select("page_id").eq("client_id", clientId).eq("service_id", input.service_id);
    if (error) throw upstream("website_page_services", error);
    narrow((data ?? []).map((r: { page_id: string }) => r.page_id));
  }
  if (input.service_area_id) {
    const { data, error } = await caller.db.from("website_page_service_areas").select("page_id").eq("client_id", clientId).eq("service_area_id", input.service_area_id);
    if (error) throw upstream("website_page_service_areas", error);
    narrow((data ?? []).map((r: { page_id: string }) => r.page_id));
  }

  const offset = decodeCursor(input.cursor);
  let query = caller.db
    .from("website_pages")
    .select("id, url, page_path, page_title, h1, page_type, content_status, index_status, http_status, word_count, canonical_url, published_on, data_source, verification_status, last_verified_at, last_crawled_at, updated_at")
    .eq("client_id", clientId)
    .order("page_path")
    .order("id")
    .range(offset, offset + input.limit);
  if (input.page_type) query = query.eq("page_type", input.page_type);
  if (input.search) {
    const p = likePattern(input.search);
    query = query.or(`page_title.ilike.${JSON.stringify(p)},page_path.ilike.${JSON.stringify(p)}`);
  }
  if (idFilter !== null) query = query.in("id", (idFilter as string[]).length ? idFilter : [NO_MATCH]);

  const { data, error } = await query;
  if (error) throw upstream("website_pages", error);
  const page = (data ?? []).slice(0, input.limit);
  const ids = page.map((p: { id: string }) => p.id);
  const aeoActive = await moduleActive(caller, clientId, "aeo");

  const [svc, area, bq] = await Promise.all([
    ids.length ? caller.db.from("website_page_services").select("page_id, service_id, relation_state").eq("client_id", clientId).in("page_id", ids) : Promise.resolve({ data: [], error: null }),
    ids.length ? caller.db.from("website_page_service_areas").select("page_id, service_area_id, relation_state").eq("client_id", clientId).in("page_id", ids) : Promise.resolve({ data: [], error: null }),
    ids.length && aeoActive ? caller.db.from("buyer_question_pages").select("page_id, question_id, relation_type, relation_state").eq("client_id", clientId).in("page_id", ids) : Promise.resolve({ data: [], error: null }),
  ]);
  if (svc.error) throw upstream("website_page_services", svc.error);
  if (area.error) throw upstream("website_page_service_areas", area.error);
  if (bq.error) throw upstream("buyer_question_pages", bq.error);

  const group = <T extends { page_id: string }>(rows: T[]) => {
    const m = new Map<string, Omit<T, "page_id">[]>();
    for (const { page_id, ...rest } of rows) {
      const list = m.get(page_id) ?? [];
      list.push(rest);
      m.set(page_id, list);
    }
    return m;
  };
  const svcBy = group(svc.data ?? []);
  const areaBy = group(area.data ?? []);
  const bqBy = group(bq.data ?? []);

  return {
    pages: page.map((p: { id: string }) => ({
      ...p,
      services: svcBy.get(p.id) ?? [],
      service_areas: areaBy.get(p.id) ?? [],
      // null = the AEO module is not active for this client, so this is not reported.
      buyer_questions: aeoActive ? (bqBy.get(p.id) ?? []) : null,
    })),
    next_cursor: (data ?? []).length > input.limit ? String(offset + input.limit) : null,
  };
}

async function listBuyerQuestions(caller: Caller, input: z.infer<typeof schemas.list_buyer_questions>) {
  const clientId = input.client_id;
  await assertClientAccess(caller, clientId);
  await assertAnyModule(caller, clientId, ["aeo"]);

  let idFilter: string[] | null = null;
  const narrow = (ids: string[]) => {
    idFilter = idFilter === null ? ids : idFilter.filter((id) => ids.includes(id));
  };
  const joins: Array<[string | undefined, string, string]> = [
    [input.service_id, "buyer_question_services", "service_id"],
    [input.service_area_id, "buyer_question_service_areas", "service_area_id"],
    [input.page_id, "buyer_question_pages", "page_id"],
  ];
  for (const [value, table, column] of joins) {
    if (!value) continue;
    const { data, error } = await caller.db.from(table).select("question_id").eq("client_id", clientId).eq(column, value);
    if (error) throw upstream(table, error);
    narrow((data ?? []).map((r: { question_id: string }) => r.question_id));
  }

  const offset = decodeCursor(input.cursor);
  let query = caller.db
    .from("buyer_question_current")
    .select("id, question_text, locale, intent, stage_key, client_stage_text, topic, priority, status, data_source, verification_status, coverage_state, answer_score, evaluation_rationale, last_evaluated_at, evaluation_method, evidence_count, strongest_evidence_type, last_observed_on, updated_at")
    .eq("client_id", clientId)
    .order("question_text")
    .order("id")
    .range(offset, offset + input.limit);
  if (input.stage_key === "unstaged") query = query.is("stage_key", null);
  else if (input.stage_key) query = query.eq("stage_key", input.stage_key);
  if (input.coverage_state) query = query.eq("coverage_state", input.coverage_state);
  if (input.evidence_type) query = query.eq("strongest_evidence_type", input.evidence_type);
  if (input.search) query = query.ilike("question_text", likePattern(input.search));
  if (idFilter !== null) query = query.in("id", (idFilter as string[]).length ? idFilter : [NO_MATCH]);

  const { data, error } = await query;
  if (error) throw upstream("buyer_question_current", error);
  const page = (data ?? []).slice(0, input.limit);
  const ids = page.map((q: { id: string }) => q.id);

  const empty = Promise.resolve({ data: [], error: null });
  const [pages, services, areas, stages] = await Promise.all([
    ids.length ? caller.db.from("buyer_question_pages").select("question_id, page_id, relation_type, relation_state").eq("client_id", clientId).in("question_id", ids) : empty,
    ids.length ? caller.db.from("buyer_question_services").select("question_id, service_id, relation_state").eq("client_id", clientId).in("question_id", ids) : empty,
    ids.length ? caller.db.from("buyer_question_service_areas").select("question_id, service_area_id, relation_state").eq("client_id", clientId).in("question_id", ids) : empty,
    caller.db.from("buyer_journey_stages").select("key, label, sort_order").order("sort_order"),
  ]);
  for (const [name, r] of Object.entries({ pages, services, areas, stages })) {
    if (r.error) throw upstream(name, r.error);
  }

  const group = <T extends { question_id: string }>(rows: T[]) => {
    const m = new Map<string, Omit<T, "question_id">[]>();
    for (const { question_id, ...rest } of rows) {
      const list = m.get(question_id) ?? [];
      list.push(rest);
      m.set(question_id, list);
    }
    return m;
  };
  const pagesBy = group(pages.data ?? []);
  const servicesBy = group(services.data ?? []);
  const areasBy = group(areas.data ?? []);

  return {
    stages: stages.data ?? [],
    questions: page.map((q: { id: string; coverage_state: string; last_evaluated_at: string | null }) => ({
      ...q,
      evaluated: q.last_evaluated_at !== null,
      // Only an evaluated, unanswered question is a confirmed gap. "unknown" means not evaluated.
      confirmed_gap: q.coverage_state === "unanswered",
      pages: pagesBy.get(q.id) ?? [],
      services: servicesBy.get(q.id) ?? [],
      service_areas: areasBy.get(q.id) ?? [],
    })),
    next_cursor: (data ?? []).length > input.limit ? String(offset + input.limit) : null,
  };
}

// ---------------------------------------------------------------------------
// Phase 3: work coordination. Reads use explicit columns; every write is one
// typed database function.
// ---------------------------------------------------------------------------
const TASK_COLUMNS =
  "id, client_id, module_key, title, description, acceptance_criteria, source_type, source_id, dedupe_key, risk_level, action_scope, sync_state, work_state, clickup_task_id, clickup_task_url, cached_status, cached_status_type, cached_at, due_date, assignee_ids, revision, clickup_synced_at, created_by, completed_at, created_at, updated_at";

// What a caller is shown of a task (no internal list or folder ids).
function publicTask(t: Record<string, unknown> | null) {
  if (!t) return t;
  const { clickup_list_id: _l, clickup_folder_id: _f, mapping_version: _m, ...rest } = t;
  return rest;
}

async function call(caller: Caller, fn: string, args: Record<string, unknown>) {
  const { data, error } = await caller.db.rpc(fn, args);
  if (error) throw fromRpc(fn, error);
  return data as Record<string, unknown>;
}

async function getClientTasks(caller: Caller, input: z.infer<typeof schemas.get_client_tasks>) {
  await assertClientAccess(caller, input.client_id);
  const offset = decodeCursor(input.cursor);
  let query = caller.db
    .from("fulfillment_task_refs")
    .select(TASK_COLUMNS)
    .eq("client_id", input.client_id)
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + input.limit);
  if (input.module_key) query = query.eq("module_key", input.module_key);
  if (input.work_state) query = query.eq("work_state", input.work_state);
  if (input.sync_state) query = query.eq("sync_state", input.sync_state);
  const { data, error } = await query;
  if (error) throw upstream("fulfillment_task_refs", error);
  return {
    tasks: (data ?? []).slice(0, input.limit),
    next_cursor: (data ?? []).length > input.limit ? String(offset + input.limit) : null,
    note: "sync_state says whether the task has reached ClickUp (pending, confirmed, dead). cached_status is ClickUp's last known status, for display only.",
  };
}

async function createClientTask(caller: Caller, input: z.infer<typeof schemas.create_client_task>) {
  if ((input.source_type === "none") !== (input.source_id === undefined)) {
    throw new FulfillmentError("INVALID_INPUT", "Give source_id together with a source_type other than none, or neither.");
  }
  if (input.risk_level === "high" && !input.action_scope) {
    throw new FulfillmentError("INVALID_INPUT", "High-risk work must name its action_scope.");
  }
  const out = await call(caller, "fulfillment_create_task", {
    _client_id: input.client_id,
    _module_key: input.module_key,
    _title: input.title,
    _acceptance_criteria: input.acceptance_criteria,
    _dedupe_key: input.dedupe_key,
    _description: input.description ?? null,
    _source_type: input.source_type,
    _source_id: input.source_id ?? null,
    _risk_level: input.risk_level,
    _action_scope: input.action_scope ?? null,
  });
  return { task: publicTask(out.task as Record<string, unknown>), duplicate: out.duplicate };
}

async function recordExecution(caller: Caller, input: z.infer<typeof schemas.record_execution>) {
  return await call(caller, "fulfillment_record_execution", {
    _task_ref_id: input.task_id,
    _run_id: input.run_id,
    _idempotency_key: input.idempotency_key,
    _result: input.result,
    _summary: input.summary,
    _changes: input.changes,
    _external_ids: input.external_ids,
    _evidence: input.evidence,
    _cost: input.cost,
  });
}

async function getRunStatus(caller: Caller, input: z.infer<typeof schemas.get_run_status>) {
  const { data: task, error } = await caller.db.from("fulfillment_task_refs").select(TASK_COLUMNS).eq("id", input.task_id).maybeSingle();
  if (error) throw upstream("fulfillment_task_refs", error);
  // Same answer for "no such task" and "not your client's task".
  if (!task) throw new FulfillmentError("FORBIDDEN", "You do not have access to this task.");
  const id = input.task_id;
  const [outbox, receipts, qa, approvals, comments] = await Promise.all([
    caller.db.from("fulfillment_outbox").select("kind, state, attempts, max_attempts, last_error, next_attempt_at, updated_at").eq("task_ref_id", id).order("created_at"),
    caller.db.from("execution_receipts").select("id, run_id, idempotency_key, actor_id, actor_kind, result, summary, changes, external_ids, evidence, cost, created_at").eq("task_ref_id", id).order("created_at"),
    caller.db.from("fulfillment_qa_requests").select("id, receipt_id, maker_id, requested_by, state, verifier_id, result_notes, checks, decided_at, created_at").eq("task_ref_id", id).order("created_at"),
    caller.db.from("approval_records").select("id, action_scope, target, payload_hash, payload, state, requested_by, decided_by, decided_at, reason, expires_at, executed_at, execution, created_at").eq("task_ref_id", id).order("created_at"),
    caller.db.from("fulfillment_task_comments").select("id, body, origin, author_kind, author_label, sync_state, commented_at").eq("task_ref_id", id).order("commented_at"),
  ]);
  for (const [name, r] of Object.entries({ outbox, receipts, qa, approvals, comments })) {
    if (r.error) throw upstream(name, r.error);
  }
  const now = Date.now();
  return {
    task,
    clickup_sync: outbox.data ?? [],
    receipts: receipts.data ?? [],
    qa_requests: qa.data ?? [],
    comments: comments.data ?? [],
    approvals: (approvals.data ?? []).map((a: { state: string; expires_at: string }) => ({
      ...a,
      expired: new Date(a.expires_at).getTime() <= now,
    })),
  };
}


// ---------------------------------------------------------------------------
// Phase 4: SEO Workbook, Business Authority Map, Website Management
// ---------------------------------------------------------------------------
async function requireModule(caller: Caller, clientId: string, moduleKey: string): Promise<void> {
  await assertClientAccess(caller, clientId);
  await assertAnyModule(caller, clientId, [moduleKey]);
}

type Row = Record<string, unknown>;
type Query = { data: Row[] | null; error: unknown };

function paged(rows: Row[] | null, offset: number, size: number) {
  const all = rows ?? [];
  return { rows: all.slice(0, size), next_cursor: all.length > size ? String(offset + size) : null };
}

const KEYWORD_COLUMNS =
  "id, keyword, search_engine, device, locale, target_market, keyword_intent, status, target_url_raw, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at";
const ISSUE_COLUMNS =
  "id, issue_type, affected_url, h1, http_status, on_page_score, seo_severity, issue_state, snapshot_date, resolved_on, notes, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at";

async function getSeoWorkbook(caller: Caller, input: z.infer<typeof schemas.get_seo_workbook>) {
  const clientId = input.client_id;
  await requireModule(caller, clientId, "seo");
  const offset = decodeCursor(input.cursor);
  const end = offset + input.limit;
  const like = input.search ? likePattern(input.search) : null;
  const db = caller.db;

  switch (input.section) {
    case "summary": {
      const head = (table: string) => db.from(table).select("id", { count: "exact", head: true }).eq("client_id", clientId);
      const [kw, tracked, comp, gaps, open, urgent, report, lastRank] = await Promise.all([
        head("keywords"),
        head("keywords").eq("status", "tracked"),
        head("competitors"),
        head("competitor_keyword_gaps"),
        head("technical_seo_issues").in("issue_state", ["open", "in_progress", "regressed"]),
        head("technical_seo_issues").in("issue_state", ["open", "in_progress", "regressed"]).in("seo_severity", ["critical", "high"]),
        db.from("seo_reports").select("id, report_date, keywords_top_3, keywords_top_10, keywords_total, average_position").eq("client_id", clientId).order("report_date", { ascending: false }).limit(1),
        db.from("serp_snapshots").select("snapshot_date").eq("client_id", clientId).order("snapshot_date", { ascending: false }).limit(1),
      ]);
      for (const [name, r] of Object.entries({ kw, tracked, comp, gaps, open, urgent, report, lastRank })) {
        if (r.error) throw upstream(`seo summary ${name}`, r.error);
      }
      return {
        section: "summary",
        counts: {
          keywords: kw.count ?? 0,
          keywords_tracked: tracked.count ?? 0,
          competitors: comp.count ?? 0,
          keyword_gaps: gaps.count ?? 0,
          technical_issues_open: open.count ?? 0,
          technical_issues_open_critical_or_high: urgent.count ?? 0,
        },
        latest_report: (report.data ?? [])[0] ?? null,
        // null = no ranking has been collected yet. Not the same as "not ranking".
        latest_ranking_date: ((lastRank.data ?? [])[0] as { snapshot_date?: string } | undefined)?.snapshot_date ?? null,
      };
    }
    case "keywords": {
      let q = db.from("keywords").select(KEYWORD_COLUMNS).eq("client_id", clientId).order("keyword").order("id").range(offset, end);
      if (input.status) q = q.eq("status", input.status);
      if (like) q = q.ilike("keyword", like);
      const { data, error } = (await q) as Query;
      if (error) throw upstream("keywords", error);
      const page = paged(data, offset, input.limit);
      const ids = page.rows.map((r) => r.id as string);
      const [links, ranks] = await Promise.all([
        ids.length ? db.from("keyword_target_pages").select("keyword_id, page_id, relation_state").eq("client_id", clientId).in("keyword_id", ids) : Promise.resolve({ data: [], error: null }),
        ids.length ? db.from("serp_snapshots").select("keyword_id, position, url, snapshot_date").eq("client_id", clientId).in("keyword_id", ids).order("snapshot_date", { ascending: false }).limit(1000) : Promise.resolve({ data: [], error: null }),
      ]);
      if (links.error) throw upstream("keyword_target_pages", links.error);
      if (ranks.error) throw upstream("serp_snapshots", ranks.error);
      const latest = new Map<string, Row[]>();
      for (const r of (ranks.data ?? []) as Row[]) {
        const list = latest.get(r.keyword_id as string) ?? [];
        if (list.length < 2) list.push(r);
        latest.set(r.keyword_id as string, list);
      }
      return {
        section: "keywords",
        keywords: page.rows.map((k) => {
          const [now, before] = latest.get(k.id as string) ?? [];
          return {
            ...k,
            target_pages: ((links.data ?? []) as Row[]).filter((l) => l.keyword_id === k.id).map(({ page_id, relation_state }) => ({ page_id, relation_state })),
            // null = never measured. A position is only ever a measured one.
            latest_position: now ? { position: now.position, url: now.url, snapshot_date: now.snapshot_date } : null,
            previous_position: before ? { position: before.position, snapshot_date: before.snapshot_date } : null,
          };
        }),
        next_cursor: page.next_cursor,
      };
    }
    case "rankings": {
      let q = db.from("serp_snapshots")
        .select("id, keyword_id, keyword, location, search_engine, device, locale, position, url, serp_features, search_volume, keyword_difficulty, cpc, snapshot_date, data_source")
        .eq("client_id", clientId).order("snapshot_date", { ascending: false }).order("keyword").order("id").range(offset, end);
      if (like) q = q.ilike("keyword", like);
      const { data, error } = (await q) as Query;
      if (error) throw upstream("serp_snapshots", error);
      const page = paged(data, offset, input.limit);
      return { section: "rankings", rankings: page.rows, next_cursor: page.next_cursor };
    }
    case "competitors": {
      let q = db.from("competitors")
        .select("id, name, website_url, domain, competitor_type, target_market, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at")
        .eq("client_id", clientId).order("name").order("id").range(offset, end);
      if (like) q = q.ilike("name", like);
      const { data, error } = (await q) as Query;
      if (error) throw upstream("competitors", error);
      const page = paged(data, offset, input.limit);
      const ids = page.rows.map((r) => r.id as string);
      const obs = ids.length
        ? await db.from("competitor_observations").select("competitor_id, snapshot_date, estimated_organic_keywords, estimated_organic_traffic, shared_keywords, average_position, data_source").eq("client_id", clientId).in("competitor_id", ids).order("snapshot_date", { ascending: false }).limit(1000)
        : { data: [], error: null };
      if (obs.error) throw upstream("competitor_observations", obs.error);
      const first = new Map<string, Row>();
      for (const o of (obs.data ?? []) as Row[]) if (!first.has(o.competitor_id as string)) first.set(o.competitor_id as string, o);
      return {
        section: "competitors",
        competitors: page.rows.map((c) => ({ ...c, latest_observation: first.get(c.id as string) ?? null })),
        next_cursor: page.next_cursor,
      };
    }
    case "keyword_gaps": {
      let q = db.from("competitor_keyword_gaps")
        .select("id, competitor_id, competitor_domain, keyword, search_engine, device, locale, target_market, snapshot_date, organic_position, search_volume, keyword_difficulty, cpc, cpc_currency, keyword_intent_text, relevance, data_source, verification_status")
        .eq("client_id", clientId).order("snapshot_date", { ascending: false }).order("search_volume", { ascending: false, nullsFirst: false }).order("id").range(offset, end);
      if (like) q = q.ilike("keyword", like);
      const { data, error } = (await q) as Query;
      if (error) throw upstream("competitor_keyword_gaps", error);
      const page = paged(data, offset, input.limit);
      return { section: "keyword_gaps", keyword_gaps: page.rows, next_cursor: page.next_cursor };
    }
    case "technical_issues": {
      let q = db.from("technical_seo_issues").select(ISSUE_COLUMNS).eq("client_id", clientId)
        .order("issue_state").order("seo_severity").order("issue_type").order("id").range(offset, end);
      if (input.status) q = q.eq("issue_state", input.status);
      if (like) q = q.or(`issue_type.ilike.${JSON.stringify(like)},affected_url.ilike.${JSON.stringify(like)}`);
      const { data, error } = (await q) as Query;
      if (error) throw upstream("technical_seo_issues", error);
      const page = paged(data, offset, input.limit);
      const ids = page.rows.map((r) => r.id as string);
      const links = ids.length
        ? await db.from("technical_seo_issue_pages").select("issue_id, page_id").eq("client_id", clientId).in("issue_id", ids)
        : { data: [], error: null };
      if (links.error) throw upstream("technical_seo_issue_pages", links.error);
      return {
        section: "technical_issues",
        technical_issues: page.rows.map((i) => ({
          ...i,
          // "" in the database means the issue is site-wide.
          affected_url: i.affected_url === "" ? null : i.affected_url,
          sitewide: i.affected_url === "",
          page_ids: ((links.data ?? []) as Row[]).filter((l) => l.issue_id === i.id).map((l) => l.page_id),
        })),
        next_cursor: page.next_cursor,
      };
    }
    case "reports": {
      const { data, error } = (await db.from("seo_reports")
        .select("id, report_date, date_range_start, date_range_end, visibility_score, average_position, keywords_top_3, keywords_top_10, keywords_top_30, keywords_total, organic_clicks, organic_impressions, search_engine, target_market, measurement_scope, pdf_url, data_source, verification_status")
        .eq("client_id", clientId).order("report_date", { ascending: false }).order("id").range(offset, end)) as Query;
      if (error) throw upstream("seo_reports", error);
      const page = paged(data, offset, input.limit);
      return { section: "reports", reports: page.rows, next_cursor: page.next_cursor };
    }
  }
}

// One fixed entry per record type: the table, the columns that may be shown,
// the order, and the one column a search looks in. Nothing here is taken from
// the request except which entry to use.
const AUTHORITY_SOURCES: Record<(typeof AUTHORITY_TYPES)[number], { table: string; columns: string; order: [string, boolean][]; search: string }> = {
  entities: { table: "authority_entities", search: "name", order: [["entity_type", true], ["name", true]],
    columns: "id, entity_type, name, role_title, description, is_primary, status, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  profiles: { table: "authority_entity_profiles", search: "platform_name", order: [["platform_name", true]],
    columns: "id, entity_id, platform_name, profile_type, profile_url, sameas_eligibility, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  memberships: { table: "authority_memberships", search: "organization", order: [["organization", true]],
    columns: "id, entity_id, organization, relationship_type, membership_status, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  credentials: { table: "authority_credentials", search: "credential_name", order: [["credential_name", true]],
    columns: "id, entity_id, credential_name, credential_type, issuer, credential_id, credential_status, issued_date, expiry_date, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  citations: { table: "business_citations", search: "directory_platform", order: [["directory_platform", true]],
    columns: "id, entity_id, client_location_id, directory_platform, listing_id, listing_url, listing_status, nap_status, listed_business_name, listed_address, listed_phone, listed_website, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  maps_listings: { table: "maps_listings", search: "listed_business_name", order: [["is_client", false], ["listed_business_name", true]],
    columns: "id, is_client, client_location_id, google_place_id, listed_business_name, listed_address, listed_phone, maps_category, maps_claimed, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  media_features: { table: "media_features", search: "publication", order: [["published_date", false], ["publication", true]],
    columns: "id, entity_id, publication, feature_url, coverage_type, mentioned_entity, published_date, pitch_id, backlink_id, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  projects: { table: "authority_projects", search: "title", order: [["completion_date", false], ["title", true]],
    columns: "id, project_code, title, project_summary, project_location, completion_date, publication_permission, case_study_page_id, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  reviews: { table: "authority_reviews", search: "review_text", order: [["published_date", false]],
    columns: "id, platform, platform_review_id, maps_listing_id, client_location_id, reviewer, rating, review_text, review_url, published_date, response_status, review_response_text, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  backlinks: { table: "backlinks", search: "referring_domain", order: [["referring_domain", true], ["linking_url", true]],
    columns: "id, linking_url, destination_url, referring_domain, anchor_text, link_type, link_quality, target_page_id, first_seen_on, last_seen_on, review_flag, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at" },
  baselines: { table: "authority_baselines", search: "metric_name", order: [["reporting_month", false], ["metric_name", true]],
    columns: "id, reporting_month, metric_name, platform, measurement_scope, metric_value, report_url, data_source, source_url, last_verified_at, verification_status, created_at" },
  opportunities: { table: "authority_opportunities", search: "title", order: [["opportunity_stage", true], ["opportunity_deadline", true], ["title", true]],
    columns: "id, entity_id, opportunity_type, title, organization, opportunity_target, opportunity_rationale, opportunity_stage, opportunity_deadline, record_key, provider, provider_result_id, opportunity_kind, outlet, request_summary, request_detail, internal_notes, source_link, data_source, source_url, first_discovered_on, verification_status, updated_at" },
};

async function listAuthorityRecords(caller: Caller, input: z.infer<typeof schemas.list_authority_records>) {
  await requireModule(caller, input.client_id, "authority");
  const src = AUTHORITY_SOURCES[input.record_type];
  const offset = decodeCursor(input.cursor);
  let q = caller.db.from(src.table).select(src.columns).eq("client_id", input.client_id);
  for (const [column, ascending] of src.order) q = q.order(column, { ascending, nullsFirst: false });
  q = q.order("id").range(offset, offset + input.limit);
  if (input.search) q = q.ilike(src.search, likePattern(input.search));
  const { data, error } = (await q) as unknown as Query;
  if (error) throw upstream(src.table, error);
  const page = paged(data, offset, input.limit);
  return { record_type: input.record_type, records: page.rows, next_cursor: page.next_cursor };
}

async function getAuthorityMap(caller: Caller, input: z.infer<typeof schemas.get_authority_map>) {
  await requireModule(caller, input.client_id, "authority");
  const graph = await call(caller, "fulfillment_authority_graph", { _client_id: input.client_id });
  return {
    ...graph,
    legend: {
      verified: "A person confirmed this against its source.",
      unverified: "Recorded but not yet confirmed by a person.",
      proposed: "An opportunity. It does not exist yet.",
    },
  };
}

const HEALTH_COLUMNS =
  "id, site_url, check_date, overall_status, checks_tested, reachability, tls, domain_expiry, https_redirect, robots_txt, sitemap, homepage_content, indexability, http_status, response_time_ms, tls_expires_on, domain_expires_on, findings, collector, reports, checked_at";

// The health read keeps its own column list so the Website overview is unchanged.
const HEALTH_LOG_COLUMNS = HEALTH_COLUMNS +
  ", site_id, health_summary, fully_tested, coverage_label, worst_state_today, first_failed_at, recovered_at, entry_points, collection_status, collection_reason, collection_failed, last_collection_failed_at, confirmed, last_submission_id, last_observed_at";

async function getWebsiteHealth(caller: Caller, input: z.infer<typeof schemas.get_website_health>) {
  await requireModule(caller, input.client_id, "website");
  const offset = decodeCursor(input.cursor);
  let q = caller.db.from("website_health_checks").select(HEALTH_LOG_COLUMNS).eq("client_id", input.client_id)
    .order("check_date", { ascending: false }).order("site_url").range(offset, offset + input.limit);
  if (input.from) q = q.gte("check_date", input.from);
  if (input.to) q = q.lte("check_date", input.to);
  if (input.overall_status) q = q.eq("overall_status", input.overall_status);
  if (input.site_url) q = q.eq("site_url", siteRoot(input.site_url));
  const [health, sites, types, latest] = await Promise.all([
    q as unknown as Promise<Query>,
    caller.db.from("monitored_sites")
      .select("id, site_url, platform, platform_site_id, alternate_hosts, monitoring_state, verification_status, domain_id, updated_at")
      .eq("client_id", input.client_id).order("site_url") as unknown as Promise<Query>,
    caller.db.from("website_check_types")
      .select("key, label, category, verifies, default_frequency, also_on_publish, method, cost_tier, rationale, platform_notes, recorded_via, implemented_by, status")
      .order("sort_order") as unknown as Promise<Query>,
    caller.db.rpc("fulfillment_latest_site_checks", { _client_id: input.client_id, _site_url: input.site_url ? siteRoot(input.site_url) : null }),
  ]);
  if (health.error) throw upstream("website_health_checks", health.error);
  if (sites.error) throw upstream("monitored_sites", sites.error);
  if (types.error) throw upstream("website_check_types", types.error);
  if (latest.error) throw fromRpc("fulfillment_latest_site_checks", latest.error);
  const page = paged(health.data, offset, input.limit);
  // Coverage is spelled out on every day so a partly tested day cannot be read as verified.
  const rows: Row[] = (page.rows as Row[]).map((r) => ({
    ...r,
    checks_total: HEALTH_CHECKS.length,
    untested: HEALTH_CHECKS.filter((c) => r[c] === "unknown"),
  }));
  let reports: Row[] | undefined;
  if (input.include_reports && rows.length > 0) {
    const days = rows.map((r) => r.check_date as string).sort();
    let rq = caller.db.from("website_health_reports")
      .select("id, site_url, check_date, submission_id, collector, received_at, observed_at, collection_status, collection_reason, confirmed, applied, overall_status, checks, measurements, findings, entry_points, reported_by_kind")
      .eq("client_id", input.client_id).gte("check_date", days[0]).lte("check_date", days[days.length - 1])
      .order("check_date", { ascending: false }).order("site_url").order("received_at", { ascending: false }).order("observed_at", { ascending: false }).limit(500);
    if (input.site_url) rq = rq.eq("site_url", siteRoot(input.site_url));
    const r = (await rq) as Query;
    if (r.error) throw upstream("website_health_reports", r.error);
    reports = r.data ?? [];
  }
  return {
    health_checks: rows,
    checks: [...HEALTH_CHECKS],
    next_cursor: page.next_cursor,
    // The sites recorded for this client. Reports are accepted only for an active one.
    sites: sites.data ?? [],
    // Newest result of each check that does not run daily, per site, and the ones never tested.
    site_checks: (latest.data as { sites?: unknown[] } | null)?.sites ?? [],
    check_types: types.data ?? [],
    ...(reports ? { reports } : {}),
    reading_guide: {
      unknown: "Not tested. Never a pass.",
      health_summary: "fail, warn, collection_failed (the latest report could not be trusted), unknown (nothing tested), partial_pass (everything tested passed, but not all eight checks were tested) or pass (all eight tested and passed).",
      overall_status: "Older field, kept for compatibility: it is 'pass' as soon as one check passed and none failed. Read it together with checks_tested.",
    },
  };
}

// The site root in the stored form, for example https://example.com/.
function siteRoot(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new FulfillmentError("INVALID_INPUT", "The site must be a full http or https URL.");
  }
  if (u.pathname !== "/" || u.search || u.username || u.password) {
    throw new FulfillmentError("INVALID_INPUT", "The site must be a site root such as https://example.com/.");
  }
  return `${u.protocol}//${u.host.toLowerCase()}/`;
}

async function recordHealthCheck(caller: Caller, input: z.infer<typeof schemas.record_health_check>) {
  const sent = siteRoot(input.site_url);
  await requireModule(caller, input.client_id, "website");

  // Identity first: the site must be an active monitored site of this client.
  // Nothing is created or guessed. The database checks the same thing again.
  const { data: siteRows, error: siteError } = (await caller.db.from("monitored_sites")
    .select("id, site_url, alternate_hosts, monitoring_state").eq("client_id", input.client_id).limit(500)) as Query;
  if (siteError) throw upstream("monitored_sites", siteError);
  const resolved = resolveSite((siteRows ?? []) as unknown as MonitoredSiteRef[], sent);
  if (!resolved.ok) {
    if (resolved.reason === "ambiguous") {
      throw new FulfillmentError("CONFLICT", "More than one monitored site of this client matches this address. Report against the canonical address of the site you mean.");
    }
    throw new FulfillmentError("MAPPING_MISSING", resolved.reason === "not_active"
      ? `This site is recorded for this client but is ${resolved.state}, not active. A person must make it active before reports for it are accepted. Nothing was recorded.`
      : "This site is not mapped to this client as a monitored site. A person must record it (save_monitored_site) before reports for it are accepted. Nothing was recorded.");
  }
  const site = resolved.site;

  let evaluated;
  try {
    // Measurements decide. A result stated outright is used only for a check
    // the measurements say nothing about; see evaluateReport.
    evaluated = evaluateReport(
      { probe: input.probe, checks: input.checks, notes: input.notes, entry_points: input.entry_points, collection: input.collection ?? null },
      input.check_date,
      site,
    );
  } catch {
    throw new FulfillmentError("INVALID_INPUT", "The check date is not a real date.");
  }
  // What was sent, kept with the report in the history (dropped when too large).
  const raw = { probe: input.probe, checks: input.checks, notes: input.notes, entry_points: input.entry_points, collection: input.collection ?? null };
  const result = await call(caller, "fulfillment_record_health_check", {
    _client_id: input.client_id,
    _site_url: site.site_url,
    _check_date: input.check_date,
    _collector: input.collector,
    _checks: evaluated.checks,
    _measurements: evaluated.measurements,
    _findings: evaluated.findings,
    _submission_id: input.submission_id ?? null,
    _entry_points: evaluated.entry_points,
    _collection_status: evaluated.collection.status,
    _collection_reason: evaluated.collection.reason,
    _confirmed: input.confirmed ?? false,
    _observed_at: input.observed_at ?? null,
    _reported: JSON.stringify(raw).length <= 12_000 ? raw : null,
  });
  return {
    ...result,
    site: { ...((result.site as Row | undefined) ?? {}), reported_as: sent },
    // What this report itself evaluated to (the day row above may also hold results of earlier reports).
    this_report: { checks: evaluated.checks, summary: evaluated.summary, coverage: evaluated.coverage, collection: evaluated.collection },
    // Stated results that the measurements contradicted; the measurement was used.
    overrides: evaluated.overrides,
  };
}

async function getWebsiteOverview(caller: Caller, input: z.infer<typeof schemas.get_website_overview>) {
  const clientId = input.client_id;
  await requireModule(caller, clientId, "website");
  const db = caller.db;
  const person = caller.role === "admin" || caller.role === "fmm";
  const [domains, tools, health, pages, routines, contacts] = await Promise.all([
    db.from("client_domains").select("id, domain, is_primary, domain_registrar, dns_provider, hosting_provider, domain_nameservers, domain_auto_renewal, expiry_date, last_verified_at, verification_status").eq("client_id", clientId).order("is_primary", { ascending: false }).order("domain"),
    db.rpc("fulfillment_list_tools", { _client_id: clientId }),
    db.from("website_health_checks").select(HEALTH_COLUMNS).eq("client_id", clientId).order("check_date", { ascending: false }).order("site_url").limit(60),
    db.from("website_pages").select("id", { count: "exact", head: true }).eq("client_id", clientId),
    db.from("automation_routines").select("routine_key, name, state, routine_trigger_owner, routine_schedule, routine_run_status, routine_last_successful_run").eq("module_key", "website").order("routine_key"),
    person
      ? db.from("client_contacts").select("id, full_name, client_contact_role, client_contact_email, phone, approval_authority, is_primary, status, last_verified_at").eq("client_id", clientId).eq("status", "active").order("is_primary", { ascending: false }).order("full_name")
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (tools.error) throw fromRpc("fulfillment_list_tools", tools.error);
  for (const [name, r] of Object.entries({ domains, health, pages, routines, contacts })) {
    if (r.error) throw upstream(`website overview ${name}`, r.error);
  }
  const latest = new Map<string, Row>();
  for (const h of (health.data ?? []) as Row[]) if (!latest.has(h.site_url as string)) latest.set(h.site_url as string, h);
  return {
    domains: domains.data ?? [],
    tools: tools.data ?? [],
    page_count: pages.count ?? 0,
    // One entry per site: its most recent day in the health log.
    latest_health: [...latest.values()],
    routines: routines.data ?? [],
    // null = not shown to agent accounts (personal data).
    contacts: person ? (contacts.data ?? []) : null,
  };
}

async function listRoutines(caller: Caller, input: z.infer<typeof schemas.list_routines>) {
  if (input.client_id) await assertClientAccess(caller, input.client_id);
  let q = caller.db.from("automation_routines")
    .select("id, client_id, routine_key, name, description, purpose, module_key, registry_status, state, status_verified_at, execution_platform, code_location, trigger_type, routine_trigger_owner, routine_schedule, schedule_cron, schedule_timezone, applies_to, uses_llm, reads_from, writes_to, data_sources, destination_tables, auth_requirements, estimated_cost_note, estimated_monthly_cost, cost_unit, failure_behavior, dependencies, routine_run_status, last_run_status, routine_last_run_at, routine_last_successful_run, last_run_note, activation_approved_by, activation_approved_at, source_of_record, notes, verification_status, updated_at")
    .order("routine_key");
  q = input.client_id ? q.or(`client_id.is.null,client_id.eq.${input.client_id}`) : q.is("client_id", null);
  if (input.registry_status) q = q.eq("registry_status", input.registry_status);
  if (input.module_key) q = q.eq("module_key", input.module_key);
  if (input.execution_platform) q = q.eq("execution_platform", input.execution_platform);
  const { data, error } = await q;
  if (error) throw upstream("automation_routines", error);
  return {
    routines: data ?? [],
    note: "This is a register. A routine listed here is not started, scheduled or approved by being listed.",
    registry_status_meanings: {
      documented: "Recorded from a source. Not checked inside SpearlanceOS. state says what the source reported: active or unknown.",
      verified_active: "An admin confirmed it is running as described.",
      proposed: "Does not run. Recording it did not start it.",
      paused: "Exists but is switched off.",
      held: "Exists but is held back by its own switch.",
      retired: "No longer used.",
    },
  };
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Operation modules added after Phase 4 (see opsKit.ts). Registered below.
// ---------------------------------------------------------------------------
const opsHelpers: OpsHelpers = {
  call: (caller, fn, args) => call(caller as Caller, fn, args),
  requireModule: (caller, clientId, moduleKey) => requireModule(caller as Caller, clientId, moduleKey),
  assertClientAccess: (caller, clientId) => assertClientAccess(caller as Caller, clientId),
  fail: (code, message, details) => {
    throw new FulfillmentError(code, message, details);
  },
  upstream,
};
const EXTENSIONS: OpsModule[] = EXTENSION_FACTORIES.map((f) => f(opsHelpers));
const extensionOps = new Map<string, { schema: z.ZodTypeAny; run: (caller: Caller, input: unknown) => Promise<unknown> }>();
for (const m of EXTENSIONS) {
  for (const [name, schema] of Object.entries(m.schemas)) {
    if (Object.prototype.hasOwnProperty.call(schemas, name) || extensionOps.has(name) || !m.handlers[name]) {
      throw new Error(`Operation module error: ${name} is duplicated or has no handler.`);
    }
    extensionOps.set(name, { schema, run: m.handlers[name] });
  }
}
export const ALL_OPERATION_NAMES: string[] = [...OPERATION_NAMES, ...extensionOps.keys()];

function invalidInput(issues: z.ZodIssue[]): FulfillmentError {
  return new FulfillmentError(
    "INVALID_INPUT",
    "The request did not match what this operation accepts.",
    issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  );
}

export async function runOperation(caller: Caller, name: string, rawInput: unknown): Promise<unknown> {
  const ext = extensionOps.get(name);
  if (ext) {
    const parsedExt = ext.schema.safeParse(rawInput ?? {});
    if (!parsedExt.success) throw invalidInput(parsedExt.error.issues);
    return await ext.run(caller, parsedExt.data);
  }
  if (!Object.prototype.hasOwnProperty.call(schemas, name)) {
    throw new FulfillmentError("UNKNOWN_OPERATION", "No such operation.", { available: ALL_OPERATION_NAMES });
  }
  const op = name as OperationName;
  const parsed = schemas[op].safeParse(rawInput ?? {});
  if (!parsed.success) {
    throw new FulfillmentError(
      "INVALID_INPUT",
      "The request did not match what this operation accepts.",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  const d = parsed.data as never;
  switch (op) {
    case "get_client_tasks":
      return await getClientTasks(caller, d);
    case "create_client_task":
      return await createClientTask(caller, d);
    case "record_execution":
      return await recordExecution(caller, d);
    case "submit_for_qa": {
      const i = d as z.infer<typeof schemas.submit_for_qa>;
      return await call(caller, "fulfillment_submit_for_qa", { _task_ref_id: i.task_id, _receipt_id: i.receipt_id });
    }
    case "record_qa_result": {
      const i = d as z.infer<typeof schemas.record_qa_result>;
      return await call(caller, "fulfillment_record_qa_result", { _qa_request_id: i.qa_request_id, _passed: i.passed, _notes: i.notes, _checks: i.checks });
    }
    case "request_approval": {
      const i = d as z.infer<typeof schemas.request_approval>;
      return await call(caller, "fulfillment_request_approval", {
        _task_ref_id: i.task_id, _action_scope: i.action_scope, _target: i.target, _payload: i.payload, _expires_in_minutes: i.expires_in_minutes,
      });
    }
    case "check_approval": {
      const i = d as z.infer<typeof schemas.check_approval>;
      return await call(caller, "fulfillment_check_approval", { _task_ref_id: i.task_id, _action_scope: i.action_scope, _target: i.target, _payload: i.payload });
    }
    case "decide_approval": {
      const i = d as z.infer<typeof schemas.decide_approval>;
      return await call(caller, "fulfillment_decide_approval", { _approval_id: i.approval_id, _approve: i.approve, _reason: i.reason ?? null });
    }
    case "get_run_status":
      return await getRunStatus(caller, d);
    case "update_client_task": {
      const i = d as z.infer<typeof schemas.update_client_task>;
      if (i.title === undefined && i.description === undefined && i.acceptance_criteria === undefined && i.due_date === undefined && !i.clear_due_date) {
        throw new FulfillmentError("INVALID_INPUT", "Give at least one field to change.");
      }
      const out = await call(caller, "fulfillment_update_task", {
        _task_ref_id: i.task_id, _title: i.title ?? null, _description: i.description ?? null,
        _acceptance_criteria: i.acceptance_criteria ?? null, _due_date: i.due_date ?? null,
        _clear_due_date: i.clear_due_date, _expected_revision: i.expected_revision ?? null,
      });
      return { task: publicTask(out.task as Record<string, unknown>), changed: out.changed };
    }
    case "assign_client_task": {
      const i = d as z.infer<typeof schemas.assign_client_task>;
      const out = await call(caller, "fulfillment_assign_task", { _task_ref_id: i.task_id, _assignee_ids: i.assignee_ids });
      return { task: publicTask(out.task as Record<string, unknown>), changed: out.changed };
    }
    case "add_task_comment": {
      const i = d as z.infer<typeof schemas.add_task_comment>;
      return await call(caller, "fulfillment_add_task_comment", { _task_ref_id: i.task_id, _body: i.body, _idempotency_key: i.idempotency_key });
    }
    case "get_task_history": {
      const i = d as z.infer<typeof schemas.get_task_history>;
      return await call(caller, "fulfillment_task_history", { _task_ref_id: i.task_id });
    }
    case "list_task_assignees": {
      const { data, error } = await caller.db.from("clickup_members").select("clickup_user_id, display_name").eq("is_active", true).order("display_name");
      if (error) throw upstream("clickup_members", error);
      return { assignees: data ?? [], note: "Only people on this list can be assigned. An admin keeps it." };
    }
    case "get_seo_workbook":
      return await getSeoWorkbook(caller, d);
    case "upsert_keyword": {
      const i = d as z.infer<typeof schemas.upsert_keyword>;
      return await call(caller, "fulfillment_upsert_keyword", {
        _client_id: i.client_id, _keyword: i.keyword, _search_engine: i.search_engine, _device: i.device, _locale: i.locale,
        _target_market: i.target_market, _keyword_intent: i.keyword_intent ?? null, _status: i.status ?? null,
        _target_page_ids: i.target_page_ids ?? null, _data_source: i.data_source ?? null, _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
      });
    }
    case "upsert_technical_issue": {
      const i = d as z.infer<typeof schemas.upsert_technical_issue>;
      return await call(caller, "fulfillment_upsert_technical_issue", {
        _client_id: i.client_id, _issue_type: i.issue_type, _affected_url: i.affected_url ?? null,
        _seo_severity: i.seo_severity ?? null, _issue_state: i.issue_state ?? null, _http_status: i.http_status ?? null,
        _h1: i.h1 ?? null, _on_page_score: i.on_page_score ?? null, _notes: i.notes ?? null,
        _data_source: i.data_source ?? null, _source_url: i.source_url ?? null, _verification_status: i.verification_status ?? null,
      });
    }
    case "get_authority_map":
      return await getAuthorityMap(caller, d);
    case "list_authority_records":
      return await listAuthorityRecords(caller, d);
    case "upsert_authority_entity": {
      const i = d as z.infer<typeof schemas.upsert_authority_entity>;
      return await call(caller, "fulfillment_upsert_authority_entity", {
        _client_id: i.client_id, _entity_type: i.entity_type, _name: i.name, _role_title: i.role_title ?? null,
        _description: i.description ?? null, _is_primary: i.is_primary ?? null, _status: i.status ?? null,
        _data_source: i.data_source ?? null, _source_url: i.source_url ?? null, _verification_status: i.verification_status ?? null,
      });
    }
    case "upsert_authority_profile": {
      const i = d as z.infer<typeof schemas.upsert_authority_profile>;
      return await call(caller, "fulfillment_upsert_authority_profile", {
        _client_id: i.client_id, _entity_id: i.entity_id, _platform_name: i.platform_name, _profile_url: i.profile_url,
        _profile_type: i.profile_type ?? null, _sameas_eligibility: i.sameas_eligibility ?? null,
        _data_source: i.data_source ?? null, _source_url: i.source_url ?? null, _verification_status: i.verification_status ?? null,
      });
    }
    case "upsert_authority_opportunity": {
      const i = d as z.infer<typeof schemas.upsert_authority_opportunity>;
      return await call(caller, "fulfillment_upsert_authority_opportunity", {
        _client_id: i.client_id, _record_key: i.record_key, _opportunity_type: i.opportunity_type, _title: i.title,
        _organization: i.organization ?? null, _opportunity_target: i.opportunity_target ?? null,
        _opportunity_rationale: i.opportunity_rationale ?? null, _opportunity_stage: i.opportunity_stage ?? null,
        _opportunity_deadline: i.opportunity_deadline ?? null, _entity_id: i.entity_id ?? null,
        _service_ids: i.service_ids ?? null, _data_source: i.data_source ?? null, _source_url: i.source_url ?? null,
        _provider: i.provider ?? null, _provider_result_id: i.provider_result_id ?? null, _opportunity_kind: i.opportunity_kind ?? null,
        _outlet: i.outlet ?? null, _request_summary: i.request_summary ?? null, _request_detail: i.request_detail ?? null,
        _internal_notes: i.internal_notes ?? null, _source_link: i.source_link ?? null,
      });
    }
    case "get_website_overview":
      return await getWebsiteOverview(caller, d);
    case "get_website_health":
      return await getWebsiteHealth(caller, d);
    case "record_health_check":
      return await recordHealthCheck(caller, d);
    case "list_routines":
      return await listRoutines(caller, d);
    case "report_routine_run": {
      const i = d as z.infer<typeof schemas.report_routine_run>;
      return await call(caller, "fulfillment_report_routine_run", {
        _routine_key: i.routine_key, _succeeded: i.succeeded ?? null, _note: i.note ?? null, _client_id: i.client_id ?? null,
        _run_id: i.run_id ?? null, _status: i.status ?? null, _started_at: i.started_at ?? null, _finished_at: i.finished_at ?? null,
        _collection_ok: i.collection_ok ?? null, _items_processed: i.items_processed ?? null, _items_failed: i.items_failed ?? null,
        _cost: i.cost ?? null, _cost_unit: i.cost_unit ?? null, _evidence_url: i.evidence_url ?? null, _items_skipped: i.items_skipped ?? null,
      });
    }
    case "list_clients":
      return await listClients(caller);
    case "get_client_context":
      return await getClientContext(caller, parsed.data as z.infer<typeof schemas.get_client_context>);
    case "list_website_pages":
      return await listWebsitePages(caller, parsed.data as z.infer<typeof schemas.list_website_pages>);
    case "list_buyer_questions":
      return await listBuyerQuestions(caller, parsed.data as z.infer<typeof schemas.list_buyer_questions>);
  }
}

// ---------------------------------------------------------------------------
// Tool catalogue (what an agent is shown). decide_approval is deliberately
// absent: approving is for people, in the app.
// ---------------------------------------------------------------------------
const idProp = (description: string) => ({ type: "string", format: "uuid", description });
const pagingProps = {
  limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  cursor: { type: "string", description: "next_cursor from the previous call." },
};

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// Writes are scoped to one client, replay-safe by key, and never delete.
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const jsonList = (description: string) => ({ type: "array", items: { type: "object" }, maxItems: 100, description });

export interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: typeof READ;
}

const WORK_TOOLS: Tool[] = [
  {
    name: "get_client_tasks",
    description: "List the fulfillment tasks recorded for a client, newest first, with whether each has reached ClickUp and its work state. Read-only.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        client_id: idProp("Client id from list_clients."),
        module_key: { type: "string", enum: [...MODULES] },
        work_state: { type: "string", enum: [...WORK_STATES] },
        sync_state: { type: "string", enum: [...SYNC_STATES] },
        ...pagingProps,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_client_task",
    description: "Create one task for a client in an active module. It is queued for the client's ClickUp list; you do not choose the list. Sending the same dedupe_key again returns the same task, so it is safe to retry. High-risk work (publish, spend, dns, public_reply) must say so and will need a person's approval.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        client_id: idProp("Client id from list_clients."),
        module_key: { type: "string", enum: [...MODULES] },
        title: { type: "string", maxLength: 200 },
        acceptance_criteria: { type: "string", maxLength: 4000, description: "How a reviewer will know the work is done." },
        dedupe_key: { type: "string", minLength: 8, maxLength: 200, description: "Stable key for this piece of work, for example aeo:answer:<question id>." },
        description: { type: "string", maxLength: 8000 },
        source_type: { type: "string", enum: [...SOURCE_TYPES], default: "none" },
        source_id: idProp("The record this task is about. Must belong to the same client."),
        risk_level: { type: "string", enum: ["standard", "high"], default: "standard" },
        action_scope: { type: "string", enum: [...SCOPES], description: "Required when risk_level is high." },
      },
      required: ["client_id", "module_key", "title", "acceptance_criteria", "dedupe_key"],
      additionalProperties: false,
    },
  },
  {
    name: "record_execution",
    description: "Record what a run did on a task: a permanent receipt that cannot be edited. The same idempotency_key is stored once. Recording work does not complete the task; submit it for QA.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        task_id: idProp("Task id from create_client_task or get_client_tasks."),
        run_id: { type: "string", maxLength: 200, description: "Your identifier for this run." },
        idempotency_key: { type: "string", minLength: 8, maxLength: 200 },
        result: { type: "string", enum: ["succeeded", "partial", "failed"] },
        summary: { type: "string", maxLength: 4000 },
        changes: jsonList("What changed, one object per change."),
        external_ids: { type: "object", additionalProperties: { type: "string" }, description: "Ids in other systems, for example a page id." },
        evidence: jsonList("Links or checks that show the work."),
        cost: { type: "object", description: "Optional usage or spend figures." },
      },
      required: ["task_id", "run_id", "idempotency_key", "result", "summary"],
      additionalProperties: false,
    },
  },
  {
    name: "submit_for_qa",
    description: "Ask for a task's recorded work to be checked. The check must be done by a different account from the one that did the work.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: { task_id: idProp("Task id."), receipt_id: idProp("Receipt id from record_execution.") },
      required: ["task_id", "receipt_id"],
      additionalProperties: false,
    },
  },
  {
    name: "record_qa_result",
    description: "Record the result of checking someone else's work. You cannot check your own. A pass completes standard work; high-risk work still waits for a person's approval. A fail sends the task back.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        qa_request_id: idProp("QA request id from submit_for_qa or get_run_status."),
        passed: { type: "boolean" },
        notes: { type: "string", maxLength: 4000 },
        checks: jsonList("Each check and whether it passed."),
      },
      required: ["qa_request_id", "passed", "notes"],
      additionalProperties: false,
    },
  },
  {
    name: "request_approval",
    description: "Ask a person to approve one exact high-risk action on a task: the action, its target and the exact payload. The approval covers only that payload and expires.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        task_id: idProp("Task id."),
        action_scope: { type: "string", enum: [...SCOPES] },
        target: { type: "string", maxLength: 1000, description: "What the action touches, for example the page URL." },
        payload: { type: "object", description: "Exactly what would be sent." },
        expires_in_minutes: { type: "integer", minimum: 5, maximum: 10080, default: 1440 },
      },
      required: ["task_id", "action_scope", "target", "payload"],
      additionalProperties: false,
    },
  },
  {
    name: "check_approval",
    description: "Before a high-risk action, confirm that a person has approved exactly this action, target and payload and that the approval has not expired. Returns APPROVAL_REQUIRED otherwise. Read-only.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        task_id: idProp("Task id."),
        action_scope: { type: "string", enum: [...SCOPES] },
        target: { type: "string", maxLength: 1000 },
        payload: { type: "object" },
      },
      required: ["task_id", "action_scope", "target", "payload"],
      additionalProperties: false,
    },
  },
  {
    name: "get_run_status",
    description: "Everything recorded for one task: its state, whether it reached ClickUp, receipts, QA requests and approvals. Read-only.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: { task_id: idProp("Task id.") },
      required: ["task_id"],
      additionalProperties: false,
    },
  },
];

const LIFECYCLE_TOOLS: Tool[] = [
  {
    name: "update_client_task",
    description: "Change a task's title, description, acceptance criteria or due date. The change is queued for ClickUp. A finished or cancelled task cannot be edited. It cannot change the client, module, risk level or ClickUp list.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        task_id: idProp("Task id from get_client_tasks."),
        title: { type: "string", maxLength: 300 },
        description: { type: "string", maxLength: 8000 },
        acceptance_criteria: { type: "string", maxLength: 4000 },
        due_date: { type: "string", description: "YYYY-MM-DD." },
        clear_due_date: { type: "boolean" },
        expected_revision: { type: "integer", minimum: 0, description: "The task's revision when you read it. If it changed since, the call is refused." },
      },
      required: ["task_id"],
      additionalProperties: false,
    },
  },
  {
    name: "assign_client_task",
    description: "Set exactly who a task is assigned to in ClickUp. Each id must come from list_task_assignees. An empty list removes all assignees.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        task_id: idProp("Task id from get_client_tasks."),
        assignee_ids: { type: "array", maxItems: 10, items: { type: "string", pattern: "^[0-9]{1,20}$" } },
      },
      required: ["task_id", "assignee_ids"],
      additionalProperties: false,
    },
  },
  {
    name: "add_task_comment",
    description: "Add a comment to a task. It is stored and queued for the ClickUp task, marked as coming from you. The same idempotency_key returns the same comment. Comments cannot be edited or deleted.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        task_id: idProp("Task id from get_client_tasks."),
        body: { type: "string", maxLength: 5000 },
        idempotency_key: { type: "string", minLength: 8, maxLength: 200 },
      },
      required: ["task_id", "body", "idempotency_key"],
      additionalProperties: false,
    },
  },
  {
    name: "get_task_history",
    description: "Everything recorded about one task, oldest first: creation, edits, assignments, comments (including those read back from ClickUp), executions, QA, approvals and ClickUp sync results. Read-only.",
    annotations: READ,
    inputSchema: { type: "object", properties: { task_id: idProp("Task id from get_client_tasks.") }, required: ["task_id"], additionalProperties: false },
  },
  {
    name: "list_task_assignees",
    description: "The people a task can be assigned to: ClickUp member id and display name. Read-only.",
    annotations: READ,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

const READ_TOOLS: Omit<Tool, "annotations">[] = [
  {
    name: "list_clients",
    description: "List the clients you are allowed to work on, with each client's fulfillment modules and their state. Read-only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_client_context",
    description: "Checked summary of one client: which modules are active today, its services, service areas, and record counts. Read-only. Call this before other tools for a client.",
    inputSchema: {
      type: "object",
      properties: { client_id: idProp("Client id from list_clients.") },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_website_pages",
    description: "List a client's website pages (one record per page) with linked services, service areas and buyer questions. Read-only. Needs an active Website, SEO or AEO module.",
    inputSchema: {
      type: "object",
      properties: {
        client_id: idProp("Client id from list_clients."),
        page_type: { type: "string", description: "For example service, city, blog, faq, home." },
        service_id: idProp("Only pages linked to this service."),
        service_area_id: idProp("Only pages linked to this service area."),
        search: { type: "string", maxLength: 200, description: "Text to find in the page title or path." },
        ...pagingProps,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_buyer_questions",
    description: "List a client's buyer questions with journey stage, current answer coverage, evidence strength and linked pages, services and service areas. Read-only. Needs an active AEO module. coverage_state 'unknown' means never evaluated; only 'unanswered' is a confirmed gap.",
    inputSchema: {
      type: "object",
      properties: {
        client_id: idProp("Client id from list_clients."),
        stage_key: { type: "string", enum: [...STAGES, "unstaged"] },
        coverage_state: { type: "string", enum: [...COVERAGE] },
        evidence_type: { type: "string", enum: [...EVIDENCE], description: "Strongest evidence on the question." },
        service_id: idProp("Only questions linked to this service."),
        service_area_id: idProp("Only questions linked to this service area."),
        page_id: idProp("Only questions linked to this page."),
        search: { type: "string", maxLength: 200, description: "Text to find in the question." },
        ...pagingProps,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
];

const provenanceProps = {
  data_source: { type: "string", maxLength: 120, description: "Where this came from, for example dataforseo, search_console, manual." },
  source_url: { type: "string", description: "A link that shows it." },
  verification_status: { type: "string", enum: [...VERIFICATION], description: "Defaults to needs_review. Only a person can set verified." },
};
const clientIdProp = idProp("Client id from list_clients.");

const MODULE_TOOLS: Tool[] = [
  {
    name: "get_seo_workbook",
    description: "Read one section of a client's SEO Workbook: summary, keywords (with target pages and latest measured position), rankings, competitors, keyword_gaps, technical_issues or reports. Read-only. Needs an active SEO module. A null position means never measured, not 'not ranking'.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        section: { type: "string", enum: [...SEO_SECTIONS], default: "summary" },
        status: { type: "string", description: "keywords: tracked, candidate, paused, retired. technical_issues: open, in_progress, resolved, ignored, regressed." },
        search: { type: "string", maxLength: 200 },
        ...pagingProps,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "upsert_keyword",
    description: "Add or update ONE keyword for a client in one search context (engine, device, locale, market). The same context again updates the same keyword, so it is safe to retry. target_page_ids replaces the keyword's target pages; links you set are proposals until a person confirms them. Does not record rankings.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        keyword: { type: "string", maxLength: 300 },
        search_engine: { type: "string", enum: [...ENGINES], default: "google" },
        device: { type: "string", enum: [...DEVICES], default: "desktop" },
        locale: { type: "string", default: "en-US" },
        target_market: { type: "string", maxLength: 120, description: "For example 'concord nh'. Leave empty if not location-specific." },
        keyword_intent: { type: "string", enum: [...INTENTS] },
        status: { type: "string", enum: [...KEYWORD_STATUS] },
        target_page_ids: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 20, description: "Page ids from list_website_pages." },
        ...provenanceProps,
      },
      required: ["client_id", "keyword"],
      additionalProperties: false,
    },
  },
  {
    name: "upsert_technical_issue",
    description: "Record or update ONE technical SEO issue for a client. Identity is issue_type plus affected_url (leave the URL out for a site-wide issue). Reporting a resolved issue as open again marks it regressed. Does not change the website.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        issue_type: { type: "string", description: "Lower-case snake_case, for example missing_h1, broken_internal_link, noindex_on_service_page." },
        affected_url: { type: "string", description: "Full URL of the affected page." },
        seo_severity: { type: "string", enum: [...SEVERITIES] },
        issue_state: { type: "string", enum: [...ISSUE_STATES] },
        http_status: { type: "integer", minimum: 100, maximum: 599 },
        h1: { type: "string", maxLength: 500 },
        on_page_score: { type: "number", minimum: 0, maximum: 100 },
        notes: { type: "string", maxLength: 4000 },
        ...provenanceProps,
      },
      required: ["client_id", "issue_type"],
      additionalProperties: false,
    },
  },
  {
    name: "get_authority_map",
    description: "The client's Business Authority Map as a graph: nodes (business, experts, profiles, memberships, credentials, citations, listings, media features, projects, opportunities) and typed edges. Every node and edge has state verified, unverified or proposed. Read-only. Needs an active Authority module.",
    annotations: READ,
    inputSchema: { type: "object", properties: { client_id: clientIdProp }, required: ["client_id"], additionalProperties: false },
  },
  {
    name: "list_authority_records",
    description: "List one kind of Business Authority Map record for a client as a table. Read-only. Needs an active Authority module.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        record_type: { type: "string", enum: [...AUTHORITY_TYPES] },
        search: { type: "string", maxLength: 200 },
        ...pagingProps,
      },
      required: ["client_id", "record_type"],
      additionalProperties: false,
    },
  },
  {
    name: "upsert_authority_entity",
    description: "Add or update the business or ONE named expert at the centre of a client's authority map. Identity is type plus name. A client has one primary business entity.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        entity_type: { type: "string", enum: ["business", "expert"] },
        name: { type: "string", maxLength: 200 },
        role_title: { type: "string", maxLength: 200 },
        description: { type: "string", maxLength: 4000 },
        is_primary: { type: "boolean" },
        status: { type: "string", enum: ["active", "former", "retired"] },
        ...provenanceProps,
      },
      required: ["client_id", "entity_type", "name"],
      additionalProperties: false,
    },
  },
  {
    name: "upsert_authority_profile",
    description: "Add or update ONE public profile (for example LinkedIn, BBB, a licence board) of a business or expert entity. Identity is the entity plus the profile URL.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        entity_id: idProp("Entity id from list_authority_records (entities)."),
        platform_name: { type: "string", maxLength: 120 },
        profile_url: { type: "string" },
        profile_type: { type: "string", enum: [...PROFILE_TYPES] },
        sameas_eligibility: { type: "string", enum: ["eligible", "not_eligible", "unknown"] },
        ...provenanceProps,
      },
      required: ["client_id", "entity_id", "platform_name", "profile_url"],
      additionalProperties: false,
    },
  },
  {
    name: "upsert_authority_opportunity",
    description: "Propose or update ONE authority opportunity (a link, listing, feature, membership, media query, podcast or byline that could be earned). The same record_key again updates the same opportunity. For a media opportunity give the provider, the provider's own id (so it is never recorded twice), the kind, the outlet, a request_summary and request_detail (both are shown to the expert), the deadline and a learn-more source_link (shown to the expert); internal_notes are for staff and agents only and are never shown to the expert. You may propose and progress an opportunity; only a person can approve it or mark it won. This never contacts anyone or publishes anything.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        record_key: { type: "string", minLength: 8, maxLength: 200, description: "Stable key you choose, for example provider id or outlet+type." },
        opportunity_type: { type: "string", enum: [...OPPORTUNITY_TYPES] },
        title: { type: "string", maxLength: 300 },
        organization: { type: "string", maxLength: 200 },
        opportunity_target: { type: "string", description: "URL of the page or outlet." },
        opportunity_rationale: { type: "string", maxLength: 4000 },
        opportunity_stage: { type: "string", enum: [...OPPORTUNITY_STAGES] },
        opportunity_deadline: { type: "string", format: "date" },
        entity_id: idProp("The business or expert this is for."),
        service_ids: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 20 },
        data_source: provenanceProps.data_source,
        source_url: provenanceProps.source_url,
        provider: { type: "string", enum: [...OPPORTUNITY_PROVIDERS], description: "Where the opportunity came from. Defaults to manual." },
        provider_result_id: { type: "string", maxLength: 200, description: "The provider's own id for it. The same provider and id twice for one client is refused." },
        opportunity_kind: { type: "string", enum: [...OPPORTUNITY_KINDS] },
        outlet: { type: "string", maxLength: 200, description: "The publication, show or organisation. Shown to the expert." },
        request_summary: { type: "string", maxLength: 1000, description: "What is being asked, in a sentence or two. Shown to the expert." },
        request_detail: { type: "string", maxLength: 10000, description: "The full request. Shown to the expert." },
        internal_notes: { type: "string", maxLength: 10000, description: "Staff and agent notes. NEVER shown to the expert." },
        source_link: { type: "string", maxLength: 2000, description: "A learn-more link. Shown to the expert." },
      },
      required: ["client_id", "record_key", "opportunity_type", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "get_website_overview",
    description: "Website Management summary for a client: domains, tools and accounts (never credentials), page count, each site's most recent health day and the website routines. Read-only. Needs an active Website module.",
    annotations: READ,
    inputSchema: { type: "object", properties: { client_id: clientIdProp }, required: ["client_id"], additionalProperties: false },
  },
  {
    name: "get_website_health",
    description: "The Daily Health Log for a client: one record per website per day, newest first. Each check is pass, warn, fail or unknown; unknown means it was not tested. Every day carries its coverage (checks_tested of 8, untested, fully_tested, coverage_label) and health_summary, which is 'pass' only when all eight checks were tested and passed. Also returns the client's monitored sites, the newest result of each check that does not run daily, and the check catalogue. Read-only. Needs an active Website module.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        site_url: { type: "string", description: "Site root, for example https://example.com/." },
        from: { type: "string", format: "date" },
        to: { type: "string", format: "date" },
        overall_status: { type: "string", enum: [...CHECK_RESULTS] },
        include_reports: { type: "boolean", description: "Also return every report received for the days listed (the history, including an earlier failure on a day that recovered)." },
        ...pagingProps,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "record_health_check",
    description: "Report what a monitor measured for ONE website on ONE day. The site must already be an active monitored site of the client (find_monitored_site); otherwise the report is refused with MAPPING_MISSING and nothing is created. Send raw measurements (entry_points, probe); pass, warn and fail are worked out from them by fixed rules, and measurements override anything stated in checks. Anything you did not measure stays unknown. Send submission_id so a retry is not counted twice. If the collection itself cannot be trusted (for example the monitoring network was blocked), send collection.status 'untrusted': every check of that report is then stored as unknown and earlier trusted results of the day are kept. A later report the same day shows the latest state; the earlier one stays in the history. This does not run a check and does not alert anyone.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        site_url: { type: "string", description: "Site root, for example https://example.com/." },
        check_date: { type: "string", format: "date", description: "The day measured, within the last 7 days." },
        collector: { type: "string", description: "The routine_key of the monitor reporting, from list_routines." },
        submission_id: { type: "string", minLength: 8, maxLength: 200, description: "Idempotency key (letters, digits, . : - _). The same id for the same site and day is accepted once; sending it again returns duplicate: true and changes nothing. Use a new id for new evidence." },
        observed_at: { type: "string", format: "date-time", description: "When the measurements were taken (with offset). Defaults to now. A report older than the state already shown is kept in the history but not applied." },
        entry_points: {
          type: "array",
          maxItems: MAX_ENTRY_POINTS,
          description: "Every way into the site that was requested. Reachability fails if any https entry point did not answer or ended in HTTP 400 or above, or if any entry point ended on a host that is not this site (even with HTTP 200). A true subdomain has only https_host and http_host.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["label", "requested_url"],
            properties: {
              label: { type: "string", enum: [...ENTRY_POINT_LABELS] },
              requested_url: { type: "string", description: "The address requested, for example http://example.com/." },
              ok: { type: "boolean", description: "A response came back at all. Not the same as a healthy status." },
              http_status: { type: "integer", description: "Final status after redirects." },
              final_url: { type: "string", description: "Where the request ended after redirects." },
              error: { type: "string", maxLength: 300, description: "The request error when no response came back." },
              redirect_hops: { type: "integer" },
              skipped: { type: "boolean", description: "True when this entry point was deliberately not requested." },
            },
          },
        },
        collection: {
          type: "object",
          additionalProperties: false,
          required: ["status"],
          description: "How trustworthy this collection was. Leave out for a normal run.",
          properties: {
            status: { type: "string", enum: [...COLLECTION_STATUSES], description: "ok; partial (some checks could not be collected: say which in reason); untrusted (do not believe this run: stored as unknown)." },
            reason: { type: "string", maxLength: 500, description: "Required for partial and untrusted." },
          },
        },
        confirmed: { type: "boolean", description: "An independent second look (another network or a browser) agreed with this report." },
        probe: {
          type: "object",
          additionalProperties: false,
          properties: {
            error: { type: "string", enum: ["timeout", "dns", "connection", "tls"] },
            http_status: { type: "integer" },
            response_time_ms: { type: "number" },
            tls_valid: { type: "boolean" },
            tls_expires_on: { type: "string", format: "date" },
            domain_expires_on: { type: "string", format: "date" },
            domain_expiry_source: { type: "string", enum: ["rdap", "whois", "registrar_account", "other"], description: "Where domain_expires_on came from. Anything but 'other' is registry evidence and also updates the domain record's expiry date." },
            domain_lookup_error: { type: "string", maxLength: 200, description: "The registry lookup failed. The check stays unknown: a failed lookup is not an expired domain." },
            tls_lookup_error: { type: "string", maxLength: 200, description: "The certificate probe itself failed and the cause is not known. The tls check stays unknown: a failed probe is not an invalid certificate. Do not send tls_valid: false for this." },
            redirects_to_https: { type: "boolean" },
            robots_txt_status: { type: "integer" },
            robots_blocks_all: { type: "boolean" },
            sitemap_status: { type: "integer" },
            sitemap_url_count: { type: "integer" },
            homepage_marker_found: { type: "boolean" },
            homepage_noindex: { type: "boolean" },
          },
        },
        checks: {
          type: "object",
          additionalProperties: false,
          description: "Only for a check you tested but have no measurement field for. Measurements win when both are given.",
          properties: Object.fromEntries(HEALTH_CHECKS.map((c) => [c, { type: "string", enum: [...CHECK_RESULTS] }])),
        },
        notes: {
          type: "array",
          maxItems: 20,
          items: { type: "object", additionalProperties: false, required: ["check", "detail"], properties: { check: { type: "string", enum: [...HEALTH_CHECKS] }, detail: { type: "string", maxLength: 300 } } },
        },
      },
      required: ["client_id", "site_url", "check_date", "collector"],
      additionalProperties: false,
    },
  },
  {
    name: "list_routines",
    description: "The routine register: every known fulfillment automation wherever it runs, with its purpose, platform, code location, trigger and schedule, clients, sources, destinations, access needs, cost, failure behaviour, dependencies, last run and last successful run. registry_status separates documented (recorded, not checked here), verified_active (an admin confirmed it), proposed, paused, held and retired. Read-only. Being listed does not start or approve a routine.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        client_id: idProp("Also include routines registered for this client."),
        registry_status: { type: "string", enum: [...REGISTRY_STATUSES] },
        module_key: { type: "string", description: "Only routines of this module, for example website or seo." },
        execution_platform: { type: "string", description: "Only routines that run on this platform, for example viktor or supabase_cron." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "report_routine_run",
    description: "Tell the register how a run of a registered routine went. One entry per run in the routine's run history: the same run_id again with nothing different changes nothing; with a same-or-better status, or a later finished_at, it updates that same entry (for example partial, then succeeded once the retries delivered). Updates the routine's last run; the last SUCCESSFUL run is kept separately. Say whether the routine itself worked in collection_ok, separately from what it found. It cannot change a routine's status, schedule or approval, never makes a routine verified, and is refused for a routine that is not registered as running (proposed, held, retired, or documented without a person confirming it runs). Give succeeded or status.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: {
        routine_key: { type: "string" },
        succeeded: { type: "boolean", description: "True only for a fully successful run. Optional when status is given." },
        status: { type: "string", enum: [...RUN_STATUSES], description: "succeeded; partial (some of the work failed); failed; skipped (the routine decided not to run, for example a condition was not met). Items that were deliberately out of scope do not make a run partial: count them in items_skipped." },
        note: { type: "string", maxLength: 500 },
        client_id: idProp("Only for a routine registered for one client."),
        run_id: { type: "string", minLength: 8, maxLength: 200, description: "Idempotency key for this run (letters, digits, . : - _)." },
        started_at: { type: "string", format: "date-time" },
        finished_at: { type: "string", format: "date-time", description: "Defaults to now. Within the last 35 days." },
        collection_ok: { type: "boolean", description: "Did the routine collect and deliver what it was meant to? Not what it found." },
        items_processed: { type: "integer", minimum: 0 },
        items_failed: { type: "integer", minimum: 0 },
        items_skipped: { type: "integer", minimum: 0, description: "Items deliberately out of scope, for example sites not mapped to a client. Not failures." },
        cost: { type: "number", minimum: 0 },
        cost_unit: { type: "string", enum: ["viktor_credits", "usd", "none", "unknown"] },
        evidence_url: { type: "string", description: "Where the evidence of this run can be read (http or https)." },
      },
      required: ["routine_key"],
      additionalProperties: false,
    },
  },
];

export const TOOLS: Tool[] = [...READ_TOOLS.map((t) => ({ ...t, annotations: READ })), ...WORK_TOOLS, ...LIFECYCLE_TOOLS, ...MODULE_TOOLS, ...EXTENSIONS.flatMap((m) => m.tools)];
