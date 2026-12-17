/**
 * Buyer Question Map: one normalized, read-only model built from the rows the
 * database returns. The map, the table and the detail panel all read this
 * model. Links between questions, pages, services and markets come only from
 * the persisted join rows; nothing here infers a link from text.
 */
import type { Tables } from "@/integrations/supabase/types";

export const COVERAGE_STATES = ["unknown", "unanswered", "partial", "adequate", "needs_review"] as const;
export type CoverageState = (typeof COVERAGE_STATES)[number];

/** "unknown" means no evaluation exists. It is not a gap. */
export const COVERAGE_LABELS: Record<CoverageState, string> = {
  unknown: "Not evaluated",
  unanswered: "Unanswered",
  partial: "Partial",
  adequate: "Adequate",
  needs_review: "Needs review",
};

export const COVERAGE_DESCRIPTIONS: Record<CoverageState, string> = {
  unknown: "No evaluation has been recorded. This is not a confirmed gap.",
  unanswered: "Evaluated: the site does not answer this question.",
  partial: "Evaluated: the site answers this question in part.",
  adequate: "Evaluated: the site answers this question.",
  needs_review: "The latest evaluation is flagged for review.",
};

export const EVIDENCE_TYPES = ["heard", "searched", "community", "inferred"] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const EVIDENCE_LABELS: Record<EvidenceType, string> = {
  heard: "Heard",
  searched: "Searched",
  community: "Community",
  inferred: "Inferred",
};

export const NO_EVIDENCE_LABEL = "No evidence";

export type RelationState = "verified" | "proposed";
export const RELATION_STATE_LABELS: Record<RelationState, string> = {
  verified: "Verified",
  proposed: "Proposed",
};

export type PageRelationType = "answers" | "partially_answers" | "candidate";
export const PAGE_RELATION_LABELS: Record<PageRelationType, string> = {
  answers: "Answers",
  partially_answers: "Partially answers",
  candidate: "Candidate",
};

export const NOT_RECORDED = "Not recorded";
export const UNSTAGED_KEY = "__unstaged";
export const UNSTAGED_LABEL = "Not staged";
/** Filter value meaning "questions with no evidence rows". */
export const NO_EVIDENCE_KEY = "__none";

export type StageRow = Tables<"buyer_journey_stages">;
export type QuestionRow = Tables<"buyer_question_current">;
export type QuestionPageRow = Pick<
  Tables<"buyer_question_pages">,
  "question_id" | "page_id" | "relation_type" | "relation_state"
> & { answer_format?: string | null; answer_locator?: string | null };
export type QuestionServiceRow = Pick<Tables<"buyer_question_services">, "question_id" | "service_id" | "relation_state">;
export type QuestionServiceAreaRow = Pick<
  Tables<"buyer_question_service_areas">,
  "question_id" | "service_area_id" | "relation_state"
>;
export type PageRow = Pick<
  Tables<"website_pages">,
  | "id"
  | "page_title"
  | "h1"
  | "url"
  | "page_path"
  | "http_status"
  | "index_status"
  | "content_status"
  | "page_type"
  | "verification_status"
>;
export type ServiceRow = Pick<Tables<"services">, "id" | "name" | "slug" | "status">;
export type ServiceAreaRow = Pick<Tables<"service_areas">, "id" | "name" | "market_type" | "region" | "status">;

/** Everything the hook fetches for one client, untouched. */
export interface BuyerQuestionMapRaw {
  stages: StageRow[];
  questions: QuestionRow[];
  questionPages: QuestionPageRow[];
  questionServices: QuestionServiceRow[];
  questionServiceAreas: QuestionServiceAreaRow[];
  pages: PageRow[];
  services: ServiceRow[];
  serviceAreas: ServiceAreaRow[];
}

export interface PageLink {
  answerFormat?: string;
  answerLocator?: string;
  pageId: string;
  relationType: PageRelationType;
  relationState: RelationState;
}
export interface ServiceLink {
  serviceId: string;
  relationState: RelationState;
}
export interface MarketLink {
  marketId: string;
  relationState: RelationState;
}

