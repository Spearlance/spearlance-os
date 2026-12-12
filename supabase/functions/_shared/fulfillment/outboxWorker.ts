// Outbox worker logic for Fulfillment (Phase 3).
//
// Pure TypeScript with no runtime-specific imports, so the same file runs in
// the Edge Function and in the unit tests. Everything it touches is passed in:
//   * a store (claim and settle outbox rows; the database owns every state change)
//   * a ClickUp port (or null when ClickUp is not connected)
//
// Rules:
//   * A task is created in ClickUp at most once. Every created task carries a
//     marker; after any uncertain result (timeout, server error) the worker
//     looks for the marker before it ever sends again.
//   * The list must sit in the client's mapped folder. If it does not, the row
//     is dead: nothing is written to the wrong board.
//   * Nothing is sent when ClickUp is not connected; rows wait, no attempt used.
//   * Edits, assignments and comments wait until the task exists in ClickUp.
//     A comment carries a marker too, so an uncertain send is never repeated
//     blindly.
//   * Reading back from ClickUp only stores status, assignees, due date and
//     comments. It never changes the work state.

export type Outcome = "confirmed" | "retry" | "reconcile" | "dead" | "blocked";

export interface OutboxTask {
  id: string;
  client_id: string;
  module_key: string;
  title: string;
  description: string | null;
  acceptance_criteria: string;
  risk_level: string;
  action_scope: string | null;
  sync_state: string;
  clickup_list_id: string;
  clickup_folder_id: string | null;
  clickup_task_id: string | null;
  created_at: string;
  due_date?: string | null;
  assignee_ids?: string[];
  /** Set by the claim for add_comment rows. */
  comment?: { id: string; body: string; author_label: string | null; author_kind: string; clickup_comment_id: string | null } | null;
  outbox_created_at?: string;
}

export type OutboxKind = "create_task" | "close_task" | "update_task" | "set_assignees" | "add_comment";

export interface ClaimedRow {
  outbox_id: string;
  kind: OutboxKind;
  state: "pending" | "reconciling";
  attempts: number;
  task: OutboxTask;
}

export interface SettleFields {
  clickupTaskId?: string;
  clickupTaskUrl?: string;
  error?: string;
  retryAfterSeconds?: number;
}

export interface OutboxStore {
  claim(limit: number): Promise<ClaimedRow[]>;
  settle(outboxId: string, outcome: Outcome, fields?: SettleFields): Promise<string>;
}

// "unreachable": the token is valid but ClickUp says it cannot see this list or
// task (401 "Team not authorized"). ClickUp answers this, not 404, for an ID
// that does not exist or belongs to another workspace.
export type ClickUpErrorKind = "timeout" | "rate_limited" | "server" | "auth" | "unreachable" | "not_found" | "client";

