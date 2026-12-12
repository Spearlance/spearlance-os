import { defineState } from "eve/context";
import type { ClientRef, Pin } from "./client-match";
import { api } from "./fulfillment-api";

// The client a conversation is about.
//
// Normally it is read from the conversation itself (see scopeFromMessages), so it
// survives restarts with no extra store. `resolve_client` pins a choice here when
// the person used an alias or a partial name the matcher could not resolve alone.
// State is per session and is never shared with a subagent: a delegation must
// carry the client ID in its message.
export const pinnedScope = defineState<Pin>("spearlance.client-scope", () => ({ query: "", clients: [] }));

/** The pinned scope, or none where state is not available to the caller. */
export function readPinnedScope(): Pin | null {
  try {
    const pin = pinnedScope.get();
    return pin.clients.length ? pin : null;
  } catch {
    return null;
  }
}

/** The clients this agent key is assigned to. Never more: the API decides. */
export async function visibleClients(keyEnv: string, signal?: AbortSignal): Promise<ClientRef[]> {
  const out = await api(keyEnv, "list_clients", {}, signal);
  if (!out.ok) throw new Error(`Client list not read: ${out.code} ${out.message}`);
  return ((out.data.clients as ClientRef[] | undefined) ?? []).map((c) => ({ id: c.id, name: c.name, website_url: c.website_url ?? null }));
}
