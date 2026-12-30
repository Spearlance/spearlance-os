import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import { callFulfillmentApi } from "@/hooks/useTaskLifecycle";
import type { Competitor, GridMonitor, GbpMetricReport, GbpPost, GbpProfile, GridPoint, LocalRankRun, LocalSeoData, RankLocation, RankRunResult } from "@/lib/fulfillment/localSeo";

const PAGE_LIMIT = 200;
/** A screen never asks for more than this many pages of one section (5,000 records). */
const MAX_PAGES = 25;

interface SectionPage {
  next_cursor?: string | null;
  [list: string]: unknown;
}

/**
 * Reads every page of one section of a `get_*` operation of the Fulfillment
 * API. The operation itself checks the person's access and the module.
 */
export async function fetchApiSection<T>(
  operation: string,
  input: Record<string, unknown>,
  listKey: string,
  maxPages = MAX_PAGES,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const result: SectionPage = await callFulfillmentApi<SectionPage>(operation, {
      ...input,
      limit: PAGE_LIMIT,
      ...(cursor ? { cursor } : {}),
    });
    const batch = result[listKey];
    if (Array.isArray(batch)) rows.push(...(batch as T[]));
    cursor = typeof result.next_cursor === "string" && result.next_cursor ? result.next_cursor : null;
    if (!cursor) break;
  }
  return rows;
}

export const localSeoQueryKey = (clientId: string | undefined) => ["fulfillment", clientId, "local-seo"] as const;

export async function fetchLocalSeo(clientId: string): Promise<LocalSeoData> {
  const section = <T,>(name: string, listKey: string) =>
    fetchApiSection<T>("get_local_seo", { client_id: clientId, section: name }, listKey);
  const [profiles, posts, rankRuns, metrics] = await Promise.all([
    section<GbpProfile>("profiles", "profiles"),
    section<GbpPost>("posts", "posts"),
    section<LocalRankRun>("rank_runs", "rank_runs"),
    section<GbpMetricReport>("metrics", "metrics"),
  ]);
  return { profiles, posts, rankRuns, metrics };
}

/** Everything the Local SEO screen shows for one client: stored records only. */
export function useLocalSeo(clientId: string | undefined) {
  return useQuery({
    queryKey: localSeoQueryKey(clientId),
    queryFn: () => fetchLocalSeo(clientId as string),
    enabled: !!clientId,
    staleTime: 60 * 1000,
    retry: false,
  });
}

/** The recorded points of one rank run. Asked for one run at a time, as the API requires. */
export function useRankRunPoints(clientId: string | undefined, runId: string | null) {
  return useQuery({
    queryKey: [...localSeoQueryKey(clientId), "run-points", runId] as const,
    queryFn: async () => {
      const result = await callFulfillmentApi<{ rank_runs?: (LocalRankRun & { points?: GridPoint[] })[] }>("get_local_seo", {
        client_id: clientId as string,
        section: "rank_runs",
        run_id: runId as string,
        include_points: true,
        limit: 1,
      });
      return result.rank_runs?.[0]?.points ?? [];
    },
    enabled: !!clientId && !!runId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** The grids that repeat by themselves. */
export function useGridMonitors(clientId: string | undefined) {
  return useQuery({
    queryKey: [...localSeoQueryKey(clientId), "grid-monitors"] as const,
    queryFn: () => fetchApiSection<GridMonitor>("get_local_seo", { client_id: clientId, section: "grid_monitors" }, "grid_monitors"),
    enabled: !!clientId,
    retry: false,
  });
}

/** Who ranks across one run. Empty for runs measured before listings were kept. */
export function useRunCompetitors(clientId: string | undefined, runId: string | null) {
  return useQuery({
    queryKey: [...localSeoQueryKey(clientId), "run-competitors", runId] as const,
    queryFn: async () =>
      (await callFulfillmentApi<{ competitors?: Competitor[] }>("get_local_seo", { client_id: clientId as string, section: "competitors", run_id: runId as string }))
        .competitors ?? [],
    enabled: !!clientId && !!runId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** One write operation of the Fulfillment API; the module's records are reloaded after it. */
export function useFulfillmentWrite<TResult = Record<string, unknown>>(
  operation: string,
  queryKey: readonly unknown[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) => callFulfillmentApi<TResult>(operation, input),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}

export const useSaveGbpProfile = (clientId: string | undefined) =>
  useFulfillmentWrite<{ profile: GbpProfile; created: boolean }>("upsert_gbp_profile", localSeoQueryKey(clientId));

/** The client account's locations, whose Place IDs say which listing a rank grid looks for. */
export function useRankLocations(clientId: string | undefined) {
  return useQuery({
    queryKey: [...localSeoQueryKey(clientId), "locations"] as const,
    queryFn: async (): Promise<RankLocation[]> => {
      const { data, error } = await supabase
        .from("client_locations")
        .select("id, label, business_name, city, google_place_id")
        .eq("client_id", clientId as string)
        .order("is_primary", { ascending: false })
        .order("label");
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!clientId,
    retry: false,
  });
}

/** Measures a rank grid now. Paid: each grid point is one search. */
export const useCollectRankRun = (clientId: string | undefined) =>
  useFulfillmentWrite<RankRunResult>("collect_local_rank_run", localSeoQueryKey(clientId));

export const useNameGridArea = (clientId: string | undefined) =>
  useFulfillmentWrite<{ area_name: string }>("name_grid_area", localSeoQueryKey(clientId));

export const useSetGridMonitor = (clientId: string | undefined) =>
  useFulfillmentWrite<{ monitor: GridMonitor }>("set_grid_monitor", localSeoQueryKey(clientId));

export const useSaveGbpPost = (clientId: string | undefined) =>
  useFulfillmentWrite<{ post: GbpPost; created: boolean; changed: boolean }>("upsert_gbp_post", localSeoQueryKey(clientId));

export const useSetGbpPostState = (clientId: string | undefined) =>
  useFulfillmentWrite<{ post: GbpPost; changed: boolean }>("set_gbp_post_state", localSeoQueryKey(clientId));

// ---------------------------------------------------------------------------
// Names for the ids the API returns (pages and service areas)
// ---------------------------------------------------------------------------
export interface PageRef {
  id: string;
  page_title: string | null;
  url: string | null;
  page_path: string;
}

export interface AreaRef {
  id: string;
  name: string;
  region: string | null;
}

export interface RecordRefs {
  pages: PageRef[];
  areas: AreaRef[];
}

export const recordRefsQueryKey = (clientId: string | undefined) => ["fulfillment", clientId, "local-ads-refs"] as const;

/**
 * The client's pages and service areas, read-only, so linked ids can be shown
 * by name and chosen in a form. RLS decides what comes back. When this cannot
 * be read the screens still work and show counts instead of names.
 */
export function useRecordRefs(clientId: string | undefined) {
  return useQuery({
    queryKey: recordRefsQueryKey(clientId),
    queryFn: async (): Promise<RecordRefs> => {
      const [pages, areas] = await Promise.all([
        fetchAllRows<PageRef>((from, to) =>
          supabase
            .from("website_pages")
            .select("id, page_title, url, page_path")
            .eq("client_id", clientId as string)
            .order("page_path")
            .order("id")
            .range(from, to),
        ),
        fetchAllRows<AreaRef>((from, to) =>
          supabase
            .from("service_areas")
            .select("id, name, region")
            .eq("client_id", clientId as string)
            .order("name")
            .order("id")
            .range(from, to),
        ),
      ]);
      return { pages, areas };
    },
    enabled: !!clientId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}
