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

// ---------------------------------------------------------------------------
// Report contract v2 (2026-12-11): several entry points per site, off-domain
// redirects, collection validity and coverage.
//
// Everything below is pure as well. evaluateReport is the one function the
// record_health_check operation calls; the database stores what it returns
// and applies the same-day merge (idempotency, recovery, history).
//
// These rules classify the LOG. They are not an alert policy: who is told
// about what, and at which thresholds, stays with the collector.
// ---------------------------------------------------------------------------

export const ENTRY_POINT_LABELS = ["https_apex", "http_apex", "https_www", "http_www", "https_host", "http_host"] as const;
export type EntryPointLabel = (typeof ENTRY_POINT_LABELS)[number];
export const MAX_ENTRY_POINTS = 8;

/** One way into the site, as the collector measured it. */
export interface EntryPointInput {
  label: EntryPointLabel;
  /** The address that was requested, for example http://example.com/. */
  requested_url: string;
  /** Did a response come back at all? This is NOT "the status was healthy". */
  ok?: boolean | null;
  /** Final HTTP status after following redirects. */
  http_status?: number | null;
  /** Where the request ended after redirects. */
  final_url?: string | null;
  /** The request error, when no response came back. */
  error?: string | null;
  redirect_hops?: number | null;
  /** True when this entry point was deliberately not requested (for example no www form of a subdomain). */
  skipped?: boolean | null;
}

export type EntryPointState = CheckResult | "skipped";

/** An entry point with what was worked out from it. This is what is stored. */
export interface EntryPointResult {
  label: EntryPointLabel;
  requested_url: string;
  ok: boolean | null;
  http_status: number | null;
  final_url: string | null;
  error: string | null;
  redirect_hops: number | null;
  skipped: boolean;
  /** pass / warn / fail for this entry point, unknown when nothing usable was measured, skipped when not requested. */
  state: EntryPointState;
  final_host: string | null;
  off_domain: boolean;
  /** https -> http */
  downgraded: boolean;
  /** http entry point that ended on https. null when not applicable or not measured. */
  upgraded: boolean | null;
}

export type FindingKind =
  | "unreachable"
  | "http_error"
  | "off_domain_redirect"
  | "https_downgrade"
  | "no_https_upgrade"
  | "not_collected"
  | "tls_lookup_error"
  | "measurement"
  | "note";

export interface ReportFinding {
  check: HealthCheckName;
  result: CheckResult;
  kind: FindingKind;
  detail: string;
  entry_point?: EntryPointLabel;
}

/** The monitored site a report is for: its canonical root and the other hosts that are legitimately the same site. */
export interface SiteIdentity {
  site_url: string;
  alternate_hosts?: readonly string[] | null;
}

export const COLLECTION_STATUSES = ["ok", "partial", "untrusted"] as const;
export type CollectionStatus = (typeof COLLECTION_STATUSES)[number];

/** How trustworthy the collection itself was. Separate from what was found. */
export interface CollectionInput {
  status: CollectionStatus;
  /** Required for partial and untrusted. */
  reason?: string | null;
}

export interface ReportInput {
  probe?: HealthProbe & {
    /** Where domain_expires_on came from. Only registry evidence may update the domain record. Default: registry. */
    domain_expiry_source?: "rdap" | "whois" | "registrar_account" | "other" | null;
    /** The registry lookup failed. The check stays unknown: a failed lookup is not an expired domain. */
    domain_lookup_error?: string | null;
    /** The certificate probe itself failed, cause unknown. The check stays unknown: a failed probe is not an invalid certificate. */
    tls_lookup_error?: string | null;
  };
  /** Results stated outright, for a check with no measurement field. Measurements win. */
  checks?: Partial<Record<HealthCheckName, CheckResult>>;
  notes?: readonly { check: HealthCheckName; detail: string }[];
  entry_points?: readonly EntryPointInput[];
  collection?: CollectionInput | null;
}

