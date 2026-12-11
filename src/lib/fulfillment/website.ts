import type { Database, Tables } from "@/integrations/supabase/types";
import { MODULE_DEFINITIONS, isModuleKey } from "@/lib/fulfillment/modules";
import {
  NOT_RECORDED,
  compareValues,
  daysBefore,
  daysUntil,
  formatDate,
  formatNumber,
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
  "id, client_id, url, page_path, canonical_url, page_title, h1, meta_description, page_type, content_status, content_topic, index_status, is_indexable, http_status, word_count, last_crawled_at, published_on, classification_status, discovery_method, data_source, source_url, provider_result_id, first_discovered_on, last_verified_at, verification_status, record_key, created_at, updated_at, verified_by";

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
  /** What sort of finding it is, for example "off_domain_redirect". Null on older rows. */
  kind: string | null;
  /** The entry point it was seen on, when it belongs to one. */
  entryPoint: string | null;
}

export const FINDING_KIND_LABELS: Record<string, string> = {
  unreachable: "No response",
  http_error: "Error response",
  off_domain_redirect: "Ended on another site",
  https_downgrade: "Sent from HTTPS to HTTP",
  no_https_upgrade: "Never reached HTTPS",
  not_collected: "Not collected",
  tls_lookup_error: "Certificate probe failed",
  measurement: "Measurement",
  note: "Note",
};
export const findingKindLabel = (kind: string | null | undefined) => (kind ? labelFrom(FINDING_KIND_LABELS, kind) : null);

/** Findings are stored as free-form JSON. Entries that are not in the expected shape are left out. */
export function parseFindings(value: unknown): HealthFinding[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): HealthFinding[] => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    const detail = typeof record.detail === "string" ? record.detail.trim() : "";
    const check = typeof record.check === "string" ? record.check : "";
    if (!detail && !check) return [];
    return [
      {
        check,
        result: healthResult(record.result),
        detail,
        kind: typeof record.kind === "string" && record.kind !== "" ? record.kind : null,
        entryPoint: typeof record.entry_point === "string" && record.entry_point !== "" ? record.entry_point : null,
      },
    ];
  });
}

/** The sites that have a health record, alphabetically. */
export function healthSites(rows: Pick<HealthCheckRow, "site_url">[]): string[] {
  return [...new Set(rows.map((r) => r.site_url))].sort((a, b) => a.localeCompare(b));
}

/** One site's days, newest first, within the last 30 days. */
export function healthRowsForSite<T extends HealthCheckRow>(rows: T[], siteUrl: string | null, today: string): T[] {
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

/* ------------------------------------------------------------------ */
/* The day in one word, and how much of it was tested                  */
/* ------------------------------------------------------------------ */

/**
 * A day of the log as the monitoring contract (version 2) returns it. The
 * extra fields are optional: they are missing where the newer backend is not
 * in place, and the screen then works from the eight checks alone.
 */
export type HealthDay = HealthCheckRow & {
  site_id?: string | null;
  health_summary?: string | null;
  fully_tested?: boolean | null;
  coverage_label?: string | null;
  worst_state_today?: string | null;
  first_failed_at?: string | null;
  recovered_at?: string | null;
  entry_points?: unknown;
  collection_status?: string | null;
  collection_reason?: string | null;
  collection_failed?: boolean | null;
  last_collection_failed_at?: string | null;
  confirmed?: boolean | null;
  last_submission_id?: string | null;
  last_observed_at?: string | null;
  untested?: string[] | null;
};

export const HEALTH_SUMMARIES = ["fail", "warn", "collection_failed", "unknown", "partial_pass", "pass"] as const;
export type HealthSummaryKey = (typeof HEALTH_SUMMARIES)[number];

/** "Passing so far" is deliberately not the word "Pass": a partly tested day is not a verified day. */
export const HEALTH_SUMMARY_LABELS: Record<HealthSummaryKey, string> = {
  fail: "Fail",
  warn: "Warning",
  collection_failed: "Not trusted",
  unknown: "Not tested",
  partial_pass: "Passing so far",
  pass: "All 8 passed",
};

export const HEALTH_SUMMARY_MEANINGS: Record<HealthSummaryKey, string> = {
  fail: "At least one check failed.",
  warn: "No check failed, at least one gave a warning.",
  collection_failed: "The latest monitoring run could not be trusted. Not an outage and not an all-clear.",
  unknown: "Nothing was tested.",
  partial_pass: "Everything that was tested passed, but not all eight checks were tested. Not fully verified.",
  pass: "All eight checks were tested and passed.",
};

export const COLLECTION_FAILED_TITLE = "Monitoring could not be trusted";
export const COLLECTION_FAILED_NOTE = "This is not an outage and not an all-clear.";
/** The reason as the end of a sentence: ": the reason." or just "." when none was given. */
export function collectionReasonText(reason: string | null | undefined): string {
  const given = (reason ?? "").trim();
  if (!given) return ".";
  return `: ${given}${/[.!?]$/.test(given) ? "" : "."}`;
}

type CheckValues = Partial<Record<HealthCheckKey, unknown>>;

export const checksTested = (checks: CheckValues) =>
  HEALTH_CHECKS.filter((check) => healthResult(checks[check]) !== "unknown").length;

/** The summary the eight checks themselves support. "pass" needs all eight tested and passed. */
export function summaryFromChecks(checks: CheckValues): Exclude<HealthSummaryKey, "collection_failed"> {
  const results = HEALTH_CHECKS.map((check) => healthResult(checks[check]));
  if (results.includes("fail")) return "fail";
  if (results.includes("warn")) return "warn";
  if (results.every((r) => r === "unknown")) return "unknown";
  return results.every((r) => r === "pass") ? "pass" : "partial_pass";
}

const isSummary = (value: unknown): value is HealthSummaryKey =>
  typeof value === "string" && (HEALTH_SUMMARIES as readonly string[]).includes(value);

/**
 * The day in one word. The server's own summary is used when it sent one,
 * except that "pass" is never taken on trust: it is shown only when all
 * eight checks on the row are themselves a pass. Without a server summary
 * the same rule is worked out from the eight checks.
 */
export function daySummary(row: HealthDay): HealthSummaryKey {
  const derived = summaryFromChecks(row);
  const stated = row.health_summary;
  if (!isSummary(stated)) {
    return row.collection_failed === true && derived !== "fail" && derived !== "warn" ? "collection_failed" : derived;
  }
  if (stated === "pass") return derived;
  return stated;
}

/** For example "4 of 8 checks tested". */
export function coverageLabel(row: HealthDay): string {
  if (typeof row.coverage_label === "string" && row.coverage_label.trim() !== "") return row.coverage_label;
  return `${checksTested(row)} of ${HEALTH_CHECKS.length} checks tested`;
}

/** A time of day such as "07:31". The time zone is the viewer's unless one is given. */
export function clockTime(value: string | null | undefined, timeZone?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone });
}

