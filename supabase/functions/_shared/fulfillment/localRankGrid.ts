// Measures one local rank grid with DataForSEO's Google Maps search.
//
// Every search is paid, so nothing here retries, and a search that fails is
// reported as "not measured", never as "not found". No imports and no access
// to settings or the database: the caller passes the credentials and stores
// the result, so the rules can be tested without the network.

export const COLLECTOR = "dataforseo-maps-grid";
/** DataForSEO's price for one live Google Maps search (account price list, 2026-12-16). */
export const SEARCH_COST_USD = 0.002;
export const GRID_SIZES = [3, 5, 7, 9] as const;
/** Most points one client may have measured in a day: about $1.00. */
export const DAILY_POINT_LIMIT = 500;
/** Most points one agent account may have measured in a day, over all its clients: about $1.00. */
export const AGENT_DAILY_POINT_LIMIT = 500;
export const AGENT_MAX_GRID_SIZE = 7;

const MAPS_SEARCH = "https://api.dataforseo.com/v3/serp/google/maps/live/advanced";
// One listing by its Place ID ($0.0054).
const LISTING = "https://api.dataforseo.com/v3/business_data/google/my_business_info/live";
// Fixed, so that two runs of the same grid can be compared.
const ZOOM = "15z";
const DEPTH = 100;
// Without this, Google returns only places inside the visible map, and a
// business one grid step away reads as "not found" when it ranks third.
const SEARCH_SETTINGS = { device: "mobile", os: "ios", depth: DEPTH, search_this_area: false };
const CONCURRENCY = 12;
const METRES_PER_DEGREE = 111_320;
// The Edge Function must answer before its own limit of 150 seconds.
const RUN_DEADLINE_MS = 110_000;
const LOCATION_CODES: Record<string, number> = { US: 2840, CA: 2124, GB: 2826, AU: 2036, NZ: 2554, IE: 2372 };

export interface Credentials {
  login: string;
  password: string;
}

export interface MapsItem {
  type?: string;
  rank_group?: number | null;
  title?: string | null;
  domain?: string | null;
  phone?: string | null;
  place_id?: string | null;
  address?: string | null;
  address_info?: { city?: string | null; region?: string | null } | null;
  latitude?: number | null;
  longitude?: number | null;
}

/** A listing as Google shows it, from a lookup by Place ID. */
export interface Listing extends MapsItem {
  url?: string | null;
  category?: string | null;
  additional_categories?: string[] | null;
  address_info?: { address?: string | null; city?: string | null; region?: string | null; zip?: string | null; country_code?: string | null } | null;
  rating?: { value?: number | null; votes_count?: number | null } | null;
  is_claimed?: boolean | null;
  work_time?: { work_hours?: { timetable?: Record<string, { open: ClockTime; close: ClockTime }[] | null> | null } | null } | null;
}
interface ClockTime {
  hour: number;
  minute: number;
}

const DAYS = { mon: "monday", tue: "tuesday", wed: "wednesday", thu: "thursday", fri: "friday", sat: "saturday", sun: "sunday" };
const clock = (t: ClockTime) => `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}`;

/** The listing's hours in our shape, a closed day as "closed"; null when Google gives none. */
export function listingHours(listing: Listing): Record<string, "closed" | { open: string; close: string }[]> | null {
  const week = listing.work_time?.work_hours?.timetable;
  if (!week) return null;
  return Object.fromEntries(
    Object.entries(DAYS).map(([key, day]) => {
      const periods = week[day];
      return [key, periods?.length ? periods.map((p) => ({ open: clock(p.open), close: clock(p.close) })) : "closed"];
    }),
  );
}

export interface Business {
  business_name: string;
  address_line1: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  country: string | null;
  phone: string | null;
  website_url: string | null;
  google_place_id: string | null;
}

export interface GridSpot {
  row: number;
  col: number;
  lat: number;
  lng: number;
}

/** rank null = measured, and the business was not in the results. */
export interface MeasuredPoint extends GridSpot {
  rank: number | null;
}

