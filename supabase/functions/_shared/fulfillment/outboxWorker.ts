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
}

export interface ClaimedRow {
  outbox_id: string;
  kind: "create_task" | "close_task";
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

export type ClickUpErrorKind = "timeout" | "rate_limited" | "server" | "auth" | "not_found" | "client";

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
  findTaskByMarker(listId: string, marker: string, createdAfterMs: number): Promise<{ id: string; url: string } | null>;
  createTask(listId: string, task: { name: string; markdown: string }): Promise<{ id: string; url: string }>;
  closeTask(taskId: string, listId: string): Promise<void>;
}

export interface RowResult {
  outbox_id: string;
  kind: string;
  outcome: Outcome;
  state: string;
  detail?: string;
}

export const NOT_CONNECTED = "ClickUp is not connected in this environment. Nothing was sent.";

export function taskMarker(taskId: string): string {
  return `[SpearlanceOS task ${taskId}]`;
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
    return beforeSend(e);
  }
  try {
    const created = await clickup.createTask(task.clickup_list_id, { name: task.title, markdown: taskMarkdown(task) });
    return ["confirmed", { clickupTaskId: created.id, clickupTaskUrl: created.url }];
  } catch (e) {
    if (e instanceof ClickUpError) {
      if (e.kind === "rate_limited") return ["retry", { error: describe(e), retryAfterSeconds: e.retryAfterSeconds }];
      if (e.kind === "auth") return ["blocked", { error: `ClickUp refused the credential. Nothing was sent. (${describe(e)})` }];
      if (e.kind === "client" || e.kind === "not_found") return ["dead", { error: describe(e) }];
    }
    // Timeout, server error or anything unknown: the task may exist. Reconcile first.
    return ["reconcile", { error: `Result unknown: ${describe(e)}` }];
  }
}

function beforeSend(e: unknown): [Outcome, SettleFields] {
  if (e instanceof ClickUpError) {
    if (e.kind === "auth") return ["blocked", { error: `ClickUp refused the credential. Nothing was sent. (${describe(e)})` }];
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
    if (status === 401 || status === 403) throw new ClickUpError("auth", `ClickUp answered ${status}.`);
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
    async findTaskByMarker(listId, marker, createdAfterMs) {
      for (let page = 0; page < 5; page++) {
        const out = await request(
          "GET",
          `/list/${encodeURIComponent(listId)}/task?include_closed=true&subtasks=false&include_markdown_description=true&date_created_gt=${Math.floor(createdAfterMs)}&page=${page}`,
        );
        const tasks = (out.tasks as Array<Record<string, unknown>> | undefined) ?? [];
        for (const t of tasks) {
          const body = `${t.markdown_description ?? ""}\n${t.description ?? ""}\n${t.text_content ?? ""}`;
          if (body.includes(marker)) return { id: String(t.id), url: String(t.url ?? "") };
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
