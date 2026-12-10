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
  HEALTH_LOG_DAYS,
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

export function HealthResultBadge({ result, className }: { result: unknown; className?: string }) {
  const value = healthResult(result);
  const style = RESULT_STYLES[value];
  const Icon = style.icon;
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

      <p className="text-xs text-muted-foreground">
        The last {HEALTH_LOG_DAYS} days, newest first. "Not tested" means the check was not run that day. It is not a
        pass. Select a day to see its measurements and findings.
      </p>

      <div className={cn("grid items-start gap-4", selected && "xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]")}>
        <div className="min-w-0 overflow-x-auto rounded-md border">
          <Table>
            <caption className="sr-only">Daily health log for {site}. Select a day to see its details.</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="h-10 whitespace-nowrap px-3">
                  Day
                </TableHead>
                <TableHead scope="col" className="h-10 whitespace-nowrap px-3">
                  Overall
                </TableHead>
                {HEALTH_CHECKS.map((check) => (
                  <TableHead key={check} scope="col" className="h-10 whitespace-nowrap px-3">
                    {HEALTH_CHECK_LABELS[check]}
                  </TableHead>
                ))}
                <TableHead scope="col" className="h-10 whitespace-nowrap px-3">
                  Tested
                </TableHead>
                <TableHead scope="col" className="h-10 whitespace-nowrap px-3 text-right">
                  Response time
                </TableHead>
                <TableHead scope="col" className="h-10 whitespace-nowrap px-3 text-right">
                  Response code
                </TableHead>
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
                    <TableCell className="px-3 py-2" data-testid={`health-${row.check_date}-overall`}>
                      <HealthResultBadge result={row.overall_status} />
                    </TableCell>
                    {HEALTH_CHECKS.map((check) => (
                      <TableCell key={check} className="px-3 py-2" data-testid={`health-${row.check_date}-${check}`}>
                        <HealthResultBadge result={row[check]} />
                      </TableCell>
                    ))}
                    <TableCell className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                      {checksTestedLabel(row)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {responseTimeLabel(row.response_time_ms)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {row.http_status ?? <span className="text-muted-foreground">Not measured</span>}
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
