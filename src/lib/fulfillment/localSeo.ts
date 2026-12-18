/**
 * Local SEO (module key local_seo): the shapes the Fulfillment API returns,
 * labels, and the pure rules the screens use. Everything here describes
 * stored records. Only measuring a rank grid looks at Google Maps, through
 * the API, and nothing writes to Google.
 */
import { z } from "zod";
import {
  NOTE_MAX,
  NO_CHOICE,
  optionalDate,
  optionalText,
  optionalUrl,
  requiredUrl,
  toNumber,
  withoutEmpty,
} from "./localAdsForms";
import { NOT_RECORDED, labelFrom } from "./records";

// ---------------------------------------------------------------------------
// Records, as get_local_seo returns them
// ---------------------------------------------------------------------------
export type HoursDay = string | { open: string; close: string }[];
export type HoursObserved = Record<string, HoursDay>;

export interface GbpProfile {
  id: string;
  record_key: string;
  business_name: string;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  country: string | null;
  phone: string | null;
  website_url: string | null;
  gbp_primary_category: string | null;
  gbp_additional_categories: string[] | null;
  hours_observed: HoursObserved | null;
  google_place_id: string | null;
  location_resource_id: string | null;
  profile_url: string | null;
  gbp_management_status: string | null;
  data_source: string | null;
  source_url: string | null;
  first_discovered_on: string | null;
  last_verified_at: string | null;
  verification_status: string | null;
  updated_at: string | null;
  service_area_ids: string[];
  page_ids: string[];
}

