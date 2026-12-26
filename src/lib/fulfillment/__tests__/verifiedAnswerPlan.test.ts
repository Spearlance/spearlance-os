import { describe, expect, it } from "vitest";
import type { BuyerQuestionMapModel, QuestionNode } from "../buyerQuestionMap";
import type { CustomerFitScenario } from "../customerFitMap";
import { brief, buildAnswerPlan } from "../verifiedAnswerPlan";

const model = { pageById: new Map([["p", { url: "/roof/" }]]) } as BuyerQuestionMapModel;
const question = (text: string, fields: Partial<QuestionNode> = {}) => ({
  id: "q", text, coverage: "partial", pageLinks: [], serviceLinks: [], marketLinks: [], ...fields,
}) as QuestionNode;
const scenario = {
  client_id: "client", question_id: "q", alternatives: "Repair instead", evidence: "Owner call",
  budget: "From $500", confirmed_by: "Owner", verified_at: "2026-12-18",
} as CustomerFitScenario;

describe("Verified Answer Content Plan", () => {
  it("keeps coverage checks separate, omits archived and covered questions and labels proposed links", () => {
    const questions = [
      question("Roof vs repair?", { id: "a", coverage: "unknown" }),
      question("Which roof?", { id: "b", coverage: "adequate" }),
      question("How much?", { id: "c", status: "archived" }),
      question("Should I replace a roof?", {
        pageLinks: [{ pageId: "p", relationType: "candidate", relationState: "proposed" }],
      }),
    ];
    const plan = buildAnswerPlan("client", model, questions, []);
    expect(plan.map(i => [i.format, i.reviewCoverage])).toEqual([["Decision guide", false], ["Comparison", true]]);
    expect(brief(plan[0], model)).toContain("Candidate page • /roof/");
    expect(brief(plan[1], model)).toContain("Check coverage");
  });

  it("uses only confirmed details linked to this client's exact question", () => {
    const [item] = buildAnswerPlan("client", model, [question("Can you help?")], [
      scenario,
      { ...scenario, verified_at: null, budget: "Unconfirmed", owner_question: "What is the minimum?" },
      { ...scenario, question_id: null, budget: "Unlinked" },
      { ...scenario, question_id: "other", budget: "Unrelated" },
      { ...scenario, client_id: "other", budget: "Private" },
    ]);
    const text = brief(item, model);
    expect(text).toContain("Decision guide");
    expect(text).toContain("Repair instead");
    expect(text).toContain("Owner call");
    expect(text).toContain("From $500");
    expect(text).toContain("What is the minimum?");
    expect(text).not.toMatch(/Unconfirmed|Unlinked|Unrelated|Private/);
    expect(brief(item, model, "Comparison")).toContain("equal terms");
  });
});
