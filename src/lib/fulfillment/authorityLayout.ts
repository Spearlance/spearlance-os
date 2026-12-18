import { NODE_KINDS, type GraphEdge, type GraphNode } from "@/lib/fulfillment/authority";

export interface PlacedNode extends GraphNode {
  role: "root" | "inner" | "outer";
  x: number;
  y: number;
  r: number;
}

export interface PlacedEdge extends GraphEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  path: string;
}

export interface PlacedCaption {
  kind: string;
  count: number;
  x: number;
  y: number;
}

export interface AuthorityLayout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  captions: PlacedCaption[];
}

export interface LayoutInput {
  rootId: string | null;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

type Point = { x: number; y: number };
const round = (n: number) => Math.round(n * 10) / 10;
const byLabel = (a: GraphNode, b: GraphNode) =>
  a.label.localeCompare(b.label, "en", { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id);

/** A deterministic disk of points. Spacing is independent of the number of records. */
function cloud(count: number, phase: number, spacing: number): Point[] {
  const points = Array.from({ length: count }, (_, i) => {
    const theta = phase + i * Math.PI * (3 - Math.sqrt(5));
    const radius = spacing * Math.sqrt(i + 0.35);
    return { x: Math.cos(theta) * radius * 1.17, y: Math.sin(theta) * radius };
  });
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  return points.map(({ x, y }) => ({ x: x - cx, y: y - cy }));
}

/** The two side groups flank the people. Others sit in staggered rows above and below. */
function anchors(count: number, width: number, height: number, pad: number): Point[] {
  if (!count) return [];
  const sides = [{ x: pad, y: height * 0.47 }, { x: width - pad, y: height * 0.53 }];
  if (count <= 2) return sides.slice(0, count);
  const top = Math.ceil((count - 2) / 2);
  const bottom = count - 2 - top;
  const row = (n: number, sign: number) =>
    Array.from({ length: n }, (_, i) => {
      const t = n === 1 ? 0.5 : i / (n - 1);
      return {
        x: width * (0.5 + (t - 0.5) * (n === 2 ? 0.4 : 0.58) + sign * 0.024),
        y: height * (0.5 + sign * (0.292 + 0.045 * Math.sin(Math.PI * t))),
      };
    });
  return [...sides, ...row(top, -1), ...row(bottom, 1)].sort((a, b) => a.x - b.x || a.y - b.y);
}

/**
 * Draw a real edge from one record to another. Nearby links bend toward the
 * same point before fanning out. The bend is geometry, never a synthetic link.
 */
function branch(from: PlacedNode, to: PlacedNode, center: Point): string {
  const dx = center.x - from.x;
  const dy = center.y - from.y;
  const ox = to.x - center.x;
  const oy = to.y - center.y;
  const bend = Math.sign(dx * dy || dx || 1) * (from.role === "root" ? 0.12 : -0.1);
  const x1 = from.x + dx * 0.38 - dy * bend + ox * 0.12;
  const y1 = from.y + dy * 0.38 + dx * bend + oy * 0.12;
  const x2 = from.x + dx * 0.63 + ox * 0.31;
  const y2 = from.y + dy * 0.63 + oy * 0.31;
  return `M${from.x},${from.y} C${round(x1)},${round(y1)} ${round(x2)},${round(y2)} ${to.x},${to.y}`;
}

export function layoutAuthorityGraph(input: LayoutInput, portrait = false): AuthorityLayout {
  const nodes = [...new Map(input.nodes.map((n) => [n.id, n])).values()];
  const root = nodes.find((n) => n.id === input.rootId);
  const experts = nodes.filter((n) => n !== root && n.kind === "entity").sort(byLabel);
  const leaves = nodes.filter((n) => n !== root && n.kind !== "entity");
  const expertIds = new Set(experts.map((n) => n.id));
  const personal = new Set(input.edges.filter((e) => expertIds.has(e.source)).map((e) => e.target));
  const kinds = new Set(leaves.map((n) => n.kind));
  const order = [...new Set([...NODE_KINDS, ...[...kinds].sort()])].filter((k) => kinds.has(k));
  const groups = order.map((kind, index) => {
    const members = leaves.filter((n) => n.kind === kind).sort(byLabel);
    const ratio = members.filter((n) => personal.has(n.id)).length / members.length;
    const points = cloud(members.length, index * 1.73, 21).sort((a, b) => a.x - b.x);
    return { kind, members, ratio, points };
  });

  const maxRadius = Math.max(80, ...groups.map((g) => 22 * Math.sqrt(g.members.length)));
  const pad = Math.ceil(maxRadius * 1.2 + (portrait ? 65 : 36));
  const extraExperts = Math.max(0, Math.ceil((experts.length + Number(!!root)) / 3) - 1);
  const width = Math.max(1100, pad * 7.4, Math.ceil((groups.length - 2) / 2) * pad * 2.5);
  // A large group can face another large group across a corner.
  const secondSize = groups.map((g) => g.members.length).sort((a, b) => b - a)[1] ?? 0;
  const denseHeight = secondSize > 30 ? pad * 6.5 : 0;
  const height = Math.max(675, 4.8 * pad, denseHeight, 518 + 94 * Math.min(2, experts.length)) + extraExperts * (portrait ? 350 : 230);
  const cx = width / 2;
  const cy = height / 2;
  const slots = anchors(groups.length, width, height, pad);
  // Put practice-heavy groups on the business side, and expert-heavy groups near the experts.
  const centers = new Map(
    [...groups].sort((a, b) => a.ratio - b.ratio || b.members.length - a.members.length)
      .map((g, i) => [g.kind, slots[i]] as const),
  );
  const placed: PlacedNode[] = [];
  const captions: PlacedCaption[] = [];
  function add(n: GraphNode, role: PlacedNode["role"], x: number, y: number, r: number) {
    const radius = portrait && role === "outer" ? 12 : r;
    placed.push({ ...n, role, x: round(portrait ? y : x), y: round(portrait ? x : y), r: radius });
  }

  const hubs = root ? [root, ...experts] : experts;
  const rows = Math.ceil(hubs.length / 3);
  hubs.forEach((n, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const cols = Math.min(3, hubs.length - row * 3);
    const dx = (col - (cols - 1) / 2) * (cols === 2 ? 252 : 212);
    const dy = (row - (rows - 1) / 2) * (portrait ? 220 : 124) - 15 - (cols === 2 ? dx * 0.21 : 0);
    add(n, n === root ? "root" : "inner", cx + dx, cy + dy, n === root ? 32 : 25);
  });

  for (const { kind, members, points } of groups) {
    const center = centers.get(kind)!;
    const x = portrait ? center.y : center.x;
    const y = portrait ? center.x : center.y;
    const below = y > (portrait ? cx : cy);
    const offset = Math.max(...points.map((p) => Math.abs(portrait ? p.x : p.y))) + (portrait ? 48 : 39);
    captions.push({ kind, count: members.length, x: round(x), y: round(y + (below ? offset : -offset)) });
    const sorted = [...members].sort((a, b) => Number(personal.has(a.id)) - Number(personal.has(b.id)));
    const positions = new Map(sorted.map((n, i) => [n.id, points[i]]));
    for (const n of members) {
      const p = positions.get(n.id)!;
      add(n, "outer", center.x + p.x, center.y + p.y, 8.5);
    }
  }
  const byId = new Map(placed.map((n) => [n.id, n]));
  const edges = input.edges.flatMap((e): PlacedEdge[] => {
    const from = byId.get(e.source);
    const to = byId.get(e.target);
    if (!from || !to || from === to) return [];
    const center = centers.get(to.kind);
    const bend = center && portrait ? { x: center.y, y: center.x } : center;
    const path = e.relation === "shared_source"
      ? `M${from.x},${from.y} Q${round((from.x + to.x) / 2 + (from.y - to.y) * 0.18)},${round((from.y + to.y) / 2 + (to.x - from.x) * 0.18)} ${to.x},${to.y}`
      : branch(from, to, bend ?? to);
    return [{ ...e, x1: from.x, y1: from.y, x2: to.x, y2: to.y, path }];
  });
  return { width: round(portrait ? height : width), height: round(portrait ? width : height), nodes: placed, edges, captions };
}

export function truncateLabel(label: string, max = 30): string {
  const text = label.trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
