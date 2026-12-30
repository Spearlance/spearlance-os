import { describe, expect, it, vi } from "vitest";
import {
  GRID_SIZES,
  SEARCH_COST_USD,
  fetchListing,
  findListings,
  gridKey,
  gridSpots,
  listingHours,
  townAt,
  locateBusiness,
  matchBusiness,
  measureGrid,
  positionOf,
  rankOf,
  type Business,
  type MapsItem,
} from "../../../../supabase/functions/_shared/fulfillment/localRankGrid";
import { RANK_GRID_SIZES, parseCentre, rankRunCostLabel } from "../localSeo";

const CREDS = { login: "someone", password: "secret" };
const item = (place_id: string, rank_group: number, over: Partial<MapsItem> = {}): MapsItem => ({
  type: "maps_search",
  place_id,
  rank_group,
  ...over,
});
const BUSINESS: Business = {
  business_name: "Acme Roofing, LLC",
  address_line1: "1 Main St",
  city: "Concord",
  region: "NH",
  postal_code: "03301",
  country: "US",
  phone: "(603) 555-0100",
  website_url: "https://www.acme.test/about",
  google_place_id: null,
};
const answer = (items: MapsItem[] | null, code = 20000, status = 200) =>
  new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: code, cost: code === 20000 ? 0.002 : 0, result: items && [{ items }] }] }), { status });
const fetcher = (reply: (task: Record<string, unknown>) => Response | Promise<Response>) =>
  vi.fn(async (_url: unknown, init?: RequestInit) => reply(JSON.parse(String(init?.body))[0])) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

describe("grid geometry", () => {
  it("puts north at the top, west on the left and the centre in the middle", () => {
    const spots = gridSpots(3, 1000, 43.2, -71.5);
    expect(spots).toHaveLength(9);
    expect(spots[4]).toEqual({ row: 1, col: 1, lat: 43.2, lng: -71.5 });
    expect(spots[0].lat).toBeGreaterThan(43.2);
    expect(spots[0].lng).toBeLessThan(-71.5);
    // 1 km north is about 0.00898 degrees; 1 km east is wider in degrees away from the equator.
    expect(spots[1].lat - 43.2).toBeCloseTo(0.00898, 4);
    expect(spots[5].lng + 71.5).toBeCloseTo(0.01232, 4);
  });

  it("names the grid within the database's rules", () => {
    expect(gridKey(5, 1600, 43.2081, -71.5376, "5eed0000-0000-4000-8000-000000000601")).toMatch(/^[A-Za-z0-9._:@,/+-]{1,120}$/);
  });

  it("offers the sizes and price the API uses", () => {
    expect([...RANK_GRID_SIZES]).toEqual([...GRID_SIZES]);
    expect(rankRunCostLabel(7)).toBe(`about $${(49 * SEARCH_COST_USD).toFixed(2)}`);
  });

  it("reads a typed centre and refuses nonsense", () => {
    expect(parseCentre("43.2081, -71.5376")).toEqual({ lat: 43.2081, lng: -71.5376 });
    expect(parseCentre("Concord NH")).toBeNull();
    expect(parseCentre("95, 10")).toBeNull();
  });
});

