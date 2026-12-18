import { describe, expect, it } from "vitest";
import { exampleConfig, exampleProviders } from "./campaignExample";
import { applyEditorial, editorialOptions } from "./editorial";
import { locationsFromGrid } from "./locations";
import { planInstantlyImport } from "./outreach";
import { firstTouch, instantlyCsv } from "./prospect";
import { collectResearch, researchDecisions } from "./runDiscovery";
import { blankProspect, type Prospect } from "./types";

const p: Prospect = {
  ...blankProspect,
  company: "Example Therapy", domain: "therapy.example", market: "Concord, NH", industry: "Physical therapy",
  email: "alex@therapy.example", first_name: "Alex", expert: "Alex Reed", credentials: "DPT, Owner",
  expert_url: "https://therapy.example/team/alex-reed", scale: "12 clinicians", growth: "Hiring",
  rating: 4.9, reviews: 185, keyword: "physical therapy near me", checked_on: "2025-08-01",
  map_coordinates: locationsFromGrid(43.2022, -71.539, 1400), maps: "X,X,X,X,2,7,X,X,X",
  organic: 8, mentions: 0, prompts: 3, evidence: "https://private.example/log",
  proof: "Example Therapy Group saw more patient inquiries.",
};
const maps = { angle: "maps", action: "maps", opening: "" };
const organic = { angle: "organic", action: "organic", opening: "" };
const ai = { angle: "ai", action: "ai", opening: "" };

