import { describe, expect, it } from "vitest";
import {
  coverageOf,
  daysUntil,
  evaluateEntryPoints,
  evaluateHealth,
  evaluateReport,
  HEALTH_CHECKS,
  healthSummary,
  hostOf,
  overallStatus,
  resolveSite,
  siteHosts,
  type EntryPointInput,
  type HealthProbe,
  type MonitoredSiteRef,
  type ReportInput,
} from "../../../../supabase/functions/_shared/fulfillment/healthEvaluator";

const DAY = "2026-12-10";

// Mock provider responses: what a monitor would report for a few typical days.
const healthy: HealthProbe = {
  http_status: 200,
  response_time_ms: 420,
  tls_valid: true,
  tls_expires_on: "2027-03-01",
  domain_expires_on: "2027-11-30",
  redirects_to_https: true,
  robots_txt_status: 200,
  robots_blocks_all: false,
  sitemap_status: 200,
  sitemap_url_count: 42,
  homepage_marker_found: true,
  homepage_noindex: false,
};

describe("evaluateHealth", () => {
  it("leaves every check unknown when nothing was measured", () => {
    const r = evaluateHealth({}, DAY);
    for (const c of HEALTH_CHECKS) expect(r.checks[c]).toBe("unknown");
    expect(r.findings).toEqual([]);
    expect(r.measurements).toEqual({});
    expect(overallStatus(r.checks)).toBe("unknown");
  });

  it("passes every check for a healthy site and reports no findings", () => {
    const r = evaluateHealth(healthy, DAY);
    for (const c of HEALTH_CHECKS) expect(r.checks[c]).toBe("pass");
    expect(r.findings).toEqual([]);
    expect(overallStatus(r.checks)).toBe("pass");
    expect(r.measurements).toEqual({ http_status: 200, response_time_ms: 420, tls_expires_on: "2027-03-01", domain_expires_on: "2027-11-30" });
  });

  it("only reports what the existing monitor measures and leaves the rest unknown", () => {
    // The daily Duda monitor checks reachability, TLS and domain expiry only.
    const r = evaluateHealth({ http_status: 200, tls_expires_on: "2027-01-20", domain_expires_on: "2027-08-01" }, DAY);
    expect(r.checks.reachability).toBe("pass");
    expect(r.checks.tls).toBe("pass");
    expect(r.checks.domain_expiry).toBe("pass");
    for (const c of ["https_redirect", "robots_txt", "sitemap", "homepage_content", "indexability"] as const) {
      expect(r.checks[c]).toBe("unknown");
    }
  });

  it.each([
    [{ error: "timeout" } as HealthProbe, "fail"],
    [{ error: "dns" } as HealthProbe, "fail"],
    [{ error: "connection" } as HealthProbe, "fail"],
    [{ http_status: 503 }, "fail"],
    [{ http_status: 404 }, "fail"],
    [{ http_status: 301 }, "pass"],
    [{ http_status: 200, response_time_ms: 5000 }, "pass"],
    [{ http_status: 200, response_time_ms: 5001 }, "warn"],
  ])("reachability for %j is %s", (probe, expected) => {
    expect(evaluateHealth(probe, DAY).checks.reachability).toBe(expected);
  });

  it("a failed request says nothing about checks that need a response", () => {
    const r = evaluateHealth({ error: "timeout" }, DAY);
    expect(r.checks.tls).toBe("unknown");
    expect(r.checks.sitemap).toBe("unknown");
    expect(r.findings).toEqual([{ check: "reachability", result: "fail", detail: "The site did not answer (timeout)." }]);
  });

  it.each([
    ["2026-12-09", "fail"],
    ["2026-12-10", "warn"], // expires today: 0 days left
    ["2026-12-23", "warn"], // 13 days
    ["2026-12-24", "pass"], // 14 days
  ])("TLS expiring on %s is %s", (date, expected) => {
    expect(evaluateHealth({ tls_expires_on: date }, DAY).checks.tls).toBe(expected);
  });

  it("an invalid certificate fails even with a future expiry date", () => {
    expect(evaluateHealth({ tls_valid: false, tls_expires_on: "2027-06-01" }, DAY).checks.tls).toBe("fail");
    expect(evaluateHealth({ error: "tls" }, DAY).checks.tls).toBe("fail");
    // A TLS failure is not, by itself, proof the server is down.
    expect(evaluateHealth({ error: "tls" }, DAY).checks.reachability).toBe("unknown");
  });

  it.each([
    ["2026-12-01", "fail"],
    ["2027-01-08", "warn"], // 29 days
    ["2027-01-09", "pass"], // 30 days
  ])("domain expiring on %s is %s", (date, expected) => {
    expect(evaluateHealth({ domain_expires_on: date }, DAY).checks.domain_expiry).toBe(expected);
  });

  it("ignores a date that is not a real date instead of guessing", () => {
    const r = evaluateHealth({ tls_expires_on: "2026-02-31", domain_expires_on: "soon" }, DAY);
    expect(r.checks.tls).toBe("unknown");
    expect(r.checks.domain_expiry).toBe("unknown");
    expect(r.measurements).toEqual({});
  });

  it("grades robots.txt and the sitemap", () => {
    expect(evaluateHealth({ robots_txt_status: 200 }, DAY).checks.robots_txt).toBe("pass");
    expect(evaluateHealth({ robots_txt_status: 404 }, DAY).checks.robots_txt).toBe("warn");
    expect(evaluateHealth({ robots_txt_status: 500 }, DAY).checks.robots_txt).toBe("fail");
    expect(evaluateHealth({ robots_txt_status: 200, robots_blocks_all: true }, DAY).checks.robots_txt).toBe("fail");
    expect(evaluateHealth({ sitemap_status: 200 }, DAY).checks.sitemap).toBe("pass");
    expect(evaluateHealth({ sitemap_status: 200, sitemap_url_count: 0 }, DAY).checks.sitemap).toBe("warn");
    expect(evaluateHealth({ sitemap_status: 404 }, DAY).checks.sitemap).toBe("warn");
    expect(evaluateHealth({ sitemap_status: 502 }, DAY).checks.sitemap).toBe("fail");
  });

  it("grades redirect, homepage content and indexability from yes/no facts", () => {
    const bad = evaluateHealth({ redirects_to_https: false, homepage_marker_found: false, homepage_noindex: true }, DAY);
    expect(bad.checks.https_redirect).toBe("fail");
    expect(bad.checks.homepage_content).toBe("fail");
    expect(bad.checks.indexability).toBe("fail");
    expect(bad.findings.map((f) => f.check)).toEqual(["https_redirect", "homepage_content", "indexability"]);
  });

  it("gives the same answer every time for the same input", () => {
    const probe: HealthProbe = { ...healthy, http_status: 500, tls_expires_on: "2026-12-15" };
    expect(evaluateHealth(probe, DAY)).toEqual(evaluateHealth(probe, DAY));
  });

  it("refuses a check date that is not a real date", () => {
    expect(() => evaluateHealth({}, "10/12/2026")).toThrow();
    expect(() => evaluateHealth({}, "2026-13-01")).toThrow();
  });
});

