import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLinkedTasks } from "@/hooks/useLinkedTasks";
import { useMonitoredSites, useRoutineRegistry, useWebsiteHealth, useWebsiteManagement } from "@/hooks/useWebsiteManagement";
import { EditScopeProvider } from "../shared/edit/EditScope";
import { useEditScope } from "../shared/edit/scope";
import { ErrorCard, LoadingCard } from "../shared/states";
import { BusinessInfoTab } from "./BusinessInfoTab";
import { DomainsToolsTab } from "./DomainsToolsTab";
import { HealthLogTab } from "./HealthLogTab";
import { RoutinesTab } from "./RoutinesTab";
import { WebsitePagesTab } from "./WebsitePagesTab";

const LINKED_SOURCES = ["website_page", "website_health_check"];

/**
 * Website Management for one client: the page inventory, the Daily Health
 * Log, domains and tools, business information and the register of routines.
 * People on the team can add and correct records; nothing on this screen
 * changes the live website or starts anything.
 */
export function WebsiteManagement({ clientId }: { clientId: string | undefined }) {
  return (
    <EditScopeProvider clientId={clientId}>
      <WebsiteManagementContent clientId={clientId} />
    </EditScopeProvider>
  );
}

function WebsiteManagementContent({ clientId }: { clientId: string | undefined }) {
  const { data, isLoading, isError, refetch, isFetching } = useWebsiteManagement(clientId);
  const linked = useLinkedTasks(clientId, LINKED_SOURCES);
  // Monitoring and the registry come through the Fulfillment API. When it gives no answer, each tab shows what the direct reads loaded.
  const health = useWebsiteHealth(clientId);
  const monitoredSites = useMonitoredSites(clientId);
  const registry = useRoutineRegistry(clientId);
  const [tab, setTab] = useState("pages");
  const { canEdit } = useEditScope();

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
        {canEdit && <TabsTrigger value="business">Business information</TabsTrigger>}
        <TabsTrigger value="routines">Routines</TabsTrigger>
      </TabsList>
      <TabsContent value="pages" className="mt-0">
        <WebsitePagesTab data={data} linked={linked} />
      </TabsContent>
      <TabsContent value="health" className="mt-0">
        <HealthLogTab
          rows={data.healthChecks}
          linked={linked}
          monitoring={{
            loading: health.isLoading || monitoredSites.isLoading,
            health: health.data,
            sites: monitoredSites.data,
          }}
        />
      </TabsContent>
      <TabsContent value="domains" className="mt-0">
        <DomainsToolsTab data={data} />
      </TabsContent>
      {canEdit && (
        <TabsContent value="business" className="mt-0">
          <BusinessInfoTab />
        </TabsContent>
      )}
      <TabsContent value="routines" className="mt-0">
        <RoutinesTab routines={data.routines} registry={{ data: registry.data, isLoading: registry.isLoading }} />
      </TabsContent>
    </Tabs>
  );
}
