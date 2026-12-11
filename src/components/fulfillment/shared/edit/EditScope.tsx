import { useMemo, type ReactNode } from "react";
import { useUserRole } from "@/hooks/useUserRole";
import { canUseFulfillment } from "@/lib/fulfillment/modules";
import { EditScopeContext, type EditScope } from "./scope";

/** For tests and for screens that already know the answer. */
export function EditScopeValue({ value, children }: { value: EditScope; children: ReactNode }) {
  return <EditScopeContext.Provider value={value}>{children}</EditScopeContext.Provider>;
}

/** Placed once at the top of a module screen. Add, Edit, verification and history appear below it for people only. */
export function EditScopeProvider({ clientId, children }: { clientId: string | undefined; children: ReactNode }) {
  const { role } = useUserRole();
  const value = useMemo(() => ({ clientId, canEdit: !!clientId && canUseFulfillment(role) }), [clientId, role]);
  return <EditScopeContext.Provider value={value}>{children}</EditScopeContext.Provider>;
}
