import { describe, expect, it } from "vitest";
import { reportHtml } from "./report";
import { blankProspect } from "./types";

const measured = {
  ...blankProspect,
  company: "Smith & Jones", market: "Phoenix", keyword: "local care", checked_on: "2025-02-08",
  maps: "1,2,3,4,10,11,22,100,X", organic: 11, mentions: 0, prompts: 4,
  evidence: "PRIVATE grid and prompt log",
  opportunity: "The booking link was hard to find.", recommendation: "Link to the booking form.",
};

describe("downloadable report", () => {
  it("renders nine positions and measured results without requiring an existing hosted report", () => {
    const doc = new DOMParser().parseFromString(reportHtml(measured), "text/html");
    expect(doc.querySelector("h1")?.textContent).toBe(measured.company);
    expect(Array.from(doc.querySelectorAll("tr"), row => row.cells.length)).toEqual([3, 3, 3]);
    expect(doc.querySelectorAll("td.top")).toHaveLength(3);
    expect(doc.querySelector("td.absent")?.textContent).toBe("X");
    expect(doc.body.textContent).toContain("outside the first 10 organic");
    expect(doc.body.textContent).toContain("0 of the 4 answers");
    expect(doc.body.textContent).toContain(measured.recommendation);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toContain("noindex");
  });

  it("escapes public copy and leaves private research, contacts and links out", () => {
    const attack = '</title><script>alert(1)</script><img src="x">';
    const html = reportHtml({
      ...measured, company: attack, opportunity: attack, recommendation: attack, keyword: attack,
      scale: "PRIVATE estimate", email: "PRIVATE@example.test", report_url: "https://example.test/PRIVATE",
    });
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("script,img,a,iframe,[src],[href]")).toBeNull();
    expect(doc.querySelector("h1")?.textContent).toBe(attack);
    expect(html).not.toContain("PRIVATE");
  });

  it("blocks incomplete measurements and unsupported recommendations", () => {
    for (const patch of [{ checked_on: "2999-12-20" }, { maps: "1,2" }, { organic: null }, { mentions: 9 },
      { market: " " }, { evidence: "" }, { opportunity: "" }, { recommendation: "" }]) {
      expect(() => reportHtml({ ...measured, ...patch })).toThrow(/Complete/);
    }
  });
});
