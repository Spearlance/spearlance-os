import { describe, it, expect } from "vitest";
import type { GraphEdge, GraphNode, GraphState } from "../authority";
import { layoutAuthorityGraph, truncateLabel, type LayoutInput } from "../authorityLayout";

const node = (id: string, kind: string, label: string, state: GraphState = "verified", subtype: string | null = null): GraphNode => ({
  id,
  kind,
  subtype,
  label,
  url: null,
  state,
});
const edge = (source: string, target: string, relation: string, state: GraphState = "verified"): GraphEdge => ({
  source,
  target,
  relation,
  state,
});

/** The same shape as the demo client: 1 business, 2 experts and 20 records in 8 kinds. */
function seedGraph(): LayoutInput {
  const nodes: GraphNode[] = [
    node("b", "entity", "Demo Construction Co", "verified", "business"),
    node("e1", "entity", "Alex Example", "verified", "expert"),
    node("e2", "entity", "Sam Sample", "unverified", "expert"),
    node("pr1", "profile", "Facebook"),
    node("pr2", "profile", "Better Business Bureau"),
    node("pr3", "profile", "Houzz", "unverified"),
    node("pr4", "profile", "LinkedIn"),
    node("m1", "membership", "Greater Concord Chamber (synthetic)"),
    node("m2", "membership", "NH Home Builders Association (synthetic)", "unverified"),
    node("c1", "credential", "Certified Roofing Installer (synthetic)"),
    node("c2", "credential", "Lead-Safe Renovator (synthetic)", "unverified"),
    node("c3", "credential", "Best of Concord 2025 (synthetic)", "unverified"),
    node("ci1", "citation", "Yelp (synthetic)"),
    node("ci2", "citation", "Angi (synthetic)", "unverified"),
    node("ci3", "citation", "Yellow Pages (synthetic)", "unverified"),
    node("ml1", "maps_listing", "Demo Construction Co"),
    node("mf1", "media_feature", "Example Gazette (synthetic)"),
    node("mf2", "media_feature", "NH Home Blog (synthetic)", "unverified"),
    node("p1", "project", "Full roof replacement, colonial home"),
    node("p2", "project", "Kitchen remodel with island", "unverified"),
    node("o1", "opportunity", "Rejoin the NH Home Builders Association", "proposed"),
    node("o2", "opportunity", "Pitch winter roof safety piece", "proposed"),
    node("o3", "opportunity", "Claim the Angi listing and fix the phone number", "proposed"),
  ];
  const edges: GraphEdge[] = [
    edge("b", "e1", "has_expert"),
    edge("b", "e2", "has_expert"),
    ...nodes.filter((n) => n.kind !== "entity").map((n) => edge(n.id === "pr4" || n.id === "o2" ? "e1" : "b", n.id, "linked", n.state)),
  ];
  return { rootId: "b", nodes, edges };
}

const shuffled = <T,>(items: T[]): T[] => [...items].reverse();

