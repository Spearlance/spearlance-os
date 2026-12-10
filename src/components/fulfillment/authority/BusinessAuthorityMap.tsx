import { useAuthorityMap } from "@/hooks/useAuthorityMap";
import { useLinkedTasks } from "@/hooks/useLinkedTasks";
import { EmptyCard, ErrorCard, LoadingCard } from "../shared/states";
import { AuthorityMapSection } from "./AuthorityMapSection";
import { AuthorityRecords } from "./AuthorityRecords";

const LINKED_SOURCES = ["authority_opportunity"];

/**
 * Read-only Business Authority Map for one client: the relationship map, the
 * same records as a table, and one tab per kind of record behind it.
 * Nothing on this screen changes data.
 */
export function BusinessAuthorityMap({ clientId }: { clientId: string | undefined }) {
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
    return <EmptyCard>No authority records for this client yet.</EmptyCard>;
  }

  return (
    <div className="space-y-8">
      <AuthorityMapSection graph={data.graph} />
      <AuthorityRecords data={data} linked={linked} />
    </div>
  );
}
