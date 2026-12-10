import { useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, XCircle, type LucideIcon } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LinkedTasksState } from "@/hooks/useLinkedTasks";
import { todayISO } from "@/lib/fulfillment/modules";
import { formatDate } from "@/lib/fulfillment/records";
import {
  HEALTH_CHECKS,
  HEALTH_CHECK_LABELS,
  HEALTH_CHECK_SHORT_LABELS,
  HEALTH_LOG_DAYS,
  HEALTH_RESULTS,
  HEALTH_RESULT_LABELS,
  checksTestedLabel,
  expiryInfo,
  expiryText,
  healthCheckLabel,
  healthResult,
  healthRowsForSite,
  healthSites,
  healthSummary,
  parseFindings,
  responseTimeLabel,
  type HealthCheckRow,
  type HealthResult,
} from "@/lib/fulfillment/website";
import { formatDateTime } from "@/lib/fulfillment/work";
import { TONES, pill } from "../shared/badges";
import { DetailPanel, Field, Fields, None, Section } from "../shared/DetailPanel";
import { LinkedTasks } from "../shared/LinkedTasks";
import { EmptyCard } from "../shared/states";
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

function HealthDetail({ row, linked, today, onClose }: { row: HealthCheckRow; linked: LinkedTasksState; today: string; onClose: () => void }) {
  const findings = parseFindings(row.findings);
  const tls = expiryInfo(row.tls_expires_on, today);
  const domain = expiryInfo(row.domain_expires_on, today);
  return (
    <DetailPanel
      eyebrow="Selected day"
      title={`${formatDate(row.check_date)}: ${row.site_url}`}
      onClose={onClose}
      badges={
        <>
          <HealthResultBadge result={row.overall_status} />
          <span className="text-xs text-muted-foreground">{checksTestedLabel(row)}</span>
        </>
      }
    >
      <Section title="Measurements">
        <Fields>
          <Field label="Overall">{HEALTH_RESULT_LABELS[healthResult(row.overall_status)]}</Field>
          <Field label="Checks tested">{checksTestedLabel(row)}</Field>
          <Field label="Response code">{row.http_status ?? "Not measured"}</Field>
          <Field label="Response time">{responseTimeLabel(row.response_time_ms)}</Field>
          <Field label="Security certificate">{tls ? expiryText(tls) : "Expiry date not recorded"}</Field>
          <Field label="Domain">{domain ? expiryText(domain) : "Expiry date not recorded"}</Field>
          <Field label="Reported by">{row.collector}</Field>
          <Field label="Last report">{formatDateTime(row.checked_at)}</Field>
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

      <Section title={`Findings (${findings.length})`}>
        {findings.length === 0 ? (
          <None>No findings were reported for this day.</None>
        ) : (
          <ul className="space-y-2">
            {findings.map((finding, index) => (
              <li key={`${finding.check}:${index}`} className="space-y-1 rounded-md border p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{healthCheckLabel(finding.check)}</span>
                  <HealthResultBadge result={finding.result} />
                </div>
                {finding.detail && <p className="break-words text-sm text-muted-foreground">{finding.detail}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <LinkedTasks linked={linked} sourceType="website_health_check" sourceId={row.id} />
    </DetailPanel>
  );
}

interface Props {
  rows: HealthCheckRow[];
  linked: LinkedTasksState;
  /** Overridable so the log can be tested against a fixed day. */
  today?: string;
}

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
      <p>
        Not tested is not a pass. It means the check was not run that day. Select a day to see its measurements and
        findings in words.
      </p>
      <p>
        <span className="font-medium text-foreground">Columns: </span>
        {HEALTH_CHECKS.map((check) => `${HEALTH_CHECK_SHORT_LABELS[check]} = ${HEALTH_CHECK_LABELS[check]}`).join(", ")}
        , Time = Response time, Code = Response code.
      </p>
    </div>
  );
}

/** One row per day for one site: the eight checks and the overall result, newest first. */
export function HealthLogTab({ rows, linked, today = todayISO() }: Props) {
  const sites = useMemo(() => healthSites(rows), [rows]);
  const [chosenSite, setChosenSite] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());

  const site = chosenSite && sites.includes(chosenSite) ? chosenSite : (sites[0] ?? null);
  const days = useMemo(() => healthRowsForSite(rows, site, today), [rows, site, today]);
  const summary = useMemo(() => healthSummary(days, today), [days, today]);

  if (sites.length === 0) {
    return <EmptyCard>No health checks were recorded in the last {HEALTH_LOG_DAYS} days.</EmptyCard>;
  }

  const selected = days.find((row) => row.id === selectedId) ?? null;
  const closeDetail = () => {
    if (selectedId) triggers.current.get(selectedId)?.focus();
    setSelectedId(null);
  };

  return (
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
        <HealthResultBadge result={summary.status} />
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
                return (
                  <TableRow
                    key={row.id}
                    data-state={isSelected ? "selected" : undefined}
                    className="cursor-pointer"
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
                      <HealthResultBadge result={row.overall_status} />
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
                );
              })}
            </TableBody>
          </Table>
        </div>
        {selected && (
          <aside aria-label="Health check details" className="min-w-0 xl:sticky xl:top-4">
            <HealthDetail key={selected.id} row={selected} linked={linked} today={today} onClose={closeDetail} />
          </aside>
        )}
      </div>
    </div>
  );
}
