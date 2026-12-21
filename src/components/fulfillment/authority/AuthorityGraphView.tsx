import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Building2, Check, Maximize, Minus, Plus, Search, UserRound, X } from "lucide-react";
import {
  GRAPH_STATES,
  GRAPH_STATE_DESCRIPTIONS,
  GRAPH_STATE_LABELS,
  nodeAccessibleName,
  nodeGroupLabel,
  nodeKindLabel,
  type AuthorityGraph,
  type GraphState,
} from "@/lib/fulfillment/authority";
import { layoutAuthorityGraph, truncateLabel, type PlacedNode } from "@/lib/fulfillment/authorityLayout";

interface Props {
  graph: AuthorityGraph;
  clientView?: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const solid = (s: GraphState) => s === "verified" || s === "ai_verified";
const dash = (s: GraphState) => (s === "proposed" ? "1 4" : s === "unverified" ? "5 4" : undefined);
const INK = "hsl(220 32% 12%)";
const PAPER = "hsl(var(--card))";
const TEXT = "hsl(var(--foreground))";
const GREEN = "hsl(154 74% 35%)";

export function AuthorityLegend({ graph }: { graph: AuthorityGraph }) {
  return (
    <ul aria-label="Map key" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
      {GRAPH_STATES.filter((s) => graph.nodes.some((n) => n.state === s)).map((state) => (
        <li key={state} className="flex items-center gap-1.5" title={GRAPH_STATE_DESCRIPTIONS[state]}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="shrink-0">
            <circle cx="9" cy="9" r="6.5" fill={solid(state) ? INK : PAPER}
              stroke={solid(state) ? "currentColor" : "hsl(var(--muted-foreground))"}
              strokeWidth="1.5" strokeDasharray={dash(state)} strokeLinecap="round" />
            {state === "verified" && <path d="M5.5 9l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.7" fill="none" />}
          </svg>
          <span className="font-semibold tabular-nums">{graph.nodes.filter((n) => n.state === state).length}</span>
          <span className="text-muted-foreground">{state === "verified" ? "Team verified" : GRAPH_STATE_LABELS[state]}</span>
        </li>
      ))}
      {graph.edges.some((e) => e.relation === "shared_source") && (
        <li className="flex items-center gap-1.5 text-muted-foreground">
          <span className="h-0.5 w-5 bg-teal-600" /> Shared source
        </li>
      )}
    </ul>
  );
}

function HubName({ node, portrait }: { node: PlacedNode; portrait: boolean }) {
  const name = truncateLabel(node.label, 40);
  const spaces = Array.from(name.matchAll(/ /g), (s) => s.index);
  const split = name.length <= 21 ? -1 : spaces.sort((a, b) => Math.abs(a - name.length / 2) - Math.abs(b - name.length / 2))[0] ?? -1;
  const lines = split > 0 ? [name.slice(0, split), name.slice(split + 1)] : [name];
  return (
    <text textAnchor="middle" fontSize={portrait ? 26 : 17} fontWeight="650" fill={TEXT} stroke={PAPER} strokeWidth="6"
      strokeLinejoin="round" paintOrder="stroke">
      {lines.map((line, i) => (
        <tspan key={i} x={node.x} y={node.y + node.r + (portrait ? 36 + 27 * i : 26 + 19 * i)}>{truncateLabel(line, 23)}</tspan>
      ))}
    </text>
  );
}

function MapNode({ node, name, active, selected, dim, onSelect, onHover, portrait }: {
  portrait: boolean;
  node: PlacedNode;
  name: string;
  active: boolean;
  selected: boolean;
  dim: boolean;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
}) {
  const { id, x, y, r, state, role } = node;
  const hub = role !== "outer";
  const checked = solid(state);
  const Icon = role === "root" ? Building2 : UserRound;
  const size = role === "root" ? 29 : 23;
  function onKeyDown(e: KeyboardEvent<SVGGElement>) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(id);
    }
  }
  return (
    <g role="button" tabIndex={0} aria-label={name} aria-pressed={selected} data-state={state} data-node-id={id}
      onClick={() => onSelect(id)} onKeyDown={onKeyDown}
      onPointerEnter={(e) => { if (e.pointerType !== "touch") onHover(id); }} onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(id)} onBlur={() => onHover(null)}
      className="cursor-pointer outline-none motion-safe:transition-opacity [&:focus-visible>.focus-ring]:opacity-100"
      opacity={dim ? 0.22 : 1}>
      <circle cx={x} cy={y} r={r + 8} fill="transparent" />
      {hub && <circle cx={x} cy={y} r={r + 10} fill={GREEN} fillOpacity=".08" stroke={GREEN} strokeOpacity=".22" />}
      {(active || selected) && <circle cx={x} cy={y} r={r + 5} stroke={GREEN} strokeWidth="2.5" fill={PAPER} />}
      <circle className="focus-ring opacity-0" cx={x} cy={y} r={r + 7} fill="none" stroke={GREEN} strokeWidth="2" />
      <circle data-mark={state} cx={x} cy={y} r={r} fill={checked ? INK : PAPER}
        stroke={checked ? (hub ? "hsl(154 57% 54%)" : "hsl(205 28% 67%)") : "hsl(var(--muted-foreground))"}
        strokeWidth={hub ? 2.5 : checked ? 1 : 1.8} strokeDasharray={dash(state)} strokeLinecap="round" />
      {hub && <>
        <Icon x={x - size / 2} y={y - size / 2} size={size} strokeWidth={1.7} color={checked ? "white" : TEXT} />
        <HubName node={node} portrait={portrait} />
      </>}
      {state === "verified" && <Check x={x + (hub ? r * 0.6 : 0) - 5} y={y + (hub ? r * 0.55 : 0) - 5}
        color="white" strokeWidth={3.5} size={10} />}
    </g>
  );
}

