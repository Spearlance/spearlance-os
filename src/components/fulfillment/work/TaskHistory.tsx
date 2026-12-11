import { describeHistoryEvent, type Assignee, type TaskHistoryEvent } from "@/lib/fulfillment/taskLifecycle";
import { formatDateTime } from "@/lib/fulfillment/work";

interface Props {
  /** Oldest first, as the server returns them. Shown newest first. */
  events: TaskHistoryEvent[];
  /** Used to show names instead of ids when the assignees changed. */
  assignees?: Assignee[];
}

/** Everything that has happened to a task, newest first, in plain words. */
export function TaskHistory({ events, assignees = [] }: Props) {
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing has been recorded for this task yet.</p>;
  }

  return (
    <ol className="space-y-2" aria-label="Task history, newest first">
      {[...events].reverse().map((event, index) => {
        const entry = describeHistoryEvent(event, assignees);
        return (
          <li key={`${event.at}-${event.event}-${index}`} className="min-w-0 space-y-1 rounded-md border p-3 text-sm">
            <p className="font-medium">
              {entry.title}
              <span className="font-normal text-muted-foreground">
                {" · "}
                {entry.actor}
              </span>
            </p>
            {entry.lines.map((line, lineIndex) => (
              <p key={lineIndex} className="whitespace-pre-wrap break-words">
                {line}
              </p>
            ))}
            <p className="text-xs text-muted-foreground">{formatDateTime(entry.at)}</p>
          </li>
        );
      })}
    </ol>
  );
}
