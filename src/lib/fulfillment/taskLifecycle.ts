import { z } from "zod";
import {
  actionScopeLabel,
  humanize,
  outboxKindLabel,
  receiptResultLabel,
  syncStateLabel,
  workStateLabel,
  type OutboxRow,
  type TaskRow,
} from "./work";

/**
 * Types, limits and plain-language wording for editing a task, assigning it,
 * commenting on it and reading its history. Nothing here reads or writes data.
 */

/** Task columns added with task editing. Optional because the generated types do not list them yet. */
export interface TaskLifecycleFields {
  due_date?: string | null;
  assignee_ids?: string[] | null;
  revision?: number | null;
  clickup_synced_at?: string | null;
}
export type LifecycleTask = TaskRow & TaskLifecycleFields;

/** A finished or cancelled task can no longer be edited or reassigned. */
export const isTaskEditable = (task: Pick<TaskRow, "work_state">) =>
  task.work_state !== "complete" && task.work_state !== "cancelled";

export const TITLE_MAX = 300;
export const DESCRIPTION_MAX = 8000;
export const CRITERIA_MAX = 4000;
export const COMMENT_MAX = 5000;
export const MAX_ASSIGNEES = 10;

/** The same limits the server applies. */
export const taskEditSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give the task a title.")
    .max(TITLE_MAX, `Keep the title to ${TITLE_MAX} characters or fewer.`),
  description: z.string().max(DESCRIPTION_MAX, `Keep the description to ${DESCRIPTION_MAX} characters or fewer.`),
  acceptance_criteria: z
    .string()
    .trim()
    .min(1, "Say how we will know the task is done.")
    .max(CRITERIA_MAX, `Keep this to ${CRITERIA_MAX} characters or fewer.`),
  due_date: z
    .string()
    .refine((value) => value === "" || isRealDate(value), "Enter a real date, or leave it empty for no due date."),
});
export type TaskEditValues = z.infer<typeof taskEditSchema>;

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const taskEditDefaults = (task: LifecycleTask): TaskEditValues => ({
  title: task.title,
  description: task.description ?? "",
  acceptance_criteria: task.acceptance_criteria,
  due_date: task.due_date ?? "",
});

export interface TaskEditChanges {
  title?: string;
  description?: string;
  acceptance_criteria?: string;
  due_date?: string;
  clear_due_date?: true;
}

/** Only the fields that differ from the task as it was when the form was opened. Empty when nothing changed. */
export function taskEditChanges(task: LifecycleTask, values: TaskEditValues): TaskEditChanges {
  const changes: TaskEditChanges = {};
  const title = values.title.trim();
  const criteria = values.acceptance_criteria.trim();
  if (title !== task.title) changes.title = title;
  if (values.description !== (task.description ?? "")) changes.description = values.description;
  if (criteria !== task.acceptance_criteria) changes.acceptance_criteria = criteria;
  if (values.due_date !== (task.due_date ?? "")) {
    if (values.due_date) changes.due_date = values.due_date;
    else changes.clear_due_date = true;
  }
  return changes;
}

