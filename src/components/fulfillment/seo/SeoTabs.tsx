import { useMemo, useState } from "react";
import type { LinkedTasksState } from "@/hooks/useLinkedTasks";
import {
  NOT_RECORDED,
  VERIFICATION_LABELS,
  VERIFICATION_STATUSES,
  formatDate,
  formatMoney,
  formatNumber,
  verificationLabel,
} from "@/lib/fulfillment/records";
import {
  DEVICE_LABELS,
  INTENT_LABELS,
  ISSUE_STATES,
  ISSUE_STATE_LABELS,
  KEYWORD_STATUS_LABELS,
  NOT_MEASURED,
  RELEVANCE_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
  SITE_WIDE,
  affectedUrlLabel,
  competitorTypeLabel,
  deviceLabel,
  engineLabel,
  intentLabel,
  isSiteWide,
  issueStateLabel,
  issueTypeLabel,
  keywordStatusLabel,
  marketLabel,
  pageName,
  positionChangeLabel,
  positionLabel,
  readingLabel,
  packLabel,
  snapshotMarket,
  relevanceLabel,
  severityLabel,
  type CompetitorView,
  type IssueView,
  type KeywordGapRow,
  type KeywordView,
  type ReportRow,
  type SeoWorkbookModel,
  type SnapshotRow,
} from "@/lib/fulfillment/seo";
import { LinkStateBadge, VerificationBadge } from "../shared/badges";
import { DetailPanel, ExternalAddress, Field, Fields, None, Provenance, Section } from "../shared/DetailPanel";
import { AddButton, EditActions, EditButton, RecordTools } from "../shared/edit/RecordTools";
import { LinkedTasks } from "../shared/LinkedTasks";
import { RecordTable, type Column } from "../shared/RecordTable";
import { optionsFrom } from "@/lib/fulfillment/records";
import { IssueStateBadge, KeywordStatusBadge, PositionChange, SeverityBadge } from "./badges";
import { KeywordForm, KeywordTargetPagesForm } from "./KeywordForms";

const entries = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const VERIFICATION_OPTIONS = optionsFrom(VERIFICATION_STATUSES, (v) => VERIFICATION_LABELS[v as keyof typeof VERIFICATION_LABELS]);
const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;
const position = (value: number | null | undefined) =>
  positionLabel(value) === NOT_MEASURED ? muted(NOT_MEASURED) : positionLabel(value);
const number = (value: number | null | undefined, digits = 0) =>
  value === null || value === undefined ? muted(NOT_RECORDED) : formatNumber(value, digits);

/* ------------------------------------------------------------------ */
/* Keywords                                                            */
/* ------------------------------------------------------------------ */

const KEYWORD_COLUMNS: Column<KeywordView>[] = [
  { key: "keyword", label: "Keyword", className: "min-w-[14rem]", cell: (k) => k.row.keyword, sort: (k) => k.row.keyword },
  {
    key: "market",
    label: "Market",
    cell: (k) => marketLabel(k.row.target_market),
    sort: (k) => k.row.target_market || null,
    csv: (k) => marketLabel(k.row.target_market),
  },
  { key: "device", label: "Device", cell: (k) => deviceLabel(k.row.device), sort: (k) => deviceLabel(k.row.device) },
  {
    key: "intent",
    label: "Intent",
    cell: (k) => intentLabel(k.row.keyword_intent),
    sort: (k) => intentLabel(k.row.keyword_intent),
  },
  {
    key: "status",
    label: "Status",
    cell: (k) => <KeywordStatusBadge status={k.row.status} />,
    sort: (k) => keywordStatusLabel(k.row.status),
  },
  {
    key: "position",
    label: "Latest position",
    numeric: true,
    cell: (k) => k.latestPosition === null ? muted(readingLabel(k.latest)) : k.latestPosition,
    sort: (k) => k.latestPosition,
    csv: (k) => k.latestPosition ?? readingLabel(k.latest),
  },
  {
    key: "change",
    label: "Change",
    cell: (k) => <PositionChange change={k.change} hasLatest={k.latestPosition !== null} />,
    sort: (k) => k.change,
    csv: (k) => positionChangeLabel(k.change, k.latestPosition !== null),
  },
  {
    key: "verification",
    label: "Verification",
    cell: (k) => <VerificationBadge status={k.row.verification_status} />,
    sort: (k) => verificationLabel(k.row.verification_status),
  },
];