export interface QuestionNode {
  id: string;
  text: string;
  /** Lower-cased text used by the search filter. */
  searchText: string;
  stageKey: string | null;
  stageLabel: string;
  stageOrder: number;
  clientStageText: string | null;
  intent: string | null;
  topic: string | null;
  priority: "low" | "medium" | "high" | null;
  status: string | null;
  locale: string | null;
  coverage: CoverageState;
  answerScore: number | null;
  evaluationRationale: string | null;
  currentAnswer: string | null;
  recommendedAnswer: string | null;
  lastEvaluatedAt: string | null;
  evaluationMethod: string | null;
  evaluationMethodVersion: string | null;
  evidenceCount: number;
  evidenceType: EvidenceType | null;
  lastObservedOn: string | null;
  dataSource: string | null;
  verificationStatus: string | null;
  lastVerifiedAt: string | null;
  /** When the question itself last changed. A form sends it back so a newer change is never overwritten. */
  updatedAt: string | null;
  pageLinks: PageLink[];
  serviceLinks: ServiceLink[];
  marketLinks: MarketLink[];
}

export interface PageNode {
  id: string;
  title: string | null;
  url: string | null;
  httpStatus: number | null;
  indexStatus: string | null;
  contentStatus: string | null;
  pageType: string | null;
  verificationStatus: string | null;
  /** Questions linked to this page through buyer_question_pages. */
  questionIds: string[];
}

export interface ServiceNode {
  id: string;
  name: string;
  status: string | null;
  questionIds: string[];
  questionIdSet: Set<string>;
}

export interface MarketNode {
  id: string;
  name: string;
  marketType: string | null;
  region: string | null;
  status: string | null;
  questionIds: string[];
  questionIdSet: Set<string>;
}

export interface StageGroup {
  key: string;
  label: string;
  description: string | null;
  sortOrder: number;
  questionIds: string[];
}

export interface BuyerQuestionMapModel {
  stages: StageGroup[];
  /** Questions with no stage, or a stage key that is not in the stage table. */
  unstagedQuestionIds: string[];
  questions: QuestionNode[];
  questionById: Map<string, QuestionNode>;
  /** Only pages, services and markets that a join row points at. One entry each. */
  pages: PageNode[];
  pageById: Map<string, PageNode>;
  services: ServiceNode[];
  serviceById: Map<string, ServiceNode>;
  markets: MarketNode[];
  marketById: Map<string, MarketNode>;
  coverageCounts: Record<CoverageState, number>;
  total: number;
}

const COVERAGE_SET = new Set<string>(COVERAGE_STATES);
const EVIDENCE_SET = new Set<string>(EVIDENCE_TYPES);
const PAGE_RELATION_SET = new Set<string>(["answers", "partially_answers", "candidate"]);
const PRIORITY_SET = new Set<string>(["low", "medium", "high"]);

/** Anything that is not a known state is "unknown": never a gap by default. */
export function toCoverageState(value: string | null | undefined): CoverageState {
  return value && COVERAGE_SET.has(value) ? (value as CoverageState) : "unknown";
}

/** A join row is only "verified" when it says so. */
function toRelationState(value: string | null | undefined): RelationState {
  return value === "verified" ? "verified" : "proposed";
}

function toPageRelationType(value: string | null | undefined): PageRelationType {
  return value && PAGE_RELATION_SET.has(value) ? (value as PageRelationType) : "candidate";
}

export function emptyCoverageCounts(): Record<CoverageState, number> {
  return { unknown: 0, unanswered: 0, partial: 0, adequate: 0, needs_review: 0 };
}

