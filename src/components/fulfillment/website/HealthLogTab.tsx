import { Fragment, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Contrast,
  History,
  Info,
  ShieldQuestion,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LinkedTasksState } from "@/hooks/useLinkedTasks";
import { todayISO } from "@/lib/fulfillment/modules";
import { formatDate } from "@/lib/fulfillment/records";
import { useHealthReports } from "@/hooks/useWebsiteManagement";
import {
  COLLECTION_FAILED_NOTE,
  COLLECTION_FAILED_TITLE,
  HEALTH_CHECKS,
  HEALTH_CHECK_LABELS,
  HEALTH_CHECK_SHORT_LABELS,
  HEALTH_LOG_DAYS,
  HEALTH_RESULTS,
  HEALTH_RESULT_LABELS,
  HEALTH_SUMMARIES,
  HEALTH_SUMMARY_LABELS,
  HEALTH_SUMMARY_MEANINGS,
  checksTestedLabel,
  clockTime,
  collectionReasonText,
  collectionStatusLabel,
  coverageLabel,
  daySummary,
  entryPointFlags,
  entryPointLabel,
  entryPointStatus,
  expiryInfo,
  expiryText,
  findingKindLabel,
  healthCheckLabel,
  healthResult,
  healthRowsForSite,
  healthSites,
  healthSummary,
  parseEntryPoints,
  parseFindings,
  recoveryLine,
  responseTimeLabel,
  type EntryPoint,
  type HealthCheckRow,
  type HealthDay,
  type HealthFinding,
  type HealthResult,
  type HealthSummaryKey,
  type MonitoredSite,
  type WebsiteHealthData,
} from "@/lib/fulfillment/website";
import { formatDateTime } from "@/lib/fulfillment/work";
import { TONES, TonePill, pill } from "../shared/badges";
import { DetailPanel, Field, Fields, None, Section } from "../shared/DetailPanel";
import { useEditScope } from "../shared/edit/scope";
import { LinkedTasks } from "../shared/LinkedTasks";
import { EmptyCard } from "../shared/states";
import { InlineError } from "../work/badges";
import { MonitoredSites } from "./MonitoredSites";
import { OtherChecks } from "./OtherChecks";
import { cn } from "@/lib/utils";

/**
 * Each result has its own icon and its own words. "Not tested" is a plain
 * dashed grey: it must never look like a pass.
 */
const RESULT_STYLES: Record<HealthResult, { icon: LucideIcon; className: string }> = {
  pass: { icon: CheckCircle2, className: TONES.green },
  warn: { icon: AlertTriangle, className: TONES.amber },
  fail: { icon: XCircle, className: TONES.red },
  unknown: { icon: CircleDashed, className: TONES.dashed },
};

interface BadgeProps {
  result: unknown;
  className?: string;
  /** Icon only, for a narrow table cell. The words stay in the page for screen readers and show on hover. */
  compact?: boolean;
  /** What was checked, for the hover text of a compact badge, for example "Sitemap". */
  subject?: string;
}

