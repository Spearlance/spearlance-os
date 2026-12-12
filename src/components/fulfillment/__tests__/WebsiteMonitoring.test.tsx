import type { ReactElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Reply = { data: unknown; error: unknown };
type Input = Record<string, unknown>;

const api = vi.hoisted(() => ({
  role: "fmm" as string | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
  /** One handler per operation; each returns what functions.invoke would resolve to. */
  handlers: {} as Record<string, (input: Record<string, unknown>) => { data: unknown; error: unknown }>,
  calls: [] as { operation: string; input: Record<string, unknown> }[],
  toastSuccess: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: api.toastSuccess, error: vi.fn() } }));
vi.mock("@/hooks/useUserRole", () => ({
  useUserRole: () => ({ role: api.role, isAdmin: api.role === "admin", isLoading: false }),
}));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const chain = {
      select: () => chain,
      order: () => chain,
      range: () => chain,
      or: () => chain,
      eq: () => chain,
      then: (resolve: (result: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: api.tables[table] ?? [], error: null }).then(resolve, reject),
    };
    return chain;
  };
  const invoke = async (name: string, options: { body: { operation: string; input: Record<string, unknown> } }) => {
    if (name !== "fulfillment-api") throw new Error(`unexpected function ${name}`);
    const { operation, input } = options.body;
    api.calls.push({ operation, input });
    const handler = api.handlers[operation];
    if (!handler) throw new Error(`no handler for ${operation}`);
    return handler(input);
  };
  return { supabase: { from: (table: string) => builder(table), rpc: vi.fn(), functions: { invoke } } };
});

import { useMonitoredSites, useRoutineRegistry, useWebsiteHealth } from "@/hooks/useWebsiteManagement";
import type { LinkedTasksState } from "@/hooks/useLinkedTasks";
import { HEALTH_CHECKS, healthLogSince, type HealthCheckRow, type RoutineRow } from "@/lib/fulfillment/website";
import { todayISO } from "@/lib/fulfillment/modules";
import { EditScopeValue } from "../shared/edit/EditScope";
import { HealthLogTab } from "../website/HealthLogTab";
import { RoutinesTab } from "../website/RoutinesTab";

// The tick boxes and the filter lists measure themselves; jsdom has no layout.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
Element.prototype.hasPointerCapture = () => false;
Element.prototype.releasePointerCapture = () => undefined;
Element.prototype.scrollIntoView = () => undefined;

const CLIENT = "0f600000-0000-4000-8000-00000000000a";
const SITE = "https://www.example-client.invalid/";
const TODAY = "2026-12-10";
const VERSION = "2026-12-01T10:00:00.123456+00:00";
const GREEN = /emerald/;
const RED = /red-/;

const ok = (data: unknown = {}): Reply => ({ data: { ok: true, data }, error: null });
/** A refusal as supabase-js reports it: a non-2xx answer whose JSON body sits on the error's response. */
const refused = (code: string, message: string): Reply => ({
  data: null,
  error: {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: { json: async () => ({ ok: false, error: { code, message } }) },
  },
});

const LINKED: LinkedTasksState = { tasksFor: () => [], isLoading: false, isError: false };

function show(ui: ReactElement, canEdit = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <EditScopeValue value={{ clientId: CLIENT, canEdit }}>{ui}</EditScopeValue>
    </QueryClientProvider>,
  );
}

const calls = (operation: string) => api.calls.filter((c) => c.operation === operation).map((c) => c.input);
async function sent(operation: string): Promise<Input> {
  await waitFor(() => expect(calls(operation)).toHaveLength(1));
  return calls(operation)[0];
}
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const cell = (date: string, check: string) => screen.getByTestId(`health-${date}-${check}`);

