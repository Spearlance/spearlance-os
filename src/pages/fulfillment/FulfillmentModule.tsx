import { Link, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useClient } from "@/contexts/ClientContext";
import { useUserRole } from "@/hooks/useUserRole";
import { useClickUpModuleList } from "@/hooks/useClickUpModuleList";
import { useFulfillmentModules } from "@/hooks/useFulfillmentModules";
import { FulfillmentGuard } from "@/components/fulfillment/FulfillmentGuard";
import { OpenClickUpModuleLink } from "@/components/fulfillment/OpenClickUpModuleLink";
import { AiVisibility } from "@/components/fulfillment/ai-visibility/AiVisibility";
import { BusinessAuthorityMap } from "@/components/fulfillment/authority/BusinessAuthorityMap";
import { BuyerQuestionMap } from "@/components/fulfillment/buyer-questions/BuyerQuestionMap";
import { GoogleAds } from "@/components/fulfillment/google-ads/GoogleAds";
import { LocalSeo } from "@/components/fulfillment/local-seo/LocalSeo";
import { SeoWorkbook } from "@/components/fulfillment/seo/SeoWorkbook";
import { WebsiteManagement } from "@/components/fulfillment/website/WebsiteManagement";
import { WorkPanel } from "@/components/fulfillment/work/WorkPanel";
import { cn } from "@/lib/utils";
import { moduleFromSlug, type FulfillmentModuleKey, type ModuleDefinition } from "@/lib/fulfillment/modules";
import NotFound from "@/pages/NotFound";

/** Modules with working screens. Their tables need the full width of the page. */
const BUILT_MODULES: readonly FulfillmentModuleKey[] = ["aeo", "seo", "authority", "website", "ai_visibility", "local_seo", "google_ads"];

function ModuleScreen({ definition, clientId, businessName }: { definition: ModuleDefinition; clientId: string | undefined; businessName?: string }) {
  switch (definition.key) {
    case "aeo":
      return <BuyerQuestionMap clientId={clientId} businessName={businessName} />;
    case "seo":
      return <SeoWorkbook clientId={clientId} />;
    case "authority":
      return <BusinessAuthorityMap clientId={clientId} />;
    case "website":
      return <WebsiteManagement clientId={clientId} />;
    // Local SEO and Google Ads show and record information only. Live collection and
    // any change at Google stay off until access and scope are confirmed.
    // AI Visibility shows recorded answers only; nothing is asked of any AI platform.
    case "ai_visibility":
      return <AiVisibility clientId={clientId} />;
    case "local_seo":
      return <LocalSeo clientId={clientId} />;
    case "google_ads":
      return <GoogleAds clientId={clientId} />;
    default:
      return (
        <Card>
          <CardContent className="pt-6 space-y-2 text-sm">
            <p>{definition.summary}</p>
            <p className="text-muted-foreground">
              This module is active for the client. Its working screens have not been built yet, so there is no data
              to show here.
            </p>
          </CardContent>
        </Card>
      );
  }
}

function ModuleContent({ definition }: { definition: ModuleDefinition }) {
  const { selectedClient } = useClient();
  const { isAdmin } = useUserRole();
  const { mapping, isLoading } = useFulfillmentModules(selectedClient?.id);
  // If the list cannot be read, the link falls back to the client's folder.
  const { list, isLoading: listLoading } = useClickUpModuleList(selectedClient?.id, definition.key);

  const isBuilt = BUILT_MODULES.includes(definition.key);

  return (
    <div className={cn("p-6 space-y-6", !isBuilt && "max-w-5xl")}>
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
        {!isLoading && !listLoading && (
          <OpenClickUpModuleLink
            mapping={mapping}
            list={list}
            clientName={selectedClient?.name}
            moduleLabel={definition.label}
            isAdmin={isAdmin}
          />
        )}
      </div>

      <ModuleScreen definition={definition} clientId={selectedClient?.id} businessName={selectedClient?.name} />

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
