import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronRight, Circle, CircleCheck, CircleDashed, CircleDot, CircleEllipsis, Search, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { AuthorityMapSection } from "@/components/fulfillment/authority/AuthorityMapSection";
import { publicUrl } from "@/lib/pulse/graph";
import type { PulseData } from "@/lib/pulse/types";

import { MapRankings } from "./MapRankings";

type Props = { data: PulseData };
const panel = "pl-panel min-w-0 space-y-4 p-4 text-sm sm:p-6";
const heading = "pl-section-title";
const muted = "text-sm text-slate-600";

export function Searchable<T>({ label, rows, terms, children }: {
  label: string;
  rows: T[];
  terms: (row: T) => string;
  children: (visible: T[]) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(12);
  const search = query.toLowerCase().trim();
  const matches = search ? rows.filter(row => terms(row).toLowerCase().includes(search)) : rows;
  return <>
    {(rows.length > 6 || query) && <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-slate-200 px-3 focus-within:ring-2 focus-within:ring-emerald-700">
        <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        <input type="search" aria-label={label} placeholder={label} value={query}
          onChange={event => { setQuery(event.target.value); setLimit(12); }}
          className="min-w-0 bg-transparent text-base outline-none sm:text-sm" />
      </label>
      <span role="status" className="text-xs text-slate-500">
        Showing {Math.min(limit, matches.length)} of {matches.length}
      </span>
    </div>}
    {matches.length ? children(matches.slice(0, limit)) : <p className={muted}>No matches. Try different filters.</p>}
    {matches.length > limit && <button type="button" className="min-h-11 font-medium text-emerald-700 hover:underline"
      onClick={() => setLimit(limit + 12)}>Show more</button>}
  </>;
}

function dateLabel(value: string) {
  const day = new Date(value);
  return Number.isNaN(day.getTime()) ? value : day.toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}

function Delta({ value }: { value?: number }) {
  if (value == null) return <span className="text-xs text-slate-500">Baseline</span>;
  if (value === 0) return <span className="text-xs text-slate-500">Steady</span>;
  const Icon = value > 0 ? ArrowUp : ArrowDown;
  return <span className={`inline-flex items-center gap-0.5 font-medium ${value > 0 ? "text-emerald-700" : "text-amber-800"}`}>
    <span className="sr-only">{value > 0 ? "Up" : "Down"} </span>
    <Icon className="h-3.5 w-3.5" aria-hidden />{Math.abs(value).toLocaleString("en-US")}
  </span>;
}

function Rankings({ rows }: { rows: PulseData["ranks"] }) {
  const [selected, setSelected] = useState<"Search" | "Maps">("Search");
  const channels = (["Search", "Maps"] as const).filter(key => rows.some(r => r.channel === key));
  const channel = channels.length > 1 ? selected : channels[0];
  const maps = channel === "Maps";
  const list = rows.filter(row => row.channel === channel && (!maps || row.points > 0));
  const datedTogether = list.length && list.every(r => r.date === list[0].date && r.previousDate === list[0].previousDate);
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className={heading}>{"Google rankings"}</h2>
      {channels.length > 1 && <div className="flex rounded-xl bg-[#eaf0ec] p-1">
        {channels.map(name => <button type="button" key={name} aria-pressed={name === channel}
          onClick={() => setSelected(name)}
          className="min-h-11 rounded-lg px-4 font-medium aria-pressed:bg-white aria-pressed:shadow-sm">{name}</button>)}
      </div>}
    </div>
    {!list.length ? <p className={muted}>No ranking checks are available yet.</p> : <>
      <p className={muted}>{maps
        ? "How many places showed you in the top three on Google Maps."
        : "Your position in unpaid search results. The closer to #1, the better."}</p>
      {datedTogether && <p className="text-xs text-[#5b6e67]">{dateLabel(list[0].date)}
        {list[0].previousDate && " compared with " + dateLabel(list[0].previousDate)}</p>}
      <Searchable key={channel} label="Search terms or locations" rows={list} terms={r => r.keyword + " " + r.location}>
        {visible => <table aria-label={maps ? "Top three coverage" : "Search positions"} className="w-full table-fixed text-right text-[13px] tabular-nums sm:text-sm">
          <thead className="border-b border-slate-200 text-slate-500"><tr>
            <th scope="col" className="pb-2 text-left font-medium">Search term</th>
            <th scope="col" className="w-[24%] pb-2 font-medium">Latest</th>
            <th scope="col" className="w-[25%] pb-2 font-medium">Change</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">{visible.map((r, i) => {
            const delta = r.previous == null ? undefined : maps ? r.current - r.previous : r.previous - r.current;
            const rank = (value: number) => maps ? `${value} of ${r.points}` : `#${value}`;
            return <tr key={i}>
              <th scope="row" className="py-3 pr-2 text-left font-medium [overflow-wrap:anywhere]">
                {r.keyword}
                <span className="mt-1 block text-xs font-normal text-[#5b6e67]">{[r.location, !datedTogether && dateLabel(r.date)].filter(Boolean).join(" · ")}</span>
              </th>
              <td className="font-semibold">{rank(r.current)}
                {r.previous != null && <span className="mt-1 block text-[11px] font-normal text-[#5b6e67] sm:text-xs">
                  was {rank(r.previous)}{!datedTogether && r.previousDate && " on " + dateLabel(r.previousDate)}
                </span>}
              </td>
              <td><Delta value={delta} /></td>
            </tr>;
          })}</tbody>
        </table>}
      </Searchable>
      {list.some(r => r.previous == null) && <p className="text-xs text-slate-500">
        Baseline means we have one check and need another to measure change.
      </p>}
    </>}
  </section>;
}

