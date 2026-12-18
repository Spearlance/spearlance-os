import { describe, it, expect } from "vitest";
import { NO_CHOICE, newRecordKey, toNumber, withoutEmpty } from "../localAdsForms";
import {
  addressLines,
  averagePositionLabel,
  bandCounts,
  buildRankGrid,
  canEditPost,
  cellLabel,
  foundShare,
  hoursDayText,
  hoursRows,
  monthLabel,
  postFormSchema,
  postStateInput,
  postTransitions,
  profileFormDefaults,
  profileFormSchema,
  profileInput,
  publishedFormSchema,
  rankBand,
  gridPlace,
  runTargetLabel,
  type LocalRankRun,
  splitList,
  type GbpProfile,
} from "../localSeo";

describe("rank bands", () => {
  it.each([
    [1, "top3"],
    [3, "top3"],
    [4, "top10"],
    [10, "top10"],
    [11, "top20"],
    [20, "top20"],
    [21, "beyond"],
    [100, "beyond"],
  ])("puts position %i in %s", (position, band) => {
    expect(rankBand(position)).toBe(band);
  });

  it("keeps not found apart from not measured", () => {
    expect(rankBand(null)).toBe("not_found");
    expect(rankBand(undefined)).toBe("not_measured");
    expect(rankBand(0)).toBe("not_found");
    expect(rankBand(Number.NaN)).toBe("not_found");
  });

  it("labels a cell in words", () => {
    expect(cellLabel(0, 1, 7)).toBe("Row 1, column 2: position 7");
    expect(cellLabel(2, 0, null)).toBe("Row 3, column 1: not found");
    expect(cellLabel(2, 2, undefined)).toBe("Row 3, column 3: not measured");
  });
});

describe("buildRankGrid", () => {
  const points = [
    { row_index: 0, col_index: 0, lat: 1, lng: 1, maps_position: 2 },
    { row_index: 0, col_index: 1, lat: 1, lng: 1, maps_position: null },
    { row_index: 1, col_index: 0, lat: 1, lng: 1, maps_position: 14 },
    { row_index: 9, col_index: 9, lat: 1, lng: 1, maps_position: 1 },
  ];

  it("lays points out by row and column and leaves unrecorded positions as not measured", () => {
    const grid = buildRankGrid(2, 2, points);
    expect(grid.map((row) => row.map((c) => c.band))).toEqual([
      ["top3", "not_found"],
      ["top20", "not_measured"],
    ]);
    expect(grid[1][0].position).toBe(14);
    expect(bandCounts(grid)).toEqual({ top3: 1, top10: 0, top20: 1, beyond: 0, not_found: 1, not_measured: 1 });
  });

  it("never builds a grid larger than 15 by 15 or smaller than nothing", () => {
    expect(buildRankGrid(40, 40, []).length).toBe(15);
    expect(buildRankGrid(40, 40, [])[0].length).toBe(15);
    expect(buildRankGrid(-1, 3, [])).toEqual([]);
  });
});

describe("runTargetLabel", () => {
  const locations = [
    { id: "68031ba5-f7b7-412f-a45a-21e4a64d6918", label: "Lake Worth", business_name: null, city: "Greenacres", google_place_id: "a" },
    { id: "db2e8e8a-6431-4b64-befc-556ec54d434f", label: "Boca Raton", business_name: null, city: null, google_place_id: "b" },
  ];
  const profiles = [{ id: "g1", business_name: "Acme", city: "Concord" }] as GbpProfile[];
  const run = (over: Partial<LocalRankRun>) => ({ grid_key: null, gbp_profile_id: null, ...over }) as LocalRankRun;

  it("names the location or profile a run was measured for", () => {
    expect(runTargetLabel(run({ grid_key: "dfs:5x5@26.34945,-80.15489/1600:db2e8e8a" }), locations, profiles)).toBe("Boca Raton");
    expect(runTargetLabel(run({ gbp_profile_id: "g1" }), locations, profiles)).toBe("Concord");
    expect(runTargetLabel(run({ grid_key: "5x5@26.3,-80.1/1600" }), locations, profiles)).toBeNull();
  });
});

