/**
 * Fulfillment module catalogue and the pure rules that decide what a staff
 * user sees. The database is the authority (has_fulfillment_module and RLS);
 * these helpers only mirror it so the UI can reflect it.
 */

export const FULFILLMENT_FLAG = "fulfillment";

export const MODULE_KEYS = [
  "website",
  "seo",
  "aeo",
  "authority",
  "ai_visibility",
  "local_seo",
  "google_ads",
] as const;

export type FulfillmentModuleKey = (typeof MODULE_KEYS)[number];

export const MODULE_STATES = ["not_configured", "configured", "active", "paused", "ended"] as const;
export type FulfillmentModuleState = (typeof MODULE_STATES)[number];

export interface ModuleDefinition {
  key: FulfillmentModuleKey;
  label: string;
  shortLabel: string;
  /** URL segment under /fulfillment/ */
  slug: string;
  summary: string;
}

/** Display metadata. Order and availability come from the database. */
export const MODULE_DEFINITIONS: Record<FulfillmentModuleKey, ModuleDefinition> = {
  website: {
    key: "website",
    label: "Website Management",
    shortLabel: "Website",
    slug: "website",
    summary: "Page inventory, site health and change evidence.",
  },
  seo: {
    key: "seo",
    label: "SEO Workbook",
    shortLabel: "SEO Workbook",
    slug: "seo",
    summary: "Keywords, target pages, rankings and technical issues.",
  },
  aeo: {
    key: "aeo",
    label: "AEO Buyer Question Map",
    shortLabel: "Buyer Questions",
    slug: "buyer-questions",
    summary: "Buyer questions by stage, with the pages that answer them.",
  },
  authority: {
    key: "authority",
    label: "Business Authority Map",
    shortLabel: "Authority Map",
    slug: "authority",
    summary: "Credentials, citations, reviews, backlinks and media.",
  },
  ai_visibility: {
    key: "ai_visibility",
    label: "AI Visibility Tracking",
    shortLabel: "AI Visibility",
    slug: "ai-visibility",
    summary: "How AI assistants mention and cite the business.",
  },
  local_seo: {
    key: "local_seo",
    label: "Local SEO / Google Business Profile Management",
    shortLabel: "Local SEO",
    slug: "local-seo",
    summary: "Business profiles, local rankings and listings.",
  },
  google_ads: {
    key: "google_ads",
    label: "Google Ads Management",
    shortLabel: "Google Ads",
    slug: "google-ads",
    summary: "Campaigns, change receipts and performance snapshots.",
  },
};

export const STATE_LABELS: Record<FulfillmentModuleState, string> = {
  not_configured: "Not configured",
  configured: "Configured",
  active: "Active",
  paused: "Paused",
  ended: "Ended",
};

export function isModuleKey(value: unknown): value is FulfillmentModuleKey {
  return typeof value === "string" && (MODULE_KEYS as readonly string[]).includes(value);
}

export function isModuleState(value: unknown): value is FulfillmentModuleState {
  return typeof value === "string" && (MODULE_STATES as readonly string[]).includes(value);
}

export function moduleFromSlug(slug: string | undefined): ModuleDefinition | null {
  if (!slug) return null;
  return Object.values(MODULE_DEFINITIONS).find((m) => m.slug === slug) ?? null;
}

export function modulePath(key: FulfillmentModuleKey): string {
  return `/fulfillment/${MODULE_DEFINITIONS[key].slug}`;
}

export interface EntitlementLike {
  state: string;
  effective_from: string | null;
  effective_to: string | null;
}

/** Local calendar date as YYYY-MM-DD, comparable with Postgres date strings. */
export function todayISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Mirrors has_fulfillment_module: active, available, and inside its dates.
 * Anything unknown or malformed is treated as not entitled.
 */
export function isEntitled(
  entitlement: EntitlementLike | null | undefined,
  isAvailable: boolean,
  today: string = todayISO(),
): boolean {
  if (!entitlement || !isAvailable) return false;
  if (entitlement.state !== "active") return false;
  if (entitlement.effective_from && entitlement.effective_from > today) return false;
  if (entitlement.effective_to && entitlement.effective_to < today) return false;
  return true;
}

/** Roles allowed into Fulfillment at all (decision D1: web designers are not). */
export function canUseFulfillment(role: string | null | undefined): boolean {
  return role === "admin" || role === "fmm";
}

const CLICKUP_BOARD_URL = /^https:\/\/app\.clickup\.com\/\S+$/;

/** Same rule as the database check constraint on client_clickup_mappings.board_url. */
export function isClickUpBoardUrl(url: string | null | undefined): url is string {
  if (!url || !CLICKUP_BOARD_URL.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "app.clickup.com";
  } catch {
    return false;
  }
}

export type BoardLinkStatus = "ready" | "missing" | "unverified" | "invalid";

export interface MappingLike {
  board_url: string | null;
  mapping_state: string;
}

/** Only a verified mapping with a well-formed ClickUp URL produces a link. */
export function boardLinkStatus(mapping: MappingLike | null | undefined): BoardLinkStatus {
  if (!mapping || !mapping.board_url) return "missing";
  if (mapping.mapping_state === "invalid" || !isClickUpBoardUrl(mapping.board_url)) return "invalid";
  if (mapping.mapping_state !== "verified") return "unverified";
  return "ready";
}
