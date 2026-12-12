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

export async function listFeedback(state: AgentFeedback["state"]): Promise<AgentFeedback[]> {
  const out = await call<{ feedback: AgentFeedback[] }>("fulfillment_list_agent_feedback", { _state: state, _limit: 100, _all_clients: true });
  return out.feedback ?? [];
}

export async function decideFeedback(id: string, decision: "approve" | "reject" | "retire"): Promise<void> {
  await call("fulfillment_decide_agent_feedback", { _feedback_id: id, _decision: decision });
}

/** The signed-in person's recorded conversations, newest first. Empty when memory is not set up. */
export async function listMyConversations(): Promise<ServerConversation[]> {
  try {
    const out = await call<{ conversations: ServerConversation[] }>("fulfillment_list_agent_conversations", { _scope: "mine", _limit: 50 });
    return out.conversations ?? [];
  } catch {
    return [];
  }
}
