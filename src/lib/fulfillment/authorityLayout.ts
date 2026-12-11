import { NODE_KINDS, type GraphEdge, type GraphNode } from "@/lib/fulfillment/authority";

/**
 * Where everything sits on the Business Authority Map. Pure geometry: the
 * same nodes and links always give the same picture. There is no simulation
 * and nothing random.
 *
 * The business is in the centre, experts are on an inner ring, and every
 * other record sits on the outer ring, grouped by kind and ordered by name.
 * The outer ring is used on its left and right sides only, with rows evenly
 * spaced top to bottom, so every name can be written level and none overlap.
 */

export type NodeRole = "root" | "inner" | "outer";
export type LabelAnchor = "start" | "middle" | "end";

export interface PlacedNode extends GraphNode {
  role: NodeRole;
  x: number;
  y: number;
  /** Radius of the drawn circle. */
  r: number;
  labelX: number;
  labelY: number;
  labelAnchor: LabelAnchor;
}

export interface PlacedEdge extends GraphEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** The heading of one group on the outer ring. */
export interface PlacedCaption {
  kind: string;
  count: number;
  x: number;
  y: number;
  anchor: LabelAnchor;
}

export interface AuthorityLayout {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  innerRadius: number;
  outerRadius: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  captions: PlacedCaption[];
}

