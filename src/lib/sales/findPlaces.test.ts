import { describe, expect, it, vi } from "vitest";
import { compareDiscovery } from "./discovery";
import { findPlaces } from "./findPlaces";

const search = {
  market: "Concord, NH", industry: "Physical therapy", lat: 43.2022, lng: -71.539,
  provider: "apify" as const, limit: 20, maxApifyUsd: 0.15,
};
const listing = {
  title: "Example Clinic", website: "https://www.clinic.example/concord?source=maps", placeId: "ChIJ-test_a",
  categoryName: "Physical therapist", city: "Concord", state: "New Hampshire", countryCode: "US",
  totalScore: 4.9, reviewsCount: 184, location: { lat: 43.2, lng: -71.54 },
  isAdvertisement: false, temporarilyClosed: false, permanentlyClosed: false,
  emails: ["contact@clinic.example"], reviews: [{ name: "Patient" }], rank: 2,
};
const item = {
  type: "maps_search", title: listing.title, domain: "www.clinic.example", url: listing.website,
  place_id: listing.placeId, category: "Physical therapy clinic", latitude: 43.2, longitude: -71.54,
  address_info: { city: "CONCORD", region: "NH", country_code: "US" },
  rating: { rating_type: "Max5", rating_max: null, votes_count: 184, value: 4.9 },
  is_directory_item: false, work_hours: { current_status: "close" }, rank_absolute: 8, phone: "555",
};
const place = {
  title: listing.title, website: "clinic.example", placeId: listing.placeId, categoryName: search.industry,
  city: "Concord", state: "NH", totalScore: 4.9, reviewsCount: 184, lat: 43.2, lng: -71.54,
};
const response = (...items: unknown[]) => ({
  status_code: 20000, tasks_error: 0, tasks: [{ status_code: 20000, result: [{ type: "maps", items }] }],
});
const providers = (apify: unknown, dataforseo: unknown = null) => ({
  apify: vi.fn().mockResolvedValue(apify), dataforseo: vi.fn().mockResolvedValue(dataforseo),
});

