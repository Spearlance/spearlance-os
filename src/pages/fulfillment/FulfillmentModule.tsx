import { Link, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useClient } from "@/contexts/ClientContext";
import { useUserRole } from "@/hooks/useUserRole";
import { useFulfillmentModules } from "@/hooks/useFulfillmentModules";
import { FulfillmentGuard } from "@/components/fulfillment/FulfillmentGuard";
import { OpenClickUpBoard } from "@/components/fulfillment/OpenClickUpBoard";
import { BuyerQuestionMap } from "@/components/fulfillment/buyer-questions/BuyerQuestionMap";
import { WorkPanel } from "@/components/fulfillment/work/WorkPanel";
import { cn } from "@/lib/utils";
import { moduleFromSlug, type ModuleDefinition } from "@/lib/fulfillment/modules";
import NotFound from "@/pages/NotFound";

function ModuleContent({ definition }: { definition: ModuleDefinition }) {
  const { selectedClient } = useClient();
  const { isAdmin } = useUserRole();
  const { mapping, isLoading } = useFulfillmentModules(selectedClient?.id);

  const isBuyerQuestions = definition.key === "aeo";

  return (
    <div className={cn("p-6 space-y-6", !isBuyerQuestions && "max-w-5xl")}>
      <Link to="/fulfillment" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4 mr-1" />
        Fulfillment
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{definition.label}</h1>
            <Badge variant="secondary">Active</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{selectedClient?.name}</p>
        </div>
        {!isLoading && <OpenClickUpBoard mapping={mapping} isAdmin={isAdmin} />}
      </div>

      {isBuyerQuestions ? (
        <BuyerQuestionMap clientId={selectedClient?.id} />
      ) : (
        <Card>
          <CardContent className="pt-6 space-y-2 text-sm">
            <p>{definition.summary}</p>
            <p className="text-muted-foreground">
              This module is active for the client. Its working screens have not been built yet, so there is no data to
              show here.
            </p>
          </CardContent>
        </Card>
      )}

      <WorkPanel
        key={`${selectedClient?.id}:${definition.key}`}
        clientId={selectedClient?.id}
        moduleKey={definition.key}
      />
    </div>
  );
}

export default function FulfillmentModule() {
  const { moduleSlug } = useParams<{ moduleSlug: string }>();
  const definition = moduleFromSlug(moduleSlug);

  if (!definition) return <NotFound />;

  return (
    <FulfillmentGuard moduleKey={definition.key}>
      <ModuleContent definition={definition} />
    </FulfillmentGuard>
  );
}
