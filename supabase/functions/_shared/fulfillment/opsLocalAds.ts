// Fulfillment operations for Local SEO (module key local_seo) and Google Ads
// (module key google_ads).
//
// Every operation but one either reads what is stored, or records what a
// collector or a person supplies, through the typed database functions of
// migration 20261211120000. The exception is collect_local_rank_run: it runs
// paid Google Maps searches through DataForSEO (localRankGrid.ts) and records
// the result. A post is never published from here, a listing is never edited
// and a campaign is never changed. "published" (post) and "applied" (ads
// change) are records that a person did the thing somewhere else.
//
// People-only operations (not offered as agent tools, and refused for agent
// accounts here and again in the database):
//   decide_ads_change, record_ads_change_applied,
//   collect_local_rank_run (it spends money; refused here only),
//   set_gbp_post_state with approved / rejected / published.

import { z } from "https://esm.sh/zod@3.23.8";
import { READ_TOOL, WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";
import {
  COLLECTOR,
  DAILY_POINT_LIMIT,
  GRID_SIZES,
  gridKey,
  gridSpots,
  locateBusiness,
  measureGrid,
  normalizeKeyword,
  positionOf,
  RankProviderError,
  type Business,
} from "./localRankGrid.ts";

// ---------------------------------------------------------------------------
// Shared pieces (same rules as core.ts)
// ---------------------------------------------------------------------------
const uuid = z.string().uuid();
const limit = z.number().int().min(1).max(200).default(50);
const cursor = z.string().max(64).optional();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const monthStart = z.string().regex(/^\d{4}-\d{2}-01$/, "Use the first day of the month, for example 2026-11-01.");
const httpUrl = z.string().trim().max(2000).regex(/^https?:\/\/[^\s]+$/i, "Use a full http or https URL.");
const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]{2,79}$/, "Use lower-case letters, digits, dash or underscore (3 to 80 characters).");
const key = z.string().trim().min(8).max(200).regex(/^[A-Za-z0-9._:\-]+$/, "Use letters, digits, dot, colon, dash or underscore.");
const text = (max: number) => z.string().trim().min(1).max(max);
const count = z.number().int().min(0).max(2_000_000_000);

const VERIFICATION = ["verified", "self_reported", "provider_reported", "inferred", "needs_review", "not_found", "stale"] as const;
const provenance = {
  data_source: z.string().trim().min(1).max(120).optional(),
  source_url: httpUrl.optional(),
  verification_status: z.enum(VERIFICATION).optional(),
};

const LOCAL_SECTIONS = ["summary", "profiles", "posts", "rank_runs", "metrics"] as const;
const GBP_STATUS = ["verified", "unverified", "suspended", "needs_access", "unknown"] as const;
const POST_STATES = ["draft", "ready_for_review", "approved", "published", "rejected"] as const;
// What an agent account may ask for. Approving, rejecting and recording a
// post as published are for people.
const POST_STATES_AGENT = ["draft", "ready_for_review"] as const;
const POST_TYPES = ["update", "offer", "event"] as const;
const CTA_TYPES = ["book", "order", "shop", "learn_more", "sign_up", "call"] as const;

const ADS_SECTIONS = ["summary", "accounts", "campaigns", "metrics", "change_proposals"] as const;
const ACCESS_STATES = ["not_requested", "requested", "read_only", "managed", "unknown"] as const;
const CAMPAIGN_TYPES = ["search", "performance_max", "display", "shopping", "video", "demand_gen", "other"] as const;
const CAMPAIGN_STATUS = ["enabled", "paused", "removed", "unknown"] as const;
const CHANGE_TYPES = ["budget", "bidding", "status", "keyword", "negative_keyword", "creative", "targeting", "landing_page", "experiment", "other"] as const;
const CHANGE_STATES = ["proposed", "approved", "rejected", "applied", "cancelled"] as const;

const MAX_GRID_SIDE = 15;
const MAX_POINTS = 225;
const MAX_METRIC_ROWS = 200;
const MAX_CHANGE_JSON = 3500;

const currency = z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as USD.");
const customerId = z.string().trim().regex(/^\d{3}-?\d{3}-?\d{4}$/, "A Google Ads customer id is ten digits, for example 123-456-7890.");

// Observed hours, same shape as client_locations.hours. Size-limited.
const hours = z.record(
  z.string().regex(/^(mon|tue|wed|thu|fri|sat|sun|note)$/),
  z.union([
    z.array(z.object({ open: z.string().regex(/^\d{2}:\d{2}$/), close: z.string().regex(/^\d{2}:\d{2}$/) }).strict()).max(4),
    z.string().max(300),
  ]),
).refine((v) => JSON.stringify(v).length <= 3000, "Hours must be under 3,000 characters of JSON.");

// One side of a proposed change: a flat object of plain values, size-limited,
// so a proposal reads as "this setting, from this, to that" and cannot carry
// bulk data or nested payloads.
const changeValue = z.union([
  z.string().max(1000),
  z.number().finite(),
  z.boolean(),
  z.null(),
  z.array(z.union([z.string().max(200), z.number().finite()])).max(50),
]);
const changeSide = z.record(z.string().regex(/^[a-z][a-z0-9_]{0,59}$/, "Use lower-case field names such as daily_budget."), changeValue)
  .refine((v) => Object.keys(v).length <= 30, "At most 30 fields.")
  .refine((v) => JSON.stringify(v).length <= MAX_CHANGE_JSON, `Must be under ${MAX_CHANGE_JSON} characters of JSON.`);

