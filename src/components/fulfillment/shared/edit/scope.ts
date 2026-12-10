import { createContext, useContext } from "react";

export interface EditScope {
  clientId: string | undefined;
  /**
   * True for a person on the team (an admin or an account manager). It only
   * decides what is shown: the server checks every change again.
   */
  canEdit: boolean;
}

export const READ_ONLY_SCOPE: EditScope = { clientId: undefined, canEdit: false };
export const EditScopeContext = createContext<EditScope>(READ_ONLY_SCOPE);

/** Without a provider above it, a screen is read-only. */
export const useEditScope = () => useContext(EditScopeContext);
