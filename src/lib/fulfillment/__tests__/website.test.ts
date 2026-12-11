import { describe, it, expect } from "vitest";
import {
  HEALTH_CHECKS,
  HEALTH_SUMMARY_LABELS,
  REGISTRY_NOTICE,
  ROUTINES_NOTICE,
  approvalAuthorityLabel,
  checksTestedLabel,
  costAmount,
  coverageLabel,
  daySummary,
  describeCron,
  entryPointFlags,
  entryPointStatus,
  expiryInfo,
  findingKindLabel,
  monthlyCostLabel,
  otherChecksFor,
  parseEntryPoints,
  parseHealthReports,
  parseMonitoredSites,
  parseRoutine,
  parseRoutineHistory,
  parseWebsiteHealth,
  recoveryLine,
  registryStatusLabel,
  reportedRunningLabel,
  scheduleLabel,
  summaryFromChecks,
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
      { check: "tls", result: "warn", detail: "Expires soon.", kind: null, entryPoint: null },
      { check: "sitemap", result: "unknown", detail: "No sitemap.", kind: null, entryPoint: null },
    ]);
    expect(
      parseFindings([{ check: "reachability", result: "fail", kind: "off_domain_redirect", entry_point: "https_apex", detail: "Ended elsewhere." }]),
    ).toEqual([{ check: "reachability", result: "fail", detail: "Ended elsewhere.", kind: "off_domain_redirect", entryPoint: "https_apex" }]);
    expect(findingKindLabel("off_domain_redirect")).toBe("Ended on another site");
    expect(findingKindLabel(null)).toBeNull();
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
      "Latest check, Dec 10, 2026: Passing so far, 3 of 8 tested. Not every check was run, so this site is not fully verified. No certificate or domain date is within 30 days.",
    );
  });

  it("reports a day where nothing was tested as not tested, not as a pass", () => {
    const summary = healthSummary(
      [
        healthRow("2026-12-10", {
          reachability: "unknown",
          tls: "unknown",
          domain_expiry: "unknown",
          overall_status: "unknown",
          checks_tested: 0,
          tls_expires_on: null,
          domain_expires_on: null,
        }),
      ],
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

const ALL_PASS = Object.fromEntries(HEALTH_CHECKS.map((c) => [c, "pass"])) as Partial<HealthCheckRow>;

describe("the day in one word", () => {
  it("never calls a partly tested day a pass, whatever the older field or the server says", () => {
    // Three of eight tested, all passing: the older field reads "pass".
    const partial = healthRow("2026-12-10", { overall_status: "pass" });
    expect(daySummary(partial)).toBe("partial_pass");
    expect(daySummary({ ...partial, health_summary: "partial_pass" })).toBe("partial_pass");
    // Even a server summary of "pass" is not believed unless all eight checks passed.
    expect(daySummary({ ...partial, health_summary: "pass" })).toBe("partial_pass");
    expect(HEALTH_SUMMARY_LABELS.partial_pass).toBe("Passing so far");
    expect(HEALTH_SUMMARY_LABELS.partial_pass).not.toMatch(/^pass$|verified/i);
    expect(healthSummary([partial], TODAY).status).toBe("unknown");
  });

  it("is a pass only when all eight checks were tested and passed", () => {
    const full = healthRow("2026-12-10", ALL_PASS);
    expect(daySummary(full)).toBe("pass");
    expect(daySummary({ ...full, health_summary: "pass" })).toBe("pass");
    expect(healthSummary([full], TODAY).status).toBe("pass");
    expect(summaryFromChecks({ ...ALL_PASS, sitemap: "warn" })).toBe("warn");
    expect(summaryFromChecks({ ...ALL_PASS, sitemap: "fail", tls: "warn" })).toBe("fail");
    expect(summaryFromChecks({})).toBe("unknown");
  });

  it("keeps an untrusted collection apart from a failure, a pass and a day that was not tested", () => {
    const untrusted = healthRow("2026-12-10", {
      reachability: "unknown",
      tls: "unknown",
      domain_expiry: "unknown",
      checks_tested: 0,
    });
    expect(daySummary({ ...untrusted, health_summary: "collection_failed", collection_failed: true })).toBe("collection_failed");
    expect(daySummary({ ...untrusted, collection_failed: true })).toBe("collection_failed");
    expect(daySummary(untrusted)).toBe("unknown");
    // An earlier trusted failure stays a failure when a later run could not be trusted.
    expect(daySummary({ ...untrusted, reachability: "fail", collection_failed: true })).toBe("fail");
    const summary = healthSummary(
      [{ ...untrusted, health_summary: "collection_failed", collection_failed: true, collection_reason: "The network was blocked" }],
      TODAY,
    );
    expect(summary.text).toContain("Monitoring could not be trusted: The network was blocked. This is not an outage and not an all-clear.");
  });

  it("says how much was tested", () => {
    const row = healthRow("2026-12-10");
    expect(coverageLabel(row)).toBe("3 of 8 checks tested");
    expect(coverageLabel({ ...row, coverage_label: "4 of 8 checks tested" })).toBe("4 of 8 checks tested");
  });

  it("words a failure and a same-day recovery", () => {
    const row = healthRow("2026-12-10");
    expect(recoveryLine(row)).toBeNull();
    const failed = { ...row, first_failed_at: "2026-12-10T07:31:00Z", worst_state_today: "fail" };
    expect(recoveryLine(failed, "UTC")).toBe("Failed 07:31, not recovered");
    expect(recoveryLine({ ...failed, recovered_at: "2026-12-10T09:10:00Z" }, "UTC")).toBe("Failed 07:31, recovered 09:10");
  });
});

describe("entry points and reports", () => {
  it("reads entry points and their flags", () => {
    const points = parseEntryPoints([
      { label: "https_apex", requested_url: "https://example.invalid/", state: "fail", http_status: 200, final_url: "https://parked.invalid/x", final_host: "parked.invalid", off_domain: true },
      { label: "https_www", requested_url: "https://www.example.invalid/", state: "fail", http_status: 200, final_url: "http://www.example.invalid/", downgraded: true },
      { label: "http_www", requested_url: "http://www.example.invalid/", state: "skipped", skipped: true },
      { label: "http_apex", requested_url: "http://example.invalid/" },
      "junk",
    ]);
    expect(points.map(entryPointFlags)).toEqual([["Off-domain"], ["Downgraded to HTTP"], ["Skipped"], []]);
    expect(points.map(entryPointStatus)).toEqual(["Fail (HTTP 200)", "Fail (HTTP 200)", "Skipped", "Not tested"]);
    expect(parseEntryPoints(null)).toEqual([]);
  });

  it("reads the reports of a day in time order and never calls a partial report a pass", () => {
    const reports = parseHealthReports({
      reports: [
        { id: "r2", observed_at: "2026-12-10T09:10:00Z", applied: true, checks: { reachability: "pass" }, collection_status: "ok" },
        { id: "r1", observed_at: "2026-12-10T07:31:00Z", applied: true, confirmed: true, checks: { reachability: "fail" }, collection_status: "ok" },
        { id: "r3", observed_at: "2026-12-10T10:00:00Z", applied: false, checks: {}, collection_status: "untrusted", collection_reason: "Blocked" },
      ],
    });
    expect(reports.map((r) => [r.id, r.summary, r.tested])).toEqual([
      ["r1", "fail", 1],
      ["r2", "partial_pass", 1],
      ["r3", "collection_failed", 0],
    ]);
    expect(parseHealthReports(undefined)).toEqual([]);
  });

  it("reads a health answer, its sites and the checks that were never tested", () => {
    const data = parseWebsiteHealth({
      health_checks: [healthRow("2026-12-10"), { id: "x" }],
      sites: [{ id: "s1", site_url: "https://example.invalid/", platform: "duda", monitoring_state: "active", alternate_hosts: ["example.net"] }],
      site_checks: [
        {
          site_id: "s1",
          site_url: "https://example.invalid/",
          results: [{ id: "c1", check_key: "broken_links", state: "warn", check_date: "2026-12-09", summary: "2 links are broken." }],
          not_tested: ["forms"],
        },
      ],
      check_types: [
        { key: "reachability", label: "Site loads", recorded_via: "record_health_check", status: "collected", default_frequency: "daily" },
        { key: "broken_links", label: "Broken links", recorded_via: "record_site_check", status: "planned", default_frequency: "weekly" },
        { key: "forms", label: "Forms", recorded_via: "record_site_check", status: "planned", default_frequency: "weekly", also_on_publish: true },
      ],
      next_cursor: null,
    });
    expect(data.days).toHaveLength(1);
    expect(data.sites[0]).toMatchObject({ siteUrl: "https://example.invalid/", monitoringState: "active", alternateHosts: ["example.net"] });
    const rows = otherChecksFor(data.siteChecks[0], data.checkTypes);
    expect(rows.map((r) => [r.key, r.result?.state ?? null])).toEqual([
      ["broken_links", "warn"],
      ["forms", null],
    ]);
    expect(parseMonitoredSites(null)).toEqual([]);
  });
});

describe("automation registry", () => {
  const entry = (overrides: Record<string, unknown> = {}) =>
    parseRoutine({ id: "r1", routine_key: "duda-daily-monitor", name: "Daily site check", state: "active", ...overrides });

  it("reads a cron line out in words with its time zone, and falls back to the written schedule", () => {
    expect(describeCron("30 7 * * *")).toBe("Daily 7:30 AM");
    expect(describeCron("0 18 * * 1")).toBe("Weekly Mon 6:00 PM");
    expect(describeCron("0 9 * * 1-5")).toBe("Weekdays 9:00 AM");
    expect(describeCron("0 0 1 * *")).toBe("Monthly on day 1, 12:00 AM");
    expect(describeCron("15 * * * *")).toBe("Hourly at :15");
    expect(describeCron("*/15 * * * *")).toBe("Every 15 minutes");
    expect(describeCron("0 */6 * * *")).toBe("Every 6 hours");
    expect(describeCron("0 9 1 1 *")).toBeNull();
    expect(describeCron("nonsense")).toBeNull();
    expect(scheduleLabel(entry({ schedule_cron: "30 7 * * *", schedule_timezone: "America/New_York" })!)).toBe("Daily 7:30 AM America/New_York");
    expect(scheduleLabel(entry({ schedule_cron: "5 4 2-9 * 3", routine_schedule: "Second Wednesday" })!)).toBe("Second Wednesday");
    expect(scheduleLabel(entry({ routine_schedule: "Daily" })!)).toBe("Daily");
    expect(scheduleLabel(entry()!)).toBeNull();
  });

  it("words the status so that only an admin-confirmed entry reads as verified", () => {
    expect(registryStatusLabel(entry({ registry_status: "verified_active" })!)).toBe("Verified active");
    expect(registryStatusLabel(entry({ registry_status: "documented" })!)).toBe("Documented");
    expect(reportedRunningLabel(entry({ registry_status: "documented" })!)).toBe("Its source says it runs. Not checked here.");
    expect(reportedRunningLabel(entry({ registry_status: "documented", state: "unknown" })!)).toBe("Not known whether it runs.");
    // The older register has no registry status: an "active" entry there is not shown as verified.
    expect(registryStatusLabel(entry()!)).toBe("Not classified (listed as active)");
    expect(registryStatusLabel(entry({ registry_status: "made-up" })!)).toBe("Not classified (listed as active)");
    expect(parseRoutine({ id: "r1" })).toBeNull();
  });

  it("words a cost with its unit", () => {
    expect(monthlyCostLabel(entry({ estimated_monthly_cost: 212, cost_unit: "viktor_credits" })!)).toBe("212 Viktor credits a month");
    expect(monthlyCostLabel(entry({ estimated_monthly_cost: "25", cost_unit: "usd" })!)).toBe("$25.00 a month");
    expect(monthlyCostLabel(entry({ cost_unit: "none" })!)).toBe("No cost");
    expect(monthlyCostLabel(entry()!)).toBe("Not estimated");
    expect(costAmount(3, null)).toBe("3 (unit not recorded)");
  });

  it("reads a run history with its 30-day totals", () => {
    const history = parseRoutineHistory({
      routine: { id: "r1", routine_key: "duda-daily-monitor", name: "Daily site check" },
      runs: [{ id: "u1", status: "partial", collection_ok: true, items_processed: 42, items_failed: 1, cost: 212, cost_unit: "viktor_credits", summary: "41 reported." }],
      totals: { runs_30_days: 3, succeeded_30_days: 2, failed_30_days: 1, partial_30_days: 0, cost_30_days: 600, cost_unit: "viktor_credits" },
      last_run_at: "2026-12-09T12:41:30Z",
      last_successful_run_at: null,
    });
    expect(history.runs[0]).toMatchObject({ status: "partial", collectionOk: true, itemsProcessed: 42, itemsFailed: 1, cost: 212 });
    expect(history.totals).toEqual({ runs: 3, succeeded: 2, failed: 1, partial: 0, cost: 600, costUnit: "viktor_credits" });
    expect(parseRoutineHistory(null)).toMatchObject({ routine: null, runs: [], totals: null });
  });

  it("says plainly that the registry starts nothing", () => {
    expect(REGISTRY_NOTICE).toBe("This is an inventory. Recording or editing a routine here does not start, stop or schedule anything.");
  });
});