describe("finding the business", () => {
  it("ranks by place id and ignores paid results", () => {
    const items = [item("a", 1, { type: "maps_paid_item" }), item("b", 1), item("a", 2)];
    expect(rankOf(items, "a")).toBe(2);
    expect(rankOf(items, "zzz")).toBeNull();
  });

  it("looks a recorded place id up directly, in any country, and accepts no other listing", async () => {
    const tasks: Record<string, unknown>[] = [];
    const f = fetcher((task) => {
      tasks.push(task);
      return answer([{ type: "google_business_info", place_id: "x", latitude: 1, longitude: 2 }]);
    });
    const business = { ...BUSINESS, country: "FR" };
    expect((await locateBusiness(CREDS, { ...business, google_place_id: "x" }, f)).matches).toHaveLength(1);
    expect((await locateBusiness(CREDS, { ...business, google_place_id: "y" }, f)).matches).toEqual([]);
    expect(tasks.map((t) => t.keyword)).toEqual(["place_id:x", "place_id:y"]);
  });

  it("matches on website, phone or exact name, never on a similar name", () => {
    expect(matchBusiness([item("x", 1, { domain: "www.acme.test" })], BUSINESS)).toHaveLength(1);
    expect(matchBusiness([item("x", 1, { phone: "+1603-555-0100" })], BUSINESS)).toHaveLength(1);
    expect(matchBusiness([item("x", 1, { title: "ACME Roofing LLC" })], BUSINESS)).toHaveLength(1);
    expect(matchBusiness([item("x", 1, { title: "Acme Roofing of Boston" })], BUSINESS)).toEqual([]);
  });

  it("narrows several locations by city and otherwise returns them all", () => {
    const concord = item("x", 1, { domain: "acme.test", address: "1 Main St, Concord, NH" });
    const dover = item("y", 2, { domain: "acme.test", address: "2 Elm St, Dover, NH" });
    expect(matchBusiness([dover, concord], BUSINESS)).toEqual([concord]);
    expect(matchBusiness([dover, concord], { ...BUSINESS, city: null })).toHaveLength(2);
  });

  it("does not take Google's placeholder in the Pacific for a position", () => {
    expect(positionOf(item("x", 1, { latitude: 43.2, longitude: -71.5 }))).toEqual({ lat: 43.2, lng: -71.5 });
    expect(positionOf(item("x", 1, { latitude: 46.423669, longitude: -129.9427086 }))).toBeNull();
    expect(positionOf(item("x", 1))).toBeNull();
  });

  it("does not search, or charge, for a country it cannot target", async () => {
    const f = fetcher(() => answer([]));
    expect(await locateBusiness(CREDS, { ...BUSINESS, country: "FR" }, f)).toEqual({ matches: [], cost: 0 });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("measuring", () => {
  const spots = gridSpots(5, 1000, 43.2, -71.5);

  it("runs one search per point and adds up the cost", async () => {
    const f = fetcher(() => answer([item("a", 1), item("b", 2)]));
    const result = await measureGrid(CREDS, "roofer", "b", spots, f);
    expect(f).toHaveBeenCalledTimes(25);
    expect(result).toMatchObject({ failed: 0, cost: 0.05, error: null });
    expect(result.points.every((p) => p.rank === 2)).toBe(true);
    expect(result.points.map((p) => [p.row, p.col])).toEqual(spots.map((p) => [p.row, p.col]));
  });

  it("keeps the first 20 listings of each point and marks the client's", async () => {
    const f = fetcher(() => answer([item("a", 1, { title: "Rival" }), item("b", 2, { title: "Us" }), item("c", 21, { title: "Far" }), item("d", 3)]));
    const { listings } = await measureGrid(CREDS, "roofer", "b", spots.slice(0, 1), f);
    expect(listings).toHaveLength(1);
    expect(listings[0].items.map((i) => [i.position, i.title, i.is_target])).toEqual([[1, "Rival", false], [2, "Us", true]]);
  });

  it("searches from the point itself and is not limited to the visible map", async () => {
    const tasks: Record<string, unknown>[] = [];
    const f = fetcher((task) => {
      tasks.push(task);
      return answer([]);
    });
    await measureGrid(CREDS, "roofer", "a", [{ row: 0, col: 0, lat: 43.2, lng: -71.5 }], f);
    expect(tasks).toEqual([expect.objectContaining({ keyword: "roofer", location_coordinate: "43.2,-71.5,15z", search_this_area: false })]);
  });

  it("keeps not found apart from not measured", async () => {
    let n = 0;
    const f = fetcher(() => {
      n += 1;
      if (n === 1) return answer(null, 40102);
      if (n === 2) return answer(null, 50000);
      if (n === 3) throw new Error("network");
      return answer([item("a", 4)]);
    });
    const result = await measureGrid(CREDS, "roofer", "a", spots, f);
    expect(f).toHaveBeenCalledTimes(25);
    expect(result.points).toHaveLength(23);
    expect(result.failed).toBe(2);
    expect(result.points.filter((p) => p.rank === null)).toHaveLength(1);
  });

  it("stops at once when the balance is empty", async () => {
    const f = fetcher(() => answer(null, 40200, 402));
    const result = await measureGrid(CREDS, "roofer", "a", gridSpots(9, 1000, 43.2, -71.5), f);
    expect(f.mock.calls.length).toBeLessThanOrEqual(12);
    expect(result.points).toEqual([]);
    expect(result.error?.message).toMatch(/balance/);
  });
});

describe("townAt", () => {
  const at = { lat: 30.3322, lng: -81.6556 };
  const place = (city: string | null, lat: number, address: string | null) =>
    item("x", 1, { latitude: lat, longitude: -81.6556, address, address_info: { city, region: "Florida" } });
  it("is the town of the nearest listing that has one", () => {
    const far = place("Orange Park", 30.4, "1 A St, Orange Park, FL 32073");
    expect(townAt(at, [far, place(null, 30.3322, null), place("Jacksonville", 30.34, "2 B St, Jacksonville, FL 32207")])).toBe("Jacksonville, FL");
    expect(townAt(at, [place("Jacksonville", 30.34, null)])).toBe("Jacksonville, Florida");
  });
  it("is left open when nothing is near", () => {
    expect(townAt(at, [place("Ocala", 29.18, "Ocala, FL 34470")])).toBeNull();
  });
});

describe("Google listings", () => {
  it("looks one up by Place ID and ignores any other listing returned", async () => {
    const tasks: Record<string, unknown>[] = [];
    const f = fetcher((task) => {
      tasks.push(task);
      return answer([item("other", 1), item("a", 2, { title: "Acme" })]);
    });
    expect((await fetchListing(CREDS, "a", f)).listing?.title).toBe("Acme");
    expect(tasks[0].keyword).toBe("place_id:a");
    expect((await fetchListing(CREDS, "missing", f)).listing).toBeNull();
  });

  it("searches the whole country, not the visible map", async () => {
    const tasks: Record<string, unknown>[] = [];
    const f = fetcher((task) => {
      tasks.push(task);
      return answer([item("a", 1)]);
    });
    expect((await findListings(CREDS, "Acme Concord NH", "CA", f)).listings).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ keyword: "Acme Concord NH", location_code: 2124, search_this_area: false });
  });

  it("turns Google's hours into ours, and leaves unknown hours unknown", () => {
    const nine = { open: { hour: 8, minute: 0 }, close: { hour: 17, minute: 30 } };
    const hours = listingHours(item("a", 1, { work_time: { work_hours: { timetable: { monday: [nine], sunday: null } } } } as Partial<MapsItem>));
    expect(hours).toMatchObject({ mon: [{ open: "08:00", close: "17:30" }], sun: "closed" });
    expect(listingHours(item("a", 1))).toBeNull();
  });
});
