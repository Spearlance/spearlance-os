// Fulfillment operations for website monitoring and the automation registry.
//
// Each operation calls one typed database function of migration
// 20261211130000 (or reads through the caller's own row-level access). The
// database checks the caller, the client, the module and the values again;
// nothing here writes a table directly and nothing here is a generic writer.
//
// Nothing in this file runs a check, schedules a routine or activates
// anything. These operations record and read.
//
// Rules the database enforces (repeated here only where it saves a round trip):
//   * A health report or check result is accepted only for a site recorded as
//     an ACTIVE monitored site of the client. Nothing creates or guesses a
//     mapping. An agent can propose a site; only a person can make it active.
//   * A check that was not run has no result. An untrusted collection is
//     stored as unknown and never replaces a tested result.
//   * The registry is documentation. Saving an entry never starts, schedules
//     or pauses the routine it describes. An agent can record an entry only as
//     documented or proposed; only an admin can mark one verified_active.
//
// No operation accepts or returns a password, a key or a token.

import { z } from "https://esm.sh/zod@3.23.8";
import { READ_TOOL, WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

// ---------------------------------------------------------------------------
// Shared pieces (same rules as core.ts)
// ---------------------------------------------------------------------------
const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const httpUrl = z.string().trim().max(2000).regex(/^https?:\/\/[^\s]+$/i, "Use a full http or https URL.");
const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]{2,79}$/, "Use lower-case letters, digits, dash or underscore (3 to 80 characters).");
const key = z.string().trim().min(8).max(200).regex(/^[A-Za-z0-9._:\-]+$/, "Use letters, digits, dot, colon, dash or underscore.");
const text = (max: number) => z.string().trim().min(1).max(max);
// A field that can be cleared: an empty string clears it.
const clearable = (max: number) => z.string().trim().max(max);
const expected = z.string().datetime({ offset: true });
const timestamp = z.string().datetime({ offset: true });
const host = z.string().trim().min(3).max(300);
const textList = (maxItems: number, maxLength: number) => z.array(z.string().trim().min(1).max(maxLength)).max(maxItems);

const VERIFICATION = ["verified", "self_reported", "provider_reported", "inferred", "needs_review", "not_found", "stale"] as const;
const PLATFORMS = ["duda", "astro", "wordpress", "webflow", "shopify", "custom", "other", "unknown"] as const;
const MONITORING_STATES = ["proposed", "active", "paused", "retired"] as const;
const CHECK_STATES = ["pass", "warn", "fail", "unknown"] as const;
const COLLECTION = ["ok", "partial", "untrusted"] as const;
// The checks that do not run daily. The eight daily ones are reported with record_health_check.
const SITE_CHECKS = ["indexability_change", "inventory_change", "broken_links", "tracking", "forms", "performance", "accessibility", "visual_regression"] as const;
const REGISTRY_STATUSES = ["documented", "verified_active", "proposed", "paused", "held", "retired"] as const;
const EXECUTION_PLATFORMS = ["viktor", "supabase_cron", "supabase_edge_function", "claude_scheduler", "github_actions", "vercel_cron", "clickup_automation", "other", "unknown"] as const;
const TRIGGER_TYPES = ["schedule", "webhook", "manual", "event", "condition"] as const;
const APPLIES_TO = ["all_clients", "listed_clients", "single_client", "internal", "unknown"] as const;
const COST_UNITS = ["viktor_credits", "usd", "none", "unknown"] as const;
const MODULES = ["website", "seo", "aeo", "authority", "ai_visibility", "local_seo", "google_ads"] as const;

const smallObject = (maxBytes: number) =>
  z.record(z.unknown()).refine((v) => JSON.stringify(v ?? null).length <= maxBytes, `Must be under ${maxBytes} bytes of JSON.`);

const SITE_COLUMNS =
  "id, client_id, site_url, platform, platform_site_id, alternate_hosts, monitoring_state, state_changed_at, domain_id, notes, data_source, source_url, verification_status, last_verified_at, updated_at";

