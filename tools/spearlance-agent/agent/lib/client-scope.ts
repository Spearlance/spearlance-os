import { defineState } from "eve/context";
import type { ClientRef, Pin } from "./client-match";
import { api } from "./fulfillment-api";

// Advisory name matching belongs only to an explicit agency comparison.
// App client scope comes from the authenticated session in app-scope.ts.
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
