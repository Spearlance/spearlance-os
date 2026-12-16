import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLocalSeo, useRecordRefs } from "@/hooks/useLocalSeo";
import { LoadingCard } from "../shared/states";
import { LoadErrorCard, RecordsOnlyNotice } from "./common";
import { MetricsTab } from "./MetricsTab";
import { PostsTab } from "./PostsTab";
import { ProfilesTab } from "./ProfilesTab";
import { RankingsTab } from "./RankingsTab";

const TABS = [
  ["profiles", "Profiles"],
  ["rankings", "Rankings"],
  ["posts", "Posts"],
  ["metrics", "Monthly figures"],
] as const;

/**
 * Local SEO for one client: Business Profile records, local rank grids, post
 * drafts and monthly figures. Nothing on this screen publishes a post or edits
 * a listing. Measuring a rank grid runs paid Google Maps searches.
 */
export function LocalSeo({ clientId }: { clientId: string | undefined }) {
  const { data, isLoading, isError, error, refetch, isFetching } = useLocalSeo(clientId);
  const refs = useRecordRefs(clientId);
  const [tab, setTab] = useState<string>("profiles");

  return (
    <div className="space-y-4">
      <RecordsOnlyNotice>
        Nothing here changes the live Google Business Profile or publishes a post. Measuring a rank grid runs paid Google Maps
        searches; everything else is stored records.
      </RecordsOnlyNotice>
      {isLoading ? (
        <LoadingCard label="Loading the Local SEO records" />
      ) : isError || !data ? (
        <LoadErrorCard
          title="The Local SEO records could not be loaded."
          error={error}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      ) : (
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList aria-label="Local SEO sections" className="h-auto max-w-full flex-wrap justify-start">
            {TABS.map(([value, label]) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="profiles" className="mt-0">
            <ProfilesTab clientId={clientId} profiles={data.profiles} refs={refs.data} />
          </TabsContent>
          <TabsContent value="rankings" className="mt-0">
            <RankingsTab clientId={clientId} runs={data.rankRuns} profiles={data.profiles} />
          </TabsContent>
          <TabsContent value="posts" className="mt-0">
            <PostsTab clientId={clientId} posts={data.posts} profiles={data.profiles} refs={refs.data} />
          </TabsContent>
          <TabsContent value="metrics" className="mt-0">
            <MetricsTab metrics={data.metrics} profiles={data.profiles} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
