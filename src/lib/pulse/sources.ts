import { projectGrid } from "./grids";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import { fetchFulfillment } from "@/hooks/useFulfillmentModules";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { applyAuthorityReviews, parseAuthorityGraph, type AuthorityMapRaw } from "@/lib/fulfillment/authority";
import { toCoverageState } from "@/lib/fulfillment/buyerQuestionMap";
import type { AiOverview } from "@/lib/fulfillment/aiVisibility";
import { reportingSchema } from "@/lib/reportingApi";
import type { PulseData } from "./types";
import { authorityRows, displayLabel, publicUrl, pulseGraph } from "./graph";
export { authorityRows, publicUrl } from "./graph";

// Staff only. Use the signed-in user's RLS for every read. Allowlist what can
// enter a snapshot, even when an existing read RPC returns extra metadata.
const clean = (text: string | null) => text?.trim().replace(/\s+/g, " ") || "";
const iso = (date: Date) => date.toISOString().slice(0, 10);

async function questions(id: string): Promise<PulseData["questions"]> {
  const [stages, rows, links] = await Promise.all([
    supabase.from("buyer_journey_stages").select("key,label"),
    fetchAllRows((a, b) => supabase.from("buyer_question_current")
      .select("id,question_text,coverage_state,stage_key").eq("client_id", id).eq("status", "active")
      .order("created_at").order("id").range(a, b)),
    fetchAllRows((a, b) => supabase.from("buyer_question_pages")
      .select("question_id,page_id").eq("client_id", id).eq("relation_state", "verified")
      .eq("relation_type", "answers").order("question_id").order("page_id").range(a, b)),
  ]);
  if (stages.error) throw stages.error;
  const labels = new Map(stages.data.map(s => [s.key, s.label]));
  const urls = new Map<string, string>();
  const pageIds = [...new Set(links.map(l => l.page_id))];
  for (let i = 0; i < pageIds.length; i += 100) {
    const { data, error } = await supabase.from("website_pages").select("id,url")
      .eq("client_id", id).in("id", pageIds.slice(i, i + 100)).eq("http_status", 200);
    if (error) throw error;
    for (const page of data) {
      const url = publicUrl(page.url);
      if (url) urls.set(page.id, url);
    }
  }
  const pages = new Map(links.filter(l => urls.has(l.page_id)).map(l => [l.question_id, urls.get(l.page_id)]));
  return rows.flatMap(row => {
    const question = clean(row.question_text);
    const coverage = toCoverageState(row.coverage_state);
    const page = coverage === "adequate" ? pages.get(row.id) : undefined;
    return question ? [{ question, stage: labels.get(row.stage_key) || "Unstaged", coverage, page }] : [];
  });
}

type Search = Pick<Tables<"serp_snapshots">, "keyword" | "location" | "device" | "search_engine" | "locale" | "position" | "snapshot_date" | "data_source">;
type Run = Pick<Tables<"local_rank_runs">, "id" | "keyword" | "grid_key" | "grid_rows" | "grid_cols" | "points_recorded" | "gbp_profile_id" | "snapshot_date" | "collector">;
type Point = Pick<Tables<"local_rank_grid_points">, "run_id" | "maps_position">
  & Partial<Pick<Tables<"local_rank_grid_points">, "row_index" | "col_index" | "lat" | "lng">>;
type Rank = PulseData["ranks"][number];
type Reading = Omit<Rank, "current"> & { current: number | null };

// Latest two different dates of the exact same measurement. A missing
// position is neither a zero nor an improvement over a previous rank.
function comparisons(observations: { key: string; rank: Reading }[]): Rank[] {
  const found = new Map<string, Reading>();
  for (const { key, rank } of observations.sort((a, b) => b.rank.date.localeCompare(a.rank.date))) {
    const latest = found.get(key);
    if (!latest) found.set(key, rank);
    else if (!latest.previousDate && rank.date < latest.date) {
      // Stop at the previous day even if the position was missing.
      latest.previous = rank.current ?? undefined;
      latest.previousDate = rank.date;
    }
  }
  return [...found.values()].filter((r): r is Rank => r.current != null);
}

