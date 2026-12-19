// Agent memory, read and decided through the database functions of migration
// 20261214110000. On a project where that migration is not applied the calls
// fail with "function not found": callers treat that as "memory is not set up".
import { supabase } from "@/integrations/supabase/client";

export interface AgentFeedback {
  id: string;
  client_id: string | null;
  kind: "correction" | "approved_example" | "rejected_approach" | "preference";
  text: string;
  reason: string;
  state: "proposed" | "approved" | "rejected" | "retired";
  proposed_by_kind: "admin" | "fmm" | "agent";
  decided_at: string | null;
  created_at: string;
}

export interface ServerConversation {
  session_key: string;
  title: string | null;
  last_message_at: string | null;
  created_at: string;
}

export class MemoryUnavailableError extends Error {}

// The generated database types do not include these functions yet.
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(fn, args);
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") throw new MemoryUnavailableError("Agent memory is not set up in this environment yet.");
    const friendly = /^FF\|[A-Z_]+\|(.+)$/.exec(error.message)?.[1];
    throw new Error(friendly ?? "Agent memory could not be reached. Try again.");
  }
  return data as T;
}

export async function listFeedback(state: AgentFeedback["state"], scope: string): Promise<AgentFeedback[]> {
  const clientId = scope === "agency" ? null : scope;
  const out = await call<{ feedback: AgentFeedback[] }>("fulfillment_list_agent_feedback", {
    _state: state, _limit: 100, _client_id: clientId, _include_agency: false, _all_clients: false,
  });
  return (out.feedback ?? []).filter((item) => item.client_id === clientId);
}

export async function decideFeedback(scope: string, id: string, decision: "approve" | "reject" | "retire"): Promise<void> {
  await call("eve_decide_feedback", { _scope: scope, _feedback_id: id, _decision: decision });
}

/** A failed check must never fall back to the former unscoped list. */
export async function listMyConversations(scope: string): Promise<ServerConversation[]> {
  const out = await call<{ allowed: boolean; conversations: ServerConversation[] }>("eve_list_my_sessions", { _scope: scope });
  if (out?.allowed !== true || !Array.isArray(out.conversations)) throw new Error("Eve cannot access this account.");
  return out.conversations;
}

export interface SavedMessage {
  seq: number;
  role: "user" | "assistant";
  content: string;
}

export async function savedMessages(scope: string, sessionId: string, before: number | null) {
  const page = await call<{ allowed: boolean; messages: SavedMessage[]; has_more: boolean }>("eve_saved_messages", {
    _scope: scope, _session_key: sessionId, _before_seq: before,
  });
  if (page?.allowed !== true || !Array.isArray(page.messages) || page.messages.some(m =>
    !Number.isSafeInteger(m?.seq) || (before !== null && m.seq >= before) ||
    (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string"
  )) throw new Error("Eve could not verify this conversation.");
  return { messages: page.messages, hasMore: page.has_more === true && page.messages.length > 0 };
}