const gridPoint = z.object({
  row: z.number().int().min(0).max(MAX_GRID_SIDE - 1),
  col: z.number().int().min(0).max(MAX_GRID_SIDE - 1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  // null or left out = the business was not found at this point.
  rank: z.number().int().min(1).max(100).nullable().optional(),
}).strict();

const metricRow = z.object({
  campaign_id: uuid,
  impressions: z.number().int().min(0).max(1e12),
  clicks: z.number().int().min(0).max(1e12),
  cost: z.number().min(0).max(1e10),
  conversions: z.number().min(0).max(1e10).optional(),
  conversion_value: z.number().min(0).max(1e10).optional(),
}).strict();

// ---------------------------------------------------------------------------
// Input schemas (strict: unknown fields are refused)
// ---------------------------------------------------------------------------
const schemas = {
  get_local_seo: z.object({
    client_id: uuid,
    section: z.enum(LOCAL_SECTIONS).default("summary"),
    gbp_profile_id: uuid.optional(),
    state: z.enum(POST_STATES).optional(),
    keyword_id: uuid.optional(),
    run_id: uuid.optional(),
    include_points: z.boolean().default(false),
    from: isoDate.optional(),
    to: isoDate.optional(),
    limit,
    cursor,
  }).strict(),
  upsert_gbp_profile: z.object({
    client_id: uuid,
    record_key: key,
    business_name: text(200),
    address_line1: text(200).optional(),
    address_line2: text(200).optional(),
    city: text(120).optional(),
    region: text(120).optional(),
    postal_code: text(20).optional(),
    country: z.string().regex(/^[A-Z]{2}$/, "Use a two-letter country code such as US.").optional(),
    phone: text(40).optional(),
    website_url: httpUrl.optional(),
    gbp_primary_category: text(120).optional(),
    gbp_additional_categories: z.array(text(120)).max(9).optional(),
    hours_observed: hours.optional(),
    google_place_id: text(300).optional(),
    location_resource_id: text(300).optional(),
    profile_url: httpUrl.optional(),
    gbp_management_status: z.enum(GBP_STATUS).optional(),
    maps_listing_id: uuid.optional(),
    client_location_id: uuid.optional(),
    management_account_id: uuid.optional(),
    service_area_ids: z.array(uuid).max(50).optional(),
    page_ids: z.array(uuid).max(20).optional(),
    ...provenance,
  }).strict(),
  upsert_gbp_post: z.object({
    client_id: uuid,
    gbp_profile_id: uuid,
    record_key: key,
    gbp_post_content: text(1500),
    post_type: z.enum(POST_TYPES).optional(),
    cta_type: z.enum(CTA_TYPES).optional(),
    cta_url: httpUrl.optional(),
    landing_page_id: uuid.optional(),
    evidence_notes: text(2000).optional(),
    data_source: provenance.data_source,
    source_url: provenance.source_url,
  }).strict(),
  set_gbp_post_state: z.object({
    client_id: uuid,
    post_id: uuid,
    state: z.enum(POST_STATES),
    note: text(2000).optional(),
    published_url: httpUrl.optional(),
    published_date: isoDate.optional(),
    gbp_post_id: text(300).optional(),
  }).strict()
    .refine((v) => v.state !== "published" || !!v.published_url, { message: "Recording a post as published needs published_url.", path: ["published_url"] })
    .refine((v) => v.state === "published" || (!v.published_url && !v.published_date && !v.gbp_post_id), {
      message: "published_url, published_date and gbp_post_id are only for state published.",
      path: ["state"],
    }),
  record_local_rank_run: z.object({
    client_id: uuid,
    keyword_id: uuid.optional(),
    keyword: text(300).optional(),
    snapshot_date: isoDate,
    grid_rows: z.number().int().min(1).max(MAX_GRID_SIDE),
    grid_cols: z.number().int().min(1).max(MAX_GRID_SIDE),
    grid_spacing_m: z.number().int().min(1).max(200_000).optional(),
    grid_key: z.string().regex(/^[A-Za-z0-9._:@,/+-]{1,120}$/, "Use letters, digits and . _ : @ , / + - (at most 120 characters).").optional(),
    center_lat: z.number().min(-90).max(90),
    center_lng: z.number().min(-180).max(180),
    collector: slug,
    gbp_profile_id: uuid.optional(),
    geo_grid_run_id: text(200).optional(),
    report_url: httpUrl.optional(),
    points: z.array(gridPoint).min(1).max(MAX_POINTS),
    ...provenance,
  }).strict()
    .refine((v) => !!v.keyword_id || !!v.keyword, { message: "Give keyword_id or keyword.", path: ["keyword"] })
    .refine((v) => v.points.length <= v.grid_rows * v.grid_cols, { message: "More points than the grid has positions.", path: ["points"] })
    .refine((v) => v.points.every((p) => p.row < v.grid_rows && p.col < v.grid_cols), { message: "A point is outside the grid.", path: ["points"] })
    .refine((v) => new Set(v.points.map((p) => `${p.row},${p.col}`)).size === v.points.length, {
      message: "Two points share the same row and column.",
      path: ["points"],
    }),
  collect_local_rank_run: z.object({
    client_id: uuid,
    // Who to look for: a Business Profile record, or a location on the client account.
    gbp_profile_id: uuid.optional(),
    client_location_id: uuid.optional(),
    keyword: text(300),
    grid_size: z.number().int().refine((n) => (GRID_SIZES as readonly number[]).includes(n), `Use a grid size of ${GRID_SIZES.join(", ")}.`),
    grid_spacing_m: z.number().int().min(100).max(20_000),
    center_lat: z.number().min(-85).max(85).optional(),
    center_lng: z.number().min(-180).max(180).optional(),
  }).strict()
    .refine((v) => (v.center_lat === undefined) === (v.center_lng === undefined), {
      message: "Give both center_lat and center_lng, or neither.",
      path: ["center_lat"],
    })
    .refine((v) => (v.gbp_profile_id === undefined) !== (v.client_location_id === undefined), {
      message: "Give gbp_profile_id or client_location_id, not both.",
      path: ["gbp_profile_id"],
    }),
  record_gbp_metrics: z.object({
    client_id: uuid,
    gbp_profile_id: uuid,
    reporting_month: monthStart,
    gbp_calls: count.optional(),
    gbp_direction_requests: count.optional(),
    gbp_website_clicks: count.optional(),
    gbp_profile_views: count.optional(),
    gbp_searches: count.optional(),
    review_count: count.optional(),
    average_rating: z.number().min(0).max(5).optional(),
    report_url: httpUrl.optional(),
    ...provenance,
  }).strict()
    .refine(
      (v) =>
        [v.gbp_calls, v.gbp_direction_requests, v.gbp_website_clicks, v.gbp_profile_views, v.gbp_searches, v.review_count, v.average_rating]
          .some((x) => x !== undefined),
      { message: "Send at least one figure.", path: ["gbp_calls"] },
    ),
  get_google_ads: z.object({
    client_id: uuid,
    section: z.enum(ADS_SECTIONS).default("summary"),
    account_id: uuid.optional(),
    campaign_id: uuid.optional(),
    campaign_status: z.enum(CAMPAIGN_STATUS).optional(),
    state: z.enum(CHANGE_STATES).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    limit,
    cursor,
  }).strict(),
  upsert_ads_account: z.object({
    client_id: uuid,
    customer_id: customerId,
    account_name: text(200),
    access_state: z.enum(ACCESS_STATES).optional(),
    currency_code: currency.optional(),
    time_zone: z.string().trim().regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/, "Use a time zone name such as America/New_York.").max(64).optional(),
    manager_customer_id: customerId.optional(),
    tool_id: uuid.optional(),
    notes: text(2000).optional(),
    ...provenance,
  }).strict(),
  upsert_ads_campaign: z.object({
    client_id: uuid,
    account_id: uuid,
    google_ads_campaign_id: z.string().regex(/^\d{1,20}$/, "The campaign id from Google Ads, digits only, as text."),
    campaign_name: text(300),
    google_ads_campaign_type: z.enum(CAMPAIGN_TYPES).optional(),
    google_ads_campaign_status: z.enum(CAMPAIGN_STATUS).optional(),
    campaign_daily_budget: z.number().min(0).max(1e9).optional(),
    budget_currency: currency.optional(),
    campaign_bid_strategy: text(120).optional(),
    start_date: isoDate.optional(),
    end_date: isoDate.optional(),
    landing_page_ids: z.array(uuid).max(50).optional(),
    ...provenance,
  }).strict(),
  record_ads_metrics: z.object({
    client_id: uuid,
    account_id: uuid,
    snapshot_date: isoDate,
    collector: slug,
    currency: currency.optional(),
    report_url: httpUrl.optional(),
    rows: z.array(metricRow).min(1).max(MAX_METRIC_ROWS),
    ...provenance,
  }).strict()
    .refine((v) => new Set(v.rows.map((r) => r.campaign_id.toLowerCase())).size === v.rows.length, {
      message: "A campaign appears twice in the rows.",
      path: ["rows"],
    }),
  propose_ads_change: z.object({
    client_id: uuid,
    account_id: uuid,
    record_key: key,
    ads_change_type: z.enum(CHANGE_TYPES),
    title: z.string().trim().min(3).max(200),
    rationale: z.string().trim().min(10).max(4000),
    before: changeSide.optional(),
    after: changeSide.refine((v) => Object.keys(v).length > 0, "Say what the setting should become."),
    campaign_ids: z.array(uuid).max(20).optional(),
    affects_spend: z.boolean().optional(),
    data_source: provenance.data_source,
    source_url: provenance.source_url,
  }).strict(),
  cancel_ads_change: z.object({
    client_id: uuid,
    proposal_id: uuid,
    note: text(2000).optional(),
  }).strict(),
  decide_ads_change: z.object({
    client_id: uuid,
    proposal_id: uuid,
    approve: z.boolean(),
    note: text(2000).optional(),
    confirm_spend: z.boolean().default(false),
  }).strict(),
  record_ads_change_applied: z.object({
    client_id: uuid,
    proposal_id: uuid,
    completion_date: isoDate,
    evidence_notes: z.string().trim().min(10).max(4000),
    evidence_url: httpUrl.optional(),
  }).strict(),
};

type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;
type Row = Record<string, unknown>;
type Query = { data: Row[] | null; error: unknown };
type Counted = { count: number | null; error: unknown };

// ---------------------------------------------------------------------------
// Columns an operation returns. Listed one by one: a new column is never
// returned by accident.
// ---------------------------------------------------------------------------
const PROFILE_COLUMNS =
  "id, record_key, business_name, address_line1, address_line2, city, region, postal_code, country, phone, website_url, gbp_primary_category, gbp_additional_categories, hours_observed, google_place_id, location_resource_id, profile_url, gbp_management_status, maps_listing_id, client_location_id, management_account_id, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at";
const POST_COLUMNS =
  "id, gbp_profile_id, record_key, post_type, gbp_post_content, cta_type, cta_url, landing_page_id, state, submitted_by, submitted_at, decided_by, decided_at, decision_note, gbp_post_id, published_url, published_date, published_recorded_by, published_recorded_at, evidence_notes, data_source, source_url, created_by, created_at, updated_at";
