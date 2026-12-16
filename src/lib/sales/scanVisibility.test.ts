import { describe, expect, it, vi } from "vitest";
import { locationsFromGrid } from "./locations";
import { scanVisibility, type ScanInput } from "./scanVisibility";

const input: ScanInput = {
  placeId: "ChIJOffice123", domain: "juniper.example", company: "Juniper Therapy",
  lat: 43.2022, lng: -71.539, spacingM: 1400, market: "Concord, NH",
  keyword: "physical therapy near me", serviceUrl: "https://juniper.example/services/physical-therapy",
  prompts: ["Where can I get PT in Concord, NH?", "Which Concord, NH clinics offer physical therapy?"],
};
const mapPath = "/v3/serp/google/maps/live/advanced";
const searchPath = "/v3/serp/google/organic/live/advanced";
const chatPath = "/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced";
type Fields = Record<string, unknown>;
const place = (n: number, id = "other-" + n) => ({ type: "maps_search", rank_group: n, place_id: id });
const page = (n: number, url = "https://site" + n + ".example") => ({ type: "organic", rank_group: n, url });
const maps = (items: Fields[]) => ({ type: "maps", items, items_count: items.length });
const organic = (items: Fields[]) => ({ type: "organic", items, items_count: items.length });
const chat = (markdown: string) => ({ location_code: 2840, markdown });

function provider(replace?: (index: number) => Fields | undefined) {
  let index = 0;
  return vi.fn(async (path: string, [data]: Fields[]) => {
    const i = index++;
    const result = replace?.(i) ?? (path === mapPath
      ? maps([{ type: "maps_paid_item", place_id: input.placeId, rank_group: 1 },
        { ...place(1), domain: input.domain }, place(i + 2, input.placeId)])
      : path === searchPath
        ? organic([{ type: "paid", url: input.serviceUrl }, page(1, "https://juniper.example/"),
          page(8, "https://www.juniper.example/services/physical-therapy/?utm_source=google#services")])
        : i === 10 ? chat("**Juniper Therapy** and [JUNIPER THERAPY](https://juniper.example) are the same clinic.")
          : { ...chat("Try [Juniper TherapyOne](https://other.example/juniper-therapy)."),
            search_results: [{ title: input.company }], sources: [{ title: input.company }] });
    return {
      status_code: 20000, tasks_error: 0, tasks: [{
        status_code: 20000, id: "task-" + i, data,
        result: [{ keyword: decodeURIComponent(String(data.keyword)), language_code: "en",
          check_url: "https://google.com/search?q=example", datetime: "2026-12-16 13:00:00 +00:00", ...result }],
      }],
    };
  });
}

describe("Outbound visibility measurements", () => {
  it("ties rankings to the exact office and page, counts a name once per answer and keeps evidence", async () => {
    const call = provider();
    const result = await scanVisibility(input, call);
    const locations = locationsFromGrid(input.lat, input.lng, input.spacingM);
    expect(result).toMatchObject({ map_coordinates: locations, maps: "2,3,4,5,6,7,8,9,10", organic: 8, mentions: 1, prompts: 2 });
    expect(call).toHaveBeenCalledTimes(12);
    locations.split("\n").forEach((point, i) => expect(call.mock.calls[i]).toEqual([mapPath, [{
      language_code: "en", keyword: input.keyword, device: "mobile", os: "ios", location_coordinate: point + ",15z",
      depth: 100, search_this_area: false, search_places: false,
    }]]));
    expect(call.mock.calls[9]).toMatchObject([searchPath, [{ location_coordinate: "43.2022,-71.539,200", depth: 10 }]]);
    expect(call.mock.calls[10]).toEqual([chatPath, [{
      keyword: input.prompts[0], language_code: "en", location_code: 2840, force_web_search: true,
    }]]);
    for (const entry of [input.market, input.keyword, input.serviceUrl, input.placeId, ...input.prompts, "task-11", "https://google.com"]) {
      expect(result.evidence).toContain(entry);
    }
    expect(result.opportunity).toContain("Maps");
    expect(result.recommendation).toContain("Google Business Profile");
  });

  it("allows a measured absence only over a complete set of distinct unpaid results", async () => {
    const call = provider(i => i === 0 ? maps(Array.from({ length: 100 }, (_, j) => place(j + 1)))
      : i === 9 ? organic([page(1, input.serviceUrl + "?location=other"), ...Array.from({ length: 9 }, (_, j) => page(j + 2))])
        : undefined);
    const result = await scanVisibility(input, call);
    expect(result).toMatchObject({ maps: "X,3,4,5,6,7,8,9,10", organic: 11 });
    expect(result.evidence).toContain("outside 10");
  });

  it("uses the measured gap for advice and does not invent a weakness on strong results", async () => {
    const run = (rank: number, text: string) => scanVisibility(input, provider(i => i < 9
      ? maps([place(1, input.placeId)]) : i === 9 ? organic([page(rank, input.serviceUrl)]) : chat(text)));
    expect((await run(7, input.company)).opportunity).toContain("service page");
    expect((await run(1, "Another office.")).opportunity).toContain("ChatGPT");
    expect((await run(1, input.company)).opportunity).toContain("no visibility gap");
  });

  it.each([
    [0, maps([])], [0, maps([place(1)])], [0, maps([place(1, input.placeId), place(2, input.placeId)])],
    [2, maps([place(1.5, input.placeId)])], [2, { ...maps([place(2, input.placeId)]), items_count: 2 }],
    [3, { ...maps([place(1, input.placeId)]), keyword: "something else" }],
    [3, { ...maps([place(1, input.placeId)]), spell: { keyword: "something else" } }],
    [9, organic([page(1, "https://juniper.example/")])],
    [9, organic(Array.from({ length: 10 }, () => page(1)))],
    [10, { location_code: 2840, search_results: [{ title: input.company }] }],
    [10, chat("   ")], [11, { location_code: 2124, markdown: "Nearby options" }],
  ] as const)("stops at invalid result %i without returning a partial report (%#)", async (index, result) => {
    const call = provider(i => i === index ? result : undefined);
    await expect(scanVisibility(input, call)).rejects.toThrow();
    expect(call).toHaveBeenCalledTimes(index + 1);
  });

  it.each([
    { status_code: 40200 }, { status_code: 20000, tasks: [{ status_code: 40102, result: [] }] },
    { status_code: 20000, tasks: [{ id: "wrong", status_code: 20000, data: { location_coordinate: "0,0,15z" },
      result: [{ keyword: input.keyword, ...maps([place(1, input.placeId)]) }] }] },
  ])("rejects a failed or mismatched task without retrying it (%#)", async payload => {
    const call = vi.fn(async () => payload);
    await expect(scanVisibility(input, call)).rejects.toThrow();
    expect(call).toHaveBeenCalledOnce();
  });

  it("propagates a budget stop without another request", async () => {
    const call = vi.fn(async () => { throw new Error("Budget exhausted"); });
    await expect(scanVisibility(input, call)).rejects.toThrow("Budget exhausted");
    expect(call).toHaveBeenCalledOnce();
  });

  it("validates all inputs before the first paid request", async () => {
    const call = provider();
    for (const patch of [{ lat: 100 }, { serviceUrl: "https://unrelated.example/service" },
      { placeId: "" }, { prompts: [] }, { prompts: ["Where is Juniper Therapy?"] },
      { prompts: ["Who offers PT?", "who offers PT"] }]) {
      await expect(scanVisibility({ ...input, ...patch }, call)).rejects.toThrow();
    }
    expect(call).not.toHaveBeenCalled();
  });
});