export interface GbpPost {
  id: string;
  gbp_profile_id: string;
  record_key: string;
  post_type: string | null;
  gbp_post_content: string;
  cta_type: string | null;
  cta_url: string | null;
  landing_page_id: string | null;
  state: string;
  submitted_at: string | null;
  decided_at: string | null;
  decision_note: string | null;
  gbp_post_id: string | null;
  published_url: string | null;
  published_date: string | null;
  published_recorded_at: string | null;
  evidence_notes: string | null;
  data_source: string | null;
  source_url: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface LocalRankRun {
  id: string;
  keyword: string;
  keyword_id: string | null;
  gbp_profile_id: string | null;
  snapshot_date: string;
  grid_key: string | null;
  grid_rows: number;
  grid_cols: number;
  grid_spacing_m: number | null;
  center_lat: number | null;
  /** Recorded name of the grid's centre, such as "Jacksonville, FL". */
  area_name?: string | null;
  center_lng: number | null;
  collector: string | null;
  monitor_id?: string | null;
  points_recorded: number | null;
  points_found: number | null;
  average_position: number | string | null;
  best_position: number | null;
  report_url: string | null;
  data_source: string | null;
  source_url: string | null;
  last_verified_at: string | null;
  verification_status: string | null;
}

export interface GridPoint {
  row_index: number;
  col_index: number;
  lat: number | null;
  lng: number | null;
  /** null = measured and not found. */
  maps_position: number | null;
}

export interface GbpMetricReport {
  id: string;
  gbp_profile_id: string;
  reporting_month: string;
  gbp_calls: number | null;
  gbp_direction_requests: number | null;
  gbp_website_clicks: number | null;
  gbp_profile_views: number | null;
  gbp_searches: number | null;
  review_count: number | null;
  average_rating: number | string | null;
  report_url: string | null;
  data_source: string | null;
  verification_status: string | null;
}

export interface LocalSeoData {
  profiles: GbpProfile[];
  posts: GbpPost[];
  rankRuns: LocalRankRun[];
  metrics: GbpMetricReport[];
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------
export const GBP_STATUSES = ["verified", "unverified", "suspended", "needs_access", "unknown"] as const;
export const GBP_STATUS_LABELS: Record<string, string> = {
  verified: "Verified by Google",
  unverified: "Not verified by Google",
  suspended: "Suspended",
  needs_access: "Access needed",
  unknown: "Unknown",
};
export const gbpStatusLabel = (value: string | null | undefined) => labelFrom(GBP_STATUS_LABELS, value);

export const POST_STATES = ["draft", "ready_for_review", "approved", "published", "rejected"] as const;
export type PostState = (typeof POST_STATES)[number];
export const POST_STATE_LABELS: Record<PostState, string> = {
  draft: "Draft",
  ready_for_review: "Ready for review",
  approved: "Approved",
  published: "Published",
  rejected: "Rejected",
};
export const postStateLabel = (value: string | null | undefined) => labelFrom(POST_STATE_LABELS, value);

export const POST_TYPES = ["update", "offer", "event"] as const;
export const POST_TYPE_LABELS: Record<string, string> = { update: "Update", offer: "Offer", event: "Event" };
export const postTypeLabel = (value: string | null | undefined) => labelFrom(POST_TYPE_LABELS, value);

export const CTA_TYPES = ["book", "order", "shop", "learn_more", "sign_up", "call"] as const;
export const CTA_TYPE_LABELS: Record<string, string> = {
  book: "Book",
  order: "Order",
  shop: "Shop",
  learn_more: "Learn more",
  sign_up: "Sign up",
  call: "Call",
};
export const ctaTypeLabel = (value: string | null | undefined) => labelFrom(CTA_TYPE_LABELS, value);

// ---------------------------------------------------------------------------
// Post states: what a person may do next (mirrors fulfillment_set_gbp_post_state)
// ---------------------------------------------------------------------------
const POST_TRANSITIONS: Record<PostState, PostState[]> = {
  draft: ["ready_for_review"],
  ready_for_review: ["approved", "rejected", "draft"],
  approved: ["published", "rejected", "draft"],
  rejected: ["draft"],
  published: [],
};

export function postTransitions(state: string | null | undefined): PostState[] {
  return POST_TRANSITIONS[state as PostState] ?? [];
}

export const POST_ACTION_LABELS: Record<PostState, string> = {
  ready_for_review: "Send for review",
  approved: "Approve",
  rejected: "Reject",
  draft: "Back to draft",
  published: "Record as published",
};

/** An approved or published post can no longer be edited; a new post is written instead. */
export const canEditPost = (state: string | null | undefined) =>
  state === "draft" || state === "ready_for_review" || state === "rejected";

// ---------------------------------------------------------------------------
// Rank grid
// ---------------------------------------------------------------------------
export type RankBand = "top3" | "top10" | "top20" | "beyond" | "not_found" | "not_measured";

export const RANK_BANDS: RankBand[] = ["top3", "top10", "top20", "beyond", "not_found", "not_measured"];

export const RANK_BAND_LABELS: Record<RankBand, string> = {
  top3: "Positions 1 to 3",
  top10: "Positions 4 to 10",
  top20: "Positions 11 to 20",
  beyond: "Position 21 or lower",
  not_found: "Not found",
  not_measured: "Not measured",
};

/**
 * The band of one grid position. `null` is "measured and not found";
 * `undefined` is "no point was recorded here", which is a different thing.
 */
export function rankBand(position: number | null | undefined): RankBand {
  if (position === undefined) return "not_measured";
  if (position === null || !Number.isFinite(position) || position < 1) return "not_found";
  if (position <= 3) return "top3";
  if (position <= 10) return "top10";
  if (position <= 20) return "top20";
  return "beyond";
}

export interface GridCell {
  row: number;
  col: number;
  position: number | null | undefined;
  /** Where the point was measured; null when it has no recorded place. */
  place: { lat: number; lng: number } | null;
  band: RankBand;
  /** What a screen reader hears for this cell. */
  label: string;
}

export function cellLabel(row: number, col: number, position: number | null | undefined): string {
  const where = `Row ${row + 1}, column ${col + 1}`;
  const band = rankBand(position);
  if (band === "not_measured") return `${where}: not measured`;
  if (band === "not_found") return `${where}: not found`;
  return `${where}: position ${position}`;
}

/** Lays the recorded points out as rows of cells. Points outside the grid are ignored. */
export function buildRankGrid(rows: number, cols: number, points: GridPoint[]): GridCell[][] {
  const safeRows = Math.max(0, Math.min(15, Math.floor(rows) || 0));
  const safeCols = Math.max(0, Math.min(15, Math.floor(cols) || 0));
  const byPlace = new Map(points.map((p) => [`${p.row_index},${p.col_index}`, p]));
  return Array.from({ length: safeRows }, (_, row) =>
    Array.from({ length: safeCols }, (_, col) => {
      const point = byPlace.get(`${row},${col}`);
      const position = point ? toNumber(point.maps_position) : undefined;
      const lat = toNumber(point?.lat);
      const lng = toNumber(point?.lng);
      return { row, col, position, place: lat === null || lng === null ? null : { lat, lng }, band: rankBand(position), label: cellLabel(row, col, position) };
    }),
  );
}

/** How many cells fall in each band, for the legend. */
export function bandCounts(grid: GridCell[][]): Record<RankBand, number> {
  const counts: Record<RankBand, number> = { top3: 0, top10: 0, top20: 0, beyond: 0, not_found: 0, not_measured: 0 };
  for (const row of grid) for (const cell of row) counts[cell.band] += 1;
  return counts;
}

/** "18 of 25 (72%)", or "Not recorded" when the run has no summary. Never divides by zero. */
export function foundShare(found: number | null | undefined, recorded: number | null | undefined): string {
  const f = toNumber(found);
  const r = toNumber(recorded);
  if (f === null || r === null || r <= 0) return NOT_RECORDED;
  return `${f} of ${r} (${Math.round((f / r) * 100)}%)`;
}

/** Average position to one decimal. Null means the business was not found anywhere, never zero. */
export function averagePositionLabel(value: number | string | null | undefined): string {
  const n = toNumber(value);
  return n === null ? "Not found" : n.toFixed(1);
}

export const gridSizeLabel = (run: Pick<LocalRankRun, "grid_rows" | "grid_cols">) => `${run.grid_rows} × ${run.grid_cols}`;

// Measuring a grid (the limits and the price restate the API's, which decides)
export const RANK_GRID_SIZES = [3, 5, 7, 9] as const;
export const RANK_GRID_SPACINGS = [
  { metres: 500, label: "500 m (0.3 mi)" },
  { metres: 1000, label: "1 km (0.6 mi)" },
  { metres: 1600, label: "1.6 km (1 mi)" },
  { metres: 3200, label: "3.2 km (2 mi)" },
  { metres: 8000, label: "8 km (5 mi)" },
] as const;
const RANK_SEARCH_COST_USD = 0.002;

/** A grid that is measured again by itself. */
export interface GridMonitor {
  id: string;
  keyword: string;
  client_location_id: string | null;
  gbp_profile_id: string | null;
  grid_key: string;
  area_name?: string | null;
  center_lat: number;
  center_lng: number;
  grid_size: number;
  schedule: "weekly" | "monthly";
  status: "active" | "paused";
  next_run_at: string;
  last_error: string | null;
}

/** One business seen across a run, counted over the first 20 results at each point. */
export interface Competitor {
  place_id: string;
  title: string;
  is_target: boolean;
  points_found: number;
  top3: number;
  average_position: number | string | null;
  rating: number | string | null;
  review_count: number | null;
  /** "row:col" to position. */
  ranks: Record<string, number>;
}

/** What the active repeating grids cost in a month. A weekly grid runs 4.33 times. */
export function monthlyGridCost(monitors: GridMonitor[]): number {
  return monitors
    .filter((m) => m.status === "active")
    .reduce((sum, m) => sum + m.grid_size ** 2 * RANK_SEARCH_COST_USD * (m.schedule === "weekly" ? 4.33 : 1), 0);
}

/** The run's points with another business's positions in place of the client's. */
export function competitorPoints(points: GridPoint[], competitor: Competitor): GridPoint[] {
  return points.map((p) => ({ ...p, maps_position: competitor.ranks[`${p.row_index}:${p.col_index}`] ?? null }));
}

export const RANK_REPEATS = [
  { value: "monthly", label: "Every month" },
  { value: "weekly", label: "Every week" },
  { value: "none", label: "Just once" },
] as const;

export const rankRunCostLabel = (size: number) => `about $${(size * size * RANK_SEARCH_COST_USD).toFixed(2)}`;

/** "43.2081, -71.5376" as numbers, or null when it is not a place on the map. */
export function parseCentre(value: string): { lat: number; lng: number } | null {
  const match = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(value);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export const rankRunFormSchema = z.object({
  keyword: z.string().trim().min(1, "Enter the keyword to search for.").max(300, "Use at most 300 characters."),
  target: z.string().min(1, "Choose the business to look for."),
  grid_size: z.string(),
  grid_spacing_m: z.string(),
  repeat: z.enum(["monthly", "weekly", "none"]),
  area_name: z.string().trim().max(80, "Use at most 80 characters."),
  center: z.string().refine((v) => v.trim() === "" || parseCentre(v) !== null, "Use latitude, longitude, such as 43.2081, -71.5376."),
});
export type RankRunFormValues = z.infer<typeof rankRunFormSchema>;

/** A location on the client account, as far as a rank grid needs it. */
export interface RankLocation {
  id: string;
  label: string;
  business_name: string | null;
  city: string | null;
  google_place_id: string | null;
}

/**
 * The businesses a grid can look for: the client account's locations that have
 * a Place ID, and the Business Profile records. A listing in both is offered once.
 */
export function rankTargets(locations: RankLocation[], profiles: GbpProfile[]): { value: string; label: string }[] {
  const placed = locations.filter((l) => l.google_place_id);
  const known = new Set(placed.map((l) => l.google_place_id));
  const name = (...parts: (string | null)[]) => parts.filter(Boolean).join(", ");
  return [
    ...placed.map((l) => ({ value: `location:${l.id}`, label: name(l.business_name, l.label, l.city) })),
    ...profiles
      .filter((p) => !p.google_place_id || !known.has(p.google_place_id))
      .map((p) => ({ value: `profile:${p.id}`, label: name(p.business_name, p.city) })),
  ];
}

/**
 * Which business a run was measured for. A measured run's grid_key ends with
 * the first 8 characters of its location or profile id.
 */
export function runTargetLabel(run: Pick<LocalRankRun, "grid_key" | "gbp_profile_id">, locations: RankLocation[], profiles: GbpProfile[]): string | null {
  const tail = /:([0-9a-f]{8})$/.exec(run.grid_key ?? "")?.[1];
  const location = tail && locations.find((l) => l.id.startsWith(tail));
  if (location) return location.label ?? location.city ?? location.business_name;
  const profile = profiles.find((p) => p.id === run.gbp_profile_id || (tail && p.id.startsWith(tail)));
  return profile ? (profile.city ?? profile.business_name) : null;
}

/**
 * Where a grid is centred, which is not always where the business is. Without
 * a recorded name, the coordinates say it. `business` is given when the client
 * has several and the place does not already name it.
 */
export function gridPlace(
  grid: Pick<LocalRankRun, "area_name" | "center_lat" | "center_lng">,
  business: string | null,
): { place: string | null; business: string | null } {
  const coordinates =
    grid.center_lat != null && grid.center_lng != null ? `${Number(grid.center_lat).toFixed(4)}, ${Number(grid.center_lng).toFixed(4)}` : null;
  const place = grid.area_name ?? coordinates;
  if (!place) return { place: business, business: null };
  return { place, business: business && !place.toLowerCase().startsWith(business.toLowerCase()) ? business : null };
}

export const gridPlaceText = (p: { place: string | null; business: string | null }) =>
  [p.place, p.business && `for ${p.business}`].filter(Boolean).join(", ");

export const rankRunFormDefaults = (targets: { value: string }[]): RankRunFormValues => ({
  keyword: "",
  target: targets.length === 1 ? targets[0].value : "",
  grid_size: "5",
  grid_spacing_m: "1600",
  repeat: "monthly",
  area_name: "",
  center: "",
});

export function rankRunInput(clientId: string, values: RankRunFormValues): Record<string, unknown> {
  const centre = parseCentre(values.center);
  const [kind, id] = values.target.split(":");
  return {
    client_id: clientId,
    [kind === "location" ? "client_location_id" : "gbp_profile_id"]: id,
    keyword: values.keyword.trim(),
    grid_size: Number(values.grid_size),
    grid_spacing_m: Number(values.grid_spacing_m),
    repeat: values.repeat,
    ...(values.area_name.trim() ? { area_name: values.area_name.trim() } : {}),
    ...(centre ? { center_lat: centre.lat, center_lng: centre.lng } : {}),
  };
}

export interface RankRunResult {
  run: LocalRankRun;
  created: boolean;
  points_not_measured: number;
  repeat_failed?: boolean;
  provider_message: string | null;
  cost_usd: number;
}

// ---------------------------------------------------------------------------
// Hours, months, addresses
// ---------------------------------------------------------------------------
export const HOURS_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type HoursDayKey = (typeof HOURS_DAYS)[number];
export const HOURS_DAY_LABELS: Record<HoursDayKey, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/** One day's hours as text: "07:00-17:00", "closed", or several periods joined with commas. */
export function hoursDayText(value: HoursDay | null | undefined): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) {
    return value
      .filter((p) => p && typeof p.open === "string" && typeof p.close === "string")
      .map((p) => `${p.open}-${p.close}`)
      .join(", ");
  }
  return "";
}

export function hoursRows(hours: HoursObserved | null | undefined): { day: string; text: string }[] {
  if (!hours || typeof hours !== "object") return [];
  return HOURS_DAYS.map((day) => ({ day: HOURS_DAY_LABELS[day], text: hoursDayText(hours[day]) || NOT_RECORDED }));
}

/** "November 2026" for 2026-11-01. In UTC, so a stored month never shifts. */
export function monthLabel(value: string | null | undefined): string {
  if (!value) return NOT_RECORDED;
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return NOT_RECORDED;
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" });
}

export function addressLines(p: Pick<GbpProfile, "address_line1" | "address_line2" | "city" | "region" | "postal_code">): string[] {
  const cityLine = [[p.city, p.region].filter(Boolean).join(", "), p.postal_code].filter(Boolean).join(" ");
  return [p.address_line1, p.address_line2, cityLine].filter((line): line is string => !!line && line.trim() !== "");
}

export function ratingLabel(value: number | string | null | undefined): string {
  const n = toNumber(value);
  return n === null ? NOT_RECORDED : n.toFixed(1);
}

// ---------------------------------------------------------------------------
// Forms (limits restate the API's)
// ---------------------------------------------------------------------------
export const BUSINESS_NAME_MAX = 200;
export const POST_CONTENT_MAX = 1500;
export const MAX_ADDITIONAL_CATEGORIES = 9;
export const MAX_PROFILE_AREAS = 50;
export const MAX_PROFILE_PAGES = 20;
const HOURS_DAY_MAX = 300;

/** Splits a "one per line or comma separated" box into a clean list. */
export function splitList(text: string): string[] {
  return [...new Set(text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean))];
}

