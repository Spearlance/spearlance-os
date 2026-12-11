// Fulfillment operations for AI Visibility Tracking (module key ai_visibility).
//
// Nothing in this file calls an AI platform or a data provider. Every
// operation either reads what is stored, or records what a person or a
// collector supplies, through the typed database functions of migration
// 20261212110000. "record_ai_observation" is the operation a collector would
// call later; no collector exists and nothing is scheduled.
//
// People-only operations (not offered as agent tools, and refused again in the
// database): set_ai_report_status (review or finalize a monthly report) and
// upsert_ai_platform (admin only: the platform and model list).
// An agent can read, record, and compute a report as a draft. Anything an
// agent records is needs_review; it can never mark anything verified.

import { z } from "https://esm.sh/zod@3.23.8";
import { READ_TOOL, WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

const uuid = z.string().uuid();
const limit = z.number().int().min(1).max(200).default(50);
const cursor = z.string().max(64).optional();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const monthStart = z.string().regex(/^\d{4}-\d{2}-01$/, "Use the first day of the month, for example 2026-11-01.");
const httpUrl = z.string().trim().max(2000).regex(/^https?:\/\/[^\s]+$/i, "Use a full http or https URL.");
const key = z.string().trim().min(3).max(200).regex(/^[A-Za-z0-9._:\-]+$/, "Use letters, digits, dot, colon, dash or underscore.");
const obsKey = z.string().trim().min(8).max(300).regex(/^[A-Za-z0-9._:\-]+$/, "Use letters, digits, dot, colon, dash or underscore (8 to 300 characters).");
const text = (max: number) => z.string().trim().min(1).max(max);
const platformKey = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, "Use a platform key such as chatgpt.");
const modelKey = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,59}$/, "Use a model key such as default.");

const VERIFICATION = ["verified", "self_reported", "provider_reported", "inferred", "needs_review", "not_found", "stale"] as const;
const provenance = {
  data_source: z.string().trim().min(1).max(120).optional(),
  source_url: httpUrl.optional(),
  verification_status: z.enum(VERIFICATION).optional(),
};
const SECTIONS = ["overview", "trend", "questions", "observations", "citations", "mentions", "reports", "runs", "prompt_sets", "platforms"] as const;
const SENTIMENT = ["positive", "neutral", "negative", "mixed"] as const;
const PROMINENCE = ["primary", "listed", "passing", "absent"] as const;
const RESPONSE_STATUS = ["ok", "failed", "empty"] as const;
const COLLECTION_METHODS = ["not_set", "manual", "platform_report", "provider_api", "test_harness"] as const;

const mention = z.object({
  name: text(200),
  client_mention: z.boolean().optional(),
  competitor_id: uuid.optional(),
  position: z.number().int().min(1).max(50).optional(),
  is_recommendation: z.boolean().optional(),
  sentiment: z.enum(SENTIMENT).optional(),
  context: z.string().trim().min(1).max(1000).optional(),
}).strict();
const citation = z.object({
  url: httpUrl,
  title: z.string().trim().min(1).max(500).optional(),
  position: z.number().int().min(1).max(100).optional(),
  client_citation: z.boolean().optional(),
  page_id: uuid.optional(),
  competitor_id: uuid.optional(),
}).strict();

