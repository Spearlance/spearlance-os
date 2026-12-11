import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAdsMetrics } from "@/hooks/useGoogleAds";
import {
  NO_VALUE,
  RANGE_DAYS,
  aggregatePerformance,
  formatCost,
  formatCount,
  formatPercent,
  rangeBounds,
  type AdsCampaign,
  type PerformanceRow,
  type RangeDays,
} from "@/lib/fulfillment/googleAds";
import { todayISO } from "@/lib/fulfillment/modules";
import { formatDate } from "@/lib/fulfillment/records";
import { cn } from "@/lib/utils";
import { EmptyCard, LoadingCard } from "../shared/states";
import { LoadErrorCard } from "../local-seo/common";

const HEADERS: { label: string; title?: string; numeric?: boolean }[] = [
  { label: "Campaign" },
  { label: "Days", title: "Days in the range that have recorded figures", numeric: true },
  { label: "Impr.", title: "Impressions", numeric: true },
  { label: "Clicks", numeric: true },
  { label: "CTR", title: "Clicks divided by impressions", numeric: true },
  { label: "Cost", numeric: true },
  { label: "CPC", title: "Cost divided by clicks", numeric: true },
  { label: "Conv.", title: "Conversions", numeric: true },
  { label: "Cost / conv.", title: "Cost divided by conversions", numeric: true },
];

const num = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";

function Figures({ row }: { row: PerformanceRow }) {
  return (
    <>
      <TableCell className={num}>{row.daysReported}</TableCell>
      <TableCell className={num}>{formatCount(row.impressions)}</TableCell>
      <TableCell className={num}>{formatCount(row.clicks)}</TableCell>
      <TableCell className={num}>{formatPercent(row.ctr)}</TableCell>
      <TableCell className={num}>{formatCost(row.cost, row.currency)}</TableCell>
      <TableCell className={num}>{formatCost(row.cpc, row.currency)}</TableCell>
      <TableCell className={num}>{formatCount(row.conversions, 2)}</TableCell>
      <TableCell className={num}>{formatCost(row.costPerConversion, row.currency)}</TableCell>
    </>
  );
}

export function PerformanceTab({ clientId, campaigns }: { clientId: string | undefined; campaigns: AdsCampaign[] }) {
  const [days, setDays] = useState<RangeDays>(30);
  const today = todayISO();
  const metrics = useAdsMetrics(clientId, today);
  const { from, to } = rangeBounds(today, days);
  const performance = useMemo(
    () => aggregatePerformance(metrics.data ?? [], campaigns, from, to),
    [metrics.data, campaigns, from, to],
  );

  if (metrics.isLoading) return <LoadingCard label="Loading the performance figures" />;
  if (metrics.isError) {
    return (
      <LoadErrorCard
        title="The performance figures could not be loaded."
        error={metrics.error}
        onRetry={() => metrics.refetch()}
        retrying={metrics.isFetching}
      />
    );
  }

  const all = metrics.data ?? [];
  if (all.length === 0) {
    return (
      <EmptyCard>
        No daily figures are recorded for the last 90 days. Cost, clicks, impressions and conversions per campaign will
        appear here once a collector records them. Live collection from Google Ads is not connected yet.
      </EmptyCard>
    );
  }

  const latestOverall = all.reduce((latest, s) => (s.snapshot_date > latest ? s.snapshot_date : latest), "");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Date range" className="flex gap-1">
          {RANGE_DAYS.map((option) => (
            <Button
              key={option}
              size="sm"
              variant={option === days ? "default" : "outline"}
              aria-pressed={option === days}
              onClick={() => setDays(option)}
            >
              Last {option} days
            </Button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {formatDate(from)} to {formatDate(to)}. Latest figures recorded: {formatDate(latestOverall)}.
        </p>
      </div>

      {performance.rows.length === 0 ? (
        <EmptyCard>
          No figures are recorded between {formatDate(from)} and {formatDate(to)}. The latest recorded day is{" "}
          {formatDate(latestOverall)}; try a longer range.
        </EmptyCard>
      ) : (
        <div className="min-w-0 overflow-x-auto rounded-md border">
          <Table>
            <caption className="sr-only">
              Performance by campaign, {formatDate(from)} to {formatDate(to)}, with totals.
            </caption>
            <TableHeader>
              <TableRow>
                {HEADERS.map((h) => (
                  <TableHead key={h.label} scope="col" className={cn("h-10 whitespace-nowrap px-3", h.numeric && "text-right")}>
                    {h.title ? (
                      <abbr title={h.title} className="no-underline">
                        {h.label}
                        <span className="sr-only"> ({h.title})</span>
                      </abbr>
                    ) : (
                      h.label
                    )}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {performance.rows.map((row) => (
                <TableRow key={row.campaignId}>
                  <th scope="row" className="min-w-[12rem] px-3 py-2.5 text-left font-medium">
                    {row.campaignName}
                  </th>
                  <Figures row={row} />
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <th scope="row" className="px-3 py-2.5 text-left font-semibold">
                  Total
                </th>
                <Figures row={performance.totals} />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Sums of the daily figures a collector recorded. A day with no figures was not reported; it is not a day of zero
        spend. {NO_VALUE} means the figure cannot be worked out, for example cost per conversion with no conversions.
        {performance.mixedCurrency
          ? " The campaigns report in more than one currency, so the total cost is not added up."
          : ""}{" "}
        These figures cannot be edited here.
      </p>
    </div>
  );
}
