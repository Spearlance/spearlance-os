import { useRef, useState } from "react";
import { Button, CountChange, Panel } from "@/design/Primitives";
import { Trend } from "@/design/Trend";
import { needsReply, type PulseReport } from "@/lib/pulse/model";
import { num, pct, type Insights } from "./insights";
import { Envelope, Mark } from "./Marks";

export type Page = "Home" | "Results" | "Questions" | "Authority" | "Experts";
type Navigate = (page: Page, section?: "maps" | "answers") => void;
type Entry = PulseReport["feed"][number];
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
        <h2>{label}</h2>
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

function Request({ requests, complete, answered }: { requests: Entry[]; complete?: (entry: Entry) => void; answered: boolean }) {
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const [answer, setAnswer] = useState("");
  const entry = requests[index] ?? requests[0];
  if (!entry) return <section className="ppt-ask ppt-done" role="status">
    <Mark name="Check" size={28} />
    <h2>You’re all caught up.</h2>
    <p>{answered ? "That was a practice reply. Nothing was saved or sent." : "Your team has no open requests."}</p>
  </section>;
  const action = entry.category === "Expert question" ? "Answer question" : "Respond";
  return <section className="ppt-ask" aria-label="Needs your input">
    <Envelope />
    <div className="ppt-for"><span />For {entry.assignee || "your team"}</div>
    <h2 aria-live="polite">{entry.body}</h2>
    <div className="ppt-actions">
      {complete ? <Button onClick={() => dialog.current?.showModal()}>{action} <Mark name="Arrow" /></Button>
        : <p>Use the private reply link from Spearlance to answer.</p>}
      {requests.length > 1 && <button className="ppt-next" onClick={() => {setAnswer(""); setIndex((index + 1) % requests.length);}}>
        Next <Mark name="Next" size={15} /></button>}
    </div>
    {complete && <dialog ref={dialog} className="ppt-dialog" aria-labelledby="ppt-question">
      <form onSubmit={e => {
        e.preventDefault();
        if (!answer.trim()) return;
        dialog.current?.close();
        setAnswer("");
        complete(entry);
        setIndex(0);
      }}>
        <div className="ppt-row">Practice reply
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}><Mark name="Close" /></button>
        </div>
        <h2 id="ppt-question">{entry.body}</h2>
        <label>Your answer
          <textarea rows={4} value={answer} maxLength={1500} onChange={e => setAnswer(e.target.value)} required />
        </label>
        <p className="sl-note">This demo won’t save or send your reply. Please leave out patient information.</p>
        <Button type="submit" disabled={!answer.trim()}>Finish demo reply <Mark name="Check" /></Button>
      </form>
    </dialog>}
  </section>;
}

function Discovery({ report, open, live }: { report: PulseReport; open: Navigate; live: boolean }) {
  const { ai, questions, authority, ranks } = report.data;
  const scans = ranks.filter(r => r.channel === "Maps" && r.points);
  const checks = scans.reduce((n, r) => n + (r.points || 0), 0);
  const hits = scans.reduce((n, r) => n + r.current, 0);
  const rows: { title: string; detail: string; count: number; total: number; page: Page; color: string }[] = [];
  if (checks) rows.push({ title: "Google Maps", detail: `Top 3 across ${scans.length} local ranking grids`,
    count: hits, total: checks, page: "Results", color: "#14865a" });
  if (ai?.checks) rows.push({ title: "AI visibility", detail: live ? "Answers that mentioned your business" : "Answers that mentioned your practice",
    count: ai.mentions, total: ai.checks, page: "Results", color: "#8061ce" });
  if (questions.length) rows.push({ title: "Buyer questions", detail: "Questions your website fully answers",
    count: questions.filter(q => q.coverage === "adequate").length, total: questions.length, page: "Questions", color: "#3675c5" });
  if (authority.length) rows.push({ title: "Authority sources", detail: "Listings, profiles and other records checked",
    count: authority.filter(a => a.verified).length, total: authority.length, page: "Authority", color: "#b27117" });
  if (!rows.length) return null;
  return <Panel className="ppt-discovery">
    <h2 className="sl-title">{live ? "How people find you" : "How families find you"}</h2>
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

export function Overview({ report, open, insights, complete, answered, live }: {
  live: boolean; report: PulseReport; open: Navigate; insights: Insights; complete?: (entry: Entry) => void; answered: boolean;
}) {
  const updates = report.feed.filter(item => !needsReply(item));
  const metrics = report.data.metrics;
  const ai = report.data.ai;
  const citations = insights.platforms?.reduce((n, r) => n + r.citations, 0);
  return <div className="ppt-overview">
    {(!live || metrics.length > 0 || !!ai?.checks) && <div className="ppt-pair">
      {!!metrics.length && <Outcome metrics={metrics} insights={insights} open={open} />}
      {!complete && !report.feed.some(needsReply) && ai?.checks ?
        <section className="ppt-ask ppt-highlight">
          <div className="ppt-for"><span />AI visibility · {ai.period}</div>
          <div><h2>{pct(ai.mentions, ai.checks)}</h2>
            <p>{live ? "Your business" : "Your practice"} appeared in <b>{num(ai.mentions)} of {num(ai.checks)}</b> AI answers.
              {citations != null && <> {num(citations)} cited your website.</>}</p></div>
          <Button onClick={() => open("Results", "answers")}>Compare platforms <Mark name="Arrow" /></Button>
        </section> :
        live ? null : <Request requests={report.feed.filter(needsReply)} complete={complete} answered={answered} />}
    </div>}
    <div className="ppt-pair">
      <Discovery report={report} open={open} live={live} />
      {live ? <Panel className="ppt-updates">
        <h2 className="sl-title">Reporting coverage</h2>
        <p className="sl-note">Pulse reads the latest records from active services.</p>
        {insights.missing.length > 0 && <><h3 className="ppt-unavailable">Waiting for data</h3><ul className="ppt-pending">
          {insights.missing.map(reason => <li key={reason}>{reason}</li>)}
        </ul></>}
        {(!metrics.length && !ai?.checks && (report.data.ranks.length > 0 || !!insights.reviews?.length || insights.referrals)) &&
          <Button kind="quiet" onClick={() => open("Results")}>View results <Mark name="Open" /></Button>}
      </Panel> : <Panel className="ppt-updates">
        <h2 className="sl-title">{complete ? "Latest updates" : "What changed"}</h2>
        {!updates.length && <p className="sl-note">No updates to share yet.</p>}
        <ol>{updates.map(({ category, body, date: stamp }, i) =>
          <li key={i}>
            <span><Mark name={category === "Performance" ? "Results" : "Map"} size={17} /></span>
            <div><div className="ppt-row"><strong>{category === "Update" ? "From Spearlance" : category}</strong>
              <time dateTime={stamp}>{date(stamp, false)}</time></div>
              <p>{body}</p></div>
          </li>)}</ol>
      </Panel>}
    </div>
  </div>;
}
