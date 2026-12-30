import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Activity, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PulseSearch } from "@/components/reporting/PulseSearch";
import { pulseAccountId } from "@/lib/pulseLink";

const ranges = ["30 days", "90 days", "YTD", "All time"] as const;
type Period = (typeof ranges)[number];

function reportDates(period: Period) {
  const to = new Date().toISOString().slice(0, 10);
  const days = period === "30 days" ? 30 : 90;
  const from = period === "All time" ? "2000-01-01" : period === "YTD" ? to.slice(0, 4) + "-01-01" :
    new Date(Date.parse(to) - days * 86400000).toISOString().slice(0, 10);
  return { from, to };
}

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
  const [period, setPeriod] = useState<Period>("90 days");
  const { from, to } = reportDates(period);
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

  return <div className="min-h-screen bg-muted/40 text-foreground">
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Activity aria-hidden className="h-6 w-6 text-teal-700 dark:text-teal-300" />Pulse
        </h1>
        <button type="button" className="flex items-center gap-2 text-sm font-medium"
          onClick={() => void supabase.auth.signOut({ scope: "local" })}>
          <LogOut aria-hidden className="h-4 w-4" />Sign out
        </button>
      </div>
    </header>
    <main className="mx-auto max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
      {account.isPending ? <p role="status">Opening dashboard…</p> : account.isError ? <Denied /> : <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="min-w-0 break-words text-xl font-semibold tracking-tight sm:text-2xl">{account.data}</h2>
          <div role="group" aria-label="Report dates" className="flex flex-wrap gap-1 rounded-lg border bg-card p-1 text-xs sm:text-sm">
            {ranges.map(item => <button key={item} type="button" aria-pressed={item === period}
              className={"rounded-md px-2 py-2 font-medium sm:px-3 " + (item === period
                ? "bg-teal-800 text-white" : "hover:bg-muted")} onClick={() => setPeriod(item)}>{item}</button>)}
          </div>
        </div>
        <PulseSearch key={clientId + from + to} clientView clientId={clientId} clientName={account.data} from={from} to={to} />
      </>}
    </main>
  </div>;
}
