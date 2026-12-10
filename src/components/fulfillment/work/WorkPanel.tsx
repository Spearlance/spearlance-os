import { useState, type ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useWorkTasks } from "@/hooks/useFulfillmentWork";
import { cn } from "@/lib/utils";
import type { FulfillmentModuleKey } from "@/lib/fulfillment/modules";
import { clickUpTaskLink, formatDateTime } from "@/lib/fulfillment/work";
import { ClickUpTaskLink, HighRiskBadge, SyncStateBadge, WorkStateBadge } from "./badges";
import { WorkTaskDetail } from "./WorkTaskDetail";

interface Props {
  clientId: string | undefined;
  moduleKey: FulfillmentModuleKey;
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="work-panel-title" className="space-y-3">
      <div className="space-y-1">
        <h2 id="work-panel-title" className="text-lg font-semibold">
          Work
        </h2>
        <p className="text-sm text-muted-foreground">
          Tasks recorded for this client and module, newest first. Tasks are created by the team's tools, not on this
          screen.
        </p>
      </div>
      {children}
    </section>
  );
}

/**
 * Tasks for one client and module, with the history of each. A person can
 * approve a high-risk action, check finished work and, on a task that is still
 * open, edit it, assign it and comment on it. There is deliberately no way to
 * create or delete a task here.
 */
export function WorkPanel({ clientId, moduleKey }: Props) {
  const { data: tasks, isLoading, isError, refetch, isFetching } = useWorkTasks(clientId, moduleKey);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (isLoading) {
    return (
      <Frame>
        <Card>
          <CardContent className="flex items-center gap-2 pt-6 text-sm text-muted-foreground" aria-busy="true">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading tasks
          </CardContent>
        </Card>
      </Frame>
    );
  }

  if (isError || !tasks) {
    return (
      <Frame>
        <Card>
          <CardContent className="space-y-3 pt-6 text-sm" role="alert">
            <p className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden="true" />
              Tasks could not be loaded.
            </p>
            <p className="text-muted-foreground">Nothing is shown because the data did not load. Try again.</p>
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              Try again
            </Button>
          </CardContent>
        </Card>
      </Frame>
    );
  }

  if (tasks.length === 0) {
    return (
      <Frame>
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            No tasks have been recorded for this module yet.
          </CardContent>
        </Card>
      </Frame>
    );
  }

  const selected = tasks.find((task) => task.id === selectedId) ?? null;

  return (
    <Frame>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        <ul aria-label="Tasks" className="min-w-0 space-y-2">
          {tasks.map((task) => {
            const isSelected = task.id === selected?.id;
            return (
              <li
                key={task.id}
                className={cn("rounded-md border bg-card", isSelected && "border-primary ring-1 ring-primary")}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(isSelected ? null : task.id)}
                  className="block w-full rounded-md p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="block break-words text-sm font-medium">{task.title}</span>
                  <span className="mt-2 flex flex-wrap items-center gap-1.5">
                    <WorkStateBadge state={task.work_state} />
                    <SyncStateBadge state={task.sync_state} />
                    <HighRiskBadge task={task} />
                  </span>
                  <span className="mt-2 block text-xs text-muted-foreground">
                    Recorded {formatDateTime(task.created_at)}
                  </span>
                </button>
                {clickUpTaskLink(task) && (
                  <div className="border-t px-3 py-2">
                    <ClickUpTaskLink task={task} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <aside aria-label="Task details" className="min-w-0 xl:sticky xl:top-4">
          <WorkTaskDetail
            key={selected?.id ?? "none"}
            clientId={clientId}
            task={selected}
            onClose={() => setSelectedId(null)}
          />
        </aside>
      </div>
    </Frame>
  );
}
