import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import { fulfillmentWorkQueryKey } from "@/hooks/useFulfillmentWork";
import type { TaskRow } from "@/lib/fulfillment/work";

export type LinkedTask = Pick<TaskRow, "id" | "title" | "work_state" | "source_type" | "source_id" | "created_at">;

export interface LinkedTasksState {
  /** Tasks for one record, newest first. */
  tasksFor: (sourceType: string, sourceId: string) => LinkedTask[];
  isLoading: boolean;
  isError: boolean;
}

export const linkedTaskKey = (sourceType: string, sourceId: string) => `${sourceType}:${sourceId}`;

/** Tasks that point at records of the given kinds for one client. Read-only; RLS decides what comes back. */
export function fetchLinkedTasks(clientId: string, sourceTypes: string[]): Promise<LinkedTask[]> {
  return fetchAllRows<LinkedTask>((from, to) =>
    supabase
      .from("fulfillment_task_refs")
      .select("id, title, work_state, source_type, source_id, created_at")
      .eq("client_id", clientId)
      .in("source_type", sourceTypes)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

/**
 * The tasks linked to the records a screen shows, read once per screen.
 * The key sits under the Work panel's prefix so a decision made there refreshes it.
 */
export function useLinkedTasks(clientId: string | undefined, sourceTypes: string[]): LinkedTasksState {
  const types = [...sourceTypes].sort();
  const query = useQuery({
    queryKey: [...fulfillmentWorkQueryKey(clientId), "linked", types.join(",")],
    queryFn: () => fetchLinkedTasks(clientId as string, types),
    enabled: !!clientId && types.length > 0,
    staleTime: 30 * 1000,
  });

  return useMemo(() => {
    const byKey = new Map<string, LinkedTask[]>();
    for (const task of query.data ?? []) {
      if (!task.source_id) continue;
      const key = linkedTaskKey(task.source_type, task.source_id);
      const list = byKey.get(key);
      if (list) list.push(task);
      else byKey.set(key, [task]);
    }
    return {
      tasksFor: (sourceType: string, sourceId: string) => byKey.get(linkedTaskKey(sourceType, sourceId)) ?? [],
      isLoading: query.isLoading,
      isError: query.isError,
    };
  }, [query.data, query.isLoading, query.isError]);
}
