import { CircleDashed, Hourglass, PlugZap, Radio, type LucideIcon } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NOT_RECORDED, formatDate } from "@/lib/fulfillment/records";
import {
  CHECK_TYPE_STATUS_MEANINGS,
  checkFrequencyLabel,
  checkTypeStatusLabel,
  collectionStatusLabel,
  costTierLabel,
  otherChecksFor,
  type CheckType,
  type MonitoredSite,
  type OtherCheckRow,
  type WebsiteHealthData,
} from "@/lib/fulfillment/website";
import { TonePill, type Tone } from "../shared/badges";
import { None, Section } from "../shared/DetailPanel";
import { HealthResultBadge } from "./HealthLogTab";

/** Whether anything collects a check today. Words and an icon each; none of them is a result. */
const TYPE_STATUS: Record<string, { tone: Tone; icon: LucideIcon }> = {
  collected: { tone: "sky", icon: Radio },
  available_not_connected: { tone: "amber", icon: PlugZap },
  planned: { tone: "dashed", icon: Hourglass },
};

export function CheckTypeStatus({ status }: { status: string | null }) {
  const style = (status && TYPE_STATUS[status]) || { tone: "dashed" as Tone, icon: CircleDashed };
  return (
    <span title={status ? CHECK_TYPE_STATUS_MEANINGS[status] : undefined} data-type-status={status ?? "unknown"}>
      <TonePill tone={style.tone} icon={style.icon}>
        {checkTypeStatusLabel(status)}
      </TonePill>
    </span>
  );
}

const cellClass = "px-3 py-2 align-top text-sm";
const headClass = "h-10 whitespace-nowrap px-3";

function resultNote(row: OtherCheckRow): string {
  const { result, type } = row;
  if (result && result.state !== "unknown") {
    const counted =
      result.itemsChecked !== null ? ` ${result.itemsFailed ?? 0} of ${result.itemsChecked} items failed.` : "";
    return `${result.summary ?? ""}${counted}`.trim() || "No summary was reported.";
  }
  if (result?.collectionStatus === "untrusted") return "The last collection could not be trusted, so there is no result.";
  if (type?.status === "planned") return "Nothing measures this yet.";
  if (type?.status === "available_not_connected") return "Measured by an existing routine, but not reported here yet.";
  return "No result has been reported for this site.";
}

function LatestResults({ rows, siteUrl }: { rows: OtherCheckRow[]; siteUrl: string }) {
  return (
    <div className="min-w-0 overflow-x-auto rounded-md border">
      <Table>
        <caption className="sr-only">Latest result of each check that does not run daily, for {siteUrl}</caption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className={headClass}>Check</TableHead>
            <TableHead scope="col" className={headClass}>Latest result</TableHead>
            <TableHead scope="col" className={headClass}>Day</TableHead>
            <TableHead scope="col" className={headClass}>What was found</TableHead>
            <TableHead scope="col" className={headClass}>Reported by</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const tested = !!row.result && row.result.state !== "unknown";
            return (
              <TableRow key={row.key} data-testid={`other-check-${row.key}`}>
                <th scope="row" className={`${cellClass} text-left font-medium`}>{row.label}</th>
                <TableCell className={cellClass}>
                  <HealthResultBadge result={row.result?.state} />
                </TableCell>
                <TableCell className={`${cellClass} whitespace-nowrap`}>
                  {tested && row.result?.checkDate ? formatDate(row.result.checkDate) : <span className="text-muted-foreground">Never</span>}
                </TableCell>
                <TableCell className={`${cellClass} min-w-[14rem] break-words text-muted-foreground`}>{resultNote(row)}</TableCell>
                <TableCell className={cellClass}>
                  {row.result?.collector ? (
                    <>
                      {row.result.collector}
                      <span className="block text-xs text-muted-foreground">
                        Collection: {collectionStatusLabel(row.result.collectionStatus).toLowerCase()}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">Nobody yet</span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function Catalogue({ types }: { types: CheckType[] }) {
  return (
    <div className="min-w-0 overflow-x-auto rounded-md border">
      <Table>
        <caption className="sr-only">Catalogue of website checks</caption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className={headClass}>Check</TableHead>
            <TableHead scope="col" className={headClass}>How often</TableHead>
            <TableHead scope="col" className={headClass}>Method</TableHead>
            <TableHead scope="col" className={headClass}>Cost</TableHead>
            <TableHead scope="col" className={headClass}>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {types.map((type) => (
            <TableRow key={type.key} data-testid={`check-type-${type.key}`}>
              <th scope="row" className={`${cellClass} min-w-[12rem] text-left font-medium`}>
                {type.label}
                {type.verifies && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{type.verifies}</span>}
              </th>
              <TableCell className={`${cellClass} whitespace-nowrap`}>{checkFrequencyLabel(type)}</TableCell>
              <TableCell className={`${cellClass} min-w-[10rem] break-words`}>{type.method ?? NOT_RECORDED}</TableCell>
              <TableCell className={`${cellClass} whitespace-nowrap`}>{costTierLabel(type.costTier)}</TableCell>
              <TableCell className={cellClass}>
                <CheckTypeStatus status={type.status} />
                {type.implementedBy && <span className="mt-0.5 block text-xs text-muted-foreground">By {type.implementedBy}</span>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * The checks that do not run daily (broken links, tracking, forms and so on)
 * for the chosen site, and the catalogue of every check. A check with no
 * result reads "Not tested". The catalogue schedules nothing.
 */
export function OtherChecks({ site, health, sites }: { site: string | null; health: WebsiteHealthData; sites: MonitoredSite[] }) {
  const current = health.siteChecks.find((s) => s.siteUrl === site) ?? (site ? null : (health.siteChecks[0] ?? null));
  const siteUrl = current?.siteUrl ?? site;
  const rows = otherChecksFor(current, health.checkTypes);
  const recorded = !!siteUrl && (!!current || sites.some((s) => s.siteUrl === siteUrl));

  return (
    <div className="space-y-6">
      <Section title="Other checks">
        <p className="text-sm text-muted-foreground">
          Checks that do not run every day. A check with no result has not been tested. It is not a pass.
        </p>
        {!siteUrl ? (
          <None>No website is recorded for this client yet, so there is nothing to report on.</None>
        ) : rows.length === 0 ? (
          <None>The catalogue lists no checks of this kind.</None>
        ) : (
          <>
            {!recorded && (
              <p className="text-sm text-muted-foreground">
                {siteUrl} is not recorded as a monitored site, so no result can be reported for it.
              </p>
            )}
            <LatestResults rows={rows} siteUrl={siteUrl} />
          </>
        )}
      </Section>

      <Section title="Check catalogue">
        <p className="text-sm text-muted-foreground">
          Every check SpearlanceOS can record, how often it should run and whether anything collects it today. The
          catalogue schedules nothing.
        </p>
        {health.checkTypes.length === 0 ? <None>The catalogue is empty.</None> : <Catalogue types={health.checkTypes} />}
      </Section>
    </div>
  );
}
