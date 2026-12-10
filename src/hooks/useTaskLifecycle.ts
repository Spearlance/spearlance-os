import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { GENERIC_ERROR } from "@/lib/fulfillment/work";
import type {
  AssigneeList,
  LifecycleTask,
  TaskEditChanges,
  TaskHistory,
} from "@/lib/fulfillment/taskLifecycle";
import { fulfillmentWorkQueryKey, workTaskDetailQueryKey } from "./useFulfillmentWork";

/** A refusal from the Fulfillment API. The message is written for people; the code is for the screen's own logic. */
export class FulfillmentApiError extends Error {
  readonly code: string | null;
  constructor(code: string | null, message: string) {
    super(message);
    this.name = "FulfillmentApiError";
    this.code = code;
  }
}

export const isConflict = (error: unknown): boolean => error instanceof FulfillmentApiError && error.code === "CONFLICT";

interface ApiEnvelope<T> {
  ok?: boolean;
  data?: T;
  error?: { code?: unknown; message?: unknown };
}

function refusal(body: unknown): FulfillmentApiError | null {
  const envelope = body as ApiEnvelope<unknown> | null;
  if (!envelope || typeof envelope !== "object" || envelope.ok !== false) return null;
  const code = typeof envelope.error?.code === "string" ? envelope.error.code : null;
  const message = typeof envelope.error?.message === "string" && envelope.error.message.trim();
  return new FulfillmentApiError(code, message || GENERIC_ERROR);
}

/**
 * Calls one operation of the `fulfillment-api` Edge Function as the signed-in
 * person and returns its data. A refusal is thrown as a FulfillmentApiError
 * carrying the server's own code and message.
 */
export async function callFulfillmentApi<T>(operation: string, input: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("fulfillment-api", { body: { operation, input } });
  if (error) {
    // A refusal arrives as a non-2xx answer; its JSON body is on the error's response.
    const response = (error as { context?: unknown }).context;
    let body: unknown = null;
    if (response && typeof (response as Response).json === "function") {
      try {
        body = await (response as Response).json();
      } catch {
        body = null;
      }
    }
    throw refusal(body) ?? new FulfillmentApiError(null, GENERIC_ERROR);
  }
  const refused = refusal(data);
  if (refused) throw refused;
  const envelope = data as ApiEnvelope<T> | null;
  if (!envelope || envelope.ok !== true) throw new FulfillmentApiError(null, GENERIC_ERROR);
  return envelope.data as T;
}

export const taskAssigneesQueryKey = ["fulfillment", "task-assignees"] as const;

/** Under the task's own key, so it is refreshed with everything else after a change. */
export const taskHistoryQueryKey = (clientId: string | undefined, taskId: string | null | undefined) =>
  [...workTaskDetailQueryKey(clientId, taskId), "history"] as const;

/** The people a task may be assigned to. An admin keeps this list. */
export function useTaskAssignees(enabled = true) {
  return useQuery({
    queryKey: taskAssigneesQueryKey,
    queryFn: () => callFulfillmentApi<AssigneeList>("list_task_assignees", {}),
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

/** Everything recorded about one task, oldest first, including its comments. */
export function useTaskHistory(clientId: string | undefined, taskId: string | null | undefined) {
  return useQuery({
    queryKey: taskHistoryQueryKey(clientId, taskId),
    queryFn: () => callFulfillmentApi<TaskHistory>("get_task_history", { task_id: taskId as string }),
    enabled: !!clientId && !!taskId,
    staleTime: 30 * 1000,
  });
}

interface TaskWriteResult {
  task: LifecycleTask;
  changed: boolean;
}

export interface TaskUpdate {
  taskId: string;
  changes: TaskEditChanges;
  /** The revision the form was opened with. Left out only when the task carries none. */
  expectedRevision?: number | null;
}

/**
 * Saves edits to a task. The server refuses with CONFLICT when the task
 * changed since `expectedRevision`; the task is then reloaded either way.
 */
export function useUpdateTask(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, changes, expectedRevision }: TaskUpdate) =>
      callFulfillmentApi<TaskWriteResult>("update_client_task", {
        task_id: taskId,
        ...changes,
        ...(typeof expectedRevision === "number" ? { expected_revision: expectedRevision } : {}),
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: fulfillmentWorkQueryKey(clientId) }),
  });
}

/** Sets exactly who the task is assigned to. An empty list unassigns everyone. */
export function useAssignTask(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, assigneeIds }: { taskId: string; assigneeIds: string[] }) =>
      callFulfillmentApi<TaskWriteResult>("assign_client_task", { task_id: taskId, assignee_ids: assigneeIds }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: fulfillmentWorkQueryKey(clientId) }),
  });
}

export interface NewComment {
  taskId: string;
  body: string;
  /** Made once per written comment, so sending it again cannot post it twice. */
  idempotencyKey: string;
}

export function useAddTaskComment(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, body, idempotencyKey }: NewComment) =>
      callFulfillmentApi<{ comment: Record<string, unknown>; duplicate: boolean }>("add_task_comment", {
        task_id: taskId,
        body,
        idempotency_key: idempotencyKey,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: fulfillmentWorkQueryKey(clientId) }),
  });
}