describe("overallStatus", () => {
  it("is the worst tested result, and unknown only when nothing was tested", () => {
    expect(overallStatus({ tls: "pass", sitemap: "warn", reachability: "fail" })).toBe("fail");
    expect(overallStatus({ tls: "pass", sitemap: "warn" })).toBe("warn");
    expect(overallStatus({ tls: "pass" })).toBe("pass");
    expect(overallStatus({})).toBe("unknown");
  });
});

describe("daysUntil", () => {
  it("counts whole days and handles year and leap boundaries", () => {
    expect(daysUntil("2026-12-10", "2026-12-10")).toBe(0);
    expect(daysUntil("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysUntil("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysUntil("2026-12-10", "2026-12-09")).toBe(-1);
    expect(daysUntil("2026-12-10", "nope")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Report contract v2: entry points, off-domain redirects, collection validity
// and coverage. One block per failure scenario of the monitoring inventory.
// ---------------------------------------------------------------------------
const APEX = { site_url: "https://example.com/" };
const WWW = { site_url: "https://www.example.com/" };

const ep = (label: EntryPointInput["label"], requested_url: string, rest: Partial<EntryPointInput> = {}): EntryPointInput => ({
  label,
  requested_url,
  ...rest,
});
const ok200 = (final_url: string) => ({ ok: true, http_status: 200, final_url, redirect_hops: 1 });

// The four entry points of a healthy site whose canonical address is the www form.
const fourHealthy: EntryPointInput[] = [
  ep("https_apex", "https://example.com/", ok200("https://www.example.com/")),
  ep("http_apex", "http://example.com/", ok200("https://www.example.com/")),
  ep("https_www", "https://www.example.com/", ok200("https://www.example.com/")),
  ep("http_www", "http://www.example.com/", ok200("https://www.example.com/")),
];

describe("site identity", () => {
  it("reads the host of an address and ignores the port and case", () => {
    expect(hostOf("https://WWW.Example.com:443/path")).toBe("www.example.com");
    expect(hostOf("ftp://example.com/")).toBeNull();
    expect(hostOf(null)).toBeNull();
  });

  it("counts only the site's host, its apex/www twin and recorded alternate hosts as the site", () => {
    const hosts = siteHosts({ site_url: "https://example.com/", alternate_hosts: ["Example.NET"] });
    expect([...hosts].sort()).toEqual(["example.com", "example.net", "www.example.com"]);
    expect(hosts.has("shop.example.com")).toBe(false);
  });

  const sites: MonitoredSiteRef[] = [
    { id: "a", site_url: "https://www.example.com/", monitoring_state: "active", alternate_hosts: ["example.net"] },
    { id: "b", site_url: "https://other.example.org/", monitoring_state: "proposed" },
    { id: "c", site_url: "https://old.example.com/", monitoring_state: "retired", alternate_hosts: ["example.net"] },
  ];

  it("resolves a report to the one active site, by exact address, twin host or alternate host", () => {
    expect(resolveSite(sites, "https://www.example.com/")).toEqual({ ok: true, site: sites[0] });
    expect(resolveSite(sites, "https://example.com/")).toEqual({ ok: true, site: sites[0] });
    expect(resolveSite(sites, "https://example.net/")).toEqual({ ok: true, site: sites[0] });
  });

  it("never guesses: no match is not mapped, an inactive site refuses, two matches are ambiguous", () => {
    expect(resolveSite(sites, "https://unknown.example/")).toEqual({ ok: false, reason: "not_mapped" });
    expect(resolveSite([], "https://www.example.com/")).toEqual({ ok: false, reason: "not_mapped" });
    expect(resolveSite(sites, "https://other.example.org/")).toEqual({ ok: false, reason: "not_active", state: "proposed" });
    const two: MonitoredSiteRef[] = [
      { id: "a", site_url: "https://one.example/", monitoring_state: "active", alternate_hosts: ["shared.example"] },
      { id: "b", site_url: "https://two.example/", monitoring_state: "active", alternate_hosts: ["shared.example"] },
    ];
    expect(resolveSite(two, "https://shared.example/")).toEqual({ ok: false, reason: "ambiguous" });
  });
});

describe("coverage and day summary", () => {
  const all = (v: "pass" | "unknown") => Object.fromEntries(HEALTH_CHECKS.map((c) => [c, v]));

  it("spells out how much was tested", () => {
    const c = coverageOf({ reachability: "pass", tls: "pass", https_redirect: "warn" });
    expect(c.checks_tested).toBe(3);
    expect(c.checks_total).toBe(8);
    expect(c.fully_tested).toBe(false);
    expect(c.coverage_label).toBe("3 of 8 checks tested");
    expect(c.untested).toEqual(["domain_expiry", "robots_txt", "sitemap", "homepage_content", "indexability"]);
  });

  it("calls a day pass only when all eight checks were tested and passed", () => {
    expect(healthSummary(all("pass"), false)).toBe("pass");
    expect(healthSummary({ ...all("pass"), indexability: "unknown" }, false)).toBe("partial_pass");
    expect(healthSummary({ reachability: "pass" }, false)).toBe("partial_pass");
    expect(healthSummary(all("unknown"), false)).toBe("unknown");
    expect(healthSummary({ ...all("pass"), tls: "warn" }, false)).toBe("warn");
    expect(healthSummary({ reachability: "fail" }, false)).toBe("fail");
  });

  it("shows a failed collection instead of a pass, but never hides a real failure behind it", () => {
    expect(healthSummary(all("pass"), true)).toBe("collection_failed");
    expect(healthSummary(all("unknown"), true)).toBe("collection_failed");
    expect(healthSummary({ ...all("pass"), reachability: "fail" }, true)).toBe("fail");
  });
});

describe("evaluateReport: failure scenarios", () => {
  it("passes reachability and the redirect when all four entry points are healthy", () => {
    const r = evaluateReport({ entry_points: fourHealthy }, DAY, WWW);
    expect(r.checks.reachability).toBe("pass");
    expect(r.checks.https_redirect).toBe("pass");
    expect(r.findings).toEqual([]);
    expect(r.entry_points.map((e) => e.state)).toEqual(["pass", "pass", "pass", "pass"]);
    expect(r.entry_points[1].upgraded).toBe(true);
    expect(r.measurements.http_status).toBe(200);
    // Two of eight tested: never a full pass.
    expect(r.summary).toBe("partial_pass");
    expect(r.coverage.coverage_label).toBe("2 of 8 checks tested");
  });

  it("partial outage: a healthy www does not hide a failed apex", () => {
    const r = evaluateReport({
      entry_points: [
        ep("https_apex", "https://example.com/", { ok: false, error: "connection refused" }),
        ep("http_apex", "http://example.com/", { ok: false, error: "connection refused" }),
        ep("https_www", "https://www.example.com/", ok200("https://www.example.com/")),
        ep("http_www", "http://www.example.com/", ok200("https://www.example.com/")),
      ],
    }, DAY, WWW);
    expect(r.checks.reachability).toBe("fail");
    expect(r.summary).toBe("fail");
    expect(r.entry_points.map((e) => e.state)).toEqual(["fail", "warn", "pass", "pass"]);
    const reach = r.findings.filter((f) => f.check === "reachability");
    expect(reach.map((f) => [f.entry_point, f.kind, f.result])).toEqual([
      ["https_apex", "unreachable", "fail"],
      ["http_apex", "unreachable", "warn"],
    ]);
    expect(reach[0].detail).toContain("connection refused");
    // The redirect is judged only where a response came back.
    expect(r.checks.https_redirect).toBe("pass");
  });

  it("partial outage: an HTTPS entry point ending in HTTP 503 fails, an HTTP-only failure warns", () => {
    const bad = evaluateReport({
      entry_points: [
        ep("https_apex", "https://example.com/", { ok: true, http_status: 503, final_url: "https://example.com/" }),
        ep("https_www", "https://www.example.com/", ok200("https://www.example.com/")),
      ],
    }, DAY, WWW);
    expect(bad.checks.reachability).toBe("fail");
    expect(bad.findings[0]).toMatchObject({ kind: "http_error", entry_point: "https_apex", result: "fail" });

    const httpOnly = evaluateReport({
      entry_points: [
        ep("https_www", "https://www.example.com/", ok200("https://www.example.com/")),
        ep("http_www", "http://www.example.com/", { ok: false, error: "timeout" }),
      ],
    }, DAY, WWW);
    expect(httpOnly.checks.reachability).toBe("warn");
    expect(httpOnly.checks.https_redirect).toBe("unknown");
  });

  it("a healthy single probe cannot outvote a failed entry point", () => {
    const r = evaluateReport({
      probe: { http_status: 200, redirects_to_https: true },
      entry_points: [ep("https_apex", "https://example.com/", { ok: false, error: "dns" })],
    }, DAY, WWW);
    expect(r.checks.reachability).toBe("fail");
  });

  it("off-domain 200: a redirect to another host is a failure whatever the status", () => {
    const r = evaluateReport({
      entry_points: [
        ep("https_apex", "https://example.com/", ok200("https://parked.registrar-pages.example/lander")),
        ep("https_www", "https://www.example.com/", ok200("https://www.example.com/")),
      ],
    }, DAY, WWW);
    expect(r.checks.reachability).toBe("fail");
    expect(r.entry_points[0]).toMatchObject({ off_domain: true, state: "fail", final_host: "parked.registrar-pages.example", http_status: 200 });
    expect(r.findings[0]).toMatchObject({ check: "reachability", kind: "off_domain_redirect", result: "fail", entry_point: "https_apex" });
  });

  it("off-domain: an HTTP entry point that leaves the site fails too, and a recorded alternate host does not", () => {
    const eps = [
      ep("https_www", "https://www.example.com/", ok200("https://www.example.com/")),
      ep("http_apex", "http://example.com/", ok200("https://brand.example.net/")),
    ];
    expect(evaluateReport({ entry_points: eps }, DAY, WWW).checks.reachability).toBe("fail");
    const allowed = evaluateReport({ entry_points: eps }, DAY, { ...WWW, alternate_hosts: ["brand.example.net"] });
    expect(allowed.checks.reachability).toBe("pass");
    expect(allowed.entry_points[1].off_domain).toBe(false);
  });

  it("a stated pass that the entry points contradict is replaced and reported as an override", () => {
    const r = evaluateReport({
      checks: { reachability: "pass" },
      entry_points: [ep("https_www", "https://www.example.com/", ok200("https://elsewhere.example/"))],
    }, DAY, WWW);
    expect(r.checks.reachability).toBe("fail");
    expect(r.overrides).toEqual([{ check: "reachability", stated: "pass", derived: "fail" }]);
  });

  it("RDAP failure: the domain check stays unknown, never a failure, even if a result was stated", () => {
    const r = evaluateReport({
      probe: { ...healthy, domain_expires_on: undefined, domain_lookup_error: "RDAP 404 for .co" },
      checks: { domain_expiry: "fail" },
    }, DAY, APEX);
    expect(r.checks.domain_expiry).toBe("unknown");
    expect(r.measurements.domain_expires_on).toBeUndefined();
    expect(r.measurements.domain_expiry_source).toBeUndefined();
    expect(r.findings).toEqual([
      { check: "domain_expiry", result: "unknown", kind: "not_collected", detail: "The registry lookup failed (RDAP 404 for .co). Not tested." },
    ]);
    expect(r.coverage.untested).toEqual(["domain_expiry"]);
    expect(r.summary).toBe("partial_pass");
  });

  it("certificate probe failure: tls stays unknown, never an invalid certificate, even if a result was stated", () => {
    const r = evaluateReport({
      probe: { ...healthy, tls_valid: undefined, tls_expires_on: undefined, tls_lookup_error: "socket closed before handshake" },
      checks: { tls: "fail" },
    }, DAY, APEX);
    expect(r.checks.tls).toBe("unknown");
    expect(r.measurements.tls_expires_on).toBeUndefined();
    expect(r.findings).toEqual([
      { check: "tls", result: "unknown", kind: "tls_lookup_error", detail: "The certificate probe failed (socket closed before handshake). Not tested." },
    ]);
    // The stated failure was not used, and the answer says so.
    expect(r.overrides).toEqual([{ check: "tls", stated: "fail", derived: "unknown" }]);
    expect(r.coverage.untested).toEqual(["tls"]);
    expect(r.summary).toBe("partial_pass");
    expect(overallStatus(r.checks)).toBe("pass");
  });

  it("certificate probe failure does not hide a certificate that was actually read", () => {
    const invalid = evaluateReport({ probe: { tls_valid: false, tls_lookup_error: "second probe timed out" } }, DAY, APEX);
    expect(invalid.checks.tls).toBe("fail");
    expect(invalid.findings.map((f) => f.kind)).toEqual(["measurement"]);
    const read = evaluateReport({ probe: { tls_expires_on: "2027-03-01", tls_lookup_error: "second probe timed out" } }, DAY, APEX);
    expect(read.checks.tls).toBe("pass");
    expect(read.findings).toEqual([]);
    // An untrusted collection keeps nothing, the probe error included.
    const blocked = evaluateReport({ probe: { tls_lookup_error: "timeout" }, collection: { status: "untrusted", reason: "network blocked" } }, DAY, APEX);
    expect(blocked.checks.tls).toBe("unknown");
    expect(blocked.findings).toEqual([]);
  });

  it("a registry date that was read is used and labelled with its source", () => {
    expect(evaluateReport({ probe: { domain_expires_on: "2027-11-30" } }, DAY, APEX).measurements.domain_expiry_source).toBe("registry");
    const r = evaluateReport({ probe: { domain_expires_on: "2027-11-30", domain_expiry_source: "other" } }, DAY, APEX);
    expect(r.checks.domain_expiry).toBe("pass");
    expect(r.measurements.domain_expiry_source).toBe("other");
  });

  it("mass network block: an untrusted collection is unknown everywhere, never a pass and never a failure", () => {
    const blocked: ReportInput = {
      probe: { error: "timeout", tls_valid: false, domain_expires_on: "2020-01-01" },
      checks: { robots_txt: "fail", sitemap: "pass" },
      notes: [{ check: "reachability", detail: "all sites timed out" }],
      entry_points: [
        ep("https_apex", "https://example.com/", { ok: false, error: "timeout" }),
        ep("https_www", "https://www.example.com/", ok200("https://evil.example/")),
        ep("http_www", "http://www.example.com/", { skipped: true }),
      ],
      collection: { status: "untrusted", reason: "31 of 42 sites failed in one run: monitoring network blocked" },
    };
    const r = evaluateReport(blocked, DAY, WWW);
    for (const c of HEALTH_CHECKS) expect(r.checks[c]).toBe("unknown");
    expect(r.findings).toEqual([]);
    expect(r.measurements).toEqual({});
    expect(r.overrides).toEqual([]);
    expect(r.summary).toBe("collection_failed");
    expect(r.coverage.checks_tested).toBe(0);
    expect(r.collection).toEqual({ status: "untrusted", reason: "31 of 42 sites failed in one run: monitoring network blocked" });
    // The raw entry points stay as evidence, but none is judged.
    expect(r.entry_points.map((e) => e.state)).toEqual(["unknown", "unknown", "skipped"]);
    expect(r.entry_points.every((e) => !e.off_domain && !e.downgraded)).toBe(true);
    expect(r.entry_points[0].error).toBe("timeout");

    // The same evidence with a trusted collection is a failure: the flag alone makes the difference.
    expect(evaluateReport({ ...blocked, collection: { status: "ok" } }, DAY, WWW).checks.reachability).toBe("fail");
  });

  it("a partial collection keeps what was measured and says why the rest is missing", () => {
    const r = evaluateReport({ entry_points: fourHealthy, collection: { status: "partial", reason: " RDAP rate limited " } }, DAY, WWW);
    expect(r.checks.reachability).toBe("pass");
    expect(r.collection).toEqual({ status: "partial", reason: "RDAP rate limited" });
    expect(r.summary).toBe("partial_pass");
  });

  it("duplicate submission: the same report always evaluates to the same stored content", () => {
    const input: ReportInput = { probe: healthy, entry_points: fourHealthy, notes: [{ check: "sitemap", detail: "42 URLs" }] };
    const a = evaluateReport(input, DAY, WWW);
    const b = evaluateReport(JSON.parse(JSON.stringify(input)), DAY, WWW);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("same-day recovery: the later healthy report carries no failure of its own", () => {
    const down = evaluateReport({ entry_points: [ep("https_www", "https://www.example.com/", { ok: false, error: "timeout" })] }, DAY, WWW);
    expect(down.checks.reachability).toBe("fail");
    expect(down.summary).toBe("fail");
    const up = evaluateReport({ probe: healthy, entry_points: fourHealthy }, DAY, WWW);
    expect(overallStatus(up.checks)).toBe("pass");
    expect(up.findings).toEqual([]);
    expect(up.summary).toBe("pass");
    expect(up.coverage.fully_tested).toBe(true);
  });

  it("missing optional checks stay unknown and the day is not shown as verified", () => {
    const r = evaluateReport({ probe: { http_status: 200, tls_valid: true, tls_expires_on: "2027-03-01" }, entry_points: fourHealthy }, DAY, WWW);
    expect(r.checks).toEqual({
      reachability: "pass",
      tls: "pass",
      domain_expiry: "unknown",
      https_redirect: "pass",
      robots_txt: "unknown",
      sitemap: "unknown",
      homepage_content: "unknown",
      indexability: "unknown",
    });
    expect(r.coverage).toEqual({
      checks_tested: 3,
      checks_total: 8,
      untested: ["domain_expiry", "robots_txt", "sitemap", "homepage_content", "indexability"],
      fully_tested: false,
      coverage_label: "3 of 8 checks tested",
    });
    expect(overallStatus(r.checks)).toBe("pass"); // the older field
    expect(r.summary).toBe("partial_pass"); // what a screen should show
  });

  it("a stated result fills a check only where nothing was measured, and 'unknown' states nothing", () => {
    const r = evaluateReport({ probe: { http_status: 200 }, checks: { sitemap: "warn", robots_txt: "unknown", reachability: "pass" } }, DAY, APEX);
    expect(r.checks.sitemap).toBe("warn");
    expect(r.checks.robots_txt).toBe("unknown");
    expect(r.overrides).toEqual([]);
  });

  it("true subdomain: no www form is invented, and a skipped entry point is not a result", () => {
    const sub = { site_url: "https://shop.example.com/" };
    const r = evaluateReport({
      entry_points: [
        ep("https_host", "https://shop.example.com/", ok200("https://shop.example.com/")),
        ep("http_host", "http://shop.example.com/", ok200("https://shop.example.com/")),
        ep("https_www", "https://www.shop.example.com/", { skipped: true }),
      ],
    }, DAY, sub);
    expect(r.checks.reachability).toBe("pass");
    expect(r.checks.https_redirect).toBe("pass");
    expect(r.findings).toEqual([]);
    expect(r.entry_points.map((e) => e.state)).toEqual(["pass", "pass", "skipped"]);
    expect(evaluateEntryPoints(r.entry_points, sub).tested).toBe(2);
  });

  it("true subdomain: the parent domain is not this site", () => {
    const r = evaluateReport({
      entry_points: [ep("https_host", "https://shop.example.com/", ok200("https://example.com/"))],
    }, DAY, { site_url: "https://shop.example.com/" });
    expect(r.checks.reachability).toBe("fail");
    expect(r.findings[0].kind).toBe("off_domain_redirect");
  });

  it("reachability is unknown, not pass, when only the twin host was tested", () => {
    const r = evaluateReport({ entry_points: [ep("https_apex", "https://example.com/", ok200("https://www.example.com/"))] }, DAY, WWW);
    expect(r.checks.reachability).toBe("unknown");
    expect(r.entry_points[0].state).toBe("pass");
  });

  it("an entry point with nothing measured is unknown and is not counted as tested", () => {
    const e = evaluateEntryPoints([ep("https_www", "https://www.example.com/")], WWW);
    expect(e.tested).toBe(0);
    expect(e.reachability).toBe("unknown");
    expect(e.entry_points[0].state).toBe("unknown");
  });

  it("HTTPS to HTTP downgrade fails the redirect check even though the page answers 200", () => {
    const r = evaluateReport({
      entry_points: [
        ep("https_www", "https://www.example.com/", ok200("http://www.example.com/")),
        ep("http_www", "http://www.example.com/", ok200("http://www.example.com/")),
      ],
    }, DAY, WWW);
    expect(r.checks.https_redirect).toBe("fail");
    expect(r.entry_points[0].downgraded).toBe(true);
    expect(r.entry_points[1].upgraded).toBe(false);
    expect(r.findings.map((f) => [f.check, f.kind, f.entry_point, f.result])).toEqual([
      ["https_redirect", "https_downgrade", "https_www", "fail"],
      ["https_redirect", "no_https_upgrade", "http_www", "fail"],
    ]);
    expect(r.summary).toBe("fail");
  });

  it("an HTTP entry point of the twin host that never reaches https is a warning", () => {
    const r = evaluateReport({
      entry_points: [
        ep("https_www", "https://www.example.com/", ok200("https://www.example.com/")),
        ep("http_www", "http://www.example.com/", ok200("https://www.example.com/")),
        ep("http_apex", "http://example.com/", ok200("http://example.com/")),
      ],
    }, DAY, WWW);
    expect(r.checks.https_redirect).toBe("warn");
    expect(r.checks.reachability).toBe("pass");
  });

  it("keeps the original thresholds: certificate and domain warnings are unchanged", () => {
    const r = evaluateReport({ probe: { ...healthy, tls_expires_on: "2026-12-20", domain_expires_on: "2026-12-25" } }, DAY, APEX);
    expect(r.checks.tls).toBe("warn");
    expect(r.checks.domain_expiry).toBe("warn");
    expect(r.findings.every((f) => f.kind === "measurement")).toBe(true);
    expect(r.checks).toEqual(evaluateHealth({ ...healthy, tls_expires_on: "2026-12-20", domain_expires_on: "2026-12-25" }, DAY).checks);
  });
});

describe("stated results without a measurement", () => {
  const allPass = {
    reachability: "pass", https_redirect: "pass", tls: "pass", domain_expiry: "pass",
    robots_txt: "pass", sitemap: "pass", homepage_content: "pass", indexability: "pass",
  } as const;

  it("does not let a stated reachability pass make the day fully tested", () => {
    const r = evaluateReport({ checks: Object.fromEntries(HEALTH_CHECKS.map((c) => [c, "pass"])) }, DAY, WWW);
    expect(r.checks.reachability).toBe("unknown");
    expect(r.coverage.fully_tested).toBe(false);
    expect(r.summary).toBe("partial_pass");
    expect(r.overrides).toContainEqual({ check: "reachability", stated: "pass", derived: "unknown" });
    expect(Object.keys(allPass).length).toBe(HEALTH_CHECKS.length);
  });

  it("still keeps a stated reachability failure", () => {
    const r = evaluateReport({ checks: { reachability: "fail" } }, DAY, WWW);
    expect(r.checks.reachability).toBe("fail");
    expect(r.summary).toBe("fail");
  });
});