const hoursBox = optionalText(HOURS_DAY_MAX);

export const profileFormSchema = z.object({
  business_name: z.string().trim().min(1, "Enter the business name.").max(BUSINESS_NAME_MAX, `Use at most ${BUSINESS_NAME_MAX} characters.`),
  address_line1: optionalText(200),
  address_line2: optionalText(200),
  city: optionalText(120),
  region: optionalText(120),
  postal_code: optionalText(20),
  country: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[A-Z]{2}$/.test(v), "Use a two-letter country code in capitals, such as US."),
  phone: optionalText(40),
  website_url: optionalUrl,
  gbp_primary_category: optionalText(120),
  additional_categories: z
    .string()
    .max(1500)
    .refine((v) => splitList(v).length <= MAX_ADDITIONAL_CATEGORIES, `List at most ${MAX_ADDITIONAL_CATEGORIES} categories.`)
    .refine((v) => splitList(v).every((c) => c.length <= 120), "Each category can be at most 120 characters."),
  hours_mon: hoursBox,
  hours_tue: hoursBox,
  hours_wed: hoursBox,
  hours_thu: hoursBox,
  hours_fri: hoursBox,
  hours_sat: hoursBox,
  hours_sun: hoursBox,
  google_place_id: optionalText(300),
  profile_url: optionalUrl,
  gbp_management_status: z.string(),
  verification_status: z.string(),
  service_area_ids: z.array(z.string()).max(MAX_PROFILE_AREAS, `Choose at most ${MAX_PROFILE_AREAS} service areas.`),
  page_ids: z.array(z.string()).max(MAX_PROFILE_PAGES, `Choose at most ${MAX_PROFILE_PAGES} pages.`),
});
export type ProfileFormValues = z.infer<typeof profileFormSchema>;

