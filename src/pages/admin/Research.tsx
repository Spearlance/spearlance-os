import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Download, RefreshCw } from "lucide-react";
import { Navigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import {
  awards, engines, evidenceUrl, pages, matched, pilotRows, platforms, questions, summary,
  type Answer, type Row, type Snapshot,
} from "@/lib/research/pilot";

const usd = (value: number) => Number(value).toLocaleString("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 4,
});
const percent = (x: number | null) => x === null ? "Pending" : (x * 100).toFixed(1) + "%";
const selectStyle = "h-10 rounded-md border bg-background px-3 text-sm";
const field = "break-words text-sm text-muted-foreground";

function Sources({ urls }: { urls: string[] | null }) {
  return <>{(urls ?? []).map((url, i) => {
    const href = evidenceUrl(url);
    return href && <a key={i} className="block break-all text-sm underline underline-offset-2"
      href={href} target="_blank" rel="noopener noreferrer">{url}</a>;
  })}</>;
}

const points = (v: number | null) => v === null ? "Pending" :
  (v > 0 ? "+" : "") + (v * 100).toFixed(1) + " pp";

function Comparisons({ rows }: { rows: Row[] }) {
  const groups = [
    ["Verified awards", rows.filter(r => r.b.award === "verified")],
    ["No award found", rows.filter(r => r.b.award === "none_found")],
    ["Location pages found", rows.filter(r => r.b.location_pages === "found")],
    ["No location pages found", rows.filter(r => r.b.location_pages === "none_found")],
  ] as const;
  return <div className="grid gap-4 xl:grid-cols-2">
    {engines.map(p => <Card className="min-w-0 p-4" key={p}>
      <h3 className="font-semibold">{platforms[p]}</h3>
      <table className="mt-3 w-full text-right text-xs tabular-nums sm:text-sm">
        <thead className="text-muted-foreground">
          <tr><th className="text-left">Group</th><th title="Businesses with complete results">Scored</th>
            <th>Named</th><th>Site cited</th></tr>
        </thead>
        <tbody>{groups.map(([label, list], i) => {
          const result = summary(list, p);
          return <tr key={label} className={i === 2 ? "border-t-2" : "border-t"}>
            <th scope="row" className="py-3 pr-1 text-left font-normal">{label}</th>
            <td>{result.n}/{list.length}</td>
            {[result.mention, result.citation].map((value, k) => <td className="pl-2" key={k}>
              {percent(value)}
              {value !== null && <div className="mt-1 h-1 rounded bg-muted">
                <div className="h-full rounded bg-primary" style={{ width: value * 100 + "%" }} />
              </div>}
            </td>)}
          </tr>;
        })}</tbody>
      </table>
      <h4 className="mt-5 text-sm font-semibold">Difference in the same markets</h4>
      <table className="mt-2 w-full text-right text-xs tabular-nums sm:text-sm">
        <thead className="text-muted-foreground"><tr><th className="text-left">Factor</th>
        <th>Markets</th><th>Named</th><th>Site cited</th></tr></thead>
        <tbody>{[0, 2].map(i => {
          const diff = matched(groups[i][1], groups[i + 1][1], p);
          return <tr className="border-t" key={i}>
            <th scope="row" className="py-2 text-left font-normal">{i ? "Location page" : "Verified award"}</th>
            <td>{diff.n}</td><td>{points(diff.mention)}</td><td>{points(diff.citation)}</td>
          </tr>;
        })}</tbody>
      </table>
    </Card>)}
  </div>;
}

