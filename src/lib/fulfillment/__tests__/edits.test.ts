import { describe, expect, it } from "vitest";
import {
  changedValues,
  dateChange,
  editError,
  expectedVersion,
  filledValues,
  historySentence,
  mainTableOf,
  optionalUrl,
  parseHistory,
  splitLines,
  type HistoryEntry,
} from "../edits";

const coded = (code: string, message: string) => Object.assign(new Error(message), { code });

describe("changedValues", () => {
  it("returns only what differs, trimmed, and treats a reordered list as unchanged", () => {
    const initial = { title: "Roofing", topic: "", ids: ["a", "b"], primary: false };
    expect(changedValues(initial, { title: " Roofing ", topic: "", ids: ["b", "a"], primary: false })).toEqual({});
    expect(changedValues(initial, { title: "Roof repair ", topic: "", ids: ["a"], primary: true })).toEqual({
      title: "Roof repair",
      ids: ["a"],
      primary: true,
    });
  });

  it("reports an emptied text field as an empty string, which the server reads as clear", () => {
    expect(changedValues({ topic: "Permits" }, { topic: "  " })).toEqual({ topic: "" });
  });
});

describe("filledValues", () => {
  it("leaves out empty text and empty lists for a new record", () => {
    expect(filledValues({ url: " https://example.invalid/a ", title: "", ids: [] as string[], primary: false })).toEqual({
      url: "https://example.invalid/a",
      primary: false,
    });
  });
});

describe("small helpers", () => {
  it("sends a cleared date as the clear flag and a new date as itself", () => {
    expect(dateChange(undefined, "expiry_date", "clear_expiry")).toEqual({});
    expect(dateChange("", "expiry_date", "clear_expiry")).toEqual({ clear_expiry: true });
    expect(dateChange("2027-01-02", "expiry_date", "clear_expiry")).toEqual({ expiry_date: "2027-01-02" });
  });

  it("only sends a version when the record carries one", () => {
    expect(expectedVersion(null)).toEqual({});
    expect(expectedVersion("2026-12-01T10:00:00+00:00")).toEqual({ expected_updated_at: "2026-12-01T10:00:00+00:00" });
  });

  it("splits a list on lines and commas without blanks or repeats", () => {
    expect(splitLines("ns1.example.invalid\n\n ns2.example.invalid, ns1.example.invalid")).toEqual([
      "ns1.example.invalid",
      "ns2.example.invalid",
    ]);
  });

  it("accepts an empty address or a full http address only", () => {
    expect(optionalUrl.safeParse("").success).toBe(true);
    expect(optionalUrl.safeParse("https://example.invalid/x").success).toBe(true);
    expect(optionalUrl.safeParse("example.invalid").success).toBe(false);
    expect(optionalUrl.safeParse("javascript:alert(1)").success).toBe(false);
  });
});

describe("editError", () => {
  it("uses the server's own words and marks a conflict", () => {
    expect(editError(coded("CONFLICT", "This client already has that domain."))).toEqual({
      code: "CONFLICT",
      message: "This client already has that domain.",
      conflict: true,
    });
  });

  it("falls back to a plain sentence for each code when the server gave no message", () => {
    for (const code of ["CONFLICT", "INVALID_INPUT", "FORBIDDEN", "NOT_FOUND", "MODULE_DISABLED", "RATE_LIMITED"]) {
      const result = editError(coded(code, ""));
      expect(result.code).toBe(code);
      expect(result.message.length).toBeGreaterThan(20);
      expect(result.message).not.toMatch(/something went wrong/i);
    }
    expect(editError(new Error("")).message).toMatch(/Nothing was changed/);
  });
});

describe("history", () => {
  const entry = (overrides: Partial<HistoryEntry>): HistoryEntry => ({
    id: "1",
    at: "2026-12-10T10:00:00Z",
    action: "UPDATE",
    table_name: "website_pages",
    actor_kind: "fmm",
    actor_label: null,
    changed_fields: ["page_title", "updated_at"],
    before: null,
    after: null,
    ...overrides,
  });

  it("says who changed which fields, leaving bookkeeping fields out", () => {
    expect(historySentence(entry({}), "website_pages")).toBe("An account manager changed: page title.");
    expect(historySentence(entry({ action: "INSERT", actor_kind: "agent", actor_label: "Viktor" }), "website_pages")).toBe(
      "AI agent (Viktor) added this record.",
    );
    expect(historySentence(entry({ table_name: "website_page_services", action: "INSERT" }), "website_pages")).toBe(
      "An account manager added a linked website page services entry.",
    );
  });

  it("shows the reason given for a business information change", () => {
    const sentence = historySentence(
      entry({ table_name: "business_info", actor_kind: "admin", changed_fields: [], after: { reason: "Client moved office" } }),
      "business_info",
    );
    expect(sentence).toBe("An admin saved this record. Reason: Client moved office");
  });

  it("knows the record's own table and drops malformed history", () => {
    expect(mainTableOf("tool", [])).toBe("marketing_tools");
    expect(parseHistory(null)).toEqual({ entries: [], verifications: [] });
    expect(parseHistory({ entries: ["x", { id: 1, at: "t", action: "UPDATE", table_name: "keywords" }] }).entries).toHaveLength(1);
  });
});
