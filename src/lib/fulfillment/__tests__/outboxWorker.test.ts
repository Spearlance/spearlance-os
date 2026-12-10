import { describe, expect, it } from "vitest";
import {
  ClickUpError,
  NOT_CONNECTED,
  createClickUpHttp,
  parseClickUpEvent,
  processOutbox,
  taskMarker,
  verifyClickUpSignature,
  type ClaimedRow,
  type ClickUpPort,
  type Outcome,
  type OutboxStore,
  type OutboxTask,
  type SettleFields,
} from "../../../../supabase/functions/_shared/fulfillment/outboxWorker";

const FOLDER_A = "901";
const LIST_A = "111";

function task(over: Partial<OutboxTask> = {}): OutboxTask {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    client_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    module_key: "aeo",
    title: "Answer the roof cost question",
    description: null,
    acceptance_criteria: "Page gives a price range",
    risk_level: "standard",
    action_scope: null,
    sync_state: "pending",
    clickup_list_id: LIST_A,
    clickup_folder_id: FOLDER_A,
    clickup_task_id: null,
    created_at: "2026-12-10T12:00:00Z",
    ...over,
  };
}

/** In-memory stand-in for the database's claim/settle functions (same transitions). */
class FakeStore implements OutboxStore {
  rows: Array<ClaimedRow & { done: string | null; lastError?: string; max: number }> = [];
  settled: Array<{ id: string; outcome: Outcome; fields?: SettleFields }> = [];
  add(kind: ClaimedRow["kind"], t: OutboxTask, id = `o-${this.rows.length + 1}`) {
    this.rows.push({ outbox_id: id, kind, state: "pending", attempts: 0, task: t, done: null, max: 5 });
    return id;
  }
  claim(limit: number) {
    return Promise.resolve(this.rows.filter((r) => !r.done).slice(0, limit).map((r) => ({ ...r, task: { ...r.task } })));
  }
  settle(id: string, outcome: Outcome, fields?: SettleFields) {
    const r = this.rows.find((x) => x.outbox_id === id)!;
    this.settled.push({ id, outcome, fields });
    if (r.done) return Promise.resolve(r.done);
    r.lastError = fields?.error;
    if (outcome === "confirmed") {
      r.attempts += 1;
      r.done = "confirmed";
      if (r.kind === "create_task") {
        for (const other of this.rows) {
          if (other.task.id === r.task.id) {
            other.task.clickup_task_id = fields!.clickupTaskId!;
            other.task.sync_state = "confirmed";
          }
        }
      }
      return Promise.resolve("confirmed");
    }
    if (outcome === "blocked") return Promise.resolve(r.state);
    if (outcome === "dead" || r.attempts + 1 >= r.max) {
      r.attempts += 1;
      r.done = "dead";
      if (r.kind === "create_task") for (const other of this.rows) if (other.task.id === r.task.id) other.task.sync_state = "dead";
      return Promise.resolve("dead");
    }
    r.attempts += 1;
    if (outcome === "reconcile") r.state = "reconciling";
    return Promise.resolve(r.state);
  }
}

/** In-memory ClickUp with switchable failures. */
class FakeClickUp implements ClickUpPort {
  lists = new Map<string, string | null>([[LIST_A, FOLDER_A], ["222", "902"]]);
  tasks: Array<{ id: string; listId: string; name: string; markdown: string; closed: boolean }> = [];
  createCalls = 0;
  closeCalls = 0;
  failCreate: Array<{ error: ClickUpError; stillCreates: boolean }> = [];
  failGetList: ClickUpError | null = null;
  getList(listId: string) {
    if (this.failGetList) return Promise.reject(this.failGetList);
    if (!this.lists.has(listId)) return Promise.reject(new ClickUpError("not_found", "404"));
    return Promise.resolve({ id: listId, folderId: this.lists.get(listId)! });
  }
  findTaskByMarker(listId: string, marker: string) {
    const t = this.tasks.find((x) => x.listId === listId && x.markdown.includes(marker));
    return Promise.resolve(t ? { id: t.id, url: `https://app.clickup.com/t/${t.id}` } : null);
  }
  createTask(listId: string, t: { name: string; markdown: string }) {
    this.createCalls += 1;
    const failure = this.failCreate.shift();
    const make = () => {
      const id = `cu${this.tasks.length + 1}`;
      this.tasks.push({ id, listId, name: t.name, markdown: t.markdown, closed: false });
      return { id, url: `https://app.clickup.com/t/${id}` };
    };
    if (failure) {
      if (failure.stillCreates) make();
      return Promise.reject(failure.error);
    }
    return Promise.resolve(make());
  }
  closeTask(taskId: string) {
    this.closeCalls += 1;
    const t = this.tasks.find((x) => x.id === taskId);
    if (!t) return Promise.reject(new ClickUpError("not_found", "404"));
    t.closed = true;
    return Promise.resolve();
  }
}