export function countCoverage(questions: readonly QuestionNode[]): Record<CoverageState, number> {
  const counts = emptyCoverageCounts();
  for (const q of questions) counts[q.coverage] += 1;
  return counts;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * Pure and linear in the number of rows. Join rows whose question or target
 * was not returned (for example hidden by RLS) are dropped rather than shown
 * as dangling links.
 */
export function buildBuyerQuestionMap(raw: BuyerQuestionMapRaw): BuyerQuestionMapModel {
  const stages: StageGroup[] = [...raw.stages]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => ({
      key: s.key,
      label: s.label,
      description: s.description ?? null,
      sortOrder: s.sort_order,
      questionIds: [],
    }));
  const stageByKey = new Map(stages.map((s) => [s.key, s]));

  const questions: QuestionNode[] = [];
  const questionById = new Map<string, QuestionNode>();
  const unstagedQuestionIds: string[] = [];
  const coverageCounts = emptyCoverageCounts();

  for (const row of raw.questions) {
    if (!row.id || questionById.has(row.id)) continue;
    const stage = row.stage_key ? stageByKey.get(row.stage_key) : undefined;
    const text = row.question_text ?? "";
    const node: QuestionNode = {
      id: row.id,
      text,
      searchText: text.toLowerCase(),
      stageKey: stage ? stage.key : null,
      stageLabel: stage ? stage.label : UNSTAGED_LABEL,
      stageOrder: stage ? stage.sortOrder : Number.MAX_SAFE_INTEGER,
      clientStageText: row.client_stage_text ?? null,
      intent: row.intent ?? null,
      topic: row.topic ?? null,
      priority: row.priority && PRIORITY_SET.has(row.priority) ? (row.priority as QuestionNode["priority"]) : null,
      status: row.status ?? null,
      locale: row.locale ?? null,
      coverage: toCoverageState(row.coverage_state),
      answerScore: row.answer_score ?? null,
      evaluationRationale: row.evaluation_rationale ?? null,
      currentAnswer: row.current_answer ?? null,
      recommendedAnswer: row.recommended_answer ?? null,
      lastEvaluatedAt: row.last_evaluated_at ?? null,
      evaluationMethod: row.evaluation_method ?? null,
      evaluationMethodVersion: row.evaluation_method_version ?? null,
      evidenceCount: row.evidence_count ?? 0,
      evidenceType:
        row.strongest_evidence_type && EVIDENCE_SET.has(row.strongest_evidence_type)
          ? (row.strongest_evidence_type as EvidenceType)
          : null,
      lastObservedOn: row.last_observed_on ?? null,
      dataSource: row.data_source ?? null,
      verificationStatus: row.verification_status ?? null,
      lastVerifiedAt: row.last_verified_at ?? null,
      updatedAt: row.updated_at ?? null,
      pageLinks: [],
      serviceLinks: [],
      marketLinks: [],
    };
    questions.push(node);
    questionById.set(node.id, node);
    coverageCounts[node.coverage] += 1;
    if (stage) stage.questionIds.push(node.id);
    else unstagedQuestionIds.push(node.id);
  }

  const pageRowById = new Map(raw.pages.map((p) => [p.id, p]));
  const serviceRowById = new Map(raw.services.map((s) => [s.id, s]));
  const areaRowById = new Map(raw.serviceAreas.map((a) => [a.id, a]));

  const pageById = new Map<string, PageNode>();
  const serviceById = new Map<string, ServiceNode>();
  const marketById = new Map<string, MarketNode>();

  for (const link of raw.questionPages) {
    const question = questionById.get(link.question_id);
    const row = pageRowById.get(link.page_id);
    if (!question || !row) continue;
    let page = pageById.get(row.id);
    if (!page) {
      page = {
        id: row.id,
        title: row.page_title || row.h1 || null,
        url: row.url || row.page_path || null,
        httpStatus: row.http_status ?? null,
        indexStatus: row.index_status ?? null,
        contentStatus: row.content_status ?? null,
        pageType: row.page_type ?? null,
        verificationStatus: row.verification_status ?? null,
        questionIds: [],
      };
      pageById.set(page.id, page);
    }
    if (question.pageLinks.some((l) => l.pageId === page.id)) continue;
    question.pageLinks.push({
      ...(link.answer_format && { answerFormat: link.answer_format }),
      ...(link.answer_locator && { answerLocator: link.answer_locator }),
      pageId: page.id,
      relationType: toPageRelationType(link.relation_type),
      relationState: toRelationState(link.relation_state),
    });
    page.questionIds.push(question.id);
  }

  for (const link of raw.questionServices) {
    const question = questionById.get(link.question_id);
    const row = serviceRowById.get(link.service_id);
    if (!question || !row) continue;
    let service = serviceById.get(row.id);
    if (!service) {
      service = { id: row.id, name: row.name, status: row.status ?? null, questionIds: [], questionIdSet: new Set() };
      serviceById.set(service.id, service);
    }
    if (service.questionIdSet.has(question.id)) continue;
    question.serviceLinks.push({ serviceId: service.id, relationState: toRelationState(link.relation_state) });
    service.questionIds.push(question.id);
    service.questionIdSet.add(question.id);
  }

  for (const link of raw.questionServiceAreas) {
    const question = questionById.get(link.question_id);
    const row = areaRowById.get(link.service_area_id);
    if (!question || !row) continue;
    let market = marketById.get(row.id);
    if (!market) {
      market = {
        id: row.id,
        name: row.name,
        marketType: row.market_type ?? null,
        region: row.region ?? null,
        status: row.status ?? null,
        questionIds: [],
        questionIdSet: new Set(),
      };
      marketById.set(market.id, market);
    }
    if (market.questionIdSet.has(question.id)) continue;
    question.marketLinks.push({ marketId: market.id, relationState: toRelationState(link.relation_state) });
    market.questionIds.push(question.id);
    market.questionIdSet.add(question.id);
  }

  const pages = [...pageById.values()].sort((a, b) =>
    (a.title ?? a.url ?? "").localeCompare(b.title ?? b.url ?? ""),
  );
  const services = [...serviceById.values()].sort(byName);
  const markets = [...marketById.values()].sort(byName);

  return {
    stages,
    unstagedQuestionIds,
    questions,
    questionById,
    pages,
    pageById,
    services,
    serviceById,
    markets,
    marketById,
    coverageCounts,
    total: questions.length,
  };
}

