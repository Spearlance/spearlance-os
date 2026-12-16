import { getDomain } from "tldts";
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

// A shared registrable domain is a review signal, not proof of common ownership.
// Keep one related example per host, preferring a suppressed record over any other.
export function relatedSites(saved: Pick<Prospect, "domain" | "stage">[], incoming: Pick<Prospect, "domain">[]) {
  type Site = { domain: string; stage: Prospect["stage"] | "import" };
  const groups = new Map<string, Map<string, Site>>();
  function add(input: string, stage: Site["stage"]) {
    const domain = normalizeDomain(input);
    const root = domain && getDomain(domain, { allowPrivateDomains: true });
    if (!root) return;
    const group = groups.get(root) ?? new Map<string, Site>();
    if (!group.has(domain) || stage === "suppressed") group.set(domain, { domain, stage });
    groups.set(root, group);
  }
  saved.forEach(row => add(row.domain, row.stage));
  incoming.forEach(row => add(row.domain, "import"));
  const related = new Map<string, Site>();
  for (const group of groups.values()) {
    if (group.size < 2) continue;
    const sites = Array.from(group.values());
    const suppressed = sites.filter(site => site.stage === "suppressed");
    const first = suppressed[0] ?? sites[0];
    const other = suppressed[1] ?? (first === sites[0] ? sites[1] : sites[0]);
    for (const site of sites) related.set(site.domain, site === first ? other : first);
  }
  return related;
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

type Source = "DataForSEO Maps" | "Apify Maps" | "Leads Finder" | "Company list";
export type Suggestion = {
  prospect: Prospect;
  sources: Source[];
  multiplePlaces: boolean;
};

type Listing = {
  source: Source;
  company: unknown;
  website: unknown;
  industry?: unknown;
  city?: unknown;
  region?: unknown;
  rating?: unknown;
  reviews?: unknown;
  placeId?: unknown;
};

function* mapsListings(response: Record<string, unknown>): Generator<Listing> {
  if (response.status_code !== 20000) return;
  for (const task of list(response.tasks).map(record)) {
    if (task.status_code !== 20000) continue;
    for (const result of list(task.result).map(record)) {
      if (result.type !== "maps") continue;
      for (const item of list(result.items).map(record)) {
        if (item.type !== "maps_search" && item.type !== "maps_paid_item") continue;
        if (item.is_closed || item.is_temporarily_closed) continue;
        const address = record(item.address_info);
        const { value, votes_count, rating_type, rating_max } = record(item.rating);
        const fiveStar = (rating_type == null || rating_type === "Max5") && (rating_max == null || rating_max === 5);
        yield {
          source: "DataForSEO Maps", company: item.title, website: field(item.domain) || item.url,
          city: address.city, region: address.region, industry: item.category,
          rating: fiveStar ? value : null, reviews: votes_count, placeId: item.place_id,
        };
      }
    }
  }
}

function* datasetListings(items: unknown[], excluded: Set<string>): Generator<Listing> {
  for (const raw of items) {
    const item = record(raw);
    // An explicit exclusion in any selected dataset wins over every other
    // suggestion for that domain, regardless of file order. Nothing is persisted.
    const blocked = /^(?:suppressed|unsubscribed|do_not_contact|bounced|complained|opted_out)$/i;
    if (item.do_not_contact || item.unsubscribed || item.suppressed || item.opted_out ||
        blocked.test(field(item.status)) || blocked.test(field(item.stage))) {
      for (const site of [item.company_domain, item.companyDomain, item.company_website, item.domain, item.website]) {
        const domain = normalizeDomain(field(site));
        if (domain) excluded.add(domain);
      }
      continue;
    }
    if (item.permanentlyClosed || item.temporarilyClosed || item.error) continue;
    if (field(item.title) && (field(item.placeId) || "totalScore" in item || "reviewsCount" in item)) {
      // The Maps URL points at the listing, never use it as the business website.
      yield {
        source: "Apify Maps", company: item.title, website: item.website,
        industry: item.categoryName, city: item.city, region: item.state,
        rating: item.totalScore, reviews: item.reviewsCount, placeId: item.placeId,
      };
    } else if ("company_domain" in item || "company_website" in item || "companyDomain" in item) {
      // Leads Finder and its normalized form. Top-level city/state belong to the person.
      yield {
        source: "Leads Finder", company: field(item.company_name) || item.companyName,
        website: field(item.company_domain) || field(item.companyDomain) || item.company_website,
        industry: item.industry, city: item.company_city, region: item.company_state,
      };
    } else if (field(item.company_name) && !item.status && !item.stage) {
      // Company-only projections. Avoid importing another queue's workflow records.
      yield {
        source: "Company list", company: item.company_name, website: field(item.domain) || item.website,
        industry: item.industry, city: item.city, region: item.state,
      };
    }
  }
}

function candidate(item: Listing): Prospect | null {
  const company = field(item.company);
  const domain = normalizeDomain(field(item.website));
  if (!company || /^unknown$/i.test(company) || !domain ||
    sharedHosts.some(host => domain === host || domain.endsWith("." + host))) return null;
  const { reviews, rating } = item;
  return {
    ...blankProspect,
    company,
    domain,
    industry: field(item.industry),
    market: [field(item.city), field(item.region)].filter(Boolean).join(", "),
    reviews: typeof reviews === "number" && Number.isSafeInteger(reviews) && reviews >= 0 ? reviews : null,
    rating: typeof rating === "number" && rating >= 1 && rating <= 5 ? rating : null,
  };
}

// Prefer a complete Maps listing. Never splice ratings, locations or reviews from
// different offices into one record. Source labels are only for the local preview.
const priority: Source[] = ["DataForSEO Maps", "Apify Maps", "Company list", "Leads Finder"];
function completeness(row: Prospect) {
  return Number(row.reviews !== null) + Number(row.rating !== null) + Number(!!row.market) + Number(!!row.industry);
}

export function compareDiscovery(payloads: unknown[], knownDomains: string[]): Suggestion[] {
  const excluded = new Set(knownDomains.map(normalizeDomain));
  const optOuts = new Set<string>();
  const byDomain = new Map<string, { matches: Map<Source, Prospect>; places: Set<string> }>();
  for (const payload of payloads) {
    const listings = Array.isArray(payload) ? datasetListings(payload, optOuts) : mapsListings(record(payload));
    for (const item of listings) {
      const prospect = candidate(item);
      if (!prospect || excluded.has(prospect.domain)) continue;
      const group = byDomain.get(prospect.domain) ?? { matches: new Map<Source, Prospect>(), places: new Set<string>() };
      if (field(item.placeId)) group.places.add(field(item.placeId));
      const previous = group.matches.get(item.source);
      if (!previous || completeness(prospect) > completeness(previous)) group.matches.set(item.source, prospect);
      byDomain.set(prospect.domain, group);
    }
  }
  if (optOuts.size) {
    const root = (site: string) => getDomain(site, { allowPrivateDomains: true }) || site;
    const families = new Set([...optOuts].map(root));
    for (const domain of byDomain.keys()) if (families.has(root(domain))) byDomain.delete(domain);
  }
  return Array.from(byDomain.values(), ({ matches, places }) => {
    const sources = priority.filter(source => matches.has(source));
    const maps = sources.filter(source => source === "DataForSEO Maps" || source === "Apify Maps");
    const choices = maps.length ? maps : sources;
    const first = choices.reduce((a, b) => completeness(matches.get(b)!) > completeness(matches.get(a)!) ? b : a);
    return {
      prospect: matches.get(first)!,
      sources: [first, ...sources.filter(source => source !== first)],
      multiplePlaces: places.size > 1,
    };
  });
}
