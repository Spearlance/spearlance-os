import { createHash } from "node:crypto";
import { z } from "zod";
import { CLIENT_ID } from "./client-match.ts";

// Keep every submitted field visible on one approval card. Routing, risk,
// source references, assignment and deduplication are never model inputs.
const line = (max: number) => z.string().min(1).max(max).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u)
  .refine(value => value.trim() === value);
const routine = (max: number) => line(max).refine(value =>
  !/\b(?:publish(?:ing)?|spend(?:ing)?|budget|dns|public[ _-]repl(?:y|ies)|go live|delete)\b/i.test(value),
  "Only routine internal work is available in this trial.");

export const taskProposal = z.object({
  client_id: z.string().regex(CLIENT_ID),
  client_name: line(200),
  module_key: z.enum(["website", "seo", "aeo", "authority", "ai_visibility", "local_seo", "google_ads"]),
  title: routine(200),
  acceptance_criteria: routine(1000),
  description: routine(1000).optional(),
}).strict();
export type TaskProposal = z.infer<typeof taskProposal>;

export function taskPayload(input: TaskProposal) {
  const { client_id, module_key, title, acceptance_criteria, description } = input;
  // Same approved work across sessions maps to one client-scoped task.
  const digest = createHash("sha256").update(JSON.stringify([
    client_id, module_key, title, acceptance_criteria, description ?? null,
  ])).digest("hex");
  return { client_id, module_key, title, acceptance_criteria, description, dedupe_key: "eve:task:" + digest };
}

export const uncertainTask = {
  ok: false, status: "unconfirmed",
  note: "The outcome is unknown. Check the linked task and sync status before any retry.",
};

export function taskResult(request: ReturnType<typeof taskPayload>, data: Record<string, unknown>) {
  const task = data.task as Record<string, unknown> | null;
  if (!task || typeof task.id !== "string" || !CLIENT_ID.test(task.id) || typeof data.duplicate !== "boolean" ||
      task.client_id !== request.client_id || task.module_key !== request.module_key ||
      task.dedupe_key !== request.dedupe_key || task.title !== request.title ||
      task.acceptance_criteria !== request.acceptance_criteria || (task.description ?? null) !== (request.description ?? null)) {
    return uncertainTask;
  }
  const confirmed = task.sync_state === "confirmed" && typeof task.clickup_task_id === "string" && !!task.clickup_task_id.trim();
  const status = confirmed ? "confirmed" : task.sync_state === "pending" ? "queued" : "unconfirmed";
  return {
    ok: status !== "unconfirmed", task_id: task.id, status: data.duplicate ? "duplicate" : status,
    sync: status, ...(confirmed ? { clickup_task_id: task.clickup_task_id } : {}),
    note: (data.duplicate ? "Existing task found. No new task created. " : "") +
      (confirmed ? "ClickUp sync confirmed." : status === "queued" ? "Queued for ClickUp. Sync is pending." : uncertainTask.note),
  };
}