/** Opens one of the table's filter lists and picks an option. */
function filterBy(label: string, option: string) {
  fireEvent.pointerDown(screen.getByRole("combobox", { name: label }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(screen.getByRole("option", { name: option }));
}

/* ------------------------------------------------------------------ */
/* Fixtures: the shapes of HEALTH-REPORTING-CONTRACT.md                */
/* ------------------------------------------------------------------ */

const UNTESTED = { robots_txt: "unknown", sitemap: "unknown", homepage_content: "unknown", indexability: "unknown" };

function day(date: string, overrides: Record<string, unknown> = {}) {
  return {
    id: `h-${date}`,
    site_url: SITE,
    site_id: "s1",
    check_date: date,
    reachability: "pass",
    tls: "pass",
    domain_expiry: "pass",
    https_redirect: "pass",
    ...UNTESTED,
    // The older field reads "pass" as soon as one check passed.
    overall_status: "pass",
    checks_tested: 4,
    health_summary: "partial_pass",
    fully_tested: false,
    coverage_label: "4 of 8 checks tested",
    checks_total: 8,
    untested: Object.keys(UNTESTED),
    http_status: 200,
    response_time_ms: 300,
    tls_expires_on: "2027-03-01",
    domain_expires_on: "2027-11-30",
    findings: [],
    entry_points: [],
    collection_status: "ok",
    collection_reason: null,
    collection_failed: false,
    confirmed: false,
    first_failed_at: null,
    recovered_at: null,
    worst_state_today: "pass",
    collector: "duda-daily-monitor",
    reports: 1,
    checked_at: `${date}T12:31:10Z`,
    ...overrides,
  };
}

const ALL_PASS = Object.fromEntries(HEALTH_CHECKS.map((c) => [c, "pass"]));

const DAYS = [
  // Failing now, on an off-domain redirect and a downgrade.
  day("2026-12-10", {
    reachability: "fail",
    https_redirect: "fail",
    overall_status: "fail",
    health_summary: "fail",
    confirmed: true,
    first_failed_at: "2026-12-10T15:00:00Z",
    worst_state_today: "fail",
    entry_points: [
      {
        label: "https_apex",
        requested_url: "https://example-client.invalid/",
        state: "fail",
        http_status: 200,
        final_url: "https://parked.registrar-pages.invalid/lander",
        final_host: "parked.registrar-pages.invalid",
        off_domain: true,
        downgraded: false,
      },
      {
        label: "https_www",
        requested_url: SITE,
        state: "pass",
        http_status: 200,
        final_url: "http://www.example-client.invalid/",
        off_domain: false,
        downgraded: true,
      },
      { label: "http_www", requested_url: "http://www.example-client.invalid/", state: "skipped", skipped: true },
      { label: "http_apex", requested_url: "http://example-client.invalid/", state: "unknown" },
    ],
    findings: [
      {
        check: "reachability",
        result: "fail",
        kind: "off_domain_redirect",
        entry_point: "https_apex",
        detail: "https_apex ended on parked.registrar-pages.invalid, which is not this site (HTTP 200).",
      },
    ],
  }),
  // Failed in the morning, recovered the same day. Four of eight tested.
  day("2026-12-09", {
    first_failed_at: "2026-12-09T07:31:00Z",
    recovered_at: "2026-12-09T09:10:00Z",
    worst_state_today: "fail",
    reports: 3,
  }),
  // The monitoring run could not be trusted. Nothing is known.
  day("2026-12-08", {
    reachability: "unknown",
    tls: "unknown",
    domain_expiry: "unknown",
    https_redirect: "unknown",
    overall_status: "unknown",
    checks_tested: 0,
    health_summary: "collection_failed",
    coverage_label: "0 of 8 checks tested",
    collection_status: "untrusted",
    collection_reason: "31 of 42 sites had both https routes unreachable; neutral controls failed too",
    collection_failed: true,
    http_status: null,
    response_time_ms: null,
  }),
  // Nothing was tested and nothing went wrong with the collection.
  day("2026-12-07", {
    reachability: "unknown",
    tls: "unknown",
    domain_expiry: "unknown",
    https_redirect: "unknown",
    overall_status: "unknown",
    checks_tested: 0,
    health_summary: "unknown",
    coverage_label: "0 of 8 checks tested",
  }),
  // All eight tested and passed.
  day("2026-12-06", { ...ALL_PASS, checks_tested: 8, health_summary: "pass", fully_tested: true, coverage_label: "8 of 8 checks tested", untested: [] }),
];

const SITES = [
  {
    id: "s1",
    client_id: CLIENT,
    site_url: SITE,
    platform: "duda",
    platform_site_id: "a1b2c3d4",
    alternate_hosts: ["example-client.net"],
    monitoring_state: "active",
    notes: null,
    data_source: "Duda inventory",
    source_url: null,
    verification_status: "verified",
    updated_at: VERSION,
    accepts_reports: true,
  },
  {
    id: "s2",
    client_id: CLIENT,
    site_url: "https://shop.example-client.invalid/",
    platform: "shopify",
    platform_site_id: null,
    alternate_hosts: [],
    monitoring_state: "proposed",
    notes: null,
    updated_at: VERSION,
    accepts_reports: false,
  },
];

const CHECK_TYPES = [
  { key: "reachability", label: "Site loads", default_frequency: "daily", method: "Script", cost_tier: "none", recorded_via: "record_health_check", implemented_by: "duda-daily-monitor", status: "collected" },
  { key: "broken_links", label: "Broken pages and links", default_frequency: "weekly", method: "Script crawl", cost_tier: "low", recorded_via: "record_site_check", implemented_by: null, status: "planned" },
  { key: "performance", label: "Performance", default_frequency: "weekly", method: "Lighthouse", cost_tier: "existing", recorded_via: "record_site_check", implemented_by: "lighthouse-weekly-audit", status: "available_not_connected" },
  { key: "forms", label: "Forms", default_frequency: "weekly", also_on_publish: true, method: "Headless browser", cost_tier: "medium", recorded_via: "record_site_check", implemented_by: null, status: "planned" },
];

const HEALTH = {
  health_checks: DAYS,
  checks: [...HEALTH_CHECKS],
  next_cursor: null,
  sites: SITES,
  site_checks: [
    {
      site_id: "s1",
      site_url: SITE,
      platform: "duda",
      monitoring_state: "active",
      results: [
        {
          id: "c1",
          check_key: "broken_links",
          check_date: "2026-12-09",
          state: "warn",
          summary: "2 of 148 internal links return 404.",
          items_checked: 148,
          items_failed: 2,
          collector: "duda-daily-monitor",
          collection_status: "ok",
          observed_at: "2026-12-09T08:00:00Z",
        },
      ],
      not_tested: ["performance", "forms"],
    },
  ],
  check_types: CHECK_TYPES,
};

// Deliberately out of time order: the screen puts them in order whichever way the API sends them.
const REPORTS = {
  site_url: SITE,
  check_date: "2026-12-10",
  total: 3,
  reports: [
    { id: "rep-2", collector: "duda-daily-monitor", observed_at: "2026-12-10T15:00:00Z", received_at: "2026-12-10T15:00:05Z", applied: true, confirmed: true, collection_status: "ok", checks: { reachability: "fail", https_redirect: "fail" }, findings: [], entry_points: [] },
    { id: "rep-1", collector: "duda-daily-monitor", observed_at: "2026-12-10T12:31:00Z", received_at: "2026-12-10T12:31:05Z", applied: true, confirmed: false, collection_status: "ok", checks: { reachability: "pass", tls: "pass" }, findings: [], entry_points: [] },
    { id: "rep-3", collector: "duda-daily-monitor", observed_at: "2026-12-10T16:00:00Z", received_at: "2026-12-10T16:00:05Z", applied: false, confirmed: false, collection_status: "untrusted", collection_reason: "Network blocked", checks: {}, findings: [], entry_points: [] },
  ],
};

function routine(key: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id: `id-${key}`,
    client_id: null,
    routine_key: key,
    name,
    description: null,
    purpose: `What ${name} is for.`,
    module_key: "website",
    registry_status: "documented",
    state: "active",
    status_verified_at: null,
    execution_platform: "viktor",
    code_location: null,
    trigger_type: "schedule",
    routine_trigger_owner: "viktor",
    routine_schedule: null,
    schedule_cron: null,
    schedule_timezone: null,
    applies_to: "all_clients",
    uses_llm: false,
    data_sources: [],
    destination_tables: [],
    auth_requirements: null,
    estimated_cost_note: null,
    estimated_monthly_cost: null,
    cost_unit: "unknown",
    failure_behavior: null,
    dependencies: [],
    routine_run_status: "unknown",
    last_run_status: null,
    routine_last_run_at: null,
    routine_last_successful_run: null,
    last_run_note: null,
    source_of_record: null,
    notes: null,
    updated_at: VERSION,
    ...overrides,
  };
}

const ROUTINES = [
  routine("duda-daily-monitor", "Daily Client Site Check", {
    registry_status: "verified_active",
    status_verified_at: "2026-12-05T10:00:00Z",
    purpose: "Checks every client website each morning and reports what it finds to the Daily Health Log.",
    code_location: "viktor://routines/daily-client-site-check",
    schedule_cron: "30 7 * * *",
    schedule_timezone: "America/New_York",
    data_sources: ["Duda site list", "RDAP"],
    destination_tables: ["website_health_checks", "website_health_reports"],
    auth_requirements: "Its own agent key for the Fulfillment API.",
    estimated_monthly_cost: 6400,
    cost_unit: "viktor_credits",
    failure_behavior: "Retries each site once, then reports the run as partial.",
    dependencies: ["monitored_sites"],
    source_of_record: "Viktor inventory, 2026-12-07",
    last_run_status: "partial",
    routine_run_status: "failed",
    routine_last_run_at: "2026-12-09T12:41:30Z",
    routine_last_successful_run: "2026-12-08T12:40:00Z",
  }),
  routine("lighthouse-weekly-audit", "Lighthouse weekly audit", { execution_platform: "supabase_cron", routine_schedule: "Mondays, early morning" }),
  routine("website-health-daily", "Website health daily", { registry_status: "proposed", state: "proposed", execution_platform: "supabase_edge_function" }),
  routine("bing-technical-weekly", "Bing technical weekly", { registry_status: "paused", state: "paused", module_key: "seo" }),
  routine("auto-blogger", "Auto Blogger", { registry_status: "held", state: "held", module_key: "seo" }),
  routine("old-rank-check", "Old rank check", { registry_status: "retired", state: "retired", module_key: "seo" }),
  routine("client-form-watch", "Client form watch", { client_id: CLIENT, module_key: null, applies_to: "single_client" }),
];

const HISTORY = {
  routine: { ...ROUTINES[0], status_verified_by: "11111111-2222-4333-8444-555555555555" },
  runs: [
    { id: "u2", run_id: "csc:2026-12-09:run1", status: "partial", started_at: "2026-12-09T12:30:00Z", finished_at: "2026-12-09T12:41:30Z", collection_ok: true, items_processed: 42, items_failed: 1, items_skipped: 3, cost: 212, cost_unit: "viktor_credits", summary: "42 sites checked, 41 reported, 1 unmapped. 1 real outage.", evidence_url: null, reported_by_kind: "agent" },
    { id: "u1", run_id: "csc:2026-12-08:run1", status: "failed", started_at: null, finished_at: "2026-12-08T12:40:00Z", collection_ok: false, items_processed: 42, items_failed: 31, cost: 200, cost_unit: "viktor_credits", summary: "The monitoring network was blocked.", evidence_url: null, reported_by_kind: "agent" },
  ],
  totals: { runs_30_days: 12, succeeded_30_days: 9, failed_30_days: 1, partial_30_days: 2, cost_30_days: 2500, cost_unit: "viktor_credits" },
  last_run_at: "2026-12-09T12:41:30Z",
  last_successful_run_at: "2026-12-08T12:40:00Z",
};

/** The Health tab wired to the real hooks, as WebsiteManagement wires it. */
function HealthHarness({ rows = [] as HealthCheckRow[] }) {
  const health = useWebsiteHealth(CLIENT);
  const sites = useMonitoredSites(CLIENT);
  return (
    <HealthLogTab
      rows={rows}
      linked={LINKED}
      today={TODAY}
      monitoring={{ loading: health.isLoading || sites.isLoading, health: health.data, sites: sites.data }}
    />
  );
}

function RoutinesHarness({ rows = [] as RoutineRow[] }) {
  const registry = useRoutineRegistry(CLIENT);
  return <RoutinesTab routines={rows} registry={{ data: registry.data, isLoading: registry.isLoading }} />;
}

beforeEach(() => {
  api.role = "fmm";
  api.calls.length = 0;
  api.tables = {};
  api.toastSuccess.mockClear();
  api.handlers = {
    get_website_health: () => ok(HEALTH),
    list_monitored_sites: () => ok({ sites: SITES }),
    get_health_reports: () => ok(REPORTS),
    list_routines: () => ok({ routines: ROUTINES }),
    get_routine_history: () => ok(HISTORY),
  };
});

const healthReady = () => screen.findByRole("table", { name: /Daily health log/ });

/* ------------------------------------------------------------------ */
/* Daily Health Log                                                    */
/* ------------------------------------------------------------------ */

describe("Daily Health Log with monitoring details", () => {
  it("asks for the client's last 30 days through the Fulfillment API", async () => {
    show(<HealthHarness />);
    await healthReady();
    // The request uses the real clock, so the expected start is worked out the same way.
    expect(healthLogSince(TODAY)).toBe("2026-11-11");
    expect(calls("get_website_health")).toEqual([{ client_id: CLIENT, from: healthLogSince(todayISO()), limit: 200 }]);
    expect(calls("list_monitored_sites")).toEqual([{ client_id: CLIENT }]);
  });

  it("never shows a partly tested day as a pass", async () => {
    show(<HealthHarness />);
    const table = await healthReady();
    // Dec 9: four of eight passed and the older field says "pass".
    const overall = cell("2026-12-09", "overall");
    expect(overall).toHaveTextContent(/^Passing so far$/);
    const badge = overall.querySelector("[data-summary]") as HTMLElement;
    expect(badge).toHaveAttribute("data-summary", "partial_pass");
    expect(badge.className).not.toMatch(GREEN);
    expect(badge.className).toMatch(/border-dashed/);
    expect(badge.querySelector("svg")).not.toBeNull();
    expect(cell("2026-12-09", "tested")).toHaveTextContent("4 of 8 tested");
    // No overall cell of a partly tested or untested day carries the pass wording or the pass colour.
    for (const date of ["2026-12-09", "2026-12-08", "2026-12-07"]) {
      expect(cell(date, "overall")).not.toHaveTextContent(/All 8 passed|Verified|^Pass$/);
      expect((cell(date, "overall").querySelector("[data-summary]") as HTMLElement).className).not.toMatch(GREEN);
    }
    // Only the day with all eight tested and passed is green.
    const full = cell("2026-12-06", "overall").querySelector("[data-summary]") as HTMLElement;
    expect(full).toHaveAttribute("data-summary", "pass");
    expect(full).toHaveTextContent("All 8 passed");
    expect(full.className).toMatch(GREEN);
    expect(within(table).getAllByText("All 8 passed")).toHaveLength(1);
  });

  it("does not believe a server summary of pass on a day with untested checks", async () => {
    api.handlers.get_website_health = () => ok({ ...HEALTH, health_checks: [day("2026-12-10", { health_summary: "pass" })] });
    show(<HealthHarness />);
    await healthReady();
    expect(cell("2026-12-10", "overall")).toHaveTextContent(/^Passing so far$/);
    expect(screen.getByTestId("health-summary")).toHaveTextContent("4 of 8 checks tested");
    expect(screen.getByTestId("health-summary")).toHaveTextContent("Not every check was run, so this site is not fully verified.");
  });

  it("keeps not tested, an untrusted collection and nothing tested apart", async () => {
    show(<HealthHarness />);
    await healthReady();
    // A check that was not run: neutral, dashed, in words.
    const untested = cell("2026-12-09", "sitemap").querySelector("[data-result]") as HTMLElement;
    expect(untested).toHaveAttribute("data-result", "unknown");
    expect(cell("2026-12-09", "sitemap")).toHaveTextContent(/^Not tested$/);
    expect(untested.className).not.toMatch(GREEN);
    expect(untested.className).not.toMatch(RED);
    // A day where nothing was tested.
    const nothing = cell("2026-12-07", "overall").querySelector("[data-summary]") as HTMLElement;
    expect(nothing).toHaveAttribute("data-summary", "unknown");
    expect(nothing).toHaveTextContent("Not tested");
    expect(screen.queryByTestId("health-2026-12-07-notes")).not.toBeInTheDocument();
    // A day whose collection could not be trusted reads differently and has a different icon.
    const untrusted = cell("2026-12-08", "overall").querySelector("[data-summary]") as HTMLElement;
    expect(untrusted).toHaveAttribute("data-summary", "collection_failed");
    expect(untrusted).toHaveTextContent("Not trusted");
    expect(untrusted.querySelector("svg")?.getAttribute("class")).not.toBe(nothing.querySelector("svg")?.getAttribute("class"));
  });

  it("shows an untrusted collection as its own row state with the reason: not an outage, not an all-clear", async () => {
    show(<HealthHarness />);
    await healthReady();
    const notes = screen.getByTestId("health-2026-12-08-notes");
    expect(notes).toHaveTextContent(
      "Monitoring could not be trusted: 31 of 42 sites had both https routes unreachable; neutral controls failed too. This is not an outage and not an all-clear.",
    );
    const badge = cell("2026-12-08", "overall").querySelector("[data-summary]") as HTMLElement;
    expect(badge.className).not.toMatch(RED);
    expect(badge.className).not.toMatch(GREEN);
    const row = screen.getByRole("row", { name: /Dec 8, 2026/ });
    expect(row).not.toHaveTextContent(/Fail|Pass/);
  });

  it("shows a same-day failure and recovery on the row", async () => {
    show(<HealthHarness />);
    await healthReady();
    expect(screen.getByTestId("health-2026-12-09-notes")).toHaveTextContent(/^Failed \d\d:\d\d, recovered \d\d:\d\d$/);
    expect(screen.getByTestId("health-2026-12-10-notes")).toHaveTextContent(/^Failed \d\d:\d\d, not recovered$/);
    expect(screen.queryByTestId("health-2026-12-06-notes")).not.toBeInTheDocument();
  });

  it("opens a day with its entry points and flags, findings with their kind, and the reports in time order", async () => {
    show(<HealthHarness />);
    await healthReady();
    fireEvent.click(screen.getByRole("button", { name: "Dec 10, 2026" }));
    const detail = screen.getByRole("complementary", { name: "Health check details" });
    expect(within(detail).getByRole("heading", { name: `Dec 10, 2026: ${SITE}` })).toHaveFocus();
    expect(detail).toHaveTextContent("4 of 8 checks tested");
    expect(detail).toHaveTextContent("Independently confirmed");
    expect(detail).toHaveTextContent("duda-daily-monitor");

    const points = within(within(detail).getByRole("region", { name: "Entry points (4)" })).getAllByRole("row").slice(1);
    expect(points).toHaveLength(4);
    expect(points[0]).toHaveTextContent("HTTPS, bare domain");
    expect(points[0]).toHaveTextContent("https://example-client.invalid/");
    expect(points[0]).toHaveTextContent("Fail (HTTP 200)");
    expect(points[0]).toHaveTextContent("https://parked.registrar-pages.invalid/lander");
    expect(points[0]).toHaveTextContent("Off-domain");
    expect(points[1]).toHaveTextContent("Downgraded to HTTP");
    expect(points[1]).not.toHaveTextContent("Off-domain");
    expect(points[2]).toHaveTextContent("Skipped");
    expect(points[3]).toHaveTextContent("Not tested");
    expect(points[3]).toHaveTextContent("None");

    const findings = within(detail).getByRole("region", { name: "Findings (1)" });
    expect(findings).toHaveTextContent("Site loads");
    expect(findings).toHaveTextContent("Ended on another site");
    expect(findings).toHaveTextContent("which is not this site");

    const history = await within(detail).findByRole("region", { name: "Reports received (3)" });
    expect(await sent("get_health_reports")).toEqual({ client_id: CLIENT, site_url: SITE, check_date: "2026-12-10" });
    const reports = within(history).getAllByTestId("health-report");
    expect(reports.map((r) => (r.querySelector("[data-summary]") as HTMLElement).getAttribute("data-summary"))).toEqual([
      "partial_pass",
      "fail",
      "collection_failed",
    ]);
    expect(reports[0]).toHaveTextContent("2 of 8 tested");
    expect(reports[0]).toHaveTextContent("Not independently confirmed");
    expect(reports[1]).toHaveTextContent("Independently confirmed");
    expect(reports[2]).toHaveTextContent("Not applied");
    expect(reports[2]).toHaveTextContent("Network blocked");
  });

  it("lists the other checks with not tested for anything without a result, and the catalogue", async () => {
    show(<HealthHarness />);
    await healthReady();
    const other = screen.getByRole("region", { name: "Other checks" });
    const links = within(other).getByTestId("other-check-broken_links");
    expect(links).toHaveTextContent("Warning");
    expect(links).toHaveTextContent("2 of 148 internal links return 404.");
    for (const key of ["performance", "forms"]) {
      const row = within(other).getByTestId(`other-check-${key}`);
      expect(row.querySelector("[data-result]")).toHaveAttribute("data-result", "unknown");
      expect(row).toHaveTextContent("Not tested");
      expect(row).not.toHaveTextContent("Pass");
    }
    // The daily checks are not repeated here.
    expect(within(other).queryByTestId("other-check-reachability")).not.toBeInTheDocument();

    const catalogue = screen.getByRole("region", { name: "Check catalogue" });
    const headers = within(catalogue).getAllByRole("columnheader").map((th) => th.textContent);
    expect(headers).toEqual(["Check", "How often", "Method", "Cost", "Status"]);
    expect(within(catalogue).getByTestId("check-type-reachability")).toHaveTextContent("Collected");
    expect(within(catalogue).getByTestId("check-type-performance")).toHaveTextContent("Available, not connected");
    const forms = within(catalogue).getByTestId("check-type-forms");
    expect(forms).toHaveTextContent("Planned");
    expect(forms).toHaveTextContent("Weekly, and after publish");
    expect(forms).toHaveTextContent("Headless browser");
    expect(forms).toHaveTextContent("Medium");
  });

  it("falls back to the basic log when the API gives no answer, and still never shows a partial day as a pass", async () => {
    api.handlers.get_website_health = () => refused("UPSTREAM_UNAVAILABLE", "The data store could not be reached.");
    api.handlers.list_monitored_sites = () => refused("UPSTREAM_UNAVAILABLE", "The data store could not be reached.");
    const older = {
      ...day("2026-12-10"),
      client_id: CLIENT,
      health_summary: undefined,
      coverage_label: undefined,
      entry_points: undefined,
    } as unknown as HealthCheckRow;
    show(<HealthHarness rows={[older]} />);
    expect(await screen.findByRole("status")).toHaveTextContent("this is the basic log");
    expect(screen.getByRole("table", { name: /Daily health log/ })).toBeInTheDocument();
    expect(cell("2026-12-10", "overall")).toHaveTextContent(/^Passing so far$/);
    expect(screen.queryByRole("region", { name: "Other checks" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Monitored websites" })).toHaveTextContent("could not be loaded");
    // The day still opens, without the parts that need the API.
    fireEvent.click(screen.getByRole("button", { name: "Dec 10, 2026" }));
    const detail = screen.getByRole("complementary", { name: "Health check details" });
    expect(within(detail).queryByRole("region", { name: /Reports received/ })).not.toBeInTheDocument();
    expect(within(detail).queryByRole("region", { name: /Entry points/ })).not.toBeInTheDocument();
    expect(calls("get_health_reports")).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* Monitored websites                                                  */
/* ------------------------------------------------------------------ */

describe("Monitored websites", () => {
  const section = () => screen.getByRole("region", { name: "Monitored websites" });

  it("lists each site with its platform, hosts and state, and says a site must be recorded first", async () => {
    show(<HealthHarness />);
    await healthReady();
    expect(section()).toHaveTextContent(
      "A website must be recorded here, and be active, before any monitor can report on it.",
    );
    expect(section()).toHaveTextContent("Recording a site does not start any monitoring.");
    const active = within(section()).getByTestId("monitored-site-s1");
    expect(active).toHaveTextContent(SITE);
    expect(active).toHaveTextContent("Duda");
    expect(active).toHaveTextContent("a1b2c3d4");
    expect(active).toHaveTextContent("example-client.net");
    expect(active).toHaveTextContent("Active");
    expect(active).toHaveTextContent("Accepts health reports.");
    const proposed = within(section()).getByTestId("monitored-site-s2");
    expect(proposed).toHaveTextContent("Shopify");
    expect(proposed).toHaveTextContent("Proposed");
    expect(proposed).toHaveTextContent("Reports are refused until a person makes it active.");
    expect(proposed.querySelector("[data-monitoring-state]")).toHaveAttribute("data-monitoring-state", "proposed");
  });

  it("offers no way to add or edit a site to someone without edit rights", async () => {
    show(<HealthHarness />, false);
    await healthReady();
    expect(within(section()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("records a new website through save_monitored_site and says nothing was started", async () => {
    api.handlers.save_monitored_site = () => ok({ site: {}, created: true });
    show(<HealthHarness />);
    await healthReady();
    fireEvent.click(within(section()).getByRole("button", { name: "Add website" }));
    const dialog = screen.getByRole("dialog", { name: "Add monitored website" });
    expect(dialog).toHaveTextContent("Saving it does not start, stop or schedule any monitoring");
    type("Canonical address", "https://www.second-site.invalid/");
    type("Platform", "wordpress");
    type("Alternate hosts", "second-site.net\nsecond-site.org");
    press("Add website");
    expect(await sent("save_monitored_site")).toEqual({
      client_id: CLIENT,
      site_url: "https://www.second-site.invalid/",
      platform: "wordpress",
      monitoring_state: "proposed",
      alternate_hosts: ["second-site.net", "second-site.org"],
    });
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Website recorded. No monitoring was started."));
    // The lists are read again after the save.
    await waitFor(() => expect(calls("list_monitored_sites").length).toBeGreaterThan(1));
  });

  it("refuses an address with a page path before anything is sent", async () => {
    show(<HealthHarness />);
    await healthReady();
    fireEvent.click(within(section()).getByRole("button", { name: "Add website" }));
    type("Canonical address", "https://www.second-site.invalid/contact");
    press("Add website");
    expect(await screen.findByText(/Enter the site's main address only/)).toBeInTheDocument();
    expect(calls("save_monitored_site")).toHaveLength(0);
  });

  it("edits a site with only what changed and shows the server's own words when it refuses", async () => {
    const CONFLICT =
      "Another monitored site of this client already uses one of these hosts. One website is one monitored site: use its canonical address and list the others as alternate hosts.";
    api.handlers.save_monitored_site = () => refused("CONFLICT", CONFLICT);
    show(<HealthHarness />);
    await healthReady();
    fireEvent.click(within(section()).getByRole("button", { name: "Edit https://shop.example-client.invalid/" }));
    screen.getByRole("dialog", { name: "Edit monitored website" });
    type("Monitoring state", "active");
    type("Alternate hosts", "www.example-client.invalid");
    press("Save changes");
    expect(await sent("save_monitored_site")).toEqual({
      client_id: CLIENT,
      site_id: "s2",
      monitoring_state: "active",
      alternate_hosts: ["www.example-client.invalid"],
      expected_updated_at: VERSION,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(CONFLICT);
    // The form stays open with the refusal; nothing is reported as saved.
    expect(screen.getByRole("dialog", { name: "Edit monitored website" })).toBeInTheDocument();
    expect(api.toastSuccess).not.toHaveBeenCalled();
  });

  it("shows a mapping refusal in the server's words", async () => {
    const MAPPING = "This site is not mapped to this client as a monitored site. A person must record it (save_monitored_site) before reports for it are accepted. Nothing was recorded.";
    api.handlers.save_monitored_site = () => refused("MAPPING_MISSING", MAPPING);
    show(<HealthHarness />);
    await healthReady();
    fireEvent.click(within(section()).getByRole("button", { name: `Edit ${SITE}` }));
    type("Notes", "Checked against the Duda account.");
    press("Save changes");
    expect(await screen.findByRole("alert")).toHaveTextContent(MAPPING);
  });
});

/* ------------------------------------------------------------------ */
/* Routines: the registry view of the Website module                   */
/* ------------------------------------------------------------------ */

describe("Routines registry", () => {
  const table = () => screen.findByRole("table", { name: /Routines/ });
  const names = async () => within(await table()).getAllByRole("rowheader").map((th) => th.textContent);

  it("shows the Website module's routines and this client's own, with the fixed note", async () => {
    show(<RoutinesHarness />);
    expect(await names()).toEqual(["Client form watch", "Daily Client Site Check", "Lighthouse weekly audit", "Website health daily"]);
    expect(calls("list_routines")).toEqual([{ client_id: CLIENT }]);
    expect(
      screen.getByText("This is an inventory. Recording or editing a routine here does not start, stop or schedule anything."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("gives each row its purpose, module, platform, readable schedule, runs and cost", async () => {
    show(<RoutinesHarness />);
    const row = within(await table()).getByRole("row", { name: /Daily Client Site Check/ });
    expect(row).toHaveTextContent("Checks every client website each morning");
    expect(row).toHaveTextContent("Website Management");
    expect(row).toHaveTextContent("Viktor");
    expect(row).toHaveTextContent("Daily 7:30 AM America/New_York");
    expect(row).toHaveTextContent("Verified active");
    expect(row).toHaveTextContent("Partly succeeded");
    expect(row).toHaveTextContent("Dec 9, 2026");
    expect(row).toHaveTextContent("Dec 8, 2026");
    expect(row).toHaveTextContent("6,400 Viktor credits a month");
    // The schedule falls back to the written text when there is no cron line.
    const weekly = within(await table()).getByRole("row", { name: /Lighthouse weekly audit/ });
    expect(weekly).toHaveTextContent("Mondays, early morning");
    expect(weekly).toHaveTextContent("Supabase schedule");
    expect(weekly).toHaveTextContent("No run reported");
    expect(weekly).toHaveTextContent("Not estimated");
    expect(within(await table()).getByRole("row", { name: /Client form watch/ })).toHaveTextContent("Cross-module");
  });

  it("words each registry status differently, each with its own icon, and only verified active is green", async () => {
    api.handlers.list_routines = () => ok({ routines: ROUTINES.map((r) => ({ ...r, module_key: "website" })) });
    show(<RoutinesHarness />);
    const rows = within(await table()).getAllByRole("row").slice(1);
    const badges = rows.map((row) => row.querySelector("[data-registry-status]") as HTMLElement);
    const byStatus = new Map(badges.map((b) => [b.getAttribute("data-registry-status"), b]));
    expect([...byStatus.keys()].sort()).toEqual(["documented", "held", "paused", "proposed", "retired", "verified_active"]);
    const words = [...byStatus.values()].map((b) => b.textContent);
    expect(words.sort()).toEqual(["Documented", "Held", "Paused", "Proposed", "Retired", "Verified active"]);
    const icons = [...byStatus.values()].map((b) => b.querySelector("svg")?.getAttribute("class"));
    expect(new Set(icons).size).toBe(6);
    for (const [status, badge] of byStatus) {
      const pill = badge.firstElementChild as HTMLElement;
      if (status === "verified_active") expect(pill.className).toMatch(GREEN);
      else expect(pill.className).not.toMatch(GREEN);
    }
    // A documented routine whose source says it runs is still only "Documented".
    expect(byStatus.get("documented")).not.toHaveTextContent(/active|verified/i);
  });

  it("filters by status, platform and module", async () => {
    show(<RoutinesHarness />);
    await table();
    filterBy("Filter by status", "Proposed");
    expect(await names()).toEqual(["Website health daily"]);
    press("Clear filters");
    filterBy("Filter by platform", "Supabase schedule");
    expect(await names()).toEqual(["Lighthouse weekly audit"]);
    press("Clear filters");
    filterBy("Filter by module", "Cross-module");
    expect(await names()).toEqual(["Client form watch"]);
    press("Clear filters");
    filterBy("Filter by status", "Retired");
    expect(within(await table()).getByText("Nothing matches the current search and filters.")).toBeInTheDocument();
  });

  it("opens an entry with every documented field and its run history", async () => {
    show(<RoutinesHarness />);
    fireEvent.click(within(await table()).getByRole("button", { name: "Daily Client Site Check" }));
    const detail = screen.getByRole("complementary", { name: "Routine details" });
    for (const text of [
      "duda-daily-monitor",
      "Checks every client website each morning",
      "Website Management",
      "Viktor",
      "viktor://routines/daily-client-site-check",
      "On a schedule",
      "Daily 7:30 AM America/New_York",
      "30 7 * * *",
      "All clients",
      "Duda site list",
      "RDAP",
      "website_health_reports",
      "Its own agent key for the Fulfillment API.",
      "6,400 Viktor credits a month",
      "Retries each site once, then reports the run as partial.",
      "monitored_sites",
      "Verified active",
      "An admin confirmed it is running as described.",
      "Viktor inventory, 2026-12-07",
      "Dec 5, 2026",
    ]) {
      expect(detail).toHaveTextContent(text);
    }
    for (const title of ["Name and purpose", "Where and when it runs", "Clients and data", "Access, cost and failure", "Activation status"]) {
      expect(within(detail).getByRole("region", { name: title })).toBeInTheDocument();
    }

    const history = await within(detail).findByRole("region", { name: "Run history (2)" });
    expect(await sent("get_routine_history")).toEqual({ routine_key: "duda-daily-monitor", limit: 50 });
    expect(history).toHaveTextContent("Runs, last 30 days12");
    expect(history).toHaveTextContent("Succeeded9");
    expect(history).toHaveTextContent("Partly succeeded2");
    expect(history).toHaveTextContent("Failed1");
    expect(history).toHaveTextContent("2,500 Viktor credits");
    const runs = within(history).getAllByTestId("routine-run");
    expect(runs).toHaveLength(2);
    expect(runs[0]).toHaveTextContent("Partly succeeded");
    expect(runs[0]).toHaveTextContent("The routine itself: collected and delivered.");
    expect(runs[0]).toHaveTextContent("Items processed: 42. Items failed: 1. Items out of scope (not failures): 3. Cost: 212 Viktor credits.");
    expect(runs[1]).toHaveTextContent("Items processed: 42. Items failed: 31. Cost: 200 Viktor credits.");
    expect(runs[0]).toHaveTextContent("42 sites checked, 41 reported, 1 unmapped. 1 real outage.");
    expect(runs[1]).toHaveTextContent("Failed");
    expect(runs[1]).toHaveTextContent("The routine itself: collection could not be trusted.");
    expect(detail).toHaveTextContent("Recorded as person id 11111111.");
  });

  it("asks for the history of a client's own routine with that client", async () => {
    show(<RoutinesHarness />);
    fireEvent.click(within(await table()).getByRole("button", { name: "Client form watch" }));
    expect(await sent("get_routine_history")).toEqual({ routine_key: "client-form-watch", client_id: CLIENT, limit: 50 });
    expect(screen.getByRole("complementary", { name: "Routine details" })).toHaveTextContent("Registered for this client only.");
  });

  it("has no control that starts, stops or schedules a routine", async () => {
    show(<RoutinesHarness />);
    fireEvent.click(within(await table()).getByRole("button", { name: "Website health daily" }));
    await screen.findByRole("region", { name: /Run history/ });
    const labels = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "");
    expect(labels).toContain("Add registry entry");
    expect(labels).toContain("Edit registry entry");
    for (const label of labels) expect(label).not.toMatch(/activate|start|stop|run now|enable|disable|resume|pause|approve|trigger/i);
  });

  it("offers nothing to add or edit to someone without edit rights", async () => {
    show(<RoutinesHarness />, false);
    fireEvent.click(within(await table()).getByRole("button", { name: "Website health daily" }));
    expect(screen.queryByRole("button", { name: "Add registry entry" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit registry entry" })).not.toBeInTheDocument();
  });

  it("offers verified active to an admin only", async () => {
    const statusOptions = () =>
      within(screen.getByLabelText("Registry status")).getAllByRole("option").map((o) => o.textContent);
    const { unmount } = show(<RoutinesHarness />);
    await table();
    press("Add registry entry");
    expect(statusOptions()).toEqual(["Documented", "Proposed", "Paused", "Held", "Retired"]);
    unmount();

    api.role = "admin";
    show(<RoutinesHarness />);
    await table();
    press("Add registry entry");
    expect(statusOptions()).toEqual(["Documented", "Verified active", "Proposed", "Paused", "Held", "Retired"]);
  });

  it("does not offer the status of a verified active entry to someone who is not an admin", async () => {
    api.handlers.save_routine = () => ok({ routine: {}, created: false });
    show(<RoutinesHarness />);
    fireEvent.click(within(await table()).getByRole("button", { name: "Daily Client Site Check" }));
    press("Edit registry entry");
    const dialog = screen.getByRole("dialog", { name: "Edit registry entry" });
    expect(within(dialog).queryByLabelText("Registry status")).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent("Only an admin can change its status");
    type("Source of record", "Viktor inventory, 2026-12-10");
    press("Save changes");
    expect(await sent("save_routine")).toEqual({
      routine_key: "duda-daily-monitor",
      source_of_record: "Viktor inventory, 2026-12-10",
      expected_updated_at: VERSION,
    });
  });

  it("records a new shared entry as proposed by default, without attaching the client, and says nothing was started", async () => {
    api.handlers.save_routine = () => ok({ routine: {}, created: true });
    show(<RoutinesHarness />);
    await table();
    press("Add registry entry");
    const dialog = screen.getByRole("dialog", { name: "Add registry entry" });
    expect(dialog).toHaveTextContent("Recording or editing a routine here does not start, stop or schedule anything.");
    type("Routine key", "sitemap-weekly");
    type("Name", "Sitemap weekly check");
    type("Schedule as a cron line", "0 6 * * 1");
    type("Time zone", "America/New_York");
    type("Data sources", "sitemap.xml\nwebsite_pages");
    type("Estimated monthly cost", "12.50");
    type("Cost unit", "usd");
    press("Add entry");
    const input = await sent("save_routine");
    expect(input).toEqual({
      routine_key: "sitemap-weekly",
      name: "Sitemap weekly check",
      module_key: "website",
      execution_platform: "unknown",
      schedule_cron: "0 6 * * 1",
      schedule_timezone: "America/New_York",
      applies_to: "unknown",
      cost_unit: "usd",
      registry_status: "proposed",
      data_sources: ["sitemap.xml", "website_pages"],
      estimated_monthly_cost: 12.5,
    });
    // A shared entry: the client the screen is open on is not attached to it.
    expect(input.client_id).toBeUndefined();
    await waitFor(() =>
      expect(api.toastSuccess).toHaveBeenCalledWith("Registry entry saved. Nothing was started, stopped or scheduled."),
    );
  });

  it("checks the routine key before anything is sent, and shows the server's refusal when it comes", async () => {
    api.handlers.save_routine = () => refused("FORBIDDEN", "Only an admin can mark a routine verified active.");
    show(<RoutinesHarness />);
    await table();
    press("Add registry entry");
    type("Routine key", "Not A Key");
    type("Name", "Something");
    press("Add entry");
    expect(await screen.findByText(/Use 3 to 80 lower-case letters/)).toBeInTheDocument();
    expect(calls("save_routine")).toHaveLength(0);
    type("Routine key", "something-weekly");
    press("Add entry");
    expect(await screen.findByRole("alert")).toHaveTextContent("Only an admin can mark a routine verified active.");
  });

  it("falls back to the older register when the API gives no answer", async () => {
    api.handlers.list_routines = () => refused("UPSTREAM_UNAVAILABLE", "The data store could not be reached.");
    api.tables.automation_routines = [
      { id: "r1", client_id: null, routine_key: "website-health-daily", name: "Website health daily", module_key: "website", state: "active", routine_schedule: "Daily", routine_run_status: "unknown" },
    ];
    show(<RoutinesHarness />);
    const row = within(await table()).getByRole("row", { name: /Website health daily/ });
    expect(screen.getByRole("status")).toHaveTextContent("this is the older register");
    expect(row).toHaveTextContent("Not classified (listed as active)");
    expect(row).not.toHaveTextContent("Verified");
    expect((row.querySelector("[data-registry-status]")?.firstElementChild as HTMLElement).className).not.toMatch(GREEN);
    expect(screen.queryByRole("button", { name: "Add registry entry" })).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Website health daily" }));
    expect(screen.getByRole("complementary", { name: "Routine details" })).toHaveTextContent(
      "Run history is not available from the older register.",
    );
    expect(calls("get_routine_history")).toHaveLength(0);
  });
});