export function profileFormDefaults(profile?: GbpProfile | null): ProfileFormValues {
  const hours = profile?.hours_observed ?? {};
  return {
    business_name: profile?.business_name ?? "",
    address_line1: profile?.address_line1 ?? "",
    address_line2: profile?.address_line2 ?? "",
    city: profile?.city ?? "",
    region: profile?.region ?? "",
    postal_code: profile?.postal_code ?? "",
    country: profile?.country ?? "",
    phone: profile?.phone ?? "",
    website_url: profile?.website_url ?? "",
    gbp_primary_category: profile?.gbp_primary_category ?? "",
    additional_categories: (profile?.gbp_additional_categories ?? []).join("\n"),
    hours_mon: hoursDayText(hours.mon),
    hours_tue: hoursDayText(hours.tue),
    hours_wed: hoursDayText(hours.wed),
    hours_thu: hoursDayText(hours.thu),
    hours_fri: hoursDayText(hours.fri),
    hours_sat: hoursDayText(hours.sat),
    hours_sun: hoursDayText(hours.sun),
    google_place_id: profile?.google_place_id ?? "",
    profile_url: profile?.profile_url ?? "",
    gbp_management_status: profile?.gbp_management_status ?? NO_CHOICE,
    verification_status: profile?.verification_status ?? NO_CHOICE,
    service_area_ids: profile?.service_area_ids ?? [],
    page_ids: profile?.page_ids ?? [],
  };
}