// ---------------------------------------------------------------------------
// Input schemas
// ---------------------------------------------------------------------------
const schemas = {
  list_monitored_sites: z.object({
    client_id: uuid.optional(),
    monitoring_state: z.enum(MONITORING_STATES).optional(),
    platform: z.enum(PLATFORMS).optional(),
  }).strict(),
  find_monitored_site: z.object({
    platform: z.enum(PLATFORMS).optional(),
    platform_site_id: text(200).optional(),
    host: host.optional(),
  }).strict()
    .refine((i) => (i.platform_site_id !== undefined) !== (i.host !== undefined), "Give either platform with platform_site_id, or host. Not both, not neither.")
    .refine((i) => i.platform_site_id === undefined || i.platform !== undefined, "A platform site id needs its platform."),
  save_monitored_site: z.object({
    client_id: uuid,
    site_url: httpUrl.optional(),
    site_id: uuid.optional(),
    platform: z.enum(PLATFORMS).optional(),
    platform_site_id: clearable(200).optional(),
    alternate_hosts: z.array(host).max(10).optional(),
    monitoring_state: z.enum(MONITORING_STATES).optional(),
    notes: clearable(2000).optional(),
    data_source: z.string().trim().min(1).max(120).optional(),
    source_url: httpUrl.optional(),
    verification_status: z.enum(VERIFICATION).optional(),
    expected_updated_at: expected.optional(),
  }).strict().refine((i) => i.site_url !== undefined || i.site_id !== undefined, "Give site_url (to add or find a site) or site_id (to edit one)."),
  get_health_reports: z.object({
    client_id: uuid,
    site_url: httpUrl,
    check_date: isoDate,
    // Only the report sent under this submission id.
    submission_id: key.optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }).strict(),
  list_check_types: z.object({}).strict(),
  record_site_check: z.object({
    client_id: uuid,
    site_url: httpUrl,
    check_key: z.enum(SITE_CHECKS),
    check_date: isoDate,
    collector: slug,
    state: z.enum(CHECK_STATES),
    summary: z.string().trim().max(1000).optional(),
    evidence: smallObject(6_000).optional(),
    items_checked: z.number().int().min(0).max(10_000_000).optional(),
    items_failed: z.number().int().min(0).max(10_000_000).optional(),
    submission_id: key.optional(),
    observed_at: timestamp.optional(),
    collection: z.object({
      status: z.enum(COLLECTION),
      reason: z.string().trim().min(3).max(500).optional(),
    }).strict().refine((c) => c.status === "ok" || !!c.reason, "A partial or untrusted collection needs a reason.").optional(),
  }).strict(),
  save_routine: z.object({
    routine_key: slug,
    client_id: uuid.optional(),
    name: text(200).optional(),
    purpose: clearable(2000).optional(),
    description: clearable(2000).optional(),
    module_key: z.enum(MODULES).optional(),
    cross_module: z.boolean().optional(),
    execution_platform: z.enum(EXECUTION_PLATFORMS).optional(),
    code_location: clearable(500).optional(),
    trigger_type: z.enum(TRIGGER_TYPES).optional(),
    schedule_text: clearable(200).optional(),
    schedule_cron: clearable(120).optional(),
    schedule_timezone: clearable(64).optional(),
    applies_to: z.enum(APPLIES_TO).optional(),
    client_ids: z.array(uuid).max(500).optional(),
    data_sources: textList(30, 200).optional(),
    destination_tables: textList(30, 200).optional(),
    auth_requirements: clearable(2000).optional(),
    estimated_cost_note: clearable(1000).optional(),
    estimated_monthly_cost: z.number().min(0).max(1_000_000_000).optional(),
    cost_unit: z.enum(COST_UNITS).optional(),
    failure_behavior: clearable(2000).optional(),
    dependencies: textList(30, 200).optional(),
    uses_llm: z.boolean().optional(),
    registry_status: z.enum(REGISTRY_STATUSES).optional(),
    reported_running: z.boolean().optional(),
    source_of_record: clearable(300).optional(),
    notes: clearable(2000).optional(),
    expected_updated_at: expected.optional(),
  }).strict().refine((i) => !(i.module_key !== undefined && i.cross_module), "Give module_key or cross_module, not both."),
  get_routine_history: z.object({
    routine_key: slug,
    client_id: uuid.optional(),
    limit: z.number().int().min(1).max(200).optional(),
    before: timestamp.optional(),
  }).strict(),
};

