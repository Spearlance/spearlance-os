import { describe, expect, it } from "vitest";
import {
  type ChatState,
  addOutgoing,
  applyLine,
  emptyChat,
  isWorking,
  markAccepted,
  markAnswering,
  needsApproval,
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
    expect(s.items.at(-1)).toMatchObject({ kind: "prompt", approval: true, id: "req_A", options: [{ id: "approve" }, { id: "deny" }] });
    expect(needsApproval(s.items)).toBe(true);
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
    expect(needsApproval(s.items)).toBe(false);
    expect(isWorking(s)).toBe(true);
  });

  it("keeps a paused approval actionable with an unsettled delivery and distinguishes consent from completion", () => {
    const open = { type: "interaction.opened", data: { interactionId: "edit", request: {
      kind: "approval", prompt: "Change the headline?", options: [
        { id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }, { id: "always", label: "Approve all" },
      ],
    } } };
    const replay = [...started, { facts: [open, { type: "turn.paused" }] }];
    const s = fold(replay, markAccepted(emptyChat(), null, "d1"));
    expect(isWorking(s)).toBe(false);
    expect(needsApproval(s.items)).toBe(true);
    expect(s.items.at(-1)).toMatchObject({ options: [{ id: "approve" }, { id: "deny" }] });
    const submitted = { type: "response.submitted", data: { interactionId: "edit", responseId: "reply" } };
    const resumed = fold([...replay, { facts: [submitted] }]);
    expect(resumed.items.at(-1)).toMatchObject({ responseId: "reply" });
    expect(shouldFollow(resumed)).toBe(true);
    const approved = applyLine(resumed, { facts: [{ type: "interaction.settled", data: { interactionId: "edit", outcome: "accepted" } }] });
    expect(needsApproval(approved.items)).toBe(false);
    expect(isWorking(approved)).toBe(true);
    expect(shouldFollow(approved)).toBe(true);
  });

  it("lets a person retry a refused decision while another approval is still waiting", () => {
    const request = { kind: "approval", prompt: "Edit?", options: [{ id: "deny", label: "Deny" }] };
    const open = (interactionId: string) => ({ type: "interaction.opened", data: { interactionId, request } });
    const s = fold([...started, { facts: [open("a"), open("b"), { type: "turn.paused" }] }]);
    const submitted = applyLine(markAnswering(s, "a", true), { facts: [
      { type: "response.submitted", data: { interactionId: "a", responseId: "r1" } },
    ] });
    expect(submitted.items[1]).toMatchObject({ answering: false, responseId: "r1" });
    expect(isWorking(submitted)).toBe(false);
    const refused = applyLine(submitted, { facts: [{ type: "response.settled", data: { responseId: "r1", outcome: "refused" } }] });
    expect(refused.items[1]).toMatchObject({ answering: false, responseId: undefined });
    expect(needsApproval(refused.items)).toBe(true);
    expect(refused.items.at(-1)).toMatchObject({ kind: "notice", tone: "error" });
    const rejected = applyLine(refused, { facts: [{ type: "interaction.settled", data: { interactionId: "a", outcome: "declined" } }] });
    expect(needsApproval(rejected.items)).toBe(true);
    expect(isWorking(rejected)).toBe(false);
  });

  it("does not treat question labels or IDs as an approval", () => {
    const s = fold([{ facts: [{ type: "interaction.opened", data: { interactionId: "q", request: {
      kind: "question", prompt: "Which label?", options: [{ id: "approve", label: "Approve" }],
    } } }] }]);
    expect(s.items[0]).toMatchObject({ kind: "prompt", approval: false });
    expect(needsApproval(s.items)).toBe(false);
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

describe("restoreConversations", () => {
  it("keeps only a tab's session pointer and requires a server match for the same scope and owner", async () => {
    const { rememberSession, restoreConversations } = await import("../store");
    const view = { userId: "staff-A", scope: "agency" };
    const rows = [{ session_key: "server-session-2", title: "  From   another browser ", last_message_at: null, created_at: "2020-02-01T00:00:00Z" }];
    rememberSession(view, "server-session-2");
    const restored = restoreConversations(view, rows);
    expect(restored.sessionId).toBe("server-session-2");
    expect(restored.conversations[0].title).toBe("From another browser");
    expect(restoreConversations(view, []).sessionId).toBeNull();
    expect(restoreConversations({ ...view, scope: "client-A" }, rows).sessionId).toBeNull();
    expect(restoreConversations({ ...view, userId: "staff-B" }, rows).sessionId).toBeNull();
    rememberSession(view, null);
    expect(restoreConversations(view, rows).sessionId).toBeNull();
  });
});