type Camera = { zoom: number; x: number; y: number };
const HOME: Camera = { zoom: 1, x: 0, y: 0 };
function clampCamera({ zoom, x, y }: Camera): Camera {
  const z = Math.min(4, Math.max(1, zoom));
  const limit = (1 - 1 / z) / 2;
  const limitPan = (n: number) => Math.min(limit, Math.max(-limit, n));
  return { zoom: z, x: limitPan(x), y: limitPan(y) };
}

export function AuthorityGraphView({ graph, selectedId, onSelect, clientView }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    if (!frame.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setPortrait(entry.contentRect.width < 620);
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(() => layoutAuthorityGraph(graph, portrait), [graph, portrait]);
  const names = useMemo(() => new Map(graph.nodes.map((n) => [n.id, nodeAccessibleName(graph, n)])), [graph]);
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState<string | null>(null);
  const [camera, setCamera] = useState(HOME);
  const drag = useRef<{ x: number; y: number; start: Camera } | null>(null);
  const uid = useId().replace(/:/g, "");
  const { width, height } = layout;
  const { zoom } = camera;
  const vw = width / zoom;
  const vh = height / zoom;
  const vx = width * (0.5 + camera.x) - vw / 2;
  const vy = height * (0.5 + camera.y) - vh / 2;
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!needle) return new Set<string>();
    const named = layout.nodes.filter((n) => n.label.toLowerCase().includes(needle));
    const related = named.length ? named : layout.nodes.filter((n) =>
      [nodeKindLabel(n), GRAPH_STATE_LABELS[n.state], n.url, n.reviewNote]
        .some((v) => v?.toLowerCase().includes(needle)));
    return new Set(related.map((n) => n.id));
  }, [layout, needle]);
  const active = hovered ?? (needle ? null : selectedId);
  const topic = layout.nodes.find((n) => n.id === hovered);
  const highlight = active ? new Set([active]) : matches;
  const adjacent = new Set(highlight);
  const connections = layout.edges.filter((e) => highlight.has(e.source) || highlight.has(e.target));
  for (const e of connections) {
    adjacent.add(e.source);
    adjacent.add(e.target);
  }
  const filtering = Boolean(active || needle);
  const zoomTo = (next: number) => {
    const node = layout.nodes.find((n) => n.id === selectedId);
    const focus = node && zoom === 1 ? { x: node.x / width - 0.5, y: node.y / height - 0.5 } : camera;
    setCamera(clampCamera({ ...focus, zoom: next }));
  };
  function startPan(e: PointerEvent<SVGSVGElement>) {
    if (zoom === 1 || e.button !== 0 || (e.target as Element).closest("[data-node-id]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: camera };
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const { start, x, y } = drag.current;
    const rect = e.currentTarget.getBoundingClientRect();
    setCamera(clampCamera({
      zoom, x: start.x + (x - e.clientX) / (rect.width * zoom), y: start.y + (y - e.clientY) / (rect.height * zoom),
    }));
  }
  function focusNode(id: string | null) {
    setHovered(id);
    if (!id || zoom === 1) return;
    const n = layout.nodes.find((item) => item.id === id);
    if (n && (n.x < vx || n.x > vx + vw || n.y < vy || n.y > vy + vh)) {
      setCamera(clampCamera({ zoom, x: n.x / width - 0.5, y: n.y / height - 0.5 }));
    }
  }

  return (
    <div ref={frame} className="overflow-hidden rounded-xl border bg-card">
      <div className={clientView
        ? "flex flex-wrap items-center justify-between gap-1 border-b px-2 py-1 [&>label]:min-w-[5.25rem] [&>label:has(button)]:min-w-36 [&_button]:grid [&_button]:h-11 [&_button]:w-10 [&_button]:place-items-center [&_input]:min-h-11 [&_input]:text-base"
        : "flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"}>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-muted-foreground">
          <Search size={16} className="shrink-0" aria-hidden="true" />
          <input value={query} aria-label="Search the map" placeholder={clientView ? "Search" : "Find a record"} className="flex-1 min-w-0 bg-transparent py-1 text-sm text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
            onChange={(e) => { setQuery(e.target.value); setCamera(HOME); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (e.key === "Enter" && matches.size) {
                const ids = [...matches];
                onSelect(ids[(ids.indexOf(selectedId ?? "") + 1) % ids.length]);
              }
            }} />
          {needle && <>
            <span role="status" className="text-xs tabular-nums">{matches.size}</span>
            <button type="button" aria-label="Clear map search" onClick={() => setQuery("")}><X size={16} /></button>
          </>}
        </label>
        <div className="flex items-center gap-1 text-xs tabular-nums [&>button]:rounded-md [&>button]:p-2 [&>button:disabled]:opacity-30 [&>button:hover]:bg-muted">
          <button type="button" aria-label="Zoom out" onClick={() => zoomTo(zoom / 1.5)} disabled={zoom === 1}><Minus size={15} /></button>
          <span className="w-10 text-center">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Zoom in" onClick={() => zoomTo(zoom * 1.5)} disabled={zoom === 4}><Plus size={15} /></button>
          <button type="button" aria-label="Fit network" title="Fit network" onClick={() => setCamera(HOME)}><Maximize size={15} /></button>
        </div>
      </div>
      <div className="relative mx-auto max-w-[1280px]">
        <svg role="group" aria-label={`Relationship map: ${graph.nodes.length} records and ${graph.edges.length} links. Each record is a button.`}
          viewBox={`${vx} ${vy} ${vw} ${vh}`} className="block h-auto w-full select-none"
          style={{ cursor: zoom > 1 ? "grab" : undefined, touchAction: zoom > 1 ? "none" : "pan-y" }}
          onPointerDown={startPan} onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }}
          data-testid="authority-map">
          <defs>
            <pattern id={uid + "grid"} width="21" height="21" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r=".95" fill="hsl(var(--muted-foreground))" opacity=".18" />
            </pattern>
          </defs>
          <rect width={width} height={height} fill={`url(#${uid}grid)`} />
          <g aria-hidden="true" fill="none" strokeLinecap="round" pointerEvents="none">
            {layout.edges.map((e) => {
              const lit = highlight.has(e.source) || highlight.has(e.target);
              const hub = e.relation === "has_expert";
              const shared = e.relation === "shared_source";
              return <path key={`${e.source}:${e.target}:${e.relation}`} data-edge={e.state}
                d={e.path} stroke={lit ? GREEN : shared ? "hsl(175 78% 33%)" : "hsl(var(--muted-foreground))"}
                strokeOpacity={lit ? 1 : filtering ? 0.12 : hub ? 0.86 : shared ? 0.55 : solid(e.state) ? 0.46 : 0.55}
                strokeWidth={lit ? 2.9 : hub ? 2.5 : 1.45} strokeDasharray={dash(e.state)} />;
            })}
            {layout.captions.map((c) => (
              <text key={c.kind} x={c.x} y={c.y} textAnchor="middle" fontSize={portrait ? 23 : 16} fontWeight="600"
                stroke={PAPER} strokeWidth="6" fill={TEXT} strokeLinejoin="round" paintOrder="stroke">
                {c.kind === "opportunity" ? "Opportunities" : nodeGroupLabel(c.kind)}
                <tspan dx="7" fill="hsl(var(--muted-foreground))">{c.count}</tspan>
              </text>
            ))}
          </g>
          {layout.nodes.map((n) => <MapNode key={n.id} node={n} portrait={portrait} name={names.get(n.id) ?? n.label}
            selected={n.id === selectedId} active={highlight.has(n.id)} dim={filtering && !adjacent.has(n.id)}
            onSelect={onSelect} onHover={focusNode} />)}
        </svg>
        {topic && <div className="pointer-events-none absolute z-10 w-max max-w-[min(17rem,64%)] rounded-lg bg-foreground px-3 py-2 text-xs text-background shadow-lg"
          style={{
            left: `clamp(0%, ${(topic.x - vx) / vw * 100}%, 100%)`, top: `${(topic.y - vy) / vh * 100}%`,
            transform: `translate(${topic.x - vx < vw * 0.33 ? "0" : topic.x - vx > vw * 0.67 ? "-100%" : "-50%"},${topic.y - vy < vh * 0.22 ? "1.7rem" : "calc(-100% - 1.7rem)"})`,
          }}>
          <div className="font-medium">{topic.label}</div>
          <div className="mt-1 opacity-80">{nodeKindLabel(topic)} · {GRAPH_STATE_LABELS[topic.state]}</div>
        </div>}
      </div>
    </div>
  );
}
