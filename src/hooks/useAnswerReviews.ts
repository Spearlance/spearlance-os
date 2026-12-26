import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import type { Answer, Review } from "@/lib/fulfillment/answerReviews";
import { aiVisibilityQueryKey } from "./useAiVisibility";

// The generated Database snapshot predates fulfillment. Use the signed-in
// client throughout, with RLS and the module permission enforced in Postgres.
const db = supabase as unknown as SupabaseClient;
const reviewKey = (clientId: string) => [...aiVisibilityQueryKey(clientId), "answer-reviews"] as const;

export function useAnswerReviews(clientId: string, range: { from: string; to: string }, platform: string) {
  return useQuery({
    queryKey: [...reviewKey(clientId), range.from, range.to, platform],
    queryFn: () =>
      fetchAllRows<Answer>((from, to) => {
        let query = db
          .from("ai_answer_assessments")
          .select("*")
          .eq("client_id", clientId)
          .gte("snapshot_date", range.from)
          .lte("snapshot_date", range.to);
        if (platform !== "all") query = query.eq("ai_platform", platform);
        return query.order("observed_at", { ascending: false }).order("id").range(from, to).returns<Answer[]>();
      }),
    staleTime: 60000,
    retry: false,
  });
}

export function useRecordedText(row: Answer) {
  return useQuery({
    queryKey: [...aiVisibilityQueryKey(row.client_id), "text", row.id],
    enabled: row.has_text,
    queryFn: async () => {
      const { data, error } = await db
        .from("ai_query_observations")
        .select("ai_response")
        .eq("client_id", row.client_id)
        .eq("id", row.id)
        .single();
      if (error || !data?.ai_response) throw new Error("Answer unavailable.");
      return String(data.ai_response);
    },
    staleTime: 300000,
  });
}

export function useSaveReview(row: Answer) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (review: Review) => {
      const { data, error } = await db.rpc("ff_review_ai_answer", {
        _client_id: row.client_id,
        _observation_id: row.id,
        _expected_at: row.reviewed_at,
        _verdict: review.verdict,
        _accuracy: review.accuracy,
        _customer_fit: review.customer_fit,
        _alternative: review.alternative.trim(),
        _reason: review.reason.trim(),
        _evidence: review.evidence.trim(),
        _correction: review.correction.trim(),
      });
      if (error || !data)
        throw new Error(
          error?.message?.startsWith("FF|")
            ? error.message.split("|").slice(2).join(" ")
            : "Could not save this review. Check the fields and your access.",
        );
      return String(data);
    },
    onSuccess: async (reviewed_at, review) => {
      const queryKey = reviewKey(row.client_id);
      cache.setQueriesData<Answer[]>({ queryKey }, (old) =>
        old?.map((a) => (a.id === row.id ? { ...a, ...review, reviewed_at } : a)),
      );
      await cache.invalidateQueries({ queryKey });
    },
  });
}
