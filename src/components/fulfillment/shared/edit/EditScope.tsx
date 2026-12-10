import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useUserRole } from "@/hooks/useUserRole";
import { canUseFulfillment } from "@/lib/fulfillment/modules";

export interface EditScope {
  clientId: string | undefined;
  /**
   * True for a person on the team (an admin or an account manager). It only
   * decides what is shown: the server checks every change again.
   */
  canEdit: boolean;
}

const READ_ONLY: EditScope = { clientId: undefined, canEdit: false };
const EditScopeContext = createContext<EditScope>(READ_ONLY);

/** Without a provider above it, a screen is read-only. */
export const useEditScope = () => useContext(EditScopeContext);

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
