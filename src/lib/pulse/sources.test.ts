import { describe, expect, it, vi } from "vitest";
import { fetchFulfillment } from "@/hooks/useFulfillmentModules";
import { supabase } from "@/integrations/supabase/client";
import { EMPTY_GRAPH, type AuthorityGraph } from "@/lib/fulfillment/authority";
import { buildReport, initialSettings, type Section } from "./model";
import { pulseGraph } from "./graph";
import { activeMedia, authorityRows, fetchPulseSources, mapRanks, metrics, periods, publicUrl, searchRanks } from "./sources";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("@/hooks/useFulfillmentModules", () => ({ fetchFulfillment: vi.fn() }));
vi.mock("@/lib/reportingApi", () => ({ reportingSchema: () => { throw new Error("No access"); } }));

describe("Pulse source projection", () => {
  it("counts Maps top-three points, including misses in the denominator, comparing only complete matching grids", () => {
    const base = { keyword: "coffee", collector: "provider", grid_key: "grid:12345678", grid_rows: 2, grid_cols: 2,
      points_recorded: 4, gbp_profile_id: null, snapshot_date: "2026-05-18" };
    const points = (run_id: string, ...ranks: (number | null)[]) => ranks.map(maps_position => ({ run_id, maps_position }));
    const rows = mapRanks([
      { ...base, id: "past", snapshot_date: "2026-05-01" },
      { ...base, id: "now" }, { ...base, id: "other", grid_key: "different:12345678" },
      { ...base, id: "partial" },
    ], [...points("now", 1, 3, 4, null), ...points("past", null, 4, 10, null),
      ...points("other", 2, 2, 2, 1), ...points("partial", 1)], new Map([["12345678", "Central"]]));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ channel: "Maps", location: "Central · Grid 1", points: 4, current: 2, previous: 0, previousDate: "2026-05-01" });
    expect(rows[1]).toMatchObject({ location: "Central · Grid 2", current: 4 });
    expect(rows[1].previous).toBeUndefined();
  });

  it("separates devices and days and never converts missing Search readings to wins", () => {
    const base = { keyword: "books", search_engine: "Google", locale: "en", device: "mobile", location: "Concord",
      position: 8, snapshot_date: "2026-05-02", data_source: "test" };
    const rows = searchRanks([base, base, { ...base, position: 11, snapshot_date: "2026-05-01" },
      { ...base, device: "desktop", position: 2 }, { ...base, location: "Elsewhere", position: null }]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ current: 8, previous: 11 });
    expect(rows[1].previous).toBeUndefined();
  });

  it("excludes proposals, private projects, evidence and URLs with credentials or query parameters", () => {
    const base = { id: "a", kind: "profile", subtype: null, label: "Example", state: "ai_verified" as const,
      url: "https://example.org/profile", reviewNote: "Internal", evidenceUrl: "https://example.org/private" };
    const rows = authorityRows({ ...EMPTY_GRAPH, nodes: [base, { ...base, state: "proposed" }, { ...base, kind: "project" },
      { ...base, kind: "opportunity" }, { ...base, id: "b", state: "unverified" }] });
    expect(rows).toEqual([{ group: "Profiles", name: "Example", verified: true, url: base.url },
      { group: "Profiles", name: "Example", verified: false }]);
    for (const url of ["https://u:p@example.com", "javascript:void(0)", "https://example.com/?code=x", "https://example.com/#token"]) {
      expect(publicUrl(url)).toBeUndefined();
    }
  });

  it("keeps only active, in-date media suggestions and strips staff notes", () => {
    const base = { opportunity_type: "media_feature", title: "Quote request", outlet: "Trade journal",
      opportunity_kind: null, opportunity_stage: "proposed", opportunity_deadline: null, internal_notes: "Private" };
    expect(activeMedia([base, { ...base, opportunity_deadline: "2026-01-01T00:00:00Z" },
      { ...base, opportunity_stage: "dismissed" }, { ...base, opportunity_type: "citation" }], Date.UTC(2026, 0, 1)))
      .toEqual([{ title: base.title, outlet: base.outlet }]);
  });

  it("compares adjacent complete 30-day windows and leaves missing baselines blank", () => {
    const range = periods(new Date("2026-01-02T00:05:00Z"));
    expect(range).toMatchObject({ from: "2025-12-03", to: "2026-01-01", start: "2025-11-03" });
    const now = { lead_date: range.from, total_count: 3, reached_sql_count: 1 };
    expect(metrics([], range)).toEqual([]);
    expect(metrics([now], range)[0].previous).toBeUndefined();
    expect(metrics([now, { ...now, lead_date: range.to }, { ...now, lead_date: range.start },
      { ...now, lead_date: "2026-01-02" }], range)[0]).toMatchObject({ value: 6, previous: 3 });
  });

  it("gates reads on entitlement, keeps independent successes and exposes no raw RPC details", async () => {
    vi.mocked(fetchFulfillment).mockResolvedValue({ modules: [{ key: "ai_visibility", entitled: true },
      { key: "authority", entitled: false }] } as Awaited<ReturnType<typeof fetchFulfillment>>);
    vi.mocked(supabase.rpc).mockResolvedValue({ data: { client_id: "one", summary: { valid_responses: 10, brand_mentions: 2 },
      costs: ["internal"] }, error: null } as never);
    const { data, unavailable } = await fetchPulseSources("one");
    expect(supabase.from).not.toHaveBeenCalled();
    expect(supabase.rpc).toHaveBeenCalledWith("fulfillment_ai_visibility_overview", expect.objectContaining({ _client_id: "one" }));
    expect(unavailable).toEqual(["Lead reporting"]);
    expect(data.ai).toEqual({ checks: 10, mentions: 2, period: expect.any(String) });
    expect((await fetchPulseSources("other")).data.ai).toBeUndefined();
  });
});

