import type { Database, Tables } from "@/integrations/supabase/types";
import {
  compareValues,
  daysBefore,
  daysUntil,
  formatDate,
  humanize,
  labelFrom,
  relativeDays,
} from "@/lib/fulfillment/records";

/**
 * Plain-language labels and pure rules for Website Management.
 * Nothing here reads or writes data.
 */

/** A page without its full text, which this screen never reads. */
export type WebsitePageRow = Omit<Tables<"website_pages">, "full_content">;
export const WEBSITE_PAGE_COLUMNS =
  "id, client_id, url, page_path, canonical_url, page_title, h1, meta_description, page_type, content_status, content_topic, index_status, is_indexable, http_status, word_count, last_crawled_at, published_on, classification_status, discovery_method, data_source, source_url, provider_result_id, first_discovered_on, last_verified_at, verification_status, record_key, created_at, updated_at";

export type HealthCheckRow = Tables<"website_health_checks">;
export type DomainRow = Tables<"client_domains">;
export type ContactRow = Pick<
  Tables<"client_contacts">,
  "id" | "full_name" | "client_contact_role" | "client_contact_email" | "phone" | "approval_authority" | "is_primary" | "status"
> &
  /** Read for the edit form. Optional so older fixtures and callers stay valid. */
  Partial<Pick<Tables<"client_contacts">, "notes" | "updated_at" | "last_verified_at">>;
/** Which tool account holds which part of a domain (registrar, DNS, hosting). */
export type DomainAccountRow = Pick<Tables<"client_domain_accounts">, "domain_id" | "tool_id" | "account_role">;
export type RoutineRow = Tables<"automation_routines">;
export type ToolRow = Database["public"]["Functions"]["fulfillment_list_tools"]["Returns"][number];
export type NamedRef = { id: string; name: string };
export type PageLink = { page_id: string; ref_id: string; relation_state: string };
export type PageKeyword = { page_id: string; keyword_id: string; keyword: string; device: string; relation_state: string };
export type PageIssue = { page_id: string; issue_id: string; issue_type: string; seo_severity: string; issue_state: string };

export interface WebsiteManagementRaw {
  pages: WebsitePageRow[];
  pageServices: PageLink[];
  pageServiceAreas: PageLink[];
  services: NamedRef[];
  serviceAreas: NamedRef[];
  /** Health checks from the last 30 days, newest first. */
  healthChecks: HealthCheckRow[];
  domains: DomainRow[];
  tools: ToolRow[];
  routines: RoutineRow[];
  /** Empty when the caller may not see contacts. */
  contacts: ContactRow[];
  /** Empty when the SEO Workbook is not active for the client. */
  pageKeywords: PageKeyword[];
  pageIssues: PageIssue[];
  /** Left out, or empty, when the caller may not see them. */
  domainAccounts?: DomainAccountRow[];
}

/* ------------------------------------------------------------------ */
/* Daily Health Log                                                    */
/* ------------------------------------------------------------------ */

export const HEALTH_CHECKS = [
  "reachability",
  "tls",
  "domain_expiry",
  "https_redirect",
  "robots_txt",
  "sitemap",
  "homepage_content",
  "indexability",
] as const;
export type HealthCheckKey = (typeof HEALTH_CHECKS)[number];

export const HEALTH_CHECK_LABELS: Record<HealthCheckKey, string> = {
  reachability: "Site loads",
  tls: "Security certificate",
  domain_expiry: "Domain renewal",
  https_redirect: "Secure redirect",
  robots_txt: "Robots file",
  sitemap: "Sitemap",
  homepage_content: "Homepage content",
  indexability: "Can be indexed",
};

/** Short column headings for the log table. The full name is always given beside them for screen readers. */
export const HEALTH_CHECK_SHORT_LABELS: Record<HealthCheckKey, string> = {
  reachability: "Loads",
  tls: "Cert",
  domain_expiry: "Domain",
  https_redirect: "HTTPS",
  robots_txt: "Robots",
  sitemap: "Sitemap",
  homepage_content: "Home",
  indexability: "Index",
};

