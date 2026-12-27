import { useState, type KeyboardEvent } from "react";
import { checkedGrid, type RankGrid } from "@/lib/pulse/grids";
import type { PulseData } from "@/lib/pulse/types";
import { Button, CountChange, Panel } from "@/design/Primitives";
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

function Outcomes({ metrics, ai }: Pick<PulseData, "metrics" | "ai">) {
  const share = ai && ai.checks > 0 ? Math.round(100 * ai.mentions / ai.checks) : null;
  if (!metrics.length && share == null) return null;
  return <Panel label="Performance summary" className="pr-outcomes">
    {metrics.map(({ value, previous, label, period }, i) => <div key={i}>
      <h2>{label}</h2>
      <p className="pr-number">{format(value)}</p>
      {previous != null && <p><CountChange value={value} previous={previous} /> from {format(previous)}</p>}
      <small>{period}</small>
    </div>)}
    {ai && share != null && <div>
      <h2>AI visibility</h2>
      <p className="pr-number">{share}%
        <svg aria-hidden="true" width="32" height="32" viewBox="0 0 36 36" fill="none" strokeWidth="4">
          <circle cx="18" cy="18" r="15" stroke="var(--sl-line)" />
          <circle cx="18" cy="18" r="15" stroke="var(--sl-accent)" pathLength="100"
            strokeDasharray={share + " 100"} transform="rotate(-90 18 18)" />
        </svg>
      </p>
      <p>{format(ai.mentions)} of {format(ai.checks)} AI {ai.checks === 1 ? "answer" : "answers"} mentioned you</p>
      <small>{ai.period}</small>
    </div>}
  </Panel>;
}

const bands = ["1–3", "4–10", "11–20", "21+", "Not found"];
const band = (n: number | null) => n == null ? 4 : n <= 3 ? 0 : n <= 10 ? 1 : n <= 20 ? 2 : 3;
const rankLabel = (n: number | null) => n == null ? "Not found" : "Rank #" + n;

function RankPoints({ grid }: { grid: RankGrid }) {
  const { cells, cols } = grid;
  const [selected, select] = useState<number>();
  const point = selected == null ? null : cells[selected];

  // One tab stop, even for a 15 × 15 grid. Each move inspects the next point.
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols };
    if (!(event.key in step)) return;
    event.preventDefault();
    const next = index + step[event.key];
    if (!cells[next]) return;
    select(next);
    (event.currentTarget.parentElement?.children[next] as HTMLButtonElement)?.focus();
  }

  return <div className="pr-chart">
    <div className="pr-scroller">
      <div className="pr-dots" role="group" aria-label="Ranking points. Use arrow keys to inspect each point."
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(44px, 62px))`, minWidth: cols * 44 }}>
        {cells.map(([lat, lng, rank], i) => <button type="button" key={i}
          tabIndex={i === (selected ?? 0) ? 0 : -1} aria-pressed={i === selected}
          aria-label={`Point ${i + 1}, ${rankLabel(rank)}, ${lat}, ${lng}`}
          onClick={() => select(i)} onKeyDown={e => move(e, i)}>
          <span data-band={band(rank)}>{rank ?? "×"}</span>
        </button>)}
      </div>
    </div>
    <div className="pr-legend">
      {bands.map((label, i) => cells.some(c => band(c[2]) === i) &&
        <span key={i}><i data-band={i} />{label}</span>)}
    </div>
    <p aria-live="polite">{point
      ? `${rankLabel(point[2])} · ${point[0].toFixed(3)}°, ${point[1].toFixed(3)}°`
      : "Select a point to see its coordinates."}</p>
  </div>;
}

function Maps({ rows }: { rows: Rank[] }) {
  const [choice, choose] = useState<Rank>();
  const row = choice && rows.includes(choice) ? choice : rows[0];
  if (!row?.points) return null;
  const locations = [...new Set(rows.map(r => r.location))].sort();
  const terms = rows.filter(r => r.location === row.location);
  const grid = checkedGrid(row.grid, row.points, row.current);
  return <Panel label="Google Maps rankings" className={"pr-maps" + (grid ? " pr-split" : "")}>
    <div className="pr-controls">
      <h2 className="sl-title">Google Maps rankings</h2>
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
          {grid && <> and first at <b>{grid.cells.filter(c => c[2] === 1).length}</b></>}.</p>
        <small>{date(row.date)}{row.previous != null && <> · Previously {row.previous} in the top 3
          {row.previousDate && " on " + date(row.previousDate)}</>}</small>
        {!grid && <p className="sl-note">Only a summary is available for this scan.</p>}
      </div>
    </div>
    {grid && <RankPoints grid={grid} key={rows.indexOf(row)} />}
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

export function Results({ data }: { data: PulseData }) {
  const maps = data.ranks.filter(r => r.channel === "Maps" && r.points && r.points > 0).sort((a, b) =>
    b.date.localeCompare(a.date) || a.location.localeCompare(b.location) || a.keyword.localeCompare(b.keyword));
  const organic = data.ranks.filter(r => r.channel === "Search");
  return <div className="pr-results">
    <Outcomes metrics={data.metrics} ai={data.ai} />
    {maps.length > 0 && <Maps rows={maps} />}
    {organic.length > 0 && <Organic rows={organic} />}
    {!maps.length && !organic.length && <p className="sl-note">No ranking checks are available yet.</p>}
  </div>;
}
