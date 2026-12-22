import type { Tables } from "@/integrations/supabase/types";
import { compareValues, groupBy, humanize, labelFrom, safeHttpUrl } from "@/lib/fulfillment/records";

/**
 * Plain-language labels and pure rules for the SEO Workbook.
 * Nothing here reads or writes data.
 */

export type KeywordRow = Tables<"keywords">;
export type KeywordTargetRow = Pick<Tables<"keyword_target_pages">, "keyword_id" | "page_id" | "relation_state">;
export type SnapshotRow = Pick<
  Tables<"serp_snapshots">,
  | "id"
  | "keyword"
  | "keyword_id"
  | "snapshot_date"
  | "position"
  | "url"
  | "search_engine"
  | "device"
  | "location"
  | "search_volume"
  | "keyword_difficulty"
  | "cpc"
  | "data_source"
> & { locale?: string | null; serp_features?: string[] | null };
export type CompetitorRow = Pick<
  Tables<"competitors">,
  | "id"
  | "name"
  | "domain"
  | "website_url"
  | "competitor_type"
  | "target_market"
  | "data_source"
  | "source_url"
  | "first_discovered_on"
  | "last_verified_at"
  | "verification_status"
>;
export type CompetitorObservationRow = Tables<"competitor_observations">;
export type KeywordGapRow = Tables<"competitor_keyword_gaps">;
export type IssueRow = Tables<"technical_seo_issues">;
export type IssuePageRow = Pick<Tables<"technical_seo_issue_pages">, "issue_id" | "page_id">;
/** Everything on a report except the raw extraction, which this screen never reads. */
export type ReportRow = Omit<Tables<"seo_reports">, "raw_extraction">;
export type PageRef = Pick<Tables<"website_pages">, "id" | "page_title" | "url" | "page_path" | "page_type">;

export type PageAreaLink = Pick<Tables<"website_page_service_areas">, "page_id" | "service_area_id" | "relation_state">;
export type MarketArea = Pick<Tables<"service_areas">, "id" | "name">;
export type OfficeCity = Pick<Tables<"client_locations">, "city" | "state">;

export const REPORT_COLUMNS =
  "id, client_id, report_date, date_range_start, date_range_end, average_position, keywords_top_3, keywords_top_10, keywords_top_30, keywords_total, visibility_score, organic_clicks, organic_impressions, search_engine, target_market, measurement_scope, rankings_dataset_id, pdf_url, data_source, source_url, first_discovered_on, last_verified_at, verification_status, record_key, created_at, created_by";

export interface SeoWorkbookRaw {
  keywords: KeywordRow[];
  keywordTargets: KeywordTargetRow[];
  snapshots: SnapshotRow[];
  competitors: CompetitorRow[];
  observations: CompetitorObservationRow[];
  gaps: KeywordGapRow[];
  issues: IssueRow[];
  issuePages: IssuePageRow[];
  reports: ReportRow[];
  pages: PageRef[];
  pageAreas?: PageAreaLink[];
  serviceAreas?: MarketArea[];
  offices?: OfficeCity[];
}

export const KEYWORD_STATUS_LABELS: Record<string, string> = {
  tracked: "Tracked",
  candidate: "Candidate",
  paused: "Paused",
  retired: "Retired",
};
export const INTENT_LABELS: Record<string, string> = {
  informational: "Informational",
  navigational: "Navigational",
  commercial: "Commercial",
  transactional: "Transactional",
  local: "Local",
  unknown: "Not classified",
};
export const DEVICE_LABELS: Record<string, string> = {
  desktop: "Desktop",
  mobile: "Mobile",
  not_applicable: "Not device specific",
};
export const ENGINE_LABELS: Record<string, string> = {
  google: "Google",
  bing: "Bing",
  youtube: "YouTube",
  other: "Other",
};
export const COMPETITOR_TYPE_LABELS: Record<string, string> = {
  direct: "Direct competitor",
  organic_search: "Search results competitor",
  local_pack: "Local map results competitor",
  paid_search: "Paid search competitor",
  aspirational: "Aspirational",
  other: "Other",
};
export const RELEVANCE_LABELS: Record<string, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
  not_relevant: "Not relevant",
};
export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
  info: "For information",
};
export const ISSUE_STATES = ["open", "in_progress", "regressed", "resolved", "ignored"] as const;
export type IssueState = (typeof ISSUE_STATES)[number];
export const ISSUE_STATE_LABELS: Record<IssueState, string> = {
  open: "Open",
  in_progress: "In progress",
  regressed: "Came back",
  resolved: "Resolved",
  ignored: "Ignored",
};

