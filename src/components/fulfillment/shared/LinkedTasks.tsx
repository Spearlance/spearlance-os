import type { LinkedTasksState } from "@/hooks/useLinkedTasks";
import { formatDateTime } from "@/lib/fulfillment/work";
import { WorkStateBadge } from "../work/badges";
import { None, Section } from "./DetailPanel";

interface Props {
  linked: LinkedTasksState;
  sourceType: string;
  sourceId: string;
}

/** Tasks that point at one record. Read-only: decisions are made in the Work panel below. */
export function LinkedTasks({ linked, sourceType, sourceId }: Props) {
  const tasks = linked.tasksFor(sourceType, sourceId);
  return (
    <Section title={linked.isLoading || linked.isError ? "Linked tasks" : `Linked tasks (${tasks.length})`}>
      {linked.isLoading ? (
        <None>Loading tasks</None>
      ) : linked.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Linked tasks could not be loaded.
        </p>
      ) : tasks.length === 0 ? (
        <None>No tasks are linked to this record.</None>
      ) : (
        <ul className="space-y-2">
          {tasks.map((task) => (
            <li key={task.id} className="min-w-0 space-y-1 rounded-md border p-2">
              <p className="break-words text-sm font-medium">{task.title}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <WorkStateBadge state={task.work_state} />
                <span className="text-xs text-muted-foreground">Recorded {formatDateTime(task.created_at)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