describe("Pulse authority snapshots", () => {
  const totals = { backlinks: 12, referringDomains: 6, reviews: 19, averageRating: 4.5, competitorListings: 1, private: "private totals" };
  const profile = { id: "staff-profile", kind: "profile", subtype: "social", label: "LinkedIn", state: "ai_verified" as const,
    url: "https://example.org/profile", reviewNote: "private memo", evidenceUrl: "https://example.org/private", reviewedAt: "2026-01-01" };
  const graph: AuthorityGraph = {
    rootId: "staff-business",
    nodes: [
      { ...profile, id: "staff-business", kind: "entity", subtype: "business", label: "Clinic" },
      { ...profile, id: "staff-expert", kind: "entity", subtype: "expert", label: "Dr. Lee", state: "verified" },
      profile,
      { ...profile, id: "staff-citation", kind: "citation", label: "Directory", state: "unverified" },
      { ...profile, id: "staff-feature", kind: "media_feature", label: "Journal", url: "https://drive.google.com/private" },
      { ...profile, id: "staff-member", kind: "membership", label: "Society", url: "https://example.org/society" },
      { ...profile, id: "staff-credential", kind: "credential", label: "License", url: "https://example.org/license" },
      { ...profile, id: "staff-private", kind: "project", label: "private project" },
      { ...profile, id: "staff-old", kind: "entity", subtype: "expert", label: "private former expert" },
      { ...profile, id: "staff-old-profile", label: "private former profile" },
      { ...profile, id: "staff-idea", kind: "opportunity", label: "private opportunity" },
      { ...profile, id: "staff-idea2", state: "proposed", label: "private proposal" },
      { ...profile, id: "staff-contact", label: "private@clinic.org" },
    ],
    edges: [
      { source: "staff-business", target: "staff-expert", relation: "has_expert", state: "verified" },
      { source: "staff-business", target: "staff-citation", relation: "listed_on", state: "unverified" },
      { source: "staff-expert", target: "staff-profile", relation: "has_profile", state: "ai_verified" },
      { source: "staff-expert", target: "staff-feature", relation: "featured_in", state: "ai_verified" },
      { source: "staff-expert", target: "staff-member", relation: "member_of", state: "ai_verified" },
      { source: "staff-expert", target: "staff-credential", relation: "holds", state: "ai_verified" },
      { source: "staff-member", target: "staff-feature", relation: "shared_source", state: "ai_verified" },
      { source: "staff-old", target: "staff-old-profile", relation: "has_profile", state: "verified" },
      { source: "staff-feature", target: "staff-private", relation: "shared_source", state: "ai_verified" },
    ],
    totals,
  };
  const experts = [{ name: "Dr. Lee", features: 1 }];
  const source = { questions: [], ranks: [], metrics: [], experts, graph, opportunities: [], authority: authorityRows(graph) };
  const report = (sections: Section[]) => buildReport("Clinic", source, { ...initialSettings, sections }).data;

  it("preserves hubs, shared sources, verified public URLs and totals, removing all private details", () => {
    const snapshot = report(["Strategy", "Experts"]);
    const safe = snapshot.graph;
    expect(JSON.stringify(snapshot)).not.toMatch(/private|staff-|evidenceUrl|reviewedAt|reviewNote/);
    expect(safe.nodes).toHaveLength(7);
    expect(safe.edges).toHaveLength(7);
    expect(safe.nodes.find(n => n.id === safe.rootId)).toMatchObject({ label:"Clinic", state:"ai_verified" });
    expect(safe.nodes.find(n => n.kind === "citation").url).toBeNull();
    expect(safe.nodes.find(n => n.kind === "membership").url).toBe("https://example.org/society");
    expect(safe.nodes.find(n => n.kind === "credential").url).toBe("https://example.org/license");
    expect(safe.edges.filter(e => e.relation === "shared_source")).toHaveLength(1);
    expect(safe.totals).toMatchObject({ reviews:19, averageRating:4.5, backlinks:12 });
    expect(snapshot.authority).toHaveLength(5);
    expect(pulseGraph(safe, experts)).toEqual(safe);
    expect(graph.nodes[2].reviewNote).toBe("private memo");
  });

  it("removes expert records from both the map and counts when the section is disabled", () => {
    const snapshot = report(["Strategy"]);
    expect(snapshot.graph.nodes.map(n => n.label)).toEqual(["Clinic", "Directory"]);
    expect(snapshot.graph.edges).toHaveLength(1);
    expect(snapshot.authority.map(n => n.name)).toEqual(["Directory"]);
    expect(snapshot.experts).toEqual([]);
    expect(report(["Experts"]).graph).toBeUndefined();
    expect(report(["Experts"]).authority).toEqual([]);
  });

  it("keeps older source lists readable without synthesizing relationships", () => {
    const legacy = { ...source, graph: undefined, authority: [{ group: "Profiles", name: "LinkedIn", verified: true }] };
    const snapshot = buildReport("Clinic", legacy, initialSettings);
    expect(snapshot.data.graph).toBeUndefined();
    expect(snapshot.data.authority).toEqual(legacy.authority);
  });
});

it("excludes a mirrored mainland grid and never treats it as a zero baseline", () => {
  const base = { keyword: "therapy", collector: "maps", grid_key: "run:12345678", grid_rows: 2,
    grid_cols: 2, points_recorded: 4, gbp_profile_id: null, snapshot_date: "2026-12-18" };
  const pts = (run_id: string, west: boolean) => [1,3,5,null].map((maps_position,i) => ({
    run_id, maps_position, row_index: Math.floor(i/2), col_index: i%2, lat:26.4 - Math.floor(i/2)*.01,
    lng: (west ? -80 : 80) + i%2*.01,
  }));
  const rows = mapRanks([{...base,id:"valid"}, {...base,id:"bad", snapshot_date:"2026-12-16"}],
    [...pts("bad",false),...pts("valid",true)], new Map([["12345678","Clinic"]]), new Set(["12345678"]));
  expect(rows).toHaveLength(1);
  expect(rows[0].previous).toBeUndefined();
  expect(rows[0].current).toBe(2);
  expect(rows[0].grid.cells.map(c => c[2])).toEqual([1,3,5,null]);
});