export const HEALTH_RESULTS = ["pass", "warn", "fail", "unknown"] as const;
export type HealthResult = (typeof HEALTH_RESULTS)[number];

export const HEALTH_RESULT_LABELS: Record<HealthResult, string> = {
  pass: "Pass",
  warn: "Warning",
  fail: "Fail",
  unknown: "Not tested",
};

/** Anything that is not plainly pass, warn or fail is "not tested". It is never read as a pass. */
export function healthResult(value: unknown): HealthResult {
  return value === "pass" || value === "warn" || value === "fail" ? value : "unknown";
}
export const healthResultLabel = (value: unknown) => HEALTH_RESULT_LABELS[healthResult(value)];
export const healthCheckLabel = (value: string | null | undefined) => labelFrom(HEALTH_CHECK_LABELS, value);

export const HEALTH_LOG_DAYS = 30;
/** First day shown in the log: the last 30 days, counting today. */
export const healthLogSince = (today: string) => daysBefore(today, HEALTH_LOG_DAYS - 1);

export const checksTestedLabel = (row: Pick<HealthCheckRow, "checks_tested">) =>
  `${row.checks_tested ?? 0} of ${HEALTH_CHECKS.length} tested`;

export function responseTimeLabel(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "Not measured";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
}

export interface HealthFinding {
  check: string;
  result: HealthResult;
  detail: string;
}

/** Findings are stored as free-form JSON. Entries that are not in the expected shape are left out. */
export function parseFindings(value: unknown): HealthFinding[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): HealthFinding[] => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    const detail = typeof record.detail === "string" ? record.detail.trim() : "";
    const check = typeof record.check === "string" ? record.check : "";
    if (!detail && !check) return [];
    return [{ check, result: healthResult(record.result), detail }];
  });
}

/** The sites that have a health record, alphabetically. */
export function healthSites(rows: Pick<HealthCheckRow, "site_url">[]): string[] {
  return [...new Set(rows.map((r) => r.site_url))].sort((a, b) => a.localeCompare(b));
}

/** One site's days, newest first, within the last 30 days. */
export function healthRowsForSite(rows: HealthCheckRow[], siteUrl: string | null, today: string): HealthCheckRow[] {
  const since = healthLogSince(today);
  return rows
    .filter((r) => r.site_url === siteUrl && r.check_date >= since)
    .sort((a, b) => compareValues(a.check_date, b.check_date, "desc"));
}

export const EXPIRY_SOON_DAYS = 30;

export interface ExpiryInfo {
  date: string;
  days: number;
  /** Expires in under 30 days, or already has. */
  soon: boolean;
  expired: boolean;
}

export function expiryInfo(date: string | null | undefined, today: string): ExpiryInfo | null {
  const days = daysUntil(date, today);
  if (!date || days === null) return null;
  return { date, days, soon: days < EXPIRY_SOON_DAYS, expired: days < 0 };
}

export const isExpiringSoon = (date: string | null | undefined, today: string) => expiryInfo(date, today)?.soon ?? false;

export function expiryText(info: ExpiryInfo): string {
  return `${info.expired ? "expired" : "expires"} ${formatDate(info.date)} (${relativeDays(info.days)})`;
}

export interface HealthSummary {
  latest: HealthCheckRow | null;
  status: HealthResult;
  tls: ExpiryInfo | null;
  domain: ExpiryInfo | null;
  /** One plain sentence or two for the top of the log. */
  text: string;
}

/** The latest day's result for one site, plus any certificate or domain date that is close. */
export function healthSummary(rows: HealthCheckRow[], today: string): HealthSummary {
  const latest = [...rows].sort((a, b) => compareValues(a.check_date, b.check_date, "desc"))[0] ?? null;
  if (!latest) {
    return {
      latest: null,
      status: "unknown",
      tls: null,
      domain: null,
      text: "No health checks were recorded in the last 30 days.",
    };
  }
  const status = healthResult(latest.overall_status);
  const tls = expiryInfo(latest.tls_expires_on, today);
  const domain = expiryInfo(latest.domain_expires_on, today);
  const parts = [`Latest check, ${formatDate(latest.check_date)}: ${HEALTH_RESULT_LABELS[status]}, ${checksTestedLabel(latest)}.`];
  if (tls?.soon) parts.push(`The security certificate ${expiryText(tls)}.`);
  if (domain?.soon) parts.push(`The domain ${expiryText(domain)}.`);
  if (!tls?.soon && !domain?.soon) parts.push("No certificate or domain date is within 30 days.");
  return { latest, status, tls, domain, text: parts.join(" ") };
}