export const keywordStatusLabel = (v: string | null | undefined) => labelFrom(KEYWORD_STATUS_LABELS, v);
export const intentLabel = (v: string | null | undefined) => labelFrom(INTENT_LABELS, v);
export const deviceLabel = (v: string | null | undefined) => labelFrom(DEVICE_LABELS, v);
export const engineLabel = (v: string | null | undefined) => labelFrom(ENGINE_LABELS, v);
export const competitorTypeLabel = (v: string | null | undefined) => labelFrom(COMPETITOR_TYPE_LABELS, v);
export const relevanceLabel = (v: string | null | undefined) => (v ? labelFrom(RELEVANCE_LABELS, v) : "Not rated");
export const severityLabel = (v: string | null | undefined) => labelFrom(SEVERITY_LABELS, v);
export const issueStateLabel = (v: string | null | undefined) => labelFrom(ISSUE_STATE_LABELS, v);
/** "missing_meta_description" -> "Missing meta description". */
export const issueTypeLabel = (v: string | null | undefined) => humanize(v);

export const NOT_MARKET_SPECIFIC = "Not location specific";
/** An empty market means the keyword is not tied to a place. */
export const marketLabel = (v: string | null | undefined) => (v && v.trim() ? v : NOT_MARKET_SPECIFIC);

export const SITE_WIDE = "Site-wide";
/** An empty address means the issue affects the whole site. */
export const isSiteWide = (issue: Pick<IssueRow, "affected_url">) => !issue.affected_url || !issue.affected_url.trim();
export const affectedUrlLabel = (issue: Pick<IssueRow, "affected_url">) =>
  isSiteWide(issue) ? SITE_WIDE : issue.affected_url;

/** Open, in progress and came back all still need work. */
export const isOpenIssue = (issue: Pick<IssueRow, "issue_state">) =>
  issue.issue_state === "open" || issue.issue_state === "in_progress" || issue.issue_state === "regressed";

/* ------------------------------------------------------------------ */
/* Positions                                                           */
/* ------------------------------------------------------------------ */

export const NOT_MEASURED = "Not measured";

export const POSITION_BUCKETS = ["top3", "top10", "top20", "beyond", "not_measured"] as const;
export type PositionBucket = (typeof POSITION_BUCKETS)[number];
export const POSITION_BUCKET_LABELS: Record<PositionBucket, string> = {
  top3: "1 to 3",
  top10: "4 to 10",
  top20: "11 to 20",
  beyond: "21 and beyond",
  not_measured: NOT_MEASURED,
};

/** A missing position is its own bucket. It is never counted as a poor position. */
export function positionBucket(position: number | null | undefined): PositionBucket {
  if (position === null || position === undefined || !Number.isFinite(position) || position < 1) return "not_measured";
  if (position <= 3) return "top3";
  if (position <= 10) return "top10";
  if (position <= 20) return "top20";
  return "beyond";
}

export const positionLabel = (position: number | null | undefined) =>
  positionBucket(position) === "not_measured" ? NOT_MEASURED : String(position);

/** A known search depth tells us what was checked, even when the domain did not appear. */
export function readingLabel(s: SnapshotRow | null): string {
  const label = positionLabel(s?.position);
  if (label !== NOT_MEASURED) return label;
  if (s?.data_source === "seo_sprint_not_page_one") return "Outside page one";
  const depth = s?.data_source?.match(/(?:^|[_ -])top[_ -]?(\d+)(?:$|\D)/i)?.[1];
  return depth ? `Outside top ${depth}` : NOT_MEASURED;
}

/** Presence of a local pack alone says nothing about the client's placement. */
export function packLabel(s: SnapshotRow): string {
  const features = s.serp_features ?? [];
  const rank = features.find((item) => /^local_pack_rank_[1-3]$/.test(item));
  if (rank) return "Position " + rank.slice(-1);
  if (features.includes("local_pack_absent")) return "Not listed";
  if (features.includes("local_pack_none")) return "No pack shown";
  if (features.includes("local_pack")) return "Pack shown, rank unknown";
  return "Not checked";
}

