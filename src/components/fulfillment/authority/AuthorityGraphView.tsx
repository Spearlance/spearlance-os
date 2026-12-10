import { useMemo, type KeyboardEvent } from "react";
import {
  GRAPH_STATES,
  GRAPH_STATE_DESCRIPTIONS,
  GRAPH_STATE_LABELS,
  nodeAccessibleName,
  nodeGroupLabel,
  type AuthorityGraph,
  type GraphState,
} from "@/lib/fulfillment/authority";
import { layoutAuthorityGraph, truncateLabel, type PlacedNode } from "@/lib/fulfillment/authorityLayout";

interface Props {
  graph: AuthorityGraph;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/**
 * Line style per state, so the three never depend on colour:
 * verified is a solid line and a filled dot, not verified yet is a dashed
 * line and a hollow dot, proposed is a dotted line and a hollow dotted dot.
 */
const DASH: Record<GraphState, string | undefined> = {
  verified: undefined,
  unverified: "7 5",
  proposed: "1.5 5",
};

const INK = "hsl(var(--foreground))";
const MUTED = "hsl(var(--muted-foreground))";
const PAPER = "hsl(var(--card))";

function StateSample({ state }: { state: GraphState }) {
  return (
    <svg width="44" height="16" viewBox="0 0 44 16" aria-hidden="true" focusable="false" className="shrink-0">
      <line x1="2" y1="8" x2="28" y2="8" stroke={INK} strokeWidth="1.5" strokeDasharray={DASH[state]} strokeLinecap="round" />
      <circle
        cx="35"
        cy="8"
        r="6"
        fill={state === "verified" ? INK : PAPER}
        stroke={INK}
        strokeWidth="1.75"
        strokeDasharray={state === "verified" ? undefined : state === "unverified" ? "4 3" : "1.5 3.5"}
        strokeLinecap="round"
      />
    </svg>
  );
}

/** The key to the map, in words. Also shown above the table view. */
export function AuthorityLegend() {
  return (
    <ul aria-label="Map key" className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
      {GRAPH_STATES.map((state) => (
        <li key={state} className="flex items-center gap-2">
          <StateSample state={state} />
          <span>
            <span className="font-medium">{GRAPH_STATE_LABELS[state]}.</span>{" "}
            <span className="text-muted-foreground">{GRAPH_STATE_DESCRIPTIONS[state]}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function MapNode({
  node,
  name,
  selected,
  onSelect,
}: {
  node: PlacedNode;
  name: string;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(node.id);
    }
  };
  const proposed = node.state === "proposed";
  const central = node.role !== "outer";
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={name}
      aria-pressed={selected}
      data-state={node.state}
      data-node-id={node.id}
      onClick={() => onSelect(node.id)}
      onKeyDown={onKeyDown}
      className="cursor-pointer outline-none [&:focus-visible>.focus-ring]:opacity-100"
    >
      <title>{name}</title>
      {/* A generous invisible target so small dots are easy to hit. */}
      <circle cx={node.x} cy={node.y} r={node.r + 10} fill="transparent" />
      <circle
        className="focus-ring opacity-0"
        cx={node.x}
        cy={node.y}
        r={node.r + 6}
        fill="none"
        stroke="hsl(var(--ring))"
        strokeWidth="3"
      />
      {selected && (
        <circle cx={node.x} cy={node.y} r={node.r + 5} fill="none" stroke="hsl(var(--primary))" strokeWidth="2.5" />
      )}
      <circle
        cx={node.x}
        cy={node.y}
        r={node.r}
        fill={node.state === "verified" ? (node.role === "root" ? "hsl(var(--primary))" : INK) : PAPER}
        stroke={node.state === "verified" && node.role === "root" ? "hsl(var(--primary))" : INK}
        strokeWidth={central ? 2.5 : 2}
        strokeDasharray={node.state === "verified" ? undefined : node.state === "unverified" ? "4 3" : "1.5 3.5"}
        strokeLinecap="round"
      />
      <text
        x={node.labelX}
        y={node.labelY}
        textAnchor={node.labelAnchor}
        fontSize={central ? 15 : 14}
        fontWeight={central ? 600 : 400}
        fontStyle={proposed ? "italic" : undefined}
        fill={proposed ? MUTED : INK}
        stroke={PAPER}
        strokeWidth="5"
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        {truncateLabel(node.label, central ? 26 : 30)}
      </text>
    </g>
  );
}

/**
 * The relationship map as one inline drawing. The layout is worked out by a
 * pure function, so the same records always give the same picture. Every
 * record on it is a button that can be reached with Tab and opened with Enter
 * or Space; the same records are in the table view.
 */
export function AuthorityGraphView({ graph, selectedId, onSelect }: Props) {
  const layout = useMemo(
    () => layoutAuthorityGraph({ rootId: graph.rootId, nodes: graph.nodes, edges: graph.edges }),
    [graph],
  );
  const names = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, nodeAccessibleName(graph, node)])),
    [graph],
  );

  return (
    <svg
      role="group"
      aria-label={`Relationship map: ${graph.nodes.length} records and ${graph.edges.length} links. Each record is a button.`}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className="mx-auto block h-auto w-full max-w-[1100px]"
      data-testid="authority-map"
    >
      <g aria-hidden="true">
        <circle
          cx={layout.centerX}
          cy={layout.centerY}
          r={layout.innerRadius}
          fill="none"
          stroke="hsl(var(--border))"
          strokeWidth="1"
        />
        <circle
          cx={layout.centerX}
          cy={layout.centerY}
          r={layout.outerRadius}
          fill="none"
          stroke="hsl(var(--border))"
          strokeWidth="1"
        />
        {layout.edges.map((edge) => (
          <line
            key={`${edge.source}>${edge.target}:${edge.relation}`}
            x1={edge.x1}
            y1={edge.y1}
            x2={edge.x2}
            y2={edge.y2}
            stroke={MUTED}
            strokeOpacity={edge.state === "verified" ? 0.75 : 0.9}
            strokeWidth={edge.state === "verified" ? 1.25 : 1.5}
            strokeDasharray={DASH[edge.state]}
            strokeLinecap="round"
          />
        ))}
        {layout.captions.map((caption) => (
          <text
            key={caption.kind}
            x={caption.x}
            y={caption.y}
            textAnchor={caption.anchor}
            fontSize="12"
            fontWeight="700"
            letterSpacing="0.04em"
            fill={MUTED}
            stroke={PAPER}
            strokeWidth="5"
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {nodeGroupLabel(caption.kind).toUpperCase()}
          </text>
        ))}
      </g>
      {layout.nodes.map((node) => (
        <MapNode
          key={node.id}
          node={node}
          name={names.get(node.id) ?? node.label}
          selected={node.id === selectedId}
          onSelect={onSelect}
        />
      ))}
    </svg>
  );
}