export function Performance({ data }: Props) {
  const { metrics, ai } = data;
  return <div className="space-y-4">
    <MapRankings ranks={data.ranks} />
    {metrics.length > 0 && <div className="pl-panel grid grid-cols-2 divide-x divide-[#e2e9e5] py-4 sm:py-6">
      {metrics.map((metric, i) => <section className="min-w-0 space-y-1.5 px-3.5 text-[13px] only:col-span-2 sm:px-6 sm:text-sm" key={i}>
        <h2 className="font-medium">{metric.label}</h2>
        <div className="text-3xl font-semibold tracking-tight">{metric.value.toLocaleString("en-US")}</div>
        {metric.previous != null && <p><Delta value={metric.value - metric.previous} /> from {metric.previous.toLocaleString("en-US")}</p>}
        <p className="text-xs text-[#5b6e67]">{metric.period}</p>
      </section>)}
    </div>}
    {ai?.checks > 0 && <section className="pl-panel space-y-3 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className={heading}>AI visibility</h2>
        <span className="text-xs text-[#5b6e67]">{ai.period}</span>
      </div>
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-[#e2eee7]">
        <div className="h-full rounded-full bg-[#098658]" style={{ width: 100 * ai.mentions / ai.checks + "%" }} />
      </div>
      <p className="text-sm"><strong>{ai.mentions} of {ai.checks}</strong> AI {ai.checks === 1 ? "answer" : "answers"} mentioned you.</p>
    </section>}
    <Rankings rows={data.ranks} />
  </div>;
}

const coverage = {
  adequate: { title: "Answered", Icon: CircleCheck, tone: "bg-[#e1f6e9] text-[#086441]", explanation: "Your website answers this question." },
  unknown: { title: "Not evaluated", Icon: CircleDashed, tone: "bg-slate-100 text-slate-600", explanation: "We haven’t checked your website for an answer yet." },
  unanswered: { title: "Unanswered", Icon: Circle, tone: "bg-[#ffebe4] text-[#963f25]", explanation: "We couldn’t find an answer on your website. This could be a good topic for a new FAQ or article." },
  partial: { title: "Partial answer", Icon: CircleDot, tone: "bg-[#fff2d6] text-[#86510e]", explanation: "Your website covers part of this question. A more specific answer could help people decide what to do next." },
  needs_review: { title: "Needs review", Icon: CircleEllipsis, tone: "bg-indigo-50 text-indigo-800", explanation: "We found a possible answer and need to check it for accuracy." },
};

type Question = PulseData["questions"][number];
function QuestionCard({ row }: { row: Question }) {
  const { title, Icon, tone, explanation } = coverage[row.coverage];
  const page = publicUrl(row.page);
  const badge = <span className={"inline-flex w-fit items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium sm:text-xs " + tone}>
    <Icon size={13} className="shrink-0" aria-hidden />{title}
  </span>;
  return <li className="min-w-0">
    <Dialog.Root>
      <Dialog.Trigger className="pl-card flex h-full min-h-40 w-full flex-col items-start gap-3 p-3 text-left min-[370px]:p-4 sm:min-h-48 sm:p-5">
        {badge}
        <span className="flex-1 text-[14px] font-semibold leading-snug tracking-[-0.02em] min-[380px]:text-[15px] sm:text-lg">{row.question}</span>
        <span className="flex w-full items-center justify-between gap-1 text-xs text-[#5b6e67]">
          {row.stage || "Details"} <ChevronRight size={16} aria-hidden className="shrink-0" />
        </span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[#071e17]/50 backdrop-blur-sm" />
        <Dialog.Content className="pl-sheet fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[86dvh] max-w-lg space-y-4 overflow-auto rounded-t-3xl p-6 pb-[max(24px,env(safe-area-inset-bottom))] sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
          <div className="flex items-center justify-between">
            {badge}
            <Dialog.Close aria-label="Close question" className="grid h-11 w-11 place-items-center rounded-full bg-white"><X size={20} /></Dialog.Close>
          </div>
          {row.stage && <p className="text-sm text-[#5b6e67]">{row.stage}</p>}
          <Dialog.Title className="text-2xl font-semibold leading-tight tracking-tight">{row.question}</Dialog.Title>
          <Dialog.Description className="leading-relaxed text-[#41564e]">{explanation}</Dialog.Description>
          {page && <a className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#086441] font-medium text-white"
            target="_blank" rel="noopener noreferrer" href={page}>View website page <ArrowUpRight size={16} aria-hidden /></a>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </li>;
}

export function Questions({ data: { questions: rows } }: Props) {
  const [stage, setStage] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(12);
  const unknown = rows.filter(r => r.coverage === "unknown").length;
  const stages = [...new Set(rows.map(r => r.stage).filter(Boolean))];
  const search = query.trim().toLowerCase();
  const list = rows.filter(r => (!stage || r.stage === stage) && (!status || r.coverage === status) && r.question.toLowerCase().includes(search));
  const select = "min-h-11 min-w-0 flex-1 truncate rounded-xl border border-[#dce5df] bg-white px-2 text-base sm:flex-none sm:px-3 sm:text-sm";
  return <section aria-label="Buyer Question Map" className="space-y-4">
    <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
      <label className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-[#dce5df] bg-white px-3 focus-within:ring-2 focus-within:ring-emerald-700">
        <Search size={17} aria-hidden className="shrink-0 text-[#5b6e67]" />
        <input type="search" aria-label="Find a question" placeholder="Find a question" value={query}
          onChange={e => { setQuery(e.target.value); setLimit(12); }} className="w-full min-w-0 bg-transparent text-base outline-none sm:text-sm" />
      </label>
      {stages.length > 1 && <select aria-label="Buyer stage" value={stage} onChange={e => { setStage(e.target.value); setLimit(12); }} className={select}>
        <option value="">All stages</option>
        {stages.map(s => <option key={s}>{s}</option>)}
      </select>}
      <select aria-label="Answer status" value={status} onChange={e => { setStatus(e.target.value); setLimit(12); }} className={select}>
        <option value="">All answers</option>
        {Object.entries(coverage).map(([key, item]) => <option key={key} value={key}>{item.title}</option>)}
      </select>
    </div>
    <div role="status" className="flex flex-wrap gap-x-2 text-[13px] text-[#5b6e67]">
      Showing {Math.min(limit, list.length)} of {list.length}
      {!stage && !query && !status && <>
        {unknown !== rows.length && <span>· {rows.filter(r => r.coverage === "adequate").length} answered</span>}
        {unknown > 0 && <span>· {unknown} awaiting evaluation</span>}
      </>}
      {(stage || query || status) && <button type="button" className="ml-auto font-semibold text-emerald-800"
        onClick={() => { setStage(""); setQuery(""); setStatus(""); setLimit(12); }}>Clear filters</button>}
    </div>
    {list.length ? <ul className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3">
      {list.slice(0, limit).map((row, i) => <QuestionCard key={i} row={row} />)}
    </ul> : <p className={muted}>No matches. Try different filters.</p>}
    {list.length > limit && <button type="button" className="min-h-12 w-full rounded-xl border bg-white font-medium text-emerald-800"
      onClick={() => setLimit(limit + 12)}>Show more questions</button>}
  </section>;
}

export function Authority({ data }: Props) {
  if (data.graph?.nodes.length) return <AuthorityMapSection graph={data.graph} clientView />;
  // Older published reports only contain sources. They cannot supply connections.
  return <section className={panel}>
    <h2 className={heading}>Authority sources</h2>
    <Searchable label="Search sources" rows={data.authority} terms={r => r.name + " " + r.group}>
      {visible => <ul className="divide-y divide-slate-100">{visible.map((r, i) => {
        const href = r.verified && publicUrl(r.url);
        return <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <span><span className="block text-xs text-slate-500">{r.group}</span>
            {href ? <a className="font-medium text-emerald-800 underline" href={href} target="_blank" rel="noopener noreferrer">{r.name}</a> : r.name}
          </span>
          {r.verified ? <span className="flex items-center gap-1 text-xs font-medium text-emerald-700">
            <Check size={15} aria-hidden />Verified
          </span> : <span className="text-xs text-slate-500">Needs review</span>}
        </li>;
      })}</ul>}
    </Searchable>
  </section>;
}
