import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useAssignTask, useTaskAssignees } from "@/hooks/useTaskLifecycle";
import {
  MAX_ASSIGNEES,
  assigneeNames,
  isTaskEditable,
  sameIds,
  type LifecycleTask,
} from "@/lib/fulfillment/taskLifecycle";
import { fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { InlineError } from "./badges";

interface Props {
  clientId: string | undefined;
  task: LifecycleTask;
}

export const NO_ASSIGNABLE_PEOPLE =
  "No assignable people have been set up yet, so this task cannot be assigned here. An admin keeps the list.";

/** Who the task is assigned to, with tick boxes to change it while the task is still open. */
export function TaskAssignees({ clientId, task }: Props) {
  const baseId = useId();
  const saved = task.assignee_ids ?? [];
  const editable = isTaskEditable(task);
  const { data, isLoading, isError, refetch, isFetching } = useTaskAssignees();
  const assign = useAssignTask(clientId);
  // Null until the person ticks something; then their selection, until it is saved.
  const [draft, setDraft] = useState<string[] | null>(null);
  const selected = draft ?? saved;

  if (isLoading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-busy="true">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Loading people
      </p>
    );
  }

  if (isError || !data) {
    return (
      <div className="space-y-2">
        <InlineError message="The list of people could not be loaded, so assignees are not shown." />
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          Try again
        </Button>
      </div>
    );
  }

  const people = data.assignees;
  const names = assigneeNames(saved, people);
  const current = (
    <p className="break-words text-sm">
      {names.length ? names.join(", ") : <span className="text-muted-foreground">No one is assigned.</span>}
    </p>
  );

  if (!editable) return current;

  if (people.length === 0) {
    return (
      <div className="space-y-2">
        {current}
        <p className="text-sm text-muted-foreground">{NO_ASSIGNABLE_PEOPLE}</p>
        <Button size="sm" disabled>
          Save assignees
        </Button>
      </div>
    );
  }

  const changed = !sameIds(selected, saved);
  const tooMany = selected.length > MAX_ASSIGNEES;

  const toggle = (id: string, checked: boolean) => {
    assign.reset();
    setDraft(checked ? [...selected.filter((x) => x !== id), id] : selected.filter((x) => x !== id));
  };

  const save = () => {
    if (!changed || tooMany || assign.isPending) return;
    assign.mutate(
      { taskId: task.id, assigneeIds: selected },
      {
        onSuccess: (result) => {
          setDraft(null);
          toast.success(
            result.changed ? "Saved. The assignees are waiting to be sent to ClickUp." : "Nothing needed to change.",
          );
        },
      },
    );
  };

  return (
    <div className="space-y-3">
      {current}
      <fieldset className="min-w-0 space-y-2" disabled={assign.isPending}>
        <legend className="text-xs text-muted-foreground">Choose who works on this task</legend>
        <ul className="space-y-1.5">
          {people.map((person) => {
            const id = `${baseId}-${person.clickup_user_id}`;
            return (
              <li key={person.clickup_user_id} className="flex min-w-0 items-center gap-2">
                <Checkbox
                  id={id}
                  checked={selected.includes(person.clickup_user_id)}
                  onCheckedChange={(checked) => toggle(person.clickup_user_id, checked === true)}
                  disabled={assign.isPending}
                />
                <Label htmlFor={id} className="min-w-0 break-words font-normal">
                  {person.display_name}
                </Label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {tooMany && <InlineError message={`A task can have at most ${MAX_ASSIGNEES} people assigned.`} />}
      {assign.isError && <InlineError message={fulfillmentErrorMessage(assign.error)} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={save} disabled={!changed || tooMany || assign.isPending}>
          {assign.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          Save assignees
        </Button>
        {changed && (
          <Button size="sm" variant="outline" onClick={() => setDraft(null)} disabled={assign.isPending}>
            Undo changes
          </Button>
        )}
      </div>
    </div>
  );
}
