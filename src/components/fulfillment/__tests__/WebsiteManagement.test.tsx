import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

// These tests cover what a viewer without edit rights sees; the edit controls have their own tests (RecordEdits.test.tsx).
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: null }) }));
// The Fulfillment API gives no answer in these tests, so every tab is the view built from the direct reads.
vi.mock("@/hooks/useWebsiteManagement", () => {
  const noAnswer = () => ({ data: undefined, isLoading: false, isError: true });
  return {
    useWebsiteManagement: vi.fn(),
    useWebsiteHealth: noAnswer,
    useMonitoredSites: noAnswer,
    useRoutineRegistry: noAnswer,
    useHealthReports: noAnswer,
    useRoutineHistory: noAnswer,
  };
});
vi.mock("@/hooks/useLinkedTasks", () => ({ useLinkedTasks: vi.fn() }));

import { useLinkedTasks, type LinkedTask } from "@/hooks/useLinkedTasks";
import { useWebsiteManagement } from "@/hooks/useWebsiteManagement";
import type {
  DomainRow,
  HealthCheckRow,
  RoutineRow,
  WebsiteManagementRaw,
  WebsitePageRow,
} from "@/lib/fulfillment/website";
import { DomainsToolsTab } from "../website/DomainsToolsTab";
import { HealthLogTab } from "../website/HealthLogTab";
import { HEALTH_CHECKS, HEALTH_CHECK_LABELS } from "@/lib/fulfillment/website";
import { WebsiteManagement } from "../website/WebsiteManagement";

const TODAY = "2026-12-10";

