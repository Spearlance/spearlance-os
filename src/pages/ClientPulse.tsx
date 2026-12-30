import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PptReport } from "@/components/pulse/ppt/PptReport";
import { supabase } from "@/integrations/supabase/client";
import { readDashboard } from "@/lib/pulse/clientDashboard";
import { pulseAccountId } from "@/lib/pulseLink";

function Denied() {
  return <p role="alert" className="mx-auto max-w-lg p-8 text-center text-sm">
    This dashboard isn’t available to your account. Sign in with the email address that has access or contact Spearlance.
  </p>;
}

export default function ClientPulse() {
  const clientId = pulseAccountId(useParams().clientId);
  const [viewer, setViewer] = useState<string | null>();
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setViewer(session?.user.id ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);
  if (!clientId) return <Denied />;
  if (viewer === undefined) return <p role="status" className="p-6 text-center">Checking access…</p>;
  if (!viewer) return <Navigate replace to={"/auth?after=pulse&client=" + clientId} />;
  return <PrivateReport key={viewer + "/" + clientId} clientId={clientId} />;
}

// Never reuse staff or other viewers' cached data in the client dashboard.
function PrivateReport({ clientId }: { clientId: string }) {
  const [cache] = useState(() => new QueryClient({defaultOptions: {queries: {retry: false, gcTime: 0}}}));
  useEffect(() => () => cache.clear(), [cache]);
  return <QueryClientProvider client={cache}><Dashboard clientId={clientId} /></QueryClientProvider>;
}

function Dashboard({ clientId }: { clientId: string }) {
  const account = useQuery({
    queryKey: ["pulse-client-account", clientId],
    refetchOnWindowFocus: "always", refetchInterval: 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await (supabase as SupabaseClient).rpc("pulse_client_account",
        { p_client_id: clientId }).abortSignal(signal);
      if (error || data?.client !== clientId || typeof data.name !== "string" || !data.name.trim()) {
        throw new Error("Access unavailable");
      }
      return data.name as string;
    },
  });

  const dashboard = useQuery({
    queryKey: ["pulse-client-dashboard", clientId, account.data],
    enabled: account.isSuccess, staleTime: 0,
    refetchOnWindowFocus: "always", refetchInterval: 60_000,
    queryFn: ({ signal }) => readDashboard(clientId, account.data!, signal),
  });
  const signOut = () => void supabase.auth.signOut({ scope: "local" });
  if (account.isError) return <div className="p-6 text-center"><Denied />
    <button type="button" className="underline" onClick={signOut}>Sign out</button>
  </div>;
  if (account.isPending || dashboard.isPending) return <p role="status" className="p-6 text-center">Opening dashboard…</p>;
  if (dashboard.isError) return <div role="alert" className="space-x-4 p-6 text-center">
    <p>Pulse is unavailable for this account. Try again or check access.</p>
    <button type="button" className="underline" onClick={() => void dashboard.refetch()}>Retry</button>
    <button type="button" className="underline" onClick={signOut}>Sign out</button>
  </div>;
  return <PptReport dashboard={dashboard.data} signOut={signOut}
    updating={dashboard.isFetching} refresh={() => void dashboard.refetch()} />;
}