/** "Failed 07:31, recovered 09:10", or null for a day that never failed. */
export function recoveryLine(row: HealthDay, timeZone?: string): string | null {
  const failed = clockTime(row.first_failed_at, timeZone);
  if (!failed) return null;
  const recovered = clockTime(row.recovered_at, timeZone);
  return recovered ? `Failed ${failed}, recovered ${recovered}` : `Failed ${failed}, not recovered`;
}

export interface HealthSummary {
  latest: HealthDay | null;
  /** The day in one word. A partly tested day is "partial_pass", never "pass". */
  summary: HealthSummaryKey;
  /** The same as a plain result. It is "pass" only when all eight checks were tested and passed. */
  status: HealthResult;
  tls: ExpiryInfo | null;
  domain: ExpiryInfo | null;
  /** One plain sentence or two for the top of the log. */
  text: string;
}

/** The latest day's result for one site, plus any certificate or domain date that is close. */
export function healthSummary(rows: HealthDay[], today: string): HealthSummary {
  const latest = [...rows].sort((a, b) => compareValues(a.check_date, b.check_date, "desc"))[0] ?? null;
  if (!latest) {
    return {
      latest: null,
      summary: "unknown",
      status: "unknown",
      tls: null,
      domain: null,
      text: "No health checks were recorded in the last 30 days.",
    };
  }
  const summary = daySummary(latest);
  const status: HealthResult = summary === "pass" || summary === "warn" || summary === "fail" ? summary : "unknown";
  const tls = expiryInfo(latest.tls_expires_on, today);
  const domain = expiryInfo(latest.domain_expires_on, today);
  const parts = [`Latest check, ${formatDate(latest.check_date)}: ${HEALTH_SUMMARY_LABELS[summary]}, ${checksTestedLabel(latest)}.`];
  if (summary === "partial_pass") parts.push("Not every check was run, so this site is not fully verified.");
  if (latest.collection_failed === true || summary === "collection_failed") {
    parts.push(`${COLLECTION_FAILED_TITLE}${collectionReasonText(latest.collection_reason)} ${COLLECTION_FAILED_NOTE}`);
  }
  const recovery = recoveryLine(latest);
  if (recovery) parts.push(`${recovery}.`);
  if (tls?.soon) parts.push(`The security certificate ${expiryText(tls)}.`);
  if (domain?.soon) parts.push(`The domain ${expiryText(domain)}.`);
  if (!tls?.soon && !domain?.soon) parts.push("No certificate or domain date is within 30 days.");
  return { latest, summary, status, tls, domain, text: parts.join(" ") };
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

/* ------------------------------------------------------------------ */
/* Reading what the Fulfillment API returns                            */
/* ------------------------------------------------------------------ */

type Raw = Record<string, unknown>;
const asRecord = (value: unknown): Raw | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const records = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.map(asRecord).filter((v): v is Raw => v !== null) : [];
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const count = (value: unknown): number | null => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const flag = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
const textList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : [];

/* ------------------------------------------------------------------ */
/* Entry points and report history                                     */
/* ------------------------------------------------------------------ */

export type EntryPointState = HealthResult | "skipped";

export interface EntryPoint {
  label: string;
  requestedUrl: string;
  state: EntryPointState;
  httpStatus: number | null;
  finalUrl: string | null;
  finalHost: string | null;
  error: string | null;
  /** The request ended on a host that is not this site. */
  offDomain: boolean;
  /** An https request ended on http. */
  downgraded: boolean;
  /** Deliberately not requested. Not a result. */
  skipped: boolean;
}

export const ENTRY_POINT_LABELS: Record<string, string> = {
  https_apex: "HTTPS, bare domain",
  http_apex: "HTTP, bare domain",
  https_www: "HTTPS, www",
  http_www: "HTTP, www",
  https_host: "HTTPS",
  http_host: "HTTP",
};
export const entryPointLabel = (label: string | null | undefined) => labelFrom(ENTRY_POINT_LABELS, label);

/** Entry points are stored as JSON. Entries that are not in the expected shape are left out. */
export function parseEntryPoints(value: unknown): EntryPoint[] {
  return records(value).flatMap((e): EntryPoint[] => {
    const label = text(e.label);
    const requestedUrl = text(e.requested_url);
    if (!label && !requestedUrl) return [];
    const skipped = e.skipped === true || e.state === "skipped";
    return [
      {
        label: label ?? "",
        requestedUrl: requestedUrl ?? "",
        state: skipped ? "skipped" : healthResult(e.state),
        httpStatus: count(e.http_status),
        finalUrl: text(e.final_url),
        finalHost: text(e.final_host),
        error: text(e.error),
        offDomain: e.off_domain === true,
        downgraded: e.downgraded === true,
        skipped,
      },
    ];
  });
}

/** What happened at one entry point, in words. An entry point with no result reads "Not tested". */
export function entryPointStatus(point: EntryPoint): string {
  if (point.skipped) return "Skipped";
  if (point.state === "unknown") return HEALTH_RESULT_LABELS.unknown;
  const measured = point.httpStatus !== null ? `HTTP ${point.httpStatus}` : point.error ? "no response" : null;
  return measured ? `${HEALTH_RESULT_LABELS[point.state]} (${measured})` : HEALTH_RESULT_LABELS[point.state];
}

export const ENTRY_POINT_FLAGS = { offDomain: "Off-domain", downgraded: "Downgraded to HTTP", skipped: "Skipped" } as const;
export function entryPointFlags(point: EntryPoint): string[] {
  return [
    ...(point.offDomain ? [ENTRY_POINT_FLAGS.offDomain] : []),
    ...(point.downgraded ? [ENTRY_POINT_FLAGS.downgraded] : []),
    ...(point.skipped ? [ENTRY_POINT_FLAGS.skipped] : []),
  ];
}

export const COLLECTION_STATUS_LABELS: Record<string, string> = {
  ok: "Trusted",
  partial: "Partly collected",
  untrusted: "Not trusted",
};
export const collectionStatusLabel = (v: string | null | undefined) => (v ? labelFrom(COLLECTION_STATUS_LABELS, v) : "Not recorded");

/** One report received for a site and day. Reports that were not applied are kept too. */
export interface HealthReport {
  id: string;
  submissionId: string | null;
  collector: string | null;
  receivedAt: string | null;
  observedAt: string | null;
  collectionStatus: string | null;
  collectionReason: string | null;
  confirmed: boolean;
  /** Whether this report changed the state shown for the day. */
  applied: boolean;
  /** This report alone in one word. Never "pass" unless it tested all eight checks. */
  summary: HealthSummaryKey;
  tested: number;
  findings: HealthFinding[];
  entryPoints: EntryPoint[];
  reportedByKind: string | null;
}

/** How many reports the day has in all, when the answer says so. It can be more than the answer carries. */
export const healthReportsTotal = (value: unknown): number | null => count(asRecord(value)?.total);

/** The answer of get_health_reports, put in time order (oldest first) whichever way it arrived. */
export function parseHealthReports(value: unknown): HealthReport[] {
  return records(asRecord(value)?.reports)
    .flatMap((r): HealthReport[] => {
      const id = text(r.id);
      if (!id) return [];
      const checks = (asRecord(r.checks) ?? {}) as CheckValues;
      const collectionStatus = text(r.collection_status);
      return [
        {
          id,
          submissionId: text(r.submission_id),
          collector: text(r.collector),
          receivedAt: text(r.received_at),
          observedAt: text(r.observed_at),
          collectionStatus,
          collectionReason: text(r.collection_reason),
          confirmed: r.confirmed === true,
          applied: r.applied === true,
          summary: collectionStatus === "untrusted" ? "collection_failed" : summaryFromChecks(checks),
          tested: checksTested(checks),
          findings: parseFindings(r.findings),
          entryPoints: parseEntryPoints(r.entry_points),
          reportedByKind: text(r.reported_by_kind),
        },
      ];
    })
    .sort((a, b) => compareValues(a.observedAt ?? a.receivedAt, b.observedAt ?? b.receivedAt, "asc"));
}

/* ------------------------------------------------------------------ */
/* Monitored sites                                                     */
/* ------------------------------------------------------------------ */

export const MONITORING_STATES = ["proposed", "active", "paused", "retired"] as const;
export const MONITORING_STATE_LABELS: Record<string, string> = {
  proposed: "Proposed",
  active: "Active",
  paused: "Paused",
  retired: "Retired",
};
export const monitoringStateLabel = (v: string | null | undefined) => labelFrom(MONITORING_STATE_LABELS, v || "proposed");

export const SITE_PLATFORMS = ["duda", "astro", "wordpress", "webflow", "shopify", "custom", "other", "unknown"] as const;
export const SITE_PLATFORM_LABELS: Record<string, string> = { ...PLATFORM_LABELS, astro: "Astro", unknown: "Not known" };
export const sitePlatformLabel = (v: string | null | undefined) => labelFrom(SITE_PLATFORM_LABELS, v || "unknown");

export const MONITORED_SITES_NOTICE =
  "A website must be recorded here, and be active, before any monitor can report on it. Reports for a site that is not listed, or not active, are refused. Recording a site does not start any monitoring.";

export interface MonitoredSite {
  id: string;
  siteUrl: string;
  platform: string;
  platformSiteId: string | null;
  alternateHosts: string[];
  monitoringState: string;
  stateChangedAt: string | null;
  notes: string | null;
  dataSource: string | null;
  sourceUrl: string | null;
  verificationStatus: string | null;
  lastVerifiedAt: string | null;
  updatedAt: string | null;
}

/** The answer of list_monitored_sites (or the sites of get_website_health). */
export function parseMonitoredSites(value: unknown): MonitoredSite[] {
  return records(asRecord(value)?.sites)
    .flatMap((s): MonitoredSite[] => {
      const id = text(s.id);
      const siteUrl = text(s.site_url);
      if (!id || !siteUrl) return [];
      return [
        {
          id,
          siteUrl,
          platform: text(s.platform) ?? "unknown",
          platformSiteId: text(s.platform_site_id),
          alternateHosts: textList(s.alternate_hosts),
          monitoringState: text(s.monitoring_state) ?? "proposed",
          stateChangedAt: text(s.state_changed_at),
          notes: text(s.notes),
          dataSource: text(s.data_source),
          sourceUrl: text(s.source_url),
          verificationStatus: text(s.verification_status),
          lastVerifiedAt: text(s.last_verified_at),
          updatedAt: text(s.updated_at),
        },
      ];
    })
    .sort((a, b) => a.siteUrl.localeCompare(b.siteUrl));
}

/* ------------------------------------------------------------------ */
/* Checks that do not run daily, and the catalogue of checks           */
/* ------------------------------------------------------------------ */

export interface CheckType {
  key: string;
  label: string;
  category: string | null;
  verifies: string | null;
  frequency: string | null;
  alsoOnPublish: boolean;
  method: string | null;
  costTier: string | null;
  recordedVia: string | null;
  implementedBy: string | null;
  status: string | null;
}

export const CHECK_FREQUENCY_LABELS: Record<string, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  on_publish: "After publish",
  on_demand: "On request",
};
export function checkFrequencyLabel(type: Pick<CheckType, "frequency" | "alsoOnPublish">): string {
  const base = type.frequency ? labelFrom(CHECK_FREQUENCY_LABELS, type.frequency) : NOT_RECORDED;
  return type.alsoOnPublish && type.frequency !== "on_publish" ? `${base}, and after publish` : base;
}

