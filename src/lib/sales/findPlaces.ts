import { getDomain } from "tldts";
import { z } from "zod";
import { compareDiscovery, normalizeDomain } from "./discovery";

export type Place = {
  title: string; website: string; placeId: string; categoryName: string;
  city: string; state: string; totalScore: number; reviewsCount: number;
  lat: number; lng: number; street?: string; officeUrl?: string;
};

type Search = {
  provider: "apify" | "dataforseo"; market: string; industry: string;
  lat: number; lng: number; limit: number; maxApifyUsd: number;
};

// The server supplies fixed, budgeted transports. No API keys or URLs from search inputs.
type Providers = {
  dataforseo: (path: string, tasks: Record<string, unknown>[]) => Promise<unknown>;
  apify: (payload: Record<string, unknown>, params: Record<string, string>) => Promise<unknown>;
};

const states: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas",
  KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts",
  MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico",
  NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
  OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
export function stateCode(s: string) {
  return Object.keys(states).find(code => key(s) === key(code) || key(s) === key(states[code]));
}

// Match the primary category. A generic rehab center or a business with PT in its
// name is insufficient. Other specialties require an exact category match.
function specialty(s: string) {
  const category = key(s);
  return /^(?:physical therapist|physiotherapist|(?:physical therapy|physiotherapy)(?: clinic| center)?)$/.test(category)
    ? "physical therapy" : category;
}

const name = z.string().trim().min(1).max(250).regex(/^[^\p{Cc}\p{Cf}<>@{}]+$/u);
const coordinates = z.object({ lat: z.number().min(-85).max(85), lng: z.number().min(-180).max(180) })
  .refine(point => point.lat !== 0 || point.lng !== 0);
const listing = z.object({
  title: name, street: name.optional().catch(undefined), website: z.string(), placeId: z.string().regex(/^[\w-]+$/),
  categoryName: name, city: name, state: name, countryCode: z.literal("US"),
  totalScore: z.number().min(1).max(5), reviewsCount: z.number().int().positive().safe(),
  location: coordinates,
});
const fields = [...Object.keys(listing.shape), "isAdvertisement", "permanentlyClosed", "temporarilyClosed", "error"];
const record = z.record(z.unknown());

async function apifyRows(search: Search, call: Providers["apify"]) {
  if (!Number.isFinite(search.maxApifyUsd) || search.maxApifyUsd <= 0) throw new Error("Invalid Apify spend limit");
  const limit = String(search.limit);
  const rows = await call({
    searchStringsArray: [search.industry], locationQuery: search.market + ", USA", language: "en",
    maxCrawledPlacesPerSearch: search.limit, scrapePlaceDetailPage: false, scrapeContacts: false,
    maximumLeadsEnrichmentRecords: 0, maxReviews: 0, scrapeReviewsPersonalData: false, maxImages: 0,
  }, {
    maxTotalChargeUsd: String(search.maxApifyUsd), maxItems: limit, limit,
    fields: fields.join(","), format: "json", timeout: "120",
  });
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || row.error)) {
    throw new Error("Apify Maps search failed");
  }
  return rows.slice(0, search.limit).filter(row =>
    row?.isAdvertisement === false && row.permanentlyClosed === false && row.temporarilyClosed === false);
}