const RUN_COLUMNS =
  "id, keyword, keyword_id, gbp_profile_id, snapshot_date, grid_key, grid_rows, grid_cols, grid_spacing_m, center_lat, center_lng, geo_grid_run_id, collector, points_recorded, points_found, average_position, best_position, report_url, data_source, source_url, last_verified_at, verification_status, updated_at";
const POINT_COLUMNS = "row_index, col_index, lat, lng, maps_position";
const METRIC_REPORT_COLUMNS =
  "id, gbp_profile_id, reporting_month, gbp_calls, gbp_direction_requests, gbp_website_clicks, gbp_profile_views, gbp_searches, review_count, average_rating, report_url, data_source, source_url, last_verified_at, verification_status, updated_at";
const ACCOUNT_COLUMNS =
  "id, customer_id, manager_customer_id, account_name, currency_code, time_zone, access_state, tool_id, notes, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at";
const CAMPAIGN_COLUMNS =
  "id, account_id, google_ads_campaign_id, campaign_name, google_ads_campaign_type, google_ads_campaign_status, campaign_daily_budget, budget_currency, campaign_bid_strategy, start_date, end_date, data_source, source_url, first_discovered_on, last_verified_at, verification_status, updated_at";
const SNAPSHOT_COLUMNS =
  "id, account_id, campaign_id, snapshot_date, ads_impressions, ads_clicks, ads_spend, ads_reporting_currency, ads_conversions, ads_conversion_value, collector, reports, report_url, data_source, verification_status, updated_at";
const PROPOSAL_COLUMNS =
  "id, account_id, record_key, ads_change_type, title, rationale, ads_change_before, ads_change_after, requires_spend_approval, state, proposed_by, proposed_by_kind, decided_by, decided_at, decision_note, spend_confirmed, applied_recorded_by, applied_recorded_at, completion_date, evidence_notes, evidence_url, cancelled_by, cancelled_at, data_source, source_url, created_at, updated_at";

