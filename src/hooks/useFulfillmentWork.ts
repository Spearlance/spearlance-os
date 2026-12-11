import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { FulfillmentModuleKey } from "@/lib/fulfillment/modules";
import type { TaskDetailData, TaskRow } from "@/lib/fulfillment/work";

/** Prefix for everything the Work panel reads for one client; invalidated after a decision. */
export const fulfillmentWorkQueryKey = (clientId: string | undefined) => ["fulfillment", clientId, "work"] as const;

export const workTasksQueryKey = (clientId: string | undefined, moduleKey: string) =>
  [...fulfillmentWorkQueryKey(clientId), moduleKey, "tasks"] as const;

export const workTaskDetailQueryKey = (clientId: string | undefined, taskId: string | null | undefined) =>
  [...fulfillmentWorkQueryKey(clientId), "task", taskId] as const;

const PAGE_SIZE = 1000;

/** Reads every row of a query, a page at a time, so a long list is not cut off at the API row limit. */
async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}

/** Tasks for one client and module, newest first. RLS decides what comes back. */
export function fetchWorkTasks(clientId: string, moduleKey: string): Promise<TaskRow[]> {
  return fetchAllRows<TaskRow>((from, to) =>
    supabase
      .from("fulfillment_task_refs")
      .select("*")
      .eq("client_id", clientId)
      .eq("module_key", moduleKey)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

/** Receipts, QA requests, approvals and ClickUp sync rows for one task, each newest first. */
export async function fetchWorkTaskDetail(clientId: string, taskId: string): Promise<TaskDetailData> {
  const [receipts, qaRequests, approvals, outbox] = await Promise.all([
    supabase
      .from("execution_receipts")
      .select("*")
      .eq("client_id", clientId)
      .eq("task_ref_id", taskId)
      .order("created_at", { ascending: false }),
    supabase
      .from("fulfillment_qa_requests")
      .select("*")
      .eq("client_id", clientId)
      .eq("task_ref_id", taskId)
      .order("created_at", { ascending: false }),
    supabase
      .from("approval_records")
      .select("*")
      .eq("client_id", clientId)
      .eq("task_ref_id", taskId)
      .order("created_at", { ascending: false }),
    supabase
      .from("fulfillment_outbox")
      .select("*")
      .eq("client_id", clientId)
      .eq("task_ref_id", taskId)
      .order("created_at", { ascending: false }),
  ]);

  if (receipts.error) throw receipts.error;
  if (qaRequests.error) throw qaRequests.error;
  if (approvals.error) throw approvals.error;
  if (outbox.error) throw outbox.error;

  return {
    receipts: receipts.data ?? [],
    qaRequests: qaRequests.data ?? [],
    approvals: approvals.data ?? [],
    outbox: outbox.data ?? [],
  };
}

export function useWorkTasks(clientId: string | undefined, moduleKey: FulfillmentModuleKey, enabled = true) {
  return useQuery({
    queryKey: workTasksQueryKey(clientId, moduleKey),
    queryFn: () => fetchWorkTasks(clientId as string, moduleKey),
    enabled: enabled && !!clientId,
    staleTime: 30 * 1000,
  });
}

export function useWorkTaskDetail(clientId: string | undefined, taskId: string | null) {
  return useQuery({
    queryKey: workTaskDetailQueryKey(clientId, taskId),
    queryFn: () => fetchWorkTaskDetail(clientId as string, taskId as string),
    enabled: !!clientId && !!taskId,
    staleTime: 30 * 1000,
  });
}

export interface ApprovalDecision {
  approvalId: string;
  approve: boolean;
  /** Optional; an empty reason is sent as none. */
  reason?: string;
}

/** Approve or reject one approval request. The database decides whether the caller may. */
export function useDecideApproval(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ approvalId, approve, reason }: ApprovalDecision) => {
      const trimmed = reason?.trim();
      const { data, error } = await supabase.rpc("fulfillment_decide_approval", {
        _approval_id: approvalId,
        _approve: approve,
        _reason: trimmed ? trimmed : undefined,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: fulfillmentWorkQueryKey(clientId) }),
  });
}

export interface QaDecision {
  qaRequestId: string;
  passed: boolean;
  notes: string;
}

/** Pass or send back one QA request. Notes are required; the database checks who may verify. */
export function useRecordQaResult(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ qaRequestId, passed, notes }: QaDecision) => {
      const { data, error } = await supabase.rpc("fulfillment_record_qa_result", {
        _qa_request_id: qaRequestId,
        _passed: passed,
        _notes: notes.trim(),
        _checks: [],
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: fulfillmentWorkQueryKey(clientId) }),
  });
}
