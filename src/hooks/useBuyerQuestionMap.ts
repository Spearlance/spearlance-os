import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  buildBuyerQuestionMap,
  type BuyerQuestionMapRaw,
  type PageRow,
  type QuestionPageRow,
  type QuestionRow,
  type QuestionServiceAreaRow,
  type QuestionServiceRow,
  type ServiceAreaRow,
  type ServiceRow,
} from "@/lib/fulfillment/buyerQuestionMap";

export const buyerQuestionMapQueryKey = (clientId: string | undefined) =>
  ["fulfillment", clientId, "buyer-question-map"] as const;

const PAGE_SIZE = 1000;
const ID_CHUNK = 100;

type PageResult<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** Reads every row of a query, a page at a time, so a large client is not cut off at the API row limit. */
export async function fetchAllRows<T>(page: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}

/** Fetches rows by id in chunks so the request URL stays short. */
export async function fetchByIds<T>(ids: string[], chunk: (ids: string[]) => PageResult<T>): Promise<T[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) chunks.push(ids.slice(i, i + ID_CHUNK));
  const results = await Promise.all(chunks.map((part) => chunk(part)));
  return results.flatMap(({ data, error }) => {
    if (error) throw error;
    return data ?? [];
  });
}

const unique = (values: string[]) => [...new Set(values)];

/**
 * Everything the Buyer Question Map needs for one client, read-only.
 * Every tenant query is filtered by client_id; RLS decides what comes back.
 * Pages, services and markets are fetched only for the ids the join rows name.
 */
export async function fetchBuyerQuestionMap(clientId: string): Promise<BuyerQuestionMapRaw> {
  const [stages, questions, questionPages, questionServices, questionServiceAreas] = await Promise.all([
    supabase.from("buyer_journey_stages").select("key, label, description, sort_order").order("sort_order"),
    fetchAllRows<QuestionRow>((from, to) =>
      supabase
        .from("buyer_question_current")
        .select("*")
        .eq("client_id", clientId)
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<QuestionPageRow>((from, to) =>
      supabase
        .from("buyer_question_pages")
        .select("question_id, page_id, relation_type, relation_state")
        .eq("client_id", clientId)
        .order("question_id")
        .order("page_id")
        .range(from, to),
    ),
    fetchAllRows<QuestionServiceRow>((from, to) =>
      supabase
        .from("buyer_question_services")
        .select("question_id, service_id, relation_state")
        .eq("client_id", clientId)
        .order("question_id")
        .order("service_id")
        .range(from, to),
    ),
    fetchAllRows<QuestionServiceAreaRow>((from, to) =>
      supabase
        .from("buyer_question_service_areas")
        .select("question_id, service_area_id, relation_state")
        .eq("client_id", clientId)
        .order("question_id")
        .order("service_area_id")
        .range(from, to),
    ),
  ]);

  if (stages.error) throw stages.error;

  const [pages, services, serviceAreas] = await Promise.all([
    fetchByIds<PageRow>(unique(questionPages.map((l) => l.page_id)), (ids) =>
      supabase
        .from("website_pages")
        .select(
          "id, page_title, h1, url, page_path, http_status, index_status, content_status, page_type, verification_status",
        )
        .eq("client_id", clientId)
        .in("id", ids),
    ),
    fetchByIds<ServiceRow>(unique(questionServices.map((l) => l.service_id)), (ids) =>
      supabase.from("services").select("id, name, slug, status").eq("client_id", clientId).in("id", ids),
    ),
    fetchByIds<ServiceAreaRow>(unique(questionServiceAreas.map((l) => l.service_area_id)), (ids) =>
      supabase
        .from("service_areas")
        .select("id, name, market_type, region, status")
        .eq("client_id", clientId)
        .in("id", ids),
    ),
  ]);

  return {
    stages: stages.data ?? [],
    questions,
    questionPages,
    questionServices,
    questionServiceAreas,
    pages,
    services,
    serviceAreas,
  };
}

/** The single source for the map, the table and the detail panel. */
export function useBuyerQuestionMap(clientId: string | undefined, enabled = true) {
  const query = useQuery({
    queryKey: buyerQuestionMapQueryKey(clientId),
    queryFn: () => fetchBuyerQuestionMap(clientId as string),
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });

  const model = useMemo(() => (query.data ? buildBuyerQuestionMap(query.data) : null), [query.data]);

  return { ...query, model };
}
