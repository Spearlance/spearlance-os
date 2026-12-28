import { useSearchParams } from "react-router-dom";
import { PptReport } from "@/components/pulse/ppt/PptReport";
import { fetchLivePulse } from "@/lib/pulse/live";
import { useState } from "react";
import { PulseCustomerFit } from "@/components/reporting/PulseCustomerFit";
import { PulseSearch } from "@/components/reporting/PulseSearch";
import { useQuery } from "@tanstack/react-query";
import { useClient } from "@/contexts/ClientContext";
import { useUserRole } from "@/hooks/useUserRole";
import { loadWorkspace, loadAccess } from "@/lib/pulse/store";
import { fetchPulseSources } from "@/lib/pulse/sources";
import { sampleData, sampleSettings } from "@/lib/pulse/sample";
import { PulseStudio } from "@/components/pulse/PulseStudio";

export default function Pulse() {
  const { selectedClient: client, loading } = useClient();
  const { isAdmin, isLoading } = useUserRole();
  const [params] = useSearchParams();
  if (loading || isLoading) return <p>Checking access…</p>;
  if (!isAdmin) return <p>Only administrators can manage Pulse.</p>;
  if (!client?.id || client.status !== "active" || client.access_locked) {
    return <p>Select an active, unlocked client to open Pulse.</p>;
  }
  if (params.get("studio") === "1" || (client.name === "PPT4Kids · Pulse demo" && !client.website_url)) {
    return <PilotStudio key={client.id} />;
  }
  return <LivePulse key={client.id} id={client.id} />;
}

function LivePulse({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ["pulse-live", id], queryFn: () => fetchLivePulse(id),
    staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always",
    refetchOnWindowFocus: true, refetchInterval: 15 * 60 * 1000,
  });
  const refresh = <button type="button" className="font-medium underline underline-offset-4"
    disabled={query.isFetching} onClick={() => query.refetch()}>
    {query.isFetching ? "Checking…" : "Refresh"}
  </button>;
  if (query.isError) return <p role="alert">Couldn’t read this client’s active services. {refresh}</p>;
  if (query.isPending) return <p role="status">Reading SpearlanceOS…</p>;
  if (!query.data) return <p>Pulse is unavailable for this client. {refresh}</p>;
  const { report, insights } = query.data;
  // Use the same 28 complete UTC days as the live referral report.
  const ago = (days: number) => new Date(Date.parse(report.asOf) - days * 86400000).toISOString().slice(0, 10);
  return <section className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-sm">
      <span>Admin preview · Read only · Checked {new Date(report.asOf).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
      {refresh}
    </div>
    <PptReport report={report} insights={insights} live customerFit={
      <PulseCustomerFit key={report.asOf} clientId={id} clientName={report.name}
        from={ago(28)} to={ago(1)} allowDraftPreview hideHeading />
    } />
  </section>;
}

// Snapshot approval and delivery stay separate from automatic client reads.
function PilotStudio() {
  const [inspect, setInspect] = useState(false);
  const { selectedClient: client, loading } = useClient();
  const { isAdmin, isLoading } = useUserRole();
  const id = client?.id;
  const pilot = useQuery({
    queryKey: ["pulse", id],
    enabled: !!id && isAdmin,
    staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always",
    queryFn: async () => {
      const workspace = await loadWorkspace(id);
      if (!workspace) return null;
      const sample = client.name === "PPT4Kids · Pulse demo" && !client.website_url;
      const [sources, access] = await Promise.all([
        sample ? Promise.resolve({ data: sampleData, unavailable: [] as string[] }) : fetchPulseSources(id),
        loadAccess(id),
      ]);
      return { ...workspace, ...sources, access, sample,
        settings: sample && !workspace.revision ? sampleSettings : workspace.settings };
    },
  });
  if (loading || isLoading) return <p>Checking access…</p>;
  if (!isAdmin) return <p>Only administrators can manage Pulse.</p>;
  if (!id) return <p>Select a client to open Pulse.</p>;
  if (pilot.isError) return <div role="alert">Couldn’t open Pulse. <button className="underline" onClick={() => pilot.refetch()}>Retry</button></div>;
  if (pilot.isFetching) return <p>Loading Pulse…</p>;
  if (!pilot.data) return <p>Pulse is in pilot. Select the enrolled PPT4Kids account in the sidebar.</p>;
  const today = new Date();
  return (
    <>
      {!pilot.data.sample && (
        <section className="mb-5 space-y-4 rounded-2xl border p-4">
          <button type="button" aria-expanded={inspect} className="text-sm font-semibold underline underline-offset-4"
            onClick={() => setInspect((open) => !open)}>
            {inspect ? "Close search review" : "Review search performance"} · Private, last 90 days
          </button>
          {inspect && (
            <PulseSearch key={id} clientId={id} clientName={client.name}
              from={new Date(today.getTime() - 89 * 86400_000).toISOString().slice(0,10)}
              to={today.toISOString().slice(0,10)} />
          )}
        </section>
      )}
      <PulseStudio key={id} client={id} name={pilot.data.sample ? "PPT4Kids · Sample data" : client.name} {...pilot.data} />
    </>
  );
}