describe("layoutAuthorityGraph", () => {
  it("gives the same picture for the same records, every time", () => {
    expect(layoutAuthorityGraph(seedGraph())).toEqual(layoutAuthorityGraph(seedGraph()));
  });

  it("does not depend on the order the records arrive in", () => {
    const graph = seedGraph();
    const a = layoutAuthorityGraph(graph);
    const b = layoutAuthorityGraph({ ...graph, nodes: shuffled(graph.nodes), edges: shuffled(graph.edges) });
    const positions = (layout: typeof a) => Object.fromEntries(layout.nodes.map((n) => [n.id, [n.x, n.y]]));
    expect(positions(b)).toEqual(positions(a));
    expect(b.captions).toEqual(a.captions);
    expect([b.width, b.height]).toEqual([a.width, a.height]);
  });

  it("puts the business in the centre, experts on the inner ring and the rest on the outer ring", () => {
    const layout = layoutAuthorityGraph(seedGraph());
    const byId = new Map(layout.nodes.map((n) => [n.id, n]));
    const distance = (id: string) => Math.hypot(byId.get(id)!.x - layout.centerX, byId.get(id)!.y - layout.centerY);

    expect(byId.get("b")?.role).toBe("root");
    expect(distance("b")).toBeCloseTo(0, 1);
    for (const id of ["e1", "e2"]) {
      expect(byId.get(id)?.role).toBe("inner");
      expect(distance(id)).toBeCloseTo(layout.innerRadius, 0);
    }
    for (const n of layout.nodes.filter((n) => n.role === "outer")) {
      expect(distance(n.id)).toBeCloseTo(layout.outerRadius, 0);
    }
    expect(layout.nodes).toHaveLength(23);
  });

  it("places every record: no two share a spot or sit on top of each other", () => {
    const layout = layoutAuthorityGraph(seedGraph());
    for (let i = 0; i < layout.nodes.length; i += 1) {
      for (let j = i + 1; j < layout.nodes.length; j += 1) {
        const a = layout.nodes[i];
        const b = layout.nodes[j];
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        expect(gap, `${a.label} and ${b.label}`).toBeGreaterThan(a.r + b.r + 4);
      }
    }
  });

  it("keeps the names on each side of the outer ring on separate lines", () => {
    const layout = layoutAuthorityGraph(seedGraph());
    for (const anchor of ["start", "end"] as const) {
      const rows = [
        ...layout.nodes.filter((n) => n.role === "outer" && n.labelAnchor === anchor).map((n) => n.labelY),
        ...layout.captions.filter((c) => c.anchor === anchor).map((c) => c.y),
      ].sort((a, b) => a - b);
      expect(rows.length).toBeGreaterThan(0);
      for (let i = 1; i < rows.length; i += 1) expect(rows[i] - rows[i - 1]).toBeGreaterThanOrEqual(18);
    }
  });

  it("groups the outer ring by kind in a fixed order, each group ordered by name", () => {
    const layout = layoutAuthorityGraph(seedGraph());
    expect(layout.captions.map((c) => c.kind)).toEqual([
      "profile",
      "membership",
      "credential",
      "citation",
      "maps_listing",
      "media_feature",
      "project",
      "opportunity",
    ]);
    expect(layout.captions.find((c) => c.kind === "profile")?.count).toBe(4);
    const profiles = layout.nodes.filter((n) => n.kind === "profile");
    expect(profiles.map((n) => n.label)).toEqual(["Better Business Bureau", "Facebook", "Houzz", "LinkedIn"]);
    const ys = profiles.map((n) => n.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  it("keeps everything inside the drawing", () => {
    const layout = layoutAuthorityGraph(seedGraph());
    for (const n of layout.nodes) {
      expect(n.x).toBeGreaterThan(0);
      expect(n.x).toBeLessThan(layout.width);
      expect(n.y - n.r).toBeGreaterThan(0);
      expect(n.y + n.r).toBeLessThan(layout.height);
    }
  });

  it("draws one line per link and skips links to records that are not there", () => {
    const graph = seedGraph();
    const layout = layoutAuthorityGraph({ ...graph, edges: [...graph.edges, edge("b", "ghost", "holds")] });
    expect(layout.edges).toHaveLength(graph.edges.length);
    const toLinkedIn = layout.edges.find((e) => e.target === "pr4")!;
    const expert = layout.nodes.find((n) => n.id === "e1")!;
    expect([toLinkedIn.x1, toLinkedIn.y1]).toEqual([expert.x, expert.y]);
  });

  it("handles an empty graph", () => {
    const layout = layoutAuthorityGraph({ rootId: null, nodes: [], edges: [] });
    expect(layout.nodes).toEqual([]);
    expect(layout.edges).toEqual([]);
    expect(layout.captions).toEqual([]);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it("handles a graph with no business in the centre", () => {
    const graph = seedGraph();
    const nodes = graph.nodes.filter((n) => n.id !== "b");
    const layout = layoutAuthorityGraph({ rootId: null, nodes, edges: graph.edges });
    expect(layout.nodes.some((n) => n.role === "root")).toBe(false);
    expect(layout.nodes).toHaveLength(22);
    expect(layout.edges.every((e) => e.source !== "b")).toBe(true);
    expect(layout.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
  });

  it("ignores a centre id that names no record, and a record listed twice", () => {
    const layout = layoutAuthorityGraph({
      rootId: "gone",
      nodes: [node("pr1", "profile", "Facebook"), node("pr1", "profile", "Facebook")],
      edges: [],
    });
    expect(layout.nodes).toHaveLength(1);
    expect(layout.nodes[0].role).toBe("outer");
  });

  it("grows the ring instead of crowding when there are many records", () => {
    const many = Array.from({ length: 120 }, (_, i) => node(`n${i}`, "citation", `Directory ${i}`));
    const layout = layoutAuthorityGraph({ rootId: null, nodes: many, edges: [] });
    const small = layoutAuthorityGraph(seedGraph());
    expect(layout.outerRadius).toBeGreaterThan(small.outerRadius);
    const ys = layout.nodes.filter((n) => n.labelAnchor === "start").map((n) => n.y).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i += 1) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(18);
  });

  it("keeps many experts apart on the inner ring", () => {
    const experts = Array.from({ length: 12 }, (_, i) => node(`e${i}`, "entity", `Expert ${i}`, "verified", "expert"));
    const layout = layoutAuthorityGraph({ rootId: "b", nodes: [node("b", "entity", "Biz", "verified", "business"), ...experts], edges: [] });
    const inner = layout.nodes.filter((n) => n.role === "inner");
    for (let i = 0; i < inner.length; i += 1) {
      for (let j = i + 1; j < inner.length; j += 1) {
        expect(Math.hypot(inner[i].x - inner[j].x, inner[i].y - inner[j].y)).toBeGreaterThan(60);
      }
    }
  });
});

describe("truncateLabel", () => {
  it("leaves a short name alone and shortens a long one", () => {
    expect(truncateLabel("Yelp")).toBe("Yelp");
    expect(truncateLabel("NH Home Builders Association (synthetic)", 20)).toBe("NH Home Builders As…");
    expect(truncateLabel("NH Home Builders Association (synthetic)", 20)).toHaveLength(20);
  });
});
