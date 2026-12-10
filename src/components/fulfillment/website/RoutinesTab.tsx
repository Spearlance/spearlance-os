import type { RoutineRegistryData } from "@/hooks/useWebsiteManagement";
import { parseRoutines, type RoutineRow } from "@/lib/fulfillment/website";
import { useEditScope } from "../shared/edit/scope";
import { LoadingCard } from "../shared/states";
import { RoutineRegistry } from "./RoutineRegistry";

interface Props {
  /** The older register as read straight from its table. Used when the registry gave no answer. */
  routines: RoutineRow[];
  /** The registry through the Fulfillment API. */
  registry?: { data: RoutineRegistryData | undefined; isLoading: boolean };
}

/**
 * The registry entries of the Website module and of this client. It is an
 * inventory: there is nothing here that starts, stops or approves a routine.
 */
export function RoutinesTab({ routines, registry }: Props) {
  const { clientId } = useEditScope();
  if (registry?.isLoading) return <LoadingCard label="Loading the routine registry" />;

  const loaded = registry?.data;
  const rows = loaded
    ? loaded.routines.filter((r) => r.moduleKey === "website" || (!!clientId && r.clientId === clientId))
    : parseRoutines(routines);

  return (
    <RoutineRegistry
      routines={rows}
      limited={!loaded || loaded.source === "direct"}
      defaultModule="website"
      emptyText="No routines are registered for this module or client."
    />
  );
}
