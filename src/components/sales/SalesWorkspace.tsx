import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Plus, RefreshCw, Search, Telescope, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { blankProspect, fieldsOf, stages, type Prospect, type SalesRow } from "@/lib/sales/types";
import { compareDiscovery, relatedSites, type Suggestion } from "@/lib/sales/discovery";
import { assess } from "@/lib/sales/prospect";
import { loadQueue, claimCsv, download } from "@/lib/sales/store";
import { AutomationPreview } from "./AutomationPreview";
import { InstantlyPilot } from "./InstantlyPilot";
import { ProspectEditor } from "./ProspectEditor";

const muted = "text-sm text-muted-foreground";
const pageSize = 25;

export function SalesWorkspace() {
  // Mount the real queue only on request, and preserve unsaved edits across tabs.
  const [tab, setTab] = useState<"preview" | "research" | "instantly">(
    () => new URLSearchParams(window.location.search).get("view") === "instantly" ? "instantly" : "preview",
  );
  const [researchMounted, mountResearch] = useState(false);
  return <>
    <nav aria-label="Sales workspace" className="mx-auto grid max-w-7xl grid-cols-3 gap-2 px-4 pt-4 sm:flex sm:flex-wrap md:px-6">
      {([["preview", "Automation preview"], ["research", "Research tools"], ["instantly", "Instantly"]] as const)
        .map(([key, label]) => <Button key={key} size="sm" variant={tab === key ? "secondary" : "outline"}
          aria-label={label} className="min-w-0 px-1 sm:px-3" aria-pressed={tab === key} onClick={() => {
            if (key === "research") mountResearch(true);
            setTab(key);
          }}>
            <span className="sm:hidden">{key === "preview" ? "Preview" : key === "research" ? "Research" : label}</span>
            <span className="hidden sm:inline">{label}</span>
          </Button>)}
    </nav>
    <div hidden={tab !== "preview"}><AutomationPreview /></div>
    {researchMounted && <div hidden={tab !== "research"}><ResearchWorkspace /></div>}
    {tab === "instantly" && <InstantlyPilot />}
  </>;
}

