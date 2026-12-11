import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import type { FulfillmentModuleKey } from "@/lib/fulfillment/modules";

export type ClickUpListRow = Pick<Tables<"client_clickup_lists">, "list_id" | "list_name">;

export const clickUpModuleListQueryKey = (clientId: string | undefined, moduleKey: FulfillmentModuleKey) =>
  ["fulfillment", clientId, "clickup-list", moduleKey] as const;

/**
 * The ClickUp list set for one client and one module, or null when none is set.
 * RLS decides what comes back: a user without Fulfillment access to the client gets no row.
 */
export async function fetchClickUpModuleList(
  clientId: string,
  moduleKey: FulfillmentModuleKey,
): Promise<ClickUpListRow | null> {
  const { data, error } = await supabase
    .from("client_clickup_lists")
    .select("list_id, list_name")
    .eq("client_id", clientId)
    .eq("module_key", moduleKey)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export function useClickUpModuleList(clientId: string | undefined, moduleKey: FulfillmentModuleKey) {
  const query = useQuery({
    queryKey: clickUpModuleListQueryKey(clientId, moduleKey),
    queryFn: () => fetchClickUpModuleList(clientId as string, moduleKey),
    enabled: !!clientId,
    staleTime: 60 * 1000,
  });
  return { ...query, list: query.data ?? null };
}
