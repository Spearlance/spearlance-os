import { useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import { PulseLeadReporting } from "./PulseLeadReporting";
import { PulseCustomerFit } from "./PulseCustomerFit";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { percentage, requireScope, totals, type PulseRange, type PulseSummary, type Scan } from "@/lib/pulseSearch";

type Props = PulseRange & { clientName: string; clientView?: boolean; allowDraftPreview?: boolean; isAdmin?: boolean; onLeadsChanged?: () => void };
const note = "text-xs leading-5 text-muted-foreground";
const count = (n: number) => n.toLocaleString("en-US");
const date = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-US",
  { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const platforms: Record<string, string> = {
  chatgpt: "ChatGPT", chat_gpt: "ChatGPT", gemini: "Gemini", google_ai: "Google AI Overviews",
  google_ai_overview: "Google AI Overviews", perplexity: "Perplexity", claude: "Claude", copilot: "Copilot",
};
const platform = (id: string) => platforms[id] ?? id;

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4 sm:p-5">
    <h3 className="text-base font-semibold">{title}</h3>
    {children}
  </section>;
}

function Metric({ title, value, detail }: { title: string; value: string; detail: string }) {
  return <div className="min-w-0 rounded-xl border bg-card p-3 sm:p-4">
    <p className="text-xs font-medium text-muted-foreground">{title}</p>
    <p className="my-1 break-words text-xl font-semibold tracking-tight sm:text-2xl">{value}</p>
    <p className={note}>{detail}</p>
  </div>;
}

function Meter({ label, value, total }: { label: string; value: number; total: number }) {
  return <div>
    <div className="mb-1 flex items-baseline justify-between gap-3">
      <span className="min-w-0 break-words">{label}</span>
      <span className="shrink-0 text-xs">{count(value)} / {count(total)} · <b>{percentage(value, total)}</b></span>
    </div>
    <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-teal-700 dark:bg-teal-400"
        style={{ width: total ? Math.min(100, 100 * value / total) + "%" : "0%" }} />
    </div>
  </div>;
}

function Rankings({ scans }: { scans: Scan[] }) {
  const [selected, select] = useState(0);
  const scan = scans[selected] ?? scans[0];
  if (!scan) return <p className={note}>No complete, validated grid is available in this period.</p>;
  return <>
    <label className="block">
      <span className={note}>Location and search term</span>
      <select className="mt-1 w-full min-w-0 rounded-md border bg-background p-2 text-sm"
        value={scans[selected] ? selected : 0} onChange={(event) => select(Number(event.target.value))}>
        {scans.map((s, i) => <option key={i} value={i}>
          {i + 1}. {s.market} · {s.keyword} · {date(s.day)} · {s.width} × {s.height}
        </option>)}
      </select>
    </label>
    <p className="break-words font-medium">{scan.keyword} · {scan.market}</p>
    <p>{date(scan.day)} · Top three at <b>{scan.top_three} of {scan.cells.length}</b> points.
      Found at {scan.found} points.</p>
    <div className="overflow-x-auto">
      <table aria-label="Google Maps positions by grid point" className="mx-auto w-full max-w-sm border-separate border-spacing-0.5 text-center text-xs">
        <tbody>{Array.from({ length: scan.height }, (_, row) =>
          <tr key={row}>{scan.cells.slice(row * scan.width, (row + 1) * scan.width).map((rank, col) =>
            <td key={col} aria-label={"Row " + (row + 1) + ", column " + (col + 1) +
              (rank === null ? ", no listing returned" : ", rank " + rank)}
              className={"h-7 min-w-6 rounded " + (rank === null ? "bg-muted text-muted-foreground" :
                rank <= 3 ? "bg-teal-800 font-semibold text-white" :
                  rank <= 10 ? "bg-teal-100 text-teal-950" : "bg-slate-200 text-slate-800")}>
              {rank ?? "·"}
            </td>)}</tr>)}</tbody>
      </table>
    </div>
    <p className={note}>Numbers are positions. A dot means the listing was absent from the returned results.
      Each grid shows its latest complete scan for the period.</p>
  </>;
}

export function PulseResults({ data, name }: { data: PulseSummary; name: string }) {
  const t = totals(data);
  const b = data.coverage;
  const repeat = data.repeat;
  const budget = data.budget;
  const usd = (value: number) => value.toLocaleString("en-US", {style:"currency", currency:"USD", maximumFractionDigits:2});
  const checkedAt = (stamp: string) => new Date(stamp).toLocaleString("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }) + " ET";
  const reserve = budget?.maps_reserve;
  const balance = budget?.wallet_usd;
  const fullCost = budget?.full_estimate;
  const required = fullCost != null && reserve != null ? fullCost + reserve : null;
  const shortfall = balance != null && required != null && balance < required;
  const paused = (budget?.wallet_held ?? 0) > 0;
  const unavailable = budget?.wallet_checked && balance == null;
  return <div className="space-y-4">
    {budget && (paused || shortfall || unavailable) && <div role="status" className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
      <p className="font-semibold">{paused ? "Some AI checks are waiting for funds" :
        unavailable ? "DataForSEO balance unavailable" : "The next full scan needs more prepaid credit"}</p>
      {balance != null && required != null && reserve != null && <p>Last balance {usd(balance)}.
        A full scan across all accounts needs about {usd(required)} including {usd(reserve)} set aside for Maps.</p>}
      {paused && <p>{count(budget.wallet_held ?? 0)} pending across all accounts.
        {budget.wallet_retry && " Next balance check " + checkedAt(budget.wallet_retry) + "."} Paid results still come in.</p>}
      {budget.wallet_checked && <p className="text-xs">Last checked {checkedAt(budget.wallet_checked)}. The monthly cap is separate from prepaid credit.</p>}
    </div>}
    {budget && <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Admin · Monthly search budget · {usd(budget.remaining)} left under the cap</summary>
      <div className="mt-3 space-y-2">
        <p>Across all accounts since {date(budget.month)}, {usd(budget.committed)} in charges and open reservations against a {usd(budget.cap)} cap.</p>
        {budget.prior > 0 && <p>Includes a separate {usd(budget.prior)} hold for activity before tracking began.</p>}
        <p>{name} has {usd(budget.client_reserved)} in charges and reservations, {budget.in_flight} unfinished tasks and {budget.exceptions} tasks needing review.</p>
        {balance != null && budget.wallet_checked && <p>DataForSEO balance {usd(balance)} as of {checkedAt(budget.wallet_checked)}.</p>}
        {budget.monthly && <p>Next full scan on {date(budget.monthly)}.{fullCost != null && " Estimated AI cost across all accounts " + usd(fullCost) + "."}</p>}
        {budget.weekly && <p>Next weekly sample on {date(budget.weekly)}.</p>}
        {!!budget.expired && <p>{count(budget.expired)} checks expired before submission this month.</p>}
        <p className={note}>The cap covers the SpearlanceOS queue and Maps tools. It resets on the first of each month in New York. The provider wallet is separate.</p>
      </div>
    </details>}
    {data.in_review > 0 && <p className="rounded-md border border-amber-400 bg-amber-50 p-3 text-amber-950">
      Staff view includes {count(data.in_review)} answers awaiting review. Clients cannot see those answers or their metrics.
    </p>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric title="AI visibility" value={percentage(t.mentions, t.answers)}
        detail={t.answers ? count(t.mentions) + " mentions in " + count(t.answers) + " answers" : "No eligible answers"} />
      <Metric title="Recommendations" value={t.answers ? count(t.recommendations) : "N/A"}
        detail="Answers flagged as explicit recommendations" />
      <Metric title="Website citations" value={t.answers ? count(t.citations) : "N/A"}
        detail="Answers citing your website" />
      <Metric title="Maps top three" value={percentage(t.topThree, t.points)}
        detail={t.points ? count(t.topThree) + " of " + count(t.points) + " grid points" : "No complete grids"} />
    </div>
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title="Visibility by platform">
        {data.engines.map(e => <div key={e.platform}>
          <Meter label={platform(e.platform)} value={e.mentions} total={e.answers}/>
          <p className={note}>{count(e.recommendations)} recommended · {count(e.citations)} cited your website</p>
        </div>)}
        <p className={note}>{data.checked ? count(t.answers) + " usable answers from " + count(data.checked) +
          " saved checks. Includes brand and discovery questions. Each answer counts once per metric."
          : "No eligible checks in the selected dates."}</p>
      </Panel>
      <Panel title="Visibility over time">
        {repeat.pairs > 0 ? <>
          <Meter label="First check" value={repeat.earlier} total={repeat.pairs} />
          <Meter label="Latest check" value={repeat.latest} total={repeat.pairs} />
          <p className={note}>Only repeated questions on separate dates with the same source, market, language, platform and model are compared.</p>
        </> : <p>{t.answers ? "Baseline only. No matching question has been measured on two dates in this period." :
          "No trend data for this period."}</p>}
        {data.days.length > 0 && <details>
          <summary className="cursor-pointer text-sm font-medium">Daily samples ({data.days.length})</summary>
          <p className={note}>Different days may cover different questions.</p>
          <div className="max-h-56 space-y-3 overflow-y-auto pr-1 pt-3">
            {data.days.map(d => <Meter key={d.day + d.platform} label={date(d.day) + " · " + platform(d.platform)}
              value={d.mentions} total={d.answers}/>)}
          </div>
        </details>}
      </Panel>
      <Panel title="Share of voice">
        {t.voiceBase > 0 ? <>
          <Meter label={name} value={t.mentions} total={t.voiceBase} />
          <div className="max-h-64 space-y-3 overflow-y-auto">
            {data.competitors.map((c, i) => <Meter key={i} label={c.name} value={c.mentions} total={t.voiceBase} />)}
          </div>
          <p className={note}>Each brand counts once per answer. Only identified competitors are included. Unmatched names can affect these shares.</p>
        </> : <p>No linked competitors in these answers. A share of voice is unavailable.</p>}
      </Panel>
      <Panel title="Most cited websites">
        {data.domains.length ? <>
          <ul className="divide-y">{data.domains.map(d => <li key={d.domain} className="flex justify-between gap-2 py-1.5">
            <span className="break-all">{d.domain}{d.own && <span className={note}> · Your site</span>}</span>
            <b>{count(d.answers)}</b></li>)}</ul>
          <p className={note}>Up to ten domains by number of distinct answers citing them. One answer can reference several sites.</p>
        </> : <p>No source domains recorded.</p>}
      </Panel>
      <Panel title="Buyer question coverage">
        {b.total > 0 ? <>
          <Meter label="Answered on the site" value={b.adequate} total={b.total} />
          <Meter label="Partially answered" value={b.partial} total={b.total} />
          <Meter label="Unanswered" value={b.unanswered} total={b.total} />
          <Meter label="Mapped questions tested in AI" value={b.tested} total={b.total} />
          <p className={note}>Only searches linked to a question on the Buyer Question Map count here. Other searches still count toward AI visibility.</p>
        </> : <p>No active buyer questions available.</p>}
      </Panel>
      <Panel title="Referrals and inquiries">
        <div className="grid grid-cols-2 gap-2">
          <Metric title="AI referrals" value={t.referrals === null ? "N/A" : count(t.referrals)}
            detail={data.referrals.days ? "Clarity sessions across " + count(data.referrals.days) + (data.referrals.days === 1 ? " day" : " days") + " with source data" : "No Clarity source rows"} />
          <Metric title="New inquiries" value={data.inquiries === null ? "N/A" : count(data.inquiries)}
            detail={data.inquiries === null ? "No lead history" : "All sources, excluding spam"} />
        </div>
        <p className={note}>Named referrers include ChatGPT, Gemini, Claude, Copilot, Perplexity and Grok.
          Clarity may omit sources or days. The inquiry count does not attribute leads to AI.</p>
      </Panel>
    </div>
    <Panel title="Google Maps rankings">
      <Rankings scans={data.scans} />
    </Panel>
  </div>;
}

export function PulseSearch({ clientId, clientName, from, to, clientView = false, allowDraftPreview, isAdmin = false, onLeadsChanged }: Props) {
  const cache = useQueryClient();
  const report = useQuery({
    queryKey: ["pulse-search", clientId, from, to, clientView ? "client" : "internal"],
    gcTime: 0, staleTime: 0, refetchOnMount: "always", retry: false,
    queryFn: async ({ signal }) => {
      const db = supabase as SupabaseClient;
      const { data, error } = await db.rpc(clientView ? "pulse_client_search_summary" : "pulse_search_summary",
        { p_client_id: clientId, p_from: from, p_to: to }).abortSignal(signal);
      if (error) throw error;
      const scoped = requireScope(data, { clientId, from, to });
      if (clientView && (scoped.budget || scoped.in_review)) throw new Error("Unexpected internal data");
      return scoped;
    },
  });
  return <div className="space-y-4 text-sm tabular-nums">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        {!clientView && <h2 className="text-lg font-semibold">Pulse · {clientName}</h2>}
        <p className={note}>{date(from)} to {date(to)} · Signed-in view only</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {isAdmin && !clientView && <a className="text-sm font-medium underline underline-offset-4"
          href={"/pulse/" + clientId} target="_blank" rel="noopener noreferrer">View as client</a>}
        <Button type="button" variant="outline" size="sm" className="hover:text-slate-950" disabled={report.isFetching} onClick={() => {
          void report.refetch();
          void cache.invalidateQueries({ queryKey: ["pulse-leads", clientId] });
        }}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />Refresh
        </Button>
      </div>
    </div>
    <PulseLeadReporting clientId={clientId} clientName={clientName} from={from} to={to}
      isAdmin={!clientView && isAdmin} onChanged={onLeadsChanged} />
    <PulseCustomerFit allowDraftPreview={!clientView && allowDraftPreview} key={report.dataUpdatedAt} clientId={clientId} clientName={clientName} from={from} to={to} />
    {report.isFetching || report.isPending ? <p role="status" className="flex items-center gap-2 py-8">
      <Loader2 className="h-4 w-4 animate-spin" />Loading Pulse…</p> :
      report.isError ? <p role="alert">Pulse is unavailable for this account. Check access or refresh the report.</p> :
        <>
          <PulseResults data={report.data} name={clientName} />
        </>}
  </div>;
}
