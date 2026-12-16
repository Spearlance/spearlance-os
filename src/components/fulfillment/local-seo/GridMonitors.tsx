import type { UseQueryResult } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSetGridMonitor } from "@/hooks/useLocalSeo";
import { monthlyGridCost, type GridMonitor } from "@/lib/fulfillment/localSeo";
import { formatDate } from "@/lib/fulfillment/records";
import { fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { InlineError } from "../work/badges";

/** The grids that are measured again by themselves, folded away behind one line that says when and how much. */
export function GridMonitors({
  clientId,
  query,
  nameOf,
}: {
  clientId: string | undefined;
  query: UseQueryResult<GridMonitor[]>;
  nameOf: (monitor: GridMonitor) => string | null;
}) {
  const set = useSetGridMonitor(clientId);
  if (query.isError) return <InlineError message={`The repeating grids could not be loaded. ${fulfillmentErrorMessage(query.error)}`} />;
  const monitors = query.data ?? [];
  if (monitors.length === 0) return null;

  const active = monitors.filter((m) => m.status === "active");
  const problems = active.filter((m) => m.last_error).length;
  const next = active.map((m) => m.next_run_at).sort()[0];

  const change = (monitor: GridMonitor) => {
    const action = monitor.status === "active" ? "pause" : "resume";
    set.mutate(
      { client_id: clientId, monitor_id: monitor.id, action },
      {
        onSuccess: () => toast.success(action === "pause" ? "This grid no longer repeats. Its past runs stay." : "This grid repeats again."),
        onError: (e) => toast.error(fulfillmentErrorMessage(e)),
      },
    );
  };

  return (
    <details className="rounded-md border px-3 py-2 text-sm">
      <summary className="cursor-pointer">
        {active.length === 0
          ? "No grid repeats at the moment"
          : `${active.length} ${active.length === 1 ? "grid repeats" : "grids repeat"} automatically, about $${monthlyGridCost(monitors).toFixed(2)} a month. Next: ${formatDate(next)}`}
        {problems > 0 && <span className="text-destructive">. {problems} could not be measured last time</span>}
      </summary>
      <ul aria-label="Repeating grids" className="mt-2 divide-y">
        {monitors.map((m) => {
          const where = nameOf(m);
          const label = `${m.keyword}${where ? `, ${where}` : ""}`;
          return (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="font-medium">{label}</p>
                <p className="text-xs text-muted-foreground">
                  {m.grid_size} × {m.grid_size}.{" "}
                  {m.status === "active" ? `${m.schedule === "weekly" ? "Weekly" : "Monthly"}, next ${formatDate(m.next_run_at)}.` : "Does not repeat."}
                </p>
                {m.status === "active" && m.last_error && <p className="text-xs text-destructive">{m.last_error}</p>}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={set.isPending}
                onClick={() => change(m)}
                aria-label={`${m.status === "active" ? "Stop repeating" : "Repeat again"}: ${label}`}
              >
                {m.status === "active" ? "Stop repeating" : "Repeat again"}
              </Button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
