import { locationsFromGrid } from "./locations";
import { describe, expect, it } from "vitest";
import { assess, firstTouch, instantlyCsv, isPublicUrl } from "./prospect";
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
    expect(result.draft.subject).toContain(ready.company);
    expect(result.draft.paragraphs[0]).toContain(ready.market);
    expect(result.draft.paragraphs[0]).toContain(ready.keyword);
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

describe("First email", () => {
  it("offers the full report without exposing report fields or requiring manual approval", () => {
    const p = { ...ready, stage: "research" as const, verified: false, report_url: "",
      opportunity: "Read https://private.example/ideas", recommendation: "Visit an internal source." };
    const draft = firstTouch(p);
    expect(draft.blockers).toEqual([]);
    expect(draft.variables).toEqual({
      subjectLine: draft.subject, observations: draft.paragraphs[0], caseStudy: ready.proof, closing: draft.closing,
    });
    expect(draft.paragraphs).toHaveLength(2);
    expect(draft.paragraphs[0]).toContain("4.8 rating across 172 Google reviews");
    expect(draft.paragraphs[0]).toContain("without a referral");
    expect(draft.paragraphs[0]).not.toMatch(/of the 9|of 9|of nine|answers|\$/);
    expect(draft.closing).toContain("full report");
    expect(draft.closing).toContain("local Google searches and ChatGPT");
    expect(draft.closing).not.toMatch(/the map|grid/i);
    expect(JSON.stringify(draft)).not.toMatch(/https|private|internal|verified/i);
    expect(assess(p).blockers).toHaveLength(2);
    expect(() => instantlyCsv([p])).toThrow(/approved/);
  });

  it("uses actual nearby positions and never puts internal counts or distances to the office in the email", () => {
    const draft = firstTouch({ ...ready, maps: "1,4,8,9,10,3,X,11,13" });
    expect(draft.subject).toBe("Finding Example Dental in Phoenix");
    expect(draft.variables.observations).toContain("third on Google Maps. Less than a mile south, the same search put you 13th.");
    expect(draft.variables.observations).not.toMatch(/9 locations|office|101st|revenue/i);
    expect(draft.closing).toMatch(/^Can I send you the full report I put together .*\? Reply “yes” and I’ll send it over\.$/);
  });

  it("uses business-neutral copy and only claims what was observed when a comparison is unavailable", () => {
    const p = { ...ready, industry: "Engineering", maps: "X,X,X,X,X,X,X,X,X", reviews: 2, recommendation: "" };
    const absent = firstTouch(p);
    expect(absent.variables.observations).toContain("anywhere I checked");
    expect(absent.variables.observations).not.toMatch(/reviews|patients|mile|101st|lost/i);
    expect(absent.closing).not.toContain("fix first");
    expect(absent.closing).toContain("Reply “yes”");
    const other = firstTouch({ ...p, reviews: 101, maps: "1,1,1,1,1,1,1,1,4", organic: 1, mentions: 5 });
    expect(other.variables.observations).toContain("some parts");
    expect(other.variables.observations).not.toMatch(/patients|mile|outside the first 10/);
    const single = firstTouch({ ...ready, maps: "2,1,2,1,1,1,1,1,21" });
    expect(single.variables.observations).toContain("21st");
  });

  it("avoids invented numbers, proof, and claims about missing data", () => {
    const p = { ...ready, reviews: null, rating: null, proof: "", maps: "1,1,1,1,1,1,1,1,1", organic: 11, mentions: 5 };
    const draft = firstTouch(p);
    expect(draft.paragraphs).toHaveLength(1);
    expect(draft.variables.caseStudy).toBe("");
    expect(draft.paragraphs[0]).toContain("outside the first 10");
    expect(draft.paragraphs[0]).not.toMatch(/#11|rating|reviews|ChatGPT|Google Maps/);
    expect(draft.closing).toContain("report");
    expect(firstTouch({ ...p, organic: 2, mentions: 0, prompts: 1 }).paragraphs[0]).toContain("the one answer");
    expect(firstTouch({ ...p, organic: 2 }).paragraphs).toEqual([]);
    expect(firstTouch({ ...p, mentions: null }).paragraphs).toEqual([]);
  });

  it.each([
    { first_name: "First www.example.com" }, { first_name: "Jane\nBCC: Bob" },
    { company: "Dental.Example" }, { company: "clinic。example" }, { company: "{{email}}" },
    { market: "Concord, NH //host" }, { keyword: "dental implants HTTPS://bad" },
    { proof: "Source clinic.co.uk/a" }, { proof: "See 127.0.0.1" }, { proof: "utm_source=email" },
    { proof: "Link to cli\u200bnic.com" }, { proof: "<img src='pixel'>" }, { proof: "Book via {RANDOM|a|b}" },
  ])("rejects risky substitutions before preview, approval or export for %j", patch => {
    const p = { ...ready, ...patch };
    const draft = firstTouch(p);
    expect(draft.blockers.join(" ")).toContain("links");
    expect(draft.paragraphs).toEqual([]);
    expect(Object.values(draft.variables).every(field => field === "")).toBe(true);
    expect(assess(p).blockers).toEqual(draft.blockers);
    expect(() => instantlyCsv([p])).toThrow(/approved/);
  });
});

describe("Instantly CSV", () => {
  it("exports only public fields, flattens line breaks and protects spreadsheet cells", () => {
    const csv = instantlyCsv([{
      ...ready, company: 'Dental, "PLLC"', proof: " =1+1\r\nnext", opportunity: "Private report note",
    }]);
    expect(csv.trim().split("\n")).toHaveLength(2);
    expect(csv).toContain('"Dental, ""PLLC"""');
    expect(csv).toContain(`"'=1+1 next"`);
    expect(csv).not.toContain("Private report note");
    expect(csv).not.toContain(ready.report_url);
    expect(csv).not.toContain("reportURL");
    expect(csv).not.toContain("Internal");
    expect(csv).not.toContain(ready.expert_url);
  });

  it("uses exactly the first email variables in the preview order", () => {
    const [header, row] = instantlyCsv([ready]).split("\r\n");
    expect(header).toBe("Email,First Name,Company Name,subjectLine,observations,caseStudy,closing");
    const draft = firstTouch(ready);
    expect(row).toContain("Reply “yes” and I’ll send it over.");
    const fields = [ready.email, ready.first_name, ready.company, draft.subject, ...draft.paragraphs, draft.closing];
    expect(row).toBe(fields.map(value => `"${value}"`).join(","));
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
