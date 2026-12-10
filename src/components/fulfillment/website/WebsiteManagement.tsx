import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLinkedTasks } from "@/hooks/useLinkedTasks";
import { useWebsiteManagement } from "@/hooks/useWebsiteManagement";
import { ErrorCard, LoadingCard } from "../shared/states";
import { DomainsToolsTab } from "./DomainsToolsTab";
import { HealthLogTab } from "./HealthLogTab";
import { RoutinesTab } from "./RoutinesTab";
import { WebsitePagesTab } from "./WebsitePagesTab";

const LINKED_SOURCES = ["website_page", "website_health_check"];

/**
 * Read-only Website Management for one client: the page inventory, the Daily
 * Health Log, domains and tools, and the register of routines. Nothing on
 * this screen changes data or starts anything.
 */
export function WebsiteManagement({ clientId }: { clientId: string | undefined }) {
  const { data, isLoading, isError, refetch, isFetching } = useWebsiteManagement(clientId);
  const linked = useLinkedTasks(clientId, LINKED_SOURCES);
  const [tab, setTab] = useState("pages");

  if (isLoading) return <LoadingCard label="Loading website management" />;
  if (isError || !data) {
    return <ErrorCard title="Website management could not be loaded." onRetry={() => refetch()} retrying={isFetching} />;
  }

  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      <TabsList aria-label="Website management sections" className="h-auto max-w-full flex-wrap justify-start">
        <TabsTrigger value="pages">Pages</TabsTrigger>
        <TabsTrigger value="health">Daily Health Log</TabsTrigger>
        <TabsTrigger value="domains">Domains &amp; tools</TabsTrigger>
        <TabsTrigger value="routines">Routines</TabsTrigger>
      </TabsList>
      <TabsContent value="pages" className="mt-0">
        <WebsitePagesTab data={data} linked={linked} />
      </TabsContent>
      <TabsContent value="health" className="mt-0">
        <HealthLogTab rows={data.healthChecks} linked={linked} />
      </TabsContent>
      <TabsContent value="domains" className="mt-0">
        <DomainsToolsTab data={data} />
      </TabsContent>
      <TabsContent value="routines" className="mt-0">
        <RoutinesTab routines={data.routines} />
      </TabsContent>
    </Tabs>
  );
}