/** Places gained since the earlier reading: positive is better. Null when either reading is missing. */
export function positionChange(latest: number | null | undefined, previous: number | null | undefined): number | null {
  if (positionBucket(latest) === "not_measured" || positionBucket(previous) === "not_measured") return null;
  return (previous as number) - (latest as number);
}

export function positionChangeLabel(change: number | null, hasLatest = true): string {
  if (change === null) return hasLatest ? "No earlier reading" : NOT_MEASURED;
  if (change === 0) return "No change";
  return change > 0 ? `Up ${change}` : `Down ${Math.abs(change)}`;
}

/* ------------------------------------------------------------------ */
/* Model                                                               */
/* ------------------------------------------------------------------ */

export interface KeywordTarget {
  pageId: string;
  page: PageRef | null;
  state: string;
}

export interface KeywordView {
  id: string;
  row: KeywordRow;
  /** Readings for this keyword, newest first. */
  history: SnapshotRow[];
  latest: SnapshotRow | null;
  previous: SnapshotRow | null;
  latestPosition: number | null;
  previousPosition: number | null;
  change: number | null;
  targets: KeywordTarget[];
  volumeReading?: SnapshotRow;
}

export interface CompetitorView {
  id: string;
  row: CompetitorRow;
  latest: CompetitorObservationRow | null;
}

export interface IssueView {
  id: string;
  row: IssueRow;
  pages: PageRef[];
}

export interface BucketCount<K extends string> {
  key: K;
  label: string;
  count: number;
}

export interface SeoOverviewStats {
  keywordsTotal: number;
  keywordsTracked: number;
  openIssues: number;
  openCritical: number;
  openHigh: number;
  competitors: number;
  keywordGaps: number;
  latestRankingDate: string | null;
  positionDistribution: BucketCount<PositionBucket>[];
  openIssuesBySeverity: BucketCount<Severity>[];
}

export interface SeoWorkbookModel {
  keywords: KeywordView[];
  keywordById: Map<string, KeywordView>;
  /** All readings, newest first. */
  snapshots: SnapshotRow[];
  competitors: CompetitorView[];
  gaps: KeywordGapRow[];
  issues: IssueView[];
  reports: ReportRow[];
  markets: MarketOption[];
  rankingPages: RankingPage[];
  overview: SeoOverviewStats;
  isEmpty: boolean;
}

const newestFirst = (a: SnapshotRow, b: SnapshotRow) =>
  compareValues(a.snapshot_date, b.snapshot_date, "desc") || compareValues(a.id, b.id);

/** How many tracked keywords sit in each position bucket, by their latest reading. */
export function positionDistribution(keywords: KeywordView[]): BucketCount<PositionBucket>[] {
  const counts = Object.fromEntries(POSITION_BUCKETS.map((b) => [b, 0])) as Record<PositionBucket, number>;
  for (const keyword of keywords) {
    if (keyword.row.status !== "tracked") continue;
    counts[positionBucket(keyword.latestPosition)] += 1;
  }
  return POSITION_BUCKETS.map((key) => ({ key, label: POSITION_BUCKET_LABELS[key], count: counts[key] }));
}

export function openIssuesBySeverity(
  issues: Pick<IssueRow, "issue_state" | "seo_severity">[],
): BucketCount<Severity>[] {
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const issue of issues) {
    if (!isOpenIssue(issue)) continue;
    if (issue.seo_severity in counts) counts[issue.seo_severity as Severity] += 1;
  }
  return SEVERITIES.map((key) => ({ key, label: SEVERITY_LABELS[key], count: counts[key] }));
}

