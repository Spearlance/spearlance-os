// The list of past conversations. It is kept in this browser, and where agent
// memory is set up it is topped up from the server record (so a conversation
// started in another browser appears here too). The messages themselves are
// not stored here: they are replayed from the agent's own session stream.

export interface SavedConversation {
  sessionId: string;
  title: string;
  updatedAt: string;
}

const MAX_SAVED = 50;
const key = (userId: string) => `agent-chat:v1:${userId}`;

export function titleFrom(message: string): string {
  const oneLine = message.replace(/\s+/g, " ").trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 57).trimEnd()}...` : oneLine || "New chat";
}

export function loadConversations(userId: string): SavedConversation[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key(userId)) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is SavedConversation =>
        !!c && typeof c.sessionId === "string" && typeof c.title === "string" && typeof c.updatedAt === "string",
    );
  } catch {
    return [];
  }
}

function save(userId: string, list: SavedConversation[]): SavedConversation[] {
  const trimmed = list.slice(0, MAX_SAVED);
  try {
    localStorage.setItem(key(userId), JSON.stringify(trimmed));
  } catch {
    // Storage full or blocked: the list simply does not persist.
  }
  return trimmed;
}

/** Adds a conversation, or moves an existing one to the top. */
export function touchConversation(userId: string, sessionId: string, title?: string): SavedConversation[] {
  const list = loadConversations(userId);
  const existing = list.find((c) => c.sessionId === sessionId);
  const entry: SavedConversation = {
    sessionId,
    title: existing?.title ?? title ?? "New chat",
    updatedAt: new Date().toISOString(),
  };
  return save(userId, [entry, ...list.filter((c) => c.sessionId !== sessionId)]);
}

/** Adds conversations the server knows about and this browser does not. Never renames or reorders the ones already here. */
export function mergeServerConversations(
  userId: string,
  rows: Array<{ session_key: string; title: string | null; last_message_at: string | null; created_at: string }>,
): SavedConversation[] {
  const list = loadConversations(userId);
  const known = new Set(list.map((c) => c.sessionId));
  const added = rows
    .filter((r) => r && typeof r.session_key === "string" && !known.has(r.session_key))
    .map((r) => ({ sessionId: r.session_key, title: titleFrom(r.title ?? ""), updatedAt: r.last_message_at ?? r.created_at }));
  if (added.length === 0) return list;
  return save(userId, [...list, ...added].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
}

export function removeConversation(userId: string, sessionId: string): SavedConversation[] {
  return save(userId, loadConversations(userId).filter((c) => c.sessionId !== sessionId));
}