export const CHECK_TYPE_STATUS_LABELS: Record<string, string> = {
  collected: "Collected",
  available_not_connected: "Available, not connected",
  planned: "Planned",
};
export const CHECK_TYPE_STATUS_MEANINGS: Record<string, string> = {
  collected: "An existing routine measures it and reports it here.",
  available_not_connected: "An existing routine measures it but does not report it here yet.",
  planned: "Nothing measures it yet.",
};
export const checkTypeStatusLabel = (v: string | null | undefined) => (v ? labelFrom(CHECK_TYPE_STATUS_LABELS, v) : "Not known");
export const costTierLabel = (v: string | null | undefined) => (v ? humanize(v) : NOT_RECORDED);

export interface SiteCheckResult {
  id: string;
  checkKey: string;
  checkDate: string | null;
  state: HealthResult;
  summary: string | null;
  itemsChecked: number | null;
  itemsFailed: number | null;
  collector: string | null;
  collectionStatus: string | null;
  observedAt: string | null;
}

export interface SiteChecks {
  siteId: string;
  siteUrl: string;
  results: SiteCheckResult[];
  /** Checks with no tested result for this site. Not a pass. */
  notTested: string[];
}

export interface WebsiteHealthData {
  days: HealthDay[];
  sites: MonitoredSite[];
  siteChecks: SiteChecks[];
  checkTypes: CheckType[];
}