async function dataForSeoRows(search: Search, call: Providers["dataforseo"]) {
  const raw = await call("/v3/serp/google/maps/live/advanced", [{
    keyword: search.industry, language_code: "en", depth: search.limit,
    location_coordinate: `${search.lat.toFixed(7)},${search.lng.toFixed(7)},12z`,
  }]);
  const success = z.literal(20000);
  const response = z.object({
    status_code: success, tasks_error: z.literal(0).optional(),
    tasks: z.tuple([z.object({ status_code: success,
      result: z.tuple([z.object({ type: z.literal("maps"), items: z.array(record).nullable(), items_count: z.number().optional() })]),
    })]),
  }).safeParse(raw);
  if (!response.success) throw new Error("DataForSEO Maps search failed");
  const result = response.data.tasks[0].result[0];
  if (!result.items && result.items_count !== 0) throw new Error("Missing DataForSEO Maps results");
  return (result.items ?? []).slice(0, search.limit).flatMap(row => {
    if (row.type !== "maps_search" || row.is_paid || row.is_closed || row.is_temporarily_closed || row.is_directory_item) return [];
    const address = record.safeParse(row.address_info).data;
    const rating = record.safeParse(row.rating).data;
    if (!address || rating?.rating_type !== "Max5" || (rating.rating_max != null && rating.rating_max !== 5)) return [];
    if (row.domain && row.url && typeof row.domain === "string" && typeof row.url === "string" &&
        normalizeDomain(row.domain) !== normalizeDomain(row.url)) return [];
    return [{
      title: row.title, website: row.url || row.domain, placeId: row.place_id, categoryName: row.category,
      street: address.address, city: address.city, state: address.region, countryCode: address.country_code,
      totalScore: rating.value, reviewsCount: rating.votes_count, location: { lat: row.latitude, lng: row.longitude },
    }];
  });
}

// Keep only a public, first-party location path that agrees with the
// listing. Never reuse arbitrary Maps URLs, queries or tracking parameters.
function locationLink(row: z.infer<typeof listing>, domain: string, code: string) {
  if (!domain.startsWith("locations.") || !row.street || !/^https:\/\//i.test(row.website)) return;
  try {
    const url = new URL(row.website);
    const slug = (s: string) => key(s).replace(/ /g, "-");
    const parts = url.pathname.replace(/\/$/, "").split("/");
    const street = /^(\d{1,6}[a-z]?) ([a-z0-9]+)/i.exec(row.street);
    if (!street || parts.length !== 4 || parts[1] !== code.toLowerCase() || parts[2] !== slug(row.city) ||
        !parts[3].startsWith(slug(street[0]) + "-") || !/^[a-z0-9-]{4,100}$/.test(parts[3]) ||
        url.username || url.password || url.port || url.hostname !== domain) return;
    return url.origin + url.pathname;
  } catch { return; }
}

export async function findPlaces(input: Search, providers: Providers): Promise<Place[]> {
  const [city, state] = input.market.split(",").map(s => s.trim());
  const code = state && stateCode(state);
  if (!code || input.market !== `${city}, ${state}` || !name.safeParse(city).success ||
      !name.safeParse(input.industry).success || !coordinates.safeParse(input).success ||
      !Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100 ||
      (input.provider !== "apify" && input.provider !== "dataforseo")) throw new Error("Invalid Maps search");

  const rows = input.provider === "apify"
    ? await apifyRows(input, providers.apify) : await dataForSeoRows(input, providers.dataforseo);
  const places = new Map<string, Place | null>();
  for (const raw of rows) {
    const row = listing.safeParse(raw).data;
    if (!row || key(row.city) !== key(city) || stateCode(row.state) !== code ||
        specialty(row.categoryName) !== specialty(input.industry)) continue;
    const { lat, lng } = row.location;
    // Reject coordinates clearly inconsistent with the requested city center.
    if (Math.abs(lat - input.lat) > 1 || Math.abs(lng - input.lng) > 2) continue;
    const website = normalizeDomain(row.website);
    if (!website || !getDomain(website, { allowPrivateDomains: true })) continue;
    const { title, placeId, totalScore, reviewsCount } = row;
    const officeUrl = locationLink(row, website, code);
    const place = { title, website, ...(row.street ? { street: row.street } : {}), ...(officeUrl ? { officeUrl } : {}),
      placeId, categoryName: input.industry, city, state, totalScore, reviewsCount, lat, lng };
    const previous = places.get(placeId);
    // Keep distinct offices on the same domain. Never guess between conflicting copies of a single place.
    if (previous === undefined) places.set(placeId, place);
    else if (previous && (previous.website !== website || previous.title !== title ||
             previous.lat !== lat || previous.lng !== lng || previous.totalScore !== totalScore ||
             previous.reviewsCount !== reviewsCount)) places.set(placeId, null);
  }
  const candidates = [...places.values()].filter((place): place is Place => place !== null);
  const allowed = new Set(compareDiscovery([candidates], []).map(item => item.prospect.domain));
  return candidates.filter(place => allowed.has(place.website));
}