function ResearchWorkspace() {
  const [rows, setRows] = useState<SalesRow[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [importing, setImporting] = useState(false);
  const [editor, setEditor] = useState<{ initial: Prospect; row?: SalesRow }>();
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    setBusy(true);
    setError("");
    loadQueue().then(items => {
      if (active) setRows(items);
    }).catch(() => {
      if (active) setError("Could not load prospects. Check access and refresh.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; mounted.current = false; };
  }, [revision]);

  const candidates = useMemo(() => {
    const saved = new Set(rows.map(row => row.domain));
    return suggestions.filter(item => !saved.has(item.prospect.domain));
  }, [rows, suggestions]);
  const related = useMemo(() => relatedSites(rows, candidates.map(item => item.prospect)), [rows, candidates]);
  const dataForSeo = candidates.filter(item => item.sources.includes("DataForSEO Maps")).length;
  const apify = candidates.filter(item => item.sources.includes("Apify Maps")).length;
  const overlap = candidates.filter(item => item.sources.includes("DataForSEO Maps") && item.sources.includes("Apify Maps")).length;
  function relatedNotice(domain: string) {
    const match = related.get(domain);
    if (!match) return null;
    return <span className={`block break-all text-xs font-medium ${match.stage === "suppressed" ? "text-destructive" : "text-amber-800 dark:text-amber-300"}`}>
      Related site · {match.domain} ({match.stage}) · {match.stage === "suppressed" ? "Check opt-outs before outreach" : "Check ownership"}
    </span>;
  }

  const ranked = useMemo(() => rows.map(row => ({ row, score: assess(row).score }))
    .sort((a, b) => b.score - a.score || b.row.updated_at.localeCompare(a.row.updated_at)), [rows]);
  const visible = ranked.filter(({ row }) => (!filter || row.stage === filter)
    && [row.company, row.domain, row.industry, row.market, row.expert, row.email]
      .some(text => text.toLowerCase().includes(query.toLowerCase().trim())));
  const index = Math.min(page, Math.max(0, Math.ceil(visible.length / pageSize) - 1));
  const shown = visible.slice(index * pageSize, (index + 1) * pageSize);
  const approved = shown.filter(item => item.row.stage === "approved").map(item => item.row);

  async function importFiles(files: File[]) {
    setImporting(true);
    setSuggestions([]);
    try {
      if (files.reduce((sum, file) => sum + file.size, 0) > 10 * 1024 * 1024)
        throw new Error("Choose JSON files totaling up to 10 MB.");
      const payloads = await Promise.all(files.map(async input => JSON.parse(await input.text())));
      const pool = compareDiscovery(payloads, rows.map(row => row.domain));
      if (!pool.length) throw new Error("No new business websites found. Check the export format and existing prospects.");
      setSuggestions(pool);
    } catch (e) {
      toast.error(e instanceof SyntaxError ? "Choose valid JSON files." : (e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  async function exportPage() {
    if (busy || !approved.length || !window.confirm("Mark " + approved.length +
      " approved prospects on this page as exported and download their Instantly CSV? This is a one-time export. No email will be sent.")) return;
    setBusy(true);
    try {
      const csv = await claimCsv(approved);
      if (!mounted.current) return;
      download(csv, "spearlance-instantly-" + Date.now() + ".csv", "text/csv;charset=utf-8");
      toast.success("CSV prepared. Review your campaign in Instantly before sending.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Check the export status before retrying.");
    } finally {
      if (mounted.current) setRevision(v => v + 1);
    }
  }

  const controls = <div className="flex flex-wrap gap-2">
    <input type="file" ref={file} hidden multiple accept=".json,application/json" aria-label="Discovery JSON files"
      onChange={e => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length) void importFiles(files);
      }} />
    <Button variant="outline" disabled={importing || busy || !!error} onClick={() => file.current?.click()}>
      <Upload /> {importing ? "Reading files…" : "Import discovery JSON"}
    </Button>
    <Button disabled={busy || !!error} onClick={() => setEditor({ initial: blankProspect })}><Plus /> New prospect</Button>
  </div>;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 p-4 md:p-6">
      {editor && relatedNotice(editor.initial.domain)}
      {editor ? <ProspectEditor {...editor} onBack={() => setEditor(undefined)} onSave={saved => {
        setRows(old => [saved, ...old.filter(row => row.id !== saved.id)]);
        setSuggestions(old => old.filter(({ prospect }) => prospect.domain !== editor.initial.domain && prospect.domain !== saved.domain));
        setEditor({ initial: fieldsOf(saved), row: saved });
      }} /> : <>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Outbound sales</h1>
            <p className={muted}>Internal research and review. No emails are sent here.</p>
          </div>
          {controls}
        </header>
        <p className={muted}>Compare DataForSEO Maps, Apify Maps, Leads Finder or company lists. Select JSON files together, up to 10 MB total. Contact details stay out of the import.</p>
        {candidates.length > 0 && <section className="rounded-xl border p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Review {candidates.length} new {candidates.length === 1 ? "website" : "websites"}</h2>
            <Button size="sm" variant="ghost" onClick={() => setSuggestions([])}>Dismiss</Button>
          </div>
          {dataForSeo > 0 && apify > 0 && <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
            <span>DataForSEO Maps {dataForSeo}</span><span>Apify Maps {apify}</span><span>Both {overlap}</span>
          </div>}
          <p className={muted}>Details come from the first source listed. Review the location before saving.</p>
          <div className="mt-3 max-h-56 divide-y overflow-y-auto">
            {candidates.map(({ prospect: item, sources, multiplePlaces }) => <button key={item.domain} className="flex w-full flex-wrap justify-between gap-2 p-2 text-left text-sm hover:bg-muted"
              onClick={() => setEditor({ initial: item })}>
              <span className="min-w-0 [overflow-wrap:anywhere]"><strong>{item.company}</strong>
                <span className="block md:inline"><span className="hidden md:inline"> · </span>{item.domain}</span>
                <span className="block text-xs text-muted-foreground">{sources.join(" · ")}</span>
                {multiplePlaces && <span className="block text-xs font-medium text-amber-800 dark:text-amber-300">Multiple Maps listings share this website</span>}
                {relatedNotice(item.domain)}</span>
              <span className="min-w-0 break-words">{[item.market, item.rating !== null && item.rating + " ★",
                item.reviews !== null && item.reviews + " reviews"].filter(Boolean).join(" · ")}</span>
            </button>)}
          </div>
        </section>}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Pipeline totals">
          {["research", "approved", "interested", "booked"].map(stage =>
            <button key={stage} aria-pressed={filter === stage} onClick={() => {
              setFilter(filter === stage ? "" : stage); setPage(0); setQuery("");
            }} className={"rounded-xl border bg-card p-4 text-left hover:bg-muted " + (filter === stage ? "ring-2 ring-primary" : "")}>
              <span className={muted + " capitalize"}>{stage}</span>
              <span className="mt-1 block text-2xl font-semibold">{busy || error ? "…" : rows.filter(row => row.stage === stage).length}</span>
            </button>)}
        </section>
        <section className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-2 border-b p-4">
            <div className="relative min-w-40 flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input aria-label="Search prospects" className="pl-9" placeholder="Company, expert or market" value={query}
                onChange={e => { setQuery(e.target.value); setPage(0); }} />
            </div>
            <select aria-label="Sales stage" className="h-10 rounded-md border bg-background px-3 text-sm capitalize"
              value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }}>
              <option value="">All stages</option>
              {stages.map(stage => <option key={stage}>{stage}</option>)}
            </select>
            <Button variant="outline" disabled={busy} aria-label="Refresh" onClick={() => setRevision(v => v + 1)}><RefreshCw /></Button>
            <Button variant="outline" disabled={busy || !!error || !approved.length} onClick={exportPage}>
              <Download /> Export approved on page ({approved.length})
            </Button>
          </div>
          {error ? <p className="p-6 text-destructive" role="alert">{error}</p> :
            busy ? <p role="status" className="p-6">Updating queue…</p> :
            !shown.length ? <div className="mx-auto max-w-md space-y-3 px-6 py-12 text-center">
              <Telescope className="mx-auto h-8 w-8" />
              <h2 className="font-semibold">{rows.length ? "No matching prospects" : "Find your first prospect"}</h2>
              <p className={muted}>{rows.length ? "Try another stage or search term." :
                "Start with an owner-led business and look for expertise, growth and strong reviews."}</p>
            </div> : <>
              <ul className="divide-y">
                {shown.map(({row, score}) => <li key={row.id}>
                  <button onClick={() => setEditor({ initial: fieldsOf(row), row })}
                    className="grid w-full grid-cols-[1fr_auto] items-center gap-3 px-4 py-4 text-left text-sm hover:bg-muted md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_8rem_5rem]">
                    <span className="min-w-0"><strong className="block truncate">{row.company}</strong>
                      <span className="block truncate text-muted-foreground">{row.domain}</span>
                      {relatedNotice(row.domain)}</span>
                    <span className="min-w-0 truncate">{row.market}<span className="block truncate text-muted-foreground">{row.industry}</span></span>
                    <span className="w-fit rounded-md bg-muted px-2 py-1 text-xs capitalize">{row.stage}</span>
                    <span className="text-right font-medium tabular-nums">{score} / 100</span>
                  </button>
                </li>)}
              </ul>
              <footer className="flex items-center justify-between gap-3 border-t p-3">
                <p className={muted}>{visible.length} prospects · Page {index + 1}</p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={!index} onClick={() => setPage(index-1)}>Previous</Button>
                  <Button variant="outline" size="sm" disabled={(index+1)*pageSize >= visible.length} onClick={() => setPage(index+1)}>Next</Button>
                </div>
              </footer>
            </>}
        </section>
      </>}
    </div>
  );
}
