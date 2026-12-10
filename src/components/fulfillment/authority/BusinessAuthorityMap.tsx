import { useAuthorityMap } from "@/hooks/useAuthorityMap";
import { useLinkedTasks } from "@/hooks/useLinkedTasks";
import { useState } from "react";
import { EditScopeProvider } from "../shared/edit/EditScope";
import { AddButton } from "../shared/edit/RecordTools";
import { EmptyCard, ErrorCard, LoadingCard } from "../shared/states";
import { EntityForm } from "./AuthorityForms";
import { AuthorityMapSection } from "./AuthorityMapSection";
import { AuthorityRecords } from "./AuthorityRecords";

const LINKED_SOURCES = ["authority_opportunity"];

/** With nothing recorded there is no table to add from, so the business itself is added here first. */
function EmptyAuthorityMap() {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-3">
      <EmptyCard>No authority records for this client yet.</EmptyCard>
      <AddButton label="Add entity" onClick={() => setAdding(true)} />
      {adding && <EntityForm onOpenChange={setAdding} />}
    </div>
  );
}

/**
 * Business Authority Map for one client: the relationship map, the same
 * records as a table, and one tab per kind of record behind it. People on the
 * team can add and correct entities, profiles and opportunities.
 */
export function BusinessAuthorityMap({ clientId }: { clientId: string | undefined }) {
  return (
    <EditScopeProvider clientId={clientId}>
      <BusinessAuthorityMapContent clientId={clientId} />
    </EditScopeProvider>
  );
}

function BusinessAuthorityMapContent({ clientId }: { clientId: string | undefined }) {
  const { data, isLoading, isError, refetch, isFetching } = useAuthorityMap(clientId);
  const linked = useLinkedTasks(clientId, LINKED_SOURCES);

  if (isLoading) return <LoadingCard label="Loading the authority map" />;
  if (isError || !data) {
    return <ErrorCard title="The authority map could not be loaded." onRetry={() => refetch()} retrying={isFetching} />;
  }

  const recordCount =
    data.entities.length +
    data.profiles.length +
    data.memberships.length +
    data.credentials.length +
    data.citations.length +
    data.mapsListings.length +
    data.mediaFeatures.length +
    data.projects.length +
    data.reviews.length +
    data.backlinks.length +
    data.baselines.length +
    data.opportunities.length;
  if (recordCount === 0 && data.graph.nodes.length === 0) {
    return <EmptyAuthorityMap />;
  }

  return (
    <div className="space-y-8">
      <AuthorityMapSection graph={data.graph} />
      <AuthorityRecords data={data} linked={linked} />
    </div>
  );
}
