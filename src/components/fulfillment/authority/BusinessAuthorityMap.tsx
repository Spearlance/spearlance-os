import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuthorityMap } from "@/hooks/useAuthorityMap";
import { useExpertsEnabled } from "@/hooks/useExperts";
import { useLinkedTasks } from "@/hooks/useLinkedTasks";
import { useEffect, useState } from "react";
import { EditScopeProvider } from "../shared/edit/EditScope";
import { AddButton } from "../shared/edit/RecordTools";
import { EmptyCard, ErrorCard, LoadingCard } from "../shared/states";
import { EntityForm } from "./AuthorityForms";
import { AuthorityMapSection } from "./AuthorityMapSection";
import { AuthorityRecords } from "./AuthorityRecords";
import { ExpertsView } from "./experts/ExpertsView";
import { PitchesView } from "./pitches/PitchesView";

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

function useMapUpdateAvailable() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const selector = 'script[type="module"][src^="/assets/"]';
    const current = document.querySelector(selector)?.getAttribute("src");
    if (!current || available) return;
    const controller = new AbortController();
    let lastCheck = 0;
    const check = async () => {
      if (document.hidden || Date.now() - lastCheck < 60000) return;
      lastCheck = Date.now();
      try {
        const response = await fetch("/index.html", { cache: "no-store", signal: controller.signal });
        if (!response.ok || response.redirected) return;
        const page = new DOMParser().parseFromString(await response.text(), "text/html");
        const latest = page.querySelector(selector)?.getAttribute("src");
        if (latest && latest !== current && !controller.signal.aborted) setAvailable(true);
      } catch {
        // An offline or suspended tab can keep using the loaded map.
      }
    };
    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [available]);
  return available;
}

function BusinessAuthorityMapContent({ clientId }: { clientId: string | undefined }) {
  const { data, isLoading, isError, refetch, isFetching } = useAuthorityMap(clientId);
  const updateAvailable = useMapUpdateAvailable();
  const linked = useLinkedTasks(clientId, LINKED_SOURCES);
  const expertsEnabled = useExpertsEnabled();
  const [view, setView] = useState("map");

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

  const overview = (
    <div className="space-y-8">
      {updateAvailable && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted p-3 text-sm">
          <span>A newer version of SpearlanceOS is available. Save any edits before reloading.</span>
          <button type="button" className="min-h-11 px-3 font-medium underline" onClick={() => window.location.reload()}>Reload map</button>
        </div>
      )}
      {data.reviewsUnavailable && (
        <p role="status" className="text-sm text-muted-foreground">
          AI checks could not be loaded. Some confirmed records may appear open.{" "}
          <button type="button" className="underline" disabled={isFetching} onClick={() => refetch()}>Retry</button>
        </p>
      )}
      <AuthorityMapSection key={clientId} graph={data.graph} />
      <AuthorityRecords data={data} linked={linked} expertForms={expertsEnabled} />
    </div>
  );
  // With the flag off the screen is exactly what it was before the Experts view.
  if (!expertsEnabled) return overview;

  return (
    <Tabs value={view} onValueChange={setView} className="space-y-6">
      <TabsList aria-label="Authority views">
        <TabsTrigger value="map">Map and records</TabsTrigger>
        <TabsTrigger value="experts">Experts</TabsTrigger>
        <TabsTrigger value="pitches">Pitches</TabsTrigger>
      </TabsList>
      <TabsContent value="map" className="mt-0">
        {overview}
      </TabsContent>
      <TabsContent value="experts" className="mt-0">
        <ExpertsView clientId={clientId} />
      </TabsContent>
      <TabsContent value="pitches" className="mt-0">
        <PitchesView clientId={clientId} />
      </TabsContent>
    </Tabs>
  );
}
