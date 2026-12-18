import { mapKey } from "./mapImage";
import { locationsFromGrid } from "./locations";
import { describe, expect, it } from "vitest";
import { reportHtml } from "./report";
import { blankProspect } from "./types";

const measured = {
  ...blankProspect, map_coordinates: locationsFromGrid(43.20725, -71.5361, 1400),
  company: "Smith & Jones", market: "Phoenix", keyword: "local care", checked_on: "2025-02-08",
  maps: "1,2,3,4,10,11,22,100,X", organic: 11, mentions: 0, prompts: 4,
  evidence: "PRIVATE grid and prompt log",
  opportunity: "The booking link was hard to find.", recommendation: "Link to the booking form.",
};

const image = { key: mapKey(measured), png: "data:image/png;base64,AAAA" };

describe("downloadable report", () => {
  it("renders nine positions and measured results without requiring an existing hosted report", () => {
    const doc = new DOMParser().parseFromString(reportHtml(measured, image), "text/html");
    expect(doc.querySelector("h1")?.textContent).toBe(measured.company);
    expect(doc.querySelector("img")?.getAttribute("src")).toBe(image.png);
    expect(doc.querySelector("img")?.getAttribute("alt")?.match(/rank \d+/g)).toHaveLength(8);
    expect(doc.querySelector("img")?.getAttribute("alt")).toContain("outside the top 100");
    expect(doc.querySelector("figcaption")?.textContent).toContain("openstreetmap.org/copyright");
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
    }, image);
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("script,a,iframe,[src]:not(img),[href]")).toBeNull();
    expect(doc.querySelector("h1")?.textContent).toBe(attack);
    expect(doc.querySelectorAll("img")).toHaveLength(1);
    expect(html).not.toContain("PRIVATE");
  });

  it("requires a matching embedded map and rejects stale images and URLs", () => {
    expect(() => reportHtml(measured)).toThrow(/map/);
    expect(() => reportHtml({ ...measured, maps: "2,1,3,4,10,11,22,100,X" }, image)).toThrow(/map/);
    expect(() => reportHtml({ ...measured, map_coordinates: locationsFromGrid(43, -71, 500) }, image)).toThrow(/map/);
    expect(() => reportHtml(measured, { ...image, png: "https://example.com" })).toThrow(/map/);
    expect(() => reportHtml(measured, { ...image, png: image.png + '" onload="x' })).toThrow(/map/);
  });

  it("blocks incomplete measurements and unsupported recommendations", () => {
    for (const patch of [{ checked_on: "2999-12-20" }, { maps: "1,2" }, { organic: null }, { mentions: 9 },
      { market: " " }, { evidence: "" }, { opportunity: "" }, { recommendation: "" }]) {
      expect(() => reportHtml({ ...measured, ...patch })).toThrow(/Complete/);
    }
  });
});
