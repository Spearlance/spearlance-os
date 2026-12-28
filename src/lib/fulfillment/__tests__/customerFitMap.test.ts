import { describe, expect, it } from "vitest";
import { fitDraft, fitValues, groupFitRows, type CustomerFitScenario } from "../customerFitMap";

const row: CustomerFitScenario = {
  ...fitDraft(), id: "fit1", client_id: "a", updated_at: "2026-12-20T00:00:00Z", question_id: "q1",
  service: "Cabinet painting", segment: "Owners", situation: "What if the cabinet doors are warped?",
  ideal_fit: "Level doors", exclusions: "Severe damage", limits: "Service area", budget: "Quote after inspection",
  alternatives: "Replace damaged doors", evidence: "Reviewed with owner on December 20",
  confirmed_by: "Alex", verified_at: "2026-12-20T00:00:00Z",
};

describe("Customer Fit Map", () => {
  it("allows an incomplete draft but requires substantive details to record owner confirmation", () => {
    const draft = { ...fitDraft(), service: "  Repairs  ", situation: " Small leak ", confirmed_by: "Alex" };
    expect(fitValues(draft, false)).toMatchObject({ service: "Repairs", confirmed_by: "", verified_at: null });
    for (const field of ["Good fit", "When to pass", "Service limits", "Budget", "alternatives", "Evidence"]) {
      expect(() => fitValues(draft, true)).toThrow(field);
    }
    expect(() => fitValues({ ...draft, situation: " " }, false)).toThrow("Customer situation");
  });

  it("requires fresh confirmation on edit, keeping question linkage and omitting server-managed columns", () => {
    const draft = fitDraft(row);
    expect(draft.confirmed_by).toBe("");
    expect(() => fitValues(draft, true)).toThrow("Owner name");
    const payload = fitValues({ ...draft, confirmed_by: " Alex " }, true);
    expect(payload).toMatchObject({ question_id: "q1", confirmed_by: "Alex", verified_at: expect.any(String) });
    expect(payload).not.toHaveProperty("client_id");
    expect(payload).not.toHaveProperty("updated_at");
    expect(payload).not.toHaveProperty("id");
  });

  it("filters on alternatives and regroups without making up audience details", () => {
    const other = { ...row, segment: "", alternatives: "Wait" };
    expect(groupFitRows([row, other], "segment", "REPLACE")).toEqual([["Owners", [row]]]);
    expect(groupFitRows([other], "segment", "")[0][0]).toBe("Audience unspecified");
    expect(groupFitRows([row, other], "service", "")).toEqual([[row.service, [row, other]]]);
  });
});
