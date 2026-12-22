import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ApiState, Row } from "./localAdsTestKit";

const api = vi.hoisted(() => ({
  tables: {},
  handlers: {},
  calls: [],
  toastSuccess: vi.fn(),
})) as ApiState & { toastSuccess: ReturnType<typeof vi.fn> };

vi.mock("sonner", () => ({ toast: { success: api.toastSuccess, error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", async () => (await import("./localAdsTestKit")).supabaseMock(api));
vi.mock("@/lib/fulfillment/modules", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fulfillment/modules")>()),
  todayISO: () => "2026-12-10",
}));

// The chart library measures its container; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AiVisibility } from "../ai-visibility/AiVisibility";
import { changeLabel, monthName, percent, periodRange, pointChange } from "@/lib/fulfillment/aiVisibility";
import { CLIENT, ok, refused, renderWithQuery } from "./localAdsTestKit";

const FIGURES = {
  observations: 24,
  prompts_tested: 6,
  valid_responses: 22,
  failed_responses: 2,
  empty_responses: 0,
  brand_mentions: 11,
  explicit_recommendations: 3,
  cited_answers: 9,
  website_citations: 12,
  total_citations: 60,
  mention_rate: 0.5,
  citation_share: 0.2,
  average_position: 1.8,
};

const OVERVIEW: Row = {
  client_id: CLIENT,
  from: "2026-06-14",
  to: "2026-12-10",
  ai_platform: "all",
  summary: FIGURES,
  previous_period: { from: "2025-12-15", to: "2026-06-13", summary: { ...FIGURES, mention_rate: 0.4, citation_share: null } },
  platforms: [
    { ai_platform: "chatgpt", ...FIGURES, valid_responses: 6, mention_rate: 0.67, citation_share: 0.25, average_position: 1.5 },
    { ai_platform: "perplexity", ...FIGURES, valid_responses: 6, mention_rate: 0.33, citation_share: null, average_position: null },
  ],
  shares: [
    { entity_type: "client", competitor_id: null, name: "Demo Construction Co", mentions: 11, mention_share: 0.25, citations: 12, citation_share: 0.2 },
    { entity_type: "competitor", competitor_id: "k1", name: "Granite Peak Roofing (synthetic)", mentions: 20, mention_share: 0.45, citations: 18, citation_share: 0.3 },
    { entity_type: "other", competitor_id: null, name: "Other brands and sites", mentions: 13, mention_share: 0.3, citations: 30, citation_share: 0.5 },
  ],
  costs: [{ source: "seed-synthetic", unit_type: "query", cost_currency: "USD", runs: 2, unit_count: 48, cost_amount: 0 }],
};

const point = (period: string, platform: string, over: Row = {}): Row => ({
  period_start: period,
  ai_platform: platform,
  observations: 12,
  valid_responses: 11,
  failed_responses: 1,
  brand_mentions: 4,
  mention_rate: 0.36,
  website_citations: 5,
  total_citations: 30,
  citation_share: 0.17,
  average_position: 2,
  ...over,
});

const TREND = [
  point("2026-10-01", "all"),
  point("2026-10-01", "chatgpt", { mention_rate: 0.5 }),
  point("2026-11-01", "all", { mention_rate: 0.64, citation_share: 0.23, average_position: null }),
  point("2026-11-01", "chatgpt", { mention_rate: 0.8 }),
];

const QUESTIONS = [
  {
    id: "q1",
    prompt_text: "Who are the best roofing contractors in Concord NH?",
    status: "active",
    locale: "en-US",
    buyer_question_id: "bq1",
    prompt_set_id: null,
    verification_status: "needs_review",
    observation_count: 8,
    latest: [
      { ai_platform: "chatgpt", ai_model: "default", observation_id: "o1", snapshot_date: "2026-11-20", observed_at: "2026-11-20T10:00:00Z", response_status: "ok", client_mention: true, cited_in_answer: true, client_recommended: true, brand_position: 1, prominence: "primary", sentiment: "positive" },
      { ai_platform: "perplexity", ai_model: "default", observation_id: "o2", snapshot_date: "2026-11-18", observed_at: "2026-11-18T10:00:00Z", response_status: "ok", client_mention: false, cited_in_answer: false, client_recommended: false, brand_position: null, prominence: "absent", sentiment: null },
    ],
  },
  {
    id: "q2",
    prompt_text: "How much does a roof replacement cost in Concord NH?",
    status: "active",
    locale: "en-US",
    buyer_question_id: null,
    prompt_set_id: null,
    verification_status: "needs_review",
    observation_count: 0,
    latest: [
      { ai_platform: "chatgpt", ai_model: "default", observation_id: "o3", snapshot_date: "2026-11-21", observed_at: "2026-11-21T10:00:00Z", response_status: "failed", client_mention: false, cited_in_answer: false, client_recommended: false, brand_position: null, prominence: null, sentiment: null },
    ],
  },
];

const REPORTS = [
  { id: "rp1", reporting_month: "2026-10-01", ai_platform: "all", prompt_set_version: "1", prompts_tested: 6, valid_responses: 22, failed_responses: 2, brand_mentions: 11, explicit_recommendations: 3, website_citations: 12, total_citations: 60, mention_rate: 0.5, citation_share: 0.2, average_position: 1.8, report_status: "final", computed_at: "2026-11-02T09:00:00Z", reviewed_at: "2026-11-03T09:00:00Z" },
  { id: "rp2", reporting_month: "2026-11-01", ai_platform: "all", prompt_set_version: "1", prompts_tested: 6, valid_responses: 23, failed_responses: 1, brand_mentions: 14, explicit_recommendations: 4, website_citations: 15, total_citations: 64, mention_rate: 0.61, citation_share: 0.23, average_position: null, report_status: "draft", computed_at: "2026-12-02T09:00:00Z", reviewed_at: null },
];

const OBSERVATIONS = [
  { id: "o1", record_key: "k-o1", tracked_question_id: "q1", ai_platform: "chatgpt", ai_model: "default", ai_prompt: "Who are the best roofing contractors in Concord NH?", snapshot_date: "2026-11-20", observed_at: "2026-11-20T10:00:00Z", response_status: "ok", client_mention: true, cited_in_answer: true, client_recommended: true, client_citation_count: 1, total_citation_count: 3, brand_position: 1, prominence: "primary", sentiment: "positive", ai_response: "Synthetic: Demo Construction Co is a recommended roofer.", verification_status: "needs_review" },
  { id: "o4", record_key: "k-o4", tracked_question_id: "q1", ai_platform: "perplexity", ai_model: "default", ai_prompt: "Who are the best roofing contractors in Concord NH?", snapshot_date: "2026-11-18", observed_at: "2026-11-18T10:00:00Z", response_status: "failed", client_mention: false, cited_in_answer: false, client_recommended: false, client_citation_count: 0, total_citation_count: 0, brand_position: null, prominence: null, sentiment: null, ai_response: null, verification_status: "needs_review" },
];

const MENTIONS = [
  { id: "m1", observation_id: "o1", mentioned_name: "Demo Construction Co", client_mention: true, competitor_id: null, mention_position: 1, is_recommendation: true, sentiment: "positive" },
  { id: "m2", observation_id: "o1", mentioned_name: "Granite Peak Roofing (synthetic)", client_mention: false, competitor_id: "k1", mention_position: 2, is_recommendation: false, sentiment: null },
];

const CITATIONS = [
  { id: "c1", observation_id: "o1", cited_url: "https://demo-construction.invalid/roof-replacement", cited_domain: "demo-construction.invalid", cited_title: "Roof Replacement", citation_position: 1, client_citation: true, page_id: "pg1", competitor_id: null },
  { id: "c2", observation_id: "o1", cited_url: "https://forum.invalid/thread-3", cited_domain: "forum.invalid", cited_title: null, citation_position: 2, client_citation: false, page_id: null, competitor_id: null },
];

function seed(over: { overview?: Row; trend?: Row[]; questions?: Row[]; reports?: Row[] } = {}) {
  const data = { overview: OVERVIEW, trend: TREND, questions: QUESTIONS, reports: REPORTS, ...over };
  api.handlers = {
    get_ai_visibility: (input) => {
      switch (input.section) {
        case "overview":
          return ok({ section: "overview", ...data.overview });
        case "trend":
          return ok({ section: "trend", bucket: "month", from: input.from, to: input.to, points: data.trend });
        case "questions":
          return ok({ section: "questions", questions: data.questions });
        case "reports":
          return ok({ section: "reports", reports: data.reports, next_cursor: null });
        case "observations":
          return ok({ section: "observations", observations: OBSERVATIONS, next_cursor: null });
        case "mentions":
          return ok({ section: "mentions", mentions: MENTIONS, next_cursor: null });
        case "citations":
          return ok({ section: "citations", citations: CITATIONS, next_cursor: null });
        default:
          throw new Error(`unexpected section ${String(input.section)}`);
      }
    },
  };
}

const calls = () => api.calls.filter((c) => c.operation === "get_ai_visibility").map((c) => c.input);

async function open() {
  renderWithQuery(<AiVisibility clientId={CLIENT} />);
  await screen.findByRole("tab", { name: "Overview" });
}

function openTab(name: string) {
  const tab = screen.getByRole("tab", { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

describe("AI Visibility screen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.calls.length = 0;
    api.tables = {};
    seed();
  });

  it("says plainly that nothing here asks an AI platform anything, and is read-only", async () => {
    await open();
    expect(screen.getByText(/Nothing here asks ChatGPT, Google, Perplexity or any other AI platform anything/)).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Overview", "By market", "Questions", "Monthly reports"]);
    expect(screen.queryByRole("button", { name: /^(Add|Save|Run|Collect)/ })).not.toBeInTheDocument();
  });

  it("only ever reads, for this client, over the selected period", async () => {
    await open();
    expect(api.calls.every((c) => c.operation === "get_ai_visibility")).toBe(true);
    expect(calls().every((i) => i.client_id === CLIENT)).toBe(true);
    const overview = calls().find((i) => i.section === "overview");
    expect(overview).toMatchObject({ from: "2026-06-14", to: "2026-12-10" });
    expect(new Set(calls().map((i) => i.section))).toEqual(new Set(["overview", "trend", "questions", "reports"]));
  });

  it("shows the summary figures for the period, each against the period before", async () => {
    await open();
    expect(screen.getByTestId("tile-checks")).toHaveTextContent("22");
    expect(screen.getByTestId("tile-mention-rate")).toHaveTextContent("50%");
    expect(screen.getByText(/Up 10 points from the previous period/)).toBeInTheDocument();
    expect(screen.getByTestId("tile-citation-share")).toHaveTextContent("20%");
    // The previous period had no citation share: it is not compared as if it were zero.
    expect(screen.getByText(/No earlier figure to compare with/)).toBeInTheDocument();
    expect(screen.getByTestId("tile-position")).toHaveTextContent("1.8");
  });

  it("shows the trend by month for all platforms", async () => {
    await open();
    const table = screen.getByRole("table", { name: "Visibility by month, all platforms" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent("Oct 2026");
    expect(rows[1]).toHaveTextContent("36%");
    expect(rows[2]).toHaveTextContent("Nov 2026");
    expect(rows[2]).toHaveTextContent("64%");
    expect(rows[2]).toHaveTextContent("23%");
    // A month with no position reads "Not recorded", never zero.
    expect(rows[2]).toHaveTextContent("Not recorded");
  });

  it("shows the citation share against each competitor, and the share by platform", async () => {
    await open();
    const share = screen.getByRole("table", { name: "Share of citations and mentions" });
    const client = within(share).getByRole("row", { name: /Demo Construction Co \(client\)/ });
    expect(client).toHaveTextContent("20%");
    const rival = within(share).getByRole("row", { name: /Granite Peak Roofing/ });
    expect(rival).toHaveTextContent("30%");
    expect(rival).toHaveTextContent("45%");
    expect(within(share).getByRole("row", { name: /Other brands and sites/ })).toHaveTextContent("50%");
    const platforms = screen.getByRole("table", { name: "Figures by platform" });
    expect(within(platforms).getByRole("row", { name: /ChatGPT/ })).toHaveTextContent("67%");
    expect(within(platforms).getByRole("row", { name: /Perplexity/ })).toHaveTextContent("Not recorded");
  });

  it("notes the units and cost of the check runs, and that no budget is set", async () => {
    await open();
    const note = screen.getByTestId("cost-note");
    expect(note).toHaveTextContent("seed-synthetic: 2 runs, 48 queries, 0.00 USD");
    expect(note).toHaveTextContent("No budget is set.");
  });

  it("pages through market checks, excludes failures from rates and opens only the selected answer", async () => {
    const original = api.handlers.get_ai_visibility;
    api.handlers.get_ai_visibility = (input) => {
      if (input.section !== "observations" || input.observation_id) return original(input);
      return input.cursor
        ? ok({ observations: [
            { ...OBSERVATIONS[1], target_market: " concord,  nh " },
            { ...OBSERVATIONS[0], id: "o7", target_market: "Concord, NH", client_mention: false, cited_in_answer: false, data_source: "duda_aeo" },
            { ...OBSERVATIONS[0], id: "o8", target_market: null, data_source: "duda_aeo" },
            { ...OBSERVATIONS[1], id: "o9", target_market: "Boston, MA", response_status: "empty" },
          ], next_cursor: null })
        : ok({ observations: [{ ...OBSERVATIONS[0], target_market: "Concord, NH" }], next_cursor: "200" });
    };
    await open();
    openTab("By market");
    const table = await screen.findByRole("table", { name: /AI visibility by market/ });
    const requests = calls().filter((i) => i.section === "observations");
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ client_id: CLIENT, from: "2026-06-14", to: "2026-12-10", cursor: "200", limit: 200 });
    expect(requests[0].include_response).toBeFalsy();
    const row = within(table).getByRole("row", { name: /Concord, NH/ });
    expect(row).toHaveTextContent("50%");
    expect(row).toHaveTextContent("1 of 1");
    expect(within(table).getByRole("row", { name: /Unspecified/ })).toHaveTextContent("Unavailable");
    expect(within(table).getByRole("row", { name: /Boston/ })).toHaveTextContent("Not recorded");
    fireEvent.click(within(row).getByRole("button"));
    const panel = await screen.findByRole("complementary", { name: "Market details" });
    expect(panel).toHaveTextContent("1 of 2 answers named the business");
    expect(panel).toHaveTextContent("Failed");
    expect(panel).toHaveTextContent("best roofing contractors");
    const buttons = within(panel).getAllByRole("button", { name: "Show answer" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    const answer = await within(panel).findByTestId("observation-detail");
    expect(answer).toHaveTextContent("Demo Construction Co is a recommended roofer");
    expect(calls().some((i) => i.section === "observations" && i.observation_id === "o1" && i.include_response)).toBe(true);
  });

  it("scopes market figures to the selected dates and platform, without carrying across clients", async () => {
    const original = api.handlers.get_ai_visibility;
    api.handlers.get_ai_visibility = (input) => {
      if (input.client_id !== CLIENT) return new Promise(() => undefined) as never;
      if (input.section !== "observations") return original(input);
      const check = { ...OBSERVATIONS[0], target_market: "Austin", data_source: "duda_aeo" };
      return ok({ observations: [check], next_cursor: null });
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = (clientId: string) => <QueryClientProvider client={queryClient}><AiVisibility clientId={clientId} /></QueryClientProvider>;
    const view = render(page(CLIENT));
    await screen.findByRole("tab", { name: "By market" });
    openTab("By market");
    await screen.findByRole("button", { name: /Austin/ });
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "90" } });
    await waitFor(() => expect(calls().some((c) => c.section === "observations" && c.from === "2026-09-12")).toBe(true));
    fireEvent.change(screen.getByLabelText("Platform"), { target: { value: "chatgpt" } });
    await waitFor(() => expect(calls().some((c) => c.section === "observations" && c.from === "2026-09-12" && c.ai_platform === "chatgpt")).toBe(true));
    fireEvent.click(await screen.findByRole("button", { name: /Austin/ }));
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(await screen.findByText(/Duda import does not include/)).toBeInTheDocument();
    expect(calls().some((c) => c.section === "citations")).toBe(false);
    view.rerender(page("c2"));
    expect(screen.queryByText(/Austin/)).not.toBeInTheDocument();
    expect(screen.getByText("Loading the AI Visibility records")).toBeInTheDocument();
  });

  it("lists tracked questions with the latest result on each platform", async () => {
    await open();
    openTab("Questions");
    const table = await screen.findByRole("table", { name: /AI visibility questions/ });
    const row = within(table).getByRole("row", { name: /best roofing contractors/ });
    expect(row).toHaveTextContent("Named (position 1), cited");
    expect(row).toHaveTextContent("Not named");
    const other = within(table).getByRole("row", { name: /How much does a roof replacement cost/ });
    expect(other).toHaveTextContent("Failed");
    expect(other).toHaveTextContent("No check yet");
  });

  it("drills into a question's checks, then into one answer with its brands and cited URLs", async () => {
    await open();
    openTab("Questions");
    const table = await screen.findByRole("table", { name: /AI visibility questions/ });
    fireEvent.click(within(table).getByRole("button", { name: /best roofing contractors/ }));
    const detail = await screen.findByRole("complementary", { name: "Question details" });
    expect(within(detail).getByText("Latest result on each platform")).toBeInTheDocument();
    await waitFor(() => expect(within(detail).getAllByRole("button", { name: /Show the answer and links/ })).toHaveLength(2));
    const observationCall = calls().find((i) => i.section === "observations");
    expect(observationCall).toMatchObject({ tracked_question_id: "q1", include_response: true });

    fireEvent.click(within(detail).getByRole("button", { name: /Show the answer and links for ChatGPT on 2026-11-20/ }));
    const answer = await within(detail).findByTestId("observation-detail");
    expect(answer).toHaveTextContent("Demo Construction Co is a recommended roofer.");
    await waitFor(() => expect(answer).toHaveTextContent("Granite Peak Roofing (synthetic) (a tracked competitor, position 2)"));
    expect(answer).toHaveTextContent("Demo Construction Co (the client, position 1, recommended)");
    expect(within(answer).getByRole("link", { name: /Roof Replacement/ })).toHaveAttribute("href", "https://demo-construction.invalid/roof-replacement");
    expect(answer).toHaveTextContent("the client's own page");
    expect(answer).toHaveTextContent("another site");
    expect(calls().find((i) => i.section === "citations")).toMatchObject({ observation_id: "o1" });
  });

  it("lists the monthly reports with their status", async () => {
    await open();
    openTab("Monthly reports");
    const table = await screen.findByRole("table", { name: /AI visibility monthly reports/ });
    const rows = within(table).getAllByRole("row");
    // Newest month first.
    expect(rows[1]).toHaveTextContent("Nov 2026");
    expect(rows[1]).toHaveTextContent("Draft");
    expect(rows[1]).toHaveTextContent("61%");
    expect(rows[2]).toHaveTextContent("Oct 2026");
    expect(rows[2]).toHaveTextContent("Final");
  });

  it("asks again for another period and for one platform", async () => {
    await open();
    api.calls.length = 0;
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "90" } });
    await waitFor(() => expect(calls().some((i) => i.section === "overview" && i.from === "2026-09-12")).toBe(true));
    api.calls.length = 0;
    fireEvent.change(screen.getByLabelText("Platform"), { target: { value: "chatgpt" } });
    await waitFor(() => expect(calls().some((i) => i.section === "overview" && i.ai_platform === "chatgpt")).toBe(true));
  });

  it("shows a loading state first", () => {
    api.handlers = { get_ai_visibility: () => new Promise(() => undefined) as never };
    renderWithQuery(<AiVisibility clientId={CLIENT} />);
    expect(screen.getByText("Loading the AI Visibility records")).toBeInTheDocument();
  });

  it("explains an empty module instead of showing blank charts", async () => {
    seed({
      overview: { ...OVERVIEW, summary: { ...FIGURES, observations: 0 }, platforms: [], shares: [], costs: [] },
      trend: [],
      questions: [],
      reports: [],
    });
    renderWithQuery(<AiVisibility clientId={CLIENT} />);
    expect(await screen.findByText(/Nothing is recorded for AI Visibility yet/)).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("explains a period with no checks while questions exist", async () => {
    seed({ overview: { ...OVERVIEW, summary: { ...FIGURES, observations: 0 }, platforms: [], shares: [], costs: [] }, trend: [] });
    await open();
    expect(screen.getByText(/No checks are recorded in this period/)).toBeInTheDocument();
  });

  it("shows the server's reason and a retry when loading fails", async () => {
    api.handlers = { get_ai_visibility: () => refused("UPSTREAM_UNAVAILABLE", "The data service did not answer. Try again.") };
    renderWithQuery(<AiVisibility clientId={CLIENT} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The AI Visibility records could not be loaded.");
    expect(alert).toHaveTextContent("The data service did not answer. Try again.");
    seed();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("tab", { name: "Overview" })).toBeInTheDocument();
  });

  it("says so when the module is not active for the client", async () => {
    api.handlers = { get_ai_visibility: () => refused("MODULE_DISABLED", "This module is not active for the client.") };
    renderWithQuery(<AiVisibility clientId={CLIENT} />);
    expect(await screen.findByText(/AI Visibility is not active for this client/)).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });
});

describe("AI Visibility helpers", () => {
  it("reads a missing figure as not recorded, never as zero", () => {
    expect(percent(null)).toBe("Not recorded");
    expect(percent(0)).toBe("0%");
    expect(percent(0.456)).toBe("46%");
  });

  it("compares only figures that both exist", () => {
    expect(pointChange(0.5, 0.4)).toBe(10);
    expect(pointChange(0.5, null)).toBeNull();
    expect(pointChange(null, 0.4)).toBeNull();
    expect(changeLabel(-3)).toBe("Down 3 points from the previous period");
    expect(changeLabel(0)).toBe("No change from the previous period");
  });

  it("names months and counts periods inclusively", () => {
    expect(monthName("2026-09-01")).toBe("Sep 2026");
    expect(periodRange(30, "2026-12-10")).toEqual({ from: "2026-11-11", to: "2026-12-10" });
  });
});