describe("outbox worker", () => {
  it("creates the task once, in the mapped list, with the marker", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    store.add("create_task", task());
    const out = await processOutbox(store, cu);
    expect(out.results[0].outcome).toBe("confirmed");
    expect(cu.tasks).toHaveLength(1);
    expect(cu.tasks[0].listId).toBe(LIST_A);
    expect(cu.tasks[0].markdown).toContain(taskMarker(task().id));
    expect(cu.tasks[0].markdown).toContain("Page gives a price range");
    expect(store.rows[0].task.clickup_task_id).toBe("cu1");
  });

  it("replay: running again after confirmation sends nothing", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    store.add("create_task", task());
    await processOutbox(store, cu);
    await processOutbox(store, cu);
    await processOutbox(store, cu);
    expect(cu.createCalls).toBe(1);
    expect(cu.tasks).toHaveLength(1);
  });

  it("replay: a row whose task already has a ClickUp id is confirmed without a call", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    store.add("create_task", task({ clickup_task_id: "cu-existing" }));
    const out = await processOutbox(store, cu);
    expect(out.results[0].outcome).toBe("confirmed");
    expect(cu.createCalls).toBe(0);
  });

  it("timeout after ClickUp created the task: reconciles to the existing task, no duplicate", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    cu.failCreate.push({ error: new ClickUpError("timeout", "no answer"), stillCreates: true });
    store.add("create_task", task());
    const first = await processOutbox(store, cu);
    expect(first.results[0].outcome).toBe("reconcile");
    expect(first.results[0].state).toBe("reconciling");
    const second = await processOutbox(store, cu);
    expect(second.results[0].outcome).toBe("confirmed");
    expect(cu.createCalls).toBe(1);
    expect(cu.tasks).toHaveLength(1);
    expect(store.rows[0].task.clickup_task_id).toBe("cu1");
  });

  it("timeout before ClickUp created anything: the next run creates it once", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    cu.failCreate.push({ error: new ClickUpError("timeout", "no answer"), stillCreates: false });
    store.add("create_task", task());
    await processOutbox(store, cu);
    const second = await processOutbox(store, cu);
    expect(second.results[0].outcome).toBe("confirmed");
    expect(cu.tasks).toHaveLength(1);
  });

  it("server error on create is treated as unknown, not as a plain retry", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    cu.failCreate.push({ error: new ClickUpError("server", "502"), stillCreates: true });
    store.add("create_task", task());
    expect((await processOutbox(store, cu)).results[0].outcome).toBe("reconcile");
    await processOutbox(store, cu);
    expect(cu.tasks).toHaveLength(1);
  });

  it("duplicate: two outbox rows for one task still make one ClickUp task", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    const t = task();
    store.add("create_task", t, "o-a");
    await processOutbox(store, cu);
    // A second row for the same task (should never exist; the database forbids it) is a replay.
    store.add("create_task", { ...t, clickup_task_id: "cu1", sync_state: "confirmed" }, "o-b");
    await processOutbox(store, cu);
    expect(cu.tasks).toHaveLength(1);
  });

  it("wrong board: a list outside the client's folder is refused and nothing is sent", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    store.add("create_task", task({ clickup_list_id: "222" }));
    const out = await processOutbox(store, cu);
    expect(out.results[0].outcome).toBe("dead");
    expect(out.results[0].detail).toMatch(/Wrong board/);
    expect(cu.createCalls).toBe(0);
    expect(store.rows[0].task.sync_state).toBe("dead");
  });

  it("wrong board: a list that moved after mapping is refused", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    cu.lists.set(LIST_A, "999");
    store.add("create_task", task());
    expect((await processOutbox(store, cu)).results[0].outcome).toBe("dead");
    expect(cu.createCalls).toBe(0);
  });

  it("wrong board: a missing list or a task with no mapped folder is refused", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    store.add("create_task", task({ clickup_list_id: "does-not-exist" }));
    store.add("create_task", task({ id: "22222222-2222-4222-8222-222222222222", clickup_folder_id: null }));
    const out = await processOutbox(store, cu);
    expect(out.results.map((r) => r.outcome)).toEqual(["dead", "dead"]);
    expect(cu.createCalls).toBe(0);
  });

  it("rate limit: waits as long as ClickUp says and then succeeds", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    cu.failCreate.push({ error: new ClickUpError("rate_limited", "429", 42), stillCreates: false });
    store.add("create_task", task());
    await processOutbox(store, cu);
    expect(store.settled[0]).toMatchObject({ outcome: "retry", fields: { retryAfterSeconds: 42 } });
    expect((await processOutbox(store, cu)).results[0].outcome).toBe("confirmed");
    expect(cu.tasks).toHaveLength(1);
  });

  it("repeated failure ends dead after the attempt limit and never loops forever", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    cu.failGetList = new ClickUpError("server", "500");
    store.add("create_task", task());
    for (let i = 0; i < 10; i++) await processOutbox(store, cu);
    expect(store.rows[0].done).toBe("dead");
    expect(store.rows[0].attempts).toBe(5);
    expect(cu.createCalls).toBe(0);
  });

  it("not connected: nothing is sent and no attempt is used", async () => {
    const store = new FakeStore();
    store.add("create_task", task());
    const out = await processOutbox(store, null);
    expect(out.results[0]).toMatchObject({ outcome: "blocked", detail: NOT_CONNECTED });
    expect(store.rows[0].attempts).toBe(0);
    expect(store.rows[0].done).toBeNull();
  });

  it("a rejected credential blocks the row instead of burning attempts", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    cu.failGetList = new ClickUpError("auth", "401");
    store.add("create_task", task());
    expect((await processOutbox(store, cu)).results[0].outcome).toBe("blocked");
    expect(store.rows[0].attempts).toBe(0);
  });

  it("close waits for the create, then closes once", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    const t = task();
    store.add("close_task", t, "o-close");
    expect((await processOutbox(store, cu)).results[0].outcome).toBe("blocked");
    expect(cu.closeCalls).toBe(0);
    store.add("create_task", t, "o-create");
    await processOutbox(store, cu); // close still blocked (claimed before the create), create confirmed
    await processOutbox(store, cu);
    expect(cu.tasks[0].closed).toBe(true);
    await processOutbox(store, cu);
    expect(cu.closeCalls).toBe(1);
  });

  it("close of a task that never reached ClickUp is dead, not retried", async () => {
    const store = new FakeStore();
    const cu = new FakeClickUp();
    store.add("close_task", task({ sync_state: "dead" }));
    expect((await processOutbox(store, cu)).results[0].outcome).toBe("dead");
  });
});

