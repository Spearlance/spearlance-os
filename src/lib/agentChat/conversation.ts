// Folds the agent's event stream (eve NDJSON, stream version 27) into what the
// Agent page renders. Pure: no network, no storage.
//
// A stored stream line is either an event line `{ at, facts: [...] }` or a
// progress record `{ progress: {...} }`. Transport records `{ "$eve": ... }`
// (heartbeats, lease and stream ends) are not stored and do not move the cursor.

export type ToolStatus = "running" | "completed" | "failed" | "stopped";

export interface PromptOption {
  id: string;
  label: string;
  description?: string;
  style?: string;
}

export type ChatItem =
  | { kind: "user"; id: string; text: string; deliveryId?: string; state: "sending" | "sent" | "failed" }
  | { kind: "assistant"; id: string; text: string; done: boolean }
  | { kind: "tool"; id: string; label: string; status: ToolStatus }
  | {
      kind: "prompt";
      id: string;
      /** Only the runtime can identify an approval. Question labels are free-form. */
      approval: boolean;
      title?: string;
      prompt: string;
      options: PromptOption[];
      /** A submitted answer may wait for other decisions in the same batch. */
      responseId?: string;
      /** Unset while the question is open. */
      outcome?: string;
      /** Set once an answer has been sent and not yet confirmed. */
      answering?: boolean;
    }
  | { kind: "notice"; id: string; tone: "error" | "info"; text: string };

export interface ChatState {
  items: ChatItem[];
  /** Next stored line to read; pass as startIndex when reconnecting. */
  nextLine: number;
  /** A turn is open (running, or paused on a question). */
  turnOpen: boolean;
  /** The open turn is waiting for a person, not working. */
  paused: boolean;
  activeTurnId: string | null;
  /** Background work (such as a subagent) that can outlive its turn. */
  openTasks: string[];
  /** Accepted sends whose outcome has not arrived on the stream yet. */
  waiting: string[];
  /** Recent deliveries whose outcome the stream has reported. */
  settled: string[];
  /** The session is over; it accepts nothing more. */
  ended: boolean;
  /** Reasoning parts are tracked so their text is never shown. */
  hiddenParts: string[];
}

export const emptyChat = (): ChatState => ({
  items: [],
  nextLine: 0,
  turnOpen: false,
  paused: false,
  activeTurnId: null,
  openTasks: [],
  waiting: [],
  settled: [],
  ended: false,
  hiddenParts: [],
});

export function needsApproval(items: ChatItem[]): boolean {
  return items.some((item) => item.kind === "prompt" && item.approval && !item.outcome);
}

/** A paused turn can keep its original delivery open until the person acts. */
export function isWorking(state: ChatState): boolean {
  if (state.paused && needsApproval(state.items)) return false;
  return state.waiting.length > 0 || (state.turnOpen && !state.paused);
}