export interface LayoutInput {
  rootId: string | null;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** Smallest outer ring, in drawing units. */
const MIN_OUTER_RADIUS = 250;
/** Smallest distance between two rows on one side of the outer ring. */
const ROW_GAP = 30;
/** The outer ring is used within this angle above and below level, on each side. */
const SIDE_ANGLE = (62 * Math.PI) / 180;
/** Room kept beside the ring for names. */
const LABEL_SPACE = 250;
const MARGIN_Y = 56;
const ROOT_R = 18;
const INNER_R = 13;
const OUTER_R = 8;
const LABEL_OFFSET = 14;
const INNER_RATIO = 0.46;
/** Smallest distance between two experts on the inner ring. */
const INNER_GAP = 96;

const round = (value: number) => Math.round(value * 100) / 100;

const byLabel = (a: GraphNode, b: GraphNode) =>
  a.label.localeCompare(b.label, "en", { numeric: true, sensitivity: "base" }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Known kinds in their fixed order, then any other kind alphabetically. */
function kindOrder(kinds: string[]): string[] {
  const known = (NODE_KINDS as readonly string[]).filter((k) => kinds.includes(k));
  const others = kinds.filter((k) => !(NODE_KINDS as readonly string[]).includes(k)).sort();
  return [...known, ...others];
}

interface Sector {
  kind: string;
  nodes: GraphNode[];
}

/** Splits the groups into a right and a left side with as even a number of rows as possible, keeping their order. */
function splitSides(sectors: Sector[]): [Sector[], Sector[]] {
  const rows = sectors.map((s) => s.nodes.length + 1);
  const total = rows.reduce((sum, n) => sum + n, 0);
  let best = sectors.length;
  let bestDiff = Infinity;
  let running = 0;
  for (let i = 0; i <= sectors.length; i += 1) {
    const diff = Math.abs(total - 2 * running);
    if (diff < bestDiff) {
      best = i;
      bestDiff = diff;
    }
    running += rows[i] ?? 0;
  }
  return [sectors.slice(0, best), sectors.slice(best)];
}

const sideRows = (side: Sector[]) => side.reduce((sum, s) => sum + s.nodes.length + 1, 0);

export function layoutAuthorityGraph(input: LayoutInput): AuthorityLayout {
  const seen = new Set<string>();
  const nodes = input.nodes.filter((n) => (seen.has(n.id) ? false : (seen.add(n.id), true)));
  const root = input.rootId ? (nodes.find((n) => n.id === input.rootId) ?? null) : null;
  const inner = nodes.filter((n) => n.kind === "entity" && n.id !== root?.id).sort(byLabel);
  const outer = nodes.filter((n) => n.kind !== "entity");

  const sectors: Sector[] = kindOrder([...new Set(outer.map((n) => n.kind))]).map((kind) => ({
    kind,
    nodes: outer.filter((n) => n.kind === kind).sort(byLabel),
  }));
  const [right, left] = splitSides(sectors);
  const maxRows = Math.max(sideRows(right), sideRows(left), 1);

  const sin = Math.sin(SIDE_ANGLE);
  const outerRadius = Math.max(
    MIN_OUTER_RADIUS,
    (ROW_GAP * (maxRows - 1)) / (2 * sin),
    (INNER_GAP * inner.length) / (2 * Math.PI * INNER_RATIO),
  );
  const innerRadius = outerRadius * INNER_RATIO;
  const halfHeight = outerRadius * sin;
  const width = round(2 * (outerRadius + LABEL_SPACE));
  const height = round(2 * (halfHeight + MARGIN_Y));
  const centerX = width / 2;
  const centerY = height / 2;

  const placed: PlacedNode[] = [];
  const captions: PlacedCaption[] = [];

  if (root) {
    placed.push({
      ...root,
      role: "root",
      x: round(centerX),
      y: round(centerY),
      r: ROOT_R,
      labelX: round(centerX),
      labelY: round(centerY + ROOT_R + 18),
      labelAnchor: "middle",
    });
  }

  inner.forEach((node, index) => {
    // Start at the top and go clockwise. The top and bottom of the map are free of outer records.
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / inner.length;
    const x = centerX + innerRadius * Math.cos(angle);
    const y = centerY + innerRadius * Math.sin(angle);
    const above = Math.sin(angle) < -0.01;
    placed.push({
      ...node,
      role: "inner",
      x: round(x),
      y: round(y),
      r: INNER_R,
      labelX: round(x),
      labelY: round(above ? y - INNER_R - 8 : y + INNER_R + 17),
      labelAnchor: "middle",
    });
  });

  const placeSide = (side: Sector[], direction: 1 | -1) => {
    const rows = sideRows(side);
    if (rows === 0) return;
    const step = rows > 1 ? (2 * halfHeight) / (rows - 1) : 0;
    let row = 0;
    const position = () => {
      const dy = rows > 1 ? -halfHeight + row * step : 0;
      const dx = Math.sqrt(Math.max(outerRadius * outerRadius - dy * dy, 0));
      row += 1;
      return { x: centerX + direction * dx, y: centerY + dy };
    };
    const anchor: LabelAnchor = direction === 1 ? "start" : "end";
    for (const sector of side) {
      const heading = position();
      captions.push({
        kind: sector.kind,
        count: sector.nodes.length,
        x: round(heading.x + direction * LABEL_OFFSET),
        y: round(heading.y + 4),
        anchor,
      });
      for (const node of sector.nodes) {
        const at = position();
        placed.push({
          ...node,
          role: "outer",
          x: round(at.x),
          y: round(at.y),
          r: OUTER_R,
          labelX: round(at.x + direction * LABEL_OFFSET),
          labelY: round(at.y + 4),
          labelAnchor: anchor,
        });
      }
    }
  };
  placeSide(right, 1);
  placeSide(left, -1);

  const byId = new Map(placed.map((n) => [n.id, n]));
  const edges: PlacedEdge[] = input.edges.flatMap((edge) => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target || source === target) return [];
    return [{ ...edge, x1: source.x, y1: source.y, x2: target.x, y2: target.y }];
  });

  return {
    width,
    height,
    centerX: round(centerX),
    centerY: round(centerY),
    innerRadius: round(innerRadius),
    outerRadius: round(outerRadius),
    nodes: placed,
    edges,
    captions,
  };
}

/** Shortens a long name for the map. The full name stays in the accessible name, the detail panel and the table. */
export function truncateLabel(label: string, max = 30): string {
  const text = label.trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
