import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOptionalFeatureFlag } from "@/contexts/FeatureFlagContext";
import { fulfillmentClientQueryKey } from "@/hooks/useFulfillmentEdits";
import { parseExpertOverview, type ExpertOverview } from "@/lib/fulfillment/experts";

/** The rollout flag for the Experts view and the add/edit forms. Off, or no provider: the screen is exactly as before. */
export const EXPERTS_FLAG = "fulfillment_experts";
export const useExpertsEnabled = () => useOptionalFeatureFlag(EXPERTS_FLAG);

/** Under the client's Fulfillment key, so any saved edit refreshes it. */
export const expertsQueryKey = (clientId: string | undefined) => [...fulfillmentClientQueryKey(clientId), "experts"] as const;

/**
 * Every expert of one client with their details, credentials, memberships,
 * permissions, services and media features, in one database call. The function
 * checks access and the Authority module itself, and never returns a client
 * contact's email or phone.
 */
export async function fetchExperts(clientId: string): Promise<ExpertOverview> {
  const { data, error } = await supabase.rpc("fulfillment_expert_overview", { _client_id: clientId });
  if (error) throw error;
  return parseExpertOverview(data);
}

export function useExperts(clientId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: expertsQueryKey(clientId),
    queryFn: () => fetchExperts(clientId as string),
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });
}