type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;
type Row = Record<string, unknown>;
type Query = { data: Row[] | null; error: unknown };

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------
const clientIdProp = { type: "string", format: "uuid", description: "The client's id." };
const idProp = (description: string) => ({ type: "string", format: "uuid", description });
const expectedProp = {
  type: "string",
  format: "date-time",
  description: "The updated_at value you loaded. The save is refused with CONFLICT if the record changed since.",
};
const collectionProp = {
  type: "object",
  additionalProperties: false,
  required: ["status"],
  description: "How trustworthy this collection was. Leave out for a normal run.",
  properties: {
    status: { type: "string", enum: [...COLLECTION], description: "ok; partial; untrusted (do not believe this run: it is stored as unknown and replaces nothing)." },
    reason: { type: "string", maxLength: 500, description: "Required for partial and untrusted." },
  },
};
const stringList = (maxItems: number, description: string) => ({ type: "array", maxItems, items: { type: "string", maxLength: 200 }, description });

const tools: OpsTool[] = [
  {
    name: "list_monitored_sites",
    description: "The websites recorded for monitoring, for one client or for every client you can work on: canonical address, platform, platform site id, alternate hosts and state. Only an active site accepts health reports. Read-only. Being listed does not start any monitoring.",
    annotations: READ_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: idProp("Only this client's sites. Leave out for every client you can work on."),
        monitoring_state: { type: "string", enum: [...MONITORING_STATES] },
        platform: { type: "string", enum: [...PLATFORMS] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "find_monitored_site",
    description: "Find which client a website belongs to, by its platform site id (for example a Duda site id) or by a host name. Returns only sites of clients you can work on; a site of any other client is simply not in the answer. No match means not mapped or not yours to see: report it as unmatched and do not guess a client. Read-only; it never creates a mapping.",
    annotations: READ_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        platform: { type: "string", enum: [...PLATFORMS], description: "Required with platform_site_id." },
        platform_site_id: { type: "string", maxLength: 200, description: "The site's id at the platform." },
        host: { type: "string", description: "A host name such as www.example.com. The apex/www twin and recorded alternate hosts match too." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "save_monitored_site",
    description: "Record which website belongs to a client, or correct that record: canonical address, platform, platform site id and the other hosts that are the same site. An agent assigned to the client can PROPOSE a site and correct a site that is still proposed; only a person can make a site active, paused or retired, or change one that is. One website is one monitored site: its apex/www twin and alternate hosts cannot be recorded as a second site. This starts no monitoring.",
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        site_url: { type: "string", description: "Canonical site root, for example https://www.example.com/. Identifies the site when site_id is left out." },
        site_id: idProp("The monitored site to edit. Leave out to add or find one by site_url."),
        platform: { type: "string", enum: [...PLATFORMS] },
        platform_site_id: { type: "string", maxLength: 200, description: "The site's id at the platform (an id, never a credential). Empty string clears it." },
        alternate_hosts: { type: "array", maxItems: 10, items: { type: "string" }, description: "Other hosts that are legitimately this site (a second domain, a known redirect). Replaces the list. The apex/www twin always counts and need not be listed." },
        monitoring_state: { type: "string", enum: [...MONITORING_STATES], description: "People only, except 'proposed'." },
        notes: { type: "string", maxLength: 2000, description: "Empty string clears it." },
        data_source: { type: "string", maxLength: 120, description: "Where this mapping came from." },
        source_url: { type: "string", description: "Evidence address (http or https)." },
        verification_status: { type: "string", enum: [...VERIFICATION], description: "An agent cannot use 'verified'." },
        expected_updated_at: expectedProp,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_health_reports",
    description: "The health reports received for one website on one day, newest first, including reports that were not applied (an untrusted collection, or a late delivery of an older report) and an earlier failure on a day that later recovered. Give submission_id to read back exactly the report you sent. Read-only. Needs an active Website module.",
    annotations: READ_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        site_url: { type: "string", description: "Site root, for example https://www.example.com/." },
        check_date: { type: "string", format: "date" },
        submission_id: { type: "string", minLength: 8, maxLength: 200, description: "Only the report sent under this submission id." },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 50. total in the answer says how many there are." },
      },
      required: ["client_id", "site_url", "check_date"],
      additionalProperties: false,
    },
  },
  {
    name: "list_check_types",
    description: "The catalogue of website checks: what each verifies, how often it should run and why, how it is collected, its relative cost, which operation records it, and whether any existing routine measures it today. Read-only. The catalogue schedules nothing.",
    annotations: READ_TOOL,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "record_site_check",
    description: "Report the result of ONE check that does not run daily (broken links, inventory changes, indexability changes, tracking, forms, performance, accessibility, visual regression) for ONE website on ONE day. The site must be an active monitored site of the client. Send submission_id so a retry is not counted twice. A check you did not run must not be reported at all; an untrusted collection is stored as unknown and replaces nothing. The eight daily checks are refused here: use record_health_check. This does not run a check and does not alert anyone.",
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        site_url: { type: "string", description: "Site root, for example https://www.example.com/." },
        check_key: { type: "string", enum: [...SITE_CHECKS] },
        check_date: { type: "string", format: "date", description: "The day measured, within the last 35 days." },
        collector: { type: "string", description: "The routine_key of the routine reporting, from list_routines." },
        state: { type: "string", enum: [...CHECK_STATES] },
        summary: { type: "string", maxLength: 1000, description: "One or two sentences a person can read." },
        evidence: { type: "object", description: "Small structured evidence (under 6 KB): for example the failing URLs. No page bodies, no personal data, no credentials." },
        items_checked: { type: "integer", minimum: 0 },
        items_failed: { type: "integer", minimum: 0 },
        submission_id: { type: "string", minLength: 8, maxLength: 200, description: "Idempotency key (letters, digits, . : - _)." },
        observed_at: { type: "string", format: "date-time" },
        collection: collectionProp,
      },
      required: ["client_id", "site_url", "check_key", "check_date", "collector", "state"],
      additionalProperties: false,
    },
  },
  {
    name: "save_routine",
    description: "Write down a fulfillment automation in the registry, or correct its entry: purpose, module, platform, code location, trigger and schedule, clients, sources, destinations, access needs (in words, never a credential), cost, failure behaviour and dependencies. This is documentation ONLY: it never starts, schedules, pauses or approves the routine. An agent can record a new entry as documented or proposed and correct documented or proposed entries; it cannot change an entry's status or say a routine is running. Only an admin can mark an entry verified_active.",
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        routine_key: { type: "string", description: "Stable key, lower-case with dashes, for example seo-watch-weekly." },
        client_id: idProp("Only for a routine that exists for one client. Leave out for a routine that serves several."),
        name: { type: "string", maxLength: 200, description: "Required for a new entry." },
        purpose: { type: "string", maxLength: 2000 },
        description: { type: "string", maxLength: 2000 },
        module_key: { type: "string", enum: [...MODULES] },
        cross_module: { type: "boolean", description: "True clears the module: the routine serves several modules." },
        execution_platform: { type: "string", enum: [...EXECUTION_PLATFORMS] },
        code_location: { type: "string", maxLength: 500, description: "Script path, function name or repository location." },
        trigger_type: { type: "string", enum: [...TRIGGER_TYPES] },
        schedule_text: { type: "string", maxLength: 200, description: "The schedule in words, with its time zone." },
        schedule_cron: { type: "string", maxLength: 120 },
        schedule_timezone: { type: "string", maxLength: 64, description: "IANA name, for example America/New_York." },
        applies_to: { type: "string", enum: [...APPLIES_TO] },
        client_ids: { type: "array", maxItems: 500, items: { type: "string", format: "uuid" }, description: "For listed_clients. Replaces the list among clients you can work on." },
        data_sources: stringList(30, "Where it reads from. Replaces the list."),
        destination_tables: stringList(30, "Where it writes. Replaces the list."),
        auth_requirements: { type: "string", maxLength: 2000, description: "The access it needs, in words. Never a credential, token or key." },
        estimated_cost_note: { type: "string", maxLength: 1000 },
        estimated_monthly_cost: { type: "number", minimum: 0 },
        cost_unit: { type: "string", enum: [...COST_UNITS] },
        failure_behavior: { type: "string", maxLength: 2000, description: "What it does when something fails, and how it retries." },
        dependencies: stringList(30, "Routine keys or other things it depends on. Replaces the list."),
        uses_llm: { type: "boolean" },
        registry_status: { type: "string", enum: [...REGISTRY_STATUSES], description: "Agents: documented or proposed, new entries only. verified_active: admins only." },
        reported_running: { type: "boolean", description: "People only. For a documented entry: does its source say it is running?" },
        source_of_record: { type: "string", maxLength: 300, description: "Where this description came from, for example an inventory and its date." },
        notes: { type: "string", maxLength: 2000 },
        expected_updated_at: expectedProp,
      },
      required: ["routine_key"],
      additionalProperties: false,
    },
  },
  {
    name: "get_routine_history",
    description: "One registry entry with its reported runs, newest first: status, whether the routine itself worked (collection_ok), items processed, failed and skipped (deliberately out of scope), cost and the evidence address, plus 30-day totals, the last run and the last successful run. Read-only.",
    annotations: READ_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        routine_key: { type: "string" },
        client_id: idProp("Only for a routine registered for one client."),
        limit: { type: "integer", minimum: 1, maximum: 200 },
        before: { type: "string", format: "date-time", description: "Only runs that finished before this time (for paging back)." },
      },
      required: ["routine_key"],
      additionalProperties: false,
    },
  },
];

