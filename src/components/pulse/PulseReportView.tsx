import { useRef, useState } from "react";
import {
  Activity, ArrowRight, ArrowUpRight, BookOpen, ChartNoAxesCombined, ChevronRight, CircleCheck,
  House, Lightbulb, MapPin, MessageCircleQuestion, MessagesSquare, Mic, Network, Newspaper, UserRoundCheck,
} from "lucide-react";
import { needsReply, type PulseReport } from "@/lib/pulse/model";
import { Authority, Performance, Questions } from "./Insights";
import { Experts } from "./Experts";
import "./pulse.css";

const icons = { Performance: ChartNoAxesCombined, Discovery: Lightbulb, Authority: CircleCheck, "Expert question": Mic, Opportunity: Newspaper, "Check-in": MessagesSquare, Update: BookOpen };
const pages = { Home: House, Results: ChartNoAxesCombined, Questions: MessageCircleQuestion, Authority: Network, Experts: UserRoundCheck };
const titles = { Results: "Your results", Questions: "Buyer questions", Authority: "Authority map", Experts: "Your experts" };
type Page = keyof typeof pages;
type Request = PulseReport["feed"][number];
type ViewProps = {
  report: PulseReport;
  demo?: { reply: (entry: Request) => void; answered: boolean; portraits: Record<string, string> };
};
const date = (iso: string, year = true) => new Date(iso).toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: year ? "numeric" : undefined, timeZone: "America/New_York",
});

export function PulseLogo() {
  return <span className="pl-logo"><Activity size={29} strokeWidth={2.7} aria-hidden />Pulse</span>;
}

// Decorative line work, independent of the report's measurements.
function Waves() {
  return <svg className="pl-waves" viewBox="0 0 640 290" preserveAspectRatio="none" fill="none" aria-hidden>
    {Array.from({ length: 48 }, (_, i) =>
      <path key={i} stroke="currentColor" strokeWidth=".95" opacity={0.88 - i * .012}
        d={`M0 ${238 + i * 1.7} C180 ${285 - i * 5}, 191 ${-12 + i * 6}, 330 ${147 + i * 2} S474 ${-40 + i * 5.6}, 660 ${26 + i * 3.6}`} />)}
  </svg>;
}

function NextStep({ requests, demo }: { requests: Request[]; demo?: ViewProps["demo"] }) {
  const [index, setIndex] = useState(0);
  const entry = requests[index] ?? requests[0];
  const Icon = entry ? icons[entry.category] : CircleCheck;
  const label = entry?.category === "Expert question" ? "Question" : entry?.category;
  return <section className="pl-hero" aria-label="For your team">
    <Waves />
    <div className="pl-hero-content">
      <div className="pl-kicker">
        <Icon size={18} aria-hidden />
        {entry ? label + " for " + (entry.assignee || "your team") : "Up to date"}
      </div>
      <h2 aria-live="polite">{entry?.body || "You’re all caught up."}</h2>
      {entry ? <div className="pl-reply">
        {demo ? <button type="button" className="pl-action" onClick={() => demo.reply(entry)}>
          {entry.category === "Expert question" ? "Answer question" : "Respond"} <ArrowRight size={17} aria-hidden />
        </button> : <p>Use the private reply link from Spearlance to answer.</p>}
        {requests.length > 1 && <button type="button" className="pl-next" onClick={() => setIndex((index + 1) % requests.length)}>
          Next ({index + 1} of {requests.length}) <ChevronRight size={15} aria-hidden />
        </button>}
      </div> : <p role="status">{demo?.answered ? "Demo complete. Nothing was saved or sent." : "Your team has no open requests."}</p>}
    </div>
  </section>;
}