export interface BuyerQuestionFilters {
  search: string;
  /** A stage key, UNSTAGED_KEY, or "all". */
  stage: string;
  coverage: CoverageState | "all";
  /** An evidence type, NO_EVIDENCE_KEY, or "all". */
  evidence: string;
  serviceId: string;
  marketId: string;
}

export const ALL = "all";

export const EMPTY_FILTERS: BuyerQuestionFilters = {
  search: "",
  stage: ALL,
  coverage: ALL,
  evidence: ALL,
  serviceId: ALL,
  marketId: ALL,
};

export function hasActiveFilters(f: BuyerQuestionFilters): boolean {
  return (
    f.search.trim() !== "" ||
    f.stage !== ALL ||
    f.coverage !== ALL ||
    f.evidence !== ALL ||
    f.serviceId !== ALL ||
    f.marketId !== ALL
  );
}

/**
 * One pass over the questions. Service and market filters test membership in
 * the sets built from the join rows, so a question linked to several services
 * is returned once under each of them and never duplicated.
 */
export function filterQuestions(model: BuyerQuestionMapModel, filters: BuyerQuestionFilters): QuestionNode[] {
  if (!hasActiveFilters(filters)) return model.questions;
  const needle = filters.search.trim().toLowerCase();
  const serviceSet =
    filters.serviceId === ALL ? null : (model.serviceById.get(filters.serviceId)?.questionIdSet ?? new Set<string>());
  const marketSet =
    filters.marketId === ALL ? null : (model.marketById.get(filters.marketId)?.questionIdSet ?? new Set<string>());

  return model.questions.filter((q) => {
    if (filters.stage !== ALL) {
      if (filters.stage === UNSTAGED_KEY ? q.stageKey !== null : q.stageKey !== filters.stage) return false;
    }
    if (filters.coverage !== ALL && q.coverage !== filters.coverage) return false;
    if (filters.evidence !== ALL) {
      if (filters.evidence === NO_EVIDENCE_KEY ? q.evidenceType !== null : q.evidenceType !== filters.evidence) {
        return false;
      }
    }
    if (serviceSet && !serviceSet.has(q.id)) return false;
    if (marketSet && !marketSet.has(q.id)) return false;
    if (needle && !q.searchText.includes(needle)) return false;
    return true;
  });
}

