import { describe, it, expect } from "vitest";
import {
  NOT_MEASURED,
  SITE_WIDE,
  affectedUrlLabel,
  buildSeoWorkbook,
  isOpenIssue,
  isSiteWide,
  issueStateLabel,
  issueTypeLabel,
  marketLabel,
  openIssuesBySeverity,
  positionBucket,
  positionChange,
  positionChangeLabel,
  positionLabel,
  relevanceLabel,
  type IssueRow,
  type KeywordRow,
  type SeoWorkbookRaw,
  type SnapshotRow,
} from "../seo";

function keyword(id: string, text: string, overrides: Partial<KeywordRow> = {}): KeywordRow {
  return {
    id,
    client_id: "c1",
    keyword: text,
    keyword_normalized: text.toLowerCase(),
    search_engine: "google",
    device: "desktop",
    locale: "en-US",
    target_market: "",
    keyword_intent: "local",
    status: "tracked",
    target_url_raw: null,
    data_source: "test",
    source_url: null,
    provider_result_id: null,
    first_discovered_on: "2026-11-01",
    last_verified_at: null,
    verification_status: "verified",
    verified_by: null,
    record_key: null,
    created_by: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

function snapshot(id: string, keywordId: string | null, date: string, position: number | null): SnapshotRow {
  return {
    id,
    keyword: "kw",
    keyword_id: keywordId,
    snapshot_date: date,
    position,
    url: null,
    search_engine: "google",
    device: "desktop",
    location: null,
    search_volume: null,
    keyword_difficulty: null,
    cpc: null,
    data_source: "test",
  };
}

function issue(id: string, overrides: Partial<IssueRow> = {}): IssueRow {
  return {
    id,
    client_id: "c1",
    issue_type: "missing_meta_description",
    affected_url: "https://example.invalid/a",
    h1: null,
    http_status: 200,
    on_page_score: null,
    seo_severity: "medium",
    issue_state: "open",
    snapshot_date: "2026-12-01",
    resolved_on: null,
    notes: null,
    data_source: "test",
    source_url: null,
    provider_result_id: null,
    first_discovered_on: "2026-12-01",
    last_verified_at: null,
    verification_status: "needs_review",
    verified_by: null,
    record_key: null,
    created_by: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const EMPTY: SeoWorkbookRaw = {
  keywords: [],
  keywordTargets: [],
  snapshots: [],
  competitors: [],
  observations: [],
  gaps: [],
  issues: [],
  issuePages: [],
  reports: [],
  pages: [],
};

describe("position buckets", () => {
  it("puts each position in its bucket", () => {
    expect(positionBucket(1)).toBe("top3");
    expect(positionBucket(3)).toBe("top3");
    expect(positionBucket(4)).toBe("top10");
    expect(positionBucket(10)).toBe("top10");
    expect(positionBucket(11)).toBe("top20");
    expect(positionBucket(20)).toBe("top20");
    expect(positionBucket(21)).toBe("beyond");
    expect(positionBucket(400)).toBe("beyond");
  });

  it("never treats a missing position as a poor position", () => {
    expect(positionBucket(null)).toBe("not_measured");
    expect(positionBucket(undefined)).toBe("not_measured");
    expect(positionBucket(0)).toBe("not_measured");
    expect(positionBucket(Number.NaN)).toBe("not_measured");
    expect(positionLabel(null)).toBe(NOT_MEASURED);
    expect(positionLabel(7)).toBe("7");
  });

  it("reports a change only when both readings exist", () => {
    expect(positionChange(6, 9)).toBe(3);
    expect(positionChange(7, 4)).toBe(-3);
    expect(positionChange(5, 5)).toBe(0);
    expect(positionChange(5, null)).toBeNull();
    expect(positionChange(null, 5)).toBeNull();
    expect(positionChangeLabel(3)).toBe("Up 3");
    expect(positionChangeLabel(-3)).toBe("Down 3");
    expect(positionChangeLabel(0)).toBe("No change");
    expect(positionChangeLabel(null, true)).toBe("No earlier reading");
    expect(positionChangeLabel(null, false)).toBe(NOT_MEASURED);
  });
});

describe("issue rules", () => {
  it("shows an empty address as site-wide, never as a blank", () => {
    expect(isSiteWide({ affected_url: "" })).toBe(true);
    expect(affectedUrlLabel({ affected_url: "" })).toBe(SITE_WIDE);
    expect(affectedUrlLabel({ affected_url: "https://example.invalid/a" })).toBe("https://example.invalid/a");
  });

  it("counts open, in progress and came back as still open", () => {
    expect(["open", "in_progress", "regressed", "resolved", "ignored"].map((s) => isOpenIssue({ issue_state: s }))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it("names a regression differently from an ordinary open issue", () => {
    expect(issueStateLabel("regressed")).toBe("Came back");
    expect(issueStateLabel("open")).toBe("Open");
    expect(issueTypeLabel("missing_meta_description")).toBe("Missing meta description");
  });

  it("counts open issues by severity and leaves closed ones out", () => {
    const counts = openIssuesBySeverity([
      { issue_state: "open", seo_severity: "critical" },
      { issue_state: "regressed", seo_severity: "high" },
      { issue_state: "in_progress", seo_severity: "high" },
      { issue_state: "resolved", seo_severity: "critical" },
      { issue_state: "ignored", seo_severity: "low" },
    ]);
    expect(Object.fromEntries(counts.map((c) => [c.key, c.count]))).toEqual({
      critical: 1,
      high: 2,
      medium: 0,
      low: 0,
      info: 0,
    });
  });
});

describe("small labels", () => {
  it("words an empty market and a missing relevance", () => {
    expect(marketLabel("")).toBe("Not location specific");
    expect(marketLabel("concord nh")).toBe("concord nh");
    expect(relevanceLabel(null)).toBe("Not rated");
    expect(relevanceLabel("not_relevant")).toBe("Not relevant");
  });
});

describe("buildSeoWorkbook", () => {
  const raw: SeoWorkbookRaw = {
    ...EMPTY,
    keywords: [
      keyword("k1", "roof replacement"),
      keyword("k2", "kitchen remodel"),
      keyword("k3", "never measured"),
      keyword("k4", "deck builder", { status: "candidate" }),
      keyword("k5", "reading without a position"),
    ],
    keywordTargets: [
      { keyword_id: "k1", page_id: "p1", relation_state: "verified" },
      { keyword_id: "k2", page_id: "p-missing", relation_state: "proposed" },
    ],
    snapshots: [
      snapshot("s1", "k1", "2026-11-10", 9),
      snapshot("s2", "k1", "2026-12-08", 6),
      snapshot("s3", "k2", "2026-12-08", 25),
      snapshot("s4", "k4", "2026-12-08", 2),
      snapshot("s5", "k5", "2026-12-08", null),
      snapshot("s6", null, "2026-12-09", 1),
    ],
    issues: [
      issue("i1", { seo_severity: "critical", affected_url: "" }),
      issue("i2", { seo_severity: "high", issue_state: "regressed" }),
      issue("i3", { issue_state: "resolved", resolved_on: "2026-12-06" }),
    ],
    issuePages: [{ issue_id: "i2", page_id: "p1" }],
    pages: [{ id: "p1", page_title: "Roof Replacement", url: "https://example.invalid/roof", page_path: "/roof", page_type: "service" }],
  };
  const model = buildSeoWorkbook(raw);

  it("takes the latest two readings of each keyword", () => {
    const k1 = model.keywordById.get("k1");
    expect(k1?.latestPosition).toBe(6);
    expect(k1?.previousPosition).toBe(9);
    expect(k1?.change).toBe(3);
    expect(k1?.history.map((h) => h.id)).toEqual(["s2", "s1"]);
  });

  it("leaves a keyword with no reading, or a reading with no position, as not measured", () => {
    expect(model.keywordById.get("k3")?.latestPosition).toBeNull();
    expect(model.keywordById.get("k3")?.change).toBeNull();
    expect(model.keywordById.get("k5")?.latestPosition).toBeNull();
  });

  it("counts only tracked keywords in the distribution and keeps not measured in its own bucket", () => {
    expect(Object.fromEntries(model.overview.positionDistribution.map((b) => [b.key, b.count]))).toEqual({
      top3: 0,
      top10: 1,
      top20: 0,
      beyond: 1,
      not_measured: 2,
    });
    expect(model.overview.positionDistribution.at(-1)?.label).toBe("Not measured");
  });

  it("works out the headline figures", () => {
    expect(model.overview.keywordsTotal).toBe(5);
    expect(model.overview.keywordsTracked).toBe(4);
    expect(model.overview.openIssues).toBe(2);
    expect(model.overview.openCritical).toBe(1);
    expect(model.overview.openHigh).toBe(1);
    expect(model.overview.latestRankingDate).toBe("2026-12-09");
  });

  it("joins target pages and issue pages, and copes with a page that is not in the inventory", () => {
    expect(model.keywordById.get("k1")?.targets[0].page?.page_title).toBe("Roof Replacement");
    expect(model.keywordById.get("k2")?.targets[0]).toEqual({ pageId: "p-missing", page: null, state: "proposed" });
    expect(model.issues.find((i) => i.id === "i2")?.pages.map((p) => p.id)).toEqual(["p1"]);
    expect(model.issues.find((i) => i.id === "i1")?.pages).toEqual([]);
  });

  it("knows when there is nothing at all", () => {
    expect(buildSeoWorkbook(EMPTY).isEmpty).toBe(true);
    expect(model.isEmpty).toBe(false);
  });
});
