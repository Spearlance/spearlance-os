import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Briefcase, Building2, Check, Users, X } from "lucide-react";

// Project only the fields needed to draw the map. In Pulse the caller supplies
// client-visible data, never a staff record or an unrestricted database reader.
type FitNode = {
  id: string;
  service: string;
  segment: string | null;
  situation: string;
  confirmed: boolean;
};

type Props = {
  businessName: string;
  rows: readonly FitNode[];
  selectedId?: string | null;
  onSelect: (id: string) => void;
};

type GroupBy = "service" | "segment";
type Branch = { label: string; items: FitNode[]; color: number };

const colors = [
  ["#087653", "#e1f7ec", "#61b997"],
  ["#5946aa", "#efeaff", "#a99ce7"],
  ["#205e95", "#e1f2ff", "#78b1de"],
  ["#984329", "#ffefe4", "#e6a78b"],
];
const perBranch = 3;
const perPage = 4;

function groupNodes(rows: readonly FitNode[], by: GroupBy): Branch[] {
  const buckets = new Map<string, FitNode[]>();
  for (const row of rows) {
    const key = row[by]?.trim() || (by === "segment" ? "Audience unspecified" : "Service unspecified");
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(row);
  }
  return [...buckets].sort(([a], [b]) => a.localeCompare(b))
    .map(([label, items], index) => ({ label, items, color: index % colors.length }));
}

// Show every group once before continuing larger branches. Each situation
// appears on exactly one page, even if a single service has hundreds of rows.
function pagesOf(groups: Branch[]) {
  const pages: Branch[][] = [];
  let remaining = groups;
  for (let start = 0; remaining.length; start += perBranch) {
    for (let i = 0; i < remaining.length; i += perPage) {
      pages.push(remaining.slice(i, i + perPage).map(g => ({
        ...g, items: g.items.slice(start, start + perBranch),
      })));
    }
    remaining = remaining.filter(g => g.items.length > start + perBranch);
  }
  return pages;
}

const at = (left: number, top: number, width: number) => ({
  position: "absolute" as const, left, top, width, transform: "translate(-50%, -50%)",
});
const interactive = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 hover:shadow-md";

function Mark({ confirmed }: { confirmed: boolean }) {
  return confirmed ? (
    <span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-700 text-white">
      <Check size={12} strokeWidth={3} />
    </span>
  ) : (
    <span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full border border-dashed border-amber-700 bg-amber-50 text-xs font-bold text-amber-900">?</span>
  );
}

