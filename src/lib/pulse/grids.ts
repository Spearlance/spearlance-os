// Row-major observations only. Keep private grid keys, run IDs and collector
// metadata out of the client snapshot. Round positions to roughly 100 m.
export type Cell = [lat: number, lng: number, position: number | null];
export type RankGrid = { rows: number; cols: number; cells: Cell[] };
type Raw = {
  row_index?: number; col_index?: number; lat?: number | null; lng?: number | null;
  maps_position: number | null;
};

export function checkedGrid(grid: RankGrid | undefined, points: number | undefined, top: number): RankGrid | undefined {
  if (!grid) return;
  const { rows, cols, cells } = grid;
  if (![rows, cols].every(n => Number.isInteger(n) && n > 0 && n <= 15)
    || rows * cols !== points || cells.length !== points) return;
  const safe: Cell[] = [];
  let count = 0;
  const places = new Set<string>();
  for (const [lat, lng, rank] of cells) {
    if (!Number.isFinite(lat) || Math.abs(lat) > 85 || !Number.isFinite(lng) || Math.abs(lng) > 180
      || (rank !== null && (!Number.isInteger(rank) || rank < 1))) return;
    if (rank !== null && rank <= 3) count++;
    const y = Number(lat.toFixed(3)), x = Number(lng.toFixed(3));
    places.add(y + "," + x);
    safe.push([y, x, rank]);
  }
  if (count === top && places.size === points) return { rows, cols, cells: safe };
}

export function projectGrid(rows: number, cols: number, raw: Raw[], top: number) {
  const ordered = [...raw].sort((a,b) => (a.row_index ?? -1) - (b.row_index ?? -1) || (a.col_index ?? -1) - (b.col_index ?? -1));
  const cells: Cell[] = [];
  for (const [i,p] of ordered.entries()) {
    if (p.row_index !== Math.floor(i / cols) || p.col_index !== i % cols || p.lat == null || p.lng == null) return;
    cells.push([Number(p.lat), Number(p.lng), p.maps_position]);
  }
  return checkedGrid({ rows, cols, cells }, raw.length, top);
}