export interface Coverage {
  checks_tested: number;
  checks_total: number;
  /** The checks that were not tested. They are unknown, never pass. */
  untested: HealthCheckName[];
  fully_tested: boolean;
  /** For example "4 of 8 checks tested". */
  coverage_label: string;
}

/**
 * The day in one word, for display. Unlike overall_status this cannot read as
 * fully verified when it is not: a day where everything tested passed but some
 * checks were not tested is "partial_pass", and a day whose latest report
 * could not be trusted is "collection_failed".
 */
export type HealthSummary = "fail" | "warn" | "collection_failed" | "unknown" | "partial_pass" | "pass";

export interface ReportEvaluation {
  /** What to store for this report. Every check is unknown when the collection is untrusted. */
  checks: Record<HealthCheckName, CheckResult>;
  measurements: HealthEvaluation["measurements"] & { domain_expiry_source?: string };
  findings: ReportFinding[];
  entry_points: EntryPointResult[];
  collection: { status: CollectionStatus; reason: string | null };
  coverage: Coverage;
  summary: HealthSummary;
  /** Stated results that the measurements contradicted. The measurement was used. */
  overrides: { check: HealthCheckName; stated: CheckResult; derived: CheckResult }[];
}

const RANK: Record<CheckResult, number> = { unknown: 0, pass: 1, warn: 2, fail: 3 };

/** The worse of two results (fail > warn > pass > unknown). */
export function worse(a: CheckResult, b: CheckResult): CheckResult {
  return RANK[a] >= RANK[b] ? a : b;
}