export class ClickUpError extends Error {
  kind: ClickUpErrorKind;
  retryAfterSeconds?: number;
  constructor(kind: ClickUpErrorKind, message: string, retryAfterSeconds?: number) {
    super(message);
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface ClickUpPort {
  getList(listId: string): Promise<{ id: string; folderId: string | null }>;
  /** True when the token can read the folder. False only when ClickUp says it cannot see it. */
  folderReachable(folderId: string): Promise<boolean>;
  findTaskByMarker(listId: string, marker: string, createdAfterMs: number): Promise<{ id: string; url: string } | null>;
  createTask(listId: string, task: { name: string; markdown: string }): Promise<{ id: string; url: string }>;
  closeTask(taskId: string, listId: string): Promise<void>;
  updateTask(taskId: string, fields: { name: string; markdown: string; dueDateMs: number | null }): Promise<void>;
  /** Makes the task's assignees exactly this set. */
  setAssignees(taskId: string, assigneeIds: string[]): Promise<void>;
  addComment(taskId: string, text: string): Promise<{ id: string }>;
  findCommentByMarker(taskId: string, marker: string): Promise<{ id: string } | null>;
  readTask(taskId: string): Promise<ClickUpTaskState>;
}

export interface ClickUpTaskState {
  id: string;
  status: string;
  statusType: string;
  assigneeIds: string[];
  dueDate: string | null;
  comments: Array<{ id: string; text: string; author: string | null; at: string | null }>;
}

export interface RowResult {
  outbox_id: string;
  kind: string;
  outcome: Outcome;
  state: string;
  detail?: string;
}

export const NOT_CONNECTED = "ClickUp is not connected in this environment. Nothing was sent.";

/** ClickUp can hand markdown back with brackets escaped ("\\[...\\]"). Markers are matched without the backslashes. */
export function unescaped(text: string): string {
  return text.replace(/\\/g, "");
}

export function taskMarker(taskId: string): string {
  return `[SpearlanceOS task ${taskId}]`;
}

export function commentMarker(commentId: string): string {
  return `[SpearlanceOS comment ${commentId}]`;
}

export function commentText(comment: { id: string; body: string; author_label: string | null }): string {
  const who = comment.author_label ? `${comment.author_label} (via SpearlanceOS)` : "Via SpearlanceOS";
  return `${who}:\n${comment.body}\n\n${commentMarker(comment.id)}`;
}

/** A date-only due date is sent as noon UTC so it shows as the same day in US time zones. */
export function dueDateMs(date: string | null | undefined): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T12:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function taskMarkdown(task: OutboxTask): string {
  const parts = [
    task.description?.trim() || null,
    `**Acceptance criteria**\n${task.acceptance_criteria}`,
    task.risk_level === "high" ? `**High risk (${task.action_scope}).** Needs a person's approval in SpearlanceOS before the action is taken.` : null,
    `Created by SpearlanceOS Fulfillment. Do not edit this line: ${taskMarker(task.id)}`,
  ];
  return parts.filter(Boolean).join("\n\n");
}

function describe(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  return text.slice(0, 500);
}

async function createTask(row: ClaimedRow, clickup: ClickUpPort): Promise<[Outcome, SettleFields]> {
  const task = row.task;
  if (task.clickup_task_id) {
    // Replay of a row whose task already exists.
    return ["confirmed", { clickupTaskId: task.clickup_task_id }];
  }
  const marker = taskMarker(task.id);
  const since = new Date(task.created_at).getTime() - 60_000;
  try {
    // Wrong-board guard: the list must still be inside the client's folder.
    const list = await clickup.getList(task.clickup_list_id);
    if (!task.clickup_folder_id || list.folderId !== task.clickup_folder_id) {
      return ["dead", { error: `Wrong board: list ${task.clickup_list_id} is not in this client's ClickUp folder. Nothing was sent.` }];
    }
    // Any earlier attempt may have created the task. Look before sending again.
    if (row.attempts > 0 || row.state === "reconciling") {
      const existing = await clickup.findTaskByMarker(task.clickup_list_id, marker, since);
      if (existing) return ["confirmed", { clickupTaskId: existing.id, clickupTaskUrl: existing.url }];
    }
  } catch (e) {
    // Nothing has been sent yet in this attempt.
    if (e instanceof ClickUpError && e.kind === "unreachable" && task.clickup_folder_id) {
      // The token works but cannot see the list. If it can still see the
      // client's folder, the list mapping is wrong and waiting will not help.
      try {
        if (await clickup.folderReachable(task.clickup_folder_id)) {
          return ["dead", { error: `Wrong board: ClickUp list ${task.clickup_list_id} does not exist or is outside this client's ClickUp folder. Nothing was sent.` }];
        }
      } catch (inner) {
        return beforeSend(inner);
      }
    }
    return beforeSend(e);
  }
  try {
    const created = await clickup.createTask(task.clickup_list_id, { name: task.title, markdown: taskMarkdown(task) });
    return ["confirmed", { clickupTaskId: created.id, clickupTaskUrl: created.url }];
  } catch (e) {
    if (e instanceof ClickUpError) {
      if (e.kind === "rate_limited") return ["retry", { error: describe(e), retryAfterSeconds: e.retryAfterSeconds }];
      if (e.kind === "auth") return ["blocked", { error: `ClickUp refused the credential. Nothing was sent. (${describe(e)})` }];
      if (e.kind === "unreachable") return ["blocked", { error: UNREACHABLE }];
      if (e.kind === "client" || e.kind === "not_found") return ["dead", { error: describe(e) }];
    }
    // Timeout, server error or anything unknown: the task may exist. Reconcile first.
    return ["reconcile", { error: `Result unknown: ${describe(e)}` }];
  }
}

const UNREACHABLE =
  "The ClickUp token cannot reach this client's list or task: it was deleted or moved, or the token lost access to the workspace. Nothing was sent.";

function beforeSend(e: unknown): [Outcome, SettleFields] {
  if (e instanceof ClickUpError) {
    if (e.kind === "auth") return ["blocked", { error: `ClickUp refused the credential. Nothing was sent. (${describe(e)})` }];
    if (e.kind === "unreachable") return ["blocked", { error: UNREACHABLE }];
    if (e.kind === "not_found") return ["dead", { error: `Wrong board: the mapped ClickUp list was not found. Nothing was sent.` }];
    if (e.kind === "client") return ["dead", { error: describe(e) }];
    if (e.kind === "rate_limited") return ["retry", { error: describe(e), retryAfterSeconds: e.retryAfterSeconds }];
  }
  return ["retry", { error: describe(e) }];
}

async function closeTask(row: ClaimedRow, clickup: ClickUpPort): Promise<[Outcome, SettleFields]> {
  const task = row.task;
  if (!task.clickup_task_id) {
    if (task.sync_state === "dead") return ["dead", { error: "The task never reached ClickUp, so there is nothing to close." }];
    return ["blocked", { error: "Waiting for the task to be created in ClickUp first.", retryAfterSeconds: 60 }];
  }
  try {
    // Setting a closed status is safe to repeat.
    await clickup.closeTask(task.clickup_task_id, task.clickup_list_id);
    return ["confirmed", {}];
  } catch (e) {
    return beforeSend(e);
  }
}

const WAIT_FOR_CREATE: [Outcome, SettleFields] = ["blocked", { error: "Waiting for the task to be created in ClickUp first.", retryAfterSeconds: 60 }];

function notCreated(task: OutboxTask): [Outcome, SettleFields] | null {
  if (task.clickup_task_id) return null;
  if (task.sync_state === "dead") return ["dead", { error: "The task never reached ClickUp, so there is nothing to change." }];
  return WAIT_FOR_CREATE;
}

async function updateTask(row: ClaimedRow, clickup: ClickUpPort): Promise<[Outcome, SettleFields]> {
  const task = row.task;
  const wait = notCreated(task);
  if (wait) return wait;
  try {
    // Sends the task as it stands now. Safe to repeat.
    await clickup.updateTask(task.clickup_task_id!, { name: task.title, markdown: taskMarkdown(task), dueDateMs: dueDateMs(task.due_date) });
    return ["confirmed", {}];
  } catch (e) {
    return beforeSend(e);
  }
}

async function setAssignees(row: ClaimedRow, clickup: ClickUpPort): Promise<[Outcome, SettleFields]> {
  const task = row.task;
  const wait = notCreated(task);
  if (wait) return wait;
  try {
    // Sets the exact list. Safe to repeat.
    await clickup.setAssignees(task.clickup_task_id!, task.assignee_ids ?? []);
    return ["confirmed", {}];
  } catch (e) {
    return beforeSend(e);
  }
}

async function addComment(row: ClaimedRow, clickup: ClickUpPort): Promise<[Outcome, SettleFields]> {
  const task = row.task;
  const comment = task.comment;
  if (!comment) return ["dead", { error: "The comment for this row no longer exists." }];
  if (comment.clickup_comment_id) return ["confirmed", { clickupTaskId: comment.clickup_comment_id }];
  const wait = notCreated(task);
  if (wait) return wait;
  const marker = commentMarker(comment.id);
  try {
    // Any earlier attempt may have posted it. Look before sending again.
    if (row.attempts > 0 || row.state === "reconciling") {
      const existing = await clickup.findCommentByMarker(task.clickup_task_id!, marker);
      if (existing) return ["confirmed", { clickupTaskId: existing.id }];
    }
  } catch (e) {
    return beforeSend(e);
  }
  try {
    const posted = await clickup.addComment(task.clickup_task_id!, commentText(comment));
    return ["confirmed", { clickupTaskId: posted.id }];
  } catch (e) {
    if (e instanceof ClickUpError) {
      if (e.kind === "rate_limited") return ["retry", { error: describe(e), retryAfterSeconds: e.retryAfterSeconds }];
      if (e.kind === "auth") return ["blocked", { error: `ClickUp refused the credential. Nothing was sent. (${describe(e)})` }];
      if (e.kind === "unreachable") return ["blocked", { error: UNREACHABLE }];
      if (e.kind === "client" || e.kind === "not_found") return ["dead", { error: describe(e) }];
    }
    return ["reconcile", { error: `Result unknown: ${describe(e)}` }];
  }
}

// ---------------------------------------------------------------------------
// Read back from ClickUp
// ---------------------------------------------------------------------------
export interface ReadbackStore {
  due(limit: number, taskRefId?: string): Promise<Array<{ task_ref_id: string; clickup_task_id: string }>>;
  save(taskRefId: string, state: ClickUpTaskState): Promise<{ new_comments: number }>;
}

export interface ReadbackResult {
  task_ref_id: string;
  ok: boolean;
  status?: string;
  new_comments?: number;
  detail?: string;
}

/** Our own comments come back from ClickUp too; they are already stored, so they are left out. */
export function foreignComments(state: ClickUpTaskState): ClickUpTaskState["comments"] {
  return state.comments.filter((c) => !/\[SpearlanceOS comment [0-9a-f-]{36}\]/.test(unescaped(c.text)));
}

export async function readBackTasks(
  store: ReadbackStore,
  clickup: ClickUpPort | null,
  options: { limit?: number; taskRefId?: string } = {},
): Promise<{ checked: number; results: ReadbackResult[] }> {
  if (!clickup) return { checked: 0, results: [] };
  const rows = await store.due(options.limit ?? 10, options.taskRefId);
  const results: ReadbackResult[] = [];
  for (const row of rows) {
    try {
      const state = await clickup.readTask(row.clickup_task_id);
      const saved = await store.save(row.task_ref_id, { ...state, comments: foreignComments(state) });
      results.push({ task_ref_id: row.task_ref_id, ok: true, status: state.status, new_comments: saved.new_comments });
    } catch (e) {
      results.push({ task_ref_id: row.task_ref_id, ok: false, detail: describe(e) });
      // Stop on a rate limit or a refused credential; the rest would fail the same way.
      if (e instanceof ClickUpError && (e.kind === "rate_limited" || e.kind === "auth")) break;
    }
  }
  return { checked: results.length, results };
}

export async function processOutbox(
  store: OutboxStore,
  clickup: ClickUpPort | null,
  options: { limit?: number } = {},
): Promise<{ claimed: number; results: RowResult[] }> {
  const rows = await store.claim(options.limit ?? 10);
  const results: RowResult[] = [];
  // One at a time: ClickUp rate limits are per token.
  for (const row of rows) {
    let outcome: Outcome;
    let fields: SettleFields;
    if (!clickup) {
      [outcome, fields] = ["blocked", { error: NOT_CONNECTED }];
    } else if (row.kind === "create_task") {
      [outcome, fields] = await createTask(row, clickup);
    } else if (row.kind === "close_task") {
      [outcome, fields] = await closeTask(row, clickup);
    } else if (row.kind === "update_task") {
      [outcome, fields] = await updateTask(row, clickup);
    } else if (row.kind === "set_assignees") {
      [outcome, fields] = await setAssignees(row, clickup);
    } else if (row.kind === "add_comment") {
      [outcome, fields] = await addComment(row, clickup);
    } else {
      [outcome, fields] = ["dead", { error: `Unknown outbox kind.` }];
    }
    const state = await store.settle(row.outbox_id, outcome, fields);
    results.push({ outbox_id: row.outbox_id, kind: row.kind, outcome, state, detail: fields.error });
  }
  return { claimed: rows.length, results };
}

// ---------------------------------------------------------------------------
// ClickUp over HTTP (API v2). `fetchFn` is injected so tests never call out.
// ---------------------------------------------------------------------------
type FetchFn = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export function createClickUpHttp(token: string, fetchFn: FetchFn, options: { timeoutMs?: number; baseUrl?: string } = {}): ClickUpPort & {
  getTask(taskId: string): Promise<{ id: string; status: string; statusType: string }>;
} {
  const base = options.baseUrl ?? "https://api.clickup.com/api/v2";
  const timeoutMs = options.timeoutMs ?? 15_000;

  async function request(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchFn(`${base}${path}`, {
        method,
        headers: { Authorization: token, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      throw new ClickUpError("timeout", `No answer from ClickUp (${e instanceof Error ? e.name : "error"}).`);
    } finally {
      clearTimeout(timer);
    }
    if (res.ok) return (await res.json()) as Record<string, unknown>;
    const status = res.status;
    if (status === 429) {
      const reset = Number(res.headers.get("X-RateLimit-Reset"));
      const wait = Number.isFinite(reset) && reset > 0 ? Math.max(1, Math.ceil(reset - Date.now() / 1000)) : 60;
      throw new ClickUpError("rate_limited", "ClickUp rate limit reached.", Math.min(wait, 3600));
    }
    if (status === 401 || status === 403) {
      const detail = (await res.json().catch(() => null)) as { ECODE?: unknown } | null;
      if (detail?.ECODE === "OAUTH_027") throw new ClickUpError("unreachable", `ClickUp answered ${status} (not authorized for this item).`);
      throw new ClickUpError("auth", `ClickUp answered ${status}.`);
    }
    if (status === 404) throw new ClickUpError("not_found", "ClickUp answered 404.");
    if (status >= 500) throw new ClickUpError("server", `ClickUp answered ${status}.`);
    throw new ClickUpError("client", `ClickUp answered ${status}.`);
  }

  return {
    async getList(listId) {
      const list = await request("GET", `/list/${encodeURIComponent(listId)}`);
      const folder = list.folder as { id?: string; hidden?: boolean } | undefined;
      return { id: String(list.id), folderId: folder?.id && !folder.hidden ? String(folder.id) : null };
    },
    async folderReachable(folderId) {
      try {
        await request("GET", `/folder/${encodeURIComponent(folderId)}`);
        return true;
      } catch (e) {
        if (e instanceof ClickUpError && (e.kind === "unreachable" || e.kind === "not_found")) return false;
        throw e;
      }
    },
    async findTaskByMarker(listId, marker, createdAfterMs) {
      for (let page = 0; page < 5; page++) {
        const out = await request(
          "GET",
          `/list/${encodeURIComponent(listId)}/task?include_closed=true&subtasks=false&include_markdown_description=true&date_created_gt=${Math.floor(createdAfterMs)}&page=${page}`,
        );
        const tasks = (out.tasks as Array<Record<string, unknown>> | undefined) ?? [];
        for (const t of tasks) {
          const body = `${t.markdown_description ?? ""}\n${t.description ?? ""}\n${t.text_content ?? ""}`;
          if (unescaped(body).includes(marker)) return { id: String(t.id), url: String(t.url ?? "") };
        }
        if (tasks.length === 0 || out.last_page === true) break;
      }
      return null;
    },
    async createTask(listId, task) {
      const out = await request("POST", `/list/${encodeURIComponent(listId)}/task`, { name: task.name, markdown_content: task.markdown });
      return { id: String(out.id), url: String(out.url ?? "") };
    },
    async closeTask(taskId, listId) {
      const list = await request("GET", `/list/${encodeURIComponent(listId)}`);
      const statuses = (list.statuses as Array<{ status: string; type: string }> | undefined) ?? [];
      const closed = statuses.find((s) => s.type === "closed") ?? statuses.find((s) => s.type === "done");
      if (!closed) throw new ClickUpError("client", "The ClickUp list has no closed status.");
      await request("PUT", `/task/${encodeURIComponent(taskId)}`, { status: closed.status });
    },
    async updateTask(taskId, fields) {
      await request("PUT", `/task/${encodeURIComponent(taskId)}`, {
        name: fields.name,
        markdown_content: fields.markdown,
        due_date: fields.dueDateMs,
        due_date_time: false,
      });
    },
    async setAssignees(taskId, assigneeIds) {
      const t = await request("GET", `/task/${encodeURIComponent(taskId)}`);
      const current = ((t.assignees as Array<{ id?: unknown }> | undefined) ?? []).map((a) => String(a.id));
      const add = assigneeIds.filter((id) => !current.includes(id)).map(Number);
      const rem = current.filter((id) => !assigneeIds.includes(id)).map(Number);
      if (add.length === 0 && rem.length === 0) return;
      await request("PUT", `/task/${encodeURIComponent(taskId)}`, { assignees: { add, rem } });
    },
    async addComment(taskId, text) {
      const out = await request("POST", `/task/${encodeURIComponent(taskId)}/comment`, { comment_text: text, notify_all: false });
      return { id: String(out.id) };
    },
    async findCommentByMarker(taskId, marker) {
      const out = await request("GET", `/task/${encodeURIComponent(taskId)}/comment`);
      const comments = (out.comments as Array<Record<string, unknown>> | undefined) ?? [];
      const hit = comments.find((c) => unescaped(String(c.comment_text ?? "")).includes(marker));
      return hit ? { id: String(hit.id) } : null;
    },
    async readTask(taskId) {
      const t = await request("GET", `/task/${encodeURIComponent(taskId)}`);
      const s = (t.status as { status?: string; type?: string } | undefined) ?? {};
      const due = t.due_date != null && Number.isFinite(Number(t.due_date)) ? new Date(Number(t.due_date)).toISOString().slice(0, 10) : null;
      const out = await request("GET", `/task/${encodeURIComponent(taskId)}/comment`);
      const comments = ((out.comments as Array<Record<string, unknown>> | undefined) ?? []).map((c) => {
        const user = c.user as { username?: string } | undefined;
        const at = c.date != null && Number.isFinite(Number(c.date)) ? new Date(Number(c.date)).toISOString() : null;
        return { id: String(c.id), text: String(c.comment_text ?? ""), author: user?.username ? String(user.username) : null, at };
      });
      return {
        id: String(t.id),
        status: String(s.status ?? ""),
        statusType: String(s.type ?? ""),
        assigneeIds: ((t.assignees as Array<{ id?: unknown }> | undefined) ?? []).map((a) => String(a.id)),
        dueDate: due,
        comments,
      };
    },
    async getTask(taskId) {
      const t = await request("GET", `/task/${encodeURIComponent(taskId)}`);
      const s = (t.status as { status?: string; type?: string } | undefined) ?? {};
      return { id: String(t.id), status: String(s.status ?? ""), statusType: String(s.type ?? "") };
    },
  };
}

// ---------------------------------------------------------------------------
// Webhook signature: ClickUp sends X-Signature = hex(HMAC-SHA256(secret, body)).
// ---------------------------------------------------------------------------
export async function verifyClickUpSignature(secret: string, rawBody: string, signature: string | null): Promise<boolean> {
  if (!secret || !signature) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(rawBody)));
  const expected = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  const given = signature.trim().toLowerCase();
  if (given.length !== expected.length) return false;
  // Constant-time comparison.
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/** The part of a webhook delivery we use. Never trusts the event's own status text. */
export function parseClickUpEvent(rawBody: string): { eventKey: string; webhookId: string; event: string; taskId: string | null } | null {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const webhookId = typeof body.webhook_id === "string" ? body.webhook_id : null;
  const event = typeof body.event === "string" ? body.event : null;
  if (!webhookId || !event) return null;
  const items = Array.isArray(body.history_items) ? (body.history_items as Array<{ id?: unknown }>) : [];
  const historyId = items.length && items[0]?.id != null ? String(items[0].id) : null;
  if (!historyId) return null;
  const taskId = typeof body.task_id === "string" ? body.task_id : null;
  return { eventKey: `${webhookId}:${historyId}`.slice(0, 200), webhookId, event: event.slice(0, 80), taskId };
}