const NOT_SENT = "Stored records only. Nothing is read from or sent to Google.";

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------
export const localAdsOps: OpsFactory = (h: OpsHelpers) => {
  function decodeCursor(value: string | undefined): number {
    if (!value) return 0;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 1_000_000) h.fail("INVALID_INPUT", "The cursor is not valid.");
    return n;
  }

  // The query asks for one row more than the page, so "is there more" needs no count.
  function paged(rows: Row[] | null, offset: number, size: number) {
    const all = rows ?? [];
    return { rows: all.slice(0, size), next_cursor: all.length > size ? String(offset + size) : null };
  }

  function peopleOnly(caller: OpsCaller, what: string): void {
    if (caller.role !== "admin" && caller.role !== "fmm") {
      h.fail("FORBIDDEN", `Only a person on the Spearlance team can ${what}.`);
    }
  }

  // Groups the ids of a join table by its parent id.
  function grouped(rows: Row[] | null, parent: string, child: string): Map<string, string[]> {
    const map = new Map<string, string[]>();
    for (const r of rows ?? []) {
      const list = map.get(r[parent] as string) ?? [];
      list.push(r[child] as string);
      map.set(r[parent] as string, list);
    }
    return map;
  }

  // ---- Local SEO -----------------------------------------------------------
  async function getLocalSeo(caller: OpsCaller, input: In<"get_local_seo">) {
    const clientId = input.client_id;
    await h.requireModule(caller, clientId, "local_seo");
    const offset = decodeCursor(input.cursor);
    const end = offset + input.limit;
    const db = caller.db;

    switch (input.section) {
      case "summary": {
        const head = (table: string) => db.from(table).select("id", { count: "exact", head: true }).eq("client_id", clientId);
        const [profiles, drafts, waiting, approved, published, runs, lastRun, lastMonth] = await Promise.all([
          head("gbp_profiles"),
          head("gbp_posts").eq("state", "draft"),
          head("gbp_posts").eq("state", "ready_for_review"),
          head("gbp_posts").eq("state", "approved"),
          head("gbp_posts").eq("state", "published"),
          head("local_rank_runs"),
          db.from("local_rank_runs").select("snapshot_date").eq("client_id", clientId).order("snapshot_date", { ascending: false }).limit(1),
          db.from("gbp_metric_reports").select("reporting_month").eq("client_id", clientId).order("reporting_month", { ascending: false }).limit(1),
        ]);
        for (const [name, r] of Object.entries({ profiles, drafts, waiting, approved, published, runs, lastRun, lastMonth })) {
          if (r.error) throw h.upstream(`local seo summary ${name}`, r.error);
        }
        const n = (r: Counted) => r.count ?? 0;
        return {
          section: "summary",
          counts: {
            profiles: n(profiles),
            posts_draft: n(drafts),
            posts_ready_for_review: n(waiting),
            // Approved by a person but not yet recorded as published by a person.
            posts_approved_not_published: n(approved),
            posts_published: n(published),
            rank_runs: n(runs),
          },
          // null = nothing has been recorded yet. Not the same as "not ranking" or "no activity".
          latest_rank_run_date: ((lastRun.data ?? [])[0] as { snapshot_date?: string } | undefined)?.snapshot_date ?? null,
          latest_metrics_month: ((lastMonth.data ?? [])[0] as { reporting_month?: string } | undefined)?.reporting_month ?? null,
          note: NOT_SENT,
        };
      }
      case "profiles": {
        let q = db.from("gbp_profiles").select(PROFILE_COLUMNS).eq("client_id", clientId).order("business_name").order("id").range(offset, end);
        if (input.gbp_profile_id) q = q.eq("id", input.gbp_profile_id);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("gbp_profiles", error);
        const page = paged(data, offset, input.limit);
        const ids = page.rows.map((r) => r.id as string);
        const none = Promise.resolve({ data: [] as Row[], error: null });
        const [areas, pages] = await Promise.all([
          ids.length ? db.from("gbp_profile_service_areas").select("gbp_profile_id, service_area_id").eq("client_id", clientId).in("gbp_profile_id", ids) : none,
          ids.length ? db.from("gbp_profile_pages").select("gbp_profile_id, page_id").eq("client_id", clientId).in("gbp_profile_id", ids) : none,
        ]);
        if (areas.error) throw h.upstream("gbp_profile_service_areas", areas.error);
        if (pages.error) throw h.upstream("gbp_profile_pages", pages.error);
        const areaIds = grouped(areas.data as Row[], "gbp_profile_id", "service_area_id");
        const pageIds = grouped(pages.data as Row[], "gbp_profile_id", "page_id");
        return {
          section: "profiles",
          profiles: page.rows.map((p) => ({
            ...p,
            service_area_ids: areaIds.get(p.id as string) ?? [],
            page_ids: pageIds.get(p.id as string) ?? [],
          })),
          next_cursor: page.next_cursor,
        };
      }
      case "posts": {
        let q = db.from("gbp_posts").select(POST_COLUMNS).eq("client_id", clientId)
          .order("updated_at", { ascending: false }).order("id").range(offset, end);
        if (input.gbp_profile_id) q = q.eq("gbp_profile_id", input.gbp_profile_id);
        if (input.state) q = q.eq("state", input.state);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("gbp_posts", error);
        const page = paged(data, offset, input.limit);
        return { section: "posts", posts: page.rows, next_cursor: page.next_cursor, note: "A post is published only when a person records it. Nothing is sent to Google." };
      }
      case "rank_runs": {
        if (input.include_points && !input.run_id) {
          h.fail("INVALID_INPUT", "Ask for points one run at a time: give run_id with include_points.");
        }
        let q = db.from("local_rank_runs").select(RUN_COLUMNS).eq("client_id", clientId)
          .order("snapshot_date", { ascending: false }).order("keyword").order("id").range(offset, end);
        if (input.run_id) q = q.eq("id", input.run_id);
        if (input.keyword_id) q = q.eq("keyword_id", input.keyword_id);
        if (input.gbp_profile_id) q = q.eq("gbp_profile_id", input.gbp_profile_id);
        if (input.from) q = q.gte("snapshot_date", input.from);
        if (input.to) q = q.lte("snapshot_date", input.to);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("local_rank_runs", error);
        const page = paged(data, offset, input.limit);
        if (!input.include_points) return { section: "rank_runs", rank_runs: page.rows, next_cursor: page.next_cursor };
        if (!page.rows.length) return { section: "rank_runs", rank_runs: [], next_cursor: null };
        const points = (await db.from("local_rank_grid_points").select(POINT_COLUMNS).eq("client_id", clientId).eq("run_id", input.run_id as string)
          .order("row_index").order("col_index").limit(MAX_POINTS)) as Query;
        if (points.error) throw h.upstream("local_rank_grid_points", points.error);
        return {
          section: "rank_runs",
          // maps_position null = measured and not found. A grid position with no point was not measured.
          rank_runs: [{ ...page.rows[0], points: points.data ?? [] }],
          next_cursor: null,
        };
      }
      case "metrics": {
        let q = db.from("gbp_metric_reports").select(METRIC_REPORT_COLUMNS).eq("client_id", clientId)
          .order("reporting_month", { ascending: false }).order("id").range(offset, end);
        if (input.gbp_profile_id) q = q.eq("gbp_profile_id", input.gbp_profile_id);
        if (input.from) q = q.gte("reporting_month", input.from);
        if (input.to) q = q.lte("reporting_month", input.to);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("gbp_metric_reports", error);
        const page = paged(data, offset, input.limit);
        // A null figure was not reported. It is never zero.
        return { section: "metrics", metrics: page.rows, next_cursor: page.next_cursor };
      }
    }
  }

  function upsertGbpProfile(caller: OpsCaller, i: In<"upsert_gbp_profile">) {
    return h.call(caller, "fulfillment_upsert_gbp_profile", {
      _client_id: i.client_id,
      _record_key: i.record_key,
      _business_name: i.business_name,
      _address_line1: i.address_line1 ?? null,
      _address_line2: i.address_line2 ?? null,
      _city: i.city ?? null,
      _region: i.region ?? null,
      _postal_code: i.postal_code ?? null,
      _country: i.country ?? null,
      _phone: i.phone ?? null,
      _website_url: i.website_url ?? null,
      _gbp_primary_category: i.gbp_primary_category ?? null,
      _gbp_additional_categories: i.gbp_additional_categories ?? null,
      _hours_observed: i.hours_observed ?? null,
      _google_place_id: i.google_place_id ?? null,
      _location_resource_id: i.location_resource_id ?? null,
      _profile_url: i.profile_url ?? null,
      _gbp_management_status: i.gbp_management_status ?? null,
      _maps_listing_id: i.maps_listing_id ?? null,
      _client_location_id: i.client_location_id ?? null,
      _management_account_id: i.management_account_id ?? null,
      _service_area_ids: i.service_area_ids ?? null,
      _page_ids: i.page_ids ?? null,
      _data_source: i.data_source ?? null,
      _source_url: i.source_url ?? null,
      _verification_status: i.verification_status ?? null,
    });
  }

  function upsertGbpPost(caller: OpsCaller, i: In<"upsert_gbp_post">) {
    return h.call(caller, "fulfillment_upsert_gbp_post", {
      _client_id: i.client_id,
      _gbp_profile_id: i.gbp_profile_id,
      _record_key: i.record_key,
      _gbp_post_content: i.gbp_post_content,
      _post_type: i.post_type ?? null,
      _cta_type: i.cta_type ?? null,
      _cta_url: i.cta_url ?? null,
      _landing_page_id: i.landing_page_id ?? null,
      _evidence_notes: i.evidence_notes ?? null,
      _data_source: i.data_source ?? null,
      _source_url: i.source_url ?? null,
    });
  }

  function setGbpPostState(caller: OpsCaller, i: In<"set_gbp_post_state">) {
    if (!(POST_STATES_AGENT as readonly string[]).includes(i.state)) {
      peopleOnly(caller, "approve or reject a post, or record that it was published");
    }
    return h.call(caller, "fulfillment_set_gbp_post_state", {
      _client_id: i.client_id,
      _post_id: i.post_id,
      _state: i.state,
      _note: i.note ?? null,
      _published_url: i.published_url ?? null,
      _published_date: i.published_date ?? null,
      _gbp_post_id: i.gbp_post_id ?? null,
    });
  }

  function recordLocalRankRun(caller: OpsCaller, i: In<"record_local_rank_run">) {
    return h.call(caller, "fulfillment_record_local_rank_run", {
      _client_id: i.client_id,
      _snapshot_date: i.snapshot_date,
      _grid_rows: i.grid_rows,
      _grid_cols: i.grid_cols,
      _center_lat: i.center_lat,
      _center_lng: i.center_lng,
      _collector: i.collector,
      _points: i.points.map((p) => ({ row: p.row, col: p.col, lat: p.lat, lng: p.lng, rank: p.rank ?? null })),
      _keyword_id: i.keyword_id ?? null,
      _keyword: i.keyword ?? null,
      _grid_key: i.grid_key ?? null,
      _grid_spacing_m: i.grid_spacing_m ?? null,
      _gbp_profile_id: i.gbp_profile_id ?? null,
      _geo_grid_run_id: i.geo_grid_run_id ?? null,
      _report_url: i.report_url ?? null,
      _data_source: i.data_source ?? null,
      _source_url: i.source_url ?? null,
      _verification_status: i.verification_status ?? null,
    });
  }

  // Measures a grid now. Everything that can refuse the run is checked before
  // the first paid search.
  async function collectLocalRankRun(caller: OpsCaller, i: In<"collect_local_rank_run">) {
    peopleOnly(caller, "start a paid rank measurement");
    await h.requireModule(caller, i.client_id, "local_seo");
    const credentials = { login: Deno.env.get("DATAFORSEO_EMAIL") ?? "", password: Deno.env.get("DATAFORSEO_API_KEY") ?? "" };
    if (!credentials.login || !credentials.password) {
      h.fail("UPSTREAM_UNAVAILABLE", "DataForSEO is not connected in this environment.");
    }

    const today = new Date().toISOString().slice(0, 10);
    const targetId = (i.gbp_profile_id ?? i.client_location_id) as string;
    const [profiles, locations, todays, earlier] = (await Promise.all([
      i.gbp_profile_id
        ? caller.db.from("gbp_profiles")
          .select("business_name, address_line1, city, region, postal_code, country, phone, website_url, google_place_id, client_location_id")
          .eq("client_id", i.client_id).eq("id", i.gbp_profile_id).limit(1)
        : Promise.resolve({ data: [], error: null }),
      caller.db.from("client_locations")
        .select("id, label, business_name, address_line1, city, region:state, postal_code, country, phone, google_place_id")
        .eq("client_id", i.client_id).limit(200),
      caller.db.from("local_rank_runs").select("keyword, grid_key, points_recorded")
        .eq("client_id", i.client_id).eq("collector", COLLECTOR).eq("snapshot_date", today).limit(1000),
      caller.db.from("local_rank_runs").select("center_lat, center_lng")
        .eq("client_id", i.client_id).eq("collector", COLLECTOR).like("grid_key", `%:${targetId.slice(0, 8)}`)
        .order("snapshot_date", { ascending: false }).order("created_at", { ascending: false }).limit(1),
    ])) as Query[];
    if (profiles.error) throw h.upstream("gbp_profiles", profiles.error);
    if (locations.error) throw h.upstream("client_locations", locations.error);
    if (todays.error) throw h.upstream("local_rank_runs today", todays.error);
    if (earlier.error) throw h.upstream("local_rank_runs earlier", earlier.error);
    const onAccount = locations.data ?? [];
    let business: Business;
    if (i.gbp_profile_id) {
      const profile = profiles.data?.[0];
      if (!profile) h.fail("INVALID_INPUT", "The profile was not found for this client.");
      // A profile without a Place ID uses the client account's: the linked location's, or the only location's.
      const location = profile.client_location_id
        ? onAccount.find((l) => l.id === profile.client_location_id)
        : onAccount.length === 1 ? onAccount[0] : undefined;
      business = { ...profile, google_place_id: profile.google_place_id ?? location?.google_place_id ?? null } as unknown as Business;
    } else {
      const location = onAccount.find((l) => l.id === i.client_location_id);
      if (!location) h.fail("INVALID_INPUT", "The location was not found for this client.");
      if (!location.google_place_id) h.fail("INVALID_INPUT", "This location has no Google Place ID. Add it on the client account, under Locations.");
      business = { ...location, business_name: location.business_name ?? location.label, website_url: null } as unknown as Business;
    }

    const total = i.grid_size * i.grid_size;
    const used = (todays.data ?? []).reduce((sum, r) => sum + Number(r.points_recorded ?? 0), 0);
    if (used + total > DAILY_POINT_LIMIT) {
      h.fail("CONFLICT", `This client's limit of ${DAILY_POINT_LIMIT} measured points a day would be passed (${used} used today). Try a smaller grid, or tomorrow.`);
    }

    // The centre: what was asked for, else the last run's, else the listing's own place on the map.
    const last = earlier.data?.[0];
    let lat = i.center_lat ?? (last ? Number(last.center_lat) : undefined);
    let lng = i.center_lng ?? (last ? Number(last.center_lng) : undefined);
    const refuseRepeat = () => {
      if (lat === undefined || lng === undefined) return;
      const name = gridKey(i.grid_size, i.grid_spacing_m, lat, lng, targetId);
      const same = (todays.data ?? []).find((r) => r.grid_key === name && normalizeKeyword(String(r.keyword)) === normalizeKeyword(i.keyword));
      // A run with missing points may be measured again.
      if (same && Number(same.points_recorded) >= total) {
        h.fail("CONFLICT", "This keyword and grid were already measured today. The result is in the list.");
      }
    };
    refuseRepeat();

    let placeId = business.google_place_id;
    let cost = 0;
    if (!placeId || lat === undefined || lng === undefined) {
      const located = await locateBusiness(credentials, business).catch((e: unknown) => {
        const reason = e instanceof RankProviderError ? e.message : "DataForSEO could not be reached.";
        return h.fail("UPSTREAM_UNAVAILABLE", `${reason} Nothing was saved.`);
      });
      cost += located.cost;
      if (located.matches.length > 1) {
        h.fail("INVALID_INPUT", "More than one Google listing matches this profile. Add its Google Place ID on the client account, then try again.");
      }
      const match = located.matches[0];
      if (!match?.place_id) {
        h.fail("INVALID_INPUT", placeId
          ? "The Google Place ID was not found on Google Maps. Check it on the client account or the profile."
          : "This business was not found on Google Maps. Add its Google Place ID on the client account, then try again.");
      }
      placeId = match.place_id;
      const position = positionOf(match);
      lat ??= position?.lat;
      lng ??= position?.lng;
      if (lat === undefined || lng === undefined) h.fail("INVALID_INPUT", "Google Maps gives no position for this business. Give the grid centre.");
      refuseRepeat();
    }

    const spots = gridSpots(i.grid_size, i.grid_spacing_m, lat, lng);
    const measured = await measureGrid(credentials, i.keyword, placeId, spots);
    cost += measured.cost;
    if (!measured.points.length) {
      h.fail("UPSTREAM_UNAVAILABLE", `${measured.error?.message ?? "No point could be measured."} Nothing was saved.`);
    }
    const saved = await h.call(caller, "fulfillment_record_local_rank_run", {
      _client_id: i.client_id,
      _snapshot_date: today,
      _grid_rows: i.grid_size,
      _grid_cols: i.grid_size,
      _center_lat: lat,
      _center_lng: lng,
      _collector: COLLECTOR,
      _points: measured.points,
      _keyword: i.keyword,
      _grid_key: gridKey(i.grid_size, i.grid_spacing_m, lat, lng, targetId),
      _grid_spacing_m: i.grid_spacing_m,
      _gbp_profile_id: i.gbp_profile_id ?? null,
      _data_source: "dataforseo",
      _verification_status: "provider_reported",
    });
    return {
      ...saved,
      points_not_measured: measured.failed,
      provider_message: measured.error?.message ?? null,
      place_id: placeId,
      cost_usd: Math.round(cost * 1e4) / 1e4,
    };
  }

  function recordGbpMetrics(caller: OpsCaller, i: In<"record_gbp_metrics">) {
    return h.call(caller, "fulfillment_record_gbp_metrics", {
      _client_id: i.client_id,
      _gbp_profile_id: i.gbp_profile_id,
      _reporting_month: i.reporting_month,
      _gbp_calls: i.gbp_calls ?? null,
      _gbp_direction_requests: i.gbp_direction_requests ?? null,
      _gbp_website_clicks: i.gbp_website_clicks ?? null,
      _gbp_profile_views: i.gbp_profile_views ?? null,
      _gbp_searches: i.gbp_searches ?? null,
      _review_count: i.review_count ?? null,
      _average_rating: i.average_rating ?? null,
      _report_url: i.report_url ?? null,
      _data_source: i.data_source ?? null,
      _source_url: i.source_url ?? null,
      _verification_status: i.verification_status ?? null,
    });
  }

  // ---- Google Ads ----------------------------------------------------------
  async function getGoogleAds(caller: OpsCaller, input: In<"get_google_ads">) {
    const clientId = input.client_id;
    await h.requireModule(caller, clientId, "google_ads");
    const offset = decodeCursor(input.cursor);
    const end = offset + input.limit;
    const db = caller.db;

    switch (input.section) {
      case "summary": {
        const head = (table: string) => db.from(table).select("id", { count: "exact", head: true }).eq("client_id", clientId);
        const [accounts, campaigns, enabled, proposed, approved, lastDay] = await Promise.all([
          head("ads_accounts"),
          head("ads_campaigns"),
          head("ads_campaigns").eq("google_ads_campaign_status", "enabled"),
          head("ads_change_proposals").eq("state", "proposed"),
          head("ads_change_proposals").eq("state", "approved"),
          db.from("ads_metric_snapshots").select("snapshot_date").eq("client_id", clientId).order("snapshot_date", { ascending: false }).limit(1),
        ]);
        for (const [name, r] of Object.entries({ accounts, campaigns, enabled, proposed, approved, lastDay })) {
          if (r.error) throw h.upstream(`google ads summary ${name}`, r.error);
        }
        const n = (r: Counted) => r.count ?? 0;
        return {
          section: "summary",
          counts: {
            accounts: n(accounts),
            campaigns: n(campaigns),
            // "enabled" is the status last observed, not a live reading.
            campaigns_enabled_as_observed: n(enabled),
            changes_waiting_for_a_decision: n(proposed),
            // Approved by a person; a person has not yet recorded making the change.
            changes_approved_not_applied: n(approved),
          },
          // null = no figures have been recorded yet. Not the same as "no spend".
          latest_metrics_date: ((lastDay.data ?? [])[0] as { snapshot_date?: string } | undefined)?.snapshot_date ?? null,
          note: NOT_SENT,
        };
      }
      case "accounts": {
        let q = db.from("ads_accounts").select(ACCOUNT_COLUMNS).eq("client_id", clientId).order("account_name").order("id").range(offset, end);
        if (input.account_id) q = q.eq("id", input.account_id);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("ads_accounts", error);
        const page = paged(data, offset, input.limit);
        return { section: "accounts", accounts: page.rows, next_cursor: page.next_cursor };
      }
      case "campaigns": {
        let q = db.from("ads_campaigns").select(CAMPAIGN_COLUMNS).eq("client_id", clientId).order("campaign_name").order("id").range(offset, end);
        if (input.account_id) q = q.eq("account_id", input.account_id);
        if (input.campaign_id) q = q.eq("id", input.campaign_id);
        if (input.campaign_status) q = q.eq("google_ads_campaign_status", input.campaign_status);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("ads_campaigns", error);
        const page = paged(data, offset, input.limit);
        const ids = page.rows.map((r) => r.id as string);
        const links = ids.length
          ? await db.from("ads_campaign_pages").select("campaign_id, page_id").eq("client_id", clientId).in("campaign_id", ids)
          : { data: [] as Row[], error: null };
        if (links.error) throw h.upstream("ads_campaign_pages", links.error);
        const pageIds = grouped(links.data as Row[], "campaign_id", "page_id");
        return {
          section: "campaigns",
          campaigns: page.rows.map((c) => ({ ...c, landing_page_ids: pageIds.get(c.id as string) ?? [] })),
          next_cursor: page.next_cursor,
        };
      }
      case "metrics": {
        let q = db.from("ads_metric_snapshots").select(SNAPSHOT_COLUMNS).eq("client_id", clientId)
          .order("snapshot_date", { ascending: false }).order("campaign_id").range(offset, end);
        if (input.account_id) q = q.eq("account_id", input.account_id);
        if (input.campaign_id) q = q.eq("campaign_id", input.campaign_id);
        if (input.from) q = q.gte("snapshot_date", input.from);
        if (input.to) q = q.lte("snapshot_date", input.to);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("ads_metric_snapshots", error);
        const page = paged(data, offset, input.limit);
        // One row per campaign per day. A day with no row was not reported; it is not a day of zero spend.
        return { section: "metrics", metrics: page.rows, next_cursor: page.next_cursor };
      }
      case "change_proposals": {
        let q = db.from("ads_change_proposals").select(PROPOSAL_COLUMNS).eq("client_id", clientId)
          .order("created_at", { ascending: false }).order("id").range(offset, end);
        if (input.account_id) q = q.eq("account_id", input.account_id);
        if (input.state) q = q.eq("state", input.state);
        const { data, error } = (await q) as Query;
        if (error) throw h.upstream("ads_change_proposals", error);
        const page = paged(data, offset, input.limit);
        const ids = page.rows.map((r) => r.id as string);
        let links: { data: Row[] | null; error: unknown } = { data: [], error: null };
        if (ids.length) {
          links = (await db.from("ads_change_proposal_campaigns").select("proposal_id, campaign_id").eq("client_id", clientId).in("proposal_id", ids)) as Query;
        }
        if (links.error) throw h.upstream("ads_change_proposal_campaigns", links.error);
        const campaignIds = grouped(links.data, "proposal_id", "campaign_id");
        if (input.campaign_id) {
          // Filtering by campaign happens on the page that was read; say so rather than hide it.
          const rows = page.rows.filter((p) => (campaignIds.get(p.id as string) ?? []).includes(input.campaign_id as string));
          return {
            section: "change_proposals",
            change_proposals: rows.map((p) => ({ ...p, campaign_ids: campaignIds.get(p.id as string) ?? [] })),
            next_cursor: page.next_cursor,
            note: "Filtered by campaign within each page; follow next_cursor until it is null to see all of them.",
          };
        }
        return {
          section: "change_proposals",
          change_proposals: page.rows.map((p) => ({ ...p, campaign_ids: campaignIds.get(p.id as string) ?? [] })),
          next_cursor: page.next_cursor,
          note: "applied means a person recorded making the change in Google Ads. Nothing here changes an account.",
        };
      }
    }
  }

  function upsertAdsAccount(caller: OpsCaller, i: In<"upsert_ads_account">) {
    if (i.access_state === "read_only" || i.access_state === "managed") {
      peopleOnly(caller, "record that access to an account was given");
    }
    return h.call(caller, "fulfillment_upsert_ads_account", {
      _client_id: i.client_id,
      _customer_id: i.customer_id,
      _account_name: i.account_name,
      _access_state: i.access_state ?? null,
      _currency_code: i.currency_code ?? null,
      _time_zone: i.time_zone ?? null,
      _manager_customer_id: i.manager_customer_id ?? null,
      _tool_id: i.tool_id ?? null,
      _notes: i.notes ?? null,
      _data_source: i.data_source ?? null,
      _source_url: i.source_url ?? null,
      _verification_status: i.verification_status ?? null,
    });
  }

  function upsertAdsCampaign(caller: OpsCaller, i: In<"upsert_ads_campaign">) {
    if (i.start_date && i.end_date && i.end_date < i.start_date) {
      h.fail("INVALID_INPUT", "The end date is before the start date.");
    }
    return h.call(caller, "fulfillment_upsert_ads_campaign", {
      _client_id: i.client_id,
      _account_id: i.account_id,
      _google_ads_campaign_id: i.google_ads_campaign_id,
      _campaign_name: i.campaign_name,
      _google_ads_campaign_type: i.google_ads_campaign_type ?? null,
      _google_ads_campaign_status: i.google_ads_campaign_status ?? null,
      _campaign_daily_budget: i.campaign_daily_budget ?? null,
      _budget_currency: i.budget_currency ?? null,
      _campaign_bid_strategy: i.campaign_bid_strategy ?? null,
      _start_date: i.start_date ?? null,
      _end_date: i.end_date ?? null,
      _landing_page_ids: i.landing_page_ids ?? null,
      _data_source: i.data_source ?? null,
      _source_url: i.source_url ?? null,
      _verification_status: i.verification_status ?? null,
    });
  }

  function recordAdsMetrics(caller: OpsCaller, i: In<"record_ads_metrics">) {
    return h.call(caller, "fulfillment_record_ads_metrics", {
      _client_id: i.client_id,
      _account_id: i.account_id,
      _snapshot_date: i.snapshot_date,
      _collector: i.collector,
      _rows: i.rows.map((r) => ({
        campaign_id: r.campaign_id,
        impressions: r.impressions,
        clicks: r.clicks,
        cost: r.cost,
        ...(r.conversions === undefined ? {} : { conversions: r.conversions }),
        ...(r.conversion_value === undefined ? {} : { conversion_value: r.conversion_value }),
      })),
      _currency: i.currency ?? null,
      _report_url: i.report_url ?? null,
      _data_source: i.data_source ?? null,
      _source_url: i.source_url ?? null,
      _verification_status: i.verification_status ?? null,
    });
  }

  function proposeAdsChange(caller: OpsCaller, i: In<"propose_ads_change">) {
    return h.call(caller, "fulfillment_propose_ads_change", {
      _client_id: i.client_id,
      _account_id: i.account_id,
      _record_key: i.record_key,
      _ads_change_type: i.ads_change_type,
      _title: i.title,
      _rationale: i.rationale,
      _ads_change_after: i.after,
      _ads_change_before: i.before ?? null,
      _campaign_ids: i.campaign_ids ?? null,
      _affects_spend: i.affects_spend ?? null,
      _data_source: i.data_source ?? null,
      _source_url: i.source_url ?? null,
    });
  }

  function cancelAdsChange(caller: OpsCaller, i: In<"cancel_ads_change">) {
    return h.call(caller, "fulfillment_cancel_ads_change", {
      _client_id: i.client_id,
      _proposal_id: i.proposal_id,
      _note: i.note ?? null,
    });
  }

  function decideAdsChange(caller: OpsCaller, i: In<"decide_ads_change">) {
    peopleOnly(caller, "approve or reject an ads change");
    return h.call(caller, "fulfillment_decide_ads_change", {
      _client_id: i.client_id,
      _proposal_id: i.proposal_id,
      _approve: i.approve,
      _note: i.note ?? null,
      _confirm_spend: i.confirm_spend,
    });
  }

  function recordAdsChangeApplied(caller: OpsCaller, i: In<"record_ads_change_applied">) {
    peopleOnly(caller, "record that an ads change was applied");
    return h.call(caller, "fulfillment_record_ads_change_applied", {
      _client_id: i.client_id,
      _proposal_id: i.proposal_id,
      _completion_date: i.completion_date,
      _evidence_notes: i.evidence_notes,
      _evidence_url: i.evidence_url ?? null,
    });
  }

  // -------------------------------------------------------------------------
  // Tool catalogue (what an agent is shown). decide_ads_change and
  // record_ads_change_applied are deliberately absent, and set_gbp_post_state
  // offers only draft and ready_for_review: approving is for people, in the app.
  // -------------------------------------------------------------------------
  const idProp = (description: string) => ({ type: "string", format: "uuid", description });
  const clientIdProp = idProp("Client id from list_clients.");
  const pagingProps = {
    limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
    cursor: { type: "string", description: "next_cursor from the previous call." },
  };
  const dateProp = (description: string) => ({ type: "string", format: "date", description });
  const provenanceProps = {
    data_source: { type: "string", maxLength: 120, description: "Where this came from, for example the collector or report name." },
    source_url: { type: "string", description: "A link that shows it." },
    verification_status: { type: "string", enum: [...VERIFICATION], description: "Defaults to needs_review. Only a person can set verified." },
  };
  const keyProp = (what: string) => ({
    type: "string",
    minLength: 8,
    maxLength: 200,
    description: `A stable key you choose for this ${what} (letters, digits, dot, colon, dash, underscore). The same key again updates or returns the same ${what}, so it is safe to retry.`,
  });
  const changeSideProp = (description: string) => ({
    type: "object",
    description,
    maxProperties: 30,
    additionalProperties: {
      anyOf: [
        { type: "string", maxLength: 1000 },
        { type: "number" },
        { type: "boolean" },
        { type: "null" },
        { type: "array", maxItems: 50, items: { anyOf: [{ type: "string", maxLength: 200 }, { type: "number" }] } },
      ],
    },
  });

  const tools: OpsTool[] = [
    {
      name: "get_local_seo",
      description: "Read one section of a client's Local SEO records: summary, profiles (Google Business Profile records with linked service areas and pages), posts (drafts and their review state), rank_runs (local rank grids; give run_id with include_points for one run's points) or metrics (monthly profile figures). Read-only. Needs an active Local SEO module. These are stored records: nothing is read from Google. A null figure or position means not reported or not found, never zero.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          section: { type: "string", enum: [...LOCAL_SECTIONS], default: "summary" },
          gbp_profile_id: idProp("Only records of this profile."),
          state: { type: "string", enum: [...POST_STATES], description: "posts only." },
          keyword_id: idProp("rank_runs only: runs for this keyword."),
          run_id: idProp("rank_runs only: one run."),
          include_points: { type: "boolean", default: false, description: "rank_runs only, with run_id: also return that run's grid points (at most 225)." },
          from: dateProp("rank_runs: earliest run date. metrics: earliest month."),
          to: dateProp("rank_runs: latest run date. metrics: latest month."),
          ...pagingProps,
        },
        required: ["client_id"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_gbp_profile",
      description: "Record or update ONE Google Business Profile for a client, as you observed it. The same record_key again updates the same profile; fields you leave out are kept. service_area_ids and page_ids replace the profile's links. This only stores a record: it does not read, claim, verify or edit anything on Google.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          record_key: keyProp("profile"),
          business_name: { type: "string", maxLength: 200, description: "The name shown on the listing." },
          address_line1: { type: "string", maxLength: 200 },
          address_line2: { type: "string", maxLength: 200 },
          city: { type: "string", maxLength: 120 },
          region: { type: "string", maxLength: 120, description: "State or region, for example NH." },
          postal_code: { type: "string", maxLength: 20 },
          country: { type: "string", description: "Two-letter country code. Defaults to US." },
          phone: { type: "string", maxLength: 40 },
          website_url: { type: "string", description: "The website link shown on the listing." },
          gbp_primary_category: { type: "string", maxLength: 120 },
          gbp_additional_categories: { type: "array", items: { type: "string", maxLength: 120 }, maxItems: 9 },
          hours_observed: {
            type: "object",
            description: "Hours as shown on the listing: {\"mon\":[{\"open\":\"08:00\",\"close\":\"17:00\"}], ...} with keys mon to sun, plus an optional \"note\" string. Under 3,000 characters.",
            additionalProperties: false,
            patternProperties: {
              "^(mon|tue|wed|thu|fri|sat|sun)$": {
                type: "array",
                maxItems: 4,
                items: { type: "object", properties: { open: { type: "string" }, close: { type: "string" } }, required: ["open", "close"], additionalProperties: false },
              },
              "^note$": { type: "string", maxLength: 300 },
            },
          },
          google_place_id: { type: "string", maxLength: 300 },
          location_resource_id: { type: "string", maxLength: 300, description: "The location's resource id at Google, as text." },
          profile_url: { type: "string", description: "The Maps address of the listing." },
          gbp_management_status: { type: "string", enum: [...GBP_STATUS], description: "The state Google shows for the listing. Not the same as verification_status." },
          maps_listing_id: idProp("The matching Google Maps listing record in the Business Authority Map, if there is one."),
          client_location_id: idProp("The client location this profile is for."),
          management_account_id: idProp("The tool or account record that manages this profile (from get_website_overview)."),
          service_area_ids: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 50, description: "Service area ids from list_service_areas." },
          page_ids: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 20, description: "Page ids from list_website_pages." },
          ...provenanceProps,
        },
        required: ["client_id", "record_key", "business_name"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_gbp_post",
      description: "Write or edit ONE Google Business Profile post DRAFT. The same record_key again edits the same draft; sending the same content changes nothing. Editing a post that is waiting for review, or was rejected, puts it back to draft. An approved or published post cannot be edited. NOTHING is sent to Google: a person reviews the draft and posts it themselves.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          gbp_profile_id: idProp("Profile id from get_local_seo (section profiles)."),
          record_key: keyProp("post"),
          gbp_post_content: { type: "string", maxLength: 1500, description: "The post text." },
          post_type: { type: "string", enum: [...POST_TYPES], default: "update" },
          cta_type: { type: "string", enum: [...CTA_TYPES], description: "The button, if the post should have one." },
          cta_url: { type: "string", description: "Where the button should go." },
          landing_page_id: idProp("The page the post points to, from list_website_pages."),
          evidence_notes: { type: "string", maxLength: 2000, description: "Why this post, and what it is based on." },
          data_source: provenanceProps.data_source,
          source_url: provenanceProps.source_url,
        },
        required: ["client_id", "gbp_profile_id", "record_key", "gbp_post_content"],
        additionalProperties: false,
      },
    },
    {
      name: "set_gbp_post_state",
      description: "Send a post draft for review (ready_for_review) or take it back to draft. That is all an agent can do: only a person approves, rejects or records a post as published, in the app. This does not publish anything and nothing is sent to Google.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          post_id: idProp("Post id from upsert_gbp_post or get_local_seo (section posts)."),
          state: { type: "string", enum: [...POST_STATES_AGENT] },
        },
        required: ["client_id", "post_id", "state"],
        additionalProperties: false,
      },
    },
    {
      name: "record_local_rank_run",
      description: "Record ONE local rank grid that a collector already measured: one keyword, one day, one grid, with its points. Identity is keyword + date + grid, so the same run again replaces its points instead of adding a second run. Send only points that were measured; rank null means the business was not found there. At most 225 points (15 by 15). This stores results: it runs no search and calls no provider.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          keyword_id: idProp("Keyword id from get_seo_workbook, when the keyword is tracked. Otherwise give keyword."),
          keyword: { type: "string", maxLength: 300, description: "The query as measured, when there is no keyword_id." },
          snapshot_date: dateProp("The day the grid was measured. Not in the future."),
          grid_rows: { type: "integer", minimum: 1, maximum: MAX_GRID_SIDE },
          grid_cols: { type: "integer", minimum: 1, maximum: MAX_GRID_SIDE },
          grid_spacing_m: { type: "integer", minimum: 1, maximum: 200000, description: "Distance between grid points in metres." },
          grid_key: { type: "string", maxLength: 120, description: "Optional name for this grid. Left out, one is made from the size, centre and spacing." },
          center_lat: { type: "number", minimum: -90, maximum: 90 },
          center_lng: { type: "number", minimum: -180, maximum: 180 },
          collector: { type: "string", description: "The routine_key of the collector reporting, from list_routines." },
          gbp_profile_id: idProp("The profile that was looked for."),
          geo_grid_run_id: { type: "string", maxLength: 200, description: "The run id at the provider, as text." },
          report_url: { type: "string", description: "A link to the provider's report." },
          points: {
            type: "array",
            minItems: 1,
            maxItems: MAX_POINTS,
            items: {
              type: "object",
              properties: {
                row: { type: "integer", minimum: 0, maximum: MAX_GRID_SIDE - 1, description: "From 0, less than grid_rows." },
                col: { type: "integer", minimum: 0, maximum: MAX_GRID_SIDE - 1, description: "From 0, less than grid_cols." },
                lat: { type: "number", minimum: -90, maximum: 90 },
                lng: { type: "number", minimum: -180, maximum: 180 },
                rank: { type: ["integer", "null"], minimum: 1, maximum: 100, description: "Position found, or null for not found." },
              },
              required: ["row", "col", "lat", "lng"],
              additionalProperties: false,
            },
          },
          ...provenanceProps,
        },
        required: ["client_id", "snapshot_date", "grid_rows", "grid_cols", "center_lat", "center_lng", "collector", "points"],
        additionalProperties: false,
      },
    },
    {
      name: "record_gbp_metrics",
      description: "Record ONE month of figures for ONE Google Business Profile, as reported. reporting_month is the first day of the month. A second report for the same month updates the same record: figures you send replace the earlier ones, figures you leave out are kept. Leave out anything that was not reported; do not send zero for unknown. This stores figures: nothing is read from Google.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          gbp_profile_id: idProp("Profile id from get_local_seo (section profiles)."),
          reporting_month: dateProp("First day of the month, for example 2026-11-01. Not a future month."),
          gbp_calls: { type: "integer", minimum: 0 },
          gbp_direction_requests: { type: "integer", minimum: 0 },
          gbp_website_clicks: { type: "integer", minimum: 0 },
          gbp_profile_views: { type: "integer", minimum: 0 },
          gbp_searches: { type: "integer", minimum: 0 },
          review_count: { type: "integer", minimum: 0, description: "Total reviews at the end of the month." },
          average_rating: { type: "number", minimum: 0, maximum: 5 },
          report_url: { type: "string", description: "A link to the report the figures came from." },
          ...provenanceProps,
        },
        required: ["client_id", "gbp_profile_id", "reporting_month"],
        additionalProperties: false,
      },
    },
    {
      name: "get_google_ads",
      description: "Read one section of a client's Google Ads records: summary, accounts, campaigns (as last observed, with landing pages), metrics (one row per campaign per day; use from and to) or change_proposals (proposed changes and what a person decided). Read-only. Needs an active Google Ads module. These are stored records: nothing is read from Google Ads, and a day with no row was not reported, not a day of zero spend.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          section: { type: "string", enum: [...ADS_SECTIONS], default: "summary" },
          account_id: idProp("Only records of this account."),
          campaign_id: idProp("campaigns, metrics and change_proposals: only this campaign."),
          campaign_status: { type: "string", enum: [...CAMPAIGN_STATUS], description: "campaigns only: status as last observed." },
          state: { type: "string", enum: [...CHANGE_STATES], description: "change_proposals only." },
          from: dateProp("metrics only: earliest day."),
          to: dateProp("metrics only: latest day."),
          ...pagingProps,
        },
        required: ["client_id"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_ads_account",
      description: "Record or update ONE Google Ads account for a client by its ten-digit customer id (dashes are removed). You can record that access is not_requested, requested or unknown; only a person records that access was given. Never send a password, token or key: there is no field for one. This stores a record and connects to nothing.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          customer_id: { type: "string", description: "Ten digits, for example 123-456-7890. Text, never a number." },
          account_name: { type: "string", maxLength: 200, description: "A name people will recognise the account by." },
          access_state: { type: "string", enum: ["not_requested", "requested", "unknown"], description: "What access Spearlance has. read_only and managed are recorded by a person." },
          currency_code: { type: "string", description: "Three-letter code such as USD." },
          time_zone: { type: "string", description: "For example America/New_York." },
          manager_customer_id: { type: "string", description: "The manager account's ten-digit id, if any." },
          tool_id: idProp("The matching tool or account record (from get_website_overview)."),
          notes: { type: "string", maxLength: 2000 },
          ...provenanceProps,
        },
        required: ["client_id", "customer_id", "account_name"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_ads_campaign",
      description: "Record or update ONE campaign as observed in Google Ads. Identity is the account plus the campaign id from Google Ads, so it is safe to retry; fields you leave out are kept. Status, budget and bidding are what you saw, not settings: this changes NOTHING in Google Ads. To ask for a change use propose_ads_change. landing_page_ids replaces the campaign's landing pages.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          account_id: idProp("Account id from get_google_ads (section accounts)."),
          google_ads_campaign_id: { type: "string", description: "The campaign id from Google Ads, digits only, as text." },
          campaign_name: { type: "string", maxLength: 300 },
          google_ads_campaign_type: { type: "string", enum: [...CAMPAIGN_TYPES] },
          google_ads_campaign_status: { type: "string", enum: [...CAMPAIGN_STATUS], description: "Status as observed." },
          campaign_daily_budget: { type: "number", minimum: 0, description: "Daily budget as observed, in currency units (40 means 40.00), not micros." },
          budget_currency: { type: "string", description: "Three-letter code. Defaults to the account's currency." },
          campaign_bid_strategy: { type: "string", maxLength: 120, description: "Bidding strategy as observed." },
          start_date: dateProp("Campaign start date."),
          end_date: dateProp("Campaign end date."),
          landing_page_ids: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 50, description: "Page ids from list_website_pages." },
          ...provenanceProps,
        },
        required: ["client_id", "account_id", "google_ads_campaign_id", "campaign_name"],
        additionalProperties: false,
      },
    },
    {
      name: "record_ads_metrics",
      description: "Record ONE day of figures for up to 200 campaigns of ONE account, as reported. One row per campaign. A second report for the same campaign and day REPLACES the first, so it is safe to retry and to correct. cost is in currency units, not micros. This stores figures: nothing is read from Google Ads.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          account_id: idProp("Account id from get_google_ads (section accounts)."),
          snapshot_date: dateProp("The day the figures are for. Not in the future."),
          collector: { type: "string", description: "The routine_key of the collector reporting, from list_routines." },
          currency: { type: "string", description: "Three-letter code. Defaults to the account's currency." },
          report_url: { type: "string", description: "A link to the report the figures came from." },
          rows: {
            type: "array",
            minItems: 1,
            maxItems: MAX_METRIC_ROWS,
            items: {
              type: "object",
              properties: {
                campaign_id: idProp("Campaign id from get_google_ads (section campaigns). Not the id from Google Ads."),
                impressions: { type: "integer", minimum: 0 },
                clicks: { type: "integer", minimum: 0 },
                cost: { type: "number", minimum: 0, description: "In currency units, for example 61.25." },
                conversions: { type: "number", minimum: 0 },
                conversion_value: { type: "number", minimum: 0 },
              },
              required: ["campaign_id", "impressions", "clicks", "cost"],
              additionalProperties: false,
            },
          },
          ...provenanceProps,
        },
        required: ["client_id", "account_id", "snapshot_date", "collector", "rows"],
        additionalProperties: false,
      },
    },
    {
      name: "propose_ads_change",
      description: "Propose ONE change to a Google Ads account for a person to decide: say what should change (after), what it is now (before) and why (rationale). The same record_key again returns the proposal that already exists, unchanged. Budget, bidding and anything that can start or raise spend are flagged for spend approval. This changes NOTHING in Google Ads: a person approves or rejects it in the app, and a person makes the change.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          account_id: idProp("Account id from get_google_ads (section accounts)."),
          record_key: keyProp("proposal"),
          ads_change_type: {
            type: "string",
            enum: [...CHANGE_TYPES],
            description: "budget, bidding (bid strategy), status (pause or enable), keyword (add), negative_keyword, creative (ad copy and assets), targeting, landing_page, experiment or other.",
          },
          title: { type: "string", minLength: 3, maxLength: 200, description: "One line a person can scan." },
          rationale: { type: "string", minLength: 10, maxLength: 4000, description: "Why, with the figures it rests on." },
          before: changeSideProp("The setting as it is now, as flat fields, for example {\"daily_budget\": 40, \"currency\": \"USD\"}."),
          after: changeSideProp("The setting as proposed, same fields, for example {\"daily_budget\": 55, \"currency\": \"USD\"}. For a status change use {\"status\": \"paused\"} or {\"status\": \"enabled\"}."),
          campaign_ids: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 20, description: "The campaigns affected, ids from get_google_ads (section campaigns)." },
          affects_spend: { type: "boolean", description: "Set true if the change can raise or start spend. You can add the flag, never remove it." },
          data_source: provenanceProps.data_source,
          source_url: provenanceProps.source_url,
        },
        required: ["client_id", "account_id", "record_key", "ads_change_type", "title", "rationale", "after"],
        additionalProperties: false,
      },
    },
    {
      name: "cancel_ads_change",
      description: "Withdraw ONE ads change proposal that you made, before a person decided it. You cannot cancel someone else's proposal or one that was already decided. Changes nothing in Google Ads.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          proposal_id: idProp("Proposal id from propose_ads_change or get_google_ads (section change_proposals)."),
          note: { type: "string", maxLength: 2000, description: "Why it is withdrawn." },
        },
        required: ["client_id", "proposal_id"],
        additionalProperties: false,
      },
    },
  ];

  return {
    schemas,
    handlers: {
      get_local_seo: getLocalSeo,
      upsert_gbp_profile: upsertGbpProfile,
      upsert_gbp_post: upsertGbpPost,
      set_gbp_post_state: setGbpPostState,
      record_local_rank_run: recordLocalRankRun,
      collect_local_rank_run: collectLocalRankRun,
      record_gbp_metrics: recordGbpMetrics,
      get_google_ads: getGoogleAds,
      upsert_ads_account: upsertAdsAccount,
      upsert_ads_campaign: upsertAdsCampaign,
      record_ads_metrics: recordAdsMetrics,
      propose_ads_change: proposeAdsChange,
      cancel_ads_change: cancelAdsChange,
      decide_ads_change: decideAdsChange,
      record_ads_change_applied: recordAdsChangeApplied,
    },
    tools,
  };
};