describe("ClickUp HTTP adapter", () => {
  const res = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n: string) => headers[n] ?? null },
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });

  it("maps status codes to error kinds and never retries inside the adapter", async () => {
    let calls = 0;
    const kinds: string[] = [];
    for (const status of [401, 404, 429, 500, 400]) {
      const cu = createClickUpHttp("tok", () => {
        calls += 1;
        return Promise.resolve(res(status, {}));
      });
      await cu.getList("1").catch((e: ClickUpError) => kinds.push(e.kind));
    }
    expect(kinds).toEqual(["auth", "not_found", "rate_limited", "server", "client"]);
    expect(calls).toBe(5);
  });

  it("turns a hung request into a timeout", async () => {
    const cu = createClickUpHttp(
      "tok",
      (_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
      { timeoutMs: 20 },
    );
    await expect(cu.createTask("1", { name: "x", markdown: "y" })).rejects.toMatchObject({ kind: "timeout" });
  });

  it("reads the folder of a list and ignores the hidden placeholder folder", async () => {
    const a = createClickUpHttp("tok", () => Promise.resolve(res(200, { id: 1, folder: { id: "9", hidden: false } })));
    expect(await a.getList("1")).toEqual({ id: "1", folderId: "9" });
    const b = createClickUpHttp("tok", () => Promise.resolve(res(200, { id: 1, folder: { id: "9", hidden: true } })));
    expect((await b.getList("1")).folderId).toBeNull();
  });

  it("sends the token only in the Authorization header", async () => {
    let seen: { url: string; headers?: Record<string, string> } | null = null;
    const cu = createClickUpHttp("secret-token", (url, init) => {
      seen = { url, headers: init?.headers };
      return Promise.resolve(res(200, { id: "t1", url: "u" }));
    });
    await cu.createTask("5", { name: "n", markdown: "m" });
    expect(seen!.url).toBe("https://api.clickup.com/api/v2/list/5/task");
    expect(seen!.url).not.toContain("secret-token");
    expect(seen!.headers!.Authorization).toBe("secret-token");
  });
});

describe("ClickUp webhook", () => {
  const body = JSON.stringify({ webhook_id: "wh1", event: "taskStatusUpdated", task_id: "86abc", history_items: [{ id: "h1" }] });
  // HMAC-SHA256("s3cret", body), computed below with the same primitive to avoid a hard-coded digest.
  async function sign(secret: string, text: string) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text))), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  it("accepts a correctly signed body and nothing else", async () => {
    const good = await sign("s3cret", body);
    expect(await verifyClickUpSignature("s3cret", body, good)).toBe(true);
    expect(await verifyClickUpSignature("s3cret", body, good.toUpperCase())).toBe(true);
    expect(await verifyClickUpSignature("s3cret", body + " ", good)).toBe(false);
    expect(await verifyClickUpSignature("other", body, good)).toBe(false);
    expect(await verifyClickUpSignature("s3cret", body, null)).toBe(false);
    expect(await verifyClickUpSignature("s3cret", body, "")).toBe(false);
    expect(await verifyClickUpSignature("", body, good)).toBe(false);
    expect(await verifyClickUpSignature("s3cret", body, good.slice(0, -1) + (good.endsWith("0") ? "1" : "0"))).toBe(false);
  });

  it("builds the replay key from the webhook and history ids", () => {
    expect(parseClickUpEvent(body)).toEqual({ eventKey: "wh1:h1", webhookId: "wh1", event: "taskStatusUpdated", taskId: "86abc" });
  });

  it("rejects bodies it cannot key", () => {
    expect(parseClickUpEvent("not json")).toBeNull();
    expect(parseClickUpEvent(JSON.stringify({ event: "x", history_items: [{ id: "1" }] }))).toBeNull();
    expect(parseClickUpEvent(JSON.stringify({ webhook_id: "w", event: "x", history_items: [] }))).toBeNull();
  });
});
