import type { Tables } from "@/integrations/supabase/types";

/**
 * Plain-language labels and small pure rules for the Work panel.
 * Nothing here reads or writes data.
 */

export type TaskRow = Tables<"fulfillment_task_refs">;
export type OutboxRow = Tables<"fulfillment_outbox">;
export type ReceiptRow = Tables<"execution_receipts">;
export type QaRequestRow = Tables<"fulfillment_qa_requests">;
export type ApprovalRow = Tables<"approval_records">;

export interface TaskDetailData {
  receipts: ReceiptRow[];
  qaRequests: QaRequestRow[];
  approvals: ApprovalRow[];
  outbox: OutboxRow[];
}

export const WORK_STATES = ["open", "in_qa", "qa_failed", "awaiting_approval", "complete", "cancelled"] as const;
export type WorkState = (typeof WORK_STATES)[number];

export const WORK_STATE_LABELS: Record<WorkState, string> = {
  open: "Open",
  in_qa: "Being checked",
  qa_failed: "Sent back",
  awaiting_approval: "Needs your approval",
  complete: "Complete",
  cancelled: "Cancelled",
};

export const SYNC_STATES = ["pending", "confirmed", "dead"] as const;
export type SyncState = (typeof SYNC_STATES)[number];

export const SYNC_STATE_LABELS: Record<SyncState, string> = {
  pending: "Waiting to be sent to ClickUp",
  confirmed: "In ClickUp",
  dead: "Could not be sent to ClickUp",
};

export const ACTION_SCOPES = ["publish", "spend", "dns", "public_reply"] as const;
export type ActionScope = (typeof ACTION_SCOPES)[number];

export const ACTION_SCOPE_LABELS: Record<ActionScope, string> = {
  publish: "publishing",
  spend: "spending",
  dns: "DNS change",
  public_reply: "public reply",
};

const has = <K extends string>(labels: Record<K, string>, value: unknown): value is K =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(labels, value);

/** "in_review" -> "In review". Used only for values this screen has no label for. */
export function humanize(value: string): string {
  const words = value.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Not recorded";
}

const labelFrom = <K extends string>(labels: Record<K, string>, value: string | null | undefined): string =>
  has(labels, value) ? labels[value] : value ? humanize(value) : "Not recorded";

export const workStateLabel = (value: string | null | undefined) => labelFrom(WORK_STATE_LABELS, value);
export const syncStateLabel = (value: string | null | undefined) => labelFrom(SYNC_STATE_LABELS, value);
export const actionScopeLabel = (value: string | null | undefined) => labelFrom(ACTION_SCOPE_LABELS, value);

/** The high-risk badge text, or null when the task is not high risk. */
export function highRiskLabel(task: Pick<TaskRow, "risk_level" | "action_scope">): string | null {
  if (task.risk_level !== "high") return null;
  return task.action_scope ? `High risk: ${actionScopeLabel(task.action_scope)}` : "High risk";
}

/** Only a well-formed https ClickUp address is ever rendered as a link. */
export function clickUpTaskLink(task: Pick<TaskRow, "sync_state" | "clickup_task_url">): string | null {
  if (task.sync_state !== "confirmed" || !task.clickup_task_url) return null;
  try {
    const url = new URL(task.clickup_task_url);
    return url.protocol === "https:" && url.hostname === "app.clickup.com" ? url.toString() : null;
  } catch {
    return null;
  }
}

export const ACTOR_KIND_LABELS = { admin: "Admin", fmm: "Account manager", agent: "AI agent" } as const;
export const actorKindLabel = (value: string | null | undefined) => labelFrom(ACTOR_KIND_LABELS, value);

export const RECEIPT_RESULT_LABELS = { succeeded: "Succeeded", partial: "Partly done", failed: "Failed" } as const;
export const receiptResultLabel = (value: string | null | undefined) => labelFrom(RECEIPT_RESULT_LABELS, value);

export const QA_STATE_LABELS = { pending: "Waiting for a check", passed: "Passed", failed: "Sent back" } as const;
export const qaStateLabel = (value: string | null | undefined) => labelFrom(QA_STATE_LABELS, value);

export const OUTBOX_KIND_LABELS = {
  create_task: "Create the ClickUp task",
  close_task: "Close the ClickUp task",
  update_task: "Send the task edits to ClickUp",
  set_assignees: "Send the assignees to ClickUp",
  add_comment: "Send a comment to ClickUp",
} as const;
export const outboxKindLabel = (value: string | null | undefined) => labelFrom(OUTBOX_KIND_LABELS, value);

