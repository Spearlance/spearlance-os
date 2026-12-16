import type { UseQueryResult } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { averagePositionLabel, type Competitor, type LocalRankRun } from "@/lib/fulfillment/localSeo";
import { fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { InlineError } from "../work/badges";
import { linkButton } from "./common";

/** Who else ranks across one run. Choosing a name puts that business on the map. */
export function Competitors({
  query,
  run,
  selectedId,
  onSelect,
}: {
  query: UseQueryResult<Competitor[]>;
  run: LocalRankRun;
  selectedId: string | null;
  onSelect: (placeId: string | null) => void;
}) {
  if (query.isLoading) return null;
  if (query.isError) return <InlineError message={`The competitors could not be loaded. ${fulfillmentErrorMessage(query.error)}`} />;
  const list = query.data ?? [];
  if (list.length === 0) {
    return <p className="text-sm text-muted-foreground">Competitors were not saved for this run. The next one will have them.</p>;
  }
  const share = (n: number) => `${n} of ${run.points_recorded ?? 0}`;

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">Who ranks in this area</h3>
      <div className="min-w-0 overflow-x-auto rounded-md border">
        <Table>
          <caption className="sr-only">Businesses seen across this grid, strongest first. Select one to see it on the map.</caption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="h-10 px-3">Business</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3">In the top 3</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3">In the top 20</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3 text-right">Avg. position</TableHead>
              <TableHead scope="col" className="h-10 whitespace-nowrap px-3 text-right">Reviews</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((c) => {
              const selected = c.is_target ? selectedId === null : selectedId === c.place_id;
              return (
                <TableRow key={c.place_id} data-state={selected ? "selected" : undefined}>
                  <th scope="row" className="px-3 py-2.5 text-left font-medium">
                    <button type="button" aria-pressed={selected} onClick={() => onSelect(c.is_target ? null : c.place_id)} className={linkButton}>
                      {c.title}
                    </button>
                    {c.is_target && <span className="ml-2 text-xs text-muted-foreground">(client)</span>}
                  </th>
                  <TableCell className="whitespace-nowrap px-3 py-2.5 tabular-nums">{share(c.top3)}</TableCell>
                  <TableCell className="whitespace-nowrap px-3 py-2.5 tabular-nums">{share(c.points_found)}</TableCell>
                  <TableCell className="px-3 py-2.5 text-right tabular-nums">{averagePositionLabel(c.average_position)}</TableCell>
                  <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {c.review_count === null ? "None shown" : `${c.review_count}${c.rating === null ? "" : ` (${Number(c.rating).toFixed(1)})`}`}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Average position counts only the points where the business is in the first 20, so it can look better than its real reach.
      </p>
    </section>
  );
}