export function buildSeoWorkbook(raw: SeoWorkbookRaw): SeoWorkbookModel {
  const pageById = new Map(raw.pages.map((p) => [p.id, p]));
  // Volume lookups share this table but contain no search results.
  const snapshots = raw.snapshots
    .filter((s) => s.data_source !== "dataforseo_google_ads_search_volume")
    .sort(newestFirst);
  const volumes = groupBy(raw.snapshots.filter((s) => s.search_volume != null).sort(newestFirst), (s) => s.keyword_id);
  const historyByKeyword = groupBy(snapshots, (s) => s.keyword_id);
  const targetsByKeyword = groupBy(raw.keywordTargets, (t) => t.keyword_id);

  const keywords: KeywordView[] = raw.keywords.map((row) => {
    const history = historyByKeyword.get(row.id) ?? [];
    const latest = history[0] ?? null;
    const previous = history[1] ?? null;
    const latestPosition = positionBucket(latest?.position) === "not_measured" ? null : (latest?.position ?? null);
    const previousPosition =
      positionBucket(previous?.position) === "not_measured" ? null : (previous?.position ?? null);
    return {
      id: row.id,
      row,
      history,
      latest,
      previous,
      latestPosition,
      previousPosition,
      change: positionChange(latestPosition, previousPosition),
      volumeReading: volumes.get(row.id)?.[0],
      targets: (targetsByKeyword.get(row.id) ?? []).map((t) => ({
        pageId: t.page_id,
        page: pageById.get(t.page_id) ?? null,
        state: t.relation_state,
      })),
    };
  });

  const observationsByCompetitor = groupBy(
    [...raw.observations].sort((a, b) => compareValues(a.snapshot_date, b.snapshot_date, "desc")),
    (o) => o.competitor_id,
  );
  const competitors: CompetitorView[] = raw.competitors.map((row) => ({
    id: row.id,
    row,
    latest: observationsByCompetitor.get(row.id)?.[0] ?? null,
  }));

  const pagesByIssue = groupBy(raw.issuePages, (l) => l.issue_id);
  const issues: IssueView[] = raw.issues.map((row) => ({
    id: row.id,
    row,
    pages: (pagesByIssue.get(row.id) ?? []).flatMap((l) => pageById.get(l.page_id) ?? []),
  }));

  const open = raw.issues.filter(isOpenIssue);
  const overview: SeoOverviewStats = {
    keywordsTotal: keywords.length,
    keywordsTracked: keywords.filter((k) => k.row.status === "tracked").length,
    openIssues: open.length,
    openCritical: open.filter((i) => i.seo_severity === "critical").length,
    openHigh: open.filter((i) => i.seo_severity === "high").length,
    competitors: competitors.length,
    keywordGaps: raw.gaps.length,
    latestRankingDate: snapshots[0]?.snapshot_date ?? null,
    positionDistribution: positionDistribution(keywords),
    openIssuesBySeverity: openIssuesBySeverity(raw.issues),
  };

  const keywordById = new Map(keywords.map((k) => [k.id, k]));
  return {
    keywords,
    keywordById,
    markets: marketOptions(raw.offices ?? [], keywordById, snapshots),
    rankingPages: latestRankingPages(raw, keywordById, snapshots),
    snapshots,
    competitors,
    gaps: raw.gaps,
    issues,
    reports: raw.reports,
    overview,
    isEmpty:
      keywords.length + snapshots.length + competitors.length + raw.gaps.length + issues.length + raw.reports.length ===
      0,
  };
}

/** A page in words: its title when there is one, otherwise its path or address. */
export const pageName = (page: Pick<PageRef, "page_title" | "page_path" | "url">) =>
  page.page_title?.trim() || page.page_path || page.url || "Untitled page";

/** A keyword's market is distinct from both the office address and the area a page covers. */
export interface MarketOption {
  key: string;
  label: string;
  value: string;
}

const marketKey = (v?: string | null) =>
  (v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[,\s]+/g, " ");
const marketTitle = (v: string) =>
  marketLabel(v.trim())
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/,\s*([a-z]{2})$/i, (_, state: string) => ", " + state.toUpperCase());

export function snapshotMarket(s: SnapshotRow, keywords: Map<string, KeywordView>) {
  const linked = s.keyword_id ? keywords.get(s.keyword_id) : undefined;
  return linked ? (linked.row.target_market?.trim() ?? "") : (s.location?.trim() ?? "");
}