export interface LinkedEntities {
  pages: PageNode[];
  services: ServiceNode[];
  markets: MarketNode[];
}

/** The pages, services and markets linked to the given questions, each once, in model order. */
export function linkedEntities(model: BuyerQuestionMapModel, questions: readonly QuestionNode[]): LinkedEntities {
  if (questions === model.questions) {
    return { pages: model.pages, services: model.services, markets: model.markets };
  }
  const pageIds = new Set<string>();
  const serviceIds = new Set<string>();
  const marketIds = new Set<string>();
  for (const q of questions) {
    for (const l of q.pageLinks) pageIds.add(l.pageId);
    for (const l of q.serviceLinks) serviceIds.add(l.serviceId);
    for (const l of q.marketLinks) marketIds.add(l.marketId);
  }
  return {
    pages: model.pages.filter((p) => pageIds.has(p.id)),
    services: model.services.filter((s) => serviceIds.has(s.id)),
    markets: model.markets.filter((m) => marketIds.has(m.id)),
  };
}

export type SortKey = "question" | "stage" | "coverage" | "evidence" | "pages" | "priority";
export type SortDirection = "asc" | "desc";

const COVERAGE_ORDER: Record<CoverageState, number> = {
  unanswered: 0,
  partial: 1,
  needs_review: 2,
  adequate: 3,
  unknown: 4,
};
const EVIDENCE_ORDER: Record<string, number> = { heard: 0, searched: 1, community: 2, inferred: 3 };
const PRIORITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** Returns a new sorted array. Ties fall back to question text so the order is stable. */
export function sortQuestions(
  questions: readonly QuestionNode[],
  key: SortKey,
  direction: SortDirection,
): QuestionNode[] {
  const rank = (q: QuestionNode): number | string => {
    switch (key) {
      case "question":
        return q.searchText;
      case "stage":
        return q.stageOrder;
      case "coverage":
        return COVERAGE_ORDER[q.coverage];
      case "evidence":
        return q.evidenceType ? EVIDENCE_ORDER[q.evidenceType] : 4;
      case "pages":
        return q.pageLinks.length;
      case "priority":
        return q.priority ? PRIORITY_ORDER[q.priority] : 3;
    }
  };
  const sign = direction === "asc" ? 1 : -1;
  return [...questions]
    .map((q) => ({ q, r: rank(q) }))
    .sort((a, b) => {
      const primary =
        typeof a.r === "string" || typeof b.r === "string"
          ? String(a.r).localeCompare(String(b.r))
          : (a.r as number) - (b.r as number);
      if (primary !== 0) return primary * sign;
      return a.q.searchText.localeCompare(b.q.searchText);
    })
    .map((x) => x.q);
}

/** Turns a stored key such as "provider_reported" into "Provider reported". */
export function humanize(value: string | null | undefined): string {
  if (!value) return NOT_RECORDED;
  const text = value.replace(/_/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : NOT_RECORDED;
}

export function orNotRecorded(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return NOT_RECORDED;
  const text = String(value).trim();
  return text === "" ? NOT_RECORDED : text;
}

/** Date-only display in UTC so a stored date never shifts by a day. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return NOT_RECORDED;
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return NOT_RECORDED;
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}
