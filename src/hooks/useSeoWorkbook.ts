import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import {
  REPORT_COLUMNS,
  buildSeoWorkbook,
  type CompetitorObservationRow,
  type CompetitorRow,
  type IssuePageRow,
  type IssueRow,
  type KeywordGapRow,
  type KeywordRow,
  type KeywordTargetRow,
  type PageRef,
  type PageAreaLink,
  type MarketArea,
  type OfficeCity,
  type ReportRow,
  type SeoWorkbookRaw,
  type SnapshotRow,
} from "@/lib/fulfillment/seo";

export const seoWorkbookQueryKey = (clientId: string | undefined) => ["fulfillment", clientId, "seo-workbook"] as const;

/**
 * Everything the SEO Workbook shows for one client, read-only.
 * Every query is filtered by client_id; RLS decides what comes back.
 * The raw extraction stored on a report is never selected.
 */
export async function fetchSeoWorkbook(clientId: string): Promise<SeoWorkbookRaw> {
  const [
    keywords,
    keywordTargets,
    snapshots,
    competitors,
    observations,
    gaps,
    issues,
    issuePages,
    reports,
    pages,
    pageAreas,
    serviceAreas,
    offices,
  ] = await Promise.all([
    fetchAllRows<KeywordRow>((from, to) =>
      supabase.from("keywords").select("*").eq("client_id", clientId).order("keyword").order("id").range(from, to),
    ),
    fetchAllRows<KeywordTargetRow>((from, to) =>
      supabase
        .from("keyword_target_pages")
        .select("keyword_id, page_id, relation_state")
        .eq("client_id", clientId)
        .order("keyword_id")
        .order("page_id")
        .range(from, to),
    ),
    fetchAllRows<SnapshotRow>((from, to) =>
      supabase
        .from("serp_snapshots")
        .select(
          "id, keyword, keyword_id, snapshot_date, position, url, search_engine, device, locale, location, serp_features, search_volume, keyword_difficulty, cpc, data_source",
        )
        .eq("client_id", clientId)
        .order("snapshot_date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<CompetitorRow>((from, to) =>
      supabase
        .from("competitors")
        .select(
          "id, name, domain, website_url, competitor_type, target_market, data_source, source_url, first_discovered_on, last_verified_at, verification_status",
        )
        .eq("client_id", clientId)
        .order("name")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<CompetitorObservationRow>((from, to) =>
      supabase
        .from("competitor_observations")
        .select("*")
        .eq("client_id", clientId)
        .order("snapshot_date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<KeywordGapRow>((from, to) =>
      supabase
        .from("competitor_keyword_gaps")
        .select("*")
        .eq("client_id", clientId)
        .order("snapshot_date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<IssueRow>((from, to) =>
      supabase
        .from("technical_seo_issues")
        .select("*")
        .eq("client_id", clientId)
        .order("first_discovered_on", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<IssuePageRow>((from, to) =>
      supabase
        .from("technical_seo_issue_pages")
        .select("issue_id, page_id")
        .eq("client_id", clientId)
        .order("issue_id")
        .order("page_id")
        .range(from, to),
    ),
    fetchAllRows<ReportRow>((from, to) =>
      supabase
        .from("seo_reports")
        .select(REPORT_COLUMNS)
        .eq("client_id", clientId)
        .order("report_date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<PageRef>((from, to) =>
      supabase
        .from("website_pages")
        .select("id, page_title, url, page_path, page_type")
        .eq("client_id", clientId)
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<PageAreaLink>((from, to) =>
      supabase
        .from("website_page_service_areas")
        .select("page_id, service_area_id, relation_state")
        .eq("client_id", clientId)
        .order("page_id")
        .order("service_area_id")
        .range(from, to),
    ),
    fetchAllRows<MarketArea>((from, to) =>
      supabase.from("service_areas").select("id, name").eq("client_id", clientId).order("id").range(from, to),
    ),
    fetchAllRows<OfficeCity>((from, to) =>
      supabase.from("client_locations").select("city, state").eq("client_id", clientId).order("id").range(from, to),
    ),
  ]);

  return {
    keywords,
    keywordTargets,
    snapshots,
    competitors,
    observations,
    gaps,
    issues,
    issuePages,
    reports,
    pages,
    pageAreas,
    serviceAreas,
    offices,
  };
}

/** The single source for every tab of the SEO Workbook. */
export function useSeoWorkbook(clientId: string | undefined, enabled = true) {
  const query = useQuery({
    queryKey: seoWorkbookQueryKey(clientId),
    queryFn: () => fetchSeoWorkbook(clientId as string),
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });

  const model = useMemo(() => (query.data ? buildSeoWorkbook(query.data) : null), [query.data]);

  return { ...query, model };
}