export function HealthResultBadge({ result, className, compact, subject }: BadgeProps) {
  const value = healthResult(result);
  const style = RESULT_STYLES[value];
  const Icon = style.icon;
  const label = HEALTH_RESULT_LABELS[value];
  if (compact) {
    return (
      <span
        className={cn("inline-flex h-6 w-6 items-center justify-center rounded-full border", style.className, className)}
        data-result={value}
        title={subject ? `${subject}: ${label}` : label}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return (
    <span className={cn(pill, style.className, className)} data-result={value}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {HEALTH_RESULT_LABELS[value]}
    </span>
  );
}

/**
 * The day in one word. A partly tested day is dashed and blue with its own
 * icon and the words "Passing so far"; only a day with all eight checks
 * tested and passed is green. An untrusted collection is neither.
 */
const SUMMARY_STYLES: Record<HealthSummaryKey, { icon: LucideIcon; className: string }> = {
  fail: { icon: XCircle, className: TONES.red },
  warn: { icon: AlertTriangle, className: TONES.amber },
  collection_failed: { icon: ShieldQuestion, className: TONES.dashed },
  unknown: { icon: CircleDashed, className: TONES.dashed },
  partial_pass: { icon: Contrast, className: cn(TONES.sky, "border-dashed") },
  pass: { icon: CheckCircle2, className: TONES.green },
};

export function DaySummaryBadge({ summary, className }: { summary: HealthSummaryKey; className?: string }) {
  const style = SUMMARY_STYLES[summary];
  const Icon = style.icon;
  return (
    <span className={cn(pill, style.className, className)} data-summary={summary} title={HEALTH_SUMMARY_MEANINGS[summary]}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {HEALTH_SUMMARY_LABELS[summary]}
    </span>
  );
}

/** Said wherever the latest look at a site could not be believed. Not red: it is not an outage. */
function CollectionFailed({ reason, className }: { reason: string | null | undefined; className?: string }) {
  return (
    <p className={cn("flex items-start gap-1.5", className)} data-collection="untrusted">
      <ShieldQuestion className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        <span className="font-medium text-foreground">{COLLECTION_FAILED_TITLE}</span>
        {collectionReasonText(reason)} {COLLECTION_FAILED_NOTE}
      </span>
    </p>
  );
}

const confirmedLabel = (confirmed: boolean | null | undefined) =>
  confirmed === true ? "Independently confirmed" : "Not independently confirmed";

function FindingList({ findings }: { findings: HealthFinding[] }) {
  return (
    <ul className="space-y-2">
      {findings.map((finding, index) => {
        const kind = findingKindLabel(finding.kind);
        return (
          <li key={`${finding.check}:${index}`} className="space-y-1 rounded-md border p-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-medium">{healthCheckLabel(finding.check)}</span>
              <HealthResultBadge result={finding.result} />
              {kind && <TonePill>{kind}</TonePill>}
              {finding.entryPoint && <span className="text-xs text-muted-foreground">{entryPointLabel(finding.entryPoint)}</span>}
            </div>
            {finding.detail && <p className="break-words text-sm text-muted-foreground">{finding.detail}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function EntryPointTable({ points }: { points: EntryPoint[] }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Entry points requested for this day</caption>
        <thead className="text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="px-2 py-1.5 font-medium">Entry point</th>
            <th scope="col" className="px-2 py-1.5 font-medium">Status</th>
            <th scope="col" className="px-2 py-1.5 font-medium">Ended at</th>
            <th scope="col" className="px-2 py-1.5 font-medium">Flags</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point, index) => {
            const flags = entryPointFlags(point);
            return (
              <tr key={`${point.label}:${index}`} className="border-b align-top last:border-b-0" data-entry-point={point.label}>
                <th scope="row" className="px-2 py-1.5 font-medium">
                  {entryPointLabel(point.label)}
                  <span className="block break-all font-normal text-muted-foreground">{point.requestedUrl}</span>
                </th>
                <td className="px-2 py-1.5" data-state={point.state}>
                  {entryPointStatus(point)}
                  {point.error && <span className="block break-words text-muted-foreground">{point.error}</span>}
                </td>
                <td className="break-all px-2 py-1.5">{point.finalUrl ?? <span className="text-muted-foreground">Not recorded</span>}</td>
                <td className="px-2 py-1.5">
                  {flags.length === 0 ? (
                    <span className="text-muted-foreground">None</span>
                  ) : (
                    <span className="flex flex-wrap gap-1">
                      {flags.map((f) => (
                        <TonePill key={f} tone={f === "Skipped" ? "dashed" : "red"} icon={f === "Skipped" ? CircleDashed : AlertTriangle}>
                          {f}
                        </TonePill>
                      ))}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The reports received for the day, in time order, including the ones that did not change what is shown. */
function ReportHistory({ row }: { row: HealthDay }) {
  const { clientId } = useEditScope();
  const { data, isLoading, isError } = useHealthReports(clientId, row.site_url, row.check_date);
  const reports = data?.reports ?? [];
  const total = data?.total ?? reports.length;
  return (
    <Section title={data ? `Reports received (${total})` : "Reports received"}>
      {isLoading && <None>Loading the reports for this day.</None>}
      {isError && <InlineError message="The reports for this day could not be loaded." />}
      {data && reports.length === 0 && <None>No report is on record for this day.</None>}
      {total > reports.length && reports.length > 0 && (
        <None>
          Showing {reports.length} of {total} reports, in time order.
        </None>
      )}
      {reports.length > 0 && (
        <ol className="space-y-2" aria-label="Reports in time order">
          {reports.map((report) => (
            <li key={report.id} className="space-y-1.5 rounded-md border p-2 text-sm" data-testid="health-report">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium tabular-nums">{clockTime(report.observedAt ?? report.receivedAt) ?? "Time not recorded"}</span>
                <DaySummaryBadge summary={report.summary} />
                <span className="text-xs text-muted-foreground">
                  {report.tested} of {HEALTH_CHECKS.length} tested
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {report.applied ? "Applied to the day." : "Not applied: it did not change what is shown for the day."}{" "}
                {confirmedLabel(report.confirmed)}. Reported by {report.collector ?? "an unnamed collector"}. Collection:{" "}
                {collectionStatusLabel(report.collectionStatus).toLowerCase()}
                {report.collectionReason ? ` (${report.collectionReason})` : ""}.
              </p>
              {report.findings.length > 0 && <FindingList findings={report.findings} />}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function HealthDetail({
  row,
  linked,
  today,
  history,
  onClose,
}: {
  row: HealthDay;
  linked: LinkedTasksState;
  today: string;
  /** The report history is read through the Fulfillment API, so it is offered only where that answered. */
  history: boolean;
  onClose: () => void;
}) {
  const findings = parseFindings(row.findings);
  const tls = expiryInfo(row.tls_expires_on, today);
  const domain = expiryInfo(row.domain_expires_on, today);
  const summary = daySummary(row);
  const recovery = recoveryLine(row);
  const untrusted = row.collection_failed === true || summary === "collection_failed";
  return (
    <DetailPanel
      eyebrow="Selected day"
      title={`${formatDate(row.check_date)}: ${row.site_url}`}
      onClose={onClose}
      badges={
        <>
          <DaySummaryBadge summary={summary} />
          <span className="text-xs text-muted-foreground">{coverageLabel(row)}</span>
        </>
      }
    >
      {untrusted && <CollectionFailed reason={row.collection_reason} className="rounded-md border border-dashed p-2 text-sm text-muted-foreground" />}

      <Section title="Measurements">
        <Fields>
          <Field label="Overall">
            {HEALTH_SUMMARY_LABELS[summary]}
            <span className="block text-xs text-muted-foreground">{HEALTH_SUMMARY_MEANINGS[summary]}</span>
          </Field>
          <Field label="Checks tested">{checksTestedLabel(row)}</Field>
          <Field label="Response code">{row.http_status ?? "Not measured"}</Field>
          <Field label="Response time">{responseTimeLabel(row.response_time_ms)}</Field>
          <Field label="Security certificate">{tls ? expiryText(tls) : "Expiry date not recorded"}</Field>
          <Field label="Domain">{domain ? expiryText(domain) : "Expiry date not recorded"}</Field>
          <Field label="Reported by">{row.collector}</Field>
          <Field label="Last report">{formatDateTime(row.checked_at)}</Field>
          {row.confirmed !== undefined && <Field label="Second look">{confirmedLabel(row.confirmed)}</Field>}
          {row.collection_status !== undefined && <Field label="Collection">{collectionStatusLabel(row.collection_status)}</Field>}
          {recovery && (
            <Field label="Earlier today" wide>
              {recovery}
              {row.worst_state_today ? `. Worst state today: ${HEALTH_RESULT_LABELS[healthResult(row.worst_state_today)]}.` : "."}
            </Field>
          )}
        </Fields>
      </Section>

      <Section title="Each check">
        <ul className="divide-y rounded-md border text-sm">
          {HEALTH_CHECKS.map((check) => (
            <li key={check} className="flex items-center justify-between gap-3 px-3 py-2">
              <span>{HEALTH_CHECK_LABELS[check]}</span>
              <HealthResultBadge result={row[check]} />
            </li>
          ))}
        </ul>
      </Section>

      {row.entry_points !== undefined && <EntryPoints value={row.entry_points} />}

      <Section title={`Findings (${findings.length})`}>
        {findings.length === 0 ? <None>No findings were reported for this day.</None> : <FindingList findings={findings} />}
      </Section>

      {history && <ReportHistory row={row} />}

      <LinkedTasks linked={linked} sourceType="website_health_check" sourceId={row.id} />
    </DetailPanel>
  );
}

function EntryPoints({ value }: { value: unknown }) {
  const points = parseEntryPoints(value);
  return (
    <Section title={`Entry points (${points.length})`}>
      {points.length === 0 ? <None>No entry points were reported for this day.</None> : <EntryPointTable points={points} />}
    </Section>
  );
}

/** What the Fulfillment API returned for monitoring. Without it the tab shows the basic log only. */
export interface HealthMonitoring {
  /** True while the first answer is still on its way. */
  loading: boolean;
  /** The log with coverage, the other checks and the catalogue. Undefined when the API gave no answer. */
  health: WebsiteHealthData | undefined;
  /** The monitored sites. Undefined when the API gave no answer. */
  sites: MonitoredSite[] | undefined;
}

interface Props {
  /** The log as read straight from its table. Used when the API gave no answer. */
  rows: HealthCheckRow[];
  linked: LinkedTasksState;
  /** Overridable so the log can be tested against a fixed day. */
  today?: string;
  monitoring?: HealthMonitoring;
}

export const BASIC_LOG_NOTICE =
  "Monitoring details could not be loaded, so this is the basic log: no entry points, report history, monitored sites or other checks. A day is still shown as passed only when all eight checks were tested and passed.";

const focusRing =
  "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** A dash for a value that was not measured, with the words for screen readers and on hover. */
function NotMeasured() {
  return (
    <span className="text-muted-foreground" title="Not measured">
      <span aria-hidden="true">–</span>
      <span className="sr-only">Not measured</span>
    </span>
  );
}

/** A short visible heading with the full name for screen readers and on hover. */
function ShortHead({ short, full, className }: { short: string; full: string; className?: string }) {
  return (
    <TableHead scope="col" title={full} className={cn("h-10 whitespace-nowrap px-1.5 text-xs", className)}>
      <span aria-hidden="true">{short}</span>
      <span className="sr-only">{full}</span>
    </TableHead>
  );
}

/** Says what each icon and each short column heading means. Shape and words carry the meaning, not colour. */
function HealthLegend() {
  return (
    <div className="space-y-2 rounded-md border bg-card p-3 text-xs text-muted-foreground" data-testid="health-legend">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-medium text-foreground" id="health-legend-title">
          What the icons mean
        </span>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-labelledby="health-legend-title">
          {HEALTH_RESULTS.map((result) => {
            const style = RESULT_STYLES[result];
            const Icon = style.icon;
            return (
              <li key={result} className="inline-flex items-center gap-1.5">
                <span
                  className={cn("inline-flex h-6 w-6 items-center justify-center rounded-full border", style.className)}
                  aria-hidden="true"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                </span>
                {HEALTH_RESULT_LABELS[result]}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-medium text-foreground" id="health-overall-legend-title">
          What the overall result means
        </span>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-labelledby="health-overall-legend-title">
          {HEALTH_SUMMARIES.map((summary) => (
            <li key={summary} className="inline-flex items-center gap-1.5">
              <DaySummaryBadge summary={summary} />
              <span className="sr-only">{HEALTH_SUMMARY_MEANINGS[summary]}</span>
            </li>
          ))}
        </ul>
      </div>
      <p>
        Not tested is not a pass. It means the check was not run that day. Passing so far means only some of the eight
        checks were run: the site is not fully verified. Not trusted means the monitoring run itself could not be
        believed, which is neither an outage nor an all-clear. Select a day to see its measurements and findings in
        words.
      </p>
      <p>
        <span className="font-medium text-foreground">Columns: </span>
        {HEALTH_CHECKS.map((check) => `${HEALTH_CHECK_SHORT_LABELS[check]} = ${HEALTH_CHECK_LABELS[check]}`).join(", ")}
        , Time = Response time, Code = Response code.
      </p>
    </div>
  );
}

const COLUMN_COUNT = HEALTH_CHECKS.length + 5;

/**
 * One row per day for one site: the eight checks and the day in one word,
 * newest first. Below it, the checks that do not run daily and the websites
 * recorded for monitoring, where the Fulfillment API returned them.
 */
export function HealthLogTab({ rows, linked, today = todayISO(), monitoring }: Props) {
  const health = monitoring?.health;
  const allDays: HealthDay[] = health ? health.days : rows;
  const monitoredSites = monitoring?.sites ?? health?.sites;
  const sites = useMemo(() => healthSites(allDays), [allDays]);
  const [chosenSite, setChosenSite] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());

  const site = chosenSite && sites.includes(chosenSite) ? chosenSite : (sites[0] ?? null);
  const days = useMemo(() => healthRowsForSite(allDays, site, today), [allDays, site, today]);
  const summary = useMemo(() => healthSummary(days, today), [days, today]);

  const selected = days.find((row) => row.id === selectedId) ?? null;
  const closeDetail = () => {
    if (selectedId) triggers.current.get(selectedId)?.focus();
    setSelectedId(null);
  };

  return (
    <div className="space-y-6">
      {monitoring && !monitoring.loading && !health && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-dashed bg-card p-3 text-sm text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{BASIC_LOG_NOTICE}</span>
        </p>
      )}

      {sites.length === 0 ? (
        <EmptyCard>No health checks were recorded in the last {HEALTH_LOG_DAYS} days.</EmptyCard>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {sites.length > 1 ? (
              <Select
                value={site ?? undefined}
                onValueChange={(value) => {
                  setChosenSite(value);
                  setSelectedId(null);
                }}
              >
                <SelectTrigger aria-label="Site" className="h-9 w-full sm:w-80">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sites.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <p className="break-all text-sm font-medium">{site}</p>
            )}
          </div>

          <div className="flex flex-wrap items-start gap-2 rounded-md border bg-card p-3 text-sm" data-testid="health-summary">
            <DaySummaryBadge summary={summary.summary} />
            {summary.latest && (
              <span className="text-xs text-muted-foreground" data-testid="health-summary-coverage">
                <span aria-hidden="true">· </span>
                {coverageLabel(summary.latest)}
              </span>
            )}
            <p className="min-w-0 flex-1 basis-64">{summary.text}</p>
          </div>

          <p className="text-xs text-muted-foreground">The last {HEALTH_LOG_DAYS} days, newest first.</p>

          <HealthLegend />

          {/* The details sit beside the table only on a very wide screen, so the table fits a laptop without scrolling sideways. */}
          <div className={cn("grid min-w-0 items-start gap-4", selected && "2xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]")}>
            <div className="min-w-0 overflow-x-auto rounded-md border">
              <Table>
                <caption className="sr-only">Daily health log for {site}. Select a day to see its details.</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col" className="h-10 whitespace-nowrap px-3">
                      Day
                    </TableHead>
                    <TableHead scope="col" className="h-10 whitespace-nowrap px-2">
                      Overall
                    </TableHead>
                    {HEALTH_CHECKS.map((check) => (
                      <ShortHead
                        key={check}
                        short={HEALTH_CHECK_SHORT_LABELS[check]}
                        full={HEALTH_CHECK_LABELS[check]}
                        className="text-center"
                      />
                    ))}
                    <TableHead scope="col" className="h-10 whitespace-nowrap px-2 text-xs">
                      Tested
                    </TableHead>
                    <ShortHead short="Time" full="Response time" className="px-2 text-right" />
                    <ShortHead short="Code" full="Response code" className="px-2 pr-3 text-right" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {days.map((row) => {
                    const isSelected = row.id === selectedId;
                    const toggle = () => setSelectedId(isSelected ? null : row.id);
                    const day = daySummary(row);
                    const untrusted = row.collection_failed === true || day === "collection_failed";
                    const recovery = recoveryLine(row);
                    const hasNotes = untrusted || !!recovery;
                    return (
                      <Fragment key={row.id}>
                        <TableRow
                          data-state={isSelected ? "selected" : undefined}
                          className={cn("cursor-pointer", hasNotes && "border-b-0")}
                          onClick={toggle}
                        >
                          <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-medium">
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              ref={(el) => {
                                if (el) triggers.current.set(row.id, el);
                                else triggers.current.delete(row.id);
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggle();
                              }}
                              className={cn("text-left", focusRing)}
                            >
                              {formatDate(row.check_date)}
                            </button>
                          </th>
                          <TableCell className="px-2 py-2" data-testid={`health-${row.check_date}-overall`}>
                            <DaySummaryBadge summary={day} />
                          </TableCell>
                          {HEALTH_CHECKS.map((check) => (
                            <TableCell
                              key={check}
                              className="px-1.5 py-2 text-center"
                              data-testid={`health-${row.check_date}-${check}`}
                            >
                              <HealthResultBadge result={row[check]} compact subject={HEALTH_CHECK_LABELS[check]} />
                            </TableCell>
                          ))}
                          <TableCell
                            className="whitespace-nowrap px-2 py-2 text-xs text-muted-foreground"
                            data-testid={`health-${row.check_date}-tested`}
                          >
                            {row.checks_tested ?? 0} of {HEALTH_CHECKS.length}
                            <span className="sr-only"> tested</span>
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums">
                            {row.response_time_ms === null || row.response_time_ms === undefined ? (
                              <NotMeasured />
                            ) : (
                              responseTimeLabel(row.response_time_ms)
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-2 py-2 pr-3 text-right text-xs tabular-nums">
                            {row.http_status ?? <NotMeasured />}
                          </TableCell>
                        </TableRow>
                        {hasNotes && (
                          <TableRow className="hover:bg-transparent" data-testid={`health-${row.check_date}-notes`}>
                            <TableCell colSpan={COLUMN_COUNT} className="space-y-1 px-3 pb-2 pt-0 text-xs text-muted-foreground">
                              {untrusted && <CollectionFailed reason={row.collection_reason} />}
                              {recovery && (
                                <p className="flex items-start gap-1.5" data-recovery>
                                  <History className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>{recovery}</span>
                                </p>
                              )}
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {selected && (
              <aside aria-label="Health check details" className="min-w-0 xl:sticky xl:top-4">
                <HealthDetail key={selected.id} row={selected} linked={linked} today={today} history={!!health} onClose={closeDetail} />
              </aside>
            )}
          </div>
        </div>
      )}

      {health && <OtherChecks site={site} health={health} sites={monitoredSites ?? []} />}
      {monitoring && !monitoring.loading && <MonitoredSites sites={monitoredSites} />}
    </div>
  );
}
