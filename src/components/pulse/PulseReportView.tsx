import { useState } from "react";
import { Activity, ArrowRight, ArrowUpRight, BookOpen, ChartNoAxesCombined, CircleCheck, Lightbulb, MessagesSquare, Mic, Newspaper, Radar, UserRoundCheck } from "lucide-react";
import { needsReply, type PulseReport, type Section } from "@/lib/pulse/model";
import { Experts, Performance, Strategy } from "./Insights";
import logo from "@/assets/spearlance-logo-white.png";

const icons = { Performance: ChartNoAxesCombined, Discovery: Lightbulb, Authority: CircleCheck, "Expert question": Mic, Opportunity: Newspaper, "Check-in": MessagesSquare, Update: BookOpen };
const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
type Page = "Pulse" | "Needs you" | Section;
const pages = { Pulse: Activity, "Needs you": MessagesSquare, Performance: ChartNoAxesCombined, Strategy: Radar, Experts: UserRoundCheck };

export function PulseReportView({ report }: { report: PulseReport }) {
  const [current, go] = useState<Page>("Pulse");
  const [strategy, setStrategy] = useState<"questions" | "authority">("questions");
  const { data, feed, sections } = report;
  const tabs: Page[] = ["Pulse", "Needs you", ...sections];
  const page = tabs.includes(current) ? current : "Pulse";
  const requests = feed.filter(needsReply);
  const entries = page === "Needs you" ? requests : feed.filter(e => !needsReply(e));
  const highlight = page === "Pulse" && requests.length > 0;
  const overview = [
    ...(sections.includes("Performance") ? data.metrics.slice(0, 1).map(m => ({ title: m.label, value: m.value.toLocaleString("en-US"), note: m.period, to: "Performance" as const })) : []),
    ...(sections.includes("Strategy") && data.questions.length ? [{ title: "Buyer questions", value: data.questions.length, note: data.questions.filter(q => q.coverage === "adequate").length + " fully answered", to: "Strategy" as const }] : []),
    ...(sections.includes("Strategy") && data.authority.length ? [{ title: "Verified sources", value: data.authority.filter(a => a.verified).length, note: "Of " + data.authority.length + " on your map", to: "Strategy" as const }] : []),
  ];
  return <div className="min-w-0 bg-[#f4f6f5] text-slate-950 [color-scheme:light] [overflow-wrap:anywhere]">
    <header className="bg-[#101c19] text-white">
      <div className="mx-auto max-w-5xl px-4 pb-7 pt-6 sm:px-8 sm:pb-9">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-lg font-semibold tracking-tight"><Activity className="h-6 w-6 text-[#31e87c]" aria-hidden />Pulse</div>
          <img className="h-6 w-auto max-w-[45%] object-contain" alt="Spearlance" src={logo} />
        </div>
        <h1 className="mt-7 text-2xl font-semibold tracking-tight sm:text-3xl">{report.name}</h1>
        <p className="mt-1 text-sm text-emerald-50/75">Updated {date(report.asOf)}</p>
      </div>
    </header>
    <nav aria-label="Your Pulse" className="border-b bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap justify-between gap-x-1 px-2 sm:justify-start sm:gap-x-7 sm:px-8">
        {tabs.map(tab => {
          const Icon = pages[tab];
          return <button type="button" key={tab} aria-current={page === tab ? "page" : undefined} onClick={() => {setStrategy("questions"); go(tab);}}
            className="relative flex min-h-16 flex-col items-center justify-center gap-1 border-b-[3px] border-transparent pt-1 text-[11px] sm:flex-row sm:gap-1.5 font-medium text-slate-600 hover:text-emerald-800 aria-[current=page]:border-[#13cf48] aria-[current=page]:text-slate-950 sm:min-h-14 sm:text-sm">
            <Icon className="h-4 w-4" aria-hidden />{tab}
            {tab === "Needs you" && requests.length > 0 && <span className="absolute -right-0.5 top-1 rounded-full bg-emerald-100 px-1 text-xs text-emerald-900 sm:static sm:px-1.5">{requests.length}</span>}
          </button>;
        })}
      </div>
    </nav>
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-8 sm:py-8">
      {page === "Performance" ? <Performance data={data} /> : page === "Strategy" ? <Strategy key={strategy} data={data} start={strategy} /> : page === "Experts" ? <Experts data={data} /> :
        <>
          {page === "Pulse" && overview.length > 0 && <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-fr">
            {overview.map(metric => <button key={metric.title} type="button" onClick={() => {setStrategy(metric.title === "Verified sources" ? "authority" : "questions"); go(metric.to);}}
              className="group flex min-w-0 flex-wrap items-center justify-between gap-1 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-emerald-400 sm:block sm:p-5">
              <span className="flex items-center justify-between gap-2 text-sm font-medium text-slate-600">{metric.title}<ArrowUpRight className="h-4 w-4 text-emerald-700" aria-hidden /></span>
              <span className="block text-2xl font-semibold tracking-tight sm:mt-3 sm:text-3xl">{metric.value}</span>
              <span className="block w-full text-xs text-slate-500 sm:mt-1">{metric.note}</span>
            </button>)}
          </div>}
          {highlight && <button type="button" className="flex w-full items-center gap-4 rounded-2xl bg-[#dcf7e6] p-5 text-left text-emerald-950 hover:bg-emerald-100" onClick={() => go("Needs you")}>
            <MessagesSquare className="hidden h-6 w-6 shrink-0 sm:block" aria-hidden />
            <span className="flex-1"><span className="block font-semibold">{requests.length === 1 ? "One request for your team" : requests.length + " requests for your team"}</span>
              <span className="mt-1 block text-sm">{requests[0].body}</span></span><ArrowRight className="h-5 w-5 shrink-0" aria-hidden />
          </button>}
          <section className="rounded-2xl border border-slate-200 bg-white px-5 py-5 sm:px-6">
            <h2 className="text-lg font-semibold tracking-tight">{page === "Pulse" ? "What’s happening" : "Questions and opportunities"}</h2>
            {page === "Needs you" && requests.length > 0 && <p className="mt-1 text-sm text-slate-600">This is a read-only summary. Each person can reply through their separate private link.</p>}
            {!entries.length && <p className="mt-3 text-sm text-slate-600">{page === "Pulse" ? "New updates from Spearlance will appear here." : "You’re all caught up."}</p>}
            <ul className="mt-2 divide-y divide-slate-100">{entries.map((e, i) => {
              const Icon = icons[e.category];
              return <li key={i} className="flex gap-3 py-4 last:pb-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-800"><Icon size={17} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span className="font-semibold text-emerald-800">{e.category}{e.assignee && " · For " + e.assignee}</span>{date(e.date)}</div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed sm:text-[15px]">{e.body}</p>
                </div>
              </li>;
            })}</ul>
          </section>
        </>}
      <footer className="pb-3 text-center text-xs text-slate-500">Prepared by Spearlance · Read-only report</footer>
    </div>
  </div>;
}
