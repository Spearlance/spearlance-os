import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  MODULE_DEFINITIONS,
  isEntitled,
  isModuleKey,
  isModuleState,
  type FulfillmentModuleKey,
  type FulfillmentModuleState,
  type ModuleDefinition,
} from "@/lib/fulfillment/modules";

export type ClientFulfillmentModuleRow = Tables<"client_fulfillment_modules">;
export type ClickUpMappingRow = Tables<"client_clickup_mappings">;

export interface FulfillmentModuleView extends ModuleDefinition {
  sortOrder: number;
  isAvailable: boolean;
  state: FulfillmentModuleState;
  entitled: boolean;
  entitlement: ClientFulfillmentModuleRow | null;
}

export interface FulfillmentData {
  modules: FulfillmentModuleView[];
  mapping: ClickUpMappingRow | null;
}

export const fulfillmentQueryKey = (clientId: string | undefined) => ["fulfillment", clientId] as const;

/**
 * Catalogue, this client's entitlements and its ClickUp mapping.
 * RLS decides what comes back: a user without access simply gets no rows,
 * which renders as "nothing active".
 */
export async function fetchFulfillment(clientId: string): Promise<FulfillmentData> {
  const [catalogue, entitlements, mapping] = await Promise.all([
    supabase.from("fulfillment_modules").select("key, label, sort_order, is_available").order("sort_order"),
    supabase.from("client_fulfillment_modules").select("*").eq("client_id", clientId),
    supabase.from("client_clickup_mappings").select("*").eq("client_id", clientId).maybeSingle(),
  ]);

  if (catalogue.error) throw catalogue.error;
  if (entitlements.error) throw entitlements.error;
  if (mapping.error) throw mapping.error;

  const byKey = new Map<string, ClientFulfillmentModuleRow>();
  (entitlements.data ?? []).forEach((row) => byKey.set(row.module_key, row));

  const modules: FulfillmentModuleView[] = (catalogue.data ?? [])
    .filter((row): row is typeof row & { key: FulfillmentModuleKey } => isModuleKey(row.key))
    .map((row) => {
      const entitlement = byKey.get(row.key) ?? null;
      const state: FulfillmentModuleState =
        entitlement && isModuleState(entitlement.state) ? entitlement.state : "not_configured";
      return {
        ...MODULE_DEFINITIONS[row.key],
        sortOrder: row.sort_order,
        isAvailable: row.is_available,
        state,
        entitled: isEntitled(entitlement, row.is_available),
        entitlement,
      };
    });

  return { modules, mapping: mapping.data ?? null };
}

export function useFulfillmentModules(clientId: string | undefined, enabled = true) {
  const query = useQuery({
    queryKey: fulfillmentQueryKey(clientId),
    queryFn: () => fetchFulfillment(clientId as string),
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });

  const modules = query.data?.modules ?? [];
  return {
    ...query,
    modules,
    activeModules: modules.filter((m) => m.entitled),
    mapping: query.data?.mapping ?? null,
  };
}