/** Keep listening for a submitted decision until the server confirms or refuses it. */
export function shouldFollow(state: ChatState): boolean {
  if (state.ended) return false;
  return state.waiting.length > 0 || (state.turnOpen && !state.paused) || state.openTasks.length > 0 ||
    state.items.some((item) => item.kind === "prompt" && item.responseId && !item.outcome);
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

function replaceItem(items: ChatItem[], index: number, item: ChatItem): ChatItem[] {
  const next = items.slice();
  next[index] = item;
  return next;
}

function textOfParts(parts: unknown): string {
  if (!Array.isArray(parts)) return "";
  return parts
    .map((p) => {
      const part = obj(p);
      if (part.kind === "text" || part.type === "text") return str(part.text) ?? "";
      if (part.kind === "file" || part.type === "file") return `[file: ${str(part.filename) ?? "attachment"}]`;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function toolStatus(outcome: unknown): ToolStatus {
  if (outcome === "completed") return "completed";
  if (outcome === "failed" || outcome === "rejected") return "failed";
  return "stopped";
}

/** Closes whatever a finished turn left open, so nothing spins forever. */
function settleOpenItems(items: ChatItem[]): ChatItem[] {
  return items.map((item) => {
    if (item.kind === "assistant" && !item.done) return { ...item, done: true };
    if (item.kind === "tool" && item.status === "running") return { ...item, status: "stopped" as const };
    if (item.kind === "prompt" && !item.outcome) return { ...item, outcome: "interrupted", answering: false };
    return item;
  });
}

function applyProgress(state: ChatState, progress: Json): ChatState {
  if (progress.type !== "content.delta") return state;
  const data = obj(progress.data);
  const partId = str(data.partId);
  const delta = str(data.delta);
  if (!partId || !delta) return state;
  if (state.hiddenParts.includes(partId)) return state;
  if (data.kind === "reasoning") return { ...state, hiddenParts: [...state.hiddenParts, partId] };

  const index = state.items.findIndex((i) => i.kind === "assistant" && i.id === partId);
  if (index === -1) {
    return { ...state, items: [...state.items, { kind: "assistant", id: partId, text: delta, done: false }] };
  }
  const item = state.items[index] as Extract<ChatItem, { kind: "assistant" }>;
  if (item.done) return state;
  return { ...state, items: replaceItem(state.items, index, { ...item, text: item.text + delta }) };
}

function applyFact(state: ChatState, fact: Json, key: string): ChatState {
  const type = str(fact.type) ?? "";
  const data = obj(fact.data);
  const scopeTurn = str(obj(fact.scope).turnId);

  // Any work under a paused turn means it has resumed; no event announces it.
  let s = state;
  if (s.paused && scopeTurn && scopeTurn === s.activeTurnId && type !== "turn.paused" && type !== "turn.settled" && !type.startsWith("interaction.") && !type.startsWith("response.") && !type.startsWith("delivery.")) {
    s = { ...s, paused: false };
  }

  switch (type) {
    case "turn.started":
      return { ...s, turnOpen: true, paused: false, activeTurnId: str(data.turnId) ?? scopeTurn ?? null };

    case "turn.paused":
      return { ...s, paused: true };

    case "turn.settled": {
      let items = settleOpenItems(s.items);
      if (data.outcome === "failed") {
        const error = obj(data.error);
        const message = str(error.message) ?? "The agent could not finish this turn.";
        const hint = str(error.hint);
        items = [...items, { kind: "notice", id: key, tone: "error", text: hint ? `${message} ${hint}` : message }];
      } else if (data.outcome === "cancelled") {
        items = [...items, { kind: "notice", id: key, tone: "info", text: "Stopped." }];
      }
      return { ...s, items, turnOpen: false, paused: false, activeTurnId: null };
    }

    case "delivery.consumed": {
      const text = textOfParts(data.parts);
      if (!text) return s;
      const deliveryId = str(data.deliveryId);
      let index = s.items.findIndex((i) => i.kind === "user" && !!deliveryId && i.deliveryId === deliveryId);
      // The stream can confirm a message before its POST returns the delivery id.
      if (index === -1) index = s.items.findIndex((i) => i.kind === "user" && i.state === "sending" && !i.deliveryId && i.text === text);
      if (index !== -1) {
        const item = s.items[index] as Extract<ChatItem, { kind: "user" }>;
        return { ...s, items: replaceItem(s.items, index, { ...item, deliveryId, state: "sent" }) };
      }
      return { ...s, items: [...s.items, { kind: "user", id: deliveryId ?? key, text, deliveryId, state: "sent" }] };
    }

    case "delivery.settled": {
      const deliveryId = str(data.deliveryId);
      if (!deliveryId) return s;
      return { ...s, waiting: s.waiting.filter((id) => id !== deliveryId), settled: [...s.settled, deliveryId].slice(-50) };
    }

    case "content.completed": {
      const partId = str(data.partId);
      if (!partId) return s;
      if (data.kind !== "text") {
        return data.kind === "reasoning" && !s.hiddenParts.includes(partId) ? { ...s, hiddenParts: [...s.hiddenParts, partId] } : s;
      }
      const value = str(data.value) ?? "";
      const index = s.items.findIndex((i) => i.kind === "assistant" && i.id === partId);
      const item: ChatItem = { kind: "assistant", id: partId, text: value, done: true };
      if (index === -1) return value ? { ...s, items: [...s.items, item] } : s;
      return { ...s, items: replaceItem(s.items, index, item) };
    }

    case "call.requested": {
      const callId = str(data.callId);
      const capability = obj(data.capability);
      if (!callId || capability.hidden === true || capability.kind === "control") return s;
      if (s.items.some((i) => i.kind === "tool" && i.id === callId)) return s;
      const label = str(capability.label) ?? str(capability.name) ?? "Tool";
      const failed = data.inputError !== undefined;
      return { ...s, items: [...s.items, { kind: "tool", id: callId, label, status: failed ? "failed" : "running" }] };
    }

    case "call.settled": {
      const callId = str(data.callId);
      const index = s.items.findIndex((i) => i.kind === "tool" && i.id === callId);
      if (index === -1) return s;
      const item = s.items[index] as Extract<ChatItem, { kind: "tool" }>;
      return { ...s, items: replaceItem(s.items, index, { ...item, label: str(data.label) ?? item.label, status: toolStatus(data.outcome) }) };
    }

    case "task.started": {
      const taskId = str(data.taskId);
      return taskId && !s.openTasks.includes(taskId) ? { ...s, openTasks: [...s.openTasks, taskId] } : s;
    }

    case "task.ended": {
      const taskId = str(data.taskId);
      return taskId ? { ...s, openTasks: s.openTasks.filter((id) => id !== taskId) } : s;
    }

    case "interaction.opened": {
      const id = str(data.interactionId);
      const request = obj(data.request);
      if (!id || s.items.some((i) => i.kind === "prompt" && i.id === id)) return s;
      const options: PromptOption[] = Array.isArray(request.options)
        ? request.options.map((o) => obj(o)).filter((o) => str(o.id) && str(o.label)).map((o) => ({ id: str(o.id)!, label: str(o.label)!, description: str(o.description), style: str(o.style) }))
        : [];
      const signIn = request.kind === "sign-in";
      const approval = request.kind === "approval";
      const prompt = str(request.prompt);
      return {
        ...s,
        items: [
          ...s.items,
          {
            kind: "prompt",
            id,
            approval,
            title: str(request.title),
            prompt: signIn ? "The agent needs a sign-in that this page cannot complete." : (prompt ?? "The agent is asking for a decision."),
            options: signIn ? [] : approval
              ? options.filter((o) => o.id === "deny" || (o.id === "approve" && prompt?.trim()))
              : options,
          },
        ],
      };
    }

    case "response.submitted": {
      const id = str(data.interactionId);
      const responseId = str(data.responseId);
      if (!id || !responseId) return s;
      return { ...s, items: s.items.map((item) =>
        item.kind === "prompt" && item.approval && item.id === id && !item.outcome
          ? { ...item, responseId, answering: false } : item) };
    }

    case "response.settled": {
      const id = str(data.responseId);
      if (!id || !["refused", "expired", "failed"].includes(str(data.outcome) ?? "")) return s;
      const index = s.items.findIndex((i) => i.kind === "prompt" && i.responseId === id && !i.outcome);
      if (index === -1) return s;
      const item = s.items[index] as Extract<ChatItem, { kind: "prompt" }>;
      const items = replaceItem(s.items, index, { ...item, responseId: undefined, answering: false });
      return addNotice({ ...s, items }, id, "Eve could not accept that decision. Check the request before trying again.");
    }

    case "interaction.settled": {
      const id = str(data.interactionId);
      const index = s.items.findIndex((i) => i.kind === "prompt" && i.id === id);
      if (index === -1) return s;
      const item = s.items[index] as Extract<ChatItem, { kind: "prompt" }>;
      const items = replaceItem(s.items, index, { ...item, outcome: str(data.outcome) ?? "settled", answering: false });
      const resumed = item.approval && !items.some(i => i.kind === "prompt" && !i.outcome);
      return { ...s, items, paused: s.paused && !resumed };
    }

    case "session.ended": {
      let items = settleOpenItems(s.items);
      if (data.outcome === "failed") {
        const error = obj(data.error);
        items = [...items, { kind: "notice", id: key, tone: "error", text: str(error.message) ?? "This conversation ended with an error." }];
      }
      return { ...s, items, ended: true, turnOpen: false, paused: false, activeTurnId: null, openTasks: [], waiting: [] };
    }

    default:
      return s;
  }
}

/** Applies one parsed stream line. Unknown lines and event types are ignored. */
export function applyLine(state: ChatState, line: unknown): ChatState {
  const record = obj(line);
  if ("$eve" in record) {
    return record.$eve === "stream.ended" ? { ...state, ended: true, turnOpen: false, paused: false, waiting: [], openTasks: [] } : state;
  }
  const lineNumber = state.nextLine;
  if (record.progress !== undefined) {
    return { ...applyProgress(state, obj(record.progress)), nextLine: lineNumber + 1 };
  }
  if (Array.isArray(record.facts)) {
    let next = state;
    record.facts.forEach((fact, index) => {
      next = applyFact(next, obj(fact), `${lineNumber}.${index}`);
    });
    return { ...next, nextLine: lineNumber + 1 };
  }
  return state;
}

// --- Local actions (things the page does, not things the stream says) -------

/** Shows a message at once, before the agent confirms it. */
export function addOutgoing(state: ChatState, localId: string, text: string): ChatState {
  return { ...state, items: [...state.items, { kind: "user", id: localId, text, state: "sending" }] };
}

/** The agent accepted the send: follow the stream until its outcome arrives. */
export function markAccepted(state: ChatState, localId: string | null, deliveryId: string): ChatState {
  const items = localId
    ? state.items.map((i) => (i.kind === "user" && i.id === localId && !i.deliveryId ? { ...i, deliveryId } : i))
    : state.items;
  // The stream may already have reported this delivery's outcome.
  const known = state.settled.includes(deliveryId) || state.waiting.includes(deliveryId);
  return { ...state, items, waiting: known ? state.waiting : [...state.waiting, deliveryId] };
}

export function markSendFailed(state: ChatState, localId: string, message: string): ChatState {
  return {
    ...state,
    items: [
      ...state.items.map((i) => (i.kind === "user" && i.id === localId ? { ...i, state: "failed" as const } : i)),
      { kind: "notice", id: `${localId}.error`, tone: "error", text: message },
    ],
  };
}

export function markAnswering(state: ChatState, interactionId: string, answering: boolean): ChatState {
  return { ...state, items: state.items.map((i) => (i.kind === "prompt" && i.id === interactionId ? { ...i, answering } : i)) };
}

export function addNotice(state: ChatState, id: string, text: string): ChatState {
  return { ...state, items: [...state.items.filter((i) => i.id !== id), { kind: "notice", id, tone: "error", text }] };
}