describe("Maps provider discovery", () => {
  it("caps the actor, disables enrichment and returns only measured office fields", async () => {
    const calls = providers([listing]);
    expect(await findPlaces(search, calls)).toEqual([place]);
    expect(calls.dataforseo).not.toHaveBeenCalled();
    expect(calls.apify).toHaveBeenCalledTimes(1);
    const [payload, params] = calls.apify.mock.calls[0];
    expect(payload).toMatchObject({
      searchStringsArray: ["Physical therapy"], locationQuery: "Concord, NH, USA",
      maxCrawledPlacesPerSearch: 20, maxReviews: 0, maximumLeadsEnrichmentRecords: 0,
      scrapePlaceDetailPage: false, scrapeContacts: false, scrapeReviewsPersonalData: false,
    });
    expect(params).toMatchObject({ limit: "20", maxItems: "20", maxTotalChargeUsd: "0.15", timeout: "120" });
    expect(params.fields.split(",")).toContain("location");
    expect(params.fields).not.toMatch(/\b(reviews|email|phone|contacts)\b/i);
  });

  it("checks one successful Maps task and preserves the configured city, state and specialty", async () => {
    const calls = providers(null, response(item, ...[
      { type: "maps_paid_item" }, { is_closed: true }, { is_directory_item: true }, { is_temporarily_closed: true },
      { domain: "other.example" }, { address_info: { ...item.address_info, country_code: "CA" } },
      { rating: { ...item.rating, rating_type: "Percents" } }, { rating: { ...item.rating, rating_max: 10 } },
      { category: "Rehabilitation center", additional_categories: ["Physical therapist"] },
    ].map((patch, i) => ({ ...item, place_id: "other-" + i, ...patch }))));
    const result = await findPlaces({ ...search, provider: "dataforseo", market: "Concord, New Hampshire" }, calls);
    expect(result).toEqual([{ ...place, state: "New Hampshire" }]);
    expect(calls.apify).not.toHaveBeenCalled();
    expect(calls.dataforseo).toHaveBeenCalledTimes(1);
    expect(calls.dataforseo).toHaveBeenCalledWith("/v3/serp/google/maps/live/advanced", [{
      keyword: search.industry, language_code: "en", depth: 20, location_coordinate: "43.2022000,-71.5390000,12z",
    }]);
  });

  it("excludes ambiguous or mismatched places, ads, directories and unmeasured ratings", async () => {
    const invalid = [
      { countryCode: "CA" }, { city: "Concord Heights" }, { state: "California" }, { state: null },
      { categoryName: "Occupational therapist" }, { categoryName: "Physical therapy equipment supplier" },
      { isAdvertisement: true }, { isAdvertisement: undefined }, { temporarilyClosed: true }, { permanentlyClosed: true },
      { website: "https://www.healthgrades.com/clinic" }, { website: "https://127.0.0.1/" }, { website: "" },
      { website: "co.uk" },
      { location: { lat: 0, lng: 0 } }, { location: { lat: 43, lng: 181 } }, { location: {} },
      { totalScore: 6 }, { totalScore: null }, { reviewsCount: 0 }, { reviewsCount: "184" }, { placeId: "" },
    ].map((patch, i) => ({ ...listing, placeId: "other-" + i, ...patch }));
    expect(await findPlaces({ ...search, limit: 100 }, providers(invalid))).toEqual([]);
  });

  it("removes conflicting IDs, keeps distinct offices for ambiguity checks and bounds the result", async () => {
    const second = { ...listing, placeId: "b", location: { lat: 43.24, lng: -71.49 } };
    const result = await findPlaces({ ...search, limit: 3 }, providers([listing, listing, second, { ...listing, placeId: "c" }]));
    expect(result.map(p => p.placeId)).toEqual([place.placeId, "b"]);
    expect(compareDiscovery([result], [])[0].multiplePlaces).toBe(true);
    const conflict = { ...listing, website: "other.example" };
    expect(await findPlaces(search, providers([listing, conflict, listing]))).toEqual([]);
  });

  it("rejects malformed or failed responses without retrying or switching providers", async () => {
    for (const raw of [null, { status_code: 40200 }, { ...response(item), tasks_error: 1 },
      { status_code: 20000, tasks: [{ status_code: 40100, result: response(item).tasks[0].result }] }]) {
      const calls = providers([listing], raw);
      await expect(findPlaces({ ...search, provider: "dataforseo" }, calls)).rejects.toThrow(/DataForSEO/);
      expect(calls.dataforseo).toHaveBeenCalledTimes(1);
      expect(calls.apify).not.toHaveBeenCalled();
    }
    await expect(findPlaces(search, providers([{ error: "actor failure" }]))).rejects.toThrow(/Apify/);
    expect(await findPlaces(search, providers([]))).toEqual([]);
  });

  it("preserves office streets and only matching first-party directory paths without tracking", async () => {
    const host = "locations.clinic.example";
    const url = "https://" + host + "/nh/concord/5-main-street";
    const record = { ...item, domain: host, url: url + "?utm_source=maps", address_info: { ...item.address_info, address: "5 Main St" } };
    const [office] = await findPlaces({ ...search, provider: "dataforseo" }, providers(null, response(record)));
    expect(office).toMatchObject({ street: "5 Main St", website: host, officeUrl: url });
    for (const bad of [url.replace("5-", "54-"), url.replace("concord", "nashua"), url.replace("/nh/", "/ny/"),
      url.replace("https:", "http:"), url.replace("-main", "-willow")]) {
      const [result] = await findPlaces(search, providers([{ ...listing, street: "5 Main St", website: bad }]));
      expect(result.street).toBe("5 Main St");
      expect(result.officeUrl).toBeUndefined();
    }
  });

  it("checks geography and cost controls before calling any provider", async () => {
    const calls = providers([]);
    for (const patch of [{ lat: NaN }, { lng: 181 }, { lat: 0, lng: 0 }, { market: "Concord" }, { market: "Concord, XX" },
      { industry: " " }, { limit: 0 }, { limit: 1.5 }, { limit: 101 }, { maxApifyUsd: Infinity }, { maxApifyUsd: 0 }]) {
      await expect(findPlaces({ ...search, ...patch }, calls)).rejects.toThrow(/Invalid/);
    }
    expect(calls.apify).not.toHaveBeenCalled();
    expect(calls.dataforseo).not.toHaveBeenCalled();
  });
});
