import { gridSpots } from "../../../supabase/functions/_shared/fulfillment/localRankGrid";

type Location = { lat: number; lng: number };
export type SiteRank = Location & { rank: number | null };

function inBounds(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 85 && Math.abs(lng) <= 180;
}

const decimal = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const coordinate = new Intl.NumberFormat("en-US", { useGrouping: false, maximumSignificantDigits: 17 });

/** Keep the input order and decimal precision, including positions close to latitude or longitude zero. */
export function formatLocations(points: readonly Location[]): string {
  return points.map(p => coordinate.format(p.lat) + "," + coordinate.format(p.lng)).join("\n");
}

export function parseLocations(raw: string): Location[] | null {
  if (typeof raw !== "string") return null;
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length !== 9) return null;
  const points: Location[] = [];
  for (const line of lines) {
    const pair = line.split(",").map(s => s.trim());
    if (pair.length !== 2 || !pair.every(s => decimal.test(s))) return null;
    const [lat, lng] = pair.map(Number);
    if (!inBounds(lat, lng) || points.some(p => p.lat === lat && p.lng === lng)) return null;
    points.push({ lat, lng });
  }

  const latitudes = points.map(p => p.lat);
  const longitudes = points.map(p => p.lng);
  const span = Math.max(
    Math.max(...latitudes) - Math.min(...latitudes),
    Math.max(...longitudes) - Math.min(...longitudes),
  );
  if (span > 2) return null;

  // A local grid must cover an area. Use triangles from the first point to
  // handle any row order and discount floating point noise on diagonal lines.
  const [a] = points;
  const tolerance = 360 * Number.EPSILON * span;
  const hasArea = points.some(b => points.some(c =>
    Math.abs((b.lat - a.lat) * (c.lng - a.lng) - (b.lng - a.lng) * (c.lat - a.lat)) > tolerance
  ));
  return hasArea ? points : null;
}

/** Pair by index only. X is a measured absence. Missing or malformed results invalidate the set. */
export function rankedSites(raw: string, maps: string): SiteRank[] | null {
  const points = parseLocations(raw);
  if (!points || typeof maps !== "string") return null;
  const ranks = maps.split(",").map(s => s.trim());
  if (ranks.length !== points.length || !ranks.every(s => /^(?:[1-9]\d?|100|X)$/.test(s))) return null;
  return points.map((point, i) => ({ ...point, rank: ranks[i] === "X" ? null : Number(ranks[i]) }));
}

/** Same northwest-to-southeast ordering and precision as the DataForSEO collector. */
export function locationsFromGrid(lat: number, lng: number, spacingM: number): string {
  if (!inBounds(lat, lng)) throw new Error("Enter a center latitude from -85 to 85 and longitude from -180 to 180.");
  if (!Number.isFinite(spacingM) || spacingM < 100 || spacingM > 10000) {
    throw new Error("Enter a grid spacing from 100 to 10,000 meters.");
  }
  const raw = formatLocations(gridSpots(3, spacingM, lat, lng));
  if (!parseLocations(raw)) throw new Error("The grid exceeds map bounds. Choose a different center or smaller spacing.");
  return raw;
}

// Compare two actual searches, never an average or a distance to the office.
// Straight-line separation via the haversine formula, rounded only for display.
function milesBetween(a: Location, b: Location) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

/** Prefer a nearby contrast from the top three to outside the first ten.
 * Only use observed positions. X is a bound and cannot become a numbered result. */
export function nearbyContrast(points: SiteRank[]) {
  type Contrast = { high: number; low: number; miles: number; direction: string };
  let best: Contrast | undefined;
  for (const high of points) {
    if (high.rank === null || high.rank > 3) continue;
    for (const low of points) {
      if (low.rank === null || low.rank < 7) continue;
      const miles = milesBetween(high, low);
      if (miles > 5) continue;
      // Use cardinal directions only for points on the same grid line.
      const direction = high.lng === low.lng ? (low.lat < high.lat ? "south" : "north")
        : high.lat === low.lat ? (low.lng < high.lng ? "west" : "east") : "away";
      if (!best || (low.rank > 10 && best.low <= 10) ||
          ((low.rank > 10) === (best.low > 10) && miles < best.miles)) {
        best = { high: high.rank, low: low.rank, miles, direction };
      }
    }
  }
  return best;
}