function marketOptions(offices: OfficeCity[], keywords: Map<string, KeywordView>, snapshots: SnapshotRow[]) {
  const options = new Map<string, MarketOption>();
  const add = (v: string | null) => {
    const key = marketKey(v);
    if (!options.has(key)) options.set(key, { key, label: marketTitle(v ?? ""), value: v?.trim() ?? "" });
  };
  for (const k of keywords.values()) add(k.row.target_market);
  for (const s of snapshots) add(snapshotMarket(s, keywords));
  for (const o of offices) if (o.city?.trim()) add([o.city.trim(), o.state?.trim()].filter(Boolean).join(", "));
  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Preserve the account-level sections. Only organic search tabs display this filtered model. */
export function scopeSeoMarket(model: SeoWorkbookModel, market: MarketOption | undefined): SeoWorkbookModel {
  if (!market) return model;
  const keywords = model.keywords.filter((k) => marketKey(k.row.target_market) === market.key);
  const snapshots = model.snapshots.filter((s) => marketKey(snapshotMarket(s, model.keywordById)) === market.key);
  return {
    ...model,
    keywords,
    snapshots,
    rankingPages: model.rankingPages.filter((p) => marketKey(p.market) === market.key),
    overview: {
      ...model.overview,
      keywordsTotal: keywords.length,
      keywordsTracked: keywords.filter((k) => k.row.status === "tracked").length,
      positionDistribution: positionDistribution(keywords),
      latestRankingDate: snapshots[0]?.snapshot_date ?? null,
    },
  };
}

export interface RankingPage {
  id: string;
  snapshot: SnapshotRow;
  url: string;
  position: number;
  market: string;
  pageType: string;
  areas: { name: string; proposed: boolean }[];
  targets: string[];
  match: "Matches target" | "Different page" | "No target";
}

// Compare full hosts and paths. A similar path on an unrelated site must never inherit a client's service area.
function pageKey(address: string) {
  const url = safeHttpUrl(address);
  if (!url) return null;
  const { host, pathname, search } = new URL(url);
  return host.replace(/^www\./, "") + pathname.replace(/\/+$/, "") + search;
}

/** Only the latest check for each search context counts. A later miss supersedes an earlier ranking. */
function latestRankingPages(raw: SeoWorkbookRaw, keywords: Map<string, KeywordView>, snapshots: SnapshotRow[]) {
  const areaById = new Map((raw.serviceAreas ?? []).map((a) => [a.id, a.name]));
  const links = groupBy(raw.pageAreas ?? [], (l) => l.page_id);
  const inventory = new Map<string, PageRef>();
  for (const page of raw.pages) {
    const key = page.url && pageKey(page.url);
    if (key) inventory.set(key, page);
  }
  const seen = new Set<string>();
  const rows: RankingPage[] = [];
  for (const s of snapshots) {
    const market = snapshotMarket(s, keywords);
    const context = JSON.stringify([
      s.keyword_id || s.keyword.toLowerCase(),
      marketKey(market),
      s.search_engine,
      s.device ?? (s.keyword_id ? keywords.get(s.keyword_id)?.row.device : null),
      s.locale,
    ]);
    if (seen.has(context)) continue;
    seen.add(context);
    if (s.position === null || positionBucket(s.position) === "not_measured" || !s.url) continue;
    const key = pageKey(s.url);
    if (!key) continue;
    const page = inventory.get(key);
    const areas = (page ? (links.get(page.id) ?? []) : []).flatMap((link) => {
      const name = areaById.get(link.service_area_id);
      return name ? [{ name, proposed: link.relation_state !== "verified" }] : [];
    });
    const kw = s.keyword_id ? keywords.get(s.keyword_id) : undefined;
    const targets = (kw?.targets ?? []).flatMap((t) => (t.page ? [t.page.url || t.page.page_path] : []));
    if (!kw?.targets.length && kw?.row.target_url_raw) targets.push(kw.row.target_url_raw);
    const matches = targets.some((t) => {
      if (t.startsWith("/") && !t.startsWith("//")) return !!page && page.page_path === t;
      return pageKey(t) === key;
    });
    rows.push({
      id: s.id,
      snapshot: s,
      url: s.url,
      position: s.position,
      market,
      areas,
      targets,
      pageType: page?.page_type || "unknown",
      match: !targets.length ? "No target" : matches ? "Matches target" : "Different page",
    });
  }
  return rows;
}
