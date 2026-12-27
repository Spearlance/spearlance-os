import { useRef, useState } from "react";
import { Button, CountChange, Panel } from "@/design/Primitives";
import { Trend, type Observation } from "@/design/Trend";
import { needsReply, type PulseReport } from "@/lib/pulse/model";
import { Envelope, Mark } from "./Marks";

export type Page = "Home" | "Results" | "Questions" | "Authority" | "Experts";
type Navigate = (page: Page) => void;
type Entry = PulseReport["feed"][number];
type Metric = PulseReport["data"]["metrics"][number];
export type History = Record<string, Observation[]>;
export const date = (iso: string, year = true) => new Date(iso).toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: year ? "numeric" : undefined, timeZone: "America/New_York",
});

function Outcome({ metrics, history, open }: { metrics: Metric[]; history?: History; open: Navigate }) {
  const [selected, select] = useState(0);
  const metric = metrics[selected] ?? metrics[0];
  const { value, previous, label, period } = metric;
  const series = history?.[label];
  const points = series?.length && series[series.length - 1].value === value &&
    series[series.length - 2]?.value === previous ? series : undefined;
  return <section className="ppt-outcome" aria-label="Patient inquiries and bookings">
    <div className="ppt-row">
      <span><Mark name="Calendar" size={16} />{period}</span>
      <button onClick={() => open("Results")}>View results <Mark name="Open" size={16} /></button>
    </div>
    <div className="ppt-plot">
      <div aria-live="polite">
        <h2>{label}</h2>
        <div className="ppt-value">{value.toLocaleString("en-US")}<CountChange value={value} previous={previous} /></div>
        {previous != null && <p>vs. {previous.toLocaleString("en-US")} {points ? "in " + points[points.length - 2].label : "last period"}</p>}
      </div>
      {points && <Trend points={points} label={label} key={label} />}
    </div>
    {metrics.length > 1 && <div className="ppt-selector" role="group" aria-label="Choose a result">
      {metrics.map((m, i) => <button key={i} aria-pressed={metric === m} onClick={() => select(i)}>
        <i aria-hidden />{m.label}<b>{m.value.toLocaleString("en-US")}</b>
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

function Discovery({ report, open }: { report: PulseReport; open: Navigate }) {
  const { ai, questions, authority, ranks } = report.data;
  const map = ranks.find(r => r.channel === "Maps" && r.points);
  const rows: { title: string; detail: string; count: number; total: number; page: Page; color: string }[] = [];
  if (map?.points) rows.push({ title: "Google Maps", detail: `Top 3 for ${map.keyword.toLowerCase()} in ${map.location}`,
    count: map.current, total: map.points, page: "Results", color: "#14865a" });
  if (ai?.checks) rows.push({ title: "AI visibility", detail: "Answers that mentioned your practice",
    count: ai.mentions, total: ai.checks, page: "Results", color: "#8061ce" });
  if (questions.length) rows.push({ title: "Buyer questions", detail: "Questions your website fully answers",
    count: questions.filter(q => q.coverage === "adequate").length, total: questions.length, page: "Questions", color: "#3675c5" });
  if (authority.length) rows.push({ title: "Authority sources", detail: "Verified listings, profiles and other sources",
    count: authority.filter(a => a.verified).length, total: authority.length, page: "Authority", color: "#b27117" });
  if (!rows.length) return null;
  return <Panel className="ppt-discovery">
    <h2 className="sl-title">How families find you</h2>
    {rows.map(({ title, detail, count, total, page, color }) =>
      <button key={title} onClick={() => open(page)}>
        <svg aria-hidden width="40" height="40" viewBox="0 0 40 40" fill="none" strokeWidth="5">
          <circle cx="20" cy="20" r="16" opacity=".14" stroke={color} />
          <circle cx="20" cy="20" r="16" stroke={color} pathLength="100" strokeDasharray={100 * count / total + " 100"}
            transform="rotate(-90 20 20)" strokeLinecap={count ? "round" : "butt"} />
        </svg>
        <span><strong>{title}</strong><small>{detail}</small></span>
        <span className="ppt-count">{count} <span>of {total}</span></span>
        <Mark name="Next" size={17} />
      </button>)}
  </Panel>;
}

export function Overview({ report, open, history, complete, answered }: {
  report: PulseReport; open: Navigate; history?: History; complete?: (entry: Entry) => void; answered: boolean;
}) {
  const updates = report.feed.filter(item => !needsReply(item));
  const metrics = [...report.data.metrics].sort((a, b) =>
    Number(/^(new inquiries|leads)$/i.test(b.label)) - Number(/^(new inquiries|leads)$/i.test(a.label)));
  return <div className="ppt-overview">
    <div className="ppt-pair">
      {!!metrics.length && <Outcome metrics={metrics} history={history} open={open} />}
      <Request requests={report.feed.filter(needsReply)} complete={complete} answered={answered} />
    </div>
    <div className="ppt-pair">
      <Discovery report={report} open={open} />
      <Panel className="ppt-updates">
        <h2 className="sl-title">Latest updates</h2>
        {!updates.length && <p className="sl-note">No updates to share yet.</p>}
        <ol>{updates.map(({ category, body, date: stamp }, i) =>
          <li key={i}>
            <span><Mark name={category === "Performance" ? "Results" : "Map"} size={17} /></span>
            <div><div className="ppt-row"><strong>{category === "Update" ? "From Spearlance" : category}</strong>
              <time dateTime={stamp}>{date(stamp, false)}</time></div>
              <p>{body}</p></div>
          </li>)}</ol>
      </Panel>
    </div>
  </div>;
}
