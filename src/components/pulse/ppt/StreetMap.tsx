import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { RankGrid } from "@/lib/pulse/grids";

const bands = ["1–3", "4–10", "11–20", "21+", "Not found"];
const band = (n: number | null) => n == null ? 4 : n <= 3 ? 0 : n <= 10 ? 1 : n <= 20 ? 2 : 3;
const rankLabel = (n: number | null) => n == null ? "Not found" : "Rank #" + n;
const tileOrigin = "https://tile.openstreetmap.org";
const canRequestTiles = () => typeof window !== "undefined" && /^https?:$/.test(window.location.protocol);

// Normalized Web Mercator coordinates, shared by tiles and measurements.
// Unwrap at the antimeridian so two nearby points always stay neighbors.
function project(grid: RankGrid, width: number, height: number, zoom: number) {
  const origin = grid.cells[0][1];
  const projected = grid.cells.map(([lat, lng]) => ({
    x: (lng + 180) / 360 - Math.round((lng - origin) / 360),
    y: (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2,
  }));
  const xs = projected.map(p => p.x), ys = projected.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  const dx = Math.max(...xs) - x, dy = Math.max(...ys) - y;
  const fit = Math.min((width - 44) / (dx || 1e-6), (height - 56) / (dy || 1e-6), 256 * 2 ** 16);
  const scale = Math.max(1, fit) * 2 ** zoom;
  const z = Math.min(19, Math.max(0, Math.round(Math.log2(scale / 256))));
  const tileSize = scale / 2 ** z;
  const w = Math.max(width, Math.ceil(dx * scale) + 44);
  const h = Math.max(height, Math.ceil(dy * scale) + 56);
  const left = (x + dx / 2) * scale - w / 2;
  const top = (y + dy / 2) * scale - h / 2;
  const pins = projected.map(p => ({ left: p.x * scale - left, top: p.y * scale - top }));
  const space = Math.min(dx * scale / (grid.cols - 1 || 1), dy * scale / (grid.rows - 1 || 1));
  return { z, tileSize, left, top, w, h, pins, size: Math.min(34, Math.max(15, Math.floor(space * .78))) };
}

function visibleTiles(map: ReturnType<typeof project>, width: number, height: number, scroll: { x: number; y: number }) {
  const tiles: { url: string; left: number; top: number }[] = [];
  const { z, tileSize, left, top } = map;
  const count = 2 ** z;
  const west = (left + scroll.x) / tileSize, north = (top + scroll.y) / tileSize;
  for (let y = Math.max(0, Math.floor(north)); y < Math.min(north + height / tileSize, count); y++) {
    for (let x = Math.floor(west); x < west + width / tileSize; x++) {
      const url = `${tileOrigin}/${z}/${(x % count + count) % count}/${y}.png`;
      tiles.push({ url, left: x * tileSize - left, top: y * tileSize - top });
    }
  }
  return tiles;
}

export function RankPoints({ grid, name }: { grid: RankGrid; name: string }) {
  const { cells, cols } = grid;
  const [selected, select] = useState<number>();
  const point = selected == null ? null : cells[selected];
  const [mode, setMode] = useState<"map" | "grid">(() => canRequestTiles() ? "map" : "grid");
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [visible, setVisible] = useState(false);
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const mapped = mode === "map" && !failed;
  const drag = useRef<{ x: number; y: number }>();
  const map = useMemo(() => project(grid, box.width, box.height, zoom), [grid, box, zoom]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !mapped) return;
    const resize = () => setBox({ width: el.clientWidth, height: el.clientHeight });
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mapped]);
  useEffect(() => {
    const el = viewport.current;
    if (!el || !mapped) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, [mapped]);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !mapped) return;
    const center = selected == null ? null : map.pins[selected];
    el.scrollLeft = (center?.left ?? map.w / 2) - el.clientWidth / 2;
    el.scrollTop = (center?.top ?? map.h / 2) - el.clientHeight / 2;
    setScroll({ x: el.scrollLeft, y: el.scrollTop });
  }, [mapped, map, selected]);

  // Roving focus keeps a 15 × 15 scan to a single tab stop in both modes.
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols };
    if (!(event.key in steps)) return;
    event.preventDefault();
    const next = index + steps[event.key];
    if (!cells[next]) return;
    select(next);
    (event.currentTarget.parentElement?.children[next] as HTMLButtonElement)?.focus();
  }

  return <div className="pr-chart">
    <div className="pr-map-tools">
      <div role="group" aria-label="Ranking display">
        <button type="button" disabled={!canRequestTiles()} aria-pressed={mapped}
          onClick={() => { setFailed(false); setMode("map"); setZoom(0); }}>{failed ? "Retry map" : "Map"}</button>
        <button type="button" aria-pressed={!mapped} onClick={() => { setFailed(false); setMode("grid"); }}>Grid</button>
      </div>
      {mapped && <div role="group" aria-label="Map zoom">
        <button type="button" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>−</button>
        <button type="button" aria-label="Fit all points" onClick={() => setZoom(0)}>Fit</button>
        <button type="button" aria-label="Zoom in" disabled={zoom === 3} onClick={() => setZoom(zoom + 1)}>+</button>
      </div>}
    </div>
    {(failed || !canRequestTiles()) && <p role="status">{failed
      ? "Street map unavailable. Showing the measured grid."
      : "Open the hosted report to see streets behind these rankings."}</p>}
    <div className={mapped ? "pr-map-shell" : ""}>
      <div ref={viewport} className={mapped ? "pr-viewport" : "pr-scroller"}
        onScroll={e => { if (mapped) setScroll({ x: e.currentTarget.scrollLeft, y: e.currentTarget.scrollTop }); }}
        onPointerDown={e => {
          if (zoom === 0 || !mapped || e.pointerType !== "mouse" || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
          drag.current = { x: e.clientX + e.currentTarget.scrollLeft, y: e.clientY + e.currentTarget.scrollTop };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          e.currentTarget.scrollLeft = drag.current.x - e.clientX;
          e.currentTarget.scrollTop = drag.current.y - e.clientY;
        }}
        onLostPointerCapture={() => { drag.current = undefined; }}>
        <div className={mapped ? "pr-stage" : undefined} style={mapped ? { width: map.w, height: map.h } : undefined}>
          {mapped && visible && box.width > 0 && <div className="pr-tiles" aria-hidden>
            {visibleTiles(map, box.width, box.height, scroll).map(tile =>
              <img key={tile.url} alt="" draggable={false} referrerPolicy="strict-origin" src={tile.url}
                style={{ left: tile.left, top: tile.top, width: map.tileSize + .5, height: map.tileSize + .5 }}
                onError={() => { setFailed(true); setZoom(0); }} />)}
          </div>}
          <div className="pr-dots" data-wide={cols > 6} role="group" aria-label={name + ". Use arrow keys to inspect each point."}
            style={mapped ? undefined : { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, minWidth: cols * 26, maxWidth: cols * 58 }}>
            {cells.map(([lat, lng, rank], i) => <button type="button" key={i}
              style={mapped ? { ...map.pins[i], width: map.size, height: map.size, fontSize: Math.min(14, Math.max(10, map.size * .45)) } : undefined}
              tabIndex={i === (selected ?? 0) ? 0 : -1} aria-pressed={i === selected}
              title={rankLabel(rank) + " · " + lat + "°, " + lng + "°"}
              aria-label={`Point ${i + 1}, ${rankLabel(rank)}, ${lat}, ${lng}`}
              onClick={() => select(i)} onKeyDown={e => move(e, i)}>
              <span data-band={band(rank)}>{rank ?? "×"}</span>
            </button>)}
          </div>
        </div>
      </div>
      {mapped && <div className="pr-attribution">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors</div>}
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
