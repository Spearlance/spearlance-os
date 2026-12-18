import { describe, it, expect } from "vitest";
import {
  EMPTY_GRAPH,
  applyAuthorityReviews,
  type AuthorityMapRaw,
  type EntityRow,
  type BacklinkRow,
  type ProfileRow,
  type CredentialRow,
  GRAPH_STATE_LABELS,
  formatMonth,
  isClearedToPublish,
  mapsClaimedLabel,
  nodeAccessibleName,
  nodeConnections,
  nodeKindLabel,
  nodeSubtypeLabel,
  parseAuthorityGraph,
  publicationPermissionLabel,
  ratingLabel,
} from "../authority";

const RAW = {
  root_id: "b1",
  nodes: [
    { id: "b1", kind: "entity", subtype: "business", label: "Demo Co", url: null, state: "verified" },
    { id: "e1", kind: "entity", subtype: "expert", label: "Alex Example", url: null, state: "unverified" },
    { id: "p1", kind: "profile", subtype: "social", label: "Facebook", url: "https://social.invalid/demo", state: "verified" },
    { id: "o1", kind: "opportunity", subtype: "membership", label: "Rejoin the association", url: null, state: "proposed" },
    { id: "x1", kind: "citation", subtype: "claimed", label: "Yelp", url: null, state: "something_new" },
    { kind: "profile", label: "No id" },
    "not a node",
  ],
  edges: [
    { source: "b1", target: "e1", relation: "has_expert", state: "verified" },
    { source: "b1", target: "p1", relation: "has_profile", state: "verified" },
    { source: "e1", target: "o1", relation: "could_earn", state: "proposed" },
    { source: "b1", target: "missing", relation: "holds", state: "verified" },
  ],
  totals: { backlinks: 3, referring_domains: 3, reviews: 4, average_rating: 4, competitor_listings: 1 },
};

describe("parseAuthorityGraph", () => {
  const graph = parseAuthorityGraph(RAW);

  it("keeps well-formed nodes and drops the rest", () => {
    expect(graph.nodes.map((n) => n.id)).toEqual(["b1", "e1", "p1", "o1", "x1"]);
    expect(graph.rootId).toBe("b1");
  });

  it("drops links to records that are not there", () => {
    expect(graph.edges).toHaveLength(3);
  });

  it("treats a state it does not know as not verified, never as verified", () => {
    expect(graph.nodes.find((n) => n.id === "x1")?.state).toBe("unverified");
  });

  it("reads the totals, with no rating as nothing rather than zero", () => {
    expect(graph.totals).toEqual({ backlinks: 3, referringDomains: 3, reviews: 4, averageRating: 4, competitorListings: 1 });
    expect(parseAuthorityGraph({ ...RAW, totals: { average_rating: null } }).totals.averageRating).toBeNull();
    expect(parseAuthorityGraph({ ...RAW, totals: {} }).totals.averageRating).toBeNull();
  });

  it("returns an empty graph for anything that is not a graph", () => {
    expect(parseAuthorityGraph(null)).toEqual(EMPTY_GRAPH);
    expect(parseAuthorityGraph("nope")).toEqual(EMPTY_GRAPH);
    expect(parseAuthorityGraph({ root_id: "gone", nodes: [] }).rootId).toBeNull();
  });

  it("lists what a record is linked to, in both directions", () => {
    expect(nodeConnections(graph, "e1").map((c) => [c.direction, c.node.id, c.relation])).toEqual([
      ["in", "b1", "has_expert"],
      ["out", "o1", "could_earn"],
    ]);
  });

  it("says kind, status and parent in the name a screen reader hears", () => {
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    expect(nodeAccessibleName(graph, byId.get("p1")!)).toBe("Facebook. Profile. Verified. Linked to Demo Co.");
    expect(nodeAccessibleName(graph, byId.get("o1")!)).toBe(
      "Rejoin the association. Opportunity. Proposed. Linked to Alex Example.",
    );
    expect(nodeAccessibleName(graph, byId.get("b1")!)).toBe("Demo Co. Business. Verified.");
    expect(nodeAccessibleName(graph, byId.get("e1")!)).toBe("Alex Example. Expert. Needs review. Linked to Demo Co.");
  });
});

describe("authority labels", () => {
  it("distinguishes team checks, AI checks, unresolved records and proposals", () => {
    expect(GRAPH_STATE_LABELS).toEqual({
      verified: "Verified",
      ai_verified: "AI verified",
      unverified: "Needs review",
      proposed: "Proposed",
    });
  });

  it("clears a project for publishing only when permission was granted", () => {
    expect(isClearedToPublish("granted")).toBe(true);
    for (const value of ["unknown", "requested", "denied", null, undefined, "anything"]) {
      expect(isClearedToPublish(value)).toBe(false);
      expect(publicationPermissionLabel(value)).toMatch(/^Not cleared/);
    }
    expect(publicationPermissionLabel("granted")).toBe("Cleared to publish");
    expect(publicationPermissionLabel("unknown")).toBe("Not cleared: permission not confirmed");
  });

  it("words a project node by its publishing permission", () => {
    expect(nodeSubtypeLabel({ kind: "project", subtype: "unknown" })).toBe("Not cleared: permission not confirmed");
    expect(nodeSubtypeLabel({ kind: "profile", subtype: "review_site" })).toBe("Review site");
    expect(nodeSubtypeLabel({ kind: "entity", subtype: "expert" })).toBeNull();
    expect(nodeKindLabel({ kind: "entity", subtype: "expert" })).toBe("Expert");
    expect(nodeKindLabel({ kind: "maps_listing", subtype: null })).toBe("Maps listing");
  });

  it("never assumes a listing is claimed or unclaimed", () => {
    expect(mapsClaimedLabel(null)).toBe("Not checked");
    expect(mapsClaimedLabel(undefined)).toBe("Not checked");
    expect(mapsClaimedLabel(true)).toBe("Claimed");
    expect(mapsClaimedLabel(false)).toBe("Not claimed");
  });

  it("shows a dash for no rating", () => {
    expect(ratingLabel(null)).toBe("–");
    expect(ratingLabel(4)).toBe("4");
    expect(ratingLabel(4.666)).toBe("4.67");
  });

  it("names a reporting month", () => {
    expect(formatMonth("2026-12-01")).toBe("December 2026");
    expect(formatMonth(null)).toBe("Not recorded");
  });
});

