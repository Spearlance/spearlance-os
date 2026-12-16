import { useEffect, useRef, useState } from "react";
import { ChevronRight, Pause, Play, Route, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exampleCampaign, exampleConfig, exampleProviders } from "@/lib/sales/campaignExample";
import { planInstantlyImport, responsePlan, type Decision, type ResponseEvent } from "@/lib/sales/outreach";
import { collectResearch, researchDecisions, type Batch } from "@/lib/sales/runDiscovery";
import { assess } from "@/lib/sales/prospect";
import type { MapImage } from "@/lib/sales/mapImage";
import { SearchMap } from "./SearchMap";
import { EveReplay } from "./EveReplay";

const muted = "text-sm text-muted-foreground";
const badge = "rounded-full px-2.5 py-1 text-xs font-medium";
const outcomeLabels = { eligible: "Would queue", skipped: "Skipped", deferred: "On hold" };
const statusColor = {
  eligible: "bg-emerald-100 text-emerald-900",
  skipped: "bg-muted text-muted-foreground",
  deferred: "bg-amber-100 text-amber-950",
};

function ReplyExample() {
  const [event, setEvent] = useState<ResponseEvent>("report_requested");
  const action = responsePlan([event]);
  return <div className="space-y-4">
    <label className="block text-sm font-medium">Example reply
      <select className="mt-2 block w-full rounded-lg border bg-background p-2"
        value={event} onChange={e => setEvent(e.target.value as ResponseEvent)}>
        <option value="report_requested">Yes</option>
        <option value="interested">Can we talk next week?</option>
        <option value="opt_out">Please take me off your list.</option>
        <option value="other_reply">I’m out this week.</option>
      </select>
    </label>
    <div className="space-y-2 rounded-lg bg-muted/60 p-4 text-sm">
      {action.stopSequence && <p className="font-semibold">Stop the sequence</p>}
      <p>{action.suppress ? "Block future outreach to this business and email address. Do not send the report."
        : action.prepareReportReply ? "Check exclusions again, then send the requested report in the same thread. Send it only once."
        : action.notifySales ? "Notify Garrett with the reply and research so he can take the conversation from here."
        : "Keep the sequence stopped. No report goes out without a clear request."}</p>
    </div>
    <p className={muted}>This simulates a classified reply. No inbox is connected to the example.</p>
  </div>;
}