export function parseCheckTypes(value: unknown): CheckType[] {
  return records(value).flatMap((t): CheckType[] => {
    const key = text(t.key);
    if (!key) return [];
    return [
      {
        key,
        label: text(t.label) ?? humanize(key),
        category: text(t.category),
        verifies: text(t.verifies),
        frequency: text(t.default_frequency),
        alsoOnPublish: t.also_on_publish === true,
        method: text(t.method),
        costTier: text(t.cost_tier),
        recordedVia: text(t.recorded_via),
        implementedBy: text(t.implemented_by),
        status: text(t.status),
      },
    ];
  });
}

function parseSiteChecks(value: unknown): SiteChecks[] {
  return records(value).flatMap((s): SiteChecks[] => {
    const siteId = text(s.site_id);
    const siteUrl = text(s.site_url);
    if (!siteId || !siteUrl) return [];
    return [
      {
        siteId,
        siteUrl,
        results: records(s.results).flatMap((r): SiteCheckResult[] => {
          const checkKey = text(r.check_key);
          if (!checkKey) return [];
          return [
            {
              id: text(r.id) ?? `${siteId}:${checkKey}`,
              checkKey,
              checkDate: text(r.check_date),
              state: healthResult(r.state),
              summary: text(r.summary),
              itemsChecked: count(r.items_checked),
              itemsFailed: count(r.items_failed),
              collector: text(r.collector),
              collectionStatus: text(r.collection_status),
              observedAt: text(r.observed_at),
            },
          ];
        }),
        notTested: textList(s.not_tested),
      },
    ];
  });
}

