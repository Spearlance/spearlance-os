import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { fmtCurrency } from "./formatters";
import { PulseGoogleAds } from "./PulseGoogleAds";
import type { PulseRange } from "@/lib/pulseSearch";
import {
  pageSize, parseSalePrice, readLeads, saveReview, setLeadReporting, stages,
  type Filter, type PulseLead, type Stage,
} from "@/lib/pulseLeadReporting";

type Props = PulseRange & { clientName: string; isAdmin: boolean; expanded?: boolean; onChanged?: () => void };
const muted = "text-xs leading-5 text-muted-foreground";
const control = "h-10 min-w-0 rounded-md border bg-background px-2 text-base sm:text-sm";
const action = "bg-teal-800 text-white hover:bg-teal-900 dark:bg-teal-300 dark:text-slate-950";
const tones = {
  sale: "text-emerald-800 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-200",
  spam: "text-rose-800 bg-rose-50 dark:bg-rose-950 dark:text-rose-200",
  sql: "text-blue-800 bg-blue-50 dark:bg-blue-950 dark:text-blue-200",
  mql: "bg-muted",
};

type RowProps = {
  row: PulseLead; busy: boolean;
  save: (row: PulseLead, status: Stage, price: number | null) => void;
};

function ReviewRow({ row, busy, save }: RowProps) {
  const [status, setStatus] = useState(row.status);
  const [input, setInput] = useState(row.sale_value == null ? "" :
    row.sale_value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const title = row.name || row.email || row.phone || "Unnamed inquiry";
  const amount = status === "sale" ? parseSalePrice(input) : null;
  const invalid = amount === undefined;
  const editable = status !== "new" && status !== "disqualified";
  const changed = status !== row.status || amount !== row.sale_value;
  const removing = status !== "sale" && row.sale_value != null;
  const date = new Date(row.created_at).toLocaleDateString("en-US",
    { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return <tr className="grid grid-cols-2 items-start gap-2 border-t py-4 lg:table-row">
    <td className="col-span-2 min-w-0 break-words lg:py-4 lg:pr-4">
      <div className="font-semibold">{title}</div>
      <div className={muted + " break-all"}>{[row.email, row.phone].filter(v => v && v !== title).join(" · ")}</div>
      <div className={muted}>{date} · <span className="capitalize">{(row.channel || row.source).replace(/_/g, " ")}</span></div>
    </td>
    <td className="min-w-0 align-top lg:px-2 lg:py-4">
      <label className="block">
        <span className="mb-1 block text-xs lg:sr-only">Status</span>
        <select className={control + " w-full font-medium " + (editable ? tones[status] : "")}
          aria-label={"Status for " + title} disabled={busy} value={status}
          onChange={event => setStatus(event.target.value as Stage)}>
          {(row.status === "new" || row.status === "disqualified") &&
            <option disabled value={row.status}>{row.status === "new" ? "New" : "Disqualified"}</option>}
          {stages.map(s => <option key={s} value={s}>{s.toUpperCase()}</option>)}
        </select>
      </label>
    </td>
    <td className="min-w-0 align-top lg:px-2 lg:py-4">
      {status === "sale" ? <label className="block">
        <span className="mb-1 block text-xs lg:sr-only">Sale price</span>
        <span className="relative block">
          <span aria-hidden className="absolute left-2 top-2.5 text-muted-foreground">$</span>
          <input aria-label={"Sale price for " + title} inputMode="decimal" className={control + " w-full pl-6"}
            placeholder="Optional" value={input} aria-invalid={invalid} autoComplete="off"
            onChange={event => setInput(event.target.value.replace(/^\s*\$/, ""))} disabled={busy} />
        </span>
        {invalid && <span role="alert" className="block text-xs text-red-700 dark:text-red-300">
          Use $0 to $999,999,999,999.99 with up to two decimal places.
        </span>}
      </label> : removing ? <span className={muted + " block"}>Saving clears {fmtCurrency(row.sale_value)}.</span>
        : <span className="hidden pt-2.5 text-muted-foreground lg:block">N/A</span>}
    </td>
    <td className="col-span-2 flex items-center justify-between gap-2 pt-1 text-right align-top lg:table-cell lg:py-4">
      <div className={muted + " lg:mt-1"}>
        {changed ? "Unsaved" : row.reviewed ? <span className="inline-flex items-center gap-1 text-teal-800 dark:text-teal-300">
          <Check className="h-3.5 w-3.5" />Reviewed</span> : "Needs review"}
      </div>
      {(!row.reviewed || changed) && <Button type="button" size="sm" disabled={!editable || invalid || busy}
        className={action + " min-w-24 lg:mt-1"}
        onClick={() => { if (editable && amount !== undefined) save(row, status, amount); }}>
        {changed ? "Save" : "Confirm"}
      </Button>}
    </td>
  </tr>;
}

export function PulseLeadReporting(props: Props) {
  return <LeadReport key={[props.clientId, props.from, props.to].join("/")} {...props} />;
}

function LeadReport(props: Props) {
  const { clientId, clientName, from, to, isAdmin, onChanged } = props;
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState(!!props.expanded);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["pulse-leads", clientId, from, to, page, filter],
    queryFn: ({ signal }) => readLeads({ clientId, from, to }, page, filter, signal),
    gcTime: 0, retry: false, staleTime: 0, refetchOnMount: "always",
    refetchOnWindowFocus: "always", refetchInterval: open ? 60_000 : false,
  });

  const change = async (enabled: boolean) => {
    setBusy(true);
    setMessage("");
    try {
      await setLeadReporting(clientId, enabled);
      setOpen(false);
      setFilter("all");
      setPage(0);
      await query.refetch();
    } catch {
      setMessage("Couldn’t change access. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  };

  const save: RowProps["save"] = async (row, status, amount) => {
    setBusy(true);
    setMessage("");
    try {
      await saveReview(clientId, row, status, amount);
      // The totals and the existing overview use these same lead records.
      onChanged?.();
      void cache.invalidateQueries({ queryKey: ["pulse-search", clientId] });
      const latest = await query.refetch();
      if (latest.data && page > 0 && !latest.data.rows.length) setPage(page - 1);
      setMessage("Review saved.");
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === "P0002" || code === "42501") await query.refetch();
      setMessage(code === "P0002" ? "This lead changed. Check the latest details and try again."
        : "Couldn’t save this review. Check your access and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (query.isError) return isAdmin || open ? <p role="alert" className="text-sm">
    Lead reporting is unavailable. <button className="underline" onClick={() => query.refetch()}>Retry</button>
  </p> : null;
  if (query.isPending) return open ? <p role="status">Loading leads…</p> : null;
  const data = query.data;
  if (!data && !isAdmin) return props.expanded ? <p role="status">Lead reporting is currently off.</p> : null;
  const pages = data ? Math.ceil(data.total / pageSize) : 0;
  return <section aria-label="Lead reporting" className="min-w-0 rounded-xl border bg-card p-4 text-sm text-card-foreground sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="text-base font-semibold">{props.expanded ? "Lead summary" : "Lead reporting"}</h3>
        {isAdmin && <p className={muted}>Allow signed-in users at {clientName} to review leads and enter sale prices.</p>}
      </div>
      {isAdmin && <div className="flex items-center gap-2">
        <span className="text-xs font-medium">{data ? "On" : "Off"}</span>
        <Switch aria-label={"Enable lead reporting for " + clientName} checked={!!data}
          className="data-[state=checked]:bg-teal-700" onCheckedChange={change} disabled={busy} />
      </div>}
    </div>
    {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    {data && <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <dl className="grid min-w-0 flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
          {[["Submissions", data.submissions], ["Needs review", data.unreviewed], ["Sales", data.sales],
            ["Sales value", fmtCurrency(data.revenue)]].map(([label, value]) =>
            <div key={label} className="min-w-0">
              <dt className={muted}>{label}</dt>
              <dd className="break-words text-lg font-semibold tracking-tight tabular-nums">{value}</dd>
            </div>)}
        </dl>
        <Button type="button" variant="outline" className="w-full hover:bg-muted hover:text-foreground sm:w-auto" aria-expanded={open}
          onClick={() => { setOpen(!open); setMessage(""); }} disabled={busy}>
          {open ? <>Hide leads <ChevronUp /></> : <>View leads <ChevronDown /></>}
        </Button>
      </div>
      {data.googleAds && <div className="mt-4"><PulseGoogleAds totals={data.googleAds} /></div>}
      {open && <div className="mt-4 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={muted + " max-w-xl"}>
            Confirm each imported lead or change its status. MQL means marketing qualified.
            SQL means sales qualified. SPAM excludes junk. SALE adds the price to revenue.
          </p>
          <select aria-label="Filter leads" className={control + " w-full sm:w-auto"} value={filter} disabled={busy}
            onChange={e => { setFilter(e.target.value as Filter); setPage(0); setMessage(""); }}>
            <option value="all">All submissions</option>
            <option value="unreviewed">Needs review</option>
            {stages.map(s => <option value={s} key={s}>{s.toUpperCase()}</option>)}
          </select>
        </div>
        <table aria-label="Lead reviews" className="mt-3 block w-full table-fixed text-left lg:table">
          <thead className="sr-only lg:not-sr-only lg:table-header-group">
            <tr className="text-xs text-muted-foreground">
              <th className="py-2">Inquiry</th>
              <th className="w-[19%] px-2">Status</th>
              <th className="w-[23%] px-2">Sale price (USD)</th>
              <th className="w-[19%] text-right">Review</th>
            </tr>
          </thead>
          <tbody className="block lg:table-row-group">
            {data.rows.map(row => <ReviewRow key={row.id + row.updated_at} row={row} busy={busy} save={save} />)}
          </tbody>
        </table>
        {!data.rows.length && <p className="py-5 text-center text-sm">
          {!data.submissions ? "No submissions in this date range." :
            filter === "unreviewed" && data.unreviewed === 0 ? "All leads reviewed." : "No leads match this filter."}
        </p>}
        {(pages > 1 || page > 0) && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <Button size="sm" variant="outline" disabled={busy || page === 0} onClick={() => { setPage(page-1); setMessage(""); }}>Previous</Button>
          <span className={muted}>Page {page + 1} of {Math.max(1, pages)}</span>
          <Button size="sm" variant="outline" disabled={busy || page + 1 >= pages} onClick={() => { setPage(page+1); setMessage(""); }}>Next</Button>
        </div>}
      </div>}
    </>}
  </section>;
}