/**
 * The input for upsert_gbp_profile. Empty boxes are left out (the API keeps
 * what is recorded). Links are sent only when the form could show them, so a
 * failed lookup can never wipe a profile's links.
 */
export function profileInput(
  clientId: string,
  recordKey: string,
  values: ProfileFormValues,
  links: { areas: boolean; pages: boolean },
): Record<string, unknown> {
  const hours: Record<string, string> = {};
  for (const day of HOURS_DAYS) {
    const text = values[`hours_${day}`].trim();
    if (text) hours[day] = text;
  }
  const categories = splitList(values.additional_categories);
  return {
    client_id: clientId,
    record_key: recordKey,
    ...withoutEmpty({
      business_name: values.business_name,
      address_line1: values.address_line1,
      address_line2: values.address_line2,
      city: values.city,
      region: values.region,
      postal_code: values.postal_code,
      country: values.country,
      phone: values.phone,
      website_url: values.website_url,
      gbp_primary_category: values.gbp_primary_category,
      google_place_id: values.google_place_id,
      profile_url: values.profile_url,
      gbp_management_status: values.gbp_management_status,
      verification_status: values.verification_status,
    }),
    ...(categories.length ? { gbp_additional_categories: categories } : {}),
    ...(Object.keys(hours).length ? { hours_observed: hours } : {}),
    ...(links.areas ? { service_area_ids: values.service_area_ids } : {}),
    ...(links.pages ? { page_ids: values.page_ids } : {}),
  };
}

