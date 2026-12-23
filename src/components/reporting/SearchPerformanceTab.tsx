import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { reportingSchema } from "@/lib/reportingApi";
import { supabase } from "@/integrations/supabase/client";

const channels = {
  google_ai: ["Google AI search", "AI Overviews and AI Mode are included in Search Console totals."],
  bing_search: ["Bing search", "Combined search traffic reported by Bing Webmaster Tools."],
  bing_ai: ["Bing AI citations", "Sources in Microsoft AI answers, from Bing Webmaster Tools exports."],
} as const;
type Provider = keyof typeof channels;
type Range = { clientId: string; from: string; to: string };
type Props = Range & { clientName: string; canEdit: boolean; isAdmin: boolean };
type Daily = {
  provider: Provider; property: string; period_start: string;
  clicks: number | null; impressions: number | null; citations: number | null; cited_pages: number | null;
};
type Status = {
  provider: Provider; property: string; status: string; checked_at: string;
};

async function fetchDaily({ clientId, from, to }: Range) {
  const rows: Daily[] = [];
  for (;;) {
    const { data, error } = await reportingSchema().from("search_performance")
      .select("provider, property, period_start, clicks, impressions, citations, cited_pages")
      .eq("client_id", clientId).eq("report", "daily")
      .gte("period_start", from).lte("period_end", to)
      .order("provider").order("property").order("period_start")
      .range(rows.length, rows.length + 499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

function Metrics({ rows, provider }: { rows: Daily[]; provider: Provider }) {
  const total = (field: "clicks" | "impressions" | "citations" | "cited_pages") =>
    rows.some((r) => r[field] == null) ? null : rows.reduce((sum, r) => sum + Number(r[field]), 0);
  const clicks = total("clicks"), impressions = total("impressions"), pages = total("cited_pages");
  const values = provider === "bing_ai" ? {
    Citations: total("citations"),
    "Avg. cited pages per day": pages == null ? null : pages / rows.length,
  } : {
    Clicks: clicks, Impressions: impressions,
    CTR: impressions && clicks != null ? (100 * clicks / impressions).toFixed(2) + "%" : null,
  };
  return (
    <>
      <dl className="flex flex-wrap gap-x-10 gap-y-2">
        {Object.entries(values).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">
              {typeof value === "number" ? value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : value ?? "Unavailable"}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        {rows.length} {rows.length === 1 ? "day" : "days"} reported · {rows[0].period_start} to {rows[rows.length - 1].period_start}
      </p>
    </>
  );
}

const messages: Record<string, string> = {
  ok: "Last check succeeded", empty: "No rows returned", error: "Latest check failed",
  unmapped: "Property unavailable", awaiting_import: "Waiting for a CSV export",
};

export function SearchPerformanceTab(props: Props) {
  const { clientId, from, to, canEdit, isAdmin, clientName } = props;
  const daily = useQuery({
    queryKey: ["search-performance", clientId, from, to],
    queryFn: () => fetchDaily({ clientId, from, to }),
    staleTime: 60_000,
  });
  const checks = useQuery({
    queryKey: ["search-performance", clientId, "checks"],
    enabled: canEdit,
    queryFn: async (): Promise<Status[]> => {
      const { data, error } = await reportingSchema().from("search_sync_status")
        .select("provider, property, status, checked_at").eq("client_id", clientId)
        .eq("report", "daily").order("checked_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        {from} to {to} · Totals cover reported days only. Missing dates are excluded.
      </p>
      {daily.isLoading ? <p role="status">Loading search data…</p> : daily.isError ? (
        <p role="alert">Unable to load daily search data. <Button variant="outline" size="sm" onClick={() => daily.refetch()}>Retry</Button></p>
      ) : (Object.keys(channels) as Provider[]).map((provider) => {
        const rows = (daily.data ?? []).filter((r) => r.provider === provider);
        const status = canEdit ? (checks.data ?? []).filter((s) => s.provider === provider) : [];
        const sites = [...new Set([...rows, ...status].map((r) => r.property))];
        return (
          <Card key={provider}>
            <CardContent className="space-y-3 pt-5 pb-4">
              <div>
                <h3 className="font-medium">{channels[provider][0]}</h3>
                <p className="text-xs text-muted-foreground">{channels[provider][1]}</p>
              </div>
              {!sites.length && <p className="text-sm">No daily data for these dates.</p>}
              {sites.map((site) => {
                const records = rows.filter((r) => r.property === site);
                const last = status.find((s) => s.property === site);
                return (
                  <div key={site} className="space-y-2 border-t pt-3">
                    {site && <p className="text-sm break-all">{site}</p>}
                    {records.length ? <Metrics rows={records} provider={provider} /> :
                      <p className="text-sm">No daily data for these dates.</p>}
                    {last && <p className="text-xs text-muted-foreground">
                      {messages[last.status] ?? "Status unavailable"} · {new Date(last.checked_at).toLocaleDateString()}
                    </p>}
                  </div>
                );
              })}
              <Details provider={provider} clientId={clientId} from={from} to={to} />
            </CardContent>
          </Card>
        );
      })}
      {canEdit && checks.isError && <p role="alert">Sync status unavailable.</p>}
      {isAdmin && <BingImport clientId={clientId} clientName={clientName} />}
    </div>
  );
}

function Details({ provider, clientId, from, to }: Range & {provider: Provider}) {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState("page");
  const metric = provider === "bing_ai" ? "citations" : "clicks";
  const label = provider === "bing_ai" ? "Grounding queries" : "Queries";
  // Keep each reported period intact. Weekly rows and overlapping exports cannot be added together.
  const results = useQuery({
    queryKey: ["search-performance", clientId, from, to, provider, report],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await reportingSchema().from("search_performance")
        .select("property, dimension_key, period_start, period_end, clicks, citations")
        .eq("client_id", clientId).eq("provider", provider).eq("report", report)
        .gte("period_start", from).lte("period_end", to)
        .order(metric, {ascending: false, nullsFirst: false}).order("period_end", {ascending: false})
        .order("dimension_key").limit(10);
      if (error) throw error;
      return data as Array<Pick<Daily, "property" | "period_start" | "clicks" | "citations"> &
        {period_end: string; dimension_key: string}>;
    },
  });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">
        {provider === "google_ai" ? "Pages" : "Pages and " + label.toLowerCase()}
      </summary>
      {provider !== "google_ai" && <div className="flex gap-2 my-2">
        {["page", "query"].map((key) => <Button key={key} size="sm" aria-pressed={report === key}
          variant={report === key ? "secondary" : "outline"} onClick={() => setReport(key)}>
          {key === "page" ? "Pages" : label}
        </Button>)}
      </div>}
      <p className="my-2 text-xs text-muted-foreground">Top 10 reported rows by {metric}. Each row covers the dates shown.</p>
      {results.isLoading ? <p role="status">Loading…</p> : results.isError ? <p role="alert">Details unavailable.</p> :
        !results.data?.length ? <p className="text-sm">No matching rows in this range.</p> :
        <ul className="divide-y text-sm">
          {results.data.map((r) => (
            <li key={JSON.stringify([r.property, r.period_start, r.period_end, r.dimension_key])} className="flex justify-between gap-3 py-2">
              <div className="break-all">
                {r.dimension_key}
                <p className="text-xs text-muted-foreground">{r.property} · {r.period_start}
                  {r.period_start !== r.period_end && " to " + r.period_end}</p>
              </div>
              <span className="tabular-nums">{r[metric] == null ? "Unavailable" : Number(r[metric]).toLocaleString()}</span>
            </li>
          ))}
        </ul>}
    </details>
  );
}

function BingImport({ clientId, clientName }: Pick<Props, "clientId" | "clientName">) {
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [property, setProperty] = useState("");
  const [kind, setKind] = useState("daily");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !confirmed) return;
    const form = e.currentTarget;
    const file = new FormData(form).get("csv");
    if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) {
      return toast.error("Choose a nonempty CSV file up to 4 MB.");
    }
    if (!/^https?:\/\/[^/?#@\s]+\/?$/i.test(property.trim()) || end < start) {
      return toast.error("Check the full site URL and the export dates.");
    }
    setBusy(true);
    try {
      const csv = new TextDecoder("utf-8", {fatal: true}).decode(await file.arrayBuffer());
      const {data, error} = await supabase.functions.invoke("search-performance-sync", {
        body: { action: "import", client_id: clientId, property: property.trim(), kind, start, end, csv },
      });
      if (error || !Number.isInteger(data?.rows)) {
        const response = error?.context instanceof Response ? await error.context.json().catch(() => null) : null;
        return toast.error("Import failed", {description: response?.error ?? "Check the export format, site and dates."});
      }
      toast.success("Imported " + data.rows + " rows for " + clientName);
      form.reset();
      setConfirmed(false);
      await cache.invalidateQueries({queryKey: ["search-performance", clientId]});
    } catch {
      toast.error("Unable to read or import this file. Check your connection and use UTF-8 CSV.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent className="pt-5 pb-4">
        <details>
          <summary className="text-sm font-medium cursor-pointer">Import Bing AI Performance for {clientName}</summary>
          <form onSubmit={upload}>
            <fieldset disabled={busy} className="space-y-3 pt-3 text-sm">
              <p className="text-xs text-muted-foreground">Use an unfiltered UTF-8 CSV export of up to 20,000 rows and 4 MB.
                Select the exact reporting dates in the file.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>Verified site URL
                  <Input type="url" placeholder="https://www.example.com/" required value={property}
                    onChange={(e) => {setProperty(e.target.value); setConfirmed(false);}} />
                </label>
                <label>Report
                  <select value={kind} className="block h-10 w-full rounded-md border bg-background px-3"
                    onChange={(e) => {setKind(e.target.value); setConfirmed(false);}}>
                    <option value="daily">Daily citations</option>
                    <option value="page">Cited pages</option>
                    <option value="query">Grounding queries</option>
                  </select>
                </label>
                <label>Start date<Input type="date" required value={start} max={end || undefined}
                  onChange={(e) => {setStart(e.target.value); setConfirmed(false);}} /></label>
                <label>End date<Input type="date" required value={end} min={start || undefined}
                  onChange={(e) => {setEnd(e.target.value); setConfirmed(false);}} /></label>
              </div>
              <label className="block">CSV file
                <Input type="file" name="csv" accept=".csv,text/csv" required onChange={() => setConfirmed(false)} />
              </label>
              <p className="text-xs text-muted-foreground">
                {kind === "daily" ? "Columns include Date, Citations and optionally Cited Pages. Use YYYY-MM-DD." :
                  kind === "page" ? "Columns include Page URL and Citations." : "Columns include Grounding Query and Citations."}
              </p>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={confirmed} required onChange={(e) => setConfirmed(e.target.checked)} />
                <span className="break-all">I verified this export belongs to {clientName} at {property || "the site above"} for these dates.</span>
              </label>
              <Button type="submit" size="sm" disabled={!confirmed || busy}>{busy ? "Importing…" : "Import CSV"}</Button>
            </fieldset>
          </form>
        </details>
      </CardContent>
    </Card>
  );
}