function Details({ item }: { item: Decision }) {
  const { prospect: p, draft } = item;
  const [view, setView] = useState("First email");
  const [image, setImage] = useState<MapImage>();
  return <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-5" aria-label="Company details">
    <div className="space-y-1">
      <h2 className="break-words text-lg font-semibold">{p.company}</h2>
      <p className={muted}>{p.market} · {p.rating} stars · {p.reviews} reviews</p>
      <p className="text-xs text-muted-foreground">{item.sources.join(" · ")}</p>
    </div>
    {!draft ? <div className="mt-5 space-y-2 rounded-lg bg-muted/60 p-4">
      <b className="text-sm">{outcomeLabels[item.outcome]}</b>
      <p className="text-sm">{item.reason}</p><p className={muted}>No message prepared.</p>
    </div> : <>
      {item.outcome === "deferred" && <p className="mt-3 text-sm font-medium">On hold · {item.reason}</p>}
      <div className="my-4 flex flex-wrap gap-x-4 border-b">
        {["First email", "Report", "Qualification", "After reply"].map(tab => <button key={tab} aria-pressed={view === tab}
          className={"border-b-2 py-2 text-sm font-medium " + (view === tab ? "border-primary" : "border-transparent text-muted-foreground")}
          onClick={() => setView(tab)}>{tab}</button>)}
      </div>
      {view === "First email" ? <>
        <div className="space-y-4 break-words text-sm leading-relaxed" aria-label="First email copy">
          <p className="font-semibold">{draft.subject}</p>
          <p>Hey {p.first_name.trim()},</p>
          {draft.paragraphs.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
          <p>{draft.closing}</p>
          <p>Garrett</p>
        </div>
        <p className="mt-5 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
          Plain text · No report link, attachments or tracking. The campaign supplies the sender details, business address and opt-out.
        </p>
      </> : view === "After reply" ? <ReplyExample/> : view === "Qualification" ? <div className="space-y-4 text-sm">
        <h3 className="font-semibold">Why this practice qualified</h3>
        <dl className="space-y-3">
          {[
            ["Practice owner", p.expert + " · " + p.credentials],
            ["Team size", p.scale],
            ["Growth signal", p.growth],
            ["Business email", "Published on the profile and verified. Catch-all addresses are excluded."],
            ["Search results", p.opportunity],
          ].map(([title, value]) => <div key={title}>
            <dt className="text-xs font-medium text-muted-foreground">{title}</dt>
            <dd className="mt-1">{value}</dd>
          </div>)}
        </dl>
        <p className={muted}>Sample evidence only. Team size is a clue to scale. Revenue is unknown.</p>
      </div> : <div className="space-y-4 text-sm">
        <p className="font-medium">“{p.keyword}” · {p.market}</p>
        <SearchMap prospect={p} image={image} onReady={setImage} />
        {assess(p).findings.map(text => <p key={text}>{text}</p>)}
        <p>{p.opportunity}</p>
        <div className="space-y-1 border-l-2 border-primary pl-3"><strong>First recommendation</strong><p>{p.recommendation}</p></div>
      </div>}
    </>}
  </section>;
}

// This component has no access to the real queue, auth session or provider keys.
export function AutomationPreview() {
  const [replay, setReplay] = useState(false);
  const [campaign, setCampaign] = useState(exampleCampaign);
  const [showRules, setShowRules] = useState(false);
  const [selected, setSelected] = useState("");
  const details = useRef<HTMLDivElement>(null);
  const [batch, setBatch] = useState<Batch>();
  const [failed, setFailed] = useState(false);
  const { minimumRating, minimumReviews } = campaign;
  useEffect(() => {
    let current = true;
    setFailed(false);
    setBatch(undefined);
    const rules = { ...exampleCampaign, minimumRating, minimumReviews };
    collectResearch({ ...exampleConfig, campaign: rules }, exampleProviders())
      .then(result => { if (current) setBatch(result); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [minimumRating, minimumReviews]);
  if (!batch) return <p role="status" className="p-6">{failed
    ? "The discovery simulation could not finish. No drafts were created."
    : "Checking sample listings, practice websites and search results…"}</p>;
  const decisions = researchDecisions(batch, campaign);
  const { counts } = batch;
  const { leads } = planInstantlyImport(decisions);
  const active = decisions.find(item => item.prospect.domain === selected) ?? decisions[0];
  const totals = [
    ["Found", decisions.length], ["Would queue", leads.length],
    ["Skipped", decisions.filter(item => item.outcome === "skipped").length],
    ["On hold", decisions.filter(item => item.outcome === "deferred").length],
  ] as const;
  if (replay) return <EveReplay onClose={() => setReplay(false)} />;
  return <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="space-y-2">
        <span className={badge + " bg-muted text-foreground"}>Simulation · Fictional prospects</span>
        <h1 className="text-2xl font-semibold tracking-tight">Therapy practices in Concord</h1>
        <p className={muted}>The worker runs on sample listings, websites and search results. No live searches, spending or sending.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setReplay(true)}>
          <Route/> Eve replay
        </Button>
        <Button variant="outline" size="sm" aria-expanded={showRules} onClick={() => setShowRules(!showRules)}>
          <SlidersHorizontal/> Rules
        </Button>
        <Button variant="outline" size="sm" onClick={() => setCampaign({ ...campaign, paused: !campaign.paused })}>
          {campaign.paused ? <><Play/>Resume simulation</> : <><Pause/>Pause simulation</>}
        </Button>
      </div>
    </header>
    {showRules && <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <h2 className="font-semibold">Campaign rules</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        {([["minimumReviews", "Minimum reviews", [50, 100, 150, 200]], ["minimumRating", "Minimum rating", [4, 4.5, 4.8, 4.9, 5]],
          ["dailyLimit", "Daily first contacts", [1, 2, 5, 10]]] as const).map(([key, label, options]) =>
          <label key={key}>{label}<select className="mt-1 block w-full rounded-md border bg-background p-2"
            value={campaign[key]} onChange={e => setCampaign({...campaign, [key]: Number(e.target.value)})}>
            {options.map(n => <option key={n} value={n}>{n}</option>)}
          </select></label>)}
      </div>
      <p>Check for an owner with PT credentials, a verified company address, at least {exampleConfig.minClinicians} clinicians, an active PT opening and a measured search gap. Exclude clients, opt-outs and prior outreach.</p>
      <p className={muted}>Instantly would rotate the connected inboxes assigned to the campaign. These example settings reset on reload.</p>
    </div>}
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-live="polite">
      {totals.map(([label, value]) => <div key={label} className="space-y-1 rounded-xl border bg-card px-4 py-3">
        <div className={muted}>{label}</div><div className="text-2xl font-semibold tabular-nums">{value}</div>
      </div>)}
    </div>
    <details className="rounded-xl border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium">How {counts.listings} listings became {leads.length} draft{leads.length === 1 ? "" : "s"} ready to queue</summary>
      <ol className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Websites checked", counts.sites], ["Owner profiles matched", counts.owners],
          ["Emails verified", counts.verified], ["Search reports completed", counts.measured]].map(([label, value]) =>
          <li key={label} className="rounded-lg bg-muted/60 p-3"><strong className="block text-lg">{value}</strong>{label}</li>)}
      </ol>
      <p className="mt-3 text-muted-foreground">Each report checks nine Google Maps locations, a service page and {exampleConfig.prompts.length} ChatGPT answers. A practice with strong results across all three is skipped.</p>
    </details>
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_1.15fr]">
      <div className="order-2 min-w-0 overflow-hidden rounded-xl border bg-card lg:order-1">
        <h2 className="p-4 font-semibold">Company activity</h2>
        {decisions.map(item => <button key={item.prospect.domain} aria-pressed={item === active}
          onClick={() => {
            setSelected(item.prospect.domain);
            if (window.innerWidth < 1024) details.current?.scrollIntoView?.({ block: "start" });
          }}
          className={"flex w-full items-center justify-between gap-2 border-t p-4 text-left hover:bg-muted " +
            (active === item ? "bg-muted/60" : "")}>
          <span className="min-w-0 break-words text-sm"><strong className="block font-medium">{item.prospect.company}</strong>
            <span className="text-xs text-muted-foreground">{item.reason}</span></span>
          <span className="flex shrink-0 items-center gap-1">
            <span className={badge + " " + statusColor[item.outcome]}>{outcomeLabels[item.outcome]}</span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
          </span>
        </button>)}
      </div>
      <div ref={details} className="order-1 min-w-0 scroll-mt-4 lg:order-2">
        {active && <Details key={active.prospect.domain} item={active}/>}
      </div>
    </div>
  </div>;
}
