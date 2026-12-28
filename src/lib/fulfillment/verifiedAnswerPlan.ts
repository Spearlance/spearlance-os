import { COVERAGE_LABELS, formatDate, type BuyerQuestionMapModel, type QuestionNode } from "./buyerQuestionMap";
import type { CustomerFitScenario } from "./customerFitMap";

export const FORMATS = ["Comparison", "Decision guide", "Direct answer"] as const;
export type AnswerFormat = (typeof FORMATS)[number];

// These are editorial suggestions only. Wording never establishes coverage,
// confirms a claim or creates a relationship between two records.
function suggestFormat(q: QuestionNode, hasFit: boolean): AnswerFormat {
  if (/\b(vs|versus|compared?|comparing|comparison|difference[s]? between|alternatives?|better than|instead of|choose between|pros and cons|or)\b/i.test(q.text)) {
    return "Comparison";
  }
  if (hasFit || /\b(should|which|worth|when (do|to|is|can)|do (i|we) need|right for|good fit|qualify|budget|afford|minimum|myself|diy|hire|best for)\b/i.test(q.text)) {
    return "Decision guide";
  }
  return "Direct answer";
}

export const INSTRUCTIONS: Record<AnswerFormat, string> = {
  Comparison: "Compare scope, cost, timing and limits on equal terms. Say when each option wins, disclose the publisher’s interest and avoid self-rankings. Check named providers against their own current pages.",
  "Decision guide": "Start with the buyer’s situation. Explain who benefits, who should look elsewhere, relevant budgets and limits, a realistic alternative and the next step.",
  "Direct answer": "Answer the question directly. Include the conditions that change the answer and a practical next step.",
};

export interface PlanItem {
  question: QuestionNode;
  format: AnswerFormat;
  reviewCoverage: boolean;
  links: string[];
  fit: CustomerFitScenario[];
}

export function buildAnswerPlan(
  clientId: string,
  model: BuyerQuestionMapModel,
  questions: readonly QuestionNode[],
  scenarios: readonly CustomerFitScenario[],
): PlanItem[] {
  const byQuestion = new Map<string, CustomerFitScenario[]>();
  for (const row of scenarios) {
    if (row.client_id !== clientId || !row.question_id) continue;
    const group = byQuestion.get(row.question_id) ?? [];
    group.push(row);
    byQuestion.set(row.question_id, group);
  }

  const items: PlanItem[] = [];
  for (const q of questions) {
    if (q.status === "archived" || q.coverage === "adequate") continue;
    const fit = byQuestion.get(q.id) ?? [];
    const format = suggestFormat(q, fit.length > 0);
    const reviewCoverage = q.coverage !== "partial" && q.coverage !== "unanswered";
    if (reviewCoverage && format === "Direct answer") continue;

    const links = q.pageLinks.flatMap((link) => {
      const page = model.pageById.get(link.pageId);
      if (!page) return [];
      const state = link.relationState === "verified" && link.relationType !== "candidate"
        ? "Linked page" : "Candidate page";
      return [state + " • " + (page.url || page.title || page.id)];
    });
    items.push({ question: q, format, reviewCoverage, links, fit });
  }

  return items.sort((a, b) => Number(a.reviewCoverage) - Number(b.reviewCoverage));
}

export function placementFor(item: PlanItem, format: AnswerFormat): string {
  let placement = "Check existing pages before proposing a new article.";
  if (item.reviewCoverage) placement = "Check coverage before planning any changes.";
  else if (item.links.length) placement = "Review the linked pages for an update.";
  else if (format === "Direct answer") placement = "Check the service page for an FAQ.";
  return placement;
}

function fitNotes(s: CustomerFitScenario): string[] {
  if (!s.verified_at) return ["Awaiting owner confirmation.", s.owner_question].filter(Boolean);
  return [
    [s.segment, s.service, s.situation].filter(Boolean).join(" • "),
    "Confirmed by " + s.confirmed_by + " on " + formatDate(s.verified_at),
    "Good fit • " + (s.ideal_fit || "Ask the owner"),
    "Exclusions • " + (s.exclusions || "Ask the owner"),
    "Limits • " + (s.limits || "Ask the owner"),
    "Budget • " + (s.budget || "Ask the owner"),
    "Alternatives • " + (s.alternatives || "Ask the owner"),
    "Evidence • " + (s.evidence || "Check the source"),
    s.owner_question && "Open question • " + s.owner_question,
  ].filter(Boolean);
}

export function brief(item: PlanItem, model: BuyerQuestionMapModel, format: AnswerFormat = item.format): string {
  const q = item.question;
  const services = q.serviceLinks.filter(l => l.relationState === "verified").map(l => model.serviceById.get(l.serviceId)?.name);
  const markets = q.marketLinks.filter(l => l.relationState === "verified").map(l => model.marketById.get(l.marketId)?.name);
  return [
    q.text,
    [format, COVERAGE_LABELS[q.coverage], ...services, ...markets].filter(Boolean).join(" • "),
    placementFor(item, format),
    ...item.links,
    INSTRUCTIONS[format],
    ...(item.fit.length ? item.fit.flatMap(fitNotes) : ["No linked scenario. Confirm fit, budget, limitations and alternatives with the owner."]),
    "Cite a dated primary source beside each claim. Hold unconfirmed details for owner review. Obtain any required professional review before publication.",
    "Buyer question ID • " + q.id,
  ].join("\n");
}
