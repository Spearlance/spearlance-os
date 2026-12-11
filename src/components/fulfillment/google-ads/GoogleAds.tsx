import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useGoogleAds } from "@/hooks/useGoogleAds";
import { useRecordRefs } from "@/hooks/useLocalSeo";
import { useUserRole } from "@/hooks/useUserRole";
import { LoadingCard } from "../shared/states";
import { LoadErrorCard, RecordsOnlyNotice } from "../local-seo/common";
import { AccountTab } from "./AccountTab";
import { CampaignsTab } from "./CampaignsTab";
import { PerformanceTab } from "./PerformanceTab";
import { ProposalsTab } from "./ProposalsTab";

const TABS = [
  ["account", "Account"],
  ["campaigns", "Campaigns"],
  ["performance", "Performance"],
  ["changes", "Proposed changes"],
] as const;

/**
 * Google Ads for one client: account and campaign records, recorded daily
 * figures and proposed changes. Stored records only: nothing on this screen
 * changes a campaign or a budget, spends money or contacts Google Ads.
 */
export function GoogleAds({ clientId }: { clientId: string | undefined }) {
  const { data, isLoading, isError, error, refetch, isFetching } = useGoogleAds(clientId);
  const refs = useRecordRefs(clientId);
  // Deciding a change is for people on the Spearlance team; the server checks this again.
  const { isAdminOrFMM } = useUserRole();
  const [tab, setTab] = useState<string>("account");

  return (
    <div className="space-y-4">
      <RecordsOnlyNotice>
        Records only. Nothing here changes the live Google Ads account, a campaign, a budget or a bid.
      </RecordsOnlyNotice>
      {isLoading ? (
        <LoadingCard label="Loading the Google Ads records" />
      ) : isError || !data ? (
        <LoadErrorCard
          title="The Google Ads records could not be loaded."
          error={error}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      ) : (
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList aria-label="Google Ads sections" className="h-auto max-w-full flex-wrap justify-start">
            {TABS.map(([value, label]) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="account" className="mt-0">
            <AccountTab clientId={clientId} accounts={data.accounts} />
          </TabsContent>
          <TabsContent value="campaigns" className="mt-0">
            <CampaignsTab clientId={clientId} campaigns={data.campaigns} accounts={data.accounts} refs={refs.data} />
          </TabsContent>
          <TabsContent value="performance" className="mt-0">
            <PerformanceTab clientId={clientId} campaigns={data.campaigns} />
          </TabsContent>
          <TabsContent value="changes" className="mt-0">
            <ProposalsTab
              clientId={clientId}
              proposals={data.proposals}
              accounts={data.accounts}
              campaigns={data.campaigns}
              canDecide={isAdminOrFMM}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
