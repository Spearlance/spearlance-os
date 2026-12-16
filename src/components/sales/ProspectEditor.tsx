import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { assess, isPublicUrl } from "@/lib/sales/prospect";
import { GridInput, SearchMap } from "./SearchMap";
import { currentImage, mapKey, type MapImage } from "@/lib/sales/mapImage";
import { reportHtml } from "@/lib/sales/report";
import { download, moveProspect, normalized, recoverCsv, saveResearch } from "@/lib/sales/store";
import { fieldsOf, type Prospect, type SalesRow, type Stage } from "@/lib/sales/types";

const tabs = ["Business", "Search results", "Report & email"];
type Next = Exclude<Stage, "exported">;
const moves: Partial<Record<Stage, Next[]>> = {
  approved: ["research", "closed"], exported: ["interested", "booked", "won", "closed"],
  interested: ["booked", "won", "closed"], booked: ["won", "closed"],
};
const numberFields = ["reviews", "rating", "organic", "mentions", "prompts"];
const section = "rounded-xl border bg-card p-5 space-y-4";
const grid = "grid gap-4 sm:grid-cols-2";
const supporting = "text-sm text-muted-foreground";

type Props = {
  initial: Prospect;
  row?: SalesRow;
  onSave: (row: SalesRow) => void;
  onBack: () => void;
};