/** A due date such as "2026-12-24" in words, without shifting it into another time zone. */
export function formatDueDate(value: string | null | undefined): string {
  if (!value || !isRealDate(value.slice(0, 10))) return "No due date";
  return new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export interface Assignee {
  clickup_user_id: string;
  display_name: string;
}

export interface AssigneeList {
  assignees: Assignee[];
  note?: string;
}

export const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join(",") === [...b].sort().join(",");

/** Names for the given ids. An id that is no longer on the list is counted, not shown as a number. */
export function assigneeNames(ids: readonly string[], assignees: readonly Assignee[]): string[] {
  const names = new Map(assignees.map((person) => [person.clickup_user_id, person.display_name]));
  const known = ids.filter((id) => names.has(id)).map((id) => names.get(id) as string);
  const unknown = ids.length - known.length;
  if (unknown > 0) known.push(unknown === 1 ? "1 person no longer on the list" : `${unknown} people no longer on the list`);
  return known;
}

export const COMMENT_SYNC_LABELS = {
  pending: "Waiting to send to ClickUp",
  confirmed: "In ClickUp",
  dead: "Could not be sent to ClickUp",
  from_clickup: "Written in ClickUp",
} as const;

export const commentSyncLabel = (value: unknown): string =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(COMMENT_SYNC_LABELS, value)
    ? COMMENT_SYNC_LABELS[value as keyof typeof COMMENT_SYNC_LABELS]
    : "ClickUp state not recorded";

/** Changes made on this screen travel to ClickUp as these queue entries. */
const EDIT_KINDS = new Set(["update_task", "set_assignees", "add_comment"]);
const WAITING_STATES = new Set(["pending", "sent", "reconciling"]);

export interface EditSyncSummary {
  /** Changes saved here that ClickUp has not confirmed yet. */
  waiting: number;
  /** Changes saved here that could not be sent to ClickUp. */
  failed: number;
}

export function editSyncSummary(outbox: Pick<OutboxRow, "kind" | "state">[]): EditSyncSummary {
  const edits = outbox.filter((row) => EDIT_KINDS.has(row.kind));
  return {
    waiting: edits.filter((row) => WAITING_STATES.has(row.state)).length,
    failed: edits.filter((row) => row.state === "dead").length,
  };
}

export interface TaskHistoryEvent {
  at: string | null;
  event: string;
  actor_id?: string | null;
  actor_kind?: string | null;
  actor_label?: string | null;
  detail?: Record<string, unknown> | null;
}

export interface TaskHistory {
  task_id: string;
  clickup_synced_at: string | null;
  events: TaskHistoryEvent[];
}

export interface TaskComment {
  id: string;
  body: string;
  at: string | null;
  author: string;
  syncState: string;
}

const ACTOR_LABELS: Record<string, string> = {
  admin: "Admin",
  fmm: "Account manager",
  agent: "AI agent",
  system: "Automatic",
  clickup: "Someone in ClickUp",
  other: "Someone",
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const actorLabel = (kind: unknown) => ACTOR_LABELS[text(kind)] ?? "Someone";

/** Who did it, in words. A named AI agent keeps its name. */
export const historyActor = (event: TaskHistoryEvent): string => text(event.actor_label).trim() || actorLabel(event.actor_kind);

/** The comments in a task's history, oldest first. */
export function commentsFromHistory(events: readonly TaskHistoryEvent[]): TaskComment[] {
  return events
    .filter((event) => event.event === "comment")
    .map((event, index) => {
      const detail = event.detail ?? {};
      return {
        id: text(detail.comment_id) || `comment-${index}`,
        body: text(detail.body),
        at: event.at,
        author: text(detail.author_label).trim() || actorLabel(detail.author_kind),
        syncState: text(detail.sync_state),
      };
    });
}

const EVENT_TITLES: Record<string, string> = {
  task_created: "Task created",
  task_changed: "Task changed",
  comment: "Comment",
  execution_recorded: "Work recorded",
  qa_requested: "Check asked for",
  qa_passed: "Check passed",
  qa_failed: "Sent back after a check",
  approval_requested: "Approval asked for",
  approval_given: "Approved",
  approval_refused: "Rejected",
  clickup_sync: "ClickUp update",
};

const quote = (value: unknown) => `"${text(value)}"`;
const shown = (value: unknown): string => (value === null || value === undefined || value === "" ? "none" : String(value));
const idList = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

function changeLine(field: string, change: unknown, assignees: readonly Assignee[]): string {
  const { from, to } = (change && typeof change === "object" ? change : {}) as { from?: unknown; to?: unknown };
  switch (field) {
    case "title":
      return `Title changed to ${quote(to)}`;
    case "description":
      return "Description changed";
    case "acceptance_criteria":
      return "Acceptance criteria changed";
    case "due_date":
      return to ? `Due date set to ${formatDueDate(text(to))}` : "Due date removed";
    case "assignee_ids": {
      const names = assigneeNames(idList(to), assignees);
      return names.length ? `Assigned to ${names.join(", ")}` : "Everyone was unassigned";
    }
    case "work_state":
      return `Status changed from ${workStateLabel(text(from))} to ${workStateLabel(text(to))}`;
    case "sync_state":
      return `ClickUp state: ${syncStateLabel(text(to))}`;
    case "cached_status":
      return `Status in ClickUp changed from ${shown(from)} to ${shown(to)}`;
    case "clickup_task_id":
      return to ? "Linked to its ClickUp task" : "ClickUp link removed";
    case "completed_at":
      return to ? "Marked finished" : "Reopened";
    default:
      return `${humanize(field)} changed`;
  }
}

const CLICKUP_SYNC_RESULT: Record<string, string> = { confirmed: "reached ClickUp", dead: "could not be sent to ClickUp" };

export interface HistoryEntry {
  title: string;
  actor: string;
  at: string | null;
  lines: string[];
}

/** One history event in plain words. Unknown events are still listed, by name, so nothing is hidden. */
export function describeHistoryEvent(event: TaskHistoryEvent, assignees: readonly Assignee[] = []): HistoryEntry {
  const detail = event.detail ?? {};
  const lines: string[] = [];
  switch (event.event) {
    case "task_created":
      if (text(detail.title)) lines.push(quote(detail.title));
      break;
    case "task_changed":
      for (const [field, change] of Object.entries(detail)) lines.push(changeLine(field, change, assignees));
      break;
    case "comment":
      if (text(detail.body)) lines.push(text(detail.body));
      lines.push(commentSyncLabel(detail.sync_state));
      break;
    case "execution_recorded":
      lines.push(`${receiptResultLabel(text(detail.result))}: ${text(detail.summary)}`);
      break;
    case "qa_passed":
    case "qa_failed":
      if (text(detail.notes)) lines.push(`Notes: ${text(detail.notes)}`);
      break;
    case "approval_requested":
      lines.push(`For ${actionScopeLabel(text(detail.action_scope))}: ${text(detail.target)}`);
      break;
    case "approval_given":
    case "approval_refused":
      lines.push(`For ${actionScopeLabel(text(detail.action_scope))}`);
      if (text(detail.reason)) lines.push(`Reason: ${text(detail.reason)}`);
      break;
    case "clickup_sync": {
      const result = CLICKUP_SYNC_RESULT[text(detail.state)] ?? humanize(text(detail.state));
      lines.push(`${outboxKindLabel(text(detail.kind))}: ${result}`);
      if (text(detail.last_error)) lines.push(`Error: ${text(detail.last_error)}`);
      break;
    }
  }
  return {
    title: EVENT_TITLES[event.event] ?? humanize(event.event),
    actor: historyActor(event),
    at: event.at,
    lines,
  };
}
