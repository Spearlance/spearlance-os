import { useId, useState } from "react";
import "./trend.css";

export type Observation = { label: string; value: number };

// A short, evenly spaced, non-negative series. Keep the zero baseline visible.
// Each plotted point doubles as a touch target and keyboard-readable value.
export function Trend({ points, label }: { points: Observation[]; label: string }) {
  const fill = useId().replace(/:/g, "");
  const [active, setActive] = useState<number | null>(null);
  if (points.length < 2) return null;
  const max = Math.max(1, ...points.map(p => p.value));
  const step = 10 ** Math.floor(Math.log10(max));
  const ceiling = Math.ceil(max / step) * step;
  const path = points.map((p, i) => ({
    ...p, x: 100 * i / (points.length - 1), y: 100 * (1 - p.value / ceiling),
  }));
  const line = path.map(({ x, y }, i) => {
    if (!i) return `M0 ${y}`;
    const prev = path[i - 1];
    const dx = (x - prev.x) * .38;
    return `C${prev.x + dx} ${prev.y} ${x - dx} ${y} ${x} ${y}`;
  }).join(" ");
  return <figure className="sl-trend" aria-label={label}>
    <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".26" /><stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </linearGradient></defs>
      {[0, 25, 50, 75, 100].map(y => <path key={y} d={`M0 ${y}H100`} vectorEffect="non-scaling-stroke" stroke="currentColor" opacity=".17" strokeDasharray="3 4" />)}
      <path d={line + "L100 100H0Z"} fill={`url(#${fill})`} />
      <path d={line} vectorEffect="non-scaling-stroke" fill="none" stroke="currentColor" strokeWidth="3" />
    </svg>
    {path.map(({ label: date, value, x, y }, i) =>
      <button type="button" key={i} className="sl-point" style={{ left: x + "%" }}
        aria-label={`${date}, ${value} ${label}`} data-active={i === (active ?? path.length - 1)}
        onFocus={() => setActive(i)} onBlur={() => setActive(null)}
        onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}
        onClick={() => setActive(i)} onKeyDown={e => { if (e.key === "Escape") setActive(null); }}>
        <span style={{ top: y + "%" }}>{i === active && <strong>{value.toLocaleString("en-US")}</strong>}</span>
        <small>{date}</small>
      </button>)}
  </figure>;
}
