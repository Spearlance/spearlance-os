// Fulfillment service layer (Phase 2 reads, Phase 3 work coordination).
//
// One place for every rule an agent or the HTTP API must obey:
//   * The caller is whoever the bearer token says. A client_id in the request
//     is a filter, never proof of access.
//   * All data is read with the caller's own token, so row-level security in
//     the database applies as well. This file never uses the service role key.
//   * Typed operations only. There is no generic query or update operation.
//   * Writes go through typed database functions that check access, the
//     module, duplicates, maker/verifier separation and approvals themselves.
//   * Explicit columns only. No credentials or free-form settings are returned.
//
// Used by supabase/functions/fulfillment-api and supabase/functions/fulfillment-mcp.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import { z } from "https://esm.sh/zod@3.23.8";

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

export async function resolveCaller(req: Request): Promise<Caller> {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    throw new FulfillmentError("UNAUTHENTICATED", "A bearer token is required.");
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

  // Who this is comes from the database, never from the token's editable
  // metadata: admin, account manager, or an active (not revoked) agent account.
  const { data: kind, error: kindError } = await db.rpc("fulfillment_caller_kind");
  if (kindError) throw upstream("fulfillment_caller_kind", kindError);
  const role = kind === "admin" || kind === "fmm" || kind === "agent" ? kind : null;
  if (!role) {
    throw new FulfillmentError("FORBIDDEN", "This account cannot use Fulfillment.");
  }

  const { data: flag, error: flagError } = await db
    .from("feature_flags")
    .select("enabled")
    .eq("key", "fulfillment")
    .maybeSingle();
  if (flagError) throw upstream("feature_flags", flagError);
  if (!flag?.enabled) {
    throw new FulfillmentError("FORBIDDEN", "Fulfillment is not switched on in this environment.");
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
const EVIDENCE = ["heard", "searched", "inferred"] as const;

const MODULES = ["website", "seo", "aeo", "authority", "ai_visibility", "local_seo", "google_ads"] as const;
const WORK_STATES = ["open", "in_qa", "qa_failed", "awaiting_approval", "complete", "cancelled"] as const;
const SYNC_STATES = ["pending", "confirmed", "dead"] as const;
const SCOPES = ["publish", "spend", "dns", "public_reply"] as const;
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
    source_type: z.enum(["none", "buyer_question", "website_page", "service"]).default("none"),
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
  "id, client_id, module_key, title, description, acceptance_criteria, source_type, source_id, dedupe_key, risk_level, action_scope, sync_state, work_state, clickup_task_id, clickup_task_url, cached_status, cached_status_type, cached_at, created_by, completed_at, created_at, updated_at";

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
  const [outbox, receipts, qa, approvals] = await Promise.all([
    caller.db.from("fulfillment_outbox").select("kind, state, attempts, max_attempts, last_error, next_attempt_at, updated_at").eq("task_ref_id", id).order("created_at"),
    caller.db.from("execution_receipts").select("id, run_id, idempotency_key, actor_id, actor_kind, result, summary, changes, external_ids, evidence, cost, created_at").eq("task_ref_id", id).order("created_at"),
    caller.db.from("fulfillment_qa_requests").select("id, receipt_id, maker_id, requested_by, state, verifier_id, result_notes, checks, decided_at, created_at").eq("task_ref_id", id).order("created_at"),
    caller.db.from("approval_records").select("id, action_scope, target, payload_hash, state, requested_by, decided_by, decided_at, reason, expires_at, created_at").eq("task_ref_id", id).order("created_at"),
  ]);
  for (const [name, r] of Object.entries({ outbox, receipts, qa, approvals })) {
    if (r.error) throw upstream(name, r.error);
  }
  const now = Date.now();
  return {
    task,
    clickup_sync: outbox.data ?? [],
    receipts: receipts.data ?? [],
    qa_requests: qa.data ?? [],
    approvals: (approvals.data ?? []).map((a: { state: string; expires_at: string }) => ({
      ...a,
      expired: new Date(a.expires_at).getTime() <= now,
    })),
  };
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------
export async function runOperation(caller: Caller, name: string, rawInput: unknown): Promise<unknown> {
  if (!Object.prototype.hasOwnProperty.call(schemas, name)) {
    throw new FulfillmentError("UNKNOWN_OPERATION", "No such operation.", { available: OPERATION_NAMES });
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
        source_type: { type: "string", enum: ["none", "buyer_question", "website_page", "service"], default: "none" },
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

export const TOOLS: Tool[] = [...READ_TOOLS.map((t) => ({ ...t, annotations: READ })), ...WORK_TOOLS];