/** One page of get_website_health. Days that are not in the expected shape are left out. */
export function parseWebsiteHealth(value: unknown): WebsiteHealthData & { nextCursor: string | null } {
  const data = asRecord(value) ?? {};
  const days = records(data.health_checks).filter(
    (d) => text(d.id) && text(d.site_url) && text(d.check_date),
  ) as unknown as HealthDay[];
  return {
    days,
    sites: parseMonitoredSites(data),
    siteChecks: parseSiteChecks(data.site_checks),
    checkTypes: parseCheckTypes(data.check_types),
    nextCursor: text(data.next_cursor),
  };
}

export interface OtherCheckRow {
  key: string;
  label: string;
  type: CheckType | null;
  /** Null when the check has never been tested for this site. */
  result: SiteCheckResult | null;
}

/**
 * The checks that do not run daily for one site: the newest result of each,
 * and "not tested" for every one in the catalogue that has no result. A
 * result of "unknown" is shown as not tested as well.
 */
export function otherChecksFor(siteChecks: SiteChecks | null | undefined, checkTypes: CheckType[]): OtherCheckRow[] {
  const results = new Map((siteChecks?.results ?? []).map((r) => [r.checkKey, r]));
  const catalogue = checkTypes.filter((t) => t.recordedVia === "record_site_check");
  const rows: OtherCheckRow[] = catalogue.map((type) => ({
    key: type.key,
    label: type.label,
    type,
    result: results.get(type.key) ?? null,
  }));
  const known = new Set(catalogue.map((t) => t.key));
  for (const result of results.values()) {
    if (!known.has(result.checkKey)) rows.push({ key: result.checkKey, label: humanize(result.checkKey), type: null, result });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Automation registry                                                 */
/* ------------------------------------------------------------------ */

export const REGISTRY_NOTICE =
  "This is an inventory. Recording or editing a routine here does not start, stop or schedule anything.";

export const REGISTRY_STATUSES = ["documented", "verified_active", "proposed", "paused", "held", "retired"] as const;
export type RegistryStatus = (typeof REGISTRY_STATUSES)[number];
export const REGISTRY_STATUS_LABELS: Record<RegistryStatus, string> = {
  documented: "Documented",
  verified_active: "Verified active",
  proposed: "Proposed",
  paused: "Paused",
  held: "Held",
  retired: "Retired",
};
export const REGISTRY_STATUS_MEANINGS: Record<RegistryStatus, string> = {
  documented: "Written down from a source. Not checked inside SpearlanceOS.",
  verified_active: "An admin confirmed it is running as described.",
  proposed: "Does not run. Recording it did not start it.",
  paused: "Exists but is switched off.",
  held: "Exists but is held back by its own switch.",
  retired: "No longer used.",
};
/** Shown in the status filter for an entry that carries no registry status (the older register). */
export const UNCLASSIFIED = "unclassified";
export const UNCLASSIFIED_LABEL = "Not classified";

export const EXECUTION_PLATFORMS = [
  "viktor",
  "supabase_cron",
  "supabase_edge_function",
  "claude_scheduler",
  "github_actions",
  "vercel_cron",
  "clickup_automation",
  "other",
  "unknown",
] as const;
export const EXECUTION_PLATFORM_LABELS: Record<string, string> = {
  viktor: "Viktor",
  supabase_cron: "Supabase schedule",
  supabase_edge_function: "Supabase function",
  claude_scheduler: "Claude scheduler",
  github_actions: "GitHub Actions",
  vercel_cron: "Vercel schedule",
  clickup_automation: "ClickUp automation",
  other: "Other",
  unknown: "Not known",
};
export const executionPlatformLabel = (v: string | null | undefined) => labelFrom(EXECUTION_PLATFORM_LABELS, v || "unknown");

export const TRIGGER_TYPES = ["schedule", "webhook", "manual", "event", "condition"] as const;
export const TRIGGER_TYPE_LABELS: Record<string, string> = {
  schedule: "On a schedule",
  webhook: "By a webhook",
  manual: "By hand",
  event: "By an event",
  condition: "When a condition is met",
};
export const triggerTypeLabel = (v: string | null | undefined) => (v ? labelFrom(TRIGGER_TYPE_LABELS, v) : NOT_RECORDED);

export const APPLIES_TO = ["all_clients", "listed_clients", "single_client", "internal", "unknown"] as const;
export const APPLIES_TO_LABELS: Record<string, string> = {
  all_clients: "All clients",
  listed_clients: "Listed clients",
  single_client: "One client",
  internal: "Internal only",
  unknown: "Not known",
};
export const appliesToLabel = (v: string | null | undefined) => labelFrom(APPLIES_TO_LABELS, v || "unknown");

export const COST_UNITS = ["viktor_credits", "usd", "none", "unknown"] as const;
export const COST_UNIT_LABELS: Record<string, string> = {
  viktor_credits: "Viktor credits",
  usd: "US dollars",
  none: "No cost",
  unknown: "Not known",
};

export const REGISTRY_MODULES = ["website", "seo", "aeo", "authority", "ai_visibility", "local_seo", "google_ads"] as const;
/** For the module filter: a routine with no module serves several. */
export const CROSS_MODULE = "cross_module";
export const CROSS_MODULE_LABEL = "Cross-module";
export const registryModuleLabel = (key: string | null | undefined) =>
  !key ? CROSS_MODULE_LABEL : isModuleKey(key) ? MODULE_DEFINITIONS[key].label : humanize(key);

/** One registry entry. Fields the older register does not have are null or empty. */
export interface RegistryRoutine {
  id: string;
  clientId: string | null;
  routineKey: string;
  name: string;
  purpose: string | null;
  description: string | null;
  moduleKey: string | null;
  /** Null when the entry carries no registry status (the older register). */
  registryStatus: RegistryStatus | null;
  /** The older field: active, paused, held, proposed, retired or unknown. */
  state: string;
  statusVerifiedAt: string | null;
  statusVerifiedBy: string | null;
  executionPlatform: string | null;
  codeLocation: string | null;
  triggerType: string | null;
  triggerOwner: string | null;
  scheduleText: string | null;
  scheduleCron: string | null;
  scheduleTimezone: string | null;
  appliesTo: string | null;
  usesLlm: boolean | null;
  dataSources: string[];
  destinationTables: string[];
  authRequirements: string | null;
  estimatedCostNote: string | null;
  estimatedMonthlyCost: number | null;
  costUnit: string | null;
  failureBehavior: string | null;
  dependencies: string[];
  runStatus: string | null;
  lastRunStatus: string | null;
  lastRunAt: string | null;
  lastSuccessfulRunAt: string | null;
  lastRunNote: string | null;
  sourceOfRecord: string | null;
  notes: string | null;
  updatedAt: string | null;
}

const isRegistryStatus = (value: unknown): value is RegistryStatus =>
  typeof value === "string" && (REGISTRY_STATUSES as readonly string[]).includes(value);

/**
 * Reads one registry entry, from the API or from the older register table.
 * Where the newer lists are empty the older "reads from" and "writes to"
 * lists are used.
 */
export function parseRoutine(value: unknown): RegistryRoutine | null {
  const r = asRecord(value);
  const id = text(r?.id);
  const routineKey = text(r?.routine_key);
  if (!r || !id || !routineKey) return null;
  const dataSources = textList(r.data_sources);
  const destinationTables = textList(r.destination_tables);
  return {
    id,
    clientId: text(r.client_id),
    routineKey,
    name: text(r.name) ?? routineKey,
    purpose: text(r.purpose),
    description: text(r.description),
    moduleKey: text(r.module_key),
    registryStatus: isRegistryStatus(r.registry_status) ? r.registry_status : null,
    state: text(r.state) ?? "unknown",
    statusVerifiedAt: text(r.status_verified_at),
    statusVerifiedBy: text(r.status_verified_by),
    executionPlatform: text(r.execution_platform),
    codeLocation: text(r.code_location),
    triggerType: text(r.trigger_type),
    triggerOwner: text(r.routine_trigger_owner),
    scheduleText: text(r.routine_schedule),
    scheduleCron: text(r.schedule_cron),
    scheduleTimezone: text(r.schedule_timezone),
    appliesTo: text(r.applies_to),
    usesLlm: flag(r.uses_llm),
    dataSources: dataSources.length > 0 ? dataSources : textList(r.reads_from),
    destinationTables: destinationTables.length > 0 ? destinationTables : textList(r.writes_to),
    authRequirements: text(r.auth_requirements),
    estimatedCostNote: text(r.estimated_cost_note),
    estimatedMonthlyCost: count(r.estimated_monthly_cost),
    costUnit: text(r.cost_unit),
    failureBehavior: text(r.failure_behavior),
    dependencies: textList(r.dependencies),
    runStatus: text(r.routine_run_status),
    lastRunStatus: text(r.last_run_status),
    lastRunAt: text(r.routine_last_run_at),
    lastSuccessfulRunAt: text(r.routine_last_successful_run),
    lastRunNote: text(r.last_run_note),
    sourceOfRecord: text(r.source_of_record),
    notes: text(r.notes),
    updatedAt: text(r.updated_at),
  };
}

export const parseRoutines = (value: unknown): RegistryRoutine[] =>
  (Array.isArray(value) ? value : [])
    .flatMap((v) => parseRoutine(v) ?? [])
    .sort((a, b) => a.name.localeCompare(b.name));

/** The value the status filter uses. */
export const registryStatusKey = (r: Pick<RegistryRoutine, "registryStatus">) => r.registryStatus ?? UNCLASSIFIED;

/**
 * The status in words. An entry of the older register has no registry
 * status: it reads "Not classified" with what the older field said, and is
 * never shown as verified.
 */
export function registryStatusLabel(r: Pick<RegistryRoutine, "registryStatus" | "state">): string {
  if (r.registryStatus) return REGISTRY_STATUS_LABELS[r.registryStatus];
  return r.state && r.state !== "unknown" ? `${UNCLASSIFIED_LABEL} (listed as ${routineStateLabel(r.state).toLowerCase()})` : UNCLASSIFIED_LABEL;
}

/** For a documented entry: what its source said about whether it runs. Nobody checked it here. */
export function reportedRunningLabel(r: Pick<RegistryRoutine, "registryStatus" | "state">): string | null {
  if (r.registryStatus !== "documented") return null;
  return r.state === "active" ? "Its source says it runs. Not checked here." : "Not known whether it runs.";
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const isInt = (value: string, min: number, max: number) => /^\d{1,2}$/.test(value) && Number(value) >= min && Number(value) <= max;

function clock12(hour: number, minute: number): string {
  const suffix = hour < 12 ? "AM" : "PM";
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function weekdaysLabel(field: string): string | null {
  if (field === "1-5") return "Weekdays";
  const days = field.split(",");
  if (!days.every((d) => isInt(d, 0, 7))) return null;
  return days.map((d) => WEEKDAYS[Number(d)]).join(", ");
}

/**
 * A five-field cron line in words, for the common shapes: "Daily 7:30 AM",
 * "Weekly Mon 6:00 AM", "Monthly on day 1, 9:00 AM", "Hourly at :15",
 * "Every 15 minutes", "Every 6 hours". Null for anything else.
 */
export function describeCron(cron: string | null | undefined): string | null {
  const fields = (cron ?? "").trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  if (month !== "*") return null;
  const everyDay = dayOfMonth === "*" && dayOfWeek === "*";
  const step = (field: string) => /^\*\/(\d{1,2})$/.exec(field)?.[1] ?? null;
  if (everyDay && hour === "*") {
    if (step(minute)) return `Every ${step(minute)} minutes`;
    if (isInt(minute, 0, 59)) return `Hourly at :${minute.padStart(2, "0")}`;
    return null;
  }
  if (!isInt(minute, 0, 59)) return null;
  if (everyDay && step(hour)) return `Every ${step(hour)} hours`;
  if (!isInt(hour, 0, 23)) return null;
  const time = clock12(Number(hour), Number(minute));
  if (everyDay) return `Daily ${time}`;
  if (dayOfMonth === "*") {
    const days = weekdaysLabel(dayOfWeek);
    return days ? `${days === "Weekdays" ? days : `Weekly ${days}`} ${time}` : null;
  }
  if (dayOfWeek === "*" && isInt(dayOfMonth, 1, 31)) return `Monthly on day ${Number(dayOfMonth)}, ${time}`;
  return null;
}

/**
 * The schedule in words: the cron line read out with its time zone when it
 * can be, otherwise the schedule as it was written down.
 */
export function scheduleLabel(r: Pick<RegistryRoutine, "scheduleCron" | "scheduleTimezone" | "scheduleText">): string | null {
  const described = describeCron(r.scheduleCron);
  if (described) return r.scheduleTimezone ? `${described} ${r.scheduleTimezone}` : `${described} (time zone not recorded)`;
  if (r.scheduleText) return r.scheduleText;
  if (r.scheduleCron) return r.scheduleTimezone ? `${r.scheduleCron} (${r.scheduleTimezone})` : r.scheduleCron;
  return null;
}

/** An amount with its unit, for example "212 Viktor credits" or "$25.00". Null when there is no amount. */
export function costAmount(amount: number | null | undefined, unit: string | null | undefined): string | null {
  if (unit === "none") return "No cost";
  if (amount === null || amount === undefined) return null;
  if (unit === "usd") return `$${amount.toFixed(2)}`;
  if (unit === "viktor_credits") return `${formatNumber(amount, 2)} Viktor credits`;
  return `${formatNumber(amount, 2)} (unit not recorded)`;
}

/** The estimated monthly cost with its unit. "Not estimated" when nobody wrote one down. */
export function monthlyCostLabel(r: Pick<RegistryRoutine, "estimatedMonthlyCost" | "costUnit">): string {
  const amount = costAmount(r.estimatedMonthlyCost, r.costUnit);
  if (!amount) return "Not estimated";
  return r.costUnit === "none" ? amount : `${amount} a month`;
}

export const RUN_STATUS_LABELS: Record<string, string> = {
  succeeded: "Succeeded",
  partial: "Partly succeeded",
  failed: "Failed",
  skipped: "Skipped",
  ok: "Succeeded",
  unknown: "Not reported",
};
export const runStatusLabel = (v: string | null | undefined) => labelFrom(RUN_STATUS_LABELS, v || "unknown");
/** The last run in one word: the newer status when there is one, otherwise the older one. */
export const lastRunStatus = (r: Pick<RegistryRoutine, "lastRunStatus" | "runStatus">) => r.lastRunStatus ?? r.runStatus ?? "unknown";

export interface RoutineRun {
  id: string;
  runId: string | null;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** Did the routine itself work? Null when the run did not say. Separate from what it found. */
  collectionOk: boolean | null;
  itemsProcessed: number | null;
  itemsFailed: number | null;
  /** Items deliberately out of scope, for example sites not mapped to a client. Not failures. */
  itemsSkipped: number | null;
  /** Above 1 when the same run reported again with a different outcome. */
  revision: number | null;
  cost: number | null;
  costUnit: string | null;
  summary: string | null;
  evidenceUrl: string | null;
  reportedByKind: string | null;
}

export interface RoutineTotals {
  runs: number;
  succeeded: number;
  /** Failed and partly succeeded runs together. */
  failed: number;
  /** Runs that finished but could not cover everything. */
  partial: number;
  cost: number | null;
  costUnit: string | null;
}

export interface RoutineHistory {
  routine: RegistryRoutine | null;
  runs: RoutineRun[];
  /** The last 30 days. Null when the answer carried no totals. */
  totals: RoutineTotals | null;
  lastRunAt: string | null;
  lastSuccessfulRunAt: string | null;
}

/** How the routine itself did on a run, apart from what it found. */
export function collectionOkLabel(ok: boolean | null): string {
  if (ok === null) return "Not reported";
  return ok ? "Collected and delivered" : "Collection could not be trusted";
}

/** The answer of get_routine_history: runs newest first. */
export function parseRoutineHistory(value: unknown): RoutineHistory {
  const data = asRecord(value) ?? {};
  const totals = asRecord(data.totals);
  return {
    routine: parseRoutine(data.routine),
    runs: records(data.runs).flatMap((u): RoutineRun[] => {
      const id = text(u.id);
      if (!id) return [];
      return [
        {
          id,
          runId: text(u.run_id),
          status: text(u.status) ?? "unknown",
          startedAt: text(u.started_at),
          finishedAt: text(u.finished_at),
          collectionOk: flag(u.collection_ok),
          itemsProcessed: count(u.items_processed),
          itemsFailed: count(u.items_failed),
          itemsSkipped: count(u.items_skipped),
          revision: count(u.revision),
          cost: count(u.cost),
          costUnit: text(u.cost_unit),
          summary: text(u.summary),
          evidenceUrl: text(u.evidence_url),
          reportedByKind: text(u.reported_by_kind),
        },
      ];
    }),
    totals: totals
      ? {
          runs: count(totals.runs_30_days) ?? 0,
          succeeded: count(totals.succeeded_30_days) ?? 0,
          failed: count(totals.failed_30_days) ?? 0,
          partial: count(totals.partial_30_days) ?? 0,
          cost: count(totals.cost_30_days),
          costUnit: text(totals.cost_unit),
        }
      : null,
    lastRunAt: text(data.last_run_at),
    lastSuccessfulRunAt: text(data.last_successful_run_at),
  };
}