export function ProspectEditor({ initial, row, onSave, onBack }: Props) {
  const [draft, setDraft] = useState<Prospect>(initial);
  const [image, setImage] = useState<MapImage>();
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const locked = !!row && row.stage !== "research";
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
  const p = normalized(draft);
  const mapped = currentImage(p, image);
  const { score, blockers, intro, subject, findings, closing } = assess({
    ...p, verified: locked ? p.verified : verified,
  });

  if (!mapped && mapKey(p)) blockers.push("Preview the current street map.");

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function field(key: keyof Prospect, label: string, hint = "", multiline = false) {
    const numeric = numberFields.includes(key);
    const attrs = {
      value: String(draft[key] ?? ""),
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.target.value;
        setVerified(false);
        setDraft(old => ({ ...old, [key]: numeric ? (value ? Number(value) : null) : value }));
      },
    };
    return (
      <label className="block min-w-0 space-y-1 text-sm font-medium">
        <span>{label}</span>
        {multiline ? <Textarea {...attrs} /> :
          <Input {...attrs} type={numeric ? "number" : key === "checked_on" ? "date" : "text"}
            step={key === "rating" ? 0.1 : undefined} />}
        {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
      </label>
    );
  }

  async function save(stage?: Next) {
    if (busy) return;
    if (stage === "suppressed" && !window.confirm("Permanently suppress the saved domain and email in Sales? Also stop any active campaign in Instantly.")) return;
    if (stage === "closed" && !window.confirm("Close this prospect permanently?")) return;
    setBusy(true);
    try {
      const saved = stage && row ? await moveProspect(row, stage, verified) : await saveResearch(p, row);
      onSave(saved);
      // Rebuild the editable fields from what the server actually committed.
      setDraft(fieldsOf(saved));
      setVerified(false);
      toast.success(stage ? "Sales stage updated" : "Research saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save this prospect.");
    } finally {
      setBusy(false);
    }
  }

  async function recover() {
    if (!row || busy || !window.confirm("Only recover a missed download. Check Instantly for previous imports and new opt-outs first. Continue?")) return;
    setBusy(true);
    try {
      const { csv, saved } = await recoverCsv(row);
      onSave(saved);
      download(csv, "recovered-" + saved.domain + ".csv", "text/csv;charset=utf-8");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Recovery failed.");
    } finally {
      setBusy(false);
    }
  }

  function makeReport() {
    try {
      download(reportHtml(p, image), (p.domain || "prospect") + "-visibility.html", "text/html;charset=utf-8");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Check the report inputs.");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" disabled={busy} onClick={() => {
          if (!dirty || window.confirm("Discard unsaved changes?")) onBack();
        }}><ArrowLeft /> Prospects</Button>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm capitalize">{dirty ? "Unsaved changes" : row?.stage || "New"}</span>
          {!locked && <Button onClick={() => save()} disabled={busy || (!dirty && !!row)}>Save research</Button>}
          {row && moves[row.stage]?.map(stage =>
            <Button key={stage} variant="outline" disabled={busy} onClick={() => save(stage)}>
              {stage === "research" ? "Withdraw approval" : "Mark " + stage}
            </Button>)}
          {row?.stage === "research" && <Button variant="outline" disabled={busy || dirty} onClick={() => save("closed")}>Close</Button>}
          {row && row.stage !== "suppressed" &&
            <Button variant="ghost" className="text-destructive" disabled={busy || dirty} onClick={() => save("suppressed")}>Suppress</Button>}
        </div>
      </div>
      <h1 className="break-words text-2xl font-semibold tracking-tight">{p.company || "New prospect"}</h1>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_292px] xl:grid-cols-[minmax(0,1fr)_330px]">
        <section className="min-w-0 space-y-4">
          <nav aria-label="Research steps" className="flex flex-wrap gap-2">
            {tabs.map((name, i) => <Button key={name} size="sm" variant={tab === i ? "default" : "outline"}
              aria-pressed={tab === i} onClick={() => setTab(i)}>{i + 1}. {name}</Button>)}
          </nav>
          <fieldset disabled={busy || locked} className="min-w-0 space-y-4">
            {tab === 0 && <>
              <div className={section}>
                <h2 className="font-semibold">Business and contact</h2>
                <div className={grid}>
                  {field("company", "Company")}
                  {field("domain", "Website or domain")}
                  {field("industry", "Industry")}
                  {field("market", "City and state")}
                  {field("first_name", "Contact first name")}
                  {field("email", "Business email")}
                  {field("reviews", "Google reviews")}
                  {field("rating", "Google rating", "Out of five")}
                </div>
              </div>
              <div className={section}>
                <h2 className="font-semibold">Expert and growth signals</h2>
                <p className={supporting}>Private research. Record sources and label estimates. One location is enough.</p>
                <div className={grid}>
                  {field("expert", "Owner or principal expert")}
                  {field("credentials", "Credentials and role")}
                </div>
                {field("expert_url", "Expert profile URL")}
                {field("scale", "Evidence of business size", "Revenue estimate, team size or other evidence of capacity.", true)}
                {field("growth", "Evidence of growth", "Look for hiring, new services or open capacity.", true)}
              </div>
            </>}
            {tab === 1 && <div className={section}>
              <h2 className="font-semibold">Search measurements</h2>
              <p className={supporting}>Record completed checks only. Leave failed or unknown measurements blank.</p>
              <div className={grid}>
                {field("keyword", "Service search term")}
                {field("checked_on", "Date checked")}
              </div>
              {field("maps", "Nine Google Maps ranks", "Enter ranks 1 to 100 separated by commas, from top left to bottom right. X means outside the first 100.")}
              {!locked && <GridInput onChange={map_coordinates => {
                setVerified(false);
                setDraft(old => ({ ...old, map_coordinates }));
              }} />}
              {field("map_coordinates", "Search coordinates", "Paste nine latitude,longitude pairs, one per line in the same order as the ranks. Use the actual search locations.", true)}
              {field("organic", "Organic position", "Enter 1 to 10 for the service page, or 11 for outside the top ten.")}
              <div className={grid}>
                {field("prompts", "ChatGPT answers tested")}
                {field("mentions", "Answers naming the business")}
              </div>
              {field("evidence", "Private evidence", "Include the result URLs, service page and exact prompts. Keep patient information out.", true)}
              {field("opportunity", "What stood out", "Shown in both the report and the email.", true)}
              {field("recommendation", "First recommended change", "Shown in the prospect’s report.", true)}
            </div>}
            {tab === 2 && <div className={section}>
              <h2 className="font-semibold">Review the report</h2>
              <p className={supporting}>Download and check the HTML report. Host the reviewed copy separately and test its link before approval.</p>

              {field("report_url", "Hosted report URL", "Use a unique HTTPS link.")}
              {field("proof", "Relevant case study", "Use a verified result from a similar business.", true)}
            </div>}
          </fieldset>
          {row?.stage === "exported" && <Button disabled={busy} variant="outline" onClick={recover}>Recover CSV</Button>}
          {tab > 0 && <SearchMap key={mapKey(p)} prospect={p} image={image} onReady={setImage} />}
          {tab === 2 && <Button variant="outline" disabled={!mapped} onClick={makeReport}><Download /> Download report</Button>}
          {tab === 2 && <div className={section + " break-words text-sm"}>
            <p className="font-semibold">{subject}</p>
            <p>Hey {p.first_name || "[first name]"},</p>
            <p>{intro}</p>
            <ul className="list-disc space-y-1 pl-5">{findings.map(line => <li key={line}>{line}</li>)}</ul>
            <p>{p.opportunity}</p>
            {isPublicUrl(p.report_url) && <a className="inline-block underline" href={p.report_url} target="_blank" rel="noopener noreferrer">View the full report</a>}
            <p>{p.proof}</p><p>{closing}</p>
            <p className={supporting}>Configure sender details and opt-out in Instantly. Sales never sends email.</p>
          </div>}
          {tab < 2 && <Button variant="outline" onClick={() => setTab(tab + 1)}>{tabs[tab+1]} <ArrowRight /></Button>}
        </section>
        <aside className={section}>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Opportunity score</h2>
            <span className="text-2xl font-bold tabular-nums">{score}<span className={supporting}> / 100</span></span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary" style={{width: score + "%"}} />
          </div>
          <p className={supporting}>Based on expertise, scale, growth, reviews and measured search gaps.</p>
          {locked ? <p className="text-sm capitalize">{row?.stage}</p> : <>
            <h3 className="font-medium">{blockers.length ? "Before approval" : "Review complete"}</h3>
            <ul className="list-disc space-y-2 pl-4 text-sm text-muted-foreground">
              {blockers.map(b => <li key={b}>{b}</li>)}
            </ul>
            {tab === 2 && <>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={verified}
                disabled={!mapped || busy || !row || dirty} onChange={e => setVerified(e.target.checked)} />
                I checked the contact, client conflicts, opt-outs, evidence, case study and the map in the hosted report.</label>
              {(!row || dirty) && <p className={supporting}>Save research before confirming.</p>}
              <Button disabled={busy || dirty || !row || blockers.length > 0} onClick={() => save("approved")}><Check /> Approve for export</Button>
            </>}
          </>}
        </aside>
      </div>
    </div>
  );
}
