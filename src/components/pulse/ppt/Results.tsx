import { useState } from "react";
import type { DashboardData } from "@/lib/pulse/clientDashboard";
import { checkedGrid } from "@/lib/pulse/grids";
import type { PulseData } from "@/lib/pulse/types";
import { Button, Panel } from "@/design/Primitives";
import { Answers, Outcomes, Pages, Ratings, Traffic } from "./Channels";
import { pct, type Insights } from "./insights";
import { RankPoints } from "./StreetMap";
import "./results.css";

type Rank = PulseData["ranks"][number];
const format = (n: number) => n.toLocaleString("en-US");
const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

function RankChange({ amount }: { amount?: number }) {
  if (amount == null) return <span>First check</span>;
  if (!amount) return <span>Steady</span>;
  return <strong className={amount > 0 ? "pr-up" : "pr-down"}
    aria-label={(amount > 0 ? "Up " : "Down ") + format(Math.abs(amount))}>
    {amount > 0 ? "↑" : "↓"} {format(Math.abs(amount))}
  </strong>;
}

function Maps({ rows }: { rows: Rank[] }) {
  const [choice, choose] = useState<Rank>();
  const row = rows.find(r => r.keyword === choice?.keyword && r.location === choice?.location) || rows[0];
  if (!row?.points) return null;
  const locations = [...new Set(rows.map(r => r.location))].sort();
  const terms = rows.filter(r => r.location === row.location);
  const grid = checkedGrid(row.grid, row.points, row.current);
  const total = rows.reduce((n, r) => n + (r.points || 0), 0);
  const hits = rows.reduce((n, r) => n + r.current, 0);
  return <Panel label="Google Maps rankings" className="pr-maps">
    <header className="pr-map-head" tabIndex={-1}>
      <h2 className="sl-title">Google Maps rankings</h2>
      <p><b>{pct(hits, total)} in the top 3</b> · {hits} of {total} checks across {rows.length} grids</p>
      <small>{date(rows[rows.length - 1].date)}{row && rows[0].date !== rows[rows.length - 1].date && " to " + date(rows[0].date)} · Each point counts once per scan. Larger grids carry more weight.</small>
    </header>
    <div className={grid ? "pr-split" : ""}>
    <div className="pr-controls">
      <label>Location
        <select value={row.location} onChange={e => {
          const matches = rows.filter(r => r.location === e.target.value);
          choose(matches.find(r => r.keyword === row.keyword) || matches[0]);
        }}>
          {locations.map(place => <option value={place} key={place}>{place || "All locations"}</option>)}
        </select>
      </label>
      <label>Search term
        <select value={terms.indexOf(row)} onChange={e => choose(terms[Number(e.target.value)])}>
          {terms.map((term, i) => <option value={i} key={i}>{term.keyword}
            {terms.some(other => other !== term && other.keyword === term.keyword) && " · " + date(term.date)}
          </option>)}
        </select>
      </label>
      <div aria-live="polite" className="pr-share">
        <p className="pr-number">{Math.round(100 * row.current / row.points)}% <span>in the top 3</span></p>
        <p>You ranked in the top three at <b>{row.current} of {row.points}</b> points
          {grid && <> and ranked first at <b>{grid.cells.filter(c => c[2] === 1).length}</b></>}.</p>
        <small>{date(row.date)}{row.previous != null && <> · Previously {row.previous} in the top 3
          {row.previousDate && " on " + date(row.previousDate)}</>}</small>
        {!grid && <p className="sl-note">Only a summary is available for this scan.</p>}
      </div>
    </div>
    {grid && <RankPoints grid={grid} name={row.location + " · " + row.keyword} key={rows.indexOf(row)} />}
    </div>
  </Panel>;
}