export function searchRanks(rows: Search[]): Rank[] {
  return comparisons(rows.filter(r => clean(r.keyword) && clean(r.search_engine).toLowerCase() === "google").map(r => ({
    key: JSON.stringify([clean(r.keyword).toLowerCase(), r.location, r.device, r.locale, r.data_source]),
    rank: {
      keyword: clean(r.keyword), location: [r.location, r.device].filter(Boolean).join(" · ") || "Unspecified",
      date: r.snapshot_date, channel: "Search", current: r.position > 0 ? r.position : null,
    },
  })));
}

export function mapRanks(runs: Run[], points: Point[], locations: Map<string, string>, mainlandUS = new Set<string>()): Rank[] {
  const counts = new Map<string, { total: number; top: number; raw: Point[] }>();
  for (const p of points) {
    const count = counts.get(p.run_id) ?? { total: 0, top: 0, raw: [] as Point[] };
    count.raw.push(p);
    count.total++;
    if (p.maps_position !== null && p.maps_position >= 1 && p.maps_position <= 3) count.top++;
    counts.set(p.run_id, count);
  }
  const rows = comparisons(runs.flatMap(r => {
    const count = counts.get(r.id);
    if (!count || count.total !== r.points_recorded || count.total !== r.grid_rows * r.grid_cols) return [];
    // Same target suffix as runTargetLabel in the local SEO module.
    const tail = /:([0-9a-f]{8})$/.exec(r.grid_key)?.[1];
    // A reversed longitude sign can put every check on another continent.
    // Exclude such a run entirely, including from comparisons and summaries.
    if (mainlandUS.has(r.gbp_profile_id || tail) && count.raw.some(p =>
      (p.lng != null && (p.lng > -65 || p.lng < -126)) || (p.lat != null && (p.lat < 23 || p.lat > 50)))) return [];
    const grid = projectGrid(r.grid_rows, r.grid_cols, count.raw, count.top);
    if (!grid && count.raw.some(p => p.row_index != null || p.col_index != null)) {
      const cells = new Set(count.raw.map(p => p.row_index + "," + p.col_index));
      if (cells.size !== count.total || count.raw.some(p => !Number.isInteger(p.row_index) ||
        !Number.isInteger(p.col_index) || p.row_index < 0 || p.row_index >= r.grid_rows ||
        p.col_index < 0 || p.col_index >= r.grid_cols)) return [];
    }
    const location = locations.get(r.gbp_profile_id) || locations.get(tail) || "Local grid";
    return [{
      key: JSON.stringify([clean(r.keyword).toLowerCase(), r.grid_key, r.gbp_profile_id, r.collector, count.total]),
      rank: { keyword: clean(r.keyword), location, date: r.snapshot_date, channel: "Maps", current: count.top, points: count.total, grid },
    }];
  }));
  // One target can be measured from multiple centers. Keep distinct readings
  // visible without exposing the private grid key or the center coordinates.
  const byTarget = new Map<string, Rank[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.keyword, row.location]);
    if (!byTarget.has(key)) byTarget.set(key, []);
    byTarget.get(key).push(row);
  }
  for (const group of byTarget.values()) {
    if (group.length < 2) continue;
    const longitude = (row: Rank) => row.grid
      ? row.grid.cells.reduce((sum, p) => sum + p[1], 0) / row.grid.cells.length : 0;
    group.sort((a,b) => longitude(a) - longitude(b));
    const split = group.length === 2 && group.every(r => r.grid) && longitude(group[1]) - longitude(group[0]) > 0.02;
    group.forEach((row, i) => {
      row.location += split ? (i ? " · East grid" : " · West grid") : " · Grid " + (i + 1);
    });
  }
  return rows;
}

async function maps(id: string, today: string): Promise<Rank[]> {
  const [runs, points, profiles, locations] = await Promise.all([
    fetchAllRows<Run>((a, b) => supabase.from("local_rank_runs")
      .select("id,keyword,grid_key,grid_rows,grid_cols,points_recorded,gbp_profile_id,snapshot_date,collector")
      .eq("client_id", id).lte("snapshot_date", today).order("id").range(a, b)),
    fetchAllRows<Point>((a, b) => supabase.from("local_rank_grid_points").select("run_id,row_index,col_index,lat,lng,maps_position")
      .eq("client_id", id).order("id").range(a, b)),
    supabase.from("gbp_profiles").select("id,city,business_name,country,region").eq("client_id", id),
    supabase.from("client_locations").select("id,label,city,state,country").eq("client_id", id),
  ]);
  if (profiles.error || locations.error) throw profiles.error || locations.error;
  const names = new Map<string, string>();
  const mainland = new Set<string>();
  const register = (key: string, country: string, region: string) => {
    if (/^(US|USA|United States)$/i.test(country ?? "") &&
      /^(AL|AZ|AR|CA|CO|CT|DE|DC|FL|Florida|GA|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)$/i.test(region ?? "")) mainland.add(key);
  };
  for (const p of profiles.data) {
    register(p.id, p.country, p.region);
    register(p.id.slice(0, 8), p.country, p.region);
    names.set(p.id, p.city || p.business_name);
    names.set(p.id.slice(0, 8), p.city || p.business_name);
  }
  for (const l of locations.data) {
    register(l.id.slice(0, 8), l.country, l.state);
    names.set(l.id.slice(0, 8), l.label || l.city);
  }
  return mapRanks(runs, points, names, mainland);
}