/* ------------------------------------------------------------------ */
/* Pages, domains, tools, contacts, routines                           */
/* ------------------------------------------------------------------ */

export const PAGE_TYPE_LABELS: Record<string, string> = {
  home: "Home",
  homepage: "Home",
  service: "Service",
  location: "Location",
  city: "Location",
  blog: "Blog post",
  blog_post: "Blog post",
  faq: "Questions and answers",
  about: "About",
  contact: "Contact",
  legal: "Legal",
  landing: "Landing page",
  case_study: "Case study",
  pillar: "Pillar",
  other: "Other",
};
export const pageTypeLabel = (v: string | null | undefined) => (v ? labelFrom(PAGE_TYPE_LABELS, v) : "Not classified");
export const pageStatusLabel = (v: string | null | undefined) => (v ? humanize(v) : "Not recorded");

export const AUTO_RENEWAL_LABELS: Record<string, string> = { on: "On", off: "Off", unknown: "Not known" };
export const autoRenewalLabel = (v: string | null | undefined) => labelFrom(AUTO_RENEWAL_LABELS, v || "unknown");

export const TOOL_ACCESS_LABELS: Record<string, string> = {
  active: "Access working",
  pending: "Access requested",
  revoked: "Access removed",
  unknown: "Not known",
};
export const toolAccessLabel = (v: string | null | undefined) => labelFrom(TOOL_ACCESS_LABELS, v || "unknown");

export const PLATFORM_LABELS: Record<string, string> = {
  duda: "Duda",
  wordpress: "WordPress",
  webflow: "Webflow",
  shopify: "Shopify",
  custom: "Custom built",
  other: "Other",
};
export const platformLabel = (v: string | null | undefined) => (v ? labelFrom(PLATFORM_LABELS, v) : "Not a website platform");

export const APPROVAL_AUTHORITY_LABELS: Record<string, string> = {
  none: "Cannot approve",
  content: "Can approve content",
  publish: "Can approve publishing",
  spend: "Can approve spending",
  all: "Can approve everything",
};
export const approvalAuthorityLabel = (v: string | null | undefined) => labelFrom(APPROVAL_AUTHORITY_LABELS, v || "none");

export const ROUTINE_STATES = ["active", "paused", "held", "proposed", "retired", "unknown"] as const;
export const ROUTINE_STATE_LABELS: Record<string, string> = {
  active: "Active",
  paused: "Paused",
  held: "Held",
  proposed: "Proposed",
  retired: "Retired",
  unknown: "Not known",
};
export const routineStateLabel = (v: string | null | undefined) => labelFrom(ROUTINE_STATE_LABELS, v || "unknown");

export const ROUTINE_TRIGGER_LABELS: Record<string, string> = {
  viktor: "Viktor",
  claude_routine: "Claude routine",
  chatgpt: "ChatGPT",
  supabase_cron: "Database schedule",
  vercel_cron: "Hosting schedule",
  clickup: "ClickUp",
  person: "A person",
  unknown: "Not known",
};
export const routineTriggerLabel = (v: string | null | undefined) => labelFrom(ROUTINE_TRIGGER_LABELS, v || "unknown");

export const ROUTINE_RUN_LABELS: Record<string, string> = { ok: "Succeeded", failed: "Failed", unknown: "Not reported" };
export const routineRunLabel = (v: string | null | undefined) => labelFrom(ROUTINE_RUN_LABELS, v || "unknown");

export const ROUTINES_NOTICE =
  "This is a register of routines. Listing a routine here does not start it, schedule it or approve it.";

/** The address to show for a page: its full address when known, otherwise its path. */
export const pageAddress = (page: Pick<WebsitePageRow, "url" | "page_path">) => page.url || page.page_path;
