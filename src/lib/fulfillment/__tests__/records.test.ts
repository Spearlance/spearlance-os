import { describe, it, expect } from "vitest";
import {
  compareValues,
  daysBefore,
  daysUntil,
  labelFrom,
  matchesSearch,
  optionsFrom,
  optionsPresent,
  relativeDays,
  safeHttpUrl,
  sortRows,
  verificationLabel,
} from "../records";

describe("labels", () => {
  it("uses the label when there is one, plain words when there is not, and says so when the value is missing", () => {
    const labels = { on: "On" };
    expect(labelFrom(labels, "on")).toBe("On");
    expect(labelFrom(labels, "auto_renew")).toBe("Auto renew");
    expect(labelFrom(labels, null)).toBe("Not recorded");
    expect(labelFrom(labels, "toString")).toBe("ToString");
  });

  it("reads a record with no verification status as needing review, never as verified", () => {
    expect(verificationLabel(null)).toBe("Needs review");
    expect(verificationLabel("")).toBe("Needs review");
    expect(verificationLabel("verified")).toBe("Verified");
    expect(verificationLabel("provider_reported")).toBe("Reported by a data provider");
    expect(verificationLabel("stale")).toBe("Out of date");
  });
});

describe("sorting", () => {
  it("sorts numbers as numbers and text without regard to case", () => {
    expect(compareValues(2, 10)).toBeLessThan(0);
    expect(compareValues("b", "A")).toBeGreaterThan(0);
    expect(compareValues("page 2", "page 10")).toBeLessThan(0);
  });

  it("keeps missing values last in both directions", () => {
    const rows = [{ v: 3 }, { v: null }, { v: 1 }];
    expect(sortRows(rows, (r) => r.v, "asc").map((r) => r.v)).toEqual([1, 3, null]);
    expect(sortRows(rows, (r) => r.v, "desc").map((r) => r.v)).toEqual([3, 1, null]);
  });

  it("keeps the incoming order of rows that compare equal", () => {
    const rows = [
      { id: "a", v: 1 },
      { id: "b", v: 1 },
      { id: "c", v: 0 },
    ];
    expect(sortRows(rows, (r) => r.v, "asc").map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(sortRows(rows, (r) => r.v, "desc").map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});

describe("search", () => {
  it("matches when every word appears, in any order and any case", () => {
    expect(matchesSearch("Roof replacement Manchester NH", "manchester roof")).toBe(true);
    expect(matchesSearch("Roof replacement Manchester NH", "concord roof")).toBe(false);
    expect(matchesSearch("anything", "   ")).toBe(true);
  });
});

describe("links", () => {
  it("only accepts web addresses", () => {
    expect(safeHttpUrl("https://example.invalid/a")).toBe("https://example.invalid/a");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,x")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});

describe("dates", () => {
  it("counts whole days between two dates", () => {
    expect(daysUntil("2026-12-19", "2026-12-10")).toBe(9);
    expect(daysUntil("2026-12-10", "2026-12-10")).toBe(0);
    expect(daysUntil("2026-12-01", "2026-12-10")).toBe(-9);
    expect(daysUntil(null, "2026-12-10")).toBeNull();
    expect(daysUntil("soon", "2026-12-10")).toBeNull();
  });

  it("steps back across a month end", () => {
    expect(daysBefore("2026-12-10", 29)).toBe("2026-11-11");
    expect(daysBefore("2026-03-01", 1)).toBe("2026-02-28");
  });

  it("words a number of days", () => {
    expect(relativeDays(0)).toBe("today");
    expect(relativeDays(1)).toBe("in 1 day");
    expect(relativeDays(9)).toBe("in 9 days");
    expect(relativeDays(-3)).toBe("3 days ago");
  });
});

describe("filter options", () => {
  it("keeps the given order", () => {
    expect(optionsFrom(["b", "a"] as const, (v) => v.toUpperCase())).toEqual([
      { value: "b", label: "B" },
      { value: "a", label: "A" },
    ]);
  });

  it("lists each value present once, by label, leaving out missing values", () => {
    const rows = [{ t: "service" }, { t: null }, { t: "blog" }, { t: "service" }];
    expect(optionsPresent(rows, (r) => r.t, (v) => v.toUpperCase())).toEqual([
      { value: "blog", label: "BLOG" },
      { value: "service", label: "SERVICE" },
    ]);
  });
});
