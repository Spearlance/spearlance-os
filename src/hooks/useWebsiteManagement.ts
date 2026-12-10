import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, fetchByIds } from "@/hooks/useBuyerQuestionMap";
import { todayISO } from "@/lib/fulfillment/modules";
import {
  WEBSITE_PAGE_COLUMNS,
  healthLogSince,
  type ContactRow,
  type DomainAccountRow,
  type DomainRow,
  type HealthCheckRow,
  type NamedRef,
  type PageIssue,
  type PageKeyword,
  type PageLink,
  type RoutineRow,
  type WebsiteManagementRaw,
  type WebsitePageRow,
} from "@/lib/fulfillment/website";

export const websiteManagementQueryKey = (clientId: string | undefined) =>
  ["fulfillment", clientId, "website-management"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * For reads that are allowed to come back with nothing: client contacts are
 * for admins and account managers only, and keyword and issue links exist only
 * while the SEO Workbook is active. A refusal there is shown as "nothing", not
 * as an error.
 */
async function optional<T>(read: () => Promise<T[]>): Promise<T[]> {
  try {
    return await read();
  } catch {
    return [];
  }
}

async function fetchPageKeywords(clientId: string): Promise<PageKeyword[]> {
  const links = await fetchAllRows<{ page_id: string; keyword_id: string; relation_state: string }>((from, to) =>
    supabase
      .from("keyword_target_pages")
      .select("page_id, keyword_id, relation_state")
      .eq("client_id", clientId)
      .order("keyword_id")
      .order("page_id")
      .range(from, to),
  );
  const keywords = await fetchByIds<{ id: string; keyword: string; device: string }>(
    [...new Set(links.map((l) => l.keyword_id))],
    (ids) => supabase.from("keywords").select("id, keyword, device").eq("client_id", clientId).in("id", ids),
  );
  const byId = new Map(keywords.map((k) => [k.id, k]));
  return links.flatMap((link) => {
    const keyword = byId.get(link.keyword_id);
    return keyword ? [{ ...link, keyword: keyword.keyword, device: keyword.device }] : [];
  });
}

async function fetchPageIssues(clientId: string): Promise<PageIssue[]> {
  const links = await fetchAllRows<{ page_id: string; issue_id: string }>((from, to) =>
    supabase
      .from("technical_seo_issue_pages")
      .select("page_id, issue_id")
      .eq("client_id", clientId)
      .order("issue_id")
      .order("page_id")
      .range(from, to),
  );
  const issues = await fetchByIds<{ id: string; issue_type: string; seo_severity: string; issue_state: string }>(
    [...new Set(links.map((l) => l.issue_id))],
    (ids) =>
      supabase
        .from("technical_seo_issues")
        .select("id, issue_type, seo_severity, issue_state")
        .eq("client_id", clientId)
        .in("issue_state", ["open", "in_progress", "regressed"])
        .in("id", ids),
  );
  const byId = new Map(issues.map((i) => [i.id, i]));
  return links.flatMap((link) => {
    const issue = byId.get(link.issue_id);
    return issue
      ? [{ ...link, issue_type: issue.issue_type, seo_severity: issue.seo_severity, issue_state: issue.issue_state }]
      : [];
  });
}

/**
 * Everything Website Management shows for one client, read-only. Every tenant
 * query is filtered by client_id; RLS decides what comes back. The page text
 * is never selected, and tools come only from the function that leaves
 * credentials out.
 */
export async function fetchWebsiteManagement(clientId: string, today: string = todayISO()): Promise<WebsiteManagementRaw> {
  // The id is written into a filter expression below, so it must be a plain id and nothing else.
  if (!UUID.test(clientId)) throw new Error("The client id is not valid.");
  const [pages, pageServiceRows, pageAreaRows, healthChecks, domains, tools, routines, contacts, pageKeywords, pageIssues, domainAccounts] =
    await Promise.all([
      fetchAllRows<WebsitePageRow>((from, to) =>
        supabase
          .from("website_pages")
          .select(WEBSITE_PAGE_COLUMNS)
          .eq("client_id", clientId)
          .order("page_path")
          .order("id")
          .range(from, to),
      ),
      fetchAllRows<{ page_id: string; service_id: string; relation_state: string }>((from, to) =>
        supabase
          .from("website_page_services")
          .select("page_id, service_id, relation_state")
          .eq("client_id", clientId)
          .order("page_id")
          .order("service_id")
          .range(from, to),
      ),
      fetchAllRows<{ page_id: string; service_area_id: string; relation_state: string }>((from, to) =>
        supabase
          .from("website_page_service_areas")
          .select("page_id, service_area_id, relation_state")
          .eq("client_id", clientId)
          .order("page_id")
          .order("service_area_id")
          .range(from, to),
      ),
      fetchAllRows<HealthCheckRow>((from, to) =>
        supabase
          .from("website_health_checks")
          .select("*")
          .eq("client_id", clientId)
          .gte("check_date", healthLogSince(today))
          .order("check_date", { ascending: false })
          .order("site_url")
          .range(from, to),
      ),
      fetchAllRows<DomainRow>((from, to) =>
        supabase
          .from("client_domains")
          .select("*")
          .eq("client_id", clientId)
          .order("is_primary", { ascending: false })
          .order("domain")
          .range(from, to),
      ),
      supabase.rpc("fulfillment_list_tools", { _client_id: clientId }),
      fetchAllRows<RoutineRow>((from, to) =>
        supabase
          .from("automation_routines")
          .select("*")
          .or(`module_key.eq.website,client_id.eq.${clientId}`)
          .order("name")
          .order("id")
          .range(from, to),
      ),
      optional(() =>
        fetchAllRows<ContactRow>((from, to) =>
          supabase
            .from("client_contacts")
            .select(
              "id, full_name, client_contact_role, client_contact_email, phone, approval_authority, is_primary, status, notes, updated_at, last_verified_at",
            )
            .eq("client_id", clientId)
            .order("is_primary", { ascending: false })
            .order("full_name")
            .range(from, to),
        ),
      ),
      optional(() => fetchPageKeywords(clientId)),
      optional(() => fetchPageIssues(clientId)),
      optional(() =>
        fetchAllRows<DomainAccountRow>((from, to) =>
          supabase
            .from("client_domain_accounts")
            .select("domain_id, tool_id, account_role")
            .eq("client_id", clientId)
            .order("domain_id")
            .order("tool_id")
            .range(from, to),
        ),
      ),
    ]);

  if (tools.error) throw tools.error;

  const [services, serviceAreas] = await Promise.all([
    fetchByIds<NamedRef>([...new Set(pageServiceRows.map((l) => l.service_id))], (ids) =>
      supabase.from("services").select("id, name").eq("client_id", clientId).in("id", ids),
    ),
    fetchByIds<NamedRef>([...new Set(pageAreaRows.map((l) => l.service_area_id))], (ids) =>
      supabase.from("service_areas").select("id, name").eq("client_id", clientId).in("id", ids),
    ),
  ]);

  const pageServices: PageLink[] = pageServiceRows.map((l) => ({
    page_id: l.page_id,
    ref_id: l.service_id,
    relation_state: l.relation_state,
  }));
  const pageServiceAreas: PageLink[] = pageAreaRows.map((l) => ({
    page_id: l.page_id,
    ref_id: l.service_area_id,
    relation_state: l.relation_state,
  }));

  return {
    pages,
    pageServices,
    pageServiceAreas,
    services,
    serviceAreas,
    healthChecks,
    domains,
    tools: tools.data ?? [],
    routines,
    contacts,
    pageKeywords,
    pageIssues,
    domainAccounts,
  };
}

/** The single source for every tab of Website Management. */
export function useWebsiteManagement(clientId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: websiteManagementQueryKey(clientId),
    queryFn: () => fetchWebsiteManagement(clientId as string),
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });
}
