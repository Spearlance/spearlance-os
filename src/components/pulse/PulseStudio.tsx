import { useState } from "react";
import { Activity, ArrowLeft, BellOff, Check, ChevronRight, Eye, Pencil, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reply } from "@/pages/PulseLink";
import { Cadence } from "./Cadence";
import { LinkControls } from "./LinkControls";
import { PulseReportView } from "./PulseReportView";
import { nextReview } from "@/lib/pulse/cadence";
import { buildReport, categories, needsReply, sections, suggestions, type Draft, type Entry, type Settings } from "@/lib/pulse/model";
import { saveWorkspace, type Access } from "@/lib/pulse/store";
import type { PulseData } from "@/lib/pulse/types";

type Props = {
  client?: string; name: string; sample: boolean; data: PulseData; unavailable: string[];
  settings: Settings; revision?: number; access?: Access[];
};
const box = "min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-950 sm:p-5";
const control = "w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-950 focus:ring-1 focus:ring-emerald-700";
const primary = "bg-slate-950 text-white hover:bg-slate-800";
const panels = ["Review", "Cadence", "Report sections", "Links & replies"] as const;
type Panel = typeof panels[number];

export function PulseStudio({client, name, sample, settings, data, unavailable, revision = 0, access = []}: Props) {
  const [saved, setSaved] = useState({settings, revision});
  const [plan, setPlan] = useState(settings);
  const [links, setLinks] = useState(access);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [panel, setPanel] = useState<Panel>("Review");
  const [reply, setReply] = useState<Draft | null>(null);
  const [preview, setPreview] = useState(false);
  const [edit, setEdit] = useState<Draft | null>(null);
  const answered = new Set(links.filter(l => l.answer).map(l => l.draft));
  const report = buildReport(name, data, {...plan, drafts:plan.drafts.filter(d => !answered.has(d.id))});
  const pending = plan.drafts.filter(d => !d.approved).length;
  const dirty = plan !== saved.settings;
  const ideas = suggestions(data).filter(s => !plan.drafts.some(d => d.source === s.body || d.body === s.body));
  const [query, setQuery] = useState("");
  const selected = plan.drafts.filter(d => d.approved && !answered.has(d.id));
  const digest = selected.filter(d => !needsReply(d));
  const sms = plan.cadence.channel === "sms";
  const copy = digest.slice(0, sms ? 1 : 4).map(d => d.body).join("\n\n");
  function change(patch: Partial<Settings>) {
    setPlan({...plan, ...patch});
    setMessage("");
  }
  async function save() {
    setBusy(true);
    try {
      const rev = client ? await saveWorkspace(client, saved.revision, plan) : saved.revision + 1;
      setSaved({settings: plan, revision: rev});
      setMessage(client ? "Saved privately." : "Saved for this preview. Reload to reset.");
    } catch (error) {
      setMessage(error instanceof Error && error.message === "STALE" ? "Someone else updated Pulse. Reload before saving." : "Couldn’t save. Your changes are still on this screen.");
    } finally { setBusy(false); }
  }
  function compose(entry: Entry, source?: string) {
    setEdit({...entry, id: crypto.randomUUID(), date:new Date().toISOString(), approved:false, source});
  }
  function commitEdit() {
    if (!edit?.body.trim()) return;
    const next = {...edit, approved:false, body:edit.body.trim(), assignee:needsReply(edit) ? edit.assignee?.trim() : undefined};
    change({drafts: [next, ...plan.drafts.filter(d => d.id !== edit.id)]});
    setEdit(null);
  }
  if (reply && !client) return <>
    <Button variant="outline" onClick={() => setReply(null)}>Back to review</Button>
    <p className="mt-4 text-sm">Use a fictional answer. This simulation stays on this page and sends nothing.</p>
    <Reply token="" request={{name, question:reply.body, assignee:reply.assignee}} simulate={answer => {
      const date = new Date().toISOString();
      setLinks([{id:crypto.randomUUID(), kind:"request", created_at:date, draft:reply.id, answer,
        answered_at:date, question:reply.body, assignee:reply.assignee, expires_at:null}, ...links]);
      setReply(null);
      setPanel("Links & replies");
    }} />
  </>;
  if (preview) return <div className="mx-auto max-w-5xl">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <Button onClick={() => setPreview(false)} variant="outline"><ArrowLeft className="mr-2 h-4 w-4" />Back to review</Button>
      <p className="text-xs">{sample ? "Sample data · " : ""}Private preview · No messages sent</p>
    </div>
    <div className="overflow-hidden rounded-2xl border"><PulseReportView report={report} /></div>
  </div>;
  return <div className="mx-auto min-w-0 max-w-6xl space-y-5 [overflow-wrap:anywhere]">
    <header className="rounded-2xl bg-[#101c19] p-5 text-white sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xl font-semibold tracking-tight"><Activity className="text-[#31e87c]" />Pulse</div>
        <span className="inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-1.5 text-xs"><BellOff size={14} />Delivery off</span>
      </div>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{name}</h1>
          <p className="mt-2 text-sm text-slate-300">{pending} awaiting review · Next review {nextReview(plan.cadence)}</p></div>
        <Button disabled={!!edit} onClick={() => setPreview(true)} className="bg-[#55ed91] text-slate-950 hover:bg-[#74f3a7]"><Eye className="mr-2 h-4 w-4" />Preview client view</Button>
      </div>
    </header>
    {sample && <p className="text-sm">Sample data for the PPT4Kids pilot. {client ? "Changes stay in development." : "Changes last until you reload."} No messages can be sent.</p>}
    {unavailable.length > 0 && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Couldn’t load {unavailable.join(", ")}. Reload before sharing a snapshot.</p>}
    <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
      <nav className="grid w-full grid-cols-2 gap-1 sm:flex sm:w-auto sm:flex-wrap" aria-label="Manage Pulse">
        {panels.map(p => <button key={p} type="button" aria-current={panel === p ? "page" : undefined}
          onClick={() => setPanel(p)} disabled={!!edit}
          className="rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-slate-100 hover:text-slate-950 disabled:opacity-60 aria-[current=page]:bg-slate-950 aria-[current=page]:text-white">{p}</button>)}
      </nav>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs" role="status">{message || (dirty ? "Unsaved changes" : "Drafts only")}</span>
        <Button disabled={busy || !dirty || !!edit} className={primary} onClick={save}>{busy ? "Saving…" : "Save changes"}</Button>
      </div>
    </div>
    {panel === "Cadence" && <Cadence value={plan.cadence} onChange={cadence => change({cadence})} />}
    {panel === "Report sections" && <section className={box}>
      <h2 className="text-lg font-semibold">Include in the client view</h2>
      <p className="text-slate-600">The feed and Needs you show approved items only. Each selected section includes all its client-facing records. Review them before making a link.</p>
      {sections.map((s,i) => <label key={s} className="flex items-center gap-3 border-t pt-3">
        <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={plan.sections.includes(s)}
          onChange={e => change({sections:sections.filter(t => t === s ? e.target.checked : plan.sections.includes(t))})} />
        <span><span className="font-semibold">{s}</span><span className="block text-slate-600">{[
          data.metrics.length + " metrics · " + data.ranks.length + " rankings · " + (data.ai?.checks ?? 0) + " AI checks",
          data.questions.length + " buyer questions · " + data.authority.length + " authority sources",
          data.experts.length + " expert profiles and approved opportunities",
        ][i]}</span></span>
      </label>)}
    </section>}
    {panel === "Links & replies" && <LinkControls client={client} report={report} drafts={plan.drafts} links={links} setLinks={setLinks} blocked={dirty} unavailable={unavailable} />}
    {panel === "Review" && <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="min-w-0 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Review queue</h2>
          <Button variant="outline" disabled={!!edit} onClick={() => compose({category:"Update",body:""})}><Plus size={15} className="mr-1" />New draft</Button>
        </div>
        {edit && <form id="pulse-studio-form" className={box} onSubmit={event => {event.preventDefault(); commitEdit();}}>
          <label className="block font-medium">Update type
            <select className={control} value={edit.category} onChange={e => setEdit({...edit, category:e.target.value as Entry["category"]})}>
              {categories.map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="block font-medium">Client-facing text
            <textarea required className={control} rows={4} maxLength={500} value={edit.body} onChange={e => setEdit({...edit,body:e.target.value})} />
          </label>
          {needsReply(edit) && <label className="block font-medium">For
            <input className={control} required list="pulse-experts" placeholder="Expert or team member" value={edit.assignee ?? ""} maxLength={80} onChange={e => setEdit({...edit,assignee:e.target.value})}/>
            <datalist id="pulse-experts">{data.experts.map((v,i) => <option key={i} value={v.name} />)}</datalist>
          </label>}
          <div className="flex gap-2">
            <Button className={primary} disabled={!edit.body.trim() || (needsReply(edit) && !edit.assignee?.trim())}>Keep as draft</Button>
            <Button type="button" variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
          </div>
        </form>}
        {!plan.drafts.length && !edit && <p className={box}>Choose a suggestion or write an update. Nothing enters the client feed without your approval.</p>}
        {plan.drafts.map(d => {
          const linked = links.some(l => l.draft === d.id && (l.answer || Date.parse(l.expires_at) > Date.now()));
          return <article key={d.id} className={box}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{d.category}{d.assignee && " · " + d.assignee}</p>
              <span className={d.approved ? "text-xs text-emerald-800" : "text-xs text-amber-800"}>{answered.has(d.id) ? "Reply received" : d.approved ? "Approved for preview" : "Awaiting review"}</span>
            </div>
            <p className="whitespace-pre-wrap leading-relaxed">{d.body}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={!!edit || answered.has(d.id)} onClick={() => change({drafts:plan.drafts.map(row => row.id === d.id ? {...d,approved:!d.approved} : row)})}>
                {!d.approved && <Check size={15} className="mr-1" />}{d.approved ? "Remove approval" : "Approve"}</Button>
              {!linked && <>
                <Button variant="ghost" size="sm" disabled={!!edit} onClick={() => setEdit(d)}><Pencil size={14} className="mr-1" />Edit</Button>
                <Button variant="ghost" size="sm" disabled={!!edit} onClick={() => change({drafts:plan.drafts.filter(row => row.id !== d.id)})}><X size={15} className="mr-1" />Remove</Button>
              </>}
              {!client && needsReply(d) && d.approved && !linked && <Button variant="outline" size="sm" disabled={!!edit}
                onClick={() => setReply(d)}>Try private reply</Button>}
              {linked && <Button variant="ghost" size="sm" disabled={!!edit} onClick={() => setPanel("Links & replies")}>View request</Button>}
            </div>
          </article>;
        })}
      </div>
      <aside className="min-w-0 space-y-4">
        <div className={box}>
          <h2 className="font-semibold">{sms ? "Text message" : "Email"} preview</h2>
          <div className="whitespace-pre-wrap rounded-xl bg-[#edfaf2] p-4 leading-relaxed">
            {copy ? <>{!sms && <p className="mb-2 font-semibold">Your Pulse update from Spearlance</p>}{copy}<p className="mt-2 text-emerald-800">[View your Pulse]</p></> : "Approve a general update to preview your digest."}
          </div>
          <p className="text-xs text-slate-600">Draft only. Private requests stay separate from the digest.</p>
        </div>
        <div className={box}>
          <h2 className="font-semibold">Suggested from your records</h2>
          <input type="search" aria-label="Find a buyer question" className={control} placeholder="Find a buyer question" value={query} onChange={e => setQuery(e.target.value)} />
          <div className="divide-y divide-slate-200">
            {(query.trim() ? data.questions.filter(q => q.question.toLowerCase().includes(query.toLowerCase().trim())).slice(0,10)
              .map(q => ({category:"Expert question" as const, body:q.question})) : ideas).map((s,i) =>
              <button type="button" key={i} disabled={!!edit || s.body.length > 500 || plan.drafts.some(d => d.source === s.body || d.body === s.body)}
                className="flex w-full items-center gap-3 py-3 text-left leading-relaxed hover:text-emerald-800 disabled:opacity-50"
                onClick={() => {compose(s,s.body); window.requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#pulse-studio-form textarea')?.focus());}}>
                <span className="flex-1"><span className="mb-1 block text-xs font-medium text-emerald-700">{s.category}</span>{s.body}</span>
                <ChevronRight className="shrink-0" size={16} />
              </button>)}
          </div>
          {query.trim() && !data.questions.some(q => q.question.toLowerCase().includes(query.toLowerCase().trim())) && <p>No matching buyer questions.</p>}
        </div>
      </aside>
    </div>}
  </div>;
}
