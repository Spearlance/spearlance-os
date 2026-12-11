import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fulfillmentClientQueryKey } from "@/hooks/useFulfillmentEdits";
import { parseInterview, parseInterviews, parseKnowledge, type InterviewRow } from "@/lib/fulfillment/interviews";

/** Under the client's Fulfillment key, so any saved change refreshes them. */
export const interviewsQueryKey = (clientId: string | undefined, entityId: string | undefined) =>
  [...fulfillmentClientQueryKey(clientId), "interviews", entityId ?? "all"] as const;
export const interviewQueryKey = (clientId: string | undefined, interviewId: string | null) =>
  [...fulfillmentClientQueryKey(clientId), "interview", interviewId] as const;
export const knowledgeQueryKey = (clientId: string | undefined, entityId: string | undefined) =>
  [...fulfillmentClientQueryKey(clientId), "knowledge", entityId ?? "all"] as const;

/** The interviews of one expert: lengths and status, never the transcript text. */
export function useInterviews(clientId: string | undefined, entityId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: interviewsQueryKey(clientId, entityId),
    queryFn: async (): Promise<InterviewRow[]> => {
      const { data, error } = await supabase.rpc("fulfillment_list_expert_interviews", { _client_id: clientId as string, _entity_id: entityId ?? null });
      if (error) throw error;
      return parseInterviews(data);
    },
    enabled: enabled && !!clientId,
    staleTime: 30 * 1000,
  });
}

/** One interview WITH its transcript text and (for a person) notes. Loaded only when a person opens it. */
export function useInterview(clientId: string | undefined, interviewId: string | null) {
  return useQuery({
    queryKey: interviewQueryKey(clientId, interviewId),
    queryFn: async (): Promise<InterviewRow> => {
      const { data, error } = await supabase.rpc("fulfillment_get_expert_interview", { _client_id: clientId as string, _interview_id: interviewId as string });
      if (error) throw error;
      return parseInterview(data);
    },
    enabled: !!clientId && !!interviewId,
    staleTime: 30 * 1000,
  });
}

export function useExpertKnowledge(clientId: string | undefined, entityId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: knowledgeQueryKey(clientId, entityId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fulfillment_list_expert_knowledge", { _client_id: clientId as string, _entity_id: entityId ?? null, _filters: {} });
      if (error) throw error;
      return parseKnowledge(data);
    },
    enabled: enabled && !!clientId,
    staleTime: 30 * 1000,
  });
}
