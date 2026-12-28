import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

// These tests cover what a viewer without edit rights sees; the edit controls have their own tests (RecordEdits.test.tsx).
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: null }) }));
vi.mock("@/hooks/useBuyerQuestionMap", () => ({ useBuyerQuestionMap: vi.fn() }));

vi.mock("@/hooks/useCustomerFitMap", () => ({
  useCustomerFitMap: () => ({ data: [], isLoading: false, isError: false }),
}));

import { useBuyerQuestionMap } from "@/hooks/useBuyerQuestionMap";
import { buildBuyerQuestionMap, type BuyerQuestionMapRaw, type QuestionRow } from "@/lib/fulfillment/buyerQuestionMap";
import { BuyerQuestionMap } from "../buyer-questions/BuyerQuestionMap";

function question(id: string, text: string, overrides: Partial<QuestionRow> = {}): QuestionRow {
  return {
    id,
    client_id: "c1",
    question_text: text,
    locale: "en-US",
    intent: null,
    stage_key: "problem_awareness",
    client_stage_text: null,
    topic: null,
    priority: null,
    status: "active",
    data_source: null,
    verification_status: null,
    last_verified_at: null,
    record_key: null,
    created_at: null,
    updated_at: null,
    coverage_state: "unknown",
    answer_score: null,
    answer_page_id: null,
    evaluated_by: null,
    evaluation_verification_status: null,
    evaluator_kind: null,
    evaluation_rationale: null,
    current_answer: null,
    recommended_answer: null,
    last_evaluated_at: null,
    evaluation_method: null,
    evaluation_method_version: null,
    evidence_count: 0,
    strongest_evidence_type: null,
    last_observed_on: null,
    ...overrides,
  };
}

const RAW: BuyerQuestionMapRaw = {
  stages: [
    { key: "problem_awareness", label: "Problem Awareness", description: null, sort_order: 1 },
    { key: "solution_discovery", label: "Solution Discovery", description: null, sort_order: 2 },
  ],
  questions: [
    question("q1", "How much does a roof cost?", {
      coverage_state: "unanswered",
      strongest_evidence_type: "heard",
      evidence_count: 1,
      evaluation_rationale: "No page covers price.",
    }),
    question("q2", "Is metal better than shingles?", { stage_key: "solution_discovery" }),
    question("q3", "Do I need a permit?", { stage_key: null }),
  ],
  questionPages: [{ question_id: "q1", page_id: "p1", relation_type: "candidate", relation_state: "proposed" }],
  questionServices: [{ question_id: "q1", service_id: "s1", relation_state: "verified" }],
  questionServiceAreas: [],
  pages: [
    {
      id: "p1",
      page_title: "Roof Replacement",
      h1: null,
      url: "https://example.test/roof",
      page_path: "/roof",
      http_status: 200,
      index_status: "indexed",
      content_status: null,
      page_type: null,
      verification_status: null,
    },
  ],
  services: [{ id: "s1", name: "Roofing", slug: "roofing", status: "active" }],
  serviceAreas: [],
};

function setup(state: Partial<ReturnType<typeof useBuyerQuestionMap>>) {
  vi.mocked(useBuyerQuestionMap).mockReturnValue({
    model: null,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    ...state,
  } as unknown as ReturnType<typeof useBuyerQuestionMap>);
  return render(<BuyerQuestionMap clientId="c1" />);
}

const count = (state: string) => screen.getByTestId(`coverage-count-${state}`).textContent;

