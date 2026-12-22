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
  gridSizeLabel,
  rankTargets,
  type RankLocation,
  type GbpProfile,
  type GridCell,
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
import { GridMonitors } from "./GridMonitors";
import { RankRunForm } from "./RankRunForm";
import { linkButton, selectClass } from "./common";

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

/** Imported Maps checks have different result limits. Unknown limits stay unknown. */
function searchDepth(run: LocalRankRun) {
  const limit = /^dataforseo_maps_top_(10|20|100)$/i.exec(run.data_source ?? "")?.[1];
  return limit ? Number(limit) : null;
}

function RankGrid({
  run,
  clientId,
  target,
}: {
  run: LocalRankRun;
  clientId: string | undefined;
  target: string | null;
}) {
  const points = useRankRunPoints(clientId, run.id);
  const measuredHere = run.collector === "dataforseo-maps-grid";
  const depth = searchDepth(run);
  // The competitor table reports top 20. A shallower import cannot support it.
  const showCompetitors = measuredHere && (depth === null || depth >= 20);
  const competitors = useRunCompetitors(clientId, showCompetitors ? run.id : null);
  const [rivalId, setRivalId] = useState<string | null>(null);
  const rival = competitors.data?.find((c) => c.place_id === rivalId && !c.is_target);
  const shown = useMemo(
    () => (rival ? competitorPoints(points.data ?? [], rival) : (points.data ?? [])),
    [points.data, rival],
  );
  const grid = useMemo(() => buildRankGrid(run.grid_rows, run.grid_cols, shown), [run, shown]);
  const counts = useMemo(() => bandCounts(grid), [grid]);
  const measuredPoints = grid.flat().length - counts.not_measured;
  const markers = useMemo(
    () =>
      grid
        .flat()
        .flatMap((c) =>
          c.place ? [{ ...c.place, text: cellText(c), label: c.label, className: BAND_STYLES[c.band] }] : [],
        ),
    [grid],
  );
  const name = `Rank grid for "${run.keyword}" on ${formatDate(run.snapshot_date)}${target ? `, ${target}` : ""}${rival ? `: ${rival.title}` : ""}`;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">
          Grid for "{run.keyword}"{target ? `, ${target}` : ""}, {formatDate(run.snapshot_date)}
        </CardTitle>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>Grid {gridSizeLabel(run)}</span>
          {run.grid_spacing_m ? <span>{run.grid_spacing_m.toLocaleString("en-US")} m between points</span> : null}
          <span>Average position {averagePositionLabel(rival ? rival.average_position : run.average_position)}</span>
          <span>Found at {foundShare(rival ? rival.points_found : run.points_found, run.points_recorded)}</span>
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
              <p
                role="status"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-muted/40 px-3 py-2 text-sm"
              >
                <span>
                  Showing <strong>{rival.title}</strong>. "Not found" here means not in the first 20.
                </span>
                <button type="button" onClick={() => setRivalId(null)} className={linkButton}>
                  Back to the client
                </button>
              </p>
            )}
            <div className="space-y-1 text-sm">
              <p>
                <strong>Top 3 on Google Maps</strong> ·{" "}
                {measuredPoints
                  ? `${foundShare(counts.top3, measuredPoints)} of measured points.`
                  : "Point data unavailable."}{" "}
                Google Search shows its local pack separately.
              </p>
              {run.points_recorded === 1 && (
                <p className="text-muted-foreground">
                  Only one point was measured. Coverage across this market is unknown.
                </p>
              )}
              {!rival && (
                <p className="text-muted-foreground">
                  {depth
                    ? `This check covered up to ${depth} Maps results per point. Lower positions may be missing.`
                    : "Older grids may include only the first few Maps results. Lower positions can be missing."}
                </p>
              )}
            </div>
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
                            <div
                              className={cn(cellBox, BAND_STYLES[cell.band])}
                              title={cell.label}
                              data-band={cell.band}
                            >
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
              Each marker is one place a search was run from. The number is the position the business was found at. "Not
              found" means the business was absent from the recorded results at a measured point. "Not measured" means
              no result was recorded for that point.{run.data_source === "dataforseo" ? " North is at the top." : ""}
            </p>
            {showCompetitors && (
              <Competitors query={competitors} run={run} selectedId={rival?.place_id ?? null} onSelect={setRivalId} />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

type RankingProps = {
  clientId: string | undefined;
  runs: LocalRankRun[];
  profiles: GbpProfile[];
};

const keywordKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
const unlinked = "unlinked";

function uniqueLabels(options: { value: string; label: string }[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { label } of options) {
    if (seen.has(label)) duplicates.add(label);
    seen.add(label);
  }
  return options.map((o, i) => (duplicates.has(o.label) ? { ...o, label: `${o.label} · Listing ${i + 1}` } : o));
}

/** Never join by name. Direct profile IDs win, then exact Place IDs and unique grid key suffixes. */
function runLocations(profiles: GbpProfile[], locations: RankLocation[]) {
  const names = new Map<string, string>();
  const officeKeys = new Map<string, string>();
  const areas = profiles.map((p) => [p.city, p.region].filter(Boolean).join(", "));
  profiles.forEach((p, index) => {
    const area = areas[index];
    const needsAddress = !area || areas.indexOf(area) !== areas.lastIndexOf(area);
    const parts = needsAddress ? [area, p.address_line1, p.business_name] : [area];
    names.set(`profile:${p.id}`, parts.filter(Boolean).join(" · "));
  });
  for (const office of locations) {
    const matches = profiles.filter((p) => office.google_place_id && office.google_place_id === p.google_place_id);
    const key = matches.length === 1 ? `profile:${matches[0].id}` : `office:${office.id}`;
    officeKeys.set(office.id, key);
    if (!names.has(key))
      names.set(key, [...new Set([office.city, office.label, office.business_name].filter(Boolean))].join(" · "));
  }
  names.set(unlinked, "Unlinked runs");
  const labels = new Map(
    uniqueLabels(Array.from(names, ([value, label]) => ({ value, label }))).map((o) => [o.value, o.label]),
  );
  function keyOf(run: Pick<LocalRankRun, "gbp_profile_id" | "grid_key"> & { client_location_id?: string | null }) {
    if (run.gbp_profile_id)
      return names.has(`profile:${run.gbp_profile_id}`) ? `profile:${run.gbp_profile_id}` : unlinked;
    if (run.client_location_id) return officeKeys.get(run.client_location_id) ?? unlinked;
    const suffix = /:([a-f0-9]{8})$/i.exec(run.grid_key ?? "")?.[1]?.toLowerCase();
    if (!suffix) return unlinked;
    const matches = new Set([
      ...locations.filter((l) => l.id.startsWith(suffix)).map((l) => officeKeys.get(l.id)!),
      ...profiles.filter((p) => p.id.startsWith(suffix)).map((p) => `profile:${p.id}`),
    ]);
    return matches.size === 1 ? [...matches][0] : unlinked;
  }
  return { labels, keyOf };
}

export function RankingsTab(props: RankingProps) {
  return <ClientRankings key={props.clientId} {...props} />;
}

function ClientRankings({ clientId, runs, profiles }: RankingProps) {
  const [location, setLocation] = useState("");
  const [keyword, setKeyword] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const locations = useRankLocations(clientId);
  const { labels, keyOf } = useMemo(() => runLocations(profiles, locations.data ?? []), [profiles, locations.data]);
  const targets = uniqueLabels(
    rankTargets(locations.data ?? [], profiles).map((target) =>
      target.value.startsWith("profile:") ? { ...target, label: labels.get(target.value) ?? target.label } : target,
    ),
  );
  const monitors = useGridMonitors(clientId);
  const repeating = (
    <GridMonitors
      clientId={clientId}
      query={monitors}
      nameOf={(m) => (targets.length > 1 ? (labels.get(keyOf(m)) ?? null) : null)}
    />
  );

  const measure = measuring ? (
    <RankRunForm
      clientId={clientId}
      targets={targets}
      onClose={() => setMeasuring(false)}
      onMeasured={(runId) => {
        setLocation("");
        setKeyword("");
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
          Add the business's Google Place ID on the client account first: Admin, Client Management, Edit, or Marketing
          Profile, Locations.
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

  const targetOf = (run: LocalRankRun) => labels.get(keyOf(run)) ?? "Unlinked runs";
  const choices = [...new Set(runs.map(keyOf))].sort((a, b) =>
    (labels.get(a) ?? "").localeCompare(labels.get(b) ?? ""),
  );
  const keywords = [...new Map(runs.map((r) => [keywordKey(r.keyword), r.keyword.trim()]))].sort(([, a], [, b]) =>
    a.localeCompare(b),
  );
  const severalTargets = choices.length > 1 || targets.length > 1;
  // A location load can resolve runs that initially looked unlinked.
  const activeLocation = choices.includes(location) ? location : "";
  const activeKeyword = keywords.some(([k]) => k === keyword) ? keyword : "";
  const visible = runs.filter(
    (r) =>
      (!activeLocation || keyOf(r) === activeLocation) && (!activeKeyword || keywordKey(r.keyword) === activeKeyword),
  );
  const selected = visible.find((r) => r.id === selectedId) ?? visible[0];
  const changeFilters = (place: string, term: string) => {
    setLocation(place);
    setKeyword(term);
    setSelectedId(null);
  };

  return (
    <div className="space-y-4">
      {measure}
      {repeating}
      <div
        role="group"
        aria-label="Filter recorded grids"
        className="grid items-end gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      >
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>Location</span>
          <select
            className={selectClass}
            value={activeLocation}
            onChange={(e) => changeFilters(e.target.value, activeKeyword)}
          >
            <option value="">All locations</option>
            {choices.map((key) => (
              <option key={key} value={key}>
                {labels.get(key)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>Grid keyword</span>
          <select
            className={selectClass}
            value={activeKeyword}
            onChange={(e) => changeFilters(activeLocation, e.target.value)}
          >
            <option value="">All keywords</option>
            {keywords.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          variant="ghost"
          disabled={!activeLocation && !activeKeyword}
          onClick={() => changeFilters("", "")}
        >
          Clear filters
        </Button>
      </div>
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {visible.length === 0
          ? "No recorded grids match these filters."
          : `${visible.length} of ${runs.length} recorded grids, newest first. Select a keyword to see its grid.`}
      </p>
      {selected && (
        <>
          <div className="min-w-0 rounded-md border [&>div]:max-h-80">
            <Table>
              <caption className="sr-only">Local rank grid runs. Select a keyword to see its grid.</caption>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead scope="col" className="h-10 px-3">
                    Keyword
                  </TableHead>
                  {severalTargets && (
                    <TableHead scope="col" className="h-10 whitespace-nowrap px-3">
                      Location
                    </TableHead>
                  )}
                  <TableHead scope="col" className="h-10 whitespace-nowrap px-3">
                    Date
                  </TableHead>
                  <TableHead scope="col" className="h-10 whitespace-nowrap px-3">
                    Grid
                  </TableHead>
                  <TableHead scope="col" className="h-10 whitespace-nowrap px-3 text-right">
                    Avg. position
                  </TableHead>
                  <TableHead scope="col" className="h-10 whitespace-nowrap px-3">
                    Found at
                  </TableHead>
                  <TableHead scope="col" className="h-10 whitespace-nowrap px-3 text-right">
                    Best
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((run) => {
                  const isSelected = run.id === selected.id;
                  return (
                    <TableRow key={run.id} data-state={isSelected ? "selected" : undefined}>
                      <th scope="row" className="px-3 py-2.5 text-left font-medium">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => setSelectedId(run.id)}
                          className={linkButton}
                        >
                          {run.keyword}
                        </button>
                      </th>
                      {severalTargets && (
                        <TableCell className="whitespace-nowrap px-3 py-2.5">{targetOf(run)}</TableCell>
                      )}
                      <TableCell className="whitespace-nowrap px-3 py-2.5">{formatDate(run.snapshot_date)}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-2.5">
                        {gridSizeLabel(run)}
                        {searchDepth(run) && (
                          <span className="text-xs text-muted-foreground"> · Top {searchDepth(run)}</span>
                        )}
                      </TableCell>
                      <TableCell className="px-3 py-2.5 text-right tabular-nums">
                        {averagePositionLabel(run.average_position)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                        {foundShare(run.points_found, run.points_recorded)}
                      </TableCell>
                      <TableCell className="px-3 py-2.5 text-right tabular-nums">
                        {run.best_position ?? NOT_RECORDED}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <RankGrid key={selected.id} run={selected} clientId={clientId} target={targetOf(selected)} />
        </>
      )}
    </div>
  );
}
