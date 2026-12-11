import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatState,
  addOutgoing,
  applyLine,
  emptyChat,
  isWorking,
  markAccepted,
  shouldFollow,
} from "../conversation";

// Line shapes copied from a real stream of the hosted agent (stream version 27).
const fold = (lines: unknown[], from: ChatState = emptyChat()) => lines.reduce<ChatState>(applyLine, from);

const started = [
  { at: "t", facts: [{ type: "session.started", data: {} }, { type: "delivery.admitted", data: { deliveryId: "d1" } }] },
  {
    at: "t",
    facts: [
      { type: "turn.started", scope: { turnId: "turn_0" }, data: { turnId: "turn_0", follows: null } },
      { type: "delivery.consumed", scope: { turnId: "turn_0" }, data: { deliveryId: "d1", turnId: "turn_0", parts: [{ kind: "text", text: "List clients" }] } },
    ],
  },
];
const toolCall = [
  { progress: { type: "call.input", data: { callId: "c1", delta: "{}", kind: "tool", name: "fulfillment__list_clients" } } },
  { at: "t", facts: [{ type: "call.requested", scope: { turnId: "turn_0" }, data: { callId: "c1", capability: { kind: "tool", name: "fulfillment__list_clients", label: "Fulfillment: List clients" }, input: {} } }] },
  { at: "t", facts: [{ type: "call.settled", scope: { turnId: "turn_0" }, data: { callId: "c1", outcome: "completed", output: {} } }] },
];
const reply = [
  { progress: { type: "content.delta", scope: { turnId: "turn_0" }, data: { partId: "run_2.0", kind: "text", delta: "I can see " } } },
  { progress: { type: "content.delta", data: { partId: "run_2.0", delta: "one client." } } },
  { at: "t", facts: [{ type: "content.completed", scope: { turnId: "turn_0" }, data: { partId: "run_2.0", kind: "text", phase: "reply", value: "I can see one client." } }] },
];
const settled = [
  {
    at: "t",
    facts: [
      { type: "turn.settled", scope: { turnId: "turn_0" }, data: { turnId: "turn_0", outcome: "completed", reply: ["run_2.0"] } },
      { type: "delivery.settled", data: { deliveryId: "d1", outcome: "handled", turnId: "turn_0" } },
    ],
  },
];

