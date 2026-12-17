import { describe, it, expect } from "vitest";
import {
  EMPTY_FILTERS,
  NOT_RECORDED,
  NO_EVIDENCE_KEY,
  UNSTAGED_KEY,
  buildBuyerQuestionMap,
  countCoverage,
  filterQuestions,
  formatDate,
  humanize,
  linkedEntities,
  orNotRecorded,
  sortQuestions,
  toCoverageState,
  type BuyerQuestionMapRaw,
  type QuestionRow,
} from "../buyerQuestionMap";

const STAGES = [
  { key: "post_purchase", label: "Post-Purchase", description: null, sort_order: 5 },
  { key: "problem_awareness", label: "Problem Awareness", description: "Notices a problem.", sort_order: 1 },
  { key: "solution_discovery", label: "Solution Discovery", description: null, sort_order: 2 },
  { key: "provider_comparison", label: "Provider Comparison", description: null, sort_order: 3 },
  { key: "purchase_decision", label: "Purchase Decision", description: null, sort_order: 4 },
];

function question(id: string, overrides: Partial<QuestionRow> = {}): QuestionRow {
  return {
    id,
    client_id: "c1",
    question_text: `Question ${id}`,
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
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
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

function page(id: string, title: string) {
  return {
    id,
    page_title: title,
    h1: null,
    url: `https://example.test/${id}`,
    page_path: `/${id}`,
    http_status: 200,
    index_status: "indexed",
    content_status: null,
    page_type: null,
    verification_status: null,
  };
}

function fixture(): BuyerQuestionMapRaw {
  return {
    stages: STAGES,
    questions: [
      question("q1", { coverage_state: "adequate", strongest_evidence_type: "heard", evidence_count: 2 }),
      question("q2", { coverage_state: "unanswered", stage_key: "solution_discovery", strongest_evidence_type: "searched", evidence_count: 1 }),
      question("q3", { coverage_state: "unknown", stage_key: "solution_discovery" }),
      question("q4", { coverage_state: "unknown", stage_key: null, client_stage_text: "Just looking" }),
      question("q5", { coverage_state: "partial", stage_key: "purchase_decision", question_text: "How much does a Roof cost?" }),
      question("q6", { coverage_state: "needs_review", stage_key: "retired_stage" }),
    ],
    questionPages: [
      { question_id: "q1", page_id: "p1", relation_type: "answers", relation_state: "verified" },
      { question_id: "q2", page_id: "p1", relation_type: "candidate", relation_state: "proposed" },
      { question_id: "q5", page_id: "p1", relation_type: "partially_answers", relation_state: "verified" },
      { question_id: "q5", page_id: "p2", relation_type: "candidate", relation_state: "proposed" },
      // Dangling rows: unknown question, unknown page. Neither may create a link.
      { question_id: "missing", page_id: "p2", relation_type: "answers", relation_state: "verified" },
      { question_id: "q3", page_id: "missing", relation_type: "answers", relation_state: "verified" },
    ],
    questionServices: [
      { question_id: "q1", service_id: "s1", relation_state: "verified" },
      { question_id: "q1", service_id: "s2", relation_state: "proposed" },
      { question_id: "q5", service_id: "s2", relation_state: "verified" },
    ],
    questionServiceAreas: [
      { question_id: "q1", service_area_id: "m1", relation_state: "verified" },
      { question_id: "q2", service_area_id: "m1", relation_state: "proposed" },
      { question_id: "q2", service_area_id: "m2", relation_state: "verified" },
    ],
    pages: [page("p1", "Roof repair"), page("p2", "Pricing"), page("p3", "Never linked")],
    services: [
      { id: "s1", name: "Roofing", slug: "roofing", status: "active" },
      { id: "s2", name: "Additions", slug: "additions", status: "active" },
      { id: "s3", name: "Never linked", slug: null, status: null },
    ],
    serviceAreas: [
      { id: "m1", name: "Concord", market_type: "city", region: "NH", status: "active" },
      { id: "m2", name: "Manchester", market_type: "city", region: "NH", status: "active" },
    ],
  };
}

describe("buildBuyerQuestionMap", () => {
  it("orders stages by sort_order and groups questions under them", () => {
    const model = buildBuyerQuestionMap(fixture());
    expect(model.stages.map((s) => s.key)).toEqual([
      "problem_awareness",
      "solution_discovery",
      "provider_comparison",
      "purchase_decision",
      "post_purchase",
    ]);
    expect(model.stages[0].questionIds).toEqual(["q1"]);
    expect(model.stages[1].questionIds).toEqual(["q2", "q3"]);
    expect(model.stages[2].questionIds).toEqual([]);
  });

  it("counts unknown and unanswered separately, and never counts unknown as a gap", () => {
    const model = buildBuyerQuestionMap(fixture());
    expect(model.coverageCounts).toEqual({ unknown: 2, unanswered: 1, partial: 1, adequate: 1, needs_review: 1 });
    expect(model.total).toBe(6);
    expect(countCoverage(model.questions)).toEqual(model.coverageCounts);
  });

  it("treats a missing or unrecognised coverage value as unknown, not unanswered", () => {
    expect(toCoverageState(null)).toBe("unknown");
    expect(toCoverageState(undefined)).toBe("unknown");
    expect(toCoverageState("something_new")).toBe("unknown");
    expect(toCoverageState("unanswered")).toBe("unanswered");
    const model = buildBuyerQuestionMap({ ...fixture(), questions: [question("x", { coverage_state: null })] });
    expect(model.coverageCounts.unknown).toBe(1);
    expect(model.coverageCounts.unanswered).toBe(0);
  });

  it("puts questions with no stage, or a stage that is not in the stage table, in the unstaged group", () => {
    const model = buildBuyerQuestionMap(fixture());
    expect(model.unstagedQuestionIds).toEqual(["q4", "q6"]);
    const q4 = model.questionById.get("q4")!;
    expect(q4.stageKey).toBeNull();
    expect(q4.stageLabel).toBe("Not staged");
    expect(q4.clientStageText).toBe("Just looking");
    const staged = model.stages.flatMap((s) => s.questionIds);
    expect(staged).not.toContain("q4");
    expect(staged.length + model.unstagedQuestionIds.length).toBe(model.total);
  });

  it("lists a page linked to several questions once, and each question references it", () => {
    const model = buildBuyerQuestionMap(fixture());
    expect(model.pages.filter((p) => p.id === "p1")).toHaveLength(1);
    expect(model.pageById.get("p1")!.questionIds).toEqual(["q1", "q2", "q5"]);
    for (const id of ["q1", "q2", "q5"]) {
      expect(model.questionById.get(id)!.pageLinks.map((l) => l.pageId)).toContain("p1");
    }
    expect(model.pageById.get("p1")).toBe(model.pages.find((p) => p.id === "p1"));
  });

  it("keeps proposed and verified links apart, per link", () => {
    const model = buildBuyerQuestionMap(fixture());
    expect(model.questionById.get("q5")!.pageLinks).toEqual([
      { pageId: "p1", relationType: "partially_answers", relationState: "verified" },
      { pageId: "p2", relationType: "candidate", relationState: "proposed" },
    ]);
    expect(model.questionById.get("q1")!.serviceLinks).toEqual([
      { serviceId: "s1", relationState: "verified" },
      { serviceId: "s2", relationState: "proposed" },
    ]);
    expect(model.questionById.get("q2")!.marketLinks).toEqual([
      { marketId: "m1", relationState: "proposed" },
      { marketId: "m2", relationState: "verified" },
    ]);
  });

  it("does not treat an unrecognised relation state as verified", () => {
    const raw = fixture();
    raw.questionPages = [{ question_id: "q1", page_id: "p1", relation_type: "answers", relation_state: "odd" }];
    expect(buildBuyerQuestionMap(raw).questionById.get("q1")!.pageLinks[0].relationState).toBe("proposed");
  });

  it("creates links only from join rows: no dangling rows, no unlinked entities, nothing inferred from text", () => {
    const raw = fixture();
    raw.questions.push(question("q7", { question_text: "Roof repair in Concord: Roofing prices?" }));
    const model = buildBuyerQuestionMap(raw);
    const q7 = model.questionById.get("q7")!;
    expect(q7.pageLinks).toEqual([]);
    expect(q7.serviceLinks).toEqual([]);
    expect(q7.marketLinks).toEqual([]);
    expect(model.questionById.get("q3")!.pageLinks).toEqual([]);
    expect(model.pageById.get("p2")!.questionIds).toEqual(["q5"]);
    expect(model.pages.map((p) => p.id).sort()).toEqual(["p1", "p2"]);
    expect(model.services.map((s) => s.id).sort()).toEqual(["s1", "s2"]);
  });

  it("ignores duplicate question rows and duplicate join rows", () => {
    const raw = fixture();
    raw.questions.push(question("q1"));
    raw.questionPages.push({ question_id: "q1", page_id: "p1", relation_type: "answers", relation_state: "verified" });
    raw.questionServices.push({ question_id: "q1", service_id: "s1", relation_state: "verified" });
    const model = buildBuyerQuestionMap(raw);
    expect(model.total).toBe(6);
    expect(model.questionById.get("q1")!.pageLinks).toHaveLength(1);
    expect(model.serviceById.get("s1")!.questionIds).toEqual(["q1"]);
  });

  it("handles a client with no data", () => {
    const model = buildBuyerQuestionMap({
      stages: STAGES,
      questions: [],
      questionPages: [],
      questionServices: [],
      questionServiceAreas: [],
      pages: [],
      services: [],
      serviceAreas: [],
    });
    expect(model.total).toBe(0);
    expect(model.stages).toHaveLength(5);
    expect(model.unstagedQuestionIds).toEqual([]);
  });
});

describe("filterQuestions", () => {
  const model = buildBuyerQuestionMap(fixture());
  const ids = (f: Partial<typeof EMPTY_FILTERS>) => filterQuestions(model, { ...EMPTY_FILTERS, ...f }).map((q) => q.id);

  it("returns the model's own array when no filter is set", () => {
    expect(filterQuestions(model, EMPTY_FILTERS)).toBe(model.questions);
  });

  it("filters by service through the join rows, each question once", () => {
    expect(ids({ serviceId: "s1" })).toEqual(["q1"]);
    expect(ids({ serviceId: "s2" })).toEqual(["q1", "q5"]);
    expect(ids({ serviceId: "unknown-service" })).toEqual([]);
  });

  it("shows a question under every market it is linked to, without duplication", () => {
    expect(ids({ marketId: "m1" })).toEqual(["q1", "q2"]);
    expect(ids({ marketId: "m2" })).toEqual(["q2"]);
    const underM1 = filterQuestions(model, { ...EMPTY_FILTERS, marketId: "m1" });
    expect(new Set(underM1).size).toBe(underM1.length);
  });

  it("lists a page once under a service even when several matching questions link to it", () => {
    const underS2 = filterQuestions(model, { ...EMPTY_FILTERS, serviceId: "s2" });
    const lane = linkedEntities(model, underS2);
    expect(lane.pages.map((p) => p.id).sort()).toEqual(["p1", "p2"]);
    expect(lane.services.map((s) => s.id).sort()).toEqual(["s1", "s2"]);
    const underS1 = linkedEntities(model, filterQuestions(model, { ...EMPTY_FILTERS, serviceId: "s1" }));
    expect(underS1.pages.map((p) => p.id)).toEqual(["p1"]);
  });

  it("filters by stage, including the unstaged group", () => {
    expect(ids({ stage: "solution_discovery" })).toEqual(["q2", "q3"]);
    expect(ids({ stage: UNSTAGED_KEY })).toEqual(["q4", "q6"]);
  });

  it("filters unknown and unanswered coverage independently", () => {
    expect(ids({ coverage: "unknown" })).toEqual(["q3", "q4"]);
    expect(ids({ coverage: "unanswered" })).toEqual(["q2"]);
  });

  it("filters by evidence type, including no evidence", () => {
    expect(ids({ evidence: "heard" })).toEqual(["q1"]);
    expect(ids({ evidence: NO_EVIDENCE_KEY })).toEqual(["q3", "q4", "q5", "q6"]);
  });

  it("searches question text without regard to case and combines with other filters", () => {
    expect(ids({ search: "  ROOF " })).toEqual(["q5"]);
    expect(ids({ search: "roof", serviceId: "s1" })).toEqual([]);
  });
});

describe("sortQuestions", () => {
  const model = buildBuyerQuestionMap(fixture());

  it("sorts by stage order with unstaged last, without mutating the input", () => {
    const before = [...model.questions];
    const sorted = sortQuestions(model.questions, "stage", "asc").map((q) => q.id);
    expect(sorted).toEqual(["q1", "q2", "q3", "q5", "q4", "q6"]);
    expect(model.questions).toEqual(before);
  });

  it("sorts by linked page count, descending", () => {
    expect(sortQuestions(model.questions, "pages", "desc")[0].id).toBe("q5");
  });

  it("puts confirmed gaps first and not-evaluated last when sorting by coverage", () => {
    const sorted = sortQuestions(model.questions, "coverage", "asc");
    expect(sorted[0].coverage).toBe("unanswered");
    expect(sorted[sorted.length - 1].coverage).toBe("unknown");
  });
});

describe("display helpers", () => {
  it("never returns a blank for a missing value", () => {
    expect(orNotRecorded(null)).toBe(NOT_RECORDED);
    expect(orNotRecorded("  ")).toBe(NOT_RECORDED);
    expect(orNotRecorded(0)).toBe("0");
    expect(humanize(null)).toBe(NOT_RECORDED);
    expect(humanize("provider_reported")).toBe("Provider reported");
    expect(formatDate(null)).toBe(NOT_RECORDED);
    expect(formatDate("not a date")).toBe(NOT_RECORDED);
    expect(formatDate("2026-12-01")).toBe("Dec 1, 2026");
  });
});

describe("performance", () => {
  function large(count: number): BuyerQuestionMapRaw {
    const stageKeys = [...STAGES.map((s) => s.key), null];
    const coverage = ["unknown", "unanswered", "partial", "adequate", "needs_review"];
    const raw: BuyerQuestionMapRaw = {
      stages: STAGES,
      questions: [],
      questionPages: [],
      questionServices: [],
      questionServiceAreas: [],
      pages: Array.from({ length: 200 }, (_, i) => page(`p${i}`, `Page ${i}`)),
      services: Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, name: `Service ${i}`, slug: null, status: "active" })),
      serviceAreas: Array.from({ length: 30 }, (_, i) => ({
        id: `m${i}`,
        name: `Market ${i}`,
        market_type: "city",
        region: null,
        status: "active",
      })),
    };
    for (let i = 0; i < count; i++) {
      const id = `q${i}`;
      raw.questions.push(
        question(id, { stage_key: stageKeys[i % stageKeys.length], coverage_state: coverage[i % coverage.length] }),
      );
      for (let k = 0; k < 3; k++) {
        raw.questionPages.push({
          question_id: id,
          page_id: `p${(i * 7 + k * 13) % 200}`,
          relation_type: "answers",
          relation_state: k === 0 ? "verified" : "proposed",
        });
      }
      for (let k = 0; k < 2; k++) {
        raw.questionServices.push({ question_id: id, service_id: `s${(i + k * 3) % 20}`, relation_state: "verified" });
        raw.questionServiceAreas.push({
          question_id: id,
          service_area_id: `m${(i + k * 5) % 30}`,
          relation_state: "verified",
        });
      }
    }
    return raw;
  }

  it("builds, filters and sorts a 500-question model quickly", () => {
    const raw = large(500);
    buildBuyerQuestionMap(raw); // warm-up
    const start = performance.now();
    const model = buildBuyerQuestionMap(raw);
    const filtered = filterQuestions(model, { ...EMPTY_FILTERS, serviceId: "s3", search: "question" });
    const lane = linkedEntities(model, filtered);
    sortQuestions(model.questions, "coverage", "asc");
    const elapsed = performance.now() - start;

    expect(model.total).toBe(500);
    expect(model.coverageCounts.unknown).toBe(100);
    expect(model.pages.length).toBeLessThanOrEqual(200);
    expect(filtered.length).toBe(50);
    expect(lane.pages.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(200);
  });

  it("scales roughly linearly: 5,000 questions stay well under a second", () => {
    const raw = large(5000);
    const start = performance.now();
    const model = buildBuyerQuestionMap(raw);
    const elapsed = performance.now() - start;
    expect(model.total).toBe(5000);
    expect(elapsed).toBeLessThan(1000);
  });
});

it("keeps community evidence and placement on its linked page", () => {
  const raw = fixture();
  raw.questions = [question("q1", { strongest_evidence_type: "community", evidence_count: 1 })];
  raw.questionPages = [{ question_id: "q1", page_id: "p1", relation_type: "answers", relation_state: "verified", answer_format: "faq", answer_locator: "Pricing" }];
  const q = buildBuyerQuestionMap(raw).questionById.get("q1")!;
  expect(q.evidenceType).toBe("community");
  expect(q.pageLinks[0]).toMatchObject({ answerFormat: "faq", answerLocator: "Pricing" });
});
