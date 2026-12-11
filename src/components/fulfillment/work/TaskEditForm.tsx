import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { workTasksQueryKey } from "@/hooks/useFulfillmentWork";
import { isConflict, useUpdateTask } from "@/hooks/useTaskLifecycle";
import {
  CRITERIA_MAX,
  DESCRIPTION_MAX,
  TITLE_MAX,
  taskEditChanges,
  taskEditDefaults,
  taskEditSchema,
  type LifecycleTask,
  type TaskEditValues,
} from "@/lib/fulfillment/taskLifecycle";
import { fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { InlineError } from "./badges";

interface Props {
  clientId: string | undefined;
  task: LifecycleTask;
  /** Called after a save, or when the person cancels. */
  onDone: () => void;
}

export const CONFLICT_MESSAGE =
  "Someone else changed this task while you were editing, so your changes were not saved. Reload the task to see the latest version, then make your changes again.";

/**
 * Edits a task's title, description, acceptance criteria and due date. Only
 * the fields that changed are sent, with the version the form was opened on,
 * so a change made by someone else in the meantime is never overwritten.
 */
export function TaskEditForm({ clientId, task, onDone }: Props) {
  const queryClient = useQueryClient();
  // The task as it was when the form was opened (or last reloaded). Changes are measured against this.
  const [opened, setOpened] = useState(task);
  const [reloading, setReloading] = useState(false);
  const update = useUpdateTask(clientId);
  const form = useForm<TaskEditValues>({
    resolver: zodResolver(taskEditSchema),
    defaultValues: taskEditDefaults(task),
    mode: "onTouched",
  });

  const conflict = update.isError && isConflict(update.error);
  const changes = taskEditChanges(opened, form.watch());
  const hasChanges = Object.keys(changes).length > 0;
  const busy = update.isPending || reloading;

  const save = (values: TaskEditValues) => {
    const toSend = taskEditChanges(opened, values);
    if (Object.keys(toSend).length === 0 || busy || conflict) return;
    update.mutate(
      { taskId: opened.id, changes: toSend, expectedRevision: opened.revision },
      {
        onSuccess: (result) => {
          toast.success(
            result.changed ? "Saved. Your changes are waiting to be sent to ClickUp." : "Nothing needed to change.",
          );
          onDone();
        },
      },
    );
  };

  const reload = async () => {
    setReloading(true);
    try {
      const key = workTasksQueryKey(clientId, opened.module_key);
      await queryClient.refetchQueries({ queryKey: key });
      const latest = queryClient.getQueryData<LifecycleTask[]>(key)?.find((row) => row.id === opened.id) ?? task;
      setOpened(latest);
      form.reset(taskEditDefaults(latest));
      update.reset();
    } finally {
      setReloading(false);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(save)} aria-label="Edit task" className="min-w-0 space-y-4" noValidate>
        <FormField
          control={form.control}
          name="title"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Title</FormLabel>
              <FormControl>
                <Input {...field} maxLength={TITLE_MAX} disabled={busy} autoComplete="off" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="acceptance_criteria"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Acceptance criteria</FormLabel>
              <FormControl>
                <Textarea {...field} rows={4} maxLength={CRITERIA_MAX} disabled={busy} />
              </FormControl>
              <FormDescription>How we will know the task is done.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Description (optional)</FormLabel>
              <FormControl>
                <Textarea {...field} rows={5} maxLength={DESCRIPTION_MAX} disabled={busy} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="due_date"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Due date (optional)</FormLabel>
              <FormControl>
                <Input {...field} type="date" className="w-full sm:w-48" disabled={busy} />
              </FormControl>
              <FormDescription>Leave empty for no due date.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        {update.isError && (
          <div className="space-y-2">
            <InlineError message={conflict ? CONFLICT_MESSAGE : fulfillmentErrorMessage(update.error)} />
            {conflict && (
              <Button type="button" variant="outline" size="sm" onClick={reload} disabled={reloading}>
                {reloading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                Reload task
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={!hasChanges || busy || conflict}>
            {update.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            Save changes
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onDone} disabled={update.isPending}>
            Cancel
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Saving records your changes here first. They are then sent to ClickUp, which can take a few minutes.
        </p>
      </form>
    </Form>
  );
}
