import { blankProspect, type Prospect } from "./types";

// Shared profiles cannot identify the company's own site for review or deduplication.
const sharedHosts = [
  "google.com", "googleusercontent.com", "business.site", "goo.gl", "g.page",
  "facebook.com", "instagram.com", "linkedin.com", "linktr.ee", "youtube.com",
  "yelp.com", "yellowpages.com", "bbb.org", "mapquest.com", "tripadvisor.com",
  "healthgrades.com", "zocdoc.com", "webmd.com", "psychologytoday.com",
  "vitals.com", "avvo.com", "justia.com", "findlaw.com", "angi.com", "houzz.com",
];

export function normalizeDomain(input: string): string {
  const value = input.trim();
  if (!value || /[\\\s<>"{}]/.test(value) || /^(?:https?:\/\/)?\//i.test(value)) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (url.username || url.password) return "";
    const host = url.hostname.replace(/^www\./, "").replace(/\.$/, "");
    // Require DNS labels, no IP literals or single-label names.
    if (host.length > 253 || /\.(?:local|localhost|internal)$/.test(host)) return "";
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return "";
    return host;
  } catch {
    return "";
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function field(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function candidate(item: Record<string, unknown>): Prospect | null {
  if (item.type !== "maps_search" && item.type !== "maps_paid_item") return null;
  const company = field(item.title);
  const domain = normalizeDomain(field(item.domain) || field(item.url));
  if (!company || !domain || sharedHosts.some(host => domain === host || domain.endsWith("." + host))) return null;

  const address = record(item.address_info);
  const { value, votes_count: votes, rating_type: scale, rating_max: max } = record(item.rating);
  const fiveStar = (scale == null || scale === "Max5") && (max == null || max === 5);
  return {
    ...blankProspect,
    company,
    domain,
    industry: field(item.category),
    market: [field(address.city), field(address.region)].filter(Boolean).join(", "),
    reviews: typeof votes === "number" && Number.isSafeInteger(votes) && votes >= 0 ? votes : null,
    rating: fiveStar && typeof value === "number" && value >= 1 && value <= 5 ? value : null,
  };
}

/** Completed DataForSEO Google Maps task_get/advanced or live/advanced responses.
 * A single listing is discovery evidence only. It cannot establish a grid ranking. */
export function discover(payload: unknown, knownDomains: string[]): Prospect[] {
  const response = record(payload);
  if (response.status_code !== 20000) return [];
  const known = new Set(knownDomains.map(normalizeDomain));
  const prospects: Prospect[] = [];
  for (const task of list(response.tasks).map(record)) {
    if (task.status_code !== 20000) continue;
    for (const result of list(task.result).map(record)) {
      if (result.type !== "maps") continue;
      for (const item of list(result.items)) {
        const row = candidate(record(item));
        if (!row || known.has(row.domain)) continue;
        known.add(row.domain);
        prospects.push(row);
      }
    }
  }
  return prospects;
}
