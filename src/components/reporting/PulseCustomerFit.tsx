import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CustomerFitGraph } from "@/components/fulfillment/buyer-questions/CustomerFitGraph";
import { supabase } from "@/integrations/supabase/client";
import type { PulseRange } from "@/lib/pulseSearch";

type Props = PulseRange & { clientName: string; hideHeading?: boolean; allowDraftPreview?: boolean };
type Situation = {
  id: string;
  service: string;
  segment: string | null;
  situation: string;
  confirmed: boolean;
  answers: number | null;
};

const validText = (value: unknown): value is string => typeof value === "string" && !!value.trim();

// Reconstruct the exact client projection. Never carry staff fields into the
// React Query cache, report snapshots or the graph.
function readMap(value: unknown, range: PulseRange): Situation[] {
  const data = value as Record<string, unknown> | null;
  if (!data || data.client !== range.clientId || data.from !== range.from || data.to !== range.to ||
      !Array.isArray(data.rows)) throw new Error("Invalid map scope");
  const ids = new Set<string>();
  return data.rows.map(row => {
    if (!row || !validText(row.id) || ids.has(row.id) || !validText(row.service) ||
        !validText(row.situation) || !(row.segment === null || validText(row.segment)) ||
        typeof row.confirmed !== "boolean" ||
        !(row.answers === null || (Number.isSafeInteger(row.answers) && row.answers >= 0))) {
      throw new Error("Invalid map row");
    }
    ids.add(row.id);
    return { id: row.id, service: row.service, situation: row.situation,
      segment: row.segment, confirmed: row.confirmed, answers: row.answers };
  });
}

function MapDetail({ rows, clientName, from, to }: Props & { rows: Situation[] }) {
  const [id, setId] = useState<string | null>(null);
  const selected = rows.find(row => row.id === id);
  const detail = useRef<HTMLDivElement>(null);
  return <>
    <p className="text-sm text-muted-foreground">
      Explore who each service can help. Situations marked “To confirm” are drafts for your review.
    </p>
    <CustomerFitGraph businessName={clientName} rows={rows} selectedId={id}
      onSelect={next => {
        setId(next);
        requestAnimationFrame(() => {
          detail.current?.focus({ preventScroll: true });
          // Keep details above the live report's fixed mobile navigation.
          detail.current?.scrollIntoView?.({ block: "center" });
        });
      }} />
    {selected && <div tabIndex={-1} ref={detail} role="region" aria-label="Situation details"
      className="space-y-2 break-words rounded-lg border bg-muted/30 p-4 text-sm focus-visible:ring-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{selected.service}</span>
        <span className={selected.confirmed ? "text-emerald-700" : "text-amber-800"}>
          {selected.confirmed ? "Owner confirmed" : "Draft · To confirm"}
        </span>
      </div>
      {selected.segment && <p className="text-muted-foreground">{selected.segment}</p>}
      <p>{selected.situation}</p>
      {!selected.confirmed && <p>Would you take this work? Tell your team what makes it a good fit or when you’d suggest another option.</p>}
      <p className="text-xs text-muted-foreground">
        {selected.answers === null ? "No active AI test is available for this situation." :
          selected.answers === 0 ? <>Test linked · No usable AI answers from {from} to {to}.</> :
          <>Tested · {selected.answers.toLocaleString("en-US")} usable AI {selected.answers === 1 ? "answer" : "answers"} from {from} to {to}.
            {" "}An answer count alone does not show whether the business was recommended.</>}
      </p>
    </div>}
  </>;
}

// A deliberate admin-only preview inside a signed-in report. Query only after
// a click and through the same RLS as client setup. Keep the preview separate from shared results.
function SetupPreview(props: Props) {
  const [open, setOpen] = useState(false);
  const preview = useQuery({
    queryKey: ["pulse-setup-preview", props.clientId],
    enabled: open,
    retry: false, gcTime: 0, staleTime: 0,
    queryFn: async ({ signal }) => {
      const db = supabase as SupabaseClient;
      const { data, error } = await db.from("customer_fit_scenarios")
        .select("client_id,service,segment,situation,verified_at")
        .eq("client_id", props.clientId).order("service").order("id").abortSignal(signal);
      if (error || !data || data.some(row => row.client_id !== props.clientId)) throw new Error("Unavailable");
      return data.map((row, index): Situation => ({
        id: String(index + 1), service: row.service, situation: row.situation,
        segment: row.segment?.trim() || null, confirmed: !!row.verified_at, answers: null,
      }));
    },
  });
  return <div className="space-y-3">
    <button type="button" className="text-sm font-medium underline" aria-expanded={open}
      onClick={() => setOpen(value => !value)}>
      {open ? "Close private preview" : "Preview onboarding drafts as admin"}
    </button>
    {open && <div className="space-y-3 border-t pt-3">
      <p className="text-sm font-semibold">Private preview · Clients cannot see these drafts</p>
      {preview.isFetching || preview.isPending ? <p role="status">Loading drafts…</p> :
        preview.isError ? <p role="alert">Unable to read onboarding drafts.</p> :
        !preview.data.length ? <p>No onboarding drafts yet. Add the first service in SpearlanceOS.</p> :
        <MapDetail {...props} rows={preview.data} />}
    </div>}
  </div>;
}

// Signed-in live reports only. Do not import this into the public snapshot reader.
export function PulseCustomerFit(props: Props) {
  const { clientId, from, to } = props;
  const query = useQuery({
    queryKey: ["pulse-customer-fit", clientId, from, to],
    gcTime: 0, staleTime: 0, refetchOnMount: "always", retry: false,
    queryFn: async ({ signal }) => {
      const db = supabase as SupabaseClient;
      const { data, error } = await db.rpc("pulse_customer_fit_map",
        { p_client_id: clientId, p_from: from, p_to: to }).abortSignal(signal);
      if (error) throw error;
      return readMap(data, { clientId, from, to });
    },
  });
  return <section aria-label="Current customer fit" className="min-w-0 space-y-3 rounded-xl border bg-card p-4 text-card-foreground">
    {!props.hideHeading && <h2 className="text-base font-semibold">Customer Fit Map</h2>}
    {query.isPending || query.isFetching ? <p role="status">Loading customer situations…</p> :
      query.isError ? <p role="alert">The map is unavailable.{" "}
        <button type="button" className="underline" onClick={() => query.refetch()}>Retry</button>
      </p> : !query.data.length ? <>
        <p className="text-sm text-muted-foreground">No situations have been shared with this account yet.</p>
        {props.allowDraftPreview && <SetupPreview key={clientId} {...props} />}
      </> :
        <MapDetail key={[clientId, from, to, query.dataUpdatedAt].join("/")} {...props} rows={query.data} />}
  </section>;
}