export function CustomerFitGraph({ businessName, rows, selectedId, onSelect }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(960);
  const [by, setBy] = useState<GroupBy>("segment");
  const [focus, setFocus] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const groups = useMemo(() => groupNodes(rows, by), [rows, by]);
  const focused = groups.find(g => g.label === focus);
  const pages = useMemo(() => pagesOf(focused ? [focused] : groups), [groups, focused]);
  const index = Math.min(page, pages.length - 1);
  const shown = pages[index] || [];
  const confirmed = rows.filter(row => row.confirmed).length;
  const Icon = by === "segment" ? Users : Briefcase;

  useEffect(() => {
    const host = frame.current;
    if (!host) return;
    const resize = () => { if (host.clientWidth) setWidth(host.clientWidth); };
    resize();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", resize);
      return () => window.removeEventListener("resize", resize);
    }
    const watcher = new ResizeObserver(resize);
    watcher.observe(host);
    return () => watcher.disconnect();
  }, []);

  function changeGroup(next: GroupBy, label: string | null = null) {
    setBy(next);
    setFocus(label);
    setPage(0);
  }

  // Draw in CSS pixels. Narrow containers stack the two sides above and
  // below the hub so text and touch targets stay the same size in a sidebar.
  const compact = width < 800;
  const single = shown.length === 1;
  const split = shown.length > 2;
  const pitch = 88;
  const band = (items: Branch[]) => Math.max(1, ...items.map(g => g.items.length)) * pitch;
  const upper = split ? band(shown.slice(0, 2)) : 0;
  const lower = band(shown.slice(split ? 2 : 0));
  const height = compact
    ? upper + lower + (split ? 350 : 205)
    : Math.max(282, Math.max(upper, lower) * (split ? 2 : 1) + 56);
  const rootX = width * (single && !compact ? 0.15 : 0.5);
  const rootY = compact ? (split ? upper + 175 : 55) : height / 2;

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card" aria-label="Customer fit relationships">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3">
        <div className="flex rounded-lg bg-muted p-1" role="group" aria-label="Group map by">
          {(["segment", "service"] as const).map(key => (
            <button type="button" key={key} aria-pressed={by === key}
              className="rounded-md px-3 py-2 text-sm font-medium aria-pressed:bg-card aria-pressed:shadow-sm"
              onClick={() => changeGroup(key)}>
              {key === "segment" ? "Audience" : "Service"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><Mark confirmed />{confirmed} owner confirmed</span>
          <span className="flex items-center gap-1.5"><Mark confirmed={false} />{rows.length - confirmed} to confirm</span>
        </div>
      </div>
      {focused && (
        <button type="button" onClick={() => changeGroup(by)}
          className="flex w-full items-center justify-between gap-3 border-b bg-muted/40 px-4 py-2 text-left text-sm">
          <span className="min-w-0 break-words">{focused.label} ({focused.items.length})</span>
          <span className="flex shrink-0 items-center gap-1"><X size={14} /> All groups</span>
        </button>
      )}
      <div ref={frame} data-testid="customer-fit-graph" className="relative isolate bg-[#fbfdfd] text-slate-900"
        style={{ height: rows.length ? height : "auto", backgroundImage: "radial-gradient(#d1dfe4 .9px, transparent 1px)", backgroundSize: "20px 20px" }}>
        {!shown.length ? <p className="p-6 text-sm">No customer situations to display.</p> : <>
          <div className="z-10 flex flex-col items-center gap-1.5 text-center" style={at(rootX, rootY, compact ? width * 0.8 : width * 0.17)}>
            <div className="grid h-12 w-12 place-items-center rounded-full border border-emerald-300 bg-[#142b36] text-white ring-4 ring-emerald-100">
              <Building2 size={25} aria-hidden />
            </div>
            <span title={businessName} className="line-clamp-2 max-w-full break-words rounded bg-[#fbfdfd] px-1 text-sm font-bold leading-tight">{businessName}</span>
          </div>
          {shown.map(({ label, items, color }, i) => {
            const [ink, tint, stroke] = colors[color];
            const active = items.some(r => r.id === selectedId);
            const right = i % 2 === 1;
            const above = split && i < 2;
            const direction = above ? -1 : 1;
            const x = width * (compact ? (single ? 0.5 : right ? 0.75 : 0.25) : single ? 0.42 : right ? 0.675 : 0.325);
            const y = compact ? rootY + direction * 109 : height * (!split || (shown.length === 3 && right) ? 0.5 : above ? 0.25 : 0.75);
            const line = compact
              ? `M ${rootX} ${rootY} C ${x} ${rootY}, ${x} ${rootY + direction * 45}, ${x} ${y}`
              : `M ${rootX} ${rootY} C ${(x+rootX)/2} ${rootY}, ${(x+rootX)/2} ${y}, ${x} ${y}`;
            const span = single ? width : width / 2;
            const nodeWidth = compact ? span - 32 : width * (single ? 0.365 : 0.202);
            const nodeX = compact ? x + (right ? -5 : 5) : width * (single ? 0.78 : right ? 0.883 : 0.117);
            const leaves = items.map((r, j) => {
              const nodeY = compact ? y + direction * (pitch + j * pitch) : y + (j - (items.length - 1) / 2) * pitch;
              const edge = nodeX + nodeWidth / 2 * (single || right ? -1 : 1);
              const bend = (x + edge) / 2;
              const spine = right ? width - 7 : 7;
              const path = compact
                ? `M ${x} ${y} H ${spine} V ${nodeY} H ${nodeX}`
                : `M ${x} ${y} C ${bend} ${y}, ${bend} ${nodeY}, ${edge} ${nodeY}`;
              return { r, nodeY, path };
            });
            return (
              <Fragment key={label}>
                <svg aria-hidden className="pointer-events-none absolute inset-0 -z-10 h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
                  <path d={line} stroke={active ? ink : stroke} strokeWidth={active ? 3 : 2.25} />
                  {leaves.map(({ r, path }) => <path key={r.id} d={path} stroke={r.id === selectedId ? ink : r.confirmed ? stroke : "#b5813b"}
                    strokeWidth={r.id === selectedId ? 2.75 : 1.7} strokeDasharray={r.confirmed ? undefined : "5 4"} />)}
                </svg>
                <button type="button" title={label} aria-label={`${focused ? "Show all groups" : "Focus group"} · ${label}`}
                  aria-pressed={!!focused} onClick={() => changeGroup(by, focused ? null : label)}
                  style={{ ...at(x, y, compact ? span - 16 : width * 0.15), color: ink, backgroundColor: tint, borderColor: active ? ink : stroke }}
                  className={`flex min-h-12 flex-col items-center gap-1 rounded-2xl border p-2 text-sm font-semibold leading-tight ${interactive}`}>
                  <Icon size={18} aria-hidden />
                  <span className="line-clamp-2 max-w-full break-words">{label}</span>
                </button>
                {leaves.map(({ r, nodeY }) => (
                  <button type="button" key={r.id} onClick={() => onSelect(r.id)} aria-pressed={selectedId === r.id}
                    title={r.situation} aria-label={`${r.situation} · ${r.confirmed ? "Owner confirmed" : "To confirm"}`}
                    style={at(nodeX, nodeY, nodeWidth)}
                    className={`flex min-h-12 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-2 text-left text-sm font-medium leading-tight shadow-sm aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50 aria-pressed:ring-2 aria-pressed:ring-emerald-200 ${interactive}`}>
                    <Mark confirmed={r.confirmed} />
                    <span className="line-clamp-3 min-w-0 break-words">{r.situation}</span>
                  </button>
                ))}
              </Fragment>
            );
          })}
        </>}
      </div>
      {shown.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
        <span>Select a group to focus or a situation for details.</span>
        {pages.length > 1 && <div className="flex items-center gap-3">
          <button type="button" className="rounded border px-3 py-2 text-foreground disabled:opacity-40" disabled={!index}
            onClick={() => setPage(index - 1)}>Previous</button>
          <span aria-live="polite">Page {index + 1} of {pages.length}</span>
          <button type="button" className="rounded border px-3 py-2 text-foreground disabled:opacity-40" disabled={index + 1 >= pages.length}
            onClick={() => setPage(index + 1)}>Next</button>
        </div>}
      </div>}
    </section>
  );
}