export const postFormSchema = z.object({
  gbp_profile_id: z.string().min(1, "Choose the profile this post is for."),
  gbp_post_content: z
    .string()
    .trim()
    .min(1, "Write the post.")
    .max(POST_CONTENT_MAX, `A post can be at most ${POST_CONTENT_MAX.toLocaleString("en-US")} characters.`),
  post_type: z.string(),
  cta_type: z.string(),
  cta_url: optionalUrl,
  landing_page_id: z.string(),
  evidence_notes: optionalText(NOTE_MAX),
});
export type PostFormValues = z.infer<typeof postFormSchema>;

export function postFormDefaults(post: GbpPost | null | undefined, profiles: GbpProfile[]): PostFormValues {
  return {
    gbp_profile_id: post?.gbp_profile_id ?? (profiles.length === 1 ? profiles[0].id : ""),
    gbp_post_content: post?.gbp_post_content ?? "",
    post_type: post?.post_type ?? "update",
    cta_type: post?.cta_type ?? NO_CHOICE,
    cta_url: post?.cta_url ?? "",
    landing_page_id: post?.landing_page_id ?? NO_CHOICE,
    evidence_notes: post?.evidence_notes ?? "",
  };
}

export function postInput(clientId: string, recordKey: string, values: PostFormValues): Record<string, unknown> {
  return {
    client_id: clientId,
    record_key: recordKey,
    ...withoutEmpty({
      gbp_profile_id: values.gbp_profile_id,
      gbp_post_content: values.gbp_post_content,
      post_type: values.post_type,
      cta_type: values.cta_type,
      cta_url: values.cta_url,
      landing_page_id: values.landing_page_id,
      evidence_notes: values.evidence_notes,
    }),
  };
}

/** What a person fills in to record that they published a post themselves. */
export const publishedFormSchema = z.object({
  published_url: requiredUrl,
  published_date: optionalDate,
  gbp_post_id: optionalText(300),
  note: optionalText(NOTE_MAX),
});
export type PublishedFormValues = z.infer<typeof publishedFormSchema>;

export function postStateInput(
  clientId: string,
  postId: string,
  state: PostState,
  extra: { note?: string; published?: PublishedFormValues } = {},
): Record<string, unknown> {
  const published = state === "published" ? extra.published : undefined;
  return {
    client_id: clientId,
    post_id: postId,
    state,
    ...withoutEmpty({
      note: published ? published.note : state === "approved" || state === "rejected" ? extra.note : undefined,
      published_url: published?.published_url,
      published_date: published?.published_date,
      gbp_post_id: published?.gbp_post_id,
    }),
  };
}