describe("gridPlace", () => {
  const at = { center_lat: 30.3322, center_lng: -81.6556 };
  it("names the centre, and the business only when the name does not", () => {
    expect(gridPlace({ ...at, area_name: "Boca Raton, FL" }, "Boca Raton")).toEqual({ place: "Boca Raton, FL", business: null });
    expect(gridPlace({ ...at, area_name: "Greenacres, FL" }, "Lake Worth")).toEqual({ place: "Greenacres, FL", business: "Lake Worth" });
    expect(gridPlace(at, null)).toEqual({ place: "30.3322, -81.6556", business: null });
    expect(gridPlace({ center_lat: null, center_lng: null }, "Concord")).toEqual({ place: "Concord", business: null });
  });
});

describe("run summaries", () => {
  it("shows the found share without dividing by zero", () => {
    expect(foundShare(18, 25)).toBe("18 of 25 (72%)");
    expect(foundShare(0, 9)).toBe("0 of 9 (0%)");
    expect(foundShare(0, 0)).toBe("Not recorded");
    expect(foundShare(null, 25)).toBe("Not recorded");
  });

  it("reads a missing average as not found, never zero", () => {
    expect(averagePositionLabel(null)).toBe("Not found");
    expect(averagePositionLabel("6.25")).toBe("6.3");
    expect(averagePositionLabel(4)).toBe("4.0");
  });
});

describe("post states", () => {
  it("offers only the moves the server allows a person", () => {
    expect(postTransitions("draft")).toEqual(["ready_for_review"]);
    expect(postTransitions("ready_for_review")).toEqual(["approved", "rejected", "draft"]);
    expect(postTransitions("approved")).toEqual(["published", "rejected", "draft"]);
    expect(postTransitions("rejected")).toEqual(["draft"]);
    expect(postTransitions("published")).toEqual([]);
    expect(postTransitions("something_else")).toEqual([]);
  });

  it("lets a post be edited only before it is approved", () => {
    expect(["draft", "ready_for_review", "rejected"].every(canEditPost)).toBe(true);
    expect(["approved", "published"].some(canEditPost)).toBe(false);
  });

  it("sends the published details only when recording a post as published", () => {
    const published = { published_url: "https://posts.example/1", published_date: "2026-12-01", gbp_post_id: "", note: " seen live " };
    expect(postStateInput("c1", "p1", "published", { published })).toEqual({
      client_id: "c1",
      post_id: "p1",
      state: "published",
      note: "seen live",
      published_url: "https://posts.example/1",
      published_date: "2026-12-01",
    });
    expect(postStateInput("c1", "p1", "draft", { note: "ignored", published })).toEqual({ client_id: "c1", post_id: "p1", state: "draft" });
    expect(postStateInput("c1", "p1", "rejected", { note: "Too salesy" })).toEqual({
      client_id: "c1",
      post_id: "p1",
      state: "rejected",
      note: "Too salesy",
    });
  });

  it("needs a full address to record a post as published", () => {
    const base = { published_date: "", gbp_post_id: "", note: "" };
    expect(publishedFormSchema.safeParse({ ...base, published_url: "" }).success).toBe(false);
    expect(publishedFormSchema.safeParse({ ...base, published_url: "posts.example/1" }).success).toBe(false);
    expect(publishedFormSchema.safeParse({ ...base, published_url: "https://posts.example/1" }).success).toBe(true);
  });
});

describe("hours, months and addresses", () => {
  it("reads hours in either stored shape", () => {
    expect(hoursDayText("07:00-17:00")).toBe("07:00-17:00");
    expect(hoursDayText([{ open: "08:00", close: "12:00" }, { open: "13:00", close: "17:00" }])).toBe("08:00-12:00, 13:00-17:00");
    expect(hoursDayText(undefined)).toBe("");
    expect(hoursRows(null)).toEqual([]);
    const rows = hoursRows({ mon: "07:00-17:00", sat: "closed" });
    expect(rows[0]).toEqual({ day: "Monday", text: "07:00-17:00" });
    expect(rows[1]).toEqual({ day: "Tuesday", text: "Not recorded" });
    expect(rows[5]).toEqual({ day: "Saturday", text: "closed" });
  });

  it("names a month without shifting it", () => {
    expect(monthLabel("2026-11-01")).toBe("November 2026");
    expect(monthLabel(null)).toBe("Not recorded");
    expect(monthLabel("nonsense")).toBe("Not recorded");
  });

  it("builds address lines from what is recorded", () => {
    expect(addressLines({ address_line1: "1 Example St", address_line2: null, city: "Concord", region: "NH", postal_code: "03301" })).toEqual([
      "1 Example St",
      "Concord, NH 03301",
    ]);
    expect(addressLines({ address_line1: null, address_line2: null, city: null, region: null, postal_code: null })).toEqual([]);
  });
});

