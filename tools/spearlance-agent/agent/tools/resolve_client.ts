import { bindingFor, checkAccess } from "../lib/app-scope";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { normalize, searchClients } from "../lib/client-match";
import { pinnedScope, visibleClients } from "../lib/client-scope";

const KEY = "SLOS_ORCHESTRATOR_KEY";

export default defineTool({
  description:
    "Check a name against the fixed account. In agency mode, find an assigned client for comparison. Ask if ambiguous.",
  inputSchema: z.object({
    query: z.string().min(2).max(200).describe("What the person called the client: a name, part of a name, or a domain."),
  }),
  async execute({ query }, ctx) {
    const binding = bindingFor(ctx.session);
    const access = await checkAccess(binding, {}, ctx.abortSignal);
    if (binding.scope !== "agency") {
      const selected = { id: binding.scope, name: access.client_name ?? "", website_url: null };
      return query.toLowerCase() === selected.id || (normalize(query) && normalize(query) === normalize(selected.name))
        ? { resolved: true, client: selected, note: "The selected account stays fixed." }
        : { resolved: false, note: "Clarify the target or ask the person to switch accounts in SpearlanceOS." };
    }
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
    await checkAccess(binding, { client: client.id }, ctx.abortSignal);
    pinnedScope.update(() => ({ query, clients: [{ id: client.id, name: client.name }] }));
    return { resolved: true, client, note: "For read-only agency comparison. Attribute the result to this client." };
  },
});
