import { locationsFromGrid } from "./locations";
import { describe, expect, it } from "vitest";
import { assess, instantlyCsv, isPublicUrl } from "./prospect";
import { blankProspect, type Prospect, stages } from "./types";

const ready: Prospect = {
  ...blankProspect, map_coordinates: locationsFromGrid(43.20725, -71.5361, 1400),
  company: "Example Dental", market: "Phoenix, AZ", industry: "Dentistry", domain: "example.test",
  expert: "Dr. First Last", credentials: "DDS, owner", expert_url: "https://example.test/about",
  first_name: "First", email: "first@example.test", scale: "Internal size estimate", growth: "Adding a clinician",
  reviews: 172, rating: 4.8, keyword: "dental implants", checked_on: "2025-09-07",
  maps: "1, 2,3,4,5,6,7,100,X", organic: 8, mentions: 0, prompts: 5,
  evidence: "Internal prompt log and grid", opportunity: "Your reviews average 4.8 stars.",
  recommendation: "Connect the treatment to the provider page.", proof: "Example proof sentence.",
  report_url: "https://reports.example.test/abc", verified: true, stage: "approved",
};

describe("prospect qualification", () => {
  it("scores a strong reputation alongside weak discovery and preserves missing data", () => {
    expect(assess(blankProspect)).toMatchObject({ score: 0, findings: [] });
    const bestFit = { ...ready, maps: "X,X,X,X,X,X,X,X,X", organic: 11 };
    const result = assess(bestFit);
    expect(result.score).toBe(100);
    expect(result.findings.join(" ")).toContain("outside the first 10");
    expect(result.findings.join(" ")).not.toContain("#11");
    expect(assess({ ...bestFit, rating: null }).score).toBe(90);
    expect(assess({ ...bestFit, credentials: "" }).score).toBe(80);
  });

  it("uses observed Maps coverage and scopes claims to completed tests", () => {
    const result = assess({ ...ready, stage: "research" });
    expect(result.blockers).toEqual([]);
    expect(result.findings).toHaveLength(3);
    expect(result.findings[0]).toContain("3 of the 9");
    expect(result.findings[1]).toContain("#8");
    expect(result.findings[2]).toContain("0 of the 5 answers");
    expect(result.subject).toContain(ready.company);
    expect(result.intro).toContain(ready.market);
    expect(result.intro).toContain(ready.keyword);
  });

  it("prevents approval and CSV handoff when measurement locations are missing", () => {
    const missing = { ...ready, map_coordinates: "" };
    expect(assess(missing).blockers.join(" ")).toContain("search locations");
    expect(() => instantlyCsv([missing])).toThrow(/approved/);
    expect(instantlyCsv([ready])).not.toContain("43.20725");
  });

  it("requires an actual gap regardless of the company's fit", () => {
    const strong = { ...ready, maps: "1,2,1,2,3,1,3,3,2", mentions: 5, organic: 1 };
    expect(assess(strong).blockers.join(" ")).toContain("No measured");
    expect(assess({ ...strong, mentions: 4 }).blockers).toEqual([]);
  });

  it.each([
    { maps: "1,2,3,4,5,6,7,8," }, { maps: "0,2,3,4,5,6,7,8,9" },
    { maps: "1,2,3,4,5,6,7,8,101" }, { maps: "1,2,3,4,5,6,7,8,x" },
    { organic: 12 }, { organic: 0 }, { mentions: null }, { mentions: 6 },
    { prompts: 0 }, { prompts: 6.5 }, { prompts: 101 },
  ])("omits unsupported findings for %j", patch => {
    const result = assess({ ...ready, ...patch });
    expect(result.blockers.length).toBeGreaterThan(0);
    expect(result.findings).toHaveLength(2);
  });

  it.each(["javascript:alert(1)", "http://example.test", "https://staff@host.test",
    "https://127.0.0.1/a", "https://localhost", "https://bad host.test"])("rejects %s", url => {
    expect(isPublicUrl(url)).toBe(false);
  });
});

describe("Instantly CSV", () => {
  it("exports only public fields, flattens line breaks and protects spreadsheet cells", () => {
    const csv = instantlyCsv([{
      ...ready, company: 'Dental, "PLLC"', proof: " =1+1", opportunity: "\r\n@source\nnext",
    }]);
    expect(csv.trim().split("\n")).toHaveLength(2);
    expect(csv).toContain('"Dental, ""PLLC"""');
    expect(csv).toContain(`"'=1+1"`);
    expect(csv).toContain(`"'@source next"`);
    expect(csv).toContain(ready.report_url);
    expect(csv).not.toContain("Internal");
    expect(csv).not.toContain(ready.expert_url);
  });

  it("rejects empty or duplicate selections, including domain aliases", () => {
    expect(() => instantlyCsv([])).toThrow();
    expect(() => instantlyCsv([ready, { ...ready, domain: "different.test", email: "FIRST@EXAMPLE.TEST" }])).toThrow(/Duplicate/);
    expect(() => instantlyCsv([ready, { ...ready, domain: "www.example.test", email: "other@example.test" }])).toThrow(/Duplicate/);
  });

  it("rejects the entire batch if any record needs review or is no longer eligible", () => {
    for (const patch of [
      ...stages.filter(stage => stage !== "approved").map(stage => ({ stage })),
      { verified: false }, { email: "" }, { email: "invalid" }, { expert: "" }, { expert_url: "" },
      { evidence: " " }, { proof: "" }, { report_url: "http://example.test/report" }, { scale: "" },
      { growth: "" }, { checked_on: "2025-02-30" }, { checked_on: "2999-01-01" },
    ]) {
      expect(() => instantlyCsv([ready, { ...ready, domain: "second.test", email: "other@second.test", ...patch }])).toThrow(/approved/);
    }
  });
});
