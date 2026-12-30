import { useState } from "react";
import { Button, CountChange, Panel } from "@/design/Primitives";
import { Trend } from "@/design/Trend";
import type { PulseReport } from "@/lib/pulse/model";
import { num, pct, type Insights } from "./insights";
import { Mark } from "./Marks";

export type Page = "Home" | "Results" | "Questions" | "Authority" | "Experts";
type Navigate = (page: Page, section?: "maps" | "answers") => void;

type Metric = PulseReport["data"]["metrics"][number];
export const date = (iso: string, year = true) => new Date(iso).toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: year ? "numeric" : undefined, timeZone: "America/New_York",
});

function Outcome({ metrics, insights, open }: { metrics: Metric[]; insights: Insights; open: Navigate }) {
  const [selected, select] = useState(0);
  const metric = metrics[selected] ?? metrics[0];
  const { value, previous, label, period } = metric;
  const series = insights.weekly[label];
  const sum = (start: number) => series.slice(start, start + 4).reduce((n, p) => n + p.value, 0);
  const points = series?.length === 8 && sum(4) === value && sum(0) === previous ? series : undefined;
  return <section className="ppt-outcome" aria-label="Website performance">
    <div className="ppt-row">
      <span><Mark name="Calendar" size={16} />{period}</span>
      <button onClick={() => open("Results")}>View results <Mark name="Open" size={16} /></button>
    </div>
    <div className="ppt-plot">
      <div aria-live="polite">
        <h2>{label === "Form submissions" ? "Website contact forms" : label}</h2>
        <div className="ppt-value" data-long={value >= 10000}>{value.toLocaleString("en-US")}<CountChange value={value} previous={previous} /></div>
        {previous != null && <p>vs. {previous.toLocaleString("en-US")} · {insights.comparison}</p>}
      </div>
      {points && <div className="ppt-weeks">
        <Trend points={points} label={label} key={label} />
        <p>Weekly totals · Week ending</p>
      </div>}
    </div>
    {metrics.length > 1 && <div className="ppt-selector" role="group" aria-label="Choose a result">
      {metrics.map((m, i) => <button key={i} aria-pressed={metric === m} onClick={() => select(i)}>
        <i aria-hidden /><span>{m.label}</span><b>{m.value.toLocaleString("en-US")}</b>
      </button>)}
    </div>}
  </section>;
}

function Discovery({ report, open }: { report: PulseReport; open: Navigate }) {
  const { ai, questions, authority, ranks } = report.data;
  const scans = ranks.filter(r => r.channel === "Maps" && r.points);
  const checks = scans.reduce((n, r) => n + (r.points || 0), 0);
  const hits = scans.reduce((n, r) => n + r.current, 0);
  const rows: { title: string; detail: string; count: number; total: number; page: Page; color: string }[] = [];
  if (checks) rows.push({ title: "Google Maps", detail: `Top 3 across ${scans.length} local ranking grids`,
    count: hits, total: checks, page: "Results", color: "#14865a" });
  if (ai?.checks) rows.push({ title: "AI visibility", detail: "Answers that mentioned your business",
    count: ai.mentions, total: ai.checks, page: "Results", color: "#8061ce" });
  if (questions.length) rows.push({ title: "Buyer questions", detail: questions.some(q => q.pendingReview) ? "Website answers · preliminary review" : "Questions your website fully answers",
    count: questions.filter(q => q.coverage === "adequate").length, total: questions.length, page: "Questions", color: "#3675c5" });
  if (authority.length) rows.push({ title: "Authority sources", detail: "Listings, profiles and other records checked",
    count: authority.filter(a => a.verified).length, total: authority.length, page: "Authority", color: "#b27117" });
  if (!rows.length) return null;
  return <Panel className="ppt-discovery">
    <h2 className="sl-title">How people find you</h2>
    {rows.map(({ title, detail, count, total, page, color }) =>
      <button key={title} onClick={() => open(page, title === "Google Maps" ? "maps" : title === "AI visibility" ? "answers" : undefined)}>
        {page === "Authority" ? <span className="ppt-proof"><Mark name="Authority" size={22} /></span> : <svg aria-hidden width="40" height="40" viewBox="0 0 40 40" fill="none" strokeWidth="5">
          <circle cx="20" cy="20" r="16" opacity=".14" stroke={color} />
          <circle cx="20" cy="20" r="16" stroke={color} pathLength="100" strokeDasharray={100 * count / total + " 100"}
            transform="rotate(-90 20 20)" strokeLinecap={count ? "round" : "butt"} />
        </svg>}
        <span><strong>{title}</strong><small>{detail}</small></span>
        <span className="ppt-count">{count} <span>{page === "Authority" ? "verified" : "of " + total}</span></span>
        <Mark name="Next" size={17} />
      </button>)}
  </Panel>;
}

export function Overview({ report, open, insights, reporting, advertising }: {
  report: PulseReport; open: Navigate; insights: Insights; reporting?: React.ReactNode; advertising?: React.ReactNode;
}) {
  const { metrics, ai } = report.data;
  const citations = insights.platforms?.reduce((n, r) => n + r.citations, 0);
  const hasResults = !!(metrics.length || ai?.checks || report.data.ranks.length || insights.reviews?.length || insights.referrals);
  return <div className="ppt-overview">
    {(metrics.length > 0 || !!ai?.checks) && <div className="ppt-pair">
      {!!metrics.length && <Outcome metrics={metrics} insights={insights} open={open} />}
      {!!ai?.checks && <section className="ppt-ask ppt-highlight">
        <div className="ppt-for"><span />AI visibility · Last 90 days</div>
        <div><h2>{pct(ai.mentions, ai.checks)}</h2>
          <p>Your business appeared in <b>{num(ai.mentions)} of {num(ai.checks)}</b> AI answers.
            {citations != null && <> {num(citations)} cited your website.</>}</p></div>
        <Button onClick={() => open("Results", "answers")}>Compare platforms <Mark name="Arrow" /></Button>
      </section>}
    </div>}
    {advertising}
    <div className="ppt-pair">
      <Discovery report={report} open={open} />
      {reporting || <Panel className="ppt-updates">
        <h2 className="sl-title">Reporting coverage</h2>
        <p className="sl-note">{hasResults ? "See your latest search results, rankings and traffic." : "No results are available for this period."}</p>
        {hasResults && <Button kind="quiet" onClick={() => open("Results")}>View results <Mark name="Open" /></Button>}
      </Panel>}
    </div>
  </div>;
}