describe("BuyerQuestionMap", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a loading state", () => {
    setup({ isLoading: true });
    expect(screen.getByText("Loading buyer questions")).toBeInTheDocument();
  });

  it("shows an error state without inventing data", () => {
    setup({ isError: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Buyer questions could not be loaded.");
  });

  it("shows the empty state when the client has no questions", () => {
    setup({ model: buildBuyerQuestionMap({ ...RAW, questions: [] }) });
    expect(screen.getByText("No buyer questions recorded for this client yet.")).toBeInTheDocument();
  });

  it("requests data for the given client only", () => {
    setup({ model: buildBuyerQuestionMap(RAW) });
    expect(vi.mocked(useBuyerQuestionMap)).toHaveBeenCalledWith("c1");
  });

  it("counts not-evaluated apart from unanswered and labels both in words", () => {
    setup({ model: buildBuyerQuestionMap(RAW) });
    expect(count("unknown")).toBe("2");
    expect(count("unanswered")).toBe("1");
    const summary = screen.getByRole("region", { name: "Coverage summary" });
    expect(within(summary).getByText("Not evaluated")).toBeInTheDocument();
    expect(within(summary).getByText("Unanswered")).toBeInTheDocument();
  });

  it("renders stage columns and a separate Not staged group", () => {
    setup({ model: buildBuyerQuestionMap(RAW) });
    expect(screen.getByRole("region", { name: "Problem Awareness, 1 questions" })).toBeInTheDocument();
    const unstaged = screen.getByRole("region", { name: "Not staged, 1 questions" });
    expect(within(unstaged).getByRole("button", { name: /Do I need a permit\?/ })).toBeInTheDocument();
  });

  it("omits the Not staged group when every question has a stage", () => {
    setup({ model: buildBuyerQuestionMap({ ...RAW, questions: RAW.questions.slice(0, 2) }) });
    expect(screen.queryByRole("region", { name: /Not staged/ })).not.toBeInTheDocument();
  });

  it("selects a question from the keyboard-focusable node and labels a proposed link", () => {
    setup({ model: buildBuyerQuestionMap(RAW) });
    const node = screen.getByRole("button", { name: /How much does a roof cost\?/ });
    expect(node).toHaveAttribute("aria-pressed", "false");
    expect(node).toHaveTextContent("Unanswered");
    expect(node).toHaveTextContent("Evidence: Heard · 1 page");

    fireEvent.click(node);
    expect(node).toHaveAttribute("aria-pressed", "true");

    const detail = screen.getByRole("complementary", { name: "Question details" });
    expect(within(detail).getByText("No page covers price.")).toBeInTheDocument();
    expect(within(detail).getByText("Candidate")).toBeInTheDocument();
    expect(within(detail).getByText("Proposed")).toBeInTheDocument();
    expect(within(detail).getByText("https://example.test/roof")).toBeInTheDocument();
    expect(within(detail).getAllByText("Not recorded").length).toBeGreaterThan(0);

    const pages = screen.getByRole("region", { name: "Pages" });
    expect(within(pages).getByText("Proposed")).toBeInTheDocument();
    const services = screen.getByRole("region", { name: "Services" });
    expect(within(services).getByText("Verified")).toBeInTheDocument();
  });

  it("keeps the selection and the search filter when switching to the table", () => {
    setup({ model: buildBuyerQuestionMap(RAW) });
    fireEvent.click(screen.getByRole("button", { name: /How much does a roof cost\?/ }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search question text" }), { target: { value: "roof" } });
    expect(screen.queryByRole("button", { name: /Is metal better/ })).not.toBeInTheDocument();

    const tab = screen.getByRole("tab", { name: "Table" });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);

    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByRole("button", { name: "How much does a roof cost?" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("searchbox", { name: "Search question text" })).toHaveValue("roof");
    expect(screen.getByRole("complementary", { name: "Question details" })).toHaveTextContent(
      "How much does a roof cost?",
    );
    expect(count("unknown")).toBe("0");
    expect(count("unanswered")).toBe("1");
  });

  it("keeps Customer fit available before any questions are added", () => {
    setup({ model: buildBuyerQuestionMap({ ...RAW, questions: [] }) });
    const tab = screen.getByRole("tab", { name: "Customer fit" });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    expect(screen.getByRole("region", { name: "Customer Fit Map" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add situation" })).not.toBeInTheDocument();
  });

  it("prepares briefs for gaps and separates unevaluated comparisons", () => {
    setup({ model: buildBuyerQuestionMap(RAW) });
    const tab = screen.getByRole("tab", { name: "Content plan" });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    const plan = screen.getByRole("region", { name: "Verified Answer Content Plan" });
    expect(within(plan).getByText("1 open · 2 awaiting a coverage check")).toBeInTheDocument();
    expect(within(plan).getByRole("combobox", { name: /Format for Is metal/ })).toHaveValue("Comparison");
    expect(within(plan).getByRole("button", { name: "Download briefs (1)" })).toBeEnabled();
    fireEvent.change(within(plan).getByRole("combobox", { name: "Filter by format" }), { target: { value: "Comparison" } });
    expect(within(plan).getByRole("button", { name: "Download briefs (0)" })).toBeDisabled();
    fireEvent.click(within(plan).getByRole("button", { name: "Is metal better than shingles?" }));
    expect(screen.getByRole("complementary", { name: "Question details" })).toHaveTextContent("Is metal better");
  });

  it("offers no create, edit or delete controls", () => {
    setup({ model: buildBuyerQuestionMap(RAW) });
    expect(screen.queryByRole("button", { name: /add|new|create|edit|delete|remove|save/i })).not.toBeInTheDocument();
  });
});