function AnswerEvidence({ answer }: { answer: Answer }) {
  const [open, show] = useState(false);
  const [response, setResponse] = useState<{text: string; sources: string[]; model?: string} | null>(null);
  const [failed, setFailed] = useState(false);
  async function toggle() {
    show(!open);
    if (open || response) return;
    setFailed(false);
    try {
      const { data, error } = await supabase.rpc("research_pilot_answer" as never, {
        m: answer.market_id, engine: answer.platform, r: answer.round, i: answer.ordinal,
      } as never);
      if (error || !data) throw new Error("Missing answer");
      setResponse(data as unknown as {text: string; sources: string[]; model?: string});
    } catch { setFailed(true); }
  }
  return <>
    <button type="button" className="mt-1 block text-xs font-medium text-primary underline" onClick={toggle}
      aria-expanded={open}>{open ? "Close answer" : "View answer and sources"}</button>
    {open && <div className="my-2 max-h-96 min-w-0 space-y-2 overflow-auto rounded-md bg-background p-3 text-sm [overflow-wrap:anywhere]">
      {failed ? "Unable to load this answer." : !response ? "Loading…" : <>
        <div className={field}>{response.model} {answer.observed_at}</div>
        <div className="whitespace-pre-wrap">{response.text}</div>
        <strong>Sources ({response.sources.length})</strong>
        <Sources urls={response.sources} />
      </>}
    </div>}
  </>;
}

function BusinessDetail({ row }: { row: Row }) {
  const { b, scores } = row;
  return <div className="space-y-4 border-t bg-muted/20 p-4">
    <div className="grid gap-3 lg:grid-cols-3">
      <div className="min-w-0"><strong>{b.eligibility}</strong>
        <p className={field}>{b.domain} · {b.stars ?? "?"} stars · {b.reviews ?? "?"} reviews</p>
        <p className={field}>{b.qualification_note}</p>
        {b.qualification_source && <Sources urls={[b.qualification_source]} />}</div>
      <div className="min-w-0"><strong>{awards[b.award] ?? awards.unknown}</strong>
        <p className={field}>{b.award_note}</p><Sources urls={b.award_urls} /></div>
      <div className="min-w-0"><strong>{pages[b.location_pages] ?? pages.unknown}</strong>
        <p className={field}>{b.page_note}</p>
        <Sources urls={b.page_urls} />
        {!!b.checked?.length && <details><summary className="cursor-pointer text-xs">Pages checked</summary><Sources urls={b.checked} /></details>}</div>
    </div>
    {b.eligibility === "qualified" && scores.map(({ engine, answers }) =>
      <div key={engine}>
        <h4 className="font-semibold">{platforms[engine]}</h4>
        {!answers.length ? <p className={field}>Waiting for questions.</p> :
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-left"><th>Round</th><th>Buyer question</th><th>Named</th><th>Site cited</th></tr></thead>
            <tbody>{answers.map(a => <tr key={a.round + "/" + a.ordinal} className="border-t align-top">
              <td className="py-2">{a.round}</td>
              <td className="py-2 pr-2">{a.ordinal}. {a.question}
                {a.status === "ready" && <AnswerEvidence answer={a} />}</td>
              {a.status !== "ready" ? <td colSpan={2} className="py-2 capitalize">{a.status}</td> :
                <><td className="py-2">{a.mentions?.includes(b.id) ? "Yes" : "No"}</td>
                <td className="py-2">{a.citations?.includes(b.id) ? "Yes" : "No"}</td></>}
            </tr>)}</tbody>
          </table>}
      </div>)}
  </div>;
}