export class RankProviderError extends Error {
  /** True when every further search would fail the same way (sign-in, balance, limits). */
  readonly fatal: boolean;
  constructor(message: string, fatal = false) {
    super(message);
    this.name = "RankProviderError";
    this.fatal = fatal;
  }
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** The points of a square grid. Row 0 is the northern edge, column 0 the western edge. */
export function gridSpots(size: number, spacingM: number, lat: number, lng: number): GridSpot[] {
  const half = (size - 1) / 2;
  const dLat = spacingM / METRES_PER_DEGREE;
  const dLng = spacingM / (METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
  const spots: GridSpot[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      spots.push({ row, col, lat: round(lat + (half - row) * dLat), lng: round(lng + (col - half) * dLng) });
    }
  }
  return spots;
}

/** One name per business (profile or location id), centre, size and spacing, so later runs of the same grid line up. */
export function gridKey(size: number, spacingM: number, lat: number, lng: number, targetId: string): string {
  return `dfs:${size}x${size}@${lat.toFixed(5)},${lng.toFixed(5)}/${spacingM}:${targetId.slice(0, 8)}`;
}

export const normalizeKeyword = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

const listings = (items: MapsItem[]) => items.filter((i) => i.type === "maps_search");

/** The position of the place among the unpaid results, or null when it is not there. */
export function rankOf(items: MapsItem[], placeId: string): number | null {
  const rank = listings(items).find((i) => i.place_id === placeId)?.rank_group;
  return typeof rank === "number" && rank >= 1 && rank <= 100 ? rank : null;
}

/** Who ranks at one point: the first 20 unpaid listings. */
export interface PointListings {
  row: number;
  col: number;
  items: {
    position: number;
    title: string;
    place_id: string;
    category: string | null;
    rating: number | null;
    review_count: number | null;
    is_target: boolean;
  }[];
}

export function topListings(items: MapsItem[], placeId: string): PointListings["items"] {
  return (listings(items) as Listing[]).flatMap((i) =>
    i.place_id && i.title && typeof i.rank_group === "number" && i.rank_group >= 1 && i.rank_group <= 20
      ? [{
        position: i.rank_group,
        title: i.title,
        place_id: i.place_id,
        category: i.category ?? null,
        rating: i.rating?.value ?? null,
        review_count: i.rating?.votes_count ?? null,
        is_target: i.place_id === placeId,
      }]
      : []
  );
}

const domainOf = (value: string | null | undefined) =>
  (value ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#:].*$/, "");
const phoneOf = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "").slice(-10);
const nameOf = (value: string | null | undefined) => (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The listings that are this business when no Place ID is recorded: the
 * website, phone or exact name must match. Several matches are narrowed by
 * city and otherwise all returned, so the caller can refuse to guess between
 * two locations.
 */
export function matchBusiness(items: MapsItem[], business: Business): MapsItem[] {
  const usable = listings(items).filter((i) => i.place_id);
  const domain = domainOf(business.website_url);
  const phone = phoneOf(business.phone);
  const name = nameOf(business.business_name);
  const found = usable.filter(
    (i) =>
      (domain !== "" && domainOf(i.domain) === domain) ||
      (phone.length === 10 && phoneOf(i.phone) === phone) ||
      (name !== "" && nameOf(i.title) === name),
  );
  if (found.length < 2 || !business.city) return found;
  const city = business.city.toLowerCase();
  const inCity = found.filter((i) => (i.address ?? "").toLowerCase().includes(city));
  return inCity.length ? inCity : found;
}

/** Where the listing is, or null when Google gives none: it then puts the listing at one spot in the Pacific. */
export function positionOf(item: MapsItem): { lat: number; lng: number } | null {
  const { latitude: lat, longitude: lng } = item;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (Math.abs(lat - 46.4237) < 0.01 && Math.abs(lng + 129.9427) < 0.01) return null;
  return { lat, lng };
}

async function search(
  credentials: Credentials,
  endpoint: string,
  task: Record<string, unknown>,
  signal: AbortSignal,
  fetcher: typeof fetch,
): Promise<{ items: MapsItem[]; cost: number }> {
  let response: Response;
  let body: {
    status_code?: number;
    tasks?: { status_code?: number; cost?: number; result?: { items?: MapsItem[] | null }[] | null }[] | null;
  };
  try {
    response = await fetcher(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${credentials.login}:${credentials.password}`)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([{ language_code: "en", ...task }]),
      signal,
    });
    body = await response.json();
  } catch {
    throw new RankProviderError("DataForSEO did not answer.");
  }
  const result = body.tasks?.[0];
  const code = result?.status_code ?? body.status_code ?? response.status;
  if (code === 20000) return { items: result?.result?.[0]?.items ?? [], cost: result?.cost ?? 0 };
  // "No Search Results": a real answer with nothing in it.
  if (code === 40102) return { items: [], cost: result?.cost ?? 0 };
  if (response.status === 401 || code === 40100) throw new RankProviderError("DataForSEO refused the sign-in.", true);
  if (response.status === 402 || code === 40200 || code === 40210) throw new RankProviderError("The DataForSEO balance is too low.", true);
  if (code === 40202 || code === 40203) throw new RankProviderError("The DataForSEO usage limit was reached.", true);
  throw new RankProviderError(`DataForSEO could not run the search (code ${code}).`);
}

/** Finds the listing: by Place ID when one is recorded, else by name and address. One paid lookup. */
export async function locateBusiness(
  credentials: Credentials,
  business: Business,
  fetcher: typeof fetch = fetch,
): Promise<{ matches: MapsItem[]; cost: number }> {
  if (business.google_place_id) {
    const { listing, cost } = await fetchListing(credentials, business.google_place_id, fetcher);
    return { matches: listing ? [listing] : [], cost };
  }
  const locationCode = LOCATION_CODES[business.country ?? "US"];
  if (!locationCode) return { matches: [], cost: 0 };
  const keyword = [business.business_name, business.address_line1, business.city, business.region, business.postal_code]
    .filter(Boolean)
    .join(" ");
  const { items, cost } = await search(
    credentials,
    MAPS_SEARCH,
    { ...SEARCH_SETTINGS, keyword, location_code: locationCode },
    AbortSignal.timeout(30_000),
    fetcher,
  );
  return { matches: matchBusiness(items, business), cost };
}

/** The listing with this Place ID, or null. One paid lookup. */
export async function fetchListing(
  credentials: Credentials,
  placeId: string,
  fetcher: typeof fetch = fetch,
): Promise<{ listing: Listing | null; cost: number }> {
  const { items, cost } = await search(
    credentials,
    LISTING,
    { keyword: `place_id:${placeId}`, location_code: LOCATION_CODES.US },
    AbortSignal.timeout(30_000),
    fetcher,
  );
  return { listing: (items as Listing[]).find((i) => i.place_id === placeId) ?? null, cost };
}

/** Listings that answer a typed search, best first. One paid search. */
export async function findListings(
  credentials: Credentials,
  query: string,
  country = "US",
  fetcher: typeof fetch = fetch,
): Promise<{ listings: Listing[]; cost: number }> {
  const { items, cost } = await search(
    credentials,
    MAPS_SEARCH,
    { ...SEARCH_SETTINGS, keyword: query, location_code: LOCATION_CODES[country] ?? LOCATION_CODES.US, depth: 20 },
    AbortSignal.timeout(30_000),
    fetcher,
  );
  return { listings: (listings(items) as Listing[]).filter((i) => i.place_id), cost };
}

/** Listings farther from the centre than this say nothing about which town it is in. */
const TOWN_RADIUS_M = 10_000;

/** The town at a point, such as "Jacksonville, FL": that of the nearest business found. Null when none is near. */
export function townAt(at: { lat: number; lng: number }, items: MapsItem[]): string | null {
  let nearest: { distance: number; item: MapsItem } | null = null;
  for (const item of listings(items)) {
    const place = item.address_info?.city ? positionOf(item) : null;
    if (!place) continue;
    const distance = Math.hypot(place.lat - at.lat, (place.lng - at.lng) * Math.cos((at.lat * Math.PI) / 180)) * METRES_PER_DEGREE;
    if (distance <= TOWN_RADIUS_M && (!nearest || distance < nearest.distance)) nearest = { distance, item };
  }
  if (!nearest) return null;
  const { address, address_info: info } = nearest.item;
  const state = /, ([A-Z]{2}) \d{5}/.exec(address ?? "")?.[1] ?? info?.region;
  return [info?.city, state].filter(Boolean).join(", ").slice(0, 80).trim();
}

/** Runs one search per grid point. Points that could not be measured are counted, not guessed. */
export async function measureGrid(
  credentials: Credentials,
  keyword: string,
  placeId: string,
  spots: GridSpot[],
  fetcher: typeof fetch = fetch,
): Promise<{ points: MeasuredPoint[]; listings: PointListings[]; town: string | null; failed: number; cost: number; error: RankProviderError | null }> {
  const signal = AbortSignal.timeout(RUN_DEADLINE_MS);
  const points: MeasuredPoint[] = [];
  const seen: PointListings[] = [];
  const found: MapsItem[] = [];
  let cost = 0;
  let next = 0;
  let error: RankProviderError | null = null;
  const worker = async () => {
    while (next < spots.length && !error?.fatal && !signal.aborted) {
      const spot = spots[next];
      next += 1;
      try {
        const answer = await search(
          credentials,
          MAPS_SEARCH,
          { ...SEARCH_SETTINGS, keyword, location_coordinate: `${spot.lat},${spot.lng},${ZOOM}` },
          signal,
          fetcher,
        );
        cost += answer.cost;
        points.push({ ...spot, rank: rankOf(answer.items, placeId) });
        seen.push({ row: spot.row, col: spot.col, items: topListings(answer.items, placeId) });
        found.push(...answer.items);
      } catch (e) {
        const failure = e instanceof RankProviderError ? e : new RankProviderError("DataForSEO could not run the search.");
        if (!error?.fatal) error = failure;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, spots.length) }, worker));
  points.sort((a, b) => a.row - b.row || a.col - b.col);
  const centre = spots[Math.floor(spots.length / 2)];
  return { points, listings: seen, town: centre ? townAt(centre, found) : null, failed: spots.length - points.length, cost: Math.round(cost * 1e4) / 1e4, error };
}
