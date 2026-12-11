import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useClient } from "@/contexts/ClientContext";
import { useRoutineRegistry } from "@/hooks/useWebsiteManagement";
import { FulfillmentGuard } from "@/components/fulfillment/FulfillmentGuard";
import { EditScopeProvider } from "@/components/fulfillment/shared/edit/EditScope";
import { ErrorCard, LoadingCard } from "@/components/fulfillment/shared/states";
import { RoutineRegistry } from "@/components/fulfillment/website/RoutineRegistry";

/**
 * Every routine in the registry, across all modules: the entries shared by
 * all clients and the ones registered for the selected client. It is an
 * inventory. Nothing on this page starts, stops or schedules anything.
 */
function RegistryContent() {
  const { selectedClient } = useClient();
  const clientId = selectedClient?.id;
  const { data, isLoading, isError, refetch, isFetching } = useRoutineRegistry(clientId);

  return (
    <div className="max-w-full space-y-6 p-6">
      <div className="space-y-2">
        <Link to="/fulfillment" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Fulfillment
        </Link>
        <h1 className="text-2xl font-semibold">Automation registry</h1>
        <p className="text-sm text-muted-foreground">
          Every fulfillment routine that has been written down, wherever it runs: the routines shared by all clients, and
          the ones registered only for {selectedClient?.name ?? "the selected client"}.
        </p>
      </div>

      {isLoading && <LoadingCard label="Loading the automation registry" />}
      {!isLoading && (isError || !data) && (
        <ErrorCard title="The automation registry could not be loaded." onRetry={() => refetch()} retrying={isFetching} />
      )}
      {data && (
        <EditScopeProvider clientId={clientId}>
          <RoutineRegistry
            routines={data.routines}
            limited={data.source === "direct"}
            clientName={selectedClient?.name}
            showScope
            emptyText="No routines are registered."
          />
        </EditScopeProvider>
      )}
    </div>
  );
}

export default function AutomationRegistry() {
  return (
    <FulfillmentGuard>
      <RegistryContent />
    </FulfillmentGuard>
  );
}
