import { useQuery } from "@tanstack/react-query";
import { fetchApiSection, useFulfillmentWrite } from "@/hooks/useLocalSeo";
import { MAX_RANGE_DAYS, rangeBounds } from "@/lib/fulfillment/googleAds";
import type { AdsAccount, AdsCampaign, AdsChangeProposal, AdsSnapshot, GoogleAdsData } from "@/lib/fulfillment/googleAds";

export const googleAdsQueryKey = (clientId: string | undefined) => ["fulfillment", clientId, "google-ads"] as const;

export async function fetchGoogleAds(clientId: string): Promise<GoogleAdsData> {
  const section = <T,>(name: string) => fetchApiSection<T>("get_google_ads", { client_id: clientId, section: name }, name);
  const [accounts, campaigns, proposals] = await Promise.all([
    section<AdsAccount>("accounts"),
    section<AdsCampaign>("campaigns"),
    section<AdsChangeProposal>("change_proposals"),
  ]);
  return { accounts, campaigns, proposals };
}

/** Accounts, campaigns and proposed changes for one client: stored records only. */
export function useGoogleAds(clientId: string | undefined) {
  return useQuery({
    queryKey: googleAdsQueryKey(clientId),
    queryFn: () => fetchGoogleAds(clientId as string),
    enabled: !!clientId,
    staleTime: 60 * 1000,
    retry: false,
  });
}

/**
 * The daily rows of the last 90 days up to `today`, read once. The shorter
 * ranges are cut from the same rows on screen. Up to 100 pages (20,000 rows).
 */
export function useAdsMetrics(clientId: string | undefined, today: string, enabled = true) {
  const { from, to } = rangeBounds(today, MAX_RANGE_DAYS);
  return useQuery({
    queryKey: [...googleAdsQueryKey(clientId), "metrics", from, to] as const,
    queryFn: () =>
      fetchApiSection<AdsSnapshot>(
        "get_google_ads",
        { client_id: clientId as string, section: "metrics", from, to },
        "metrics",
        100,
      ),
    enabled: enabled && !!clientId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export const useSaveAdsAccount = (clientId: string | undefined) =>
  useFulfillmentWrite<{ account: AdsAccount; created: boolean }>("upsert_ads_account", googleAdsQueryKey(clientId));

export const useSaveAdsCampaign = (clientId: string | undefined) =>
  useFulfillmentWrite<{ campaign: AdsCampaign; created: boolean }>("upsert_ads_campaign", googleAdsQueryKey(clientId));

export const useProposeAdsChange = (clientId: string | undefined) =>
  useFulfillmentWrite<{ proposal: AdsChangeProposal; created: boolean }>("propose_ads_change", googleAdsQueryKey(clientId));

type ProposalResult = { proposal: AdsChangeProposal; changed: boolean };

export const useDecideAdsChange = (clientId: string | undefined) =>
  useFulfillmentWrite<ProposalResult>("decide_ads_change", googleAdsQueryKey(clientId));

export const useCancelAdsChange = (clientId: string | undefined) =>
  useFulfillmentWrite<ProposalResult>("cancel_ads_change", googleAdsQueryKey(clientId));

export const useRecordAdsChangeApplied = (clientId: string | undefined) =>
  useFulfillmentWrite<ProposalResult>("record_ads_change_applied", googleAdsQueryKey(clientId));
