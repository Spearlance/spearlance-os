import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

// These tests cover what a viewer without edit rights sees; the edit controls have their own tests (RecordEdits.test.tsx).
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: null }) }));
vi.mock("@/hooks/useSeoWorkbook", () => ({ useSeoWorkbook: vi.fn() }));
vi.mock("@/hooks/useLinkedTasks", () => ({ useLinkedTasks: vi.fn() }));
vi.mock("@/lib/fulfillment/csv", async (original) => ({
  ...(await original<typeof import("@/lib/fulfillment/csv")>()),
  downloadCsv: vi.fn(() => true),
}));

import { useLinkedTasks, type LinkedTask } from "@/hooks/useLinkedTasks";
import { useSeoWorkbook } from "@/hooks/useSeoWorkbook";
import { downloadCsv } from "@/lib/fulfillment/csv";
import {
  buildSeoWorkbook,
  type IssueRow,
  type KeywordRow,
  type SeoWorkbookRaw,
  type SnapshotRow,
} from "@/lib/fulfillment/seo";
import { SeoWorkbook } from "../seo/SeoWorkbook";

// The market picker scrolls its active option into view.
HTMLElement.prototype.scrollIntoView ??= vi.fn();

// The charts measure their box; jsdom has no layout, so give them a no-op observer.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

