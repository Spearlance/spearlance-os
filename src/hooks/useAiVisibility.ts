import { useQuery } from "@tanstack/react-query";
import { callFulfillmentApi } from "@/hooks/useTaskLifecycle";
import { fetchApiSection } from "@/hooks/useLocalSeo";
import type {
  AiCitation,
  AiMention,
  AiObservation,
  AiOverview,
  AiReport,
  AiTrackedQuestion,
  AiTrendPoint,
  AiVisibilityData,
} from "@/lib/fulfillment/aiVisibility";

export const aiVisibilityQueryKey = (clientId: string | undefined) => ["fulfillment", clientId, "ai-visibility"] as const;

interface Range {
  from: string;
  to: string;
}

export async function fetchAiVisibility(clientId: string, range: Range, platform: string | null): Promise<AiVisibilityData> {
  const base = { client_id: clientId, from: range.from, to: range.to, ...(platform ? { ai_platform: platform } : {}) };
  const [overview, trend, questions, reports] = await Promise.all([
    callFulfillmentApi<AiOverview>("get_ai_visibility", { ...base, section: "overview" }),
    callFulfillmentApi<{ points: AiTrendPoint[] }>("get_ai_visibility", { ...base, section: "trend", bucket: "month" }),
    callFulfillmentApi<{ questions: AiTrackedQuestion[] }>("get_ai_visibility", { client_id: clientId, section: "questions" }),
    fetchApiSection<AiReport>("get_ai_visibility", { client_id: clientId, section: "reports" }, "reports", 2),
  ]);
  return { overview, trend: trend.points ?? [], questions: questions.questions ?? [], reports };
}

/**
 * Everything the AI Visibility screen shows for one client and period: the
 * summary, the trend, the share against competitors, each tracked question
 * with its latest result per platform, and the monthly reports. Stored
 * records only.
 */
export function useAiVisibility(clientId: string | undefined, range: Range, platform: string | null) {
  return useQuery({
    queryKey: [...aiVisibilityQueryKey(clientId), range.from, range.to, platform] as const,
    queryFn: () => fetchAiVisibility(clientId as string, range, platform),
    enabled: !!clientId,
    staleTime: 60 * 1000,
    retry: false,
    // Keep the controls mounted across filter changes, never across accounts.
    placeholderData: (previous) => clientId && previous?.overview.client_id === clientId ? previous : undefined,
  });
}

/** The checks of one tracked question, newest first, with the answer text. Asked for when the question is opened. */
export function useQuestionObservations(clientId: string | undefined, questionId: string | null, range: Range) {
  return useQuery({
    queryKey: [...aiVisibilityQueryKey(clientId), "observations", questionId, range.from, range.to] as const,
    queryFn: async () => {
      const result = await callFulfillmentApi<{ observations: AiObservation[] }>("get_ai_visibility", {
        client_id: clientId as string,
        section: "observations",
        tracked_question_id: questionId as string,
        from: range.from,
        to: range.to,
        include_response: true,
        limit: 100,
      });
      return result.observations ?? [];
    },
    enabled: !!clientId && !!questionId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** The brands named and the URLs cited in one check. */
export function useObservationDetail(clientId: string | undefined, observationId: string | null, includeCitations = true) {
  return useQuery({
    queryKey: [...aiVisibilityQueryKey(clientId), "observation", observationId, includeCitations] as const,
    queryFn: async () => {
      const [mentions, citations] = await Promise.all([
        callFulfillmentApi<{ mentions: AiMention[] }>("get_ai_visibility", {
          client_id: clientId as string, section: "mentions", observation_id: observationId as string, limit: 100,
        }),
        includeCitations ? callFulfillmentApi<{ citations: AiCitation[] }>("get_ai_visibility", {
          client_id: clientId as string, section: "citations", observation_id: observationId as string, limit: 200,
        }) : { citations: [] },
      ]);
      return { mentions: mentions.mentions ?? [], citations: citations.citations ?? [] };
    },
    enabled: !!clientId && !!observationId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** Follow every cursor. Fetch the answer body only when someone opens that check. */
export async function fetchMarketObservations(clientId: string, range: Range, platform: string | null, signal?: AbortSignal) {
  const checks = new Map<string, AiObservation>();
  const visited = new Set<string>();
  let cursor: string | null = null;
  do {
    signal?.throwIfAborted();
    const result: { observations: AiObservation[]; next_cursor: string | null } = await callFulfillmentApi(
      "get_ai_visibility",
      {
        client_id: clientId, section: "observations", ...range, limit: 200,
        ...(platform ? { ai_platform: platform } : {}),
        ...(cursor ? { cursor } : {}),
      },
    );
    for (const row of result.observations) checks.set(row.id, row);
    cursor = result.next_cursor;
    if (cursor && visited.has(cursor)) throw new Error("Could not load all market checks.");
    if (cursor) visited.add(cursor);
  } while (cursor);
  return Array.from(checks.values());
}

export function useMarketObservations(clientId: string | undefined, range: Range, platform: string | null) {
  return useQuery({
    queryKey: [...aiVisibilityQueryKey(clientId), "markets", range.from, range.to, platform] as const,
    queryFn: ({ signal }) => fetchMarketObservations(clientId as string, range, platform, signal),
    enabled: !!clientId,
    staleTime: 60 * 1000,
    retry: false,
  });
}

export function useMarketAnswer(clientId: string | undefined, id: string) {
  return useQuery({
    queryKey: [...aiVisibilityQueryKey(clientId), "market-answer", id] as const,
    queryFn: async () => {
      const result = await callFulfillmentApi<{ observations: AiObservation[] }>("get_ai_visibility", {
        client_id: clientId as string, section: "observations", observation_id: id, include_response: true, limit: 1,
      });
      const answer = result.observations.find((row) => row.id === id);
      if (!answer) throw new Error("This answer is unavailable.");
      return answer;
    },
    enabled: !!clientId,
    staleTime: 60 * 1000,
    retry: false,
  });
}