/** Lower-case host of an http(s) URL without its port, or null. */
export function hostOf(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const m = /^https?:\/\/([^/?#@\s]+)(?:[/?#]|$)/i.exec(url.trim());
  if (!m) return null;
  const host = m[1].toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return /^[a-z0-9.-]+$/.test(host) && host.length > 0 ? host : null;
}

function schemeOf(url: string | null | undefined): "http" | "https" | null {
  if (typeof url !== "string") return null;
  const m = /^(https?):\/\//i.exec(url.trim());
  return m ? (m[1].toLowerCase() as "http" | "https") : null;
}

/** The apex/www twin of a host: example.com <-> www.example.com. */
export function twinHost(host: string): string {
  return host.startsWith("www.") ? host.slice(4) : `www.${host}`;
}

/**
 * The hosts that count as "this site": its own host, the apex/www twin, and
 * the alternate hosts recorded on the monitored site. Nothing else. A redirect
 * that ends anywhere else left the site.
 */
export function siteHosts(site: SiteIdentity): Set<string> {
  const hosts = new Set<string>();
  const own = hostOf(site.site_url);
  if (own) {
    hosts.add(own);
    hosts.add(twinHost(own));
  }
  for (const h of site.alternate_hosts ?? []) {
    if (typeof h === "string" && h.trim()) hosts.add(h.trim().toLowerCase().replace(/\.$/, ""));
  }
  return hosts;
}

export interface EntryPointEvaluation {
  entry_points: EntryPointResult[];
  reachability: CheckResult;
  https_redirect: CheckResult;
  findings: ReportFinding[];
  /** The final status of the site's own canonical entry point, when it was measured. */
  canonical_http_status: number | null;
  tested: number;
}

/**
 * Works out reachability and the https redirect from every entry point.
 *
 * Reachability
 *   fail  - any HTTPS entry point that was requested did not answer or ended
 *           in HTTP 400 or above (a healthy www never hides a failed apex);
 *         - any entry point, HTTP or HTTPS, ended on a host that is not this
 *           site (off_domain_redirect), whatever the status: a parked or
 *           forwarded domain answering 200 is not a pass.
 *   warn  - only HTTP (port 80) entry points failed.
 *   pass  - nothing failed AND the site's own canonical address was requested
 *           and answered below 400.
 *   unknown - otherwise (nothing usable measured, or the canonical address
 *           itself was not among the entry points tested).
 *
 * HTTPS redirect
 *   fail  - an HTTPS entry point ended on http (downgrade), or the HTTP form of
 *           the canonical host never reached https.
 *   warn  - another HTTP entry point (the twin host) never reached https.
 *   pass  - at least one HTTP entry point was measured and every measured one
 *           ended on https.
 *   unknown - no HTTP entry point gave an answer.
 */
export function evaluateEntryPoints(entryPoints: readonly EntryPointInput[], site: SiteIdentity): EntryPointEvaluation {
  const allowed = siteHosts(site);
  const siteHost = hostOf(site.site_url);
  const siteScheme = schemeOf(site.site_url);
  const findings: ReportFinding[] = [];
  let reach: CheckResult = "unknown";
  let redirect: CheckResult = "unknown";
  let canonicalPass = false;
  let canonicalStatus: number | null = null;
  let httpMeasured = 0;
  let tested = 0;

  const results: EntryPointResult[] = [];
  for (const raw of entryPoints) {
    const https = raw.label.startsWith("https_");
    const r: EntryPointResult = {
      label: raw.label,
      requested_url: raw.requested_url,
      ok: isBool(raw.ok) ? raw.ok : null,
      http_status: isNum(raw.http_status) ? Math.trunc(raw.http_status) : null,
      final_url: typeof raw.final_url === "string" && raw.final_url.trim() ? raw.final_url.trim() : null,
      error: typeof raw.error === "string" && raw.error.trim() ? raw.error.trim().slice(0, 300) : null,
      redirect_hops: isNum(raw.redirect_hops) ? Math.trunc(raw.redirect_hops) : null,
      skipped: raw.skipped === true,
      state: "unknown",
      final_host: null,
      off_domain: false,
      downgraded: false,
      upgraded: null,
    };
    results.push(r);
    if (r.skipped) {
      r.state = "skipped";
      continue;
    }
    const where = `${raw.label} (${raw.requested_url})`;
    r.final_host = hostOf(r.final_url);
    const answered = r.http_status !== null;
    const unreachable = !answered && (r.ok === false || r.error !== null);
    if (!answered && !unreachable) continue; // nothing usable was measured: unknown
    tested += 1;

    let state: CheckResult = "pass";
    if (unreachable) {
      state = https ? "fail" : "warn";
      findings.push({ check: "reachability", result: state, kind: "unreachable", entry_point: raw.label,
        detail: `${where} did not answer${r.error ? ` (${r.error})` : ""}.` });
    } else if ((r.http_status as number) >= 400) {
      state = https ? "fail" : "warn";
      findings.push({ check: "reachability", result: state, kind: "http_error", entry_point: raw.label,
        detail: `${where} ended in HTTP ${r.http_status}.` });
    }
    if (r.final_host !== null && !allowed.has(r.final_host)) {
      r.off_domain = true;
      state = "fail";
      findings.push({ check: "reachability", result: "fail", kind: "off_domain_redirect", entry_point: raw.label,
        detail: `${where} ended on ${r.final_host}, which is not this site${answered ? ` (HTTP ${r.http_status})` : ""}.` });
    }
    r.state = state;
    reach = worse(reach, state);
    if (hostOf(raw.requested_url) === siteHost && schemeOf(raw.requested_url) === siteScheme) {
      if (state === "pass") canonicalPass = true;
      if (answered) canonicalStatus = r.http_status;
    }

    // Redirect behaviour is only judged where a response came back.
    const finalScheme = schemeOf(r.final_url);
    if (answered && finalScheme !== null) {
      if (https && finalScheme === "http") {
        r.downgraded = true;
        redirect = "fail";
        findings.push({ check: "https_redirect", result: "fail", kind: "https_downgrade", entry_point: raw.label,
          detail: `${where} was sent from https to http (${r.final_url}).` });
      }
      if (!https) {
        httpMeasured += 1;
        r.upgraded = finalScheme === "https";
        if (!r.upgraded) {
          const own = hostOf(raw.requested_url) === siteHost;
          const s: CheckResult = own ? "fail" : "warn";
          redirect = worse(redirect, s);
          findings.push({ check: "https_redirect", result: s, kind: "no_https_upgrade", entry_point: raw.label,
            detail: `${where} never reached https.` });
        }
      }
    }
  }

  // A pass needs the site's own address to have been tested, not just a twin.
  if (reach === "pass" && !canonicalPass) reach = "unknown";
  if (redirect === "unknown" && httpMeasured > 0) redirect = "pass";

  return { entry_points: results, reachability: reach, https_redirect: redirect, findings, canonical_http_status: canonicalStatus, tested };
}

/** How much of the day was actually tested. */
export function coverageOf(checks: Partial<Record<HealthCheckName, CheckResult>>): Coverage {
  const untested = HEALTH_CHECKS.filter((c) => (checks[c] ?? "unknown") === "unknown");
  const tested = HEALTH_CHECKS.length - untested.length;
  return {
    checks_tested: tested,
    checks_total: HEALTH_CHECKS.length,
    untested: [...untested],
    fully_tested: untested.length === 0,
    coverage_label: `${tested} of ${HEALTH_CHECKS.length} checks tested`,
  };
}

/** Same rule as the health_summary column of website_health_checks. */
export function healthSummary(checks: Partial<Record<HealthCheckName, CheckResult>>, collectionFailed: boolean): HealthSummary {
  const overall = overallStatus(checks);
  if (overall === "fail" || overall === "warn") return overall;
  if (collectionFailed) return "collection_failed";
  if (overall === "unknown") return "unknown";
  return coverageOf(checks).fully_tested ? "pass" : "partial_pass";
}

/**
 * Turns one report into what is stored for it.
 *
 * Order of authority for each check:
 *   1. raw measurements: entry points and probe fields (the worse of the two
 *      when both speak);
 *   2. a result stated in `checks`, only where the measurements say nothing.
 * A stated result the measurements contradict is replaced and listed in
 * `overrides`.
 *
 * An untrusted collection (for example the monitoring network was blocked)
 * stores every check as unknown, with no findings and no measurements: it can
 * be neither a pass nor a failure.
 */
export function evaluateReport(input: ReportInput, checkDate: string, site: SiteIdentity): ReportEvaluation {
  const probe = input.probe ?? {};
  const base = evaluateHealth(probe, checkDate);
  const ep = evaluateEntryPoints(input.entry_points ?? [], site);
  const status: CollectionStatus = input.collection?.status ?? "ok";
  const reason = typeof input.collection?.reason === "string" && input.collection.reason.trim() ? input.collection.reason.trim() : null;

  if (status === "untrusted") {
    const checks = Object.fromEntries(HEALTH_CHECKS.map((c) => [c, "unknown"])) as Record<HealthCheckName, CheckResult>;
    return {
      checks,
      measurements: {},
      findings: [],
      // The raw entry points are kept as evidence, but none of them is judged.
      entry_points: ep.entry_points.map((e) => ({ ...e, state: e.skipped ? "skipped" : "unknown", off_domain: false, downgraded: false, upgraded: null })),
      collection: { status, reason },
      coverage: coverageOf(checks),
      summary: "collection_failed",
      overrides: [],
    };
  }

  const checks: Record<HealthCheckName, CheckResult> = { ...base.checks };
  const findings: ReportFinding[] = base.findings.map((f) => ({ ...f, kind: "measurement" as FindingKind }));

  // Entry points and the single probe are both raw evidence: the worse wins.
  if (ep.reachability !== "unknown") {
    if (RANK[ep.reachability] >= RANK[checks.reachability]) checks.reachability = ep.reachability;
  }
  if (ep.https_redirect !== "unknown") {
    if (RANK[ep.https_redirect] >= RANK[checks.https_redirect]) checks.https_redirect = ep.https_redirect;
  }
  findings.push(...ep.findings);

  // A failed registry lookup is not evidence about the domain.
  const lookupFailed = typeof probe.domain_lookup_error === "string" && probe.domain_lookup_error.trim() !== "" && checks.domain_expiry === "unknown";
  if (lookupFailed) {
    findings.push({ check: "domain_expiry", result: "unknown", kind: "not_collected",
      detail: `The registry lookup failed (${(probe.domain_lookup_error as string).trim().slice(0, 200)}). Not tested.` });
  }

  // A certificate probe that failed says nothing about the certificate.
  const tlsLookupFailed = typeof probe.tls_lookup_error === "string" && probe.tls_lookup_error.trim() !== "" && checks.tls === "unknown";
  if (tlsLookupFailed) {
    findings.push({ check: "tls", result: "unknown", kind: "tls_lookup_error",
      detail: `The certificate probe failed (${(probe.tls_lookup_error as string).trim().slice(0, 200)}). Not tested.` });
  }

  const overrides: ReportEvaluation["overrides"] = [];
  const stated = input.checks ?? {};
  for (const name of HEALTH_CHECKS) {
    const s = stated[name];
    if (!s || s === "unknown") continue;
    // Reachability can only pass on a measurement of the site's own address.
    // A stated pass with nothing measured stays unknown, so the day cannot
    // read as fully tested on a claim alone. Stated problems are still kept.
    if (name === "reachability" && s === "pass" && checks[name] === "unknown") {
      findings.push({ check: name, result: "unknown", kind: "not_collected",
        detail: "A pass was stated but no request to the site's own address was reported. Not tested." });
      overrides.push({ check: name, stated: s, derived: "unknown" });
      continue;
    }
    if (checks[name] === "unknown" && !(name === "domain_expiry" && lookupFailed) && !(name === "tls" && tlsLookupFailed)) checks[name] = s;
    else if (checks[name] !== s) overrides.push({ check: name, stated: s, derived: checks[name] });
  }

  for (const note of input.notes ?? []) {
    findings.push({ check: note.check, result: checks[note.check], kind: "note", detail: note.detail });
  }

  const measurements: ReportEvaluation["measurements"] = { ...base.measurements };
  if (measurements.http_status === undefined && ep.canonical_http_status !== null) measurements.http_status = ep.canonical_http_status;
  if (measurements.domain_expires_on !== undefined) measurements.domain_expiry_source = probe.domain_expiry_source ?? "registry";

  return {
    checks,
    measurements,
    findings,
    entry_points: ep.entry_points,
    collection: { status, reason },
    coverage: coverageOf(checks),
    summary: healthSummary(checks, false),
    overrides,
  };
}

export interface MonitoredSiteRef extends SiteIdentity {
  id: string;
  monitoring_state: string;
}

export type SiteResolution =
  | { ok: true; site: MonitoredSiteRef }
  | { ok: false; reason: "not_mapped" | "ambiguous" | "not_active"; state?: string };

/**
 * Which of a client's monitored sites a reported address belongs to. Same rule
 * as ff_resolve_monitored_site in the database: the exact canonical address
 * first; otherwise the ONE site whose canonical host, apex/www twin or
 * alternate hosts contain the reported host. Never guesses: no match is
 * "not_mapped", two matches are "ambiguous", and only an active site accepts
 * reports.
 */
export function resolveSite(sites: readonly MonitoredSiteRef[], siteUrl: string): SiteResolution {
  const host = hostOf(siteUrl);
  let found = sites.find((s) => s.site_url === siteUrl);
  if (!found && host) {
    const matches = sites.filter((s) => s.monitoring_state !== "retired" && siteHosts(s).has(host));
    if (matches.length > 1) return { ok: false, reason: "ambiguous" };
    found = matches[0];
  }
  if (!found) return { ok: false, reason: "not_mapped" };
  if (found.monitoring_state !== "active") return { ok: false, reason: "not_active", state: found.monitoring_state };
  return { ok: true, site: found };
}