function keyword(id: string, text: string, overrides: Partial<KeywordRow> = {}): KeywordRow {
  return {
    id,
    client_id: "c1",
    keyword: text,
    keyword_normalized: text,
    search_engine: "google",
    device: "desktop",
    locale: "en-US",
    target_market: "",
    keyword_intent: "local",
    status: "tracked",
    target_url_raw: null,
    data_source: "test",
    source_url: null,
    provider_result_id: null,
    first_discovered_on: "2026-11-01",
    last_verified_at: null,
    verification_status: "verified",
    verified_by: null,
    record_key: null,
    created_by: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

const snapshot = (id: string, keywordId: string, text: string, date: string, position: number | null): SnapshotRow => ({
  id,
  keyword: text,
  keyword_id: keywordId,
  snapshot_date: date,
  position,
  url: "https://example.invalid/roof",
  search_engine: "google",
  device: "desktop",
  location: "Manchester, NH",
  search_volume: 320,
  keyword_difficulty: 28,
  cpc: 14.2,
  data_source: "test",
});

function issue(id: string, overrides: Partial<IssueRow> = {}): IssueRow {
  return {
    id,
    client_id: "c1",
    issue_type: "missing_meta_description",
    affected_url: "https://example.invalid/financing",
    h1: null,
    http_status: 200,
    on_page_score: null,
    seo_severity: "medium",
    issue_state: "open",
    snapshot_date: "2026-12-01",
    resolved_on: null,
    notes: null,
    data_source: "test",
    source_url: null,
    provider_result_id: null,
    first_discovered_on: "2026-12-01",
    last_verified_at: null,
    verification_status: "needs_review",
    verified_by: null,
    record_key: null,
    created_by: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const RAW: SeoWorkbookRaw = {
  keywords: [
    keyword("k1", "roof replacement manchester nh", { target_market: "manchester nh" }),
    keyword("k2", "home addition contractor nh", { keyword_intent: "commercial", verification_status: "needs_review" }),
    keyword("k3", "=cmd|' /C calc'!A0", { status: "candidate" }),
  ],
  keywordTargets: [
    { keyword_id: "k1", page_id: "p1", relation_state: "verified" },
    { keyword_id: "k1", page_id: "p2", relation_state: "proposed" },
  ],
  snapshots: [
    snapshot("s1", "k1", "roof replacement manchester nh", "2026-11-10", 9),
    snapshot("s2", "k1", "roof replacement manchester nh", "2026-12-08", 6),
  ],
  competitors: [],
  observations: [],
  gaps: [],
  issues: [
    issue("i1"),
    issue("i2", { issue_type: "missing_localbusiness_schema", affected_url: "", seo_severity: "critical" }),
    issue("i3", { issue_type: "broken_internal_link", affected_url: "https://example.invalid/faq", seo_severity: "high", issue_state: "regressed" }),
  ],
  issuePages: [{ issue_id: "i3", page_id: "p1" }],
  reports: [],
  pages: [
    { id: "p1", page_title: "Roof Replacement", url: "https://example.invalid/roof", page_path: "/roof", page_type: "service" },
    { id: "p2", page_title: "Manchester Roofing", url: "https://example.invalid/manchester", page_path: "/manchester", page_type: "location" },
  ],
};

const TASK: LinkedTask = {
  id: "t1",
  title: "Rewrite the title tag",
  work_state: "in_qa",
  source_type: "keyword",
  source_id: "k1",
  created_at: "2026-12-09T10:00:00Z",
};

function setup(state: Partial<ReturnType<typeof useSeoWorkbook>>) {
  vi.mocked(useSeoWorkbook).mockReturnValue({
    model: null,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    ...state,
  } as unknown as ReturnType<typeof useSeoWorkbook>);
  vi.mocked(useLinkedTasks).mockReturnValue({
    tasksFor: (type, id) => (type === TASK.source_type && id === TASK.source_id ? [TASK] : []),
    isLoading: false,
    isError: false,
  });
  return render(<SeoWorkbook clientId="c1" />);
}

function openTab(name: string) {
  const tab = screen.getByRole("tab", { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

describe("SeoWorkbook", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a loading state", () => {
    setup({ isLoading: true });
    expect(screen.getByText("Loading the SEO workbook")).toBeInTheDocument();
  });

  it("shows an error state without inventing data", () => {
    setup({ isError: true });
    expect(screen.getByRole("alert")).toHaveTextContent("The SEO workbook could not be loaded.");
  });

  it("shows an empty state, not an error, when nothing is recorded", () => {
    setup({ model: buildSeoWorkbook({ ...RAW, keywords: [], keywordTargets: [], snapshots: [], issues: [], issuePages: [] }) });
    expect(screen.getByText("No SEO data recorded for this client yet.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("has all eight sections", () => {
    setup({ model: buildSeoWorkbook(RAW) });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Overview",
      "Keywords",
      "Rankings",
      "Ranking pages",
      "Competitors",
      "Keyword gaps",
      "Technical issues",
      "Reports",
    ]);
  });

  it("keeps the chosen market across sections, and resets when switching accounts", () => {
    const { rerender } = setup({ model: buildSeoWorkbook(RAW) });
    fireEvent.click(screen.getByRole("button", { name: /Keyword market/ }));
    fireEvent.click(screen.getByRole("option", { name: /Manchester Nh/i }));
    expect(screen.getByTestId("seo-stat-keywords")).toHaveTextContent("1 of 1");
    expect(screen.queryByTestId("seo-stat-issues")).not.toBeInTheDocument();
    openTab("Keywords");
    expect(screen.queryByText("home addition contractor nh")).not.toBeInTheDocument();
    openTab("Ranking pages");
    const pages = screen.getByRole("table", { name: /Ranking pages/ });
    expect(within(pages).getAllByRole("rowheader")).toHaveLength(1);
    expect(within(pages).getByText("Matches target")).toBeInTheDocument();
    expect(within(pages).getByText("/roof").closest("a")).toHaveAttribute("href", "https://example.invalid/roof");
    rerender(<SeoWorkbook clientId="c2" />);
    expect(screen.getByTestId("seo-stat-keywords")).toHaveTextContent("2 of 3");
  });

  it("keeps keywords with no position in their own Not measured bucket", () => {
    setup({ model: buildSeoWorkbook(RAW) });
    expect(screen.getByTestId("seo-stat-keywords")).toHaveTextContent("2 of 3");

    const chart = screen.getByRole("table", { name: "Where tracked keywords rank" });
    const row = within(chart).getByRole("row", { name: /Not measured/ });
    expect(within(row).getByRole("cell")).toHaveTextContent("1");
    expect(screen.getByTestId("chart-top10")).toHaveTextContent("1");
    expect(screen.getByTestId("chart-beyond")).toHaveTextContent("0");
    expect(screen.getByText(/it is not counted as a poor position/)).toBeInTheDocument();
  });

  it("calls out critical and high open issues", () => {
    setup({ model: buildSeoWorkbook(RAW) });
    expect(screen.getByTestId("seo-stat-issues")).toHaveTextContent("3");
    expect(screen.getByText("Includes 1 critical and 1 high.")).toBeInTheDocument();
  });

  it("lists keywords with position, change and Not measured, and sorts from the header", () => {
    setup({ model: buildSeoWorkbook(RAW) });
    openTab("Keywords");
    const table = screen.getByRole("table", { name: /Keywords/ });
    const measured = within(table).getByRole("row", { name: /roof replacement manchester nh/ });
    expect(measured).toHaveTextContent("6");
    expect(measured).toHaveTextContent("Up 3");
    const unmeasured = within(table).getByRole("row", { name: /home addition contractor nh/ });
    expect(within(unmeasured).getAllByText("Not measured").length).toBeGreaterThan(0);

    const header = within(table).getByRole("columnheader", { name: /Keyword/ });
    expect(header).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "descending");
    const first = within(table).getAllByRole("rowheader")[0];
    expect(first).toHaveTextContent("roof replacement manchester nh");
  });

  it("opens a keyword's details with target pages, history and linked tasks, and moves focus there", () => {
    setup({ model: buildSeoWorkbook(RAW) });
    openTab("Keywords");
    fireEvent.click(screen.getByRole("button", { name: "roof replacement manchester nh" }));

    const detail = screen.getByRole("complementary", { name: "Keyword details" });
    expect(within(detail).getByRole("heading", { name: "roof replacement manchester nh" })).toHaveFocus();

    const targets = within(detail).getByRole("region", { name: "Target pages (2)" });
    expect(within(targets).getByText("Roof Replacement").closest("li")).toHaveTextContent("Verified");
    expect(within(targets).getByText("Manchester Roofing").closest("li")).toHaveTextContent("Proposed");

    const history = within(detail).getByRole("region", { name: "Position history (2)" });
    expect(within(history).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Dec 8, 2026Position 6",
      "Nov 10, 2026Position 9",
    ]);

    const tasks = within(detail).getByRole("region", { name: "Linked tasks (1)" });
    expect(tasks).toHaveTextContent("Rewrite the title tag");
    expect(tasks).toHaveTextContent("Being checked");
    expect(within(detail).queryByRole("button", { name: /approve|edit|delete|save/i })).not.toBeInTheDocument();

    fireEvent.click(within(detail).getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("complementary", { name: "Keyword details" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "roof replacement manchester nh" })).toHaveFocus();
  });

  it("filters by search and exports only the rows that are showing, with formulas made safe", () => {
    setup({ model: buildSeoWorkbook(RAW) });
    openTab("Keywords");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search keywords" }), { target: { value: "calc" } });
    const table = screen.getByRole("table", { name: /Keywords/ });
    expect(within(table).getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByText("Showing 1 of 3. Select a row to see its details.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Export keywords as CSV" }));
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [fileName, csv] = vi.mocked(downloadCsv).mock.calls[0];
    expect(fileName).toMatch(/^keywords-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Keyword,Market,Device,Intent,Status,Latest position,Change,Verification");
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith(`'=cmd|' /C calc'!A0,`)).toBe(true);
    expect(lines[1]).toContain("Not measured");
  });

  it("shows Site-wide for an issue with no address, and marks an issue that came back", () => {
    setup({ model: buildSeoWorkbook(RAW) });
    openTab("Technical issues");
    const table = screen.getByRole("table", { name: /Technical issues/ });

    const siteWide = within(table).getByRole("row", { name: /Missing localbusiness schema/ });
    expect(within(siteWide).getByText("Site-wide")).toBeInTheDocument();
    expect(within(siteWide).getByText("Critical")).toBeInTheDocument();

    const regressed = within(table).getByRole("row", { name: /Broken internal link/ });
    const badge = within(regressed).getByText("Came back");
    expect(badge.className).toMatch(/border-2/);
    expect(within(within(table).getByRole("row", { name: /Missing meta description/ })).getByText("Open").className).not.toMatch(
      /border-2/,
    );

    fireEvent.click(within(siteWide).getByRole("button", { name: "Missing localbusiness schema" }));
    const detail = screen.getByRole("complementary", { name: "Issue details" });
    expect(detail).toHaveTextContent("Site-wide: this affects the whole site, not one page.");
    expect(detail).toHaveTextContent("A site-wide issue is not tied to one page.");

    fireEvent.click(within(regressed).getByRole("button", { name: "Broken internal link" }));
    const second = screen.getByRole("complementary", { name: "Issue details" });
    expect(second).toHaveTextContent("This issue was fixed before and has come back.");
    expect(within(second).getByRole("region", { name: "Linked pages (1)" })).toHaveTextContent("Roof Replacement");
  });

  it("shows an empty table, not an error, for a section with no rows", () => {
    setup({ model: buildSeoWorkbook(RAW) });
    openTab("Competitors");
    expect(screen.getByText("No competitors recorded for this client yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export competitors as CSV" })).toBeDisabled();
  });
});