async function authority(id: string) {
  // Read only the revision fields needed by the existing verification rule.
  const revisions = (table: "authority_entity_profiles" | "authority_memberships" | "authority_credentials" |
    "business_citations" | "maps_listings" | "media_features") => fetchAllRows((a, b) =>
    supabase.from(table).select("id,source_url,updated_at,verified_by,verification_status")
      .eq("client_id", id).order("id").range(a, b));
  const rpc = supabase as typeof supabase & {
    rpc(name: "fulfillment_authority_ai_reviews", args: { _client_id: string }): PromiseLike<{ data: unknown; error: unknown }>;
  };
  const [result, receipts, profiles, memberships, credentials, citations, mapsListings, mediaFeatures, entities] = await Promise.all([
    supabase.rpc("fulfillment_authority_graph", { _client_id: id }),
    rpc.rpc("fulfillment_authority_ai_reviews", { _client_id: id }),
    revisions("authority_entity_profiles"), revisions("authority_memberships"), revisions("authority_credentials"),
    revisions("business_citations"), revisions("maps_listings"), revisions("media_features"),
    fetchAllRows((a, b) => supabase.from("authority_entities")
      .select("id,name,role_title,entity_type,source_url,updated_at,verified_by,verification_status")
      .eq("client_id", id).eq("status", "active").order("name").order("id").range(a, b)),
  ]);
  if (result.error) throw result.error;
  // applyAuthorityReviews uses only revision fields and checks each receipt
  // against the row and source before marking a graph node AI verified.
  const { graph } = applyAuthorityReviews({
    graph: parseAuthorityGraph(result.data), profiles, memberships, credentials, citations, mapsListings, mediaFeatures,
    entities, backlinks: [], reviews: [], baselines: [], opportunities: [], projects: [],
  } as AuthorityMapRaw, receipts.data);
  const features = new Set(graph.nodes.filter(n => n.kind === "media_feature" && displayLabel(n.label) &&
    (n.state === "verified" || n.state === "ai_verified")).map(n => n.id));
  const experts = entities.filter(e => e.entity_type === "expert" && displayLabel(e.name)).map(e => ({
    name: displayLabel(e.name), role: displayLabel(e.role_title) || undefined,
    features: graph.edges.filter(edge => edge.relation === "featured_in" && edge.source === e.id && features.has(edge.target)).length,
  }));
  const visible = pulseGraph(graph, experts);
  return { graph: visible, authority: authorityRows(visible), experts, missingChecks: !!receipts.error };
}

type Opportunity = Pick<Tables<"authority_opportunities">, "title" | "outlet" | "opportunity_deadline" | "opportunity_stage" | "opportunity_kind" | "opportunity_type">;

// Draft suggestions for the staff queue only. Never send pitch text or contact info.
export function activeMedia(rows: Opportunity[], now: number): PulseData["opportunities"] {
  return rows.flatMap(r => {
    const deadline = r.opportunity_deadline;
    if (deadline && !(Date.parse(deadline) > now)) return [];
    if (!["discovered", "qualified", "proposed", "approved", "in_progress"].includes(r.opportunity_stage)) return [];
    if (r.opportunity_type !== "media_feature" && !["media_query", "podcast", "byline", "speaking"].includes(r.opportunity_kind)) return [];
    const title = clean(r.title);
    return title ? [{ title, outlet: clean(r.outlet) || undefined, deadline: deadline || undefined }] : [];
  });
}

