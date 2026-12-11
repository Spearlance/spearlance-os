import { describe, it, expect } from "vitest";
import { csvCell, csvFileName, toCsv } from "../csv";

describe("csvCell", () => {
  it("writes plain text and numbers as they are", () => {
    expect(csvCell("roof repair")).toBe("roof repair");
    expect(csvCell(12)).toBe("12");
    expect(csvCell(4.75)).toBe("4.75");
    expect(csvCell(0)).toBe("0");
  });

  it("writes nothing for a missing value", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
  });

  it("writes yes and no for true and false", () => {
    expect(csvCell(true)).toBe("Yes");
    expect(csvCell(false)).toBe("No");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("Concord, NH")).toBe('"Concord, NH"');
    expect(csvCell('the "best" roofer')).toBe('"the ""best"" roofer"');
    expect(csvCell("line one\nline two")).toBe('"line one\nline two"');
    expect(csvCell("line one\r\nline two")).toBe('"line one\r\nline two"');
  });

  it("puts a single quote before text a spreadsheet could run as a formula", () => {
    expect(csvCell("=SUM(A1:A9)")).toBe("'=SUM(A1:A9)");
    expect(csvCell("+1 603 555 0100")).toBe("'+1 603 555 0100");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@import")).toBe("'@import");
  });

  it("guards a formula and still escapes it", () => {
    expect(csvCell('=HYPERLINK("https://x.invalid","click")')).toBe(`"'=HYPERLINK(""https://x.invalid"",""click"")"`);
  });

  it("leaves a real negative number alone, because it is a number and not text", () => {
    expect(csvCell(-3)).toBe("-3");
  });

  it("does not touch a marker that is not at the start", () => {
    expect(csvCell("a=b")).toBe("a=b");
    expect(csvCell("name@example.invalid")).toBe("name@example.invalid");
  });
});

describe("toCsv", () => {
  it("writes a header row and one line per row, joined with CRLF", () => {
    expect(
      toCsv(
        ["Keyword", "Position"],
        [
          ["roof repair", 3],
          ["deck, builder", null],
        ],
      ),
    ).toBe('Keyword,Position\r\nroof repair,3\r\n"deck, builder",');
  });

  it("writes only the header when there are no rows", () => {
    expect(toCsv(["A", "B"], [])).toBe("A,B");
  });

  it("guards headers too", () => {
    expect(toCsv(["=cmd"], [])).toBe("'=cmd");
  });
});

describe("csvFileName", () => {
  it("makes a safe file name from the table name and the date", () => {
    expect(csvFileName("Keyword gaps", "2026-12-10")).toBe("keyword-gaps-2026-12-10.csv");
    expect(csvFileName("../Tools & accounts", "2026-12-10")).toBe("tools-accounts-2026-12-10.csv");
    expect(csvFileName("", "2026-12-10")).toBe("export-2026-12-10.csv");
  });
});