function page(id: string, path: string, overrides: Partial<WebsitePageRow> = {}): WebsitePageRow {
  return {
    id,
    client_id: "c1",
    url: `https://example.invalid${path}`,
    page_path: path,
    canonical_url: null,
    page_title: null,
    h1: null,
    meta_description: null,
    page_type: "service",
    content_status: "published",
    content_topic: null,
    index_status: "indexed",
    is_indexable: true,
    http_status: 200,
    word_count: 900,
    last_crawled_at: null,
    published_on: null,
    classification_status: null,
    discovery_method: null,
    data_source: "test",
    source_url: null,
    provider_result_id: null,
    first_discovered_on: "2026-11-01",
    last_verified_at: null,
    verification_status: "verified",
    verified_by: null,
    record_key: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

function health(date: string, overrides: Partial<HealthCheckRow> = {}): HealthCheckRow {
  return {
    id: `h-${date}`,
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
    tls_expires_on: "2026-12-19",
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

const domain = (id: string, name: string, overrides: Partial<DomainRow> = {}): DomainRow =>
  ({
    id,
    client_id: "c1",
    domain: name,
    is_primary: false,
    domain_registrar: null,
    dns_provider: null,
    hosting_provider: null,
    domain_nameservers: null,
    domain_auto_renewal: "unknown",
    expiry_date: null,
    data_source: "test",
    source_url: null,
    first_discovered_on: null,
    last_verified_at: null,
    verification_status: "needs_review",
    record_key: null,
    created_by: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  }) as DomainRow;

const routine = (id: string, name: string, state: string): RoutineRow =>
  ({
    id,
    client_id: null,
    routine_key: id,
    name,
    description: "Checks each site.",
    module_key: "website",
    routine_trigger_owner: "supabase_cron",
    routine_schedule: "Daily",
    state,
    uses_llm: false,
    reads_from: null,
    writes_to: null,
    routine_run_status: "unknown",
    routine_last_run_at: null,
    routine_last_successful_run: null,
    last_run_note: null,
    activation_approved_by: null,
    activation_approved_at: null,
    notes: "Proposed only.",
    last_verified_at: null,
    verification_status: "needs_review",
    record_key: null,
    created_by: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  }) as RoutineRow;

const HEALTH: HealthCheckRow[] = [
  health("2026-12-10", {
    overall_status: "warn",
    tls: "warn",
    sitemap: "warn",
    https_redirect: "pass",
    checks_tested: 5,
    findings: [
      { check: "sitemap", result: "warn", detail: "No sitemap was found." },
      { check: "tls", result: "warn", detail: "The certificate expires on 2026-12-19." },
    ],
  }),
  health("2026-12-09", { reachability: "fail", overall_status: "fail", http_status: 503 }),
  health("2026-12-08"),
  health("2026-12-07", { reachability: "unknown", tls: "unknown", domain_expiry: "unknown", overall_status: "unknown", checks_tested: 0 }),
];

const DATA: WebsiteManagementRaw = {
  pages: [page("p1", "/roof-replacement", { page_title: "Roof Replacement" }), page("p2", "/financing", { page_type: null, word_count: null })],
  pageServices: [{ page_id: "p1", ref_id: "s1", relation_state: "verified" }],
  pageServiceAreas: [{ page_id: "p1", ref_id: "a1", relation_state: "proposed" }],
  services: [{ id: "s1", name: "Roofing" }],
  serviceAreas: [{ id: "a1", name: "Manchester, NH" }],
  healthChecks: HEALTH,
  domains: [
    domain("d1", "example.invalid", { is_primary: true, expiry_date: "2027-01-02", domain_auto_renewal: "on", verification_status: "verified" }),
    domain("d2", "example-later.invalid", { expiry_date: "2028-01-02" }),
  ],
  tools: [
    {
      id: "t1",
      name: "Duda",
      category: "website",
      url: "https://duda.invalid",
      owner: "Spearlance",
      tool_account_id: "zz-site-0001",
      tool_access_status: "active",
      website_execution_platform: "duda",
      last_verified_at: null,
    },
  ],
  routines: [routine("r1", "Daily website health collection", "proposed"), routine("r2", "Lighthouse weekly audit", "active")],
  contacts: [],
  pageKeywords: [],
  pageIssues: [],
};

const TASK: LinkedTask = {
  id: "t1",
  title: "Add a sitemap",
  work_state: "open",
  source_type: "website_health_check",
  source_id: "h-2026-12-10",
  created_at: "2026-12-10T10:00:00Z",
};

const LINKED = {
  tasksFor: (type: string, id: string) => (type === TASK.source_type && id === TASK.source_id ? [TASK] : []),
  isLoading: false,
  isError: false,
};

function setup(state: Partial<ReturnType<typeof useWebsiteManagement>>) {
  vi.mocked(useWebsiteManagement).mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    ...state,
  } as unknown as ReturnType<typeof useWebsiteManagement>);
  vi.mocked(useLinkedTasks).mockReturnValue(LINKED);
  return render(<WebsiteManagement clientId="c1" />);
}

function openTab(name: string | RegExp) {
  const tab = screen.getByRole("tab", { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

const cell = (date: string, check: string) => screen.getByTestId(`health-${date}-${check}`);
const GREEN = /emerald/;

describe("WebsiteManagement", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a loading state", () => {
    setup({ isLoading: true });
    expect(screen.getByText("Loading website management")).toBeInTheDocument();
  });

  it("shows an error state without inventing data", () => {
    setup({ isError: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Website management could not be loaded.");
  });

  it("has the four sections", () => {
    setup({ data: DATA });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Pages",
      "Daily Health Log",
      "Domains & tools",
      "Routines",
    ]);
  });

  it("lists the page inventory and opens a page with its linked services and areas", () => {
    setup({ data: DATA });
    const table = screen.getByRole("table", { name: /Pages/ });
    expect(within(table).getAllByRole("rowheader")).toHaveLength(2);
    const unclassified = within(table).getByRole("row", { name: /\/financing/ });
    expect(unclassified).toHaveTextContent("Not classified");
    expect(unclassified).toHaveTextContent("Not counted");

    fireEvent.click(within(table).getByRole("button", { name: "https://example.invalid/roof-replacement" }));
    const detail = screen.getByRole("complementary", { name: "Page details" });
    expect(within(detail).getByRole("heading", { name: "Roof Replacement" })).toHaveFocus();
    expect(within(detail).getByRole("region", { name: "Services (1)" })).toHaveTextContent("RoofingVerified");
    expect(within(detail).getByRole("region", { name: "Service areas (1)" })).toHaveTextContent("Manchester, NHProposed");
    expect(within(detail).getByRole("region", { name: "Linked tasks (0)" })).toBeInTheDocument();
    // The SEO Workbook is not active here, so its sections are simply absent.
    expect(within(detail).queryByRole("region", { name: /Keywords aimed at this page/ })).not.toBeInTheDocument();
    expect(within(detail).queryByRole("region", { name: /Open technical issues/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows keywords and open issues for a page when the SEO Workbook data is available", () => {
    setup({
      data: {
        ...DATA,
        pageKeywords: [{ page_id: "p1", keyword_id: "k1", keyword: "roof replacement nh", device: "mobile", relation_state: "verified" }],
        pageIssues: [{ page_id: "p1", issue_id: "i1", issue_type: "multiple_h1", seo_severity: "high", issue_state: "regressed" }],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "https://example.invalid/roof-replacement" }));
    const detail = screen.getByRole("complementary", { name: "Page details" });
    expect(within(detail).getByRole("region", { name: "Keywords aimed at this page (1)" })).toHaveTextContent("roof replacement nh");
    const issues = within(detail).getByRole("region", { name: "Open technical issues (1)" });
    expect(issues).toHaveTextContent("Multiple h1");
    expect(issues).toHaveTextContent("Came back");
  });

  it("falls back to the older routines register, with the plain warning and nothing that starts a routine", () => {
    setup({ data: DATA });
    openTab("Routines");
    const panel = screen.getByRole("tabpanel", { name: "Routines" });
    expect(
      within(panel).getByText("This is an inventory. Recording or editing a routine here does not start, stop or schedule anything."),
    ).toBeInTheDocument();
    // The registry gave no answer, so this is the older register and it says so.
    expect(within(panel).getByRole("status")).toHaveTextContent("this is the older register");
    const table = screen.getByRole("table", { name: /Routines/ });
    const proposed = within(table).getByRole("row", { name: /Daily website health collection/ });
    expect(proposed).toHaveTextContent("Not classified (listed as proposed)");
    expect(proposed).toHaveTextContent("Daily");
    expect(proposed).toHaveTextContent("No run reported");
    // An entry the older register lists as active is not shown as verified.
    const active = within(table).getByRole("row", { name: /Lighthouse weekly audit/ });
    expect(active).toHaveTextContent("Not classified (listed as active)");
    expect(active).not.toHaveTextContent("Verified");
    // Nothing can be added, edited, started or stopped: the buttons only export, sort and open a row's details.
    const labels = within(panel).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "");
    expect(labels).toEqual([
      "Export routines as CSV",
      "Routine",
      "Module",
      "Platform",
      "Schedule",
      "Status",
      "Last run",
      "Last successful run",
      "Estimated monthly cost",
      "Daily website health collection",
      "Lighthouse weekly audit",
    ]);
    for (const label of labels) expect(label).not.toMatch(/activate|start|run now|enable|resume|approve|schedule it/i);

    fireEvent.click(within(table).getByRole("button", { name: "Daily website health collection" }));
    const detail = screen.getByRole("complementary", { name: "Routine details" });
    expect(detail).toHaveTextContent("Run history is not available from the older register.");
    expect(within(detail).queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
  });

  it("says the health log is the basic one when monitoring details did not load", () => {
    setup({ data: DATA });
    openTab("Daily Health Log");
    const panel = screen.getByRole("tabpanel", { name: "Daily Health Log" });
    expect(within(panel).getByRole("status")).toHaveTextContent("this is the basic log");
    expect(within(panel).getByRole("table", { name: /Daily health log/ })).toBeInTheDocument();
    expect(within(panel).getByRole("region", { name: "Monitored websites" })).toHaveTextContent(
      "The list of monitored websites could not be loaded.",
    );
    expect(within(panel).queryByRole("region", { name: "Other checks" })).not.toBeInTheDocument();
  });
});

describe("HealthLogTab", () => {
  const show = (rows = HEALTH) => render(<HealthLogTab rows={rows} linked={LINKED} today={TODAY} />);

  it("shows one row per day, newest first, with the eight checks and the overall result", () => {
    show();
    const table = screen.getByRole("table", { name: /Daily health log/ });
    // Short headings are shown; the full name is what a screen reader hears and what shows on hover.
    const FULL = [
      "Day",
      "Overall",
      "Site loads",
      "Security certificate",
      "Domain renewal",
      "Secure redirect",
      "Robots file",
      "Sitemap",
      "Homepage content",
      "Can be indexed",
      "Tested",
      "Response time",
      "Response code",
    ];
    const SHOWN = ["Day", "Overall", "Loads", "Cert", "Domain", "HTTPS", "Robots", "Sitemap", "Home", "Index", "Tested", "Time", "Code"];
    const headers = within(table).getAllByRole("columnheader");
    expect(headers).toHaveLength(FULL.length);
    headers.forEach((th, index) => {
      expect(th).toHaveAccessibleName(FULL[index]);
      const shown = th.querySelector('[aria-hidden="true"]')?.textContent ?? th.textContent;
      expect(shown).toBe(SHOWN[index]);
      if (shown !== FULL[index]) expect(th).toHaveAttribute("title", FULL[index]);
    });
    expect(within(table).getAllByRole("rowheader").map((th) => th.textContent)).toEqual([
      "Dec 10, 2026",
      "Dec 9, 2026",
      "Dec 8, 2026",
      "Dec 7, 2026",
    ]);
  });

  it("never shows a check that was not run as a pass", () => {
    show();
    const untested = cell("2026-12-08", "robots_txt");
    expect(untested).toHaveTextContent("Not tested");
    expect(untested).not.toHaveTextContent("Pass");
    const badge = within(untested).getByText("Not tested").closest("[data-result]") as HTMLElement;
    expect(badge).toHaveAttribute("data-result", "unknown");
    expect(badge.className).not.toMatch(GREEN);
    expect(badge.className).toMatch(/border-dashed/);

    const passed = within(cell("2026-12-08", "reachability")).getByText("Pass").closest("[data-result]") as HTMLElement;
    expect(passed).toHaveAttribute("data-result", "pass");
    expect(passed.className).toMatch(GREEN);
  });

  it("shows a partly tested day as passing so far, never as a pass", () => {
    show();
    // Three of eight checks passed on Dec 8 and the older field says "pass".
    const overall = cell("2026-12-08", "overall");
    expect(overall).toHaveTextContent(/^Passing so far$/);
    const badge = overall.querySelector("[data-summary]") as HTMLElement;
    expect(badge).toHaveAttribute("data-summary", "partial_pass");
    expect(badge.className).not.toMatch(GREEN);
    expect(badge.className).toMatch(/border-dashed/);
    expect(cell("2026-12-08", "tested")).toHaveTextContent("3 of 8 tested");
  });

  it("shows a day where nothing was tested as not tested overall", () => {
    show();
    const overall = within(cell("2026-12-07", "overall")).getByText("Not tested");
    expect(overall.className).not.toMatch(GREEN);
    expect(cell("2026-12-07", "tested")).toHaveTextContent("0 of 8 tested");
    expect(within(screen.getByRole("row", { name: /Dec 7, 2026/ })).queryByText("Pass")).not.toBeInTheDocument();
  });

  it("labels every result in words, with an icon as well as a colour", () => {
    show();
    for (const [date, check, label] of [
      ["2026-12-10", "sitemap", "Warning"],
      ["2026-12-09", "reachability", "Fail"],
      ["2026-12-10", "https_redirect", "Pass"],
      ["2026-12-10", "indexability", "Not tested"],
    ] as const) {
      const badge = within(cell(date, check)).getByText(label).closest("[data-result]") as HTMLElement;
      expect(badge.querySelector("svg")).not.toBeNull();
    }
  });

  it("gives every compact check cell its status as text a screen reader can read, and on hover", () => {
    show();
    const LABELS = { pass: "Pass", warn: "Warning", fail: "Fail", unknown: "Not tested" } as const;
    let seen = 0;
    for (const row of HEALTH) {
      for (const check of HEALTH_CHECKS) {
        const td = cell(row.check_date, check);
        const badge = td.querySelector("[data-result]") as HTMLElement;
        const label = LABELS[badge.getAttribute("data-result") as keyof typeof LABELS];
        const raw = row[check];
        expect(label).toBe(raw === "pass" || raw === "warn" || raw === "fail" ? LABELS[raw] : "Not tested");
        // The words are in the page, not only in a colour, an icon or a tooltip.
        expect(td).toHaveTextContent(new RegExp(`^${label}$`));
        expect(within(td).getByText(label)).not.toHaveAttribute("aria-hidden");
        expect(badge.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
        expect(badge).toHaveAttribute("title", `${HEALTH_CHECK_LABELS[check]}: ${label}`);
        seen += 1;
      }
    }
    expect(seen).toBe(HEALTH.length * 8);
  });

  it("keeps a visible legend that explains the icons and says not tested is not a pass", () => {
    show();
    const legend = screen.getByTestId("health-legend");
    const items = within(within(legend).getByRole("list", { name: "What the icons mean" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["Pass", "Warning", "Fail", "Not tested"]);
    for (const li of items) expect(li.querySelector("svg")).not.toBeNull();
    expect(legend).toHaveTextContent("Not tested is not a pass");
    expect(legend).toHaveTextContent("Cert = Security certificate");
  });

  it("shows a dash with the words Not measured for a day with no response measurements", () => {
    show([health("2026-12-10", { response_time_ms: null, http_status: null })]);
    const row = screen.getByRole("row", { name: /Dec 10, 2026/ });
    expect(within(row).getAllByText("Not measured")).toHaveLength(2);
  });

  it("sums up the latest day and any date that is close", () => {
    show();
    expect(screen.getByTestId("health-summary")).toHaveTextContent(
      "Latest check, Dec 10, 2026: Warning, 5 of 8 tested. The security certificate expires Dec 19, 2026 (in 9 days).",
    );
  });

  it("opens a day with its measurements, findings and linked tasks", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Dec 10, 2026" }));
    const detail = screen.getByRole("complementary", { name: "Health check details" });
    expect(within(detail).getByRole("heading", { name: "Dec 10, 2026: https://example.invalid/" })).toHaveFocus();
    expect(detail).toHaveTextContent("5 of 8 tested");
    expect(detail).toHaveTextContent("420 ms");
    const findings = within(detail).getByRole("region", { name: "Findings (2)" });
    expect(findings).toHaveTextContent("No sitemap was found.");
    expect(findings).toHaveTextContent("Security certificate");
    expect(within(detail).getByRole("region", { name: "Linked tasks (1)" })).toHaveTextContent("Add a sitemap");

    const each = within(detail).getByRole("region", { name: "Each check" });
    expect(within(each).getAllByText("Not tested")).toHaveLength(3);
  });

  it("leaves out days older than 30 days and says so when there is nothing", () => {
    const { unmount } = show([health("2026-11-01"), health("2026-12-10")]);
    expect(screen.getAllByRole("rowheader").map((th) => th.textContent)).toEqual(["Dec 10, 2026"]);
    unmount();
    show([]);
    expect(screen.getByText("No health checks were recorded in the last 30 days.")).toBeInTheDocument();
  });

  it("offers a site selector only when the client has several sites", () => {
    const { unmount } = show();
    expect(screen.queryByRole("combobox", { name: "Site" })).not.toBeInTheDocument();
    unmount();
    show([...HEALTH, health("2026-12-10", { id: "other", site_url: "https://second.invalid/" })]);
    expect(screen.getByRole("combobox", { name: "Site" })).toHaveTextContent("https://example.invalid/");
    expect(screen.getAllByRole("rowheader")).toHaveLength(4);
  });
});

describe("DomainsToolsTab", () => {
  it("marks a domain that expires in under 30 days and leaves a later one unmarked", () => {
    render(<DomainsToolsTab data={DATA} today={TODAY} />);
    const table = screen.getByRole("table", { name: /Domains/ });
    const soon = within(table).getByRole("row", { name: /^example\.invalid/ });
    expect(soon).toHaveTextContent("Jan 2, 2027");
    expect(soon).toHaveTextContent("Soon: in 23 days");
    expect(within(table).getByRole("row", { name: /example-later\.invalid/ })).not.toHaveTextContent("Soon");
  });

  it("lists tools without any secret, and shows nothing at all for contacts the caller cannot see", () => {
    render(<DomainsToolsTab data={DATA} today={TODAY} />);
    const tools = screen.getByRole("table", { name: /Tools and accounts/ });
    expect(within(tools).getByRole("row", { name: /Duda/ })).toHaveTextContent("Access working");
    expect(within(tools).getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Tool",
      "Used for",
      "Account owner",
      "Account ID",
      "Access",
      "Website platform",
      "Last verified",
      "Address",
    ]);
    expect(screen.getByText(/Passwords and keys are not stored or shown here/)).toBeInTheDocument();
    expect(screen.queryByText("Client contacts")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows contacts and what each can approve when the caller may see them", () => {
    render(
      <DomainsToolsTab
        today={TODAY}
        data={{
          ...DATA,
          contacts: [
            {
              id: "c1",
              full_name: "Alex Example",
              client_contact_role: "Owner",
              client_contact_email: "alex@example.invalid",
              phone: "603-555-0100",
              approval_authority: "all",
              is_primary: true,
              status: "active",
            },
          ],
        }}
      />,
    );
    const contacts = screen.getByRole("table", { name: /Client contacts/ });
    expect(within(contacts).getByRole("row", { name: /Alex Example/ })).toHaveTextContent("Can approve everything");
  });
});