function Organic({ rows }: { rows: Rank[] }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(10);
  const matches = rows.filter(r => (r.keyword + " " + r.location).toLowerCase().includes(query.trim().toLowerCase()));
  const sameDates = rows.every(r => r.date === rows[0].date && r.previousDate === rows[0].previousDate);
  return <Panel className="pr-organic">
    <div className="pr-head">
      <div>
        <h2 className="sl-title">Google Search rankings</h2>
        <p className="sl-note">Your position in unpaid results. #1 is best.</p>
        {sameDates && <small>{date(rows[0].date)}{rows[0].previousDate && " compared with " + date(rows[0].previousDate)}</small>}
      </div>
      <input type="search" aria-label="Search terms or locations" placeholder="Search terms or locations"
        value={query} onChange={e => { setQuery(e.target.value); setLimit(10); }} />
    </div>
    {matches.length ? <table aria-label="Search positions">
      <thead><tr><th scope="col">Search term</th><th scope="col">Latest</th><th scope="col">Change</th></tr></thead>
      <tbody>{matches.slice(0, limit).map((r, i) => <tr key={i}>
        <th scope="row">{r.keyword}<small>{[r.location, !sameDates && date(r.date)].filter(Boolean).join(" · ")}</small></th>
        <td>#{r.current}{r.previous != null && <small>was #{r.previous}
          {!sameDates && r.previousDate && " on " + date(r.previousDate)}</small>}</td>
        <td><RankChange amount={r.previous == null ? undefined : r.previous - r.current} /></td>
      </tr>)}</tbody>
    </table> : <p role="status" className="sl-note">No matching terms or locations.</p>}
    {matches.length > limit && <Button kind="quiet" onClick={() => setLimit(limit + 10)}>Show more rankings</Button>}
  </Panel>;
}

export function Results({ data, insights, dashboard }: { data: PulseData; insights: Insights; dashboard: DashboardData }) {
  const maps = data.ranks.filter(r => r.channel === "Maps" && r.points && r.points > 0).sort((a, b) =>
    b.date.localeCompare(a.date) || a.location.localeCompare(b.location) || a.keyword.localeCompare(b.keyword));
  const organic = data.ranks.filter(r => r.channel === "Search");
  return <div className="pr-results">
    <Outcomes data={data} insights={insights} />
    <Answers data={data} insights={insights} />
    <Traffic insights={insights} />
    {(dashboard.search.domains.length > 0 || dashboard.search.competitors.length > 0) &&
      <Panel className="pr-organic">
        <h2 className="sl-title">AI search details</h2>
        <small>{dashboard.period} · Business mentions and websites cited in AI answers</small>
        <div className="portal-details">
          {dashboard.search.competitors.length > 0 && <table aria-label="Mentions">
            <thead><tr><th>Business</th><th>Mentions</th></tr></thead>
            <tbody><tr><th scope="row">{dashboard.report.name}</th><td>{data.ai?.mentions ?? 0}</td></tr>
              {dashboard.search.competitors.map((item, i) => <tr key={i}><th scope="row">{item.name}</th><td>{item.mentions}</td></tr>)}
            </tbody></table>}
          {dashboard.search.domains.length > 0 && <table aria-label="Websites cited">
            <thead><tr><th>Website</th><th>Answers</th></tr></thead>
            <tbody>{dashboard.search.domains.map((item, i) => <tr key={i}><th scope="row">{item.domain}{item.own ? " (yours)" : ""}</th><td>{item.answers}</td></tr>)}</tbody>
          </table>}
        </div>
      </Panel>}
    {maps.length > 0 && <Maps rows={maps} />}
    {organic.length > 0 && <Organic rows={organic} />}
    <Ratings insights={insights} />
    <Pages pages={insights.search?.pages} />
    {!!insights.missing.length && <details className="sl-panel pr-missing"><summary>What’s missing from these results?</summary>
      <p>These measures have limited or missing data.</p>
      <ul>{insights.missing.map(item => <li key={item}>{item}</li>)}</ul>
    </details>}
  </div>;
}
