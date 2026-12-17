// The server owns the list and the transcript. Never reuse the old unscoped
// localStorage list, and never persist prompts, client names or thread titles.
import type { ServerConversation } from "./memory";

export interface AgentScope {
  userId: string;
  /** A selected client UUID, or an explicit admin choice of "agency". */
  scope: string;
}

export interface SavedConversation {
  sessionId: string;
  title: string;
}

const key = ({ userId, scope }: AgentScope) => `agent-chat:v2:${userId}:${scope}`;

export function titleFrom(message: string): string {
  const oneLine = message.replace(/\s+/g, " ").trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 57).trimEnd()}...` : oneLine || "New chat";
}

/** A tab can suggest the last session only if the relay's scoped list still contains it. */
export function restoreConversations(view: AgentScope, rows: ServerConversation[]) {
  const conversations = rows
    .filter((r) => typeof r.session_key === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(r.session_key))
    .map((r) => ({ sessionId: r.session_key, title: titleFrom(r.title || `Chat on ${new Date(r.created_at).toLocaleString()}`) }));
  let last: string | null = null;
  try {
    last = sessionStorage.getItem(key(view));
  } catch { /* blocked storage */ }
  return { conversations, sessionId: conversations.find((c) => c.sessionId === last)?.sessionId ?? null };
}

export function rememberSession(view: AgentScope, sessionId: string | null) {
  try {
    if (sessionId) sessionStorage.setItem(key(view), sessionId);
    else sessionStorage.removeItem(key(view));
  } catch { /* The list is still available from the server. */ }
}