const schemas = {
  get_ai_visibility: z.object({
    client_id: uuid,
    section: z.enum(SECTIONS).default("overview"),
    from: isoDate.optional(),
    to: isoDate.optional(),
    ai_platform: platformKey.optional(),
    bucket: z.enum(["day", "week", "month"]).default("month"),
    tracked_question_id: uuid.optional(),
    observation_id: uuid.optional(),
    client_citation: z.boolean().optional(),
    cited_domain: z.string().trim().min(3).max(253).optional(),
    include_response: z.boolean().default(false),
    limit,
    cursor,
  }).strict(),
  upsert_ai_prompt_set: z.object({
    client_id: uuid,
    record_key: key,
    name: text(200),
    prompt_set_version: text(40).optional(),
    description: text(1000).optional(),
    locale: text(20).optional(),
    target_market: text(120).optional(),
    status: z.enum(["active", "retired"]).optional(),
    ...provenance,
  }).strict(),
  upsert_ai_tracked_question: z.object({
    client_id: uuid,
    prompt_text: z.string().trim().min(3).max(1000),
    record_key: key.optional(),
    locale: text(20).optional(),
    target_market: text(120).optional(),
    prompt_set_id: uuid.optional(),
    buyer_question_id: uuid.optional(),
    status: z.enum(["active", "paused", "retired"]).optional(),
    ...provenance,
  }).strict(),
  record_ai_run: z.object({
    client_id: uuid,
    run_key: key,
    source: z.string().regex(/^[a-z0-9][a-z0-9_-]{2,79}$/, "Use lower-case letters, digits, dash or underscore (3 to 80 characters)."),
    unit_count: z.number().int().min(0).max(1_000_000),
    unit_type: z.enum(["query", "prompt", "token", "page", "other"]).optional(),
    cost_amount: z.number().min(0).max(1e9).optional(),
    cost_currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as USD.").optional(),
    run_status: z.enum(["recorded", "partial", "failed"]).optional(),
    started_at: z.string().datetime({ offset: true }).optional(),
    finished_at: z.string().datetime({ offset: true }).optional(),
    notes: z.string().trim().min(1).max(2000).optional(),
    service_key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
  }).strict(),
  record_ai_observation: z.object({
    client_id: uuid,
    record_key: obsKey,
    tracked_question_id: uuid,
    ai_platform: platformKey,
    ai_model: modelKey.optional(),
    snapshot_date: isoDate,
    observed_at: z.string().datetime({ offset: true }).optional(),
    response_status: z.enum(RESPONSE_STATUS).optional(),
    ai_response: z.string().max(20000).optional(),
    ai_named_brands: z.string().max(2000).optional(),
    client_mention: z.boolean().optional(),
    client_recommended: z.boolean().optional(),
    brand_position: z.number().int().min(1).max(50).optional(),
    prominence: z.enum(PROMINENCE).optional(),
    sentiment: z.enum(SENTIMENT).optional(),
    retrieved_url: httpUrl.optional(),
    mentions: z.array(mention).max(50).optional(),
    citations: z.array(citation).max(100).optional(),
    run_id: uuid.optional(),
    provider_result_id: z.string().trim().min(1).max(200).optional(),
    ...provenance,
  }).strict(),
  compute_ai_visibility_report: z.object({
    client_id: uuid,
    reporting_month: monthStart,
    ai_platform: platformKey.optional(),
    prompt_set_version: text(40).optional(),
    measurement_scope: text(1000).optional(),
    report_url: httpUrl.optional(),
  }).strict(),
  set_ai_report_status: z.object({
    client_id: uuid,
    report_id: uuid,
    report_status: z.enum(["draft", "reviewed", "final"]),
  }).strict(),
  upsert_ai_platform: z.object({
    platform_key: platformKey,
    platform_label: text(120),
    model_key: modelKey.optional(),
    model_label: text(120).optional(),
    model_version: text(60).optional(),
    collection_method: z.enum(COLLECTION_METHODS).optional(),
    approved_for_paid_collection: z.boolean().optional(),
    is_active: z.boolean().optional(),
    sort_order: z.number().int().min(0).max(10000).optional(),
    notes: text(1000).optional(),
  }).strict(),
};

type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;
type Row = Record<string, unknown>;
type Query = { data: Row[] | null; error: unknown };

// Listed one by one: a new column is never returned by accident.
const PLATFORM_COLUMNS = "id, platform_key, platform_label, model_key, model_label, model_version, collection_method, approved_for_paid_collection, is_active, sort_order, notes";
const PROMPT_SET_COLUMNS = "id, record_key, name, prompt_set_version, description, locale, target_market, status, data_source, source_url, last_verified_at, verification_status, updated_at";
const RUN_COLUMNS = "id, run_key, service_key, source, unit_type, unit_count, cost_amount, cost_currency, run_status, started_at, finished_at, notes, created_at";
const OBS_COLUMNS =
  "id, record_key, tracked_question_id, platform_id, run_id, ai_platform, ai_model, ai_prompt, target_market, locale, snapshot_date, observed_at, response_status, ai_named_brands, client_mention, cited_in_answer, client_recommended, client_citation_count, total_citation_count, brand_position, prominence, sentiment, retrieved_url, data_source, source_url, last_verified_at, verification_status, created_at";
const MENTION_COLUMNS =
  "id, observation_id, mentioned_name, client_mention, competitor_id, mention_position, is_recommendation, sentiment, context_excerpt, data_source, source_url, last_verified_at, verification_status, created_at";
