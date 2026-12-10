import { describe, it, expect } from "vitest";
import {
  ROUTINES_NOTICE,
  approvalAuthorityLabel,
  checksTestedLabel,
  expiryInfo,
  healthLogSince,
  healthResult,
  healthResultLabel,
  healthRowsForSite,
  healthSites,
  healthSummary,
  isExpiringSoon,
  pageTypeLabel,
  parseFindings,
  responseTimeLabel,
  routineStateLabel,
  routineTriggerLabel,
  toolAccessLabel,
  type HealthCheckRow,
} from "../website";

const TODAY = "2026-12-10";

function healthRow(date: string, overrides: Partial<HealthCheckRow> = {}): HealthCheckRow {
  return {
    id: `h-${overrides.site_url ?? "a"}-${date}`,
    client_id: "c1",
    site_url: "https://example.invalid/",
    check_date: date,
    domain_id: null,
    reachability: "pass",
    tls: "pass",
    domain_expiry: "pass",
    https_redirect: "unknown",
    robots_txt: "unknown",
    sitemap: "unknown",
    homepage_content: "unknown",
    indexability: "unknown",
    overall_status: "pass",
    checks_tested: 3,
    http_status: 200,
    response_time_ms: 420,
    tls_expires_on: "2027-06-01",
    domain_expires_on: "2027-06-01",
    findings: [],
    collector: "test-monitor",
    reports: 1,
    checked_at: `${date}T06:00:00Z`,
    created_by: null,
    created_at: `${date}T06:00:00Z`,
    updated_at: `${date}T06:00:00Z`,
    ...overrides,
  } as HealthCheckRow;
}

describe("health results", () => {
  it("reads only pass, warn and fail as tested results", () => {
    expect(healthResult("pass")).toBe("pass");
    expect(healthResult("warn")).toBe("warn");
    expect(healthResult("fail")).toBe("fail");
  });

  it("reads everything else as not tested, never as a pass", () => {
    for (const value of ["unknown", "", null, undefined, "PASS", "ok", 1, true]) {
      expect(healthResult(value)).toBe("unknown");
      expect(healthResultLabel(value)).toBe("Not tested");
    }
  });

  it("says how many of the eight checks were tested", () => {
    expect(checksTestedLabel({ checks_tested: 3 })).toBe("3 of 8 tested");
    expect(checksTestedLabel({ checks_tested: null })).toBe("0 of 8 tested");
  });

  it("words a response time", () => {
    expect(responseTimeLabel(380)).toBe("380 ms");
    expect(responseTimeLabel(6200)).toBe("6.2 s");
    expect(responseTimeLabel(null)).toBe("Not measured");
  });
});

describe("findings", () => {
  it("keeps well-formed findings and drops the rest", () => {
    expect(
      parseFindings([
        { check: "tls", result: "warn", detail: "Expires soon." },
        { check: "sitemap", result: "bogus", detail: "No sitemap." },
        "text",
        null,
        {},
      ]),
    ).toEqual([
      { check: "tls", result: "warn", detail: "Expires soon." },
      { check: "sitemap", result: "unknown", detail: "No sitemap." },
    ]);
    expect(parseFindings(null)).toEqual([]);
    expect(parseFindings({ check: "tls" })).toEqual([]);
  });
});

describe("the last 30 days", () => {
  it("starts 29 days before today", () => {
    expect(healthLogSince(TODAY)).toBe("2026-11-11");
  });

  it("lists one site's days, newest first, and nothing older than 30 days", () => {
    const rows = [
      healthRow("2026-12-08"),
      healthRow("2026-12-10"),
      healthRow("2026-11-11"),
      healthRow("2026-11-10"),
      healthRow("2026-12-09", { site_url: "https://other.invalid/" }),
    ];
    expect(healthRowsForSite(rows, "https://example.invalid/", TODAY).map((r) => r.check_date)).toEqual([
      "2026-12-10",
      "2026-12-08",
      "2026-11-11",
    ]);
    expect(healthSites(rows)).toEqual(["https://example.invalid/", "https://other.invalid/"]);
  });
});

describe("expiry", () => {
  it("marks a date under 30 days away as soon", () => {
    expect(isExpiringSoon("2027-01-02", TODAY)).toBe(true);
    expect(isExpiringSoon("2027-01-08", TODAY)).toBe(true);
    expect(isExpiringSoon("2027-01-09", TODAY)).toBe(false);
    expect(isExpiringSoon(null, TODAY)).toBe(false);
  });

  it("knows when a date has passed", () => {
    expect(expiryInfo("2026-12-01", TODAY)).toEqual({ date: "2026-12-01", days: -9, soon: true, expired: true });
    expect(expiryInfo("not a date", TODAY)).toBeNull();
  });
});

describe("healthSummary", () => {
  it("says so when there is nothing", () => {
    const summary = healthSummary([], TODAY);
    expect(summary.latest).toBeNull();
    expect(summary.status).toBe("unknown");
    expect(summary.text).toBe("No health checks were recorded in the last 30 days.");
  });

  it("reports the latest day and any date that is close", () => {
    const summary = healthSummary(
      [
        healthRow("2026-12-09"),
        healthRow("2026-12-10", {
          overall_status: "warn",
          tls: "warn",
          tls_expires_on: "2026-12-19",
          domain_expires_on: "2027-01-02",
        }),
      ],
      TODAY,
    );
    expect(summary.latest?.check_date).toBe("2026-12-10");
    expect(summary.status).toBe("warn");
    expect(summary.tls).toMatchObject({ days: 9, soon: true });
    expect(summary.domain).toMatchObject({ days: 23, soon: true });
    expect(summary.text).toBe(
      "Latest check, Dec 10, 2026: Warning, 3 of 8 tested. The security certificate expires Dec 19, 2026 (in 9 days). The domain expires Jan 2, 2027 (in 23 days).",
    );
  });

  it("says no date is close when none is", () => {
    expect(healthSummary([healthRow("2026-12-10")], TODAY).text).toBe(
      "Latest check, Dec 10, 2026: Pass, 3 of 8 tested. No certificate or domain date is within 30 days.",
    );
  });

  it("reports a day where nothing was tested as not tested, not as a pass", () => {
    const summary = healthSummary(
      [healthRow("2026-12-10", { overall_status: "unknown", checks_tested: 0, tls_expires_on: null, domain_expires_on: null })],
      TODAY,
    );
    expect(summary.status).toBe("unknown");
    expect(summary.text).toMatch(/^Latest check, Dec 10, 2026: Not tested, 0 of 8 tested\./);
  });
});

describe("website labels", () => {
  it("words the values the screen shows", () => {
    expect(pageTypeLabel(null)).toBe("Not classified");
    expect(pageTypeLabel("service")).toBe("Service");
    expect(pageTypeLabel("support")).toBe("Support");
    expect(toolAccessLabel(null)).toBe("Not known");
    expect(toolAccessLabel("pending")).toBe("Access requested");
    expect(approvalAuthorityLabel("all")).toBe("Can approve everything");
    expect(approvalAuthorityLabel(null)).toBe("Cannot approve");
    expect(routineStateLabel("held")).toBe("Held");
    expect(routineStateLabel(null)).toBe("Not known");
    expect(routineTriggerLabel("supabase_cron")).toBe("Database schedule");
  });

  it("says plainly that the register starts nothing", () => {
    expect(ROUTINES_NOTICE).toMatch(/does not start it, schedule it or approve it/);
  });
});
