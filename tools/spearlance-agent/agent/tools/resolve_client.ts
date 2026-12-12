import { defineTool } from "eve/tools";
import { z } from "zod";
import { searchClients } from "../lib/client-match";
import { pinnedScope, visibleClients } from "../lib/client-scope";
import { api } from "../lib/fulfillment-api";

const KEY = "SLOS_ORCHESTRATOR_KEY";

export default defineTool({
  description:
    "Resolve a client name, partial name, alias or website domain to the client ID you are authorized for. Use it when the conversation's client scope is unresolved or ambiguous, or when the person switches client. One match sets the conversation's client scope and returns the approved feedback for that client. Several matches: ask the person which one. No match: you do not hold that client; say so, do not guess an ID.",
  inputSchema: z.object({
    query: z.string().min(2).max(200).describe("What the person called the client: a name, part of a name, or a domain."),
  }),
  async execute({ query }, ctx) {
    const clients = await visibleClients(KEY, ctx.abortSignal);
    const found = searchClients(query, clients);
    if (found.length !== 1) {
      return {
        resolved: false,
        candidates: found,
        note: found.length
          ? "More than one client fits. Ask which one; do not pick."
          : "No client you are assigned to fits. The client may not exist, may be named differently, or may not be assigned to this agent.",
      };
    }
    const client = found[0];
    pinnedScope.update(() => ({ query, clients: [{ id: client.id, name: client.name }] }));
    const feedback = await api(KEY, "list_agent_feedback", { client_id: client.id, include_agency: false, limit: 20 }, ctx.abortSignal);
    return {
      resolved: true,
      client,
      approved_client_feedback: feedback.ok
        ? (feedback.data.feedback as { id: string; kind: string; text: string; reason: string }[]).map((f) => ({ id: f.id, kind: f.kind, text: f.text, reason: f.reason }))
        : [],
      feedback_error: feedback.ok ? undefined : feedback.message,
      note: "Scope set. Pass this client ID in every delegation: a subagent cannot see this conversation or this scope.",
    };
  },
});