const CITATION_COLUMNS =
  "id, observation_id, cited_url, cited_domain, cited_title, citation_position, client_citation, page_id, competitor_id, data_source, source_url, last_verified_at, verification_status, created_at";
const REPORT_COLUMNS =
  "id, record_key, reporting_month, ai_platform, ai_model_version, prompt_set_version, measurement_scope, prompts_tested, valid_responses, failed_responses, brand_mentions, explicit_recommendations, website_citations, total_citations, mention_rate, citation_share, average_position, competitor_shares, report_url, report_status, computed_at, reviewed_by, reviewed_at, verification_status, updated_at";
const QUESTION_COLUMNS = "id, record_key, prompt_text, locale, target_market, prompt_set_id, buyer_question_id, status, data_source, source_url, last_verified_at, verification_status, updated_at";

const NOT_COLLECTED = "Stored records only. Nothing is asked of any AI platform or provider; there is no collector.";

export const aiVisibilityOps: OpsFactory = (h: OpsHelpers) => {
  function decodeCursor(value: string | undefined): number {
    if (!value) return 0;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 1_000_000) h.fail("INVALID_INPUT", "The cursor is not valid.");
    return n;
  }
  function paged(rows: Row[] | null, offset: number, size: number) {
    const all = rows ?? [];
    return { rows: all.slice(0, size), next_cursor: all.length > size ? String(offset + size) : null };
  }
  function peopleOnly(caller: OpsCaller, what: string): void {
    if (caller.role !== "admin" && caller.role !== "fmm") {
      h.fail("FORBIDDEN", `Only a person on the Spearlance team can ${what}.`);
    }
  }
  const today = () => new Date().toISOString().slice(0, 10);
  function period(input: { from?: string; to?: string }) {
    const to = input.to ?? today();
    const from = input.from ?? new Date(new Date(to + "T00:00:00Z").getTime() - 180 * 86_400_000).toISOString().slice(0, 10);
    if (to < from) h.fail("INVALID_INPUT", "The period ends before it starts.");
    return { from, to };
  }

  async function getAiVisibility(caller: OpsCaller, input: In<"get_ai_visibility">) {
    const clientId = input.client_id;
    await h.requireModule(caller, clientId, "ai_visibility");
    const offset = decodeCursor(input.cursor);
    const end = offset + input.limit;
    const db = caller.db;

    switch (input.section) {
      case "overview": {
        const { from, to } = period(input);
        const result = await h.call(caller, "fulfillment_ai_visibility_overview", {
          _client_id: clientId, _from: from, _to: to, _platform: input.ai_platform ?? null,
        });
        return { section: "overview", ...result, note: NOT_COLLECTED };
      }
      case "trend": {
        const { from, to } = period(input);
        const result = await h.call(caller, "fulfillment_ai_visibility_trend", {
          _client_id: clientId, _from: from, _to: to, _bucket: input.bucket, _platform: input.ai_platform ?? null,
        });
        return { section: "trend", ...result };
      }
      case "questions": {
        const questions = await h.call(caller, "fulfillment_ai_tracked_question_status", { _client_id: clientId });
        return { section: "questions", questions, note: NOT_COLLECTED };
      }
      case "platforms": {
        const { data, error } = (await db.from("ai_platforms").select(PLATFORM_COLUMNS).order("sort_order").order("platform_key").order("model_key")) as Query;
        if (error) throw h.upstream("ai_platforms", error);
        return { section: "platforms", platforms: data ?? [], note: "A lookup of platforms and models. approved_for_paid_collection false means no paid collection is approved." };
      }
      case "prompt_sets": {
        const { data, error } = (await db.from("ai_prompt_sets").select(PROMPT_SET_COLUMNS).eq("client_id", clientId).order("name").order("id").range(offset, end)) as Query;
        if (error) throw h.upstream("ai_prompt_sets", error);
        const page = paged(data, offset, input.limit);
        return { section: "prompt_sets", prompt_sets: page.rows, next_cursor: page.next_cursor };
      }
      case "runs": {
        const { from, to } = period(input);
        const { data, error } = (await db.from("ai_visibility_runs").select(RUN_COLUMNS).eq("client_id", clientId)
          .gte("created_at", from).lt("created_at", to + "T23:59:59.999Z").order("created_at", { ascending: false }).order("id").range(offset, end)) as Query;
        if (error) throw h.upstream("ai_visibility_runs", error);
        const page = paged(data, offset, input.limit);
        return { section: "runs", runs: page.rows, next_cursor: page.next_cursor };
      }
      case "reports": {
        let q = db.from("ai_visibility_reports").select(REPORT_COLUMNS).eq("client_id", clientId)
          .order("reporting_month", { ascending: false }).order("ai_platform").range(offset, end);
        if (input.ai_platform) q = q.eq("ai_platform", input.ai_platform);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("ai_visibility_reports", error);
        const page = paged(data, offset, input.limit);
        return { section: "reports", reports: page.rows, next_cursor: page.next_cursor };
      }
      case "observations": {
        const { from, to } = period(input);
        const columns = input.include_response ? OBS_COLUMNS + ", ai_response" : OBS_COLUMNS;
        let q = db.from("ai_query_observations").select(columns).eq("client_id", clientId);
        if (input.observation_id) q = q.eq("id", input.observation_id);
        else q = q.gte("snapshot_date", from).lte("snapshot_date", to);
        if (input.ai_platform) q = q.eq("ai_platform", input.ai_platform);
        if (input.tracked_question_id) q = q.eq("tracked_question_id", input.tracked_question_id);
        const { data, error } = (await q.order("snapshot_date", { ascending: false }).order("observed_at", { ascending: false }).order("id").range(offset, end)) as unknown as Query;
        if (error) throw h.upstream("ai_query_observations", error);
        const page = paged(data, offset, input.limit);
        return { section: "observations", observations: page.rows, next_cursor: page.next_cursor, note: NOT_COLLECTED };
      }
      case "mentions":
      case "citations": {
        const table = input.section === "mentions" ? "ai_brand_mentions" : "ai_citations";
        let ids: string[] | null = null;
        if (input.observation_id) {
          ids = [input.observation_id];
        } else if (input.ai_platform || input.tracked_question_id || input.from || input.to) {
          const { from, to } = period(input);
          let oq = db.from("ai_query_observations").select("id").eq("client_id", clientId).gte("snapshot_date", from).lte("snapshot_date", to);
          if (input.ai_platform) oq = oq.eq("ai_platform", input.ai_platform);
          if (input.tracked_question_id) oq = oq.eq("tracked_question_id", input.tracked_question_id);
          const { data: obs, error: oerr } = (await oq.limit(1000)) as Query;
          if (oerr) throw h.upstream("ai_query_observations", oerr);
          ids = (obs ?? []).map((r) => r.id as string);
          if (ids.length === 0) return { section: input.section, [input.section]: [], next_cursor: null };
        }
        let q = db.from(table).select(input.section === "mentions" ? MENTION_COLUMNS : CITATION_COLUMNS).eq("client_id", clientId);
        if (ids) q = q.in("observation_id", ids);
        if (input.client_citation !== undefined) q = q.eq(input.section === "mentions" ? "client_mention" : "client_citation", input.client_citation);
        if (input.cited_domain && input.section === "citations") q = q.eq("cited_domain", input.cited_domain.toLowerCase());
        const { data, error } = (await q.order("created_at", { ascending: false }).order("id").range(offset, end)) as unknown as Query;
        if (error) throw h.upstream(table, error);
        const page = paged(data, offset, input.limit);
        return { section: input.section, [input.section]: page.rows, next_cursor: page.next_cursor };
      }
    }
  }

  const upsertPromptSet = (caller: OpsCaller, i: In<"upsert_ai_prompt_set">) =>
    h.call(caller, "fulfillment_upsert_ai_prompt_set", {
      _client_id: i.client_id, _record_key: i.record_key, _name: i.name,
      _prompt_set_version: i.prompt_set_version ?? null, _description: i.description ?? null, _locale: i.locale ?? null,
      _target_market: i.target_market ?? null, _status: i.status ?? null,
      _data_source: i.data_source ?? null, _source_url: i.source_url ?? null, _verification_status: i.verification_status ?? null,
    });

  const upsertTrackedQuestion = (caller: OpsCaller, i: In<"upsert_ai_tracked_question">) =>
    h.call(caller, "fulfillment_upsert_ai_tracked_question", {
      _client_id: i.client_id, _prompt_text: i.prompt_text, _record_key: i.record_key ?? null, _locale: i.locale ?? null,
      _target_market: i.target_market ?? null, _prompt_set_id: i.prompt_set_id ?? null, _buyer_question_id: i.buyer_question_id ?? null,
      _status: i.status ?? null, _data_source: i.data_source ?? null, _source_url: i.source_url ?? null,
      _verification_status: i.verification_status ?? null,
    });

  const recordRun = (caller: OpsCaller, i: In<"record_ai_run">) =>
    h.call(caller, "fulfillment_record_ai_run", {
      _client_id: i.client_id, _run_key: i.run_key, _source: i.source, _unit_count: i.unit_count, _unit_type: i.unit_type ?? null,
      _cost_amount: i.cost_amount ?? null, _cost_currency: i.cost_currency ?? null, _run_status: i.run_status ?? null,
      _started_at: i.started_at ?? null, _finished_at: i.finished_at ?? null, _notes: i.notes ?? null, _service_key: i.service_key ?? null,
    });

  const recordObservation = (caller: OpsCaller, i: In<"record_ai_observation">) =>
    h.call(caller, "fulfillment_record_ai_observation", {
      _client_id: i.client_id, _record_key: i.record_key, _tracked_question_id: i.tracked_question_id, _ai_platform: i.ai_platform,
      _snapshot_date: i.snapshot_date, _ai_model: i.ai_model ?? null, _observed_at: i.observed_at ?? null,
      _response_status: i.response_status ?? null, _ai_response: i.ai_response ?? null, _ai_named_brands: i.ai_named_brands ?? null,
      _client_mention: i.client_mention ?? null, _client_recommended: i.client_recommended ?? null,
      _brand_position: i.brand_position ?? null, _prominence: i.prominence ?? null, _sentiment: i.sentiment ?? null,
      _retrieved_url: i.retrieved_url ?? null, _mentions: i.mentions ?? null, _citations: i.citations ?? null, _run_id: i.run_id ?? null,
      _data_source: i.data_source ?? null, _source_url: i.source_url ?? null, _provider_result_id: i.provider_result_id ?? null,
      _verification_status: i.verification_status ?? null,
    });

  const computeReport = (caller: OpsCaller, i: In<"compute_ai_visibility_report">) =>
    h.call(caller, "fulfillment_compute_ai_visibility_report", {
      _client_id: i.client_id, _reporting_month: i.reporting_month, _ai_platform: i.ai_platform ?? null,
      _prompt_set_version: i.prompt_set_version ?? null, _measurement_scope: i.measurement_scope ?? null, _report_url: i.report_url ?? null,
    });

  function setReportStatus(caller: OpsCaller, i: In<"set_ai_report_status">) {
    peopleOnly(caller, "review or finalize an AI Visibility report");
    return h.call(caller, "fulfillment_set_ai_report_status", {
      _client_id: i.client_id, _report_id: i.report_id, _report_status: i.report_status,
    });
  }

  function upsertPlatform(caller: OpsCaller, i: In<"upsert_ai_platform">) {
    if (caller.role !== "admin") h.fail("FORBIDDEN", "Only an admin can change the AI platform list.");
    return h.call(caller, "fulfillment_upsert_ai_platform", {
      _platform_key: i.platform_key, _platform_label: i.platform_label, _model_key: i.model_key ?? null, _model_label: i.model_label ?? null,
      _model_version: i.model_version ?? null, _collection_method: i.collection_method ?? null,
      _approved_for_paid_collection: i.approved_for_paid_collection ?? null, _is_active: i.is_active ?? null,
      _sort_order: i.sort_order ?? null, _notes: i.notes ?? null,
    });
  }

  // -------------------------------------------------------------------------
  // Tool definitions (what an agent sees)
  // -------------------------------------------------------------------------
  const idProp = (description: string) => ({ type: "string", format: "uuid", description });
  const clientIdProp = idProp("Client id from list_clients.");
  const dateProp = (description: string) => ({ type: "string", format: "date", description });
  const provenanceProps = {
    data_source: { type: "string", maxLength: 120, description: "Where this came from, for example the collector or report name." },
    source_url: { type: "string", description: "A link that shows it." },
    verification_status: { type: "string", enum: [...VERIFICATION], description: "Defaults to needs_review. Only a person can set verified." },
  };
  const keyProp = (what: string, min: number, max: number) => ({
    type: "string", minLength: min, maxLength: max,
    description: `A stable key you choose for this ${what} (letters, digits, dot, colon, dash, underscore). The same key again returns or updates the same ${what}, so it is safe to retry.`,
  });

  const tools: OpsTool[] = [
    {
      name: "get_ai_visibility",
      description: "Read a client's AI Visibility records. section: overview (headline figures, per-platform figures, citation share and mention share for the client versus tracked competitors, costs, and the previous period), trend (visibility over time, per platform and combined; bucket day, week or month), questions (each tracked question with its latest result per platform), observations (individual checks; include_response for the answer text), citations and mentions (the cited URLs and brands named; filter by observation_id), reports (monthly reports), runs (check runs with units and cost), prompt_sets, platforms (the platform and model list). from and to default to the last 180 days. Read-only. Needs an active AI Visibility module. Stored records only: nothing is asked of any AI platform.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          section: { type: "string", enum: [...SECTIONS], default: "overview" },
          from: dateProp("Earliest observation date."),
          to: dateProp("Latest observation date."),
          ai_platform: { type: "string", description: "Only this platform, for example chatgpt." },
          bucket: { type: "string", enum: ["day", "week", "month"], default: "month", description: "trend only." },
          tracked_question_id: idProp("observations, citations, mentions: only this tracked question."),
          observation_id: idProp("observations, citations, mentions: one observation."),
          client_citation: { type: "boolean", description: "citations: only the client's own pages (true) or only others (false). mentions: only the client (true) or others." },
          cited_domain: { type: "string", description: "citations: only this domain." },
          include_response: { type: "boolean", default: false, description: "observations: include the answer text (long)." },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
          cursor: { type: "string", description: "next_cursor from the previous call." },
        },
        required: ["client_id"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_ai_prompt_set",
      description: "Record or update a prompt set: a named, versioned group of tracked questions for a client. The same record_key again updates the same set. Stores a record only; nothing is run. The result is needs_review.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          record_key: keyProp("prompt set", 3, 200),
          name: { type: "string", maxLength: 200 },
          prompt_set_version: { type: "string", maxLength: 40, description: "Defaults to 1." },
          description: { type: "string", maxLength: 1000 },
          locale: { type: "string", maxLength: 20, description: "Defaults to en-US." },
          target_market: { type: "string", maxLength: 120 },
          status: { type: "string", enum: ["active", "retired"] },
          ...provenanceProps,
        },
        required: ["client_id", "record_key", "name"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_ai_tracked_question",
      description: "Record or update a question tracked for a client's AI Visibility. The question wording and locale are its identity: the same question again updates the same record. buyer_question_id is optional (AI Visibility works without the AEO module). Stores a record only; nothing is asked of any AI platform. The result is needs_review.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          prompt_text: { type: "string", minLength: 3, maxLength: 1000, description: "The question as a buyer would ask an AI assistant." },
          record_key: keyProp("tracked question", 3, 200),
          locale: { type: "string", maxLength: 20, description: "Defaults to en-US." },
          target_market: { type: "string", maxLength: 120 },
          prompt_set_id: idProp("Optional prompt set."),
          buyer_question_id: idProp("Optional buyer question this comes from."),
          status: { type: "string", enum: ["active", "paused", "retired"] },
          ...provenanceProps,
        },
        required: ["client_id", "prompt_text"],
        additionalProperties: false,
      },
    },
    {
      name: "record_ai_run",
      description: "Record one check run: its source, how many units it used (queries or prompts) and optionally what it cost with a currency. The same run_key again updates it. A record for later cost-per-client sums; it sets no budget and limits nothing. Does not run anything.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          run_key: keyProp("run", 3, 200),
          source: { type: "string", description: "Who or what ran it, lower case, for example manual-check or a collector name." },
          unit_count: { type: "integer", minimum: 0, maximum: 1000000 },
          unit_type: { type: "string", enum: ["query", "prompt", "token", "page", "other"], default: "query" },
          cost_amount: { type: "number", minimum: 0, description: "Optional. Needs cost_currency." },
          cost_currency: { type: "string", description: "Three-letter code such as USD. Needs cost_amount." },
          run_status: { type: "string", enum: ["recorded", "partial", "failed"] },
          started_at: { type: "string", format: "date-time" },
          finished_at: { type: "string", format: "date-time" },
          notes: { type: "string", maxLength: 2000 },
          service_key: { type: "string", description: "Defaults to ai_visibility." },
        },
        required: ["client_id", "run_key", "source", "unit_count"],
        additionalProperties: false,
      },
    },
    {
      name: "record_ai_observation",
      description: "Record ONE observation: one tracked question asked on one AI platform and model on one date, with the brands the answer named (mentions) and the URLs it cited (citations). The same record_key again returns the stored observation unchanged: an observation is never overwritten, and a new check is a new key. The client's own name, the client's own site and tracked competitors are recognised from names and domains unless you say otherwise. Counts are worked out from the rows you send. A failed or empty response carries no mentions. This stores what you report; it does not ask any platform anything. The result is needs_review.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          record_key: keyProp("observation", 8, 300),
          tracked_question_id: idProp("From get_ai_visibility section questions."),
          ai_platform: { type: "string", description: "A platform key from get_ai_visibility section platforms, for example chatgpt." },
          ai_model: { type: "string", description: "A model key for that platform. Defaults to default." },
          snapshot_date: dateProp("The day the check was made."),
          observed_at: { type: "string", format: "date-time", description: "Defaults to now." },
          response_status: { type: "string", enum: [...RESPONSE_STATUS], default: "ok" },
          ai_response: { type: "string", maxLength: 20000, description: "The answer text or a summary of it." },
          ai_named_brands: { type: "string", maxLength: 2000 },
          client_mention: { type: "boolean", description: "Leave out to work it out from mentions." },
          client_recommended: { type: "boolean", description: "Leave out to work it out from mentions." },
          brand_position: { type: "integer", minimum: 1, maximum: 50, description: "Order in which the client brand first appears among the brands named (1 = first). Not a search ranking." },
          prominence: { type: "string", enum: [...PROMINENCE] },
          sentiment: { type: "string", enum: [...SENTIMENT] },
          retrieved_url: { type: "string" },
          mentions: {
            type: "array", maxItems: 50,
            items: {
              type: "object",
              properties: {
                name: { type: "string", maxLength: 200 }, client_mention: { type: "boolean" }, competitor_id: idProp("A tracked competitor."),
                position: { type: "integer", minimum: 1, maximum: 50 }, is_recommendation: { type: "boolean" },
                sentiment: { type: "string", enum: [...SENTIMENT] }, context: { type: "string", maxLength: 1000 },
              },
              required: ["name"], additionalProperties: false,
            },
          },
          citations: {
            type: "array", maxItems: 100,
            items: {
              type: "object",
              properties: {
                url: { type: "string" }, title: { type: "string", maxLength: 500 }, position: { type: "integer", minimum: 1, maximum: 100 },
                client_citation: { type: "boolean" }, page_id: idProp("The client's own page, when the URL is one."), competitor_id: idProp("A tracked competitor."),
              },
              required: ["url"], additionalProperties: false,
            },
          },
          run_id: idProp("The run this observation belongs to (from record_ai_run)."),
          provider_result_id: { type: "string", maxLength: 200 },
          ...provenanceProps,
        },
        required: ["client_id", "record_key", "tracked_question_id", "ai_platform", "snapshot_date"],
        additionalProperties: false,
      },
    },
    {
      name: "compute_ai_visibility_report",
      description: "Work out one month's AI Visibility report from the recorded observations and store it as a DRAFT (all platforms, or one with ai_platform). The figures are computed, never typed. Running it again for the same month recomputes the same report. A final report is never recomputed. Reviewing or finalizing a report is for a person, in the app.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          reporting_month: dateProp("The first day of the month, for example 2026-11-01."),
          ai_platform: { type: "string", description: "Only this platform. Leave out for all platforms." },
          prompt_set_version: { type: "string", maxLength: 40 },
          measurement_scope: { type: "string", maxLength: 1000 },
          report_url: { type: "string" },
        },
        required: ["client_id", "reporting_month"],
        additionalProperties: false,
      },
    },
  ];

  return {
    schemas,
    handlers: {
      get_ai_visibility: getAiVisibility,
      upsert_ai_prompt_set: upsertPromptSet,
      upsert_ai_tracked_question: upsertTrackedQuestion,
      record_ai_run: recordRun,
      record_ai_observation: recordObservation,
      compute_ai_visibility_report: computeReport,
      set_ai_report_status: setReportStatus,
      upsert_ai_platform: upsertPlatform,
    },
    tools,
  };
};
