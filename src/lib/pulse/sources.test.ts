import { describe, expect, it, vi } from "vitest";
import { fetchFulfillment } from "@/hooks/useFulfillmentModules";
import { supabase } from "@/integrations/supabase/client";
import { EMPTY_GRAPH } from "@/lib/fulfillment/authority";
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