function exportRows(rows: Row[], round: number) {
  const quote = (cell: unknown) => {
    const s = String(cell ?? "");
    return '"' + (/^\s*[=+@-]/.test(s) ? "'" : "") + s.replace(/"/g, '""') + '"';
  };
  const records = rows.flatMap(({ b, label, scores }) => scores.map(s => [
    b.name, b.domain, label, b.stars, b.reviews, b.eligibility, b.qualification_note, b.award, b.award_note,
    b.award_urls?.join(" | "), b.location_pages, b.page_urls?.join(" | "), round || "All", platforms[s.engine],
    s.total, s.total ? s.named : "", s.total ? s.cited : "",
  ]));
  const headers = ["Business", "Domain", "Market", "Stars", "Reviews", "Status", "Screening note", "Award",
    "Award note", "Award URLs", "Location pages", "Page URLs", "Round", "Engine", "Scored answers", "Named", "Site cited"];
  const csv = [headers, ...records].map(line => line.map(quote).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  link.download = "local-visibility-pilot-" + (round || "all") + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Pilot({ data, reload, refreshing }: { data: Snapshot; reload: () => void; refreshing: boolean }) {
  const [round, setRound] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("qualified");
  const [active, setActive] = useState<number | null>(null);
  const { study, answers, markets } = data;
  const rows = useMemo(() => pilotRows(data, round), [data, round]);
  const qualified = rows.filter(r => r.b.eligibility === "qualified");
  const shown = rows.filter(({ b, label }) => (filter === "all" || b.eligibility === filter)
    && [label, b.name, b.domain].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const rounds = Array.from({ length: study.rounds }, (_, i) => i + 1);
  const expected = markets.length * questions * engines.length;
  const ready = answers.filter(a => a.status === "ready");
  const failed = answers.filter(a => a.status === "failed").length;

  return <div className="mx-auto max-w-7xl space-y-6 pb-16">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-2xl font-semibold tracking-tight">{study.name}</h2>
        <p className={field}>Pilot started {new Date(study.created_at).toLocaleDateString()} · Stops at {study.target} businesses for review</p></div>
      <div className="flex items-center gap-2">
        <Badge variant="secondary" className="capitalize">{study.status.replace(/_/g, " ")}</Badge>
        <Button variant="outline" size="sm" onClick={reload} disabled={refreshing}>
          <RefreshCw className={"mr-2 h-4 w-4 " + (refreshing ? "animate-spin" : "")} />Refresh
        </Button>
      </div>
    </div>
    <Card className="p-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Qualified businesses", qualified.length + " / " + study.target, markets.length + " city and industry groups"],
          ["AI answers", ready.length + " / " + expected * study.rounds, failed + " failed"],
          ["Pilot spending", usd(study.spent_usd), usd(study.pilot_cap_usd) + " pilot limit"],
          ["Whole study limit", usd(study.cap_usd), usd(study.reserved_usd) + " reserved"],
        ].map(([label, value, note]) => <div key={label}>
          <p className={field}>{label}</p><div className="text-2xl font-semibold tabular-nums">{value}</div>
          <p className={field}>{note}</p>
        </div>)}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {rounds.map(r => {
          const count = ready.filter(a => a.round === r).length;
          const due = answers.find(a => a.round === r)?.scheduled_at;
          return <div key={r}><div className="flex justify-between text-sm"><span>Round {r}{due ? " · " + new Date(due).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }) : ""}</span>
            <span>{count}/{expected}</span></div>
            <div className="mt-2 h-2 overflow-hidden rounded bg-muted"><div className="h-full rounded bg-primary"
              style={{ width: (expected ? count / expected * 100 : 0) + "%" }} /></div></div>;
        })}
      </div>
    </Card>
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Visibility by group</h2>
        <select aria-label="Round for comparisons and results" className={selectStyle} value={round}
          onChange={e => setRound(Number(e.target.value))}>
          <option value={0}>All rounds</option>
          {rounds.map(r => <option key={r} value={r}>Round {r}</option>)}
        </select>
      </div>
      <p className="rounded-md border bg-muted/40 p-3 text-sm">
        <strong>Coverage of names.</strong> The rates below use the saved answer text. Round 1 omitted separate tables and local business cards,
        so some mentions may be missing. Starting in round 2, the collector retains those sections for a separate count.
      </p>
      <p className={field}>Five businesses in each metro share ten unbranded questions per platform per round. Each business has equal weight. Scores include complete sets of ten answers only.
        Scored counts show measured businesses out of all qualified businesses in each group.</p>
      <Comparisons rows={qualified} />
      <p className={field}>The second table shows the difference in percentage points (pp) between the groups above. It includes only markets with both groups and gives each market equal weight. These comparisons are descriptive. Small groups and differences between markets can affect the averages.
        A search can miss a real award or page. Unresolved evidence, finalists and unverified awards stay outside their respective comparisons.</p>
      <details className="rounded-lg border p-4">
        <summary className="cursor-pointer font-medium">How we measured visibility</summary>
        <div className="mt-3 space-y-2 text-sm text-muted-foreground">
          <p>We screened single-location businesses with 20 to 30 Google reviews, 4.5 to 5 stars, and a website. We drew candidates in a seeded order from local listings, then checked public information for eligibility. A public search can miss a branch or a shared owner.</p>
          <p>We used ten industries across twenty US metro areas. Each metro represents one industry. We searched in English with a US search location and named the metro in the question. The same ten questions run three times, about a day apart. Answers come from DataForSEO’s ChatGPT and Gemini search results.</p>
          <p>Named means the answer contains the business name or an approved variant. For three ambiguous plumber names we also require the domain. Site cited means the source list links to the business domain or a subdomain. Each counts at most once per answer.</p>
          <p>Verified means the issuer publicly identifies the business as a winner. A location page is a separate URL targeting a place and service, including services outside the tested category. A contact page or a list of cities alone does not qualify. Missing or inconclusive evidence is shown separately.</p>
        </div>
      </details>
    </section>
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Businesses and evidence</h2>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Search pilot businesses" placeholder="Business, city or industry" className="max-w-sm"
          value={search} onChange={e => setSearch(e.target.value)} />
        <select aria-label="Eligibility" className={selectStyle} value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="qualified">Qualified</option><option value="pending">Reserves</option>
          <option value="excluded">Excluded</option><option value="all">All records</option>
        </select>
        <Button variant="outline" disabled={!shown.length} onClick={() => exportRows(shown, round)}>
          <Download className="mr-2 h-4 w-4" />Export {shown.length} businesses
        </Button>
      </div>
      <p className={field}>Open a business to review evidence and question results. Each score counts mentions in completed answers.
        The filters above this list apply only to the business rows.</p>
      <Card className="divide-y overflow-hidden text-sm">
        {!shown.length && <p className="p-5">No businesses match these filters yet.</p>}
        {shown.map(row => {
          const { b, scores } = row;
          const open = active === b.id;
          return <div key={b.id}>
            <button className="grid w-full items-center gap-2 p-4 text-left hover:bg-muted/60 lg:grid-cols-[2fr_1.2fr_1fr_1fr_1rem]"
              aria-expanded={open} onClick={() => setActive(open ? null : b.id)}>
              <span className="min-w-0 break-words font-medium">{b.name}
                <span className="block text-xs text-muted-foreground">{row.label}</span></span>
              <span>{awards[b.award] ?? awards.unknown}<span className="block text-xs text-muted-foreground">{pages[b.location_pages] ?? pages.unknown}</span></span>
              {scores.map(s => <span className="tabular-nums" key={s.engine}>{platforms[s.engine]} {" "}
                <strong>{s.total ? s.named + "/" + s.total : b.eligibility === "qualified" ? "Pending" : b.eligibility}</strong>
              </span>)}
              <ChevronDown className={"h-4 w-4 " + (open ? "rotate-180" : "")} />
            </button>
            {open && <BusinessDetail row={row} />}
          </div>;
        })}
      </Card>
    </section>
  </div>;
}

export default function Research() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setId(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  const query = useQuery({
    queryKey: ["admin-research-pilot", id],
    enabled: Boolean(id),
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 60000,
    retry: false,
    queryFn: async () => {
      const role = await supabase.rpc("has_role", { _user_id: id!, _role: "admin" });
      if (role.error) throw role.error;
      if (!role.data) return null;
      // The RPC checks admin access again before reading the private study schema.
      const { data, error } = await supabase.rpc("research_pilot_snapshot" as never);
      if (error) throw error;
      const result = data as unknown as Snapshot;
      if (!result?.study || !Array.isArray(result.markets) || !Array.isArray(result.businesses)
        || !Array.isArray(result.answers)) throw new Error("Study unavailable");
      return result;
    },
  });
  if (query.isPending) return <p role="status">Loading research…</p>;
  if (query.isError) return <Card className="space-y-3 p-5"><p role="alert">Unable to load the pilot.</p>
    <Button variant="outline" onClick={() => query.refetch()}>Retry</Button></Card>;
  if (!query.data) return <Navigate to="/" replace />;
  return <Pilot data={query.data} reload={() => query.refetch()} refreshing={query.isFetching} />;
}
