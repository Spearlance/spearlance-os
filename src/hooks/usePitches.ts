import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fulfillmentClientQueryKey } from "@/hooks/useFulfillmentEdits";
import { parsePipeline, parseSummary, type BuildingSummary, type Pipeline } from "@/lib/fulfillment/pitches";

/** Under the client's Fulfillment key, so any saved change refreshes them. */
export const pitchesQueryKey = (clientId: string | undefined) => [...fulfillmentClientQueryKey(clientId), "pitches"] as const;
export const pitchSummaryQueryKey = (clientId: string | undefined) => [...fulfillmentClientQueryKey(clientId), "pitch-summary"] as const;

/** Opportunities with their pitches, from one database call that checks access and the Authority module itself. */
export async function fetchPipeline(clientId: string): Promise<Pipeline> {
  const { data, error } = await supabase.rpc("fulfillment_pitch_pipeline", { _client_id: clientId, _filters: {} });
  if (error) throw error;
  return parsePipeline(data);
}

export async function fetchSummary(clientId: string): Promise<BuildingSummary> {
  const { data, error } = await supabase.rpc("fulfillment_authority_building_summary", { _client_id: clientId });
  if (error) throw error;
  return parseSummary(data);
}

export function usePitchPipeline(clientId: string | undefined, enabled = true) {
  return useQuery({ queryKey: pitchesQueryKey(clientId), queryFn: () => fetchPipeline(clientId as string), enabled: enabled && !!clientId, staleTime: 30 * 1000 });
}

export function usePitchSummary(clientId: string | undefined, enabled = true) {
  return useQuery({ queryKey: pitchSummaryQueryKey(clientId), queryFn: () => fetchSummary(clientId as string), enabled: enabled && !!clientId, staleTime: 60 * 1000 });
}