describe("applyLine", () => {
  it("folds a full turn into a user message, a tool row and a reply", () => {
    const s = fold([...started, ...toolCall, ...reply, ...settled]);
    expect(s.items).toEqual([
      { kind: "user", id: "d1", text: "List clients", deliveryId: "d1", state: "sent" },
      { kind: "tool", id: "c1", label: "Fulfillment: List clients", status: "completed" },
      { kind: "assistant", id: "run_2.0", text: "I can see one client.", done: true },
    ]);
    expect(isWorking(s)).toBe(false);
    expect(shouldFollow(s)).toBe(false);
  });

  it("counts stored lines only, so heartbeats never move the cursor", () => {
    const s = fold([{ $eve: "heartbeat" }, ...started, { $eve: "heartbeat" }, ...toolCall, { $eve: "stream.lease-ended" }]);
    expect(s.nextLine).toBe(started.length + toolCall.length);
  });

  it("streams text as deltas arrive and shows the turn as working", () => {
    const s = fold([...started, ...reply.slice(0, 2)]);
    expect(s.items.at(-1)).toEqual({ kind: "assistant", id: "run_2.0", text: "I can see one client.", done: false });
    expect(isWorking(s)).toBe(true);
    expect(shouldFollow(s)).toBe(true);
  });

  it("never shows reasoning text", () => {
    const s = fold([
      ...started,
      { progress: { type: "content.delta", data: { partId: "r1", kind: "reasoning", delta: "private thought" } } },
      { progress: { type: "content.delta", data: { partId: "r1", delta: " more" } } },
      { at: "t", facts: [{ type: "content.completed", data: { partId: "r1", kind: "reasoning", value: "private thought more" } }] },
    ]);
    expect(s.items.some((i) => i.kind === "assistant")).toBe(false);
  });

  it("confirms an optimistic message instead of duplicating it", () => {
    let s = addOutgoing(emptyChat(), "local-1", "List clients");
    s = markAccepted(s, "local-1", "d1");
    s = fold(started, s);
    expect(s.items).toEqual([{ kind: "user", id: "local-1", text: "List clients", deliveryId: "d1", state: "sent" }]);
  });

  it("confirms by text when the stream beats the POST response", () => {
    let s = addOutgoing(emptyChat(), "local-1", "List clients");
    s = fold([...started, ...reply, ...settled], s);
    expect(s.items.filter((i) => i.kind === "user")).toHaveLength(1);
    // The delivery already settled, so accepting it late must not leave the page waiting.
    s = markAccepted(s, "local-1", "d1");
    expect(s.waiting).toEqual([]);
    expect(shouldFollow(s)).toBe(false);
  });

  it("keeps following after a send until the delivery settles", () => {
    let s = fold([...started, ...reply, ...settled]);
    s = markAccepted(addOutgoing(s, "local-2", "And tasks?"), "local-2", "d2");
    expect(shouldFollow(s)).toBe(true);
    s = applyLine(s, { at: "t", facts: [{ type: "delivery.settled", data: { deliveryId: "d2", outcome: "handled" } }] });
    expect(shouldFollow(s)).toBe(false);
  });

  it("shows a failed turn's error and closes what it left running", () => {
    const s = fold([
      ...started,
      toolCall[1],
      { at: "t", facts: [{ type: "turn.settled", scope: { turnId: "turn_0" }, data: { turnId: "turn_0", outcome: "failed", error: { code: "MODEL_CALL_FAILED", message: "Your credit balance is too low." } } }] },
    ]);
    expect(s.items.find((i) => i.kind === "tool")).toMatchObject({ status: "stopped" });
    expect(s.items.at(-1)).toMatchObject({ kind: "notice", tone: "error", text: "Your credit balance is too low." });
    expect(isWorking(s)).toBe(false);
  });

  it("pauses on an approval and resumes when work continues", () => {
    let s = fold([
      ...started,
      { at: "t", facts: [{ type: "interaction.opened", scope: { turnId: "turn_0" }, data: { interactionId: "req_A", request: { kind: "approval", title: "Save feedback", prompt: "Save this?", options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }] } } }] },
      { at: "t", facts: [{ type: "turn.paused", scope: { turnId: "turn_0" }, data: { awaiting: [{ interactionId: "req_A" }] } }] },
    ]);
    expect(s.items.at(-1)).toMatchObject({ kind: "prompt", id: "req_A", options: [{ id: "approve" }, { id: "deny" }] });
    expect(isWorking(s)).toBe(false);
    expect(shouldFollow(s)).toBe(false);

    s = fold(
      [
        { at: "t", facts: [{ type: "interaction.settled", data: { interactionId: "req_A", outcome: "accepted" } }] },
        { at: "t", facts: [{ type: "model.requested", scope: { turnId: "turn_0", runId: "run_3" }, data: { runId: "run_3" } }] },
      ],
      s,
    );
    expect(s.items.at(-1)).toMatchObject({ kind: "prompt", outcome: "accepted" });
    expect(isWorking(s)).toBe(true);
  });

  it("keeps the stream open for background tasks after the reply", () => {
    const s = fold([...started, { at: "t", facts: [{ type: "task.started", data: { taskId: "task_1", kind: "agent", name: "content" } }] }, ...reply, ...settled]);
    expect(isWorking(s)).toBe(false);
    expect(shouldFollow(s)).toBe(true);
    expect(shouldFollow(applyLine(s, { at: "t", facts: [{ type: "task.ended", data: { taskId: "task_1", outcome: "completed" } }] }))).toBe(false);
  });

  it("hides control and hidden calls, and ignores unknown events", () => {
    const s = fold([
      ...started,
      { at: "t", facts: [{ type: "call.requested", data: { callId: "c9", capability: { kind: "control", name: "eve__task_wait" } } }] },
      { at: "t", facts: [{ type: "call.requested", data: { callId: "c8", capability: { kind: "tool", name: "x", hidden: true } } }] },
      { at: "t", facts: [{ type: "something.new", data: {} }] },
      { progress: { type: "future.progress", data: {} } },
    ]);
    expect(s.items.filter((i) => i.kind === "tool")).toEqual([]);
    expect(s.nextLine).toBe(started.length + 4);
  });

  it("marks the conversation ended when the stream ends", () => {
    const s = fold([...started, { $eve: "stream.ended" }]);
    expect(s.ended).toBe(true);
    expect(shouldFollow(s)).toBe(false);
  });
});

describe("mergeServerConversations", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });

  it("adds server conversations this browser does not have, newest first, and keeps local titles", async () => {
    const { mergeServerConversations, touchConversation, loadConversations } = await import("../store");
    touchConversation("u1", "local-session-1", "My local title");
    const merged = mergeServerConversations("u1", [
      { session_key: "local-session-1", title: "Server title", last_message_at: "2020-01-01T00:00:00Z", created_at: "2020-01-01T00:00:00Z" },
      { session_key: "server-session-2", title: "  From   another browser ", last_message_at: null, created_at: "2020-02-01T00:00:00Z" },
    ]);
    expect(merged.map((c) => c.sessionId)).toEqual(["local-session-1", "server-session-2"]);
    expect(merged[0].title).toBe("My local title");
    expect(merged[1].title).toBe("From another browser");
    expect(loadConversations("u1")).toHaveLength(2);
    expect(mergeServerConversations("u1", [])).toHaveLength(2);
  });
});
