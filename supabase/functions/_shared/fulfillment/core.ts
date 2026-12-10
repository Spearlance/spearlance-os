// Fulfillment service layer (Phase 2: read-only).
//
// One place for every rule an agent or the HTTP API must obey:
//   * The caller is whoever the bearer token says. A client_id in the request
//     is a filter, never proof of access.
//   * All data is read with the caller's own token, so row-level security in
//     the database applies as well. This file never uses the service role key.
//   * Typed operations only. There is no generic query or update operation.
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
  | "UPSTREAM_UNAVAILABLE";

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  MODULE_DISABLED: 403,
  INVALID_INPUT: 400,
  UNKNOWN_OPERATION: 404,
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

// ---------------------------------------------------------------------------
// Caller
// ---------------------------------------------------------------------------
export interface Caller {
  userId: string;
  role: "admin" | "fmm";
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

  // Role comes from the database, never from the token's editable metadata.
  const { data: roles, error: roleError } = await db
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (roleError) throw upstream("user_roles", roleError);
  const names = (roles ?? []).map((r: { role: string }) => r.role);
  const role = names.includes("admin") ? "admin" : names.includes("fmm") ? "fmm" : null;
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

const schemas = {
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
  const { data: clients, error } = await caller.db
    .from("clients")
    .select("id, name, website_url")
    .order("name");
  if (error) throw upstream("clients", error);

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

  // Row-level security already limits `clients` to what this caller may see
  // (all clients for an admin, assigned clients for an account manager).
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
    caller.db.from("clients").select("id, name, website_url").eq("id", clientId).maybeSingle(),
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
  switch (op) {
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
// Tool catalogue (what an agent is shown). All tools are read-only.
// ---------------------------------------------------------------------------
const idProp = (description: string) => ({ type: "string", format: "uuid", description });
const pagingProps = {
  limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  cursor: { type: "string", description: "next_cursor from the previous call." },
};

export const TOOLS = [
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
].map((t) => ({ ...t, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }));
