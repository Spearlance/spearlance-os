import { lazy, Suspense, useMemo, useState } from "react";
import { Grid3X3, MapPin } from "lucide-react";
import type { PulseData } from "@/lib/pulse/types";
import { checkedGrid, type RankGrid } from "@/lib/pulse/grids";
import { buildRankGrid, rankBand } from "@/lib/fulfillment/localSeo";

const RankMap = lazy(() => import("@/components/fulfillment/local-seo/RankMap"));
type Row = PulseData["ranks"][number];
type Scan = Row & { grid: RankGrid };
const ranges = [
  ["top3", "1–3"], ["top10", "4–10"], ["top20", "11–20"],
  ["beyond", "21+"], ["not_found", "Not found"],
];

function MapView({ scan }: { scan: Scan }) {
  const [plain, setPlain] = useState(false);
  const { rows, cols, cells } = scan.grid;
  const grid = useMemo(() => buildRankGrid(rows, cols, cells.map(([lat, lng, maps_position], i) =>
    ({ row_index: Math.floor(i / cols), col_index: i % cols, lat, lng, maps_position }))), [rows, cols, cells]);
  const markers = useMemo(() => grid.flatMap(row => row.map(c => ({
    lat: c.place.lat, lng: c.place.lng, label: c.label,
    text: c.position === null ? "×" : String(c.position), className: "pl-pin pl-" + c.band,
  }))), [grid]);
  const name = scan.keyword + " · " + scan.location + " · " + scan.date;
  return <div className="pl-plot">
    {plain ? <div className="pl-grid-scroll">
      <table aria-label={name}><tbody>
        {grid.map((row, y) => <tr key={y}>{row.map(c => <td key={c.col} aria-label={c.label}>
          <span className={"pl-pin pl-" + c.band}>{c.position === null ? "×" : c.position}</span>
        </td>)}</tr>)}
      </tbody></table>
    </div> : <Suspense fallback={<p role="status">Loading map…</p>}>
      <RankMap markers={markers} name={name} compact />
    </Suspense>}
    <div className="pl-legend">
      {ranges.filter(([key]) => key === "top3" || cells.some(c => rankBand(c[2]) === key)).map(([key,label]) =>
        <span key={key}><i className={"pl-" + key} />{label}</span>)}
      <button type="button" onClick={() => setPlain(!plain)}>
        {plain ? <MapPin size={15} /> : <Grid3X3 size={15} />}{plain ? "Show map" : "Plain grid"}
      </button>
    </div>
  </div>;
}

export function MapRankings({ ranks }: { ranks: Row[] }) {
  const scans = useMemo(() => ranks.flatMap(row => {
    const grid = row.channel === "Maps" && checkedGrid(row.grid, row.points, row.current);
    return grid ? [{ ...row, grid }] : [];
  }).sort((a,b) => b.date.localeCompare(a.date) || a.location.localeCompare(b.location)
    || a.keyword.localeCompare(b.keyword)), [ranks]);
  const [selection, select] = useState<Scan>();
  if (!scans.length) return null;
  const scan = scans.includes(selection) ? selection : scans[0];
  const locations = [...new Set(scans.map(s => s.location))].sort();
  const terms = scans.filter(s => s.location === scan.location);
  const date = new Date(scan.date + "T00:00:00Z").toLocaleDateString("en-US",
    {month:"short", day:"numeric", year:"numeric", timeZone:"UTC"});
  const share = Math.round(100 * scan.current / scan.points);
  const first = scan.grid.cells.filter(c => c[2] === 1).length;
  return <section aria-label="Google Maps rankings" className="pl-panel pl-scan">
    <div className="pl-choices">
      <h2 className="pl-section-title">Google Maps rankings</h2>
      <p className="pl-scan-date">{date} · {scan.grid.rows} × {scan.grid.cols} grid</p>
      <label>Location
        <select value={scan.location} onChange={e => {
          const matches = scans.filter(s => s.location === e.target.value);
          select(matches.find(s => s.keyword === scan.keyword) || matches[0]);
        }}>
          {locations.map(location => <option key={location}>{location}</option>)}
        </select>
      </label>
      <label>Search term
        <select value={terms.indexOf(scan)} onChange={e => select(terms[Number(e.target.value)])}>
          {terms.map((s,i) => <option key={i} value={i}>{s.keyword}</option>)}
        </select>
      </label>
      <div className="pl-top-three" aria-live="polite">
        <p><strong>{share}%</strong> in the top 3</p>
        <div><span style={{width: share + "%"}} /></div>
        <p>{scan.current} of {scan.points} spots in the top 3 · {first} at #1</p>
      </div>
      <p className="pl-scan-note">Each dot shows your ranking at that spot. #1 is best.</p>
    </div>
    <MapView scan={scan} />
  </section>;
}
