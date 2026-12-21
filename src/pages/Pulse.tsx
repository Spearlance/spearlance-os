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
  return <PulseStudio key={id} client={id} name={pilot.data.sample ? "PPT4Kids · Sample data" : client.name} {...pilot.data} />;
}
