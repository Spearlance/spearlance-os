// Daily Health Log: turns what a monitor measured into pass / warn / fail /
// unknown. Pure and deterministic: no network, no clock, no model. The same
// measurements on the same date always give the same results, and a check
// with no measurement stays "unknown" (never "pass").
//
// No imports, so the same file runs in the edge runtime and in unit tests.

export type CheckResult = "pass" | "warn" | "fail" | "unknown";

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
export type HealthCheckName = (typeof HEALTH_CHECKS)[number];

// What a monitor may report. Every field is optional: send what was measured.
export interface HealthProbe {
  /** Why the homepage request failed before any HTTP status came back. */
  error?: "timeout" | "dns" | "connection" | "tls" | null;
  http_status?: number | null;
  response_time_ms?: number | null;
  tls_valid?: boolean | null;
  /** YYYY-MM-DD */
  tls_expires_on?: string | null;
  /** YYYY-MM-DD */
  domain_expires_on?: string | null;
  redirects_to_https?: boolean | null;
  robots_txt_status?: number | null;
  robots_blocks_all?: boolean | null;
  sitemap_status?: number | null;
  sitemap_url_count?: number | null;
  /** Did the homepage contain the text it is expected to contain? */
  homepage_marker_found?: boolean | null;
  homepage_noindex?: boolean | null;
}

export interface HealthFinding {
  check: HealthCheckName;
  result: CheckResult;
  detail: string;
}

export interface HealthEvaluation {
  checks: Record<HealthCheckName, CheckResult>;
  measurements: {
    http_status?: number;
    response_time_ms?: number;
    tls_expires_on?: string;
    domain_expires_on?: string;
  };
  findings: HealthFinding[];
}

export const HEALTH_THRESHOLDS = {
  slowResponseMs: 5000,
  tlsWarnDays: 14,
  domainWarnDays: 30,
} as const;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function dayNumber(iso: string): number | null {
  if (!ISO_DATE.test(iso)) return null;
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  // Reject dates the parser rolled over (for example 2026-02-31).
  if (new Date(t).toISOString().slice(0, 10) !== iso) return null;
  return Math.floor(t / 86_400_000);
}

/** Whole days from checkDate to target. Negative means already past. null = not a valid date. */
export function daysUntil(checkDate: string, target: string): number | null {
  const a = dayNumber(checkDate);
  const b = dayNumber(target);
  return a === null || b === null ? null : b - a;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === "boolean";

function expiry(checkDate: string, target: string | null | undefined, warnDays: number, what: string): [CheckResult, string] | null {
  if (typeof target !== "string") return null;
  const d = daysUntil(checkDate, target);
  if (d === null) return null;
  if (d < 0) return ["fail", `${what} expired on ${target}.`];
  if (d < warnDays) return ["warn", `${what} expires on ${target} (${d} day${d === 1 ? "" : "s"}).`];
  return ["pass", `${what} valid until ${target}.`];
}

export function evaluateHealth(probe: HealthProbe, checkDate: string): HealthEvaluation {
  if (dayNumber(checkDate) === null) throw new Error("checkDate must be a real date in YYYY-MM-DD form.");

  const checks = Object.fromEntries(HEALTH_CHECKS.map((c) => [c, "unknown"])) as Record<HealthCheckName, CheckResult>;
  const findings: HealthFinding[] = [];
  const set = (check: HealthCheckName, result: CheckResult, detail: string) => {
    checks[check] = result;
    if (result === "fail" || result === "warn") findings.push({ check, result, detail });
  };

  // Reachability
  if (probe.error === "timeout" || probe.error === "dns" || probe.error === "connection") {
    set("reachability", "fail", `The site did not answer (${probe.error}).`);
  } else if (isNum(probe.http_status)) {
    if (probe.http_status >= 200 && probe.http_status < 400) {
      if (isNum(probe.response_time_ms) && probe.response_time_ms > HEALTH_THRESHOLDS.slowResponseMs) {
        set("reachability", "warn", `The homepage answered in ${Math.round(probe.response_time_ms)} ms.`);
      } else {
        set("reachability", "pass", "");
      }
    } else {
      set("reachability", "fail", `The homepage returned HTTP ${probe.http_status}.`);
    }
  }

  // TLS certificate
  if (probe.error === "tls" || probe.tls_valid === false) {
    set("tls", "fail", "The TLS certificate is not valid.");
  } else {
    const e = expiry(checkDate, probe.tls_expires_on, HEALTH_THRESHOLDS.tlsWarnDays, "The TLS certificate");
    if (e) set("tls", e[0], e[1]);
    else if (probe.tls_valid === true) set("tls", "pass", "");
  }

  // Domain registration
  const dom = expiry(checkDate, probe.domain_expires_on, HEALTH_THRESHOLDS.domainWarnDays, "The domain registration");
  if (dom) set("domain_expiry", dom[0], dom[1]);

  if (isBool(probe.redirects_to_https)) {
    set("https_redirect", probe.redirects_to_https ? "pass" : "fail", "The http address does not redirect to https.");
  }

  // robots.txt
  if (probe.robots_blocks_all === true) {
    set("robots_txt", "fail", "robots.txt blocks the whole site.");
  } else if (isNum(probe.robots_txt_status)) {
    if (probe.robots_txt_status >= 200 && probe.robots_txt_status < 300) set("robots_txt", "pass", "");
    else if (probe.robots_txt_status === 404) set("robots_txt", "warn", "There is no robots.txt.");
    else set("robots_txt", "fail", `robots.txt returned HTTP ${probe.robots_txt_status}.`);
  }

  // Sitemap
  if (isNum(probe.sitemap_status)) {
    if (probe.sitemap_status >= 200 && probe.sitemap_status < 300) {
      if (probe.sitemap_url_count === 0) set("sitemap", "warn", "The sitemap lists no pages.");
      else set("sitemap", "pass", "");
    } else if (probe.sitemap_status === 404) {
      set("sitemap", "warn", "No sitemap was found.");
    } else {
      set("sitemap", "fail", `The sitemap returned HTTP ${probe.sitemap_status}.`);
    }
  }

  if (isBool(probe.homepage_marker_found)) {
    set("homepage_content", probe.homepage_marker_found ? "pass" : "fail", "The homepage does not contain its expected text.");
  }
  if (isBool(probe.homepage_noindex)) {
    set("indexability", probe.homepage_noindex ? "fail" : "pass", "The homepage is marked noindex.");
  }

  const measurements: HealthEvaluation["measurements"] = {};
  if (isNum(probe.http_status)) measurements.http_status = Math.trunc(probe.http_status);
  if (isNum(probe.response_time_ms)) measurements.response_time_ms = Math.round(probe.response_time_ms);
  if (typeof probe.tls_expires_on === "string" && dayNumber(probe.tls_expires_on) !== null) measurements.tls_expires_on = probe.tls_expires_on;
  if (typeof probe.domain_expires_on === "string" && dayNumber(probe.domain_expires_on) !== null) measurements.domain_expires_on = probe.domain_expires_on;

  return { checks, measurements, findings };
}

/** The day's overall result, by the same rule the database uses. */
export function overallStatus(checks: Partial<Record<HealthCheckName, CheckResult>>): CheckResult {
  const values = HEALTH_CHECKS.map((c) => checks[c] ?? "unknown");
  if (values.includes("fail")) return "fail";
  if (values.includes("warn")) return "warn";
  if (values.includes("pass")) return "pass";
  return "unknown";
}
