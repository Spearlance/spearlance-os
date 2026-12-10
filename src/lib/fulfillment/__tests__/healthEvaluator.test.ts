import { describe, expect, it } from "vitest";
import {
  daysUntil,
  evaluateHealth,
  HEALTH_CHECKS,
  overallStatus,
  type HealthProbe,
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