// The site root in the stored form, for example https://example.com/.
function siteRoot(h: OpsHelpers, url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return h.fail("INVALID_INPUT", "The site must be a full http or https URL.");
  }
  if (u.pathname !== "/" || u.search || u.username || u.password) {
    return h.fail("INVALID_INPUT", "The site must be a site root such as https://example.com/.");
  }
  return `${u.protocol}//${u.host.toLowerCase()}/`;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------
export const monitoringOps: OpsFactory = (h: OpsHelpers) => {
  const handlers = {
    async list_monitored_sites(caller: OpsCaller, i: In<"list_monitored_sites">) {
      if (i.client_id) await h.requireModule(caller, i.client_id, "website");
      // Row-level access returns only sites of clients the caller can work on
      // with an active Website module.
      let q = caller.db.from("monitored_sites").select(SITE_COLUMNS).order("client_id").order("site_url").limit(2000);
      if (i.client_id) q = q.eq("client_id", i.client_id);
      if (i.monitoring_state) q = q.eq("monitoring_state", i.monitoring_state);
      if (i.platform) q = q.eq("platform", i.platform);
      const { data, error } = (await q) as Query;
      if (error) throw h.upstream("monitored_sites", error);
      return {
        sites: (data ?? []).map((s) => ({ ...s, accepts_reports: s.monitoring_state === "active" })),
        note: "Only an active site accepts health reports. Being listed does not start any monitoring.",
      };
    },

    async find_monitored_site(caller: OpsCaller, i: In<"find_monitored_site">) {
      return h.call(caller, "fulfillment_find_monitored_site", {
        _platform: i.platform ?? null,
        _platform_site_id: i.platform_site_id ?? null,
        _host: i.host ?? null,
      });
    },

    async save_monitored_site(caller: OpsCaller, i: In<"save_monitored_site">) {
      await h.assertClientAccess(caller, i.client_id);
      if (caller.role === "agent") {
        if (i.verification_status === "verified") h.fail("FORBIDDEN", "An agent cannot mark a record verified. A person confirms it.");
        if (i.monitoring_state !== undefined && i.monitoring_state !== "proposed") {
          h.fail("FORBIDDEN", "Only a person on the Spearlance team can make a monitored site active, paused or retired. An agent can propose one.");
        }
      }
      return await h.call(caller, "fulfillment_save_monitored_site", {
        _client_id: i.client_id,
        _site_url: i.site_url === undefined ? null : siteRoot(h, i.site_url),
        _site_id: i.site_id ?? null,
        _platform: i.platform ?? null,
        _platform_site_id: i.platform_site_id ?? null,
        _alternate_hosts: i.alternate_hosts ?? null,
        _monitoring_state: i.monitoring_state ?? null,
        _notes: i.notes ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async get_health_reports(caller: OpsCaller, i: In<"get_health_reports">) {
      return h.call(caller, "fulfillment_health_reports", {
        _client_id: i.client_id,
        _site_url: siteRoot(h, i.site_url),
        _check_date: i.check_date,
        _limit: i.limit ?? 50,
        _submission_id: i.submission_id ?? null,
      });
    },

    async list_check_types(caller: OpsCaller, _i: In<"list_check_types">) {
      const { data, error } = (await caller.db.from("website_check_types")
        .select("key, label, category, verifies, default_frequency, also_on_publish, method, cost_tier, rationale, platform_notes, recorded_via, implemented_by, status")
        .order("sort_order")) as Query;
      if (error) throw h.upstream("website_check_types", error);
      return {
        check_types: data ?? [],
        status_meanings: {
          collected: "An existing routine measures it and reports it here.",
          available_not_connected: "An existing routine measures it but does not report it here yet.",
          planned: "Nothing measures it yet.",
        },
        note: "The catalogue schedules nothing. A check with no result for a site has not been tested.",
      };
    },

    async record_site_check(caller: OpsCaller, i: In<"record_site_check">) {
      return h.call(caller, "fulfillment_record_site_check", {
        _client_id: i.client_id,
        _site_url: siteRoot(h, i.site_url),
        _check_key: i.check_key,
        _check_date: i.check_date,
        _collector: i.collector,
        _state: i.state,
        _summary: i.summary ?? null,
        _evidence: i.evidence ?? {},
        _items_checked: i.items_checked ?? null,
        _items_failed: i.items_failed ?? null,
        _submission_id: i.submission_id ?? null,
        _collection_status: i.collection?.status ?? "ok",
        _collection_reason: i.collection?.reason ?? null,
        _observed_at: i.observed_at ?? null,
      });
    },

    async save_routine(caller: OpsCaller, i: In<"save_routine">) {
      if (caller.role === "agent") {
        if (i.registry_status !== undefined && i.registry_status !== "documented" && i.registry_status !== "proposed") {
          h.fail("FORBIDDEN", "An agent can record a routine only as documented or proposed.");
        }
        if (i.reported_running !== undefined) h.fail("FORBIDDEN", "Only a person on the Spearlance team can record whether a routine is running.");
      } else if (caller.role !== "admin" && i.registry_status === "verified_active") {
        h.fail("FORBIDDEN", "Only an admin can mark a routine verified active.");
      }
      return h.call(caller, "fulfillment_save_routine", {
        _routine_key: i.routine_key,
        _client_id: i.client_id ?? null,
        _name: i.name ?? null,
        _purpose: i.purpose ?? null,
        _description: i.description ?? null,
        _module_key: i.module_key ?? null,
        _clear_module: i.cross_module ?? false,
        _execution_platform: i.execution_platform ?? null,
        _code_location: i.code_location ?? null,
        _trigger_type: i.trigger_type ?? null,
        _schedule_text: i.schedule_text ?? null,
        _schedule_cron: i.schedule_cron ?? null,
        _schedule_timezone: i.schedule_timezone ?? null,
        _applies_to: i.applies_to ?? null,
        _client_ids: i.client_ids ?? null,
        _data_sources: i.data_sources ?? null,
        _destination_tables: i.destination_tables ?? null,
        _auth_requirements: i.auth_requirements ?? null,
        _estimated_cost_note: i.estimated_cost_note ?? null,
        _estimated_monthly_cost: i.estimated_monthly_cost ?? null,
        _cost_unit: i.cost_unit ?? null,
        _failure_behavior: i.failure_behavior ?? null,
        _dependencies: i.dependencies ?? null,
        _uses_llm: i.uses_llm ?? null,
        _registry_status: i.registry_status ?? null,
        _reported_running: i.reported_running ?? null,
        _source_of_record: i.source_of_record ?? null,
        _notes: i.notes ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async get_routine_history(caller: OpsCaller, i: In<"get_routine_history">) {
      return h.call(caller, "fulfillment_routine_history", {
        _routine_key: i.routine_key,
        _client_id: i.client_id ?? null,
        _limit: i.limit ?? 50,
        _before: i.before ?? null,
      });
    },
  };

  return { schemas, handlers, tools };
};