describe("applyAuthorityReviews", () => {
  const source = "https://example.org/team";
  const at = "2026-12-18T16:19:22.800813+00:00";
  const row = {
    id: "e1",
    source_url: source,
    updated_at: at,
    verified_by: null,
    verification_status: "provider_reported",
    data_source: "AI source check | Example",
  };
  const review = { evidenceUrl: source, reviewNote: "Matched the founder.", reviewedAt: at };
  const data: AuthorityMapRaw = {
    graph: parseAuthorityGraph(RAW),
    entities: [row as EntityRow],
    profiles: [], memberships: [], credentials: [], citations: [], mapsListings: [], mediaFeatures: [],
    projects: [], reviews: [], baselines: [], opportunities: [],
    backlinks: [{ ...row, id: "l1" } as BacklinkRow],
  };

  it("marks matching nodes, incoming edges and table records without changing team verification", () => {
    const result = applyAuthorityReviews(data, { "entity:e1": review, "backlink:l1": review });
    const expert = result.graph.nodes.find((n) => n.id === "e1")!;
    expect(expert).toMatchObject({ state: "ai_verified", ...review });
    expect(nodeAccessibleName(result.graph, expert)).toContain("AI verified.");
    expect(result.graph.edges.find((e) => e.target === "e1")?.state).toBe("ai_verified");
    expect(result.graph.nodes.find((n) => n.id === "b1")?.state).toBe("verified");
    expect(result.graph.nodes.find((n) => n.id === "o1")?.state).toBe("proposed");
    expect(result.graph.edges.find((e) => e.target === "o1")?.state).toBe("proposed");
    expect(result.entities[0]).toMatchObject({ ...row, aiReview: review });
    expect(result.backlinks[0].aiReview).toEqual(review);
    expect(data.entities[0].aiReview).toBeUndefined();
  });

  it("requires a current, same-kind source check even if the source label says AI", () => {
    for (const receipts of [
      null, {}, { "profile:e1": review }, { "entity:e1": { ...review, reviewedAt: at.replace("813", "814") } },
      { "entity:e1": { ...review, evidenceUrl: "https://example.org/other" } },
      { "entity:e1": { ...review, reviewNote: "" } },
    ]) {
      const result = applyAuthorityReviews(data, receipts);
      expect(result.graph.nodes.find((n) => n.id === "e1")?.state).toBe("unverified");
      expect(result.graph.edges.find((e) => e.target === "e1")?.state).toBe("unverified");
      expect(result.entities[0].aiReview).toBeUndefined();
    }
  });

  it("links only exact shared evidence across record types and keeps the original parent", () => {
    const graph = parseAuthorityGraph({
      root_id: "b1",
      nodes: [
        { id: "b1", label: "Practice", kind: "entity" },
        { id: "p1", label: "Registration", kind: "profile" },
        { id: "c1", label: "Credential", kind: "credential" },
      ],
      edges: [{ source: "b1", target: "c1", relation: "holds" }],
    });
    const profiles = [{ ...row, id: "p1" } as ProfileRow];
    const credentials = [{ ...row, id: "c1" } as CredentialRow];
    const input = { ...data, graph, profiles, credentials };
    const result = applyAuthorityReviews(input, { "profile:p1": review, "credential:c1": review });
    expect(result.graph.edges.map((e) => e.relation)).toEqual(["holds", "shared_source"]);
    expect(nodeAccessibleName(result.graph, result.graph.nodes[2])).toContain("Linked to Practice");
    expect(applyAuthorityReviews(input, { "profile:p1": review }).graph.edges).toHaveLength(1);
    const other = source + "?page=2";
    expect(applyAuthorityReviews({ ...input, credentials: [{ ...credentials[0], source_url: other }] }, {
      "profile:p1": review, "credential:c1": { ...review, evidenceUrl: other },
    }).graph.edges).toHaveLength(1);
  });

  it("never promotes human, unresolved or stale records based on a previous AI review", () => {
    for (const changes of [{ verification_status: "verified" }, { verification_status: "needs_review" },
      { verification_status: "stale" }, { verified_by: "staff" }]) {
      const entities = [{ ...data.entities[0], ...changes }];
      const result = applyAuthorityReviews({ ...data, entities }, { "entity:e1": review });
      expect(result.entities[0].aiReview).toBeUndefined();
    }
  });
});
