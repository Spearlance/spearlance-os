import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Building2, Check, Search, Users } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { PulseData } from "@/lib/pulse/types";

type Props = { data: PulseData };
const panel = "min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-950 sm:p-6";
const heading = "text-lg font-semibold tracking-tight";
const muted = "text-sm text-slate-600";

function Searchable<T>({ label, rows, terms, children }: {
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
  const channels = [...new Set(rows.map(row => row.channel))];
  const channel = channels.length > 1 ? selected : channels[0];
  const maps = channel === "Maps";
  const list = rows.filter(row => row.channel === channel && (!maps || row.points > 0));
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className={heading}>{maps ? "Google Maps rankings" : channel ? "Organic search rankings" : "Rankings"}</h2>
      {channels.length > 1 && <div className="flex rounded-xl bg-slate-100 p-1">
        {channels.map(name => <button type="button" key={name} aria-pressed={name === channel}
          onClick={() => setSelected(name)}
          className="min-h-10 rounded-lg px-4 font-medium aria-pressed:bg-white aria-pressed:shadow-sm">{name}</button>)}
      </div>}
    </div>
    {!list.length ? <p className={muted}>No ranking checks are available yet.</p> : <>
      <p className={muted}>{maps
        ? "How often you appeared in the top three across the points we checked near each location."
        : "Your position in unpaid search results. A smaller number means a higher ranking."}</p>
      <Searchable key={channel} label="Search terms or locations" rows={list} terms={r => r.keyword + " " + r.location}>
        {visible => <table aria-label={maps ? "Top three coverage" : "Search positions"} className="w-full table-fixed text-right text-xs tabular-nums sm:text-sm">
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
                <span className="mt-1 block text-xs font-normal text-slate-500">{[r.location, dateLabel(r.date)].filter(Boolean).join(" · ")}</span>
                {r.previous != null && <span className="block text-xs font-normal text-slate-500">
                  Previously {rank(r.previous)}{r.previousDate && " on " + dateLabel(r.previousDate)}
                </span>}
              </th>
              <td className="font-semibold">{rank(r.current)}</td>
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
    {(metrics.length > 0 || ai?.checks > 0) && <div className="grid gap-4 sm:grid-cols-2">
      {metrics.map((metric, i) => <section className={panel} key={i}>
        <h2 className="font-medium">{metric.label}</h2>
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="text-3xl font-semibold tracking-tight">{metric.value.toLocaleString("en-US")}</span>
          {metric.previous != null && <span><Delta value={metric.value - metric.previous} /> from {metric.previous.toLocaleString("en-US")}</span>}
        </div>
        <p className={muted}>{metric.period}</p>
      </section>)}
      {ai?.checks > 0 && <section className={panel}>
        <h2 className="font-medium">AI visibility</h2>
        <p><span className="text-3xl font-semibold tracking-tight">{ai.mentions} of {ai.checks}</span> {ai.checks === 1 ? "answer" : "answers"} mentioned you</p>
        <p className={muted}>{ai.period}</p>
      </section>}
    </div>}
    <Rankings rows={data.ranks} />
  </div>;
}

function Source({ href, label }: { href?: string; label: string }) {
  if (!href || !/^https:\/\/[^\s/@]+(?:[/?#]|$)/i.test(href)) return <>{label}</>;
  return <a href={href} target="_blank" rel="noopener noreferrer"
    className="font-medium text-emerald-700 underline decoration-emerald-300 underline-offset-4 hover:decoration-current">
    {label}<span className="sr-only"> (opens in a new tab)</span>
  </a>;
}

const coverage = {
  unknown: "Not evaluated", unanswered: "Unanswered", partial: "Partly answered",
  adequate: "Answered", needs_review: "Needs review",
};

function Questions({ rows }: { rows: PulseData["questions"] }) {
  const [stage, setStage] = useState("");
  const [status, setStatus] = useState("");
  const unknown = rows.filter(r => r.coverage === "unknown").length;
  const stages = [...new Set(rows.map(r => r.stage).filter(Boolean))];
  const list = rows.filter(r => (!stage || r.stage === stage) && (!status || r.coverage === status));
  const select = "min-h-11 max-w-full rounded-lg border border-slate-200 bg-white px-2";
  return <section className={panel}>
    <h2 className={heading}>Buyer Question Map</h2>
    {!rows.length ? <p className={muted}>No questions are available yet.</p> : <>
      <p className={muted}>
        {rows.length.toLocaleString("en-US")} buyer {rows.length === 1 ? "question" : "questions"}
        {unknown !== rows.length && ` · ${rows.filter(r => r.coverage === "adequate").length} confirmed answers`}
        {unknown > 0 && ` · ${unknown} awaiting evaluation`}
      </p>
      <div className="flex flex-wrap gap-2">
        {!!stages.length && <select aria-label="Buyer stage" value={stage} onChange={e => setStage(e.target.value)} className={select}>
          <option value="">All stages</option>
          {stages.map(s => <option key={s}>{s}</option>)}
        </select>}
        <select aria-label="Answer status" value={status} onChange={e => setStatus(e.target.value)} className={select}>
          <option value="">All answers</option>
          {Object.entries(coverage).map(([key, label]) => {
            const count = rows.filter(r => r.coverage === key && (!stage || r.stage === stage)).length;
            return <option key={key} value={key}>{label} ({count})</option>;
          })}
        </select>
      </div>
      <Searchable key={JSON.stringify([stage, status])} label="Find a question" rows={list} terms={r => r.question}>
        {visible => <ul className="divide-y divide-slate-100">{visible.map((q, i) => (
          <li key={i} className="flex flex-wrap items-start justify-between gap-2 py-3">
            <div className="min-w-0 flex-[1_1_16rem] [overflow-wrap:anywhere]">
              {q.stage && <div className="mb-1 text-xs text-slate-500">{q.stage}</div>}
              <p className="font-medium">{q.question}</p>
              {q.page && <p className="mt-1 text-xs"><Source href={q.page} label="View answer" /></p>}
            </div>
            <span className={`rounded-md px-2 py-1 text-xs font-medium ${q.coverage === "adequate" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
              {coverage[q.coverage]}
            </span>
          </li>
        ))}</ul>}
      </Searchable>
    </>}
  </section>;
}

function Authority({ rows }: { rows: PulseData["authority"] }) {
  const [group, setGroup] = useState("");
  const groups = [...new Set(rows.map(r => r.group))];
  const selected = groups.includes(group) ? group : groups[0];
  const levels = Math.ceil(groups.length / 2);
  return <section className={panel}>
    <h2 className={heading}>Business Authority Map</h2>
    {!rows.length ? <p className={muted}>No authority sources are available yet.</p> : <>
      <p className={muted}>{rows.filter(r => r.verified).length} of {rows.length} sources verified. Choose a group to see the records.</p>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div role="group" aria-label="Source groups" style={{ height: Math.max(180, 98 * levels) }}
          className="relative rounded-xl bg-slate-50 [background-image:radial-gradient(#dce3e7_1px,transparent_1px)] [background-size:14px_14px]">
          {groups.map((name, i) => {
            const items = rows.filter(r => r.group === name);
            const checked = items.filter(r => r.verified).length;
            const y = 100 * (Math.floor(i / 2) + .5) / levels;
            const right = i % 2 === 1;
            return <div key={name}>
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                <path vectorEffect="non-scaling-stroke" d={`M50 50 C${right ? 60 : 40} 50 50 ${y} ${right ? 80 : 20} ${y}`}
                  fill="none" stroke={name === selected ? "#059669" : "#94a3b8"} strokeWidth={name === selected ? 2 : 1.3} />
              </svg>
              <button type="button" aria-pressed={selected === name} onClick={() => setGroup(name)}
                style={{ top: y + "%", left: right ? "80%" : "20%" }}
                className={`absolute z-10 min-h-14 w-[37%] -translate-x-1/2 -translate-y-1/2 rounded-xl border px-1 py-2 text-xs font-medium shadow-sm [overflow-wrap:anywhere] hover:ring-2 hover:ring-emerald-300 aria-pressed:ring-2 aria-pressed:ring-[#13cf48] aria-pressed:ring-offset-2 sm:text-sm ${checked === items.length ? "border-slate-900 bg-slate-900 text-white" : "border-dashed border-slate-400 bg-white"}`}>
                {name}<span className="mt-0.5 block text-xs font-normal">{checked}/{items.length} verified</span>
              </button>
            </div>;
          })}
          <span className="absolute left-1/2 top-1/2 flex aspect-square w-[15%] max-w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-slate-900 text-[#13cf48] ring-4 ring-emerald-100">
            <Building2 className="w-1/2" aria-hidden /><span className="sr-only">Your business</span>
          </span>
        </div>
        <div className="min-w-0 space-y-3" aria-live="polite">
          <h3 className="font-semibold">{selected}</h3>
          <Searchable key={selected} label="Search sources" rows={rows.filter(r => r.group === selected)} terms={r => r.name}>
            {visible => <ul className="divide-y divide-slate-100">{visible.map((r, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="min-w-0 flex-[1_1_9rem] [overflow-wrap:anywhere]"><Source href={r.url} label={r.name} /></span>
                {r.verified ? <span className="flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <Check className="h-4 w-4" aria-hidden />Verified
                </span> : <span className="text-xs text-slate-500">Needs review</span>}
              </li>
            ))}</ul>}
          </Searchable>
        </div>
      </div>
    </>}
  </section>;
}

export function Strategy({ data, start = "questions" }: Props & { start?: "questions" | "authority" }) {
  if (!data.questions.length && !data.authority.length) return <p className={panel}>No strategy records are available yet.</p>;
  if (!data.questions.length) return <Authority rows={data.authority} />;
  if (!data.authority.length) return <Questions rows={data.questions} />;
  const tab = "min-h-10 whitespace-normal rounded-lg px-2 text-xs text-slate-600 data-[state=active]:bg-white data-[state=active]:text-slate-950 sm:px-4 sm:text-sm";
  return <Tabs defaultValue={start}>
    <TabsList aria-label="Strategy views" className="grid h-auto w-full grid-cols-2 rounded-xl bg-slate-100 sm:w-fit">
      <TabsTrigger className={tab} value="questions">Buyer questions</TabsTrigger>
      <TabsTrigger className={tab} value="authority">Authority map</TabsTrigger>
    </TabsList>
    <TabsContent value="questions"><Questions rows={data.questions} /></TabsContent>
    <TabsContent value="authority"><Authority rows={data.authority} /></TabsContent>
  </Tabs>;
}

export function Experts({ data }: Props) {
  return <div className="space-y-4 [overflow-wrap:anywhere]">
    <section className={panel}>
      <h2 className={heading}>Your experts</h2>
      {!data.experts.length ? <p className={muted}>No expert profiles are available yet.</p> :
        <ul className="grid gap-3 sm:grid-cols-2">{data.experts.map((person, i) => (
          <li key={i} className="flex items-start gap-3 rounded-xl bg-slate-50 p-4">
            <Users className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden />
            <div>
              <h3 className="font-semibold">{person.name}</h3>
              {person.role && <p className={muted}>{person.role}</p>}
              <p className="mt-2 text-xs font-medium text-emerald-700">{person.features} media {person.features === 1 ? "feature" : "features"}</p>
            </div>
          </li>
        ))}</ul>}
    </section>
    <section className={panel}>
      <h2 className={heading}>Media opportunities</h2>
      {!data.opportunities.length ? <p className={muted}>No opportunities to review right now.</p> :
        <Searchable rows={data.opportunities} terms={r => [r.title, r.outlet].join(" ")} label="Search opportunities">
          {visible => <ul className="divide-y divide-slate-100">{visible.map((o, i) => (
            <li className="py-3" key={i}>
              <h3 className="font-medium">{o.title}</h3>
              <p className={muted}>{[o.outlet, o.deadline && "Due " + dateLabel(o.deadline)].filter(Boolean).join(" · ")}</p>
            </li>
          ))}</ul>}
        </Searchable>}
    </section>
  </div>;
}