describe("form helpers", () => {
  it("drops empty boxes and unchosen selects", () => {
    expect(withoutEmpty({ a: " x ", b: "", c: "   ", d: NO_CHOICE, e: null, f: undefined, g: 0, h: false, i: [] })).toEqual({
      a: "x",
      g: 0,
      h: false,
      i: [],
    });
  });

  it("reads numbers that arrive as text", () => {
    expect(toNumber("60.00")).toBe(60);
    expect(toNumber(0)).toBe(0);
    expect(toNumber("")).toBeNull();
    expect(toNumber("abc")).toBeNull();
    expect(toNumber(null)).toBeNull();
  });

  it("makes record keys the server accepts", () => {
    const key = newRecordKey("gbp-post");
    expect(key).toMatch(/^[A-Za-z0-9._:-]{8,200}$/);
    expect(newRecordKey("gbp-post")).not.toBe(key);
  });

  it("splits a list box", () => {
    expect(splitList("Roofing contractor\nKitchen remodeler, Roofing contractor\n\n")).toEqual(["Roofing contractor", "Kitchen remodeler"]);
  });
});

describe("profile form", () => {
  const profile = {
    id: "g1",
    record_key: "zz-gbp-demo-0001",
    business_name: "Demo Construction Co",
    address_line1: "1 Example St",
    city: "Concord",
    region: "NH",
    country: "US",
    gbp_additional_categories: ["Roofing contractor"],
    hours_observed: { mon: "07:00-17:00", sat: "closed" },
    gbp_management_status: "needs_access",
    verification_status: "self_reported",
    service_area_ids: ["a1"],
    page_ids: ["p1"],
  } as unknown as GbpProfile;

  it("round-trips a profile into the API input, leaving empty boxes out", () => {
    const values = profileFormDefaults(profile);
    expect(profileFormSchema.safeParse(values).success).toBe(true);
    const input = profileInput("c1", profile.record_key, values, { areas: true, pages: true });
    expect(input).toEqual({
      client_id: "c1",
      record_key: "zz-gbp-demo-0001",
      business_name: "Demo Construction Co",
      address_line1: "1 Example St",
      city: "Concord",
      region: "NH",
      country: "US",
      gbp_management_status: "needs_access",
      verification_status: "self_reported",
      gbp_additional_categories: ["Roofing contractor"],
      hours_observed: { mon: "07:00-17:00", sat: "closed" },
      service_area_ids: ["a1"],
      page_ids: ["p1"],
    });
  });

  it("never sends links when they could not be listed, so they cannot be wiped", () => {
    const input = profileInput("c1", "zz-gbp-demo-0001", profileFormDefaults(profile), { areas: false, pages: false });
    expect(input).not.toHaveProperty("service_area_ids");
    expect(input).not.toHaveProperty("page_ids");
  });

  it("checks the limits the server checks", () => {
    const values = profileFormDefaults(null);
    expect(profileFormSchema.safeParse(values).success).toBe(false);
    const named = { ...values, business_name: "Demo" };
    expect(profileFormSchema.safeParse(named).success).toBe(true);
    expect(profileFormSchema.safeParse({ ...named, country: "usa" }).success).toBe(false);
    expect(profileFormSchema.safeParse({ ...named, website_url: "demo.example" }).success).toBe(false);
    const ten = Array.from({ length: 10 }, (_, i) => `Category ${i}`).join("\n");
    expect(profileFormSchema.safeParse({ ...named, additional_categories: ten }).success).toBe(false);
  });

  it("limits a post to 1,500 characters and needs a profile", () => {
    const base = { gbp_profile_id: "g1", post_type: "update", cta_type: NO_CHOICE, cta_url: "", landing_page_id: NO_CHOICE, evidence_notes: "" };
    expect(postFormSchema.safeParse({ ...base, gbp_post_content: "x".repeat(1500) }).success).toBe(true);
    expect(postFormSchema.safeParse({ ...base, gbp_post_content: "x".repeat(1501) }).success).toBe(false);
    expect(postFormSchema.safeParse({ ...base, gbp_post_content: "Hello", gbp_profile_id: "" }).success).toBe(false);
  });
});