describe("Evidence-based editorial selections", () => {
  it("only gives the agent usable findings, matching actions and controlled openings", () => {
    const options = editorialOptions(p);
    expect(options.angles.map(a => a.id)).toEqual(["maps", "organic", "ai"]);
    expect(options.actions.map(a => a.id)).toEqual(options.angles.map(a => a.id));
    expect(JSON.stringify(options)).not.toMatch(/Alex|Owner|therapy\.example|private|Example Therapy|@|https:|185/);
    expect(options.openings).toContain("");
    const draft = firstTouch(p);
    for (const opening of options.openings) {
      const result = applyEditorial(p, { ...maps, opening })!;
      expect(result.prospect).toMatchObject({ verified: false, stage: "research", report_url: "" });
      expect(result.prospect.opportunity).toBe(options.angles[0].finding);
      expect(result.prospect.recommendation).toBe(options.actions[0].recommendation);
      expect(result.prospect.opportunity).toMatch(/second.*Less than a mile east.*7th/);
      const obs = result.draft.variables.observations;
      expect(obs).toContain("4.9-star rating across 185 Google reviews");
      expect(obs).toContain(opening);
      expect(obs).toContain(result.prospect.opportunity);
      expect(result.draft.variables).toEqual({ ...draft.variables, observations: obs });
      expect(result.draft.paragraphs).toEqual([obs, p.proof]);
      expect(result.draft.closing).toContain("Reply “yes”");
    }
    expect(p.opportunity).toBe("");
  });

  it("never presents bounds as ranks, and does not invent a distance for a weak contrast", () => {
    const absent = applyEditorial({ ...p, maps: "X,X,X,X,X,X,X,X,X" }, maps)!;
    expect(absent.prospect.opportunity).toContain("anywhere I checked");
    const mixed = applyEditorial({ ...p, maps: "2,X,2,2,2,3,2,5,2" }, maps)!;
    expect(mixed.prospect.opportunity).toContain("some locations");
    expect(mixed.prospect.opportunity).not.toMatch(/101|mile|seventh/);
    expect(applyEditorial(p, organic)?.prospect.opportunity).toContain("#8");
    const outside = applyEditorial({ ...p, organic: 11 }, organic)!;
    expect(outside.prospect.opportunity).toContain("outside the first 10");
    expect(outside.prospect.opportunity).not.toContain("11");
  });

  it("limits AI claims to full names in completed answers", () => {
    expect(applyEditorial(p, ai)!.prospect.opportunity).toContain("full business name in any of the 3 answers");
    expect(applyEditorial({ ...p, prompts: 1 }, ai)!.prospect.opportunity).toContain("in the answer I checked");
    expect(applyEditorial({ ...p, mentions: 1 }, ai)!.prospect.opportunity).toContain("in 1 of the 3 answers");
    expect(applyEditorial({ ...p, mentions: 3 }, ai)).toBeNull();
  });

  it("rejects extra fields, unsupported findings, mismatched actions and invented copy", () => {
    for (const attempt of [null, "maps", {}, { ...maps, send: true }, { ...maps, action: "ai" },
      { ...maps, angle: "profit", action: "profit" }, { ...maps, opening: null },
      ...["Patients can’t find you.", "Your clinic lost $30,000.", "Try https://x.example",
        "Hi {{firstName}}", " ", "Quick question", editorialOptions(p).openings[1] + "\n"].map(opening => ({ ...maps, opening }))]) {
      expect(applyEditorial(p, attempt)).toBeNull();
    }
    expect(applyEditorial({ ...p, maps: "1,1,1,1,1,1,1,1,1" }, maps)).toBeNull();
    expect(applyEditorial({ ...p, organic: 2 }, organic)).toBeNull();
    // Earlier, caller-supplied menus do not affect a subsequent decision.
    editorialOptions(p).openings.push("Invented");
    expect(applyEditorial(p, { ...maps, opening: "Invented" })).toBeNull();
  });

  it("retains the underlying contact, proof, source and measurement checks", () => {
    const patches: Partial<Prospect>[] = [{ email: "" }, { credentials: "" }, { proof: " " }, { evidence: "" },
      { stage: "suppressed" }, { stage: "approved" }, { maps: "2,2" }, { organic: null }, { mentions: 4 },
      { keyword: "visit https://x.example" }, { proof: "Try {{url}}" }, { map_coordinates: "" }];
    for (const patch of patches) {
      expect(editorialOptions({ ...p, ...patch }).angles).toEqual([]);
      expect(applyEditorial({ ...p, ...patch }, maps)).toBeNull();
    }
  });

  it("restores the exact selection in preview and export without including the evidence marker", () => {
    const opening = editorialOptions(p).openings[1];
    const selected = applyEditorial(p, { ...ai, opening })!;
    const record: Prospect = JSON.parse(JSON.stringify(selected.prospect));
    expect(record.evidence).toBe(p.evidence + "\nEditorial v1 | ai | ai | 1");
    expect(firstTouch(record)).toEqual(selected.draft);
    const csv = instantlyCsv([{ ...record, stage: "approved", verified: true, report_url: "https://report.example/id" }]);
    expect(csv).toContain(selected.draft.variables.observations);
    expect(csv).not.toMatch(/Editorial v1|private\.example/);
    const updated = applyEditorial(record, organic)!;
    expect(updated.prospect.evidence).toBe(p.evidence + "\nEditorial v1 | organic | organic | 0");
    expect(updated.draft.variables.observations).toContain("#8");
  });

  it("falls back to the measured default on edits and rejects marker-only evidence", () => {
    const selected = applyEditorial(p, organic)!.prospect;
    const fallback = firstTouch(p);
    const marker = "Editorial v1 | organic | organic | 0";
    for (const patch of [
      { opportunity: "New claims will not appear in this email." }, { recommendation: "Changed action" },
      { organic: 9 }, { organic: 1 }, { evidence: selected.evidence + "\n" + marker },
      { evidence: selected.evidence.replace("organic | 0", "maps | 0") },
      { evidence: selected.evidence.replace("| 0", "| 9") }, { evidence: selected.evidence + " | free text" },
    ]) {
      expect(firstTouch({ ...selected, ...patch })).toEqual(fallback);
    }
    expect(firstTouch({ ...selected, evidence: marker }).blockers.join(" ")).toContain("Save sources");
  });

  it("keeps the selected opening, proof and CTA together in the offline campaign plan", async () => {
    const batch = await collectResearch(exampleConfig, exampleProviders());
    const row = researchDecisions(batch, exampleConfig.campaign).find(item => item.outcome === "eligible")!;
    const result = applyEditorial(row.prospect, ai)!;
    const plan = planInstantlyImport([{ ...row, ...result }]);
    const variables = plan.leads[0].custom_variables;
    expect(variables.observations).toContain("ChatGPT");
    expect(variables.caseStudy).toBe(exampleConfig.campaign.caseStudy);
    expect(variables.closing).toBe(row.draft!.closing);
    expect(JSON.stringify(variables)).not.toMatch(/Hunter|https:|@|\.example|maps_search/);
  });
});