export function periods(now: Date) {
  const ago = (n: number) => iso(new Date(now.getTime() - n * 86400000));
  const from = ago(30), to = ago(1);
  const label = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return { from, to, start: ago(60), period: label.format(new Date(from)) + " – " + label.format(new Date(to)) };
}

type Funnel = { lead_date: string; total_count: number; reached_sql_count: number };
export function metrics(rows: Funnel[], { from, to, start, period }: ReturnType<typeof periods>): PulseData["metrics"] {
  const now = rows.filter(r => r.lead_date >= from && r.lead_date <= to);
  const before = rows.filter(r => r.lead_date >= start && r.lead_date < from);
  if (!now.length) return [];
  const metric = (label: string, key: keyof Omit<Funnel, "lead_date">) => {
    const sum = (set: Funnel[]) => set.reduce((n, r) => n + Number(r[key]), 0);
    return { label, period, value: sum(now), previous: before.length ? sum(before) : undefined };
  };
  const qualified = metric("Sales-qualified leads", "reached_sql_count");
  // Some clients only track inquiries. Avoid presenting an unused funnel stage as a result.
  return [metric("Leads", "total_count"), ...(qualified.value || qualified.previous ? [qualified] : [])];
}

export async function fetchPulseSources(clientId: string, live?: { enabled: ReadonlySet<string>; now: Date }): Promise<{ data: PulseData; unavailable: string[] }> {
  const data: PulseData = { questions: [], authority: [], experts: [], opportunities: [], ranks: [], metrics: [] };
  const unavailable: string[] = [];
  const now = live?.now ?? new Date(), today = iso(now), range = periods(now);
  const enabled = live?.enabled ?? new Set((await fetchFulfillment(clientId)).modules.filter(m => m.entitled).map(m => m.key));
  const read = async (name: string, task: () => Promise<void>) => {
    try { await task(); } catch { unavailable.push(name); }
  };
  await Promise.all([
    enabled.has("aeo") && read("Buyer questions", async () => { data.questions = await questions(clientId); }),
    enabled.has("authority") && read("Authority and experts", async () => {
      const a = await authority(clientId);
      data.graph = a.graph;
      data.authority = a.authority;
      data.experts = a.experts;
      if (a.missingChecks) unavailable.push("AI source checks");
    }),
    !live && enabled.has("authority") && read("Media opportunities", async () => {
      const rows = await fetchAllRows<Opportunity>((a, b) => supabase.from("authority_opportunities")
        .select("title,outlet,opportunity_deadline,opportunity_stage,opportunity_kind,opportunity_type")
        .eq("client_id", clientId).order("opportunity_deadline").order("id").range(a, b));
      data.opportunities = activeMedia(rows, now.getTime());
    }),
    enabled.has("local_seo") && read("Google Maps", async () => { data.ranks.push(...await maps(clientId, today)); }),
    enabled.has("seo") && read("Search rankings", async () => {
      const rows = await fetchAllRows<Search>((a, b) => supabase.from("serp_snapshots")
        .select("keyword,location,device,search_engine,locale,position,snapshot_date,data_source")
        .eq("client_id", clientId).ilike("search_engine", "google").lte("snapshot_date", today).order("id").range(a, b));
      data.ranks.push(...searchRanks(rows));
    }),
    !live && enabled.has("ai_visibility") && read("AI visibility", async () => {
      const { data: overview, error } = await supabase.rpc("fulfillment_ai_visibility_overview", {
        _client_id: clientId, _from: range.from, _to: range.to,
      });
      if (error) throw error;
      const { summary, client_id } = overview as unknown as AiOverview;
      if (client_id !== clientId) throw new Error("Invalid overview");
      if (summary.valid_responses > 0) data.ai = {
        checks: summary.valid_responses, mentions: summary.brand_mentions, period: range.period,
      };
    }),
    !live && read("Lead reporting", async () => {
      const rows = await fetchAllRows<Funnel>((a, b) => reportingSchema().from("v_lead_funnel")
        .select("lead_date,total_count,reached_sql_count").eq("client_id", clientId)
        .gte("lead_date", range.start).lte("lead_date", range.to)
        .order("lead_date").order("source").order("channel").range(a, b));
      data.metrics = metrics(rows, range);
    }),
  ]);
  data.ranks.sort((a, b) => b.date.localeCompare(a.date) || a.keyword.localeCompare(b.keyword) || a.location.localeCompare(b.location));
  return { data, unavailable: unavailable.sort() };
}