function Highlights({ report, open }: { report: PulseReport; open: (page: Page) => void }) {
  const { data, sections } = report;
  const metrics = sections.includes("Performance") ? data.metrics.slice(0, 2) : [];
  const grids = sections.includes("Performance") ? data.ranks.filter(r => r.channel === "Maps" && r.grid).length : 0;
  const strategy = sections.includes("Strategy");
  const counts = [
    { title: "Buyer questions", total: data.questions.length, count: data.questions.filter(q => q.coverage === "adequate").length, label: "answered", target: "Questions", Icon: MessageCircleQuestion },
    { title: "Authority sources", total: data.authority.length, count: data.authority.filter(a => a.verified).length, label: "verified", target: "Authority", Icon: Network },
  ] as const;
  const visible = counts.filter(row => strategy && row.total > 0);
  const samePeriod = metrics.length > 0 && metrics.every(m => m.period === metrics[0].period);
  if (!grids && !metrics.length && !visible.length) return null;
  return <div className="pl-panel">
    {metrics.length > 0 && <button className="pl-stats" type="button" onClick={() => open("Results")}>
      <span className="pl-section-title">{samePeriod && metrics[0].period ? metrics[0].period : "Latest"} results <ArrowUpRight size={19} aria-hidden /></span>
      <span className="pl-values">
        {metrics.map(({ label, value, period, previous }, i) => {
          const change = previous == null ? null : value - previous;
          return <span className="pl-metric" key={i}>
            <span>{label}</span>
            <span className="pl-number">{value.toLocaleString("en-US")}
              {change != null && <span className="pl-difference" data-down={change < 0}>
                <span className="sr-only">Change from previous period </span>{change > 0 && "+"}{change.toLocaleString("en-US")}
              </span>}
            </span>
            {!samePeriod && <span>{period}</span>}
          </span>;
        })}
      </span>
    </button>}
    {grids > 0 && <button type="button" className="pl-link" onClick={() => open("Results")}>
      <MapPin size={19} aria-hidden /><span>Google Maps rankings</span>
      <small>{grids} {grids === 1 ? "grid" : "grids"}</small><ChevronRight size={17} aria-hidden />
    </button>}
    {visible.map(({ title, count, total, label, target, Icon }) =>
      <button type="button" key={target} className="pl-link" onClick={() => open(target)}>
        <Icon size={19} aria-hidden />
        <span>{title}</span>
        <small>{count}/{total} {label}</small>
        <ChevronRight size={17} aria-hidden />
      </button>)}
  </div>;
}

function Updates({ items }: { items: Request[] }) {
  if (!items.length) return null;
  return <section className="pl-panel pl-news">
    <h2 className="pl-section-title">Latest updates</h2>
    <ul>{items.map(({ category, body, date: published }, i) => {
      const Icon = category === "Update" && body.includes("Google Maps") ? MapPin : icons[category];
      return <li key={i}>
        <span className="pl-symbol"><Icon size={18} aria-hidden /></span>
        <div>
          <div className="pl-meta"><strong>{category === "Update" ? "From Spearlance" : category}</strong><time dateTime={published}>{date(published, false)}</time></div>
          <p>{body}</p>
        </div>
      </li>;
    })}</ul>
  </section>;
}

export function PulseReportView({ report, demo }: ViewProps) {
  const [current, go] = useState<Page>("Home");
  const top = useRef<HTMLHeadingElement>(null);
  const { data, feed, sections } = report;
  const tabs: Page[] = ["Home"];
  if (sections.includes("Performance") && (data.ranks.length || data.metrics.length || data.ai?.checks)) tabs.push("Results");
  if (sections.includes("Strategy")) {
    if (data.questions.length) tabs.push("Questions");
    if (data.authority.length || data.graph?.nodes.length) tabs.push("Authority");
  }
  if (sections.includes("Experts") && (data.experts.length || data.opportunities.length)) tabs.push("Experts");
  const page = tabs.includes(current) ? current : "Home";
  function open(next: Page) {
    go(next);
    top.current?.focus({ preventScroll: true });
    top.current?.closest(".pl-app")?.scrollIntoView?.({ block: "start" });
  }
  const home = page === "Home";
  return <div className="pl-app" data-screen={page}>
    <header className="pl-header">
      <div className="pl-wrap pl-bar">
        <PulseLogo />
        {tabs.length > 1 && <nav aria-label="Your Pulse" className="pl-nav">
          {tabs.map(tab => {
            const Icon = pages[tab];
            return <button type="button" key={tab} aria-current={tab === page ? "page" : undefined} onClick={() => open(tab)}>
              <Icon size={20} aria-hidden />{tab}
            </button>;
          })}
        </nav>}
        {demo ? <span className="pl-sample">Sample data</span> : <span className="pl-by">by Spearlance</span>}
      </div>
    </header>
    <div className="pl-wrap pl-body">
      <div className="pl-heading">
        <h1 ref={top} tabIndex={-1}>{home ? report.name : titles[page]}</h1>
        <p>{home ? "Updated " + date(report.asOf) : report.name}</p>
      </div>
      {home && <>
        <NextStep requests={feed.filter(needsReply)} demo={demo} />
        <div className="pl-columns">
          <Highlights report={report} open={open} />
          <Updates items={feed.filter(entry => !needsReply(entry))} />
        </div>
      </>}
      {page === "Results" && <Performance data={data} />}
      {page === "Questions" && <Questions data={data} />}
      {page === "Authority" && <Authority data={data} />}
      {page === "Experts" && <Experts data={data} portraits={demo?.portraits} />}
      <footer>Prepared by Spearlance</footer>
    </div>
  </div>;
}
