import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import {
  applyAuthorityReviews,
  parseAuthorityGraph,
  type AuthorityMapRaw,
  type BacklinkRow,
  type BaselineRow,
  type CitationRow,
  type CredentialRow,
  type EntityRow,
  type MapsListingRow,
  type MediaFeatureRow,
  type MembershipRow,
  type OpportunityRow,
  type ProfileRow,
  type ProjectRow,
  type ReviewRow,
} from "@/lib/fulfillment/authority";

// Narrow overload for this new read until the generated database types catch up.
const reviewClient = supabase as typeof supabase & {
  rpc(name: "fulfillment_authority_ai_reviews", args: { _client_id: string }): PromiseLike<{ data: unknown; error: unknown }>;
};

async function fetchReviews(clientId: string): Promise<unknown> {
  try {
    const { data, error } = await reviewClient.rpc("fulfillment_authority_ai_reviews", { _client_id: clientId });
    return error ? null : data;
  } catch {
    // A missing or unavailable reviews RPC leaves the original records usable.
    return null;
  }
}

export const authorityMapQueryKey = (clientId: string | undefined) => ["fulfillment", clientId, "authority-map"] as const;

/**
 * Everything the Business Authority Map shows for one client, read-only.
 * The relationship map comes from one database function that runs with the
 * signed-in user's own rights; the record tables are read directly. Every
 * query is filtered by client_id and RLS decides what comes back.
 */
export async function fetchAuthorityMap(clientId: string): Promise<AuthorityMapRaw> {
  const [
    graph,
    receipts,
    entities,
    profiles,
    memberships,
    credentials,
    citations,
    mapsListings,
    mediaFeatures,
    projects,
    reviews,
    backlinks,
    baselines,
    opportunities,
  ] = await Promise.all([
    supabase.rpc("fulfillment_authority_graph", { _client_id: clientId }),
    fetchReviews(clientId),
    fetchAllRows<EntityRow>((from, to) =>
      supabase
        .from("authority_entities")
        .select("*")
        .eq("client_id", clientId)
        .order("is_primary", { ascending: false })
        .order("name")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<ProfileRow>((from, to) =>
      supabase
        .from("authority_entity_profiles")
        .select("*")
        .eq("client_id", clientId)
        .order("platform_name")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<MembershipRow>((from, to) =>
      supabase
        .from("authority_memberships")
        .select("*")
        .eq("client_id", clientId)
        .order("organization")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<CredentialRow>((from, to) =>
      supabase
        .from("authority_credentials")
        .select("*")
        .eq("client_id", clientId)
        .order("credential_name")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<CitationRow>((from, to) =>
      supabase
        .from("business_citations")
        .select("*")
        .eq("client_id", clientId)
        .order("directory_platform")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<MapsListingRow>((from, to) =>
      supabase
        .from("maps_listings")
        .select("*")
        .eq("client_id", clientId)
        .order("is_client", { ascending: false })
        .order("listed_business_name")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<MediaFeatureRow>((from, to) =>
      supabase
        .from("media_features")
        .select("*")
        .eq("client_id", clientId)
        .order("published_date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<ProjectRow>((from, to) =>
      supabase
        .from("authority_projects")
        .select("*")
        .eq("client_id", clientId)
        .order("completion_date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<ReviewRow>((from, to) =>
      supabase
        .from("authority_reviews")
        .select("*")
        .eq("client_id", clientId)
        .order("published_date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<BacklinkRow>((from, to) =>
      supabase
        .from("backlinks")
        .select("*")
        .eq("client_id", clientId)
        .order("referring_domain")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<BaselineRow>((from, to) =>
      supabase
        .from("authority_baselines")
        .select("*")
        .eq("client_id", clientId)
        .order("reporting_month", { ascending: false })
        .order("metric_name")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<OpportunityRow>((from, to) =>
      supabase
        .from("authority_opportunities")
        .select("*")
        .eq("client_id", clientId)
        .order("first_discovered_on", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);

  if (graph.error) throw graph.error;

  const data: AuthorityMapRaw = {
    graph: parseAuthorityGraph(graph.data),
    reviewsUnavailable: receipts === null,
    entities,
    profiles,
    memberships,
    credentials,
    citations,
    mapsListings,
    mediaFeatures,
    projects,
    reviews,
    backlinks,
    baselines,
    opportunities,
  };
  return applyAuthorityReviews(data, receipts);
}

/** The single source for the map, its table and every record tab. */
export function useAuthorityMap(clientId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: authorityMapQueryKey(clientId),
    queryFn: () => fetchAuthorityMap(clientId as string),
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });
}