export const OUTBOX_STATE_LABELS = {
  pending: "Waiting to send",
  sent: "Sent, waiting for confirmation",
  confirmed: "Confirmed",
  reconciling: "Checking with ClickUp",
  dead: "Gave up",
} as const;
export const outboxStateLabel = (value: string | null | undefined) => labelFrom(OUTBOX_STATE_LABELS, value);

/** An approval is expired once its expiry time has been reached. An unreadable expiry counts as expired. */
export function isApprovalExpired(approval: Pick<ApprovalRow, "expires_at">, now: Date | number = Date.now()): boolean {
  const expires = new Date(approval.expires_at).getTime();
  const at = typeof now === "number" ? now : now.getTime();
  return Number.isNaN(expires) || expires <= at;
}

export type ApprovalStatus = "pending" | "expired" | "approved" | "rejected";

/** A pending request past its expiry is "expired": it can no longer be decided. */
export function approvalStatus(
  approval: Pick<ApprovalRow, "state" | "expires_at">,
  now: Date | number = Date.now(),
): ApprovalStatus | null {
  if (approval.state === "approved" || approval.state === "rejected") return approval.state;
  if (approval.state !== "pending") return null;
  return isApprovalExpired(approval, now) ? "expired" : "pending";
}

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: "Waiting for a decision",
  expired: "Expired",
  approved: "Approved",
  rejected: "Rejected",
};

export function approvalStatusLabel(approval: Pick<ApprovalRow, "state" | "expires_at">, now?: Date | number): string {
  const status = approvalStatus(approval, now);
  return status ? APPROVAL_STATUS_LABELS[status] : humanize(approval.state);
}

/** Approve and Reject are offered only while the request is pending and not expired. */
export const canDecideApproval = (approval: Pick<ApprovalRow, "state" | "expires_at">, now?: Date | number) =>
  approvalStatus(approval, now) === "pending";

export const canDecideQa = (qa: Pick<QaRequestRow, "state">) => qa.state === "pending";

/** The last error of the ClickUp send that gave up, for a task that could not be sent. */
export function deadSyncError(outbox: Pick<OutboxRow, "state" | "last_error" | "updated_at">[]): string | null {
  const dead = outbox
    .filter((row) => row.state === "dead" && row.last_error)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return dead[0]?.last_error ?? null;
}

export interface FulfillmentError {
  /** The code between the bars, e.g. "CONFLICT". Null when the message is not in the FF shape. */
  code: string | null;
  message: string;
}

export const GENERIC_ERROR = "Something went wrong. Nothing was changed. Try again.";

const FF_ERROR = /^FF\|([A-Za-z0-9_]+)\|([\s\S]*)$/;

function rawMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

/**
 * Database functions refuse with "FF|CODE|human message". This returns the
 * code and only the human part; anything else is passed through unchanged.
 */
export function parseFulfillmentError(error: unknown): FulfillmentError {
  const raw = rawMessage(error).trim();
  const match = FF_ERROR.exec(raw);
  if (match) return { code: match[1], message: match[2].trim() || GENERIC_ERROR };
  return { code: null, message: raw || GENERIC_ERROR };
}

export const fulfillmentErrorMessage = (error: unknown): string => parseFulfillmentError(error).message;

/** One QA check in words. Checks are free-form JSON; a recognised shape reads "Name: Passed". */
export function describeCheck(check: unknown): string {
  if (typeof check === "string") return check;
  if (check && typeof check === "object" && !Array.isArray(check)) {
    const record = check as Record<string, unknown>;
    const name = [record.name, record.label, record.check, record.title].find((v) => typeof v === "string" && v.trim());
    const passed = [record.passed, record.pass, record.ok].find((v) => typeof v === "boolean");
    const note = [record.notes, record.note, record.detail].find((v) => typeof v === "string" && v.trim());
    if (typeof name === "string") {
      const verdict = typeof passed === "boolean" ? `: ${passed ? "Passed" : "Failed"}` : "";
      return `${name}${verdict}${typeof note === "string" ? ` (${note})` : ""}`;
    }
  }
  return JSON.stringify(check) ?? "";
}

export const checksList = (checks: unknown): string[] => (Array.isArray(checks) ? checks.map(describeCheck) : []);

/** Date and time in the reader's own time zone. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