function KeywordDetail({ keyword, linked, onClose }: { keyword: KeywordView; linked: LinkedTasksState; onClose: () => void }) {
  const k = keyword.row;
  const [form, setForm] = useState<"keyword" | "targets" | null>(null);
  const close = (open: boolean) => !open && setForm(null);
  return (
    <DetailPanel
      eyebrow="Selected keyword"
      title={k.keyword}
      onClose={onClose}
      badges={
        <>
          <KeywordStatusBadge status={k.status} />
          <VerificationBadge status={k.verification_status} />
        </>
      }
    >
      <EditActions>
        <EditButton label="Edit keyword" onClick={() => setForm("keyword")} />
        <EditButton label="Set target pages" onClick={() => setForm("targets")} />
      </EditActions>
      {form === "keyword" && <KeywordForm keyword={k} onOpenChange={close} />}
      {form === "targets" && <KeywordTargetPagesForm keyword={keyword} onOpenChange={close} />}
      <Section title="Keyword">
        <Fields>
          <Field label="Search engine">{engineLabel(k.search_engine)}</Field>
          <Field label="Device">{deviceLabel(k.device)}</Field>
          <Field label="Market">{marketLabel(k.target_market)}</Field>
          <Field label="Language and region">{k.locale || NOT_RECORDED}</Field>
          <Field label="Intent">{intentLabel(k.keyword_intent)}</Field>
          <Field label="Status">{keywordStatusLabel(k.status)}</Field>
          <Field label="Latest position">{readingLabel(keyword.latest)}</Field>
          {keyword.volumeReading && (
            <Field label="Monthly searches" wide>
              {number(keyword.volumeReading.search_volume)} · {marketLabel(keyword.volumeReading.location)} · {formatDate(keyword.volumeReading.snapshot_date)}
            </Field>
          )}
          <Field label="Change since the reading before">
            <PositionChange change={keyword.change} hasLatest={keyword.latestPosition !== null} />
          </Field>
          {keyword.latestPosition !== null && keyword.latest?.url && (
            <Field label="Latest ranking page" wide>
              <ExternalAddress url={keyword.latest.url} />
            </Field>
          )}
          {k.target_url_raw && (
            <Field label="Target address as first written" wide>
              <span className="break-all">{k.target_url_raw}</span>
            </Field>
          )}
        </Fields>
      </Section>

      <Section title={`Target pages (${keyword.targets.length})`}>
        {keyword.targets.length === 0 ? (
          <None>No page has been chosen to rank for this keyword.</None>
        ) : (
          <ul className="space-y-2">
            {keyword.targets.map((target) => (
              <li
                key={target.pageId}
                className={`space-y-1 rounded-md border p-2 ${target.state === "proposed" ? "border-dashed" : ""}`}
              >
                <p className="break-words text-sm font-medium">{target.page ? pageName(target.page) : "Page not available"}</p>
                {target.page && (
                  <p className="break-all text-xs text-muted-foreground">{target.page.url ?? target.page.page_path}</p>
                )}
                <LinkStateBadge state={target.state} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`Position history (${keyword.history.length})`}>
        {keyword.history.length === 0 ? (
          <None>No position has been measured for this keyword yet.</None>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {keyword.history.map((reading) => (
              <li key={reading.id} className="flex items-baseline justify-between gap-3 px-3 py-2">
                <span>{formatDate(reading.snapshot_date)}</span>
                <span className="tabular-nums">
                  {positionLabel(reading.position) === NOT_MEASURED
                    ? muted(readingLabel(reading))
                    : `Position ${reading.position}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <LinkedTasks linked={linked} sourceType="keyword" sourceId={keyword.id} />
      <Provenance record={k} />
      <RecordTools recordType="keyword" recordId={k.id} status={k.verification_status} lastVerifiedAt={k.last_verified_at} />
    </DetailPanel>
  );
}

export function KeywordsTab({ model, linked, defaultMarket }: { model: SeoWorkbookModel; linked: LinkedTasksState; defaultMarket?: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
    {adding && <KeywordForm onOpenChange={setAdding} defaultMarket={defaultMarket} />}
    <RecordTable
      name="Keywords"
      toolbar={<AddButton label="Add keyword" onClick={() => setAdding(true)} />}
      rows={model.keywords}
      getId={(k) => k.id}
      columns={KEYWORD_COLUMNS}
      searchText={(k) => `${k.row.keyword} ${k.row.target_market}`}
      initialSort={{ key: "keyword", direction: "asc" }}
      filters={[
        { key: "status", label: "Filter by status", allLabel: "All statuses", value: (k) => k.row.status, options: entries(KEYWORD_STATUS_LABELS) },
        { key: "intent", label: "Filter by intent", allLabel: "All intents", value: (k) => k.row.keyword_intent, options: entries(INTENT_LABELS) },
        { key: "device", label: "Filter by device", allLabel: "All devices", value: (k) => k.row.device, options: entries(DEVICE_LABELS) },
        {
          key: "verification",
          label: "Filter by verification",
          allLabel: "All verification",
          value: (k) => k.row.verification_status,
          options: VERIFICATION_OPTIONS,
        },
      ]}
      exportable
      emptyText="No keywords recorded for this selection yet."
      detailLabel="Keyword details"
      detail={(keyword, onClose) => <KeywordDetail keyword={keyword} linked={linked} onClose={onClose} />}
    />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Rankings                                                            */
/* ------------------------------------------------------------------ */

const RANKING_COLUMNS: Column<SnapshotRow>[] = [
  { key: "date", label: "Date", cell: (s) => formatDate(s.snapshot_date), sort: (s) => s.snapshot_date },
  { key: "keyword", label: "Keyword", className: "min-w-[14rem]", cell: (s) => s.keyword, sort: (s) => s.keyword },
  {
    key: "position",
    label: "Position",
    numeric: true,
    cell: (s) => s.position === null ? muted(readingLabel(s)) : position(s.position),
    sort: (s) => (positionLabel(s.position) === NOT_MEASURED ? null : s.position),
    csv: (s) => (positionLabel(s.position) === NOT_MEASURED ? readingLabel(s) : s.position),
  },
  {
    key: "pack",
    label: "Google local pack",
    cell: packLabel,
    sort: packLabel,
    csv: packLabel,
  },
  {
    key: "url",
    label: "Ranking page",
    className: "min-w-[14rem] max-w-[22rem]",
    cell: (s) => (s.url ? <span className="break-all">{s.url}</span> : muted(NOT_RECORDED)),
    sort: (s) => s.url,
  },
  { key: "engine", label: "Search engine", cell: (s) => engineLabel(s.search_engine), sort: (s) => s.search_engine },
  { key: "device", label: "Device", cell: (s) => deviceLabel(s.device), sort: (s) => s.device },
  { key: "location", label: "Location", cell: (s) => s.location || muted(NOT_RECORDED), sort: (s) => s.location },
  { key: "volume", label: "Monthly searches", numeric: true, cell: (s) => number(s.search_volume), sort: (s) => s.search_volume },
  { key: "difficulty", label: "Difficulty", numeric: true, cell: (s) => number(s.keyword_difficulty, 1), sort: (s) => s.keyword_difficulty },
  {
    key: "cpc",
    label: "Cost per click",
    numeric: true,
    cell: (s) => (s.cpc === null ? muted(NOT_RECORDED) : formatMoney(s.cpc)),
    sort: (s) => s.cpc,
  },
];

export function RankingsTab({ model }: { model: SeoWorkbookModel }) {
  return (
    <RecordTable
      name="Rankings"
      rows={model.snapshots}
      getId={(s) => s.id}
      columns={[
        ...RANKING_COLUMNS,
        {
          key: "market", label: "Keyword market",
          cell: (s) => marketLabel(snapshotMarket(s, model.keywordById)),
          sort: (s) => snapshotMarket(s, model.keywordById),
        },
        { key: "source", label: "Data source", cell: (s) => s.data_source || NOT_RECORDED, sort: (s) => s.data_source },
      ]}
      searchText={(s) => `${s.keyword} ${s.url ?? ""} ${s.location ?? ""} ${snapshotMarket(s, model.keywordById)}`}
      initialSort={{ key: "date", direction: "desc" }}
      exportable
      emptyText="No rankings have been recorded for this selection yet."
    />
  );
}

/* ------------------------------------------------------------------ */
/* Competitors                                                         */
/* ------------------------------------------------------------------ */

const COMPETITOR_COLUMNS: Column<CompetitorView>[] = [
  { key: "name", label: "Competitor", className: "min-w-[12rem]", cell: (c) => c.row.name, sort: (c) => c.row.name },
  { key: "domain", label: "Domain", cell: (c) => c.row.domain || muted(NOT_RECORDED), sort: (c) => c.row.domain },
  {
    key: "type",
    label: "Type",
    cell: (c) => (c.row.competitor_type ? competitorTypeLabel(c.row.competitor_type) : muted("Not classified")),
    sort: (c) => c.row.competitor_type,
    csv: (c) => (c.row.competitor_type ? competitorTypeLabel(c.row.competitor_type) : ""),
  },
  { key: "market", label: "Market", cell: (c) => c.row.target_market || muted(NOT_RECORDED), sort: (c) => c.row.target_market },
  {
    key: "observed",
    label: "Last observed",
    cell: (c) => (c.latest ? formatDate(c.latest.snapshot_date) : muted("Never observed")),
    sort: (c) => c.latest?.snapshot_date,
  },
  {
    key: "keywords",
    label: "Estimated keywords",
    numeric: true,
    cell: (c) => number(c.latest?.estimated_organic_keywords),
    sort: (c) => c.latest?.estimated_organic_keywords,
  },
  {
    key: "traffic",
    label: "Estimated monthly visits",
    numeric: true,
    cell: (c) => number(c.latest?.estimated_organic_traffic),
    sort: (c) => c.latest?.estimated_organic_traffic,
  },
  {
    key: "shared",
    label: "Shared keywords",
    numeric: true,
    cell: (c) => number(c.latest?.shared_keywords),
    sort: (c) => c.latest?.shared_keywords,
  },
  {
    key: "average",
    label: "Average position",
    numeric: true,
    cell: (c) => number(c.latest?.average_position, 1),
    sort: (c) => c.latest?.average_position,
  },
  {
    key: "verification",
    label: "Verification",
    cell: (c) => <VerificationBadge status={c.row.verification_status} />,
    sort: (c) => verificationLabel(c.row.verification_status),
  },
];

export function CompetitorsTab({ model }: { model: SeoWorkbookModel }) {
  return (
    <RecordTable
      name="Competitors"
      rows={model.competitors}
      getId={(c) => c.id}
      columns={COMPETITOR_COLUMNS}
      searchText={(c) => `${c.row.name} ${c.row.domain ?? ""} ${c.row.target_market ?? ""}`}
      initialSort={{ key: "name", direction: "asc" }}
      exportable
      emptyText="No competitors recorded for this client yet."
    />
  );
}

/* ------------------------------------------------------------------ */
/* Keyword gaps                                                        */
/* ------------------------------------------------------------------ */

const GAP_COLUMNS: Column<KeywordGapRow>[] = [
  { key: "keyword", label: "Keyword", className: "min-w-[14rem]", cell: (g) => g.keyword, sort: (g) => g.keyword },
  { key: "competitor", label: "Competitor", cell: (g) => g.competitor_domain, sort: (g) => g.competitor_domain },
  {
    key: "position",
    label: "Their position",
    numeric: true,
    cell: (g) => position(g.organic_position),
    sort: (g) => g.organic_position,
  },
  { key: "volume", label: "Monthly searches", numeric: true, cell: (g) => number(g.search_volume), sort: (g) => g.search_volume },
  { key: "difficulty", label: "Difficulty", numeric: true, cell: (g) => number(g.keyword_difficulty, 1), sort: (g) => g.keyword_difficulty },
  {
    key: "cpc",
    label: "Cost per click",
    numeric: true,
    cell: (g) => (g.cpc === null ? muted(NOT_RECORDED) : formatMoney(g.cpc, g.cpc_currency)),
    sort: (g) => g.cpc,
  },
  {
    key: "relevance",
    label: "Relevance",
    cell: (g) => (g.relevance ? relevanceLabel(g.relevance) : muted("Not rated")),
    sort: (g) => (g.relevance ? ["high", "medium", "low", "not_relevant"].indexOf(g.relevance) : null),
    csv: (g) => relevanceLabel(g.relevance),
  },
  {
    key: "market",
    label: "Market",
    cell: (g) => marketLabel(g.target_market),
    sort: (g) => g.target_market || null,
    csv: (g) => marketLabel(g.target_market),
  },
  { key: "date", label: "Observed", cell: (g) => formatDate(g.snapshot_date), sort: (g) => g.snapshot_date },
  {
    key: "verification",
    label: "Verification",
    cell: (g) => <VerificationBadge status={g.verification_status} />,
    sort: (g) => verificationLabel(g.verification_status),
  },
];

export function KeywordGapsTab({ model }: { model: SeoWorkbookModel }) {
  return (
    <RecordTable
      name="Keyword gaps"
      rows={model.gaps}
      getId={(g) => g.id}
      columns={GAP_COLUMNS}
      searchText={(g) => `${g.keyword} ${g.competitor_domain} ${g.target_market}`}
      initialSort={{ key: "volume", direction: "desc" }}
      filters={[
        {
          key: "relevance",
          label: "Filter by relevance",
          allLabel: "All relevance",
          value: (g) => g.relevance,
          options: entries(RELEVANCE_LABELS),
        },
      ]}
      exportable
      emptyText="No keyword gaps recorded for this client yet."
    />
  );
}

/* ------------------------------------------------------------------ */
/* Technical issues                                                    */
/* ------------------------------------------------------------------ */

const where = (issue: IssueView) =>
  isSiteWide(issue.row) ? (
    <span className="font-medium">{SITE_WIDE}</span>
  ) : (
    <span className="break-all">{issue.row.affected_url}</span>
  );

const ISSUE_COLUMNS: Column<IssueView>[] = [
  {
    key: "issue",
    label: "Issue",
    className: "min-w-[12rem]",
    cell: (i) => issueTypeLabel(i.row.issue_type),
    sort: (i) => issueTypeLabel(i.row.issue_type),
  },
  {
    key: "where",
    label: "Where",
    className: "min-w-[14rem] max-w-[24rem]",
    cell: where,
    sort: (i) => affectedUrlLabel(i.row),
  },
  {
    key: "severity",
    label: "Severity",
    cell: (i) => <SeverityBadge severity={i.row.seo_severity} />,
    sort: (i) => (SEVERITIES as readonly string[]).indexOf(i.row.seo_severity),
    csv: (i) => severityLabel(i.row.seo_severity),
  },
  {
    key: "state",
    label: "State",
    cell: (i) => <IssueStateBadge state={i.row.issue_state} />,
    sort: (i) => (ISSUE_STATES as readonly string[]).indexOf(i.row.issue_state),
    csv: (i) => issueStateLabel(i.row.issue_state),
  },
  { key: "found", label: "First found", cell: (i) => formatDate(i.row.first_discovered_on), sort: (i) => i.row.first_discovered_on },
  {
    key: "resolved",
    label: "Resolved",
    cell: (i) => (i.row.resolved_on ? formatDate(i.row.resolved_on) : muted("Not resolved")),
    sort: (i) => i.row.resolved_on,
  },
  {
    key: "verification",
    label: "Verification",
    cell: (i) => <VerificationBadge status={i.row.verification_status} />,
    sort: (i) => verificationLabel(i.row.verification_status),
  },
];

function IssueDetail({ issue, linked, onClose }: { issue: IssueView; linked: LinkedTasksState; onClose: () => void }) {
  const i = issue.row;
  return (
    <DetailPanel
      eyebrow="Selected issue"
      title={issueTypeLabel(i.issue_type)}
      onClose={onClose}
      badges={
        <>
          <SeverityBadge severity={i.seo_severity} />
          <IssueStateBadge state={i.issue_state} />
          <VerificationBadge status={i.verification_status} />
        </>
      }
    >
      <Section title="Issue">
        {i.issue_state === "regressed" && (
          <p className="rounded-md border-2 border-red-300 bg-red-50 p-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            This issue was fixed before and has come back.
          </p>
        )}
        <Fields>
          <Field label="Where" wide>
            {isSiteWide(i) ? `${SITE_WIDE}: this affects the whole site, not one page.` : <ExternalAddress url={i.affected_url} />}
          </Field>
          <Field label="Severity">{severityLabel(i.seo_severity)}</Field>
          <Field label="State">{issueStateLabel(i.issue_state)}</Field>
          <Field label="First found">{formatDate(i.first_discovered_on)}</Field>
          <Field label="Last checked">{formatDate(i.snapshot_date)}</Field>
          <Field label="Resolved">{i.resolved_on ? formatDate(i.resolved_on) : "Not resolved"}</Field>
          <Field label="Page response code">{i.http_status ?? NOT_RECORDED}</Field>
          {i.on_page_score !== null && <Field label="On-page score">{formatNumber(i.on_page_score, 1)}</Field>}
          {i.h1 && (
            <Field label="Main heading on the page" wide>
              {i.h1}
            </Field>
          )}
          <Field label="Notes" wide>
            {i.notes ? <span className="whitespace-pre-wrap">{i.notes}</span> : NOT_RECORDED}
          </Field>
        </Fields>
      </Section>

      <Section title={`Linked pages (${issue.pages.length})`}>
        {issue.pages.length === 0 ? (
          <None>
            {isSiteWide(i) ? "A site-wide issue is not tied to one page." : "No page in the inventory is linked to this issue."}
          </None>
        ) : (
          <ul className="space-y-2">
            {issue.pages.map((page) => (
              <li key={page.id} className="space-y-1 rounded-md border p-2">
                <p className="break-words text-sm font-medium">{pageName(page)}</p>
                <p className="break-all text-xs text-muted-foreground">{page.url ?? page.page_path}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <LinkedTasks linked={linked} sourceType="technical_seo_issue" sourceId={issue.id} />
      <Provenance record={i} />
    </DetailPanel>
  );
}

export function TechnicalIssuesTab({ model, linked }: { model: SeoWorkbookModel; linked: LinkedTasksState }) {
  return (
    <RecordTable
      name="Technical issues"
      rows={model.issues}
      getId={(i) => i.id}
      columns={ISSUE_COLUMNS}
      searchText={(i) => `${issueTypeLabel(i.row.issue_type)} ${affectedUrlLabel(i.row)} ${i.row.notes ?? ""}`}
      initialSort={{ key: "severity", direction: "asc" }}
      filters={[
        {
          key: "state",
          label: "Filter by state",
          allLabel: "All states",
          value: (i) => i.row.issue_state,
          options: optionsFrom(ISSUE_STATES, (v) => ISSUE_STATE_LABELS[v as keyof typeof ISSUE_STATE_LABELS]),
        },
        {
          key: "severity",
          label: "Filter by severity",
          allLabel: "All severities",
          value: (i) => i.row.seo_severity,
          options: optionsFrom(SEVERITIES, (v) => SEVERITY_LABELS[v as keyof typeof SEVERITY_LABELS]),
        },
      ]}
      exportable
      emptyText="No technical issues recorded for this client yet."
      detailLabel="Issue details"
      detail={(issue, onClose) => <IssueDetail issue={issue} linked={linked} onClose={onClose} />}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

const period = (r: ReportRow) =>
  r.date_range_start && r.date_range_end
    ? `${formatDate(r.date_range_start)} to ${formatDate(r.date_range_end)}`
    : NOT_RECORDED;

function useReportColumns(): Column<ReportRow>[] {
  return useMemo(
    () => [
      { key: "date", label: "Report date", cell: (r) => formatDate(r.report_date), sort: (r) => r.report_date },
      { key: "market", label: "Market", cell: (r) => r.target_market || NOT_RECORDED, sort: (r) => r.target_market },
      { key: "scope", label: "Scope", cell: (r) => r.measurement_scope || NOT_RECORDED, sort: (r) => r.measurement_scope },
      { key: "period", label: "Period covered", cell: (r) => period(r), sort: (r) => r.date_range_start, csv: (r) => period(r) },
      { key: "engine", label: "Search engine", cell: (r) => engineLabel(r.search_engine), sort: (r) => r.search_engine },
      { key: "average", label: "Average position", numeric: true, cell: (r) => number(r.average_position, 1), sort: (r) => r.average_position },
      { key: "top3", label: "In top 3", numeric: true, cell: (r) => number(r.keywords_top_3), sort: (r) => r.keywords_top_3 },
      { key: "top10", label: "In top 10", numeric: true, cell: (r) => number(r.keywords_top_10), sort: (r) => r.keywords_top_10 },
      { key: "top30", label: "In top 30", numeric: true, cell: (r) => number(r.keywords_top_30), sort: (r) => r.keywords_top_30 },
      { key: "total", label: "Keywords", numeric: true, cell: (r) => number(r.keywords_total), sort: (r) => r.keywords_total },
      { key: "clicks", label: "Search clicks", numeric: true, cell: (r) => number(r.organic_clicks), sort: (r) => r.organic_clicks },
      {
        key: "impressions",
        label: "Search impressions",
        numeric: true,
        cell: (r) => number(r.organic_impressions),
        sort: (r) => r.organic_impressions,
      },
      {
        key: "verification",
        label: "Verification",
        cell: (r) => <VerificationBadge status={r.verification_status} />,
        sort: (r) => verificationLabel(r.verification_status),
      },
      {
        key: "file",
        label: "Report file",
        cell: (r) => (r.pdf_url ? <ExternalAddress url={r.pdf_url} label="Open report" /> : r.source_url ? <ExternalAddress url={r.source_url} label="Source" /> : muted("No file")),
        csv: (r) => r.pdf_url ?? r.source_url ?? "",
      },
    ],
    [],
  );
}

export function ReportsTab({ model }: { model: SeoWorkbookModel }) {
  const columns = useReportColumns();
  return (
    <RecordTable
      name="Reports"
      rows={model.reports}
      searchText={(r) => [r.target_market, r.measurement_scope, r.data_source].join(" ")}
      searchLabel="Search markets or report scope"
      getId={(r) => r.id}
      columns={columns}
      initialSort={{ key: "date", direction: "desc" }}
      exportable
      emptyText="No SEO reports recorded for this client yet."
    />
  );
}
