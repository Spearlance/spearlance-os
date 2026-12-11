import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useClient } from "@/contexts/ClientContext";
import { useFeatureFlags } from "@/contexts/FeatureFlagContext";
import { useUserRole } from "@/hooks/useUserRole";
import { useFulfillmentModules } from "@/hooks/useFulfillmentModules";
import { FULFILLMENT_FLAG, canUseFulfillment, type FulfillmentModuleKey } from "@/lib/fulfillment/modules";

interface FulfillmentGuardProps {
  /** When set, the client must also be entitled to this module. */
  moduleKey?: FulfillmentModuleKey;
  children: ReactNode;
}

function Denied({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex items-center justify-center min-h-[50vh] p-8">
      <Card className="max-w-md w-full">
        <CardContent className="pt-6 text-center space-y-4">
          <Lock className="h-8 w-8 mx-auto text-muted-foreground" />
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{detail}</p>
          <Button asChild variant="outline">
            <Link to="/">Back to Home</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Gate for every /fulfillment route: rollout flag, staff role, a selected
 * client and, for module pages, an active entitlement. This reflects what the
 * database enforces; it is not the enforcement. A direct URL lands here too.
 */
export function FulfillmentGuard({ moduleKey, children }: FulfillmentGuardProps) {
  const { isEnabled, isLoading: flagsLoading } = useFeatureFlags();
  const { role, isLoading: roleLoading } = useUserRole();
  const { selectedClient, loading: clientLoading } = useClient();

  const flagOn = isEnabled(FULFILLMENT_FLAG);
  const roleOk = canUseFulfillment(role);
  const { modules, isLoading: modulesLoading, isError } = useFulfillmentModules(
    selectedClient?.id,
    flagOn && roleOk && !!moduleKey,
  );

  if (flagsLoading || roleLoading || clientLoading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!flagOn || !roleOk) {
    return <Denied title="Page not available" detail="This area is not available for your account." />;
  }

  if (!selectedClient) {
    return <Denied title="No client selected" detail="Choose a client account to see its Fulfillment modules." />;
  }

  if (moduleKey) {
    if (modulesLoading) {
      return (
        <div className="flex items-center justify-center min-h-[50vh]" aria-busy="true">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      );
    }
    const entitled = !isError && modules.some((m) => m.key === moduleKey && m.entitled);
    if (!entitled) {
      return (
        <Denied
          title="Module not active"
          detail={`This module is not active for ${selectedClient.name}. An admin can enable it in Admin, under the client's Fulfillment section.`}
        />
      );
    }
  }

  return <>{children}</>;
}
