import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useClient } from "@/contexts/ClientContext";
import { useUserRole } from "@/hooks/useUserRole";
import { useFulfillmentModules } from "@/hooks/useFulfillmentModules";
import { FulfillmentGuard } from "@/components/fulfillment/FulfillmentGuard";
import { OpenClickUpBoard } from "@/components/fulfillment/OpenClickUpBoard";
import { STATE_LABELS, modulePath } from "@/lib/fulfillment/modules";

function OverviewContent() {
  const { selectedClient } = useClient();
  const { isAdmin } = useUserRole();
  const { modules, activeModules, mapping, isLoading, isError } = useFulfillmentModules(selectedClient?.id);

  // Admins also see what is not active, so they know what can be enabled.
  const inactive = isAdmin ? modules.filter((m) => !m.entitled) : [];

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Fulfillment</h1>
          <p className="text-sm text-muted-foreground">
            Services Spearlance delivers for {selectedClient?.name}.
          </p>
        </div>
        {!isLoading && !isError && <OpenClickUpBoard mapping={mapping} isAdmin={isAdmin} />}
      </div>

      {isLoading && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      )}

      {isError && (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Fulfillment modules could not be loaded. Reload the page; if it keeps failing, report it.
          </CardContent>
        </Card>
      )}

      {!isLoading && !isError && activeModules.length === 0 && (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            No Fulfillment modules are active for this client.{" "}
            {isAdmin
              ? "Enable them in Admin, under this client's Fulfillment section."
              : "An admin can enable them."}
          </CardContent>
        </Card>
      )}

      {activeModules.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {activeModules.map((m) => (
            <Link key={m.key} to={modulePath(m.key)} className="group focus:outline-none">
              <Card className="h-full transition-colors group-hover:border-primary group-focus-visible:border-primary">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex items-center justify-between gap-2">
                    {m.label}
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <p className="text-sm text-muted-foreground">{m.summary}</p>
                  <Badge variant="secondary">Active</Badge>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <p className="text-sm">
        <Link
          to="/fulfillment/automations"
          className="inline-flex items-center gap-1 text-primary underline underline-offset-2"
        >
          Automation registry
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <span className="ml-2 text-muted-foreground">
          An inventory of the routines behind these services. Nothing can be started from it.
        </span>
      </p>

      {inactive.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Not active (visible to admins only)</h2>
          <ul className="divide-y rounded-md border">
            {inactive.map((m) => (
              <li key={m.key} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                <span>{m.label}</span>
                <Badge variant="outline">
                  {!m.isAvailable && m.state === "not_configured"
                    ? "Not offered yet"
                    : m.state === "active"
                      ? "Outside its dates"
                      : STATE_LABELS[m.state]}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function FulfillmentOverview() {
  return (
    <FulfillmentGuard>
      <OverviewContent />
    </FulfillmentGuard>
  );
}
