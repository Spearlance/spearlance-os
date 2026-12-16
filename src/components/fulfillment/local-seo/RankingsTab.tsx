import { Suspense, lazy, useMemo, useState } from "react";
import { Grid3x3, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useGridMonitors, useRankLocations, useRankRunPoints, useRunCompetitors } from "@/hooks/useLocalSeo";
import {
  RANK_BANDS,
  RANK_BAND_LABELS,
  averagePositionLabel,
  bandCounts,
  buildRankGrid,
  competitorPoints,
  foundShare,
  gridPlace,
  gridPlaceText,
  gridSizeLabel,
  rankTargets,
  runTargetLabel,
  type GbpProfile,
  type GridCell,
  type GridMonitor,
  type LocalRankRun,
  type RankBand,
} from "@/lib/fulfillment/localSeo";
import { NOT_RECORDED, formatDate } from "@/lib/fulfillment/records";
import { fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { cn } from "@/lib/utils";
import { ExternalAddress } from "../shared/DetailPanel";
import { VerificationBadge } from "../shared/badges";
import { EmptyCard } from "../shared/states";
import { InlineError } from "../work/badges";
import { Competitors } from "./Competitors";
import { GridAreaName } from "./GridAreaName";
import { GridMonitors } from "./GridMonitors";
import { RankRunForm } from "./RankRunForm";
import { linkButton } from "./common";

// The map library is loaded only when a grid is shown.
const RankMap = lazy(() => import("./RankMap"));

/**
 * Each band has its own colour, border style and text, so the grid reads
 * without colour: found cells show the position, "not found" shows a cross on
 * a dashed border, and an unmeasured cell is an empty dotted box.
 */
const BAND_STYLES: Record<RankBand, string> = {
  top3: "border-emerald-600 bg-emerald-100 text-emerald-950 font-bold dark:bg-emerald-900 dark:text-emerald-50",
  top10: "border-sky-600 bg-sky-100 text-sky-950 font-semibold dark:bg-sky-900 dark:text-sky-50",
  top20: "border-amber-600 bg-amber-100 text-amber-950 dark:bg-amber-900 dark:text-amber-50",
  beyond: "border-red-600 bg-red-100 text-red-950 dark:bg-red-900 dark:text-red-50",
  not_found: "border-2 border-dashed border-foreground/60 bg-background text-foreground",
  not_measured: "border-dotted border-muted-foreground/40 bg-muted/30 text-muted-foreground",
};

const BAND_SAMPLE: Record<RankBand, string> = {
  top3: "1",
  top10: "7",
  top20: "15",
  beyond: "30",
  not_found: "✕",
  not_measured: "",
};

const cellText = (cell: GridCell) =>
  cell.band === "not_found" ? "✕" : cell.band === "not_measured" ? "" : String(cell.position);

const cellBox = "flex h-9 w-9 items-center justify-center rounded border text-xs tabular-nums";

function RankGrid({ run, clientId, where }: { run: LocalRankRun; clientId: string | undefined; where: string }) {
  const points = useRankRunPoints(clientId, run.id);
  const measuredHere = run.collector === "dataforseo-maps-grid";
  const competitors = useRunCompetitors(clientId, measuredHere ? run.id : null);
  const [rivalId, setRivalId] = useState<string | null>(null);
  const rival = competitors.data?.find((c) => c.place_id === rivalId && !c.is_target);
  const shown = useMemo(() => (rival ? competitorPoints(points.data ?? [], rival) : points.data ?? []), [points.data, rival]);
  const grid = useMemo(() => buildRankGrid(run.grid_rows, run.grid_cols, shown), [run, shown]);
  const counts = useMemo(() => bandCounts(grid), [grid]);
  const markers = useMemo(
    () => grid.flat().flatMap((c) => (c.place ? [{ ...c.place, text: cellText(c), label: c.label, className: BAND_STYLES[c.band] }] : [])),
    [grid],
  );
  const name = `Rank grid for "${run.keyword}" on ${formatDate(run.snapshot_date)}${rival ? `: ${rival.title}` : ""}`;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">
          Grid for "{run.keyword}"{where ? `, ${where}` : ""}, {formatDate(run.snapshot_date)}
        </CardTitle>
        {run.center_lat != null && <GridAreaName key={run.area_name ?? ""} clientId={clientId} run={run} />}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>Grid {gridSizeLabel(run)}</span>
          {run.grid_spacing_m ? <span>{run.grid_spacing_m.toLocaleString("en-US")} m between points</span> : null}
          <span>Average position {averagePositionLabel(run.average_position)}</span>
          <span>Found at {foundShare(run.points_found, run.points_recorded)}</span>
          <VerificationBadge status={run.verification_status} />
          {run.report_url && <ExternalAddress url={run.report_url} label="Provider report" />}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {points.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-busy="true">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading the grid points
          </p>
        ) : points.isError ? (
          <InlineError message={fulfillmentErrorMessage(points.error)} />
        ) : (
          <>
            {rival && (
              <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <span>
                  Showing <strong>{rival.title}</strong>. "Not found" here means not in the first 20.
                </span>
                <button type="button" onClick={() => setRivalId(null)} className={linkButton}>
                  Back to the client
                </button>
              </p>
            )}
            <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {RANK_BANDS.map((band) => (
                <li key={band} className="flex items-center gap-2">
                  <span className={cn(cellBox, "h-6 w-6", BAND_STYLES[band])} aria-hidden="true">
                    {BAND_SAMPLE[band]}
                  </span>
                  <span>
                    {RANK_BAND_LABELS[band]} ({counts[band]})
                  </span>
                </li>
              ))}
            </ul>
            {markers.length > 0 && (
              <Suspense fallback={<div className="h-[440px] w-full rounded-md border bg-muted" aria-busy="true" />}>
                <RankMap markers={markers} name={name} />
              </Suspense>
            )}
            <details open={markers.length === 0}>
              <summary className="cursor-pointer text-sm text-muted-foreground">Show as a plain grid</summary>
              <div className="mt-2 max-w-full overflow-x-auto">
                <table aria-label={name} className="border-separate border-spacing-1">
                  <tbody>
                    {grid.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell) => (
                          <td key={cell.col} className="p-0">
                            <div className={cn(cellBox, BAND_STYLES[cell.band])} title={cell.label} data-band={cell.band}>
                              <span aria-hidden="true">{cellText(cell)}</span>
                              <span className="sr-only">{cell.label}</span>
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <p className="text-xs text-muted-foreground">
              Each marker is one place a search was run from. The number is the position the business was
              found at. "Not found" means the point was measured and the business did not appear. "Not measured" means
              no result was recorded for that point.{run.data_source === "dataforseo" ? " North is at the top." : ""}
            </p>
            {measuredHere && (
              <Competitors query={competitors} run={run} selectedId={rival?.place_id ?? null} onSelect={setRivalId} />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function RankingsTab({
  clientId,
  runs,
  profiles,
}: {
  clientId: string | undefined;
  runs: LocalRankRun[];
  profiles: GbpProfile[];
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const locations = useRankLocations(clientId);
  const targets = rankTargets(locations.data ?? [], profiles);
  const monitors = useGridMonitors(clientId);
  const placeOf = (grid: LocalRankRun | GridMonitor) =>
    gridPlace(grid, targets.length > 1 ? runTargetLabel(grid, locations.data ?? [], profiles) : null);
  const repeating = (
    <GridMonitors
      clientId={clientId}
      query={monitors}
      nameOf={(m) => gridPlaceText(placeOf(m)) || null}
    />
  );

  const measure = measuring ? (
    <RankRunForm
      clientId={clientId}
      targets={targets}
      onClose={() => setMeasuring(false)}
      onMeasured={(runId) => {
        setSelectedId(runId);
        setMeasuring(false);
      }}
    />
  ) : (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" onClick={() => setMeasuring(true)} disabled={locations.isLoading || targets.length === 0}>
        <Grid3x3 className="mr-2 h-4 w-4" aria-hidden="true" />
        Measure a rank grid
      </Button>
      {!locations.isLoading && targets.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Add the business's Google Place ID on the client account first: Admin, Client Management, Edit, or Marketing Profile, Locations.
        </p>
      )}
    </div>
  );

  if (runs.length === 0) {
    return (
      <div className="space-y-4">
        {measure}
        {repeating}
        <EmptyCard>
          No local rank grids are recorded for this client yet. Each run will appear here with its keyword, date, grid
          size and the position found at every point.
        </EmptyCard>
      </div>
    );
  }

  // The latest run is shown until a person picks another.
  const selected = runs.find((r) => r.id === selectedId) ?? runs[0];

  return (
    <div className="space-y-4">
      {measure}
      {repeating}
      <p className="text-xs text-muted-foreground">
        {runs.length} {runs.length === 1 ? "run" : "runs"} recorded, newest first. Select a keyword to see its grid.
      </p>
      <div className="min-w-0 overflow-x-auto rounded-md border">
        <Table>
          <caption className="sr-only">Local rank grid runs. Select a keyword to see its grid.</caption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="h-10 px-3">Keyword</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3">Location</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3">Date</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3">Grid</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3 text-right">Avg. position</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3">Found at</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3 text-right">Best</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((run) => {
              const isSelected = run.id === selected.id;
              const where = placeOf(run);
              return (
                <TableRow key={run.id} data-state={isSelected ? "selected" : undefined}>
                  <th scope="row" className="px-3 py-2.5 text-left font-medium">
                    <button type="button" aria-pressed={isSelected} onClick={() => setSelectedId(run.id)} className={linkButton}>
                      {run.keyword}
                    </button>
                  </th>
                  <TableCell className="whitespace-nowrap px-3 py-2.5">
                    {where.place ?? NOT_RECORDED}
                    {where.business && <span className="block text-xs text-muted-foreground">for {where.business}</span>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-3 py-2.5">{formatDate(run.snapshot_date)}</TableCell>
                  <TableCell className="whitespace-nowrap px-3 py-2.5">{gridSizeLabel(run)}</TableCell>
                  <TableCell className="px-3 py-2.5 text-right tabular-nums">{averagePositionLabel(run.average_position)}</TableCell>
                  <TableCell className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                    {foundShare(run.points_found, run.points_recorded)}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-right tabular-nums">{run.best_position ?? NOT_RECORDED}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <RankGrid key={selected.id} run={selected} clientId={clientId} where={gridPlaceText(placeOf(selected))} />
    </div>
  );
}
