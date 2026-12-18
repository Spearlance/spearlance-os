import type { Tables } from "@/integrations/supabase/types";
import { humanize, labelFrom } from "@/lib/fulfillment/records";

/**
 * Plain-language labels and pure rules for the Business Authority Map.
 * Nothing here reads or writes data.
 */

/** Read-only UI metadata. It never replaces a stored verification status. */
type Reviewed = { aiReview?: AuthorityReview };

export type EntityRow = Tables<"authority_entities"> & Reviewed;
export type ProfileRow = Tables<"authority_entity_profiles"> & Reviewed;
export type MembershipRow = Tables<"authority_memberships"> & Reviewed;
export type CredentialRow = Tables<"authority_credentials"> & Reviewed;
export type CitationRow = Tables<"business_citations"> & Reviewed;
export type MapsListingRow = Tables<"maps_listings"> & Reviewed;
export type MediaFeatureRow = Tables<"media_features"> & Reviewed;
export type ProjectRow = Tables<"authority_projects">;
export type ReviewRow = Tables<"authority_reviews">;
export type BacklinkRow = Tables<"backlinks"> & Reviewed;
export type BaselineRow = Tables<"authority_baselines">;
export type OpportunityRow = Tables<"authority_opportunities">;

export const GRAPH_STATES = ["verified", "ai_verified", "unverified", "proposed"] as const;
export type GraphState = (typeof GRAPH_STATES)[number];

export interface AuthorityReview {
  evidenceUrl: string;
  reviewedAt: string;
  reviewNote: string;
}

export interface GraphNode extends Partial<AuthorityReview> {
  id: string;
  kind: string;
  subtype: string | null;
  label: string;
  url: string | null;
  state: GraphState;
}

export interface GraphEdge {
  source: string;
  target: string;
  relation: string;
  state: GraphState;
}

export interface GraphTotals {
  backlinks: number;
  referringDomains: number;
  reviews: number;
  /** Null when no review has a rating. */
  averageRating: number | null;
  competitorListings: number;
}

export interface AuthorityGraph {
  rootId: string | null;
  nodes: GraphNode[];
  edges: GraphEdge[];
  totals: GraphTotals;
}

export interface AuthorityMapRaw {
  reviewsUnavailable?: boolean;
  graph: AuthorityGraph;
  entities: EntityRow[];
  profiles: ProfileRow[];
  memberships: MembershipRow[];
  credentials: CredentialRow[];
  citations: CitationRow[];
  mapsListings: MapsListingRow[];
  mediaFeatures: MediaFeatureRow[];
  projects: ProjectRow[];
  reviews: ReviewRow[];
  backlinks: BacklinkRow[];
  baselines: BaselineRow[];
  opportunities: OpportunityRow[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const count = (value: unknown): number => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};
/** Anything that is not plainly verified or proposed is treated as not verified. */
const state = (value: unknown): GraphState => (value === "verified" || value === "proposed" ? value : "unverified");

export const EMPTY_GRAPH: AuthorityGraph = {
  rootId: null,
  nodes: [],
  edges: [],
  totals: { backlinks: 0, referringDomains: 0, reviews: 0, averageRating: null, competitorListings: 0 },
};

/** Reads the graph the database returns. Anything malformed is dropped rather than guessed at. */
export function parseAuthorityGraph(value: unknown): AuthorityGraph {
  if (!isRecord(value)) return EMPTY_GRAPH;
  const nodes: GraphNode[] = (Array.isArray(value.nodes) ? value.nodes : []).flatMap((n) => {
    if (!isRecord(n)) return [];
    const id = text(n.id);
    const kind = text(n.kind);
    if (!id || !kind) return [];
    return [{ id, kind, subtype: text(n.subtype), label: text(n.label) ?? "Unnamed", url: text(n.url), state: state(n.state) }];
  });
  const ids = new Set(nodes.map((n) => n.id));
  const edges: GraphEdge[] = (Array.isArray(value.edges) ? value.edges : []).flatMap((e) => {
    if (!isRecord(e)) return [];
    const source = text(e.source);
    const target = text(e.target);
    if (!source || !target || !ids.has(source) || !ids.has(target)) return [];
    return [{ source, target, relation: text(e.relation) ?? "related_to", state: state(e.state) }];
  });
  const totals = isRecord(value.totals) ? value.totals : {};
  const rating = totals.average_rating;
  const averageRating =
    rating === null || rating === undefined || rating === "" || !Number.isFinite(Number(rating)) ? null : Number(rating);
  const rootId = text(value.root_id);
  return {
    rootId: rootId && ids.has(rootId) ? rootId : null,
    nodes,
    edges,
    totals: {
      backlinks: count(totals.backlinks),
      referringDomains: count(totals.referring_domains),
      reviews: count(totals.reviews),
      averageRating,
      competitorListings: count(totals.competitor_listings),
    },
  };
}

/**
 * Only the restricted reviews RPC can attest to a source check. Compare the
 * independently fetched row too, so an edit between responses fails closed.
 */
export function applyAuthorityReviews(data: AuthorityMapRaw, receipts: unknown): AuthorityMapRaw {
  const checked = new Map<string, AuthorityReview>();
  const reviews = isRecord(receipts) ? receipts : {};
  const attach = <T extends Pick<EntityRow, "id" | "source_url" | "updated_at" | "verified_by" | "verification_status">>(
    kind: string,
    rows: T[],
  ) => rows.map((row) => {
    const key = `${kind}:${row.id}`;
    const receipt = reviews[key];
    if (
      !isRecord(receipt) || row.verified_by !== null ||
      (row.verification_status !== "provider_reported" && row.verification_status !== "self_reported") ||
      !row.source_url || !/^https?:\/\/[^\s]+$/i.test(row.source_url) || receipt.evidenceUrl !== row.source_url ||
      !row.updated_at || receipt.reviewedAt !== row.updated_at || !Number.isFinite(Date.parse(row.updated_at)) ||
      typeof receipt.reviewNote !== "string" || !receipt.reviewNote.trim()
    ) return row;
    const aiReview: AuthorityReview = {
      evidenceUrl: row.source_url,
      reviewedAt: row.updated_at,
      reviewNote: receipt.reviewNote.replace(/^ChatGPT source review requested for [^.]+\.\s*/, "").trim(),
    };
    checked.set(key, aiReview);
    return { ...row, aiReview };
  });

  const rows = {
    entities: attach("entity", data.entities),
    profiles: attach("profile", data.profiles),
    memberships: attach("membership", data.memberships),
    credentials: attach("credential", data.credentials),
    citations: attach("citation", data.citations),
    mapsListings: attach("maps_listing", data.mapsListings),
    mediaFeatures: attach("media_feature", data.mediaFeatures),
    backlinks: attach("backlink", data.backlinks),
  };
  const nodes = data.graph.nodes.map((node): GraphNode => {
    const review = checked.get(`${node.kind}:${node.id}`);
    return node.state === "unverified" && review ? { ...node, ...review, state: "ai_verified" } : node;
  });
  const byId = new Map(nodes.map((n) => [n.id, n.state]));
  const edges = data.graph.edges.map((edge) => {
    const target = byId.get(edge.target);
    // The legacy graph marks every has_expert edge verified regardless of its target.
    if (edge.state !== "proposed" && target && (target === "ai_verified" || edge.relation === "has_expert")) {
      return { ...edge, state: target };
    }
    return edge;
  });
  // A shared document is a second path between records, not a new endorsement.
  // Only match the exact evidence URL and connect to one representative per source.
  const bySource = new Map<string, GraphNode>();
  for (const node of nodes) {
    if (node.kind === "entity" || node.state !== "ai_verified" || !node.evidenceUrl) continue;
    const first = bySource.get(node.evidenceUrl);
    if (!first) bySource.set(node.evidenceUrl, node);
    else if (first.id !== node.id && first.kind !== node.kind) {
      edges.push({ source: first.id, target: node.id, relation: "shared_source", state: "ai_verified" });
    }
  }
  return { ...data, ...rows, graph: { ...data.graph, nodes, edges } };
}

export const GRAPH_STATE_LABELS: Record<GraphState, string> = {
  verified: "Verified",
  ai_verified: "AI verified",
  unverified: "Needs review",
  proposed: "Proposed",
};
export const GRAPH_STATE_DESCRIPTIONS: Record<GraphState, string> = {
  verified: "A person on the team has checked this.",
  ai_verified: "AI checked the linked source for this record.",
  unverified: "Evidence is missing, outdated or conflicting.",
  proposed: "An idea to pursue. It does not exist yet.",
};

/** Fixed order of the groups around the map. */
export const NODE_KINDS = [
  "profile",
  "membership",
  "credential",
  "citation",
  "maps_listing",
  "media_feature",
  "project",
  "opportunity",
] as const;

export const NODE_KIND_LABELS: Record<string, string> = {
  entity: "Business or expert",
  profile: "Profile",
  membership: "Membership",
  credential: "Credential",
  citation: "Citation",
  maps_listing: "Maps listing",
  media_feature: "Media feature",
  project: "Project",
  opportunity: "Opportunity",
};
export const NODE_KIND_GROUP_LABELS: Record<string, string> = {
  profile: "Profiles",
  membership: "Memberships",
  credential: "Credentials",
  citation: "Citations",
  maps_listing: "Maps listings",
  media_feature: "Media features",
  project: "Projects",
  opportunity: "Opportunities (proposed)",
};
export const RELATION_LABELS: Record<string, string> = {
  shared_source: "Shares a source with",
  has_expert: "Has expert",
  has_profile: "Has profile",
  member_of: "Member of",
  holds: "Holds",
  listed_on: "Listed on",
  has_listing: "Has maps listing",
  featured_in: "Featured in",
  delivered: "Delivered",
  could_earn: "Could earn",
};

export const nodeKindLabel = (node: Pick<GraphNode, "kind" | "subtype">) =>
  node.kind === "entity" ? (node.subtype === "expert" ? "Expert" : "Business") : labelFrom(NODE_KIND_LABELS, node.kind);
export const nodeGroupLabel = (kind: string) => labelFrom(NODE_KIND_GROUP_LABELS, kind);
export const relationLabel = (v: string | null | undefined) => labelFrom(RELATION_LABELS, v);

/** The second line about a node. A project's subtype is its publishing permission, so it is worded as one. */
export function nodeSubtypeLabel(node: Pick<GraphNode, "kind" | "subtype">): string | null {
  if (node.kind === "entity" || !node.subtype) return null;
  if (node.kind === "project") return publicationPermissionLabel(node.subtype);
  if (node.kind === "citation") return `Listing: ${labelFrom(LISTING_STATUS_LABELS, node.subtype).toLowerCase()}`;
  return humanize(node.subtype);
}

export interface NodeConnection {
  node: GraphNode;
  relation: string;
  state: GraphState;
  /** "out" when this node is the source of the link. */
  direction: "in" | "out";
}

export function nodeConnections(graph: Pick<AuthorityGraph, "nodes" | "edges">, nodeId: string): NodeConnection[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  return graph.edges.flatMap((edge): NodeConnection[] => {
    if (edge.source === nodeId) {
      const node = byId.get(edge.target);
      return node ? [{ node, relation: edge.relation, state: edge.state, direction: "out" }] : [];
    }
    if (edge.target === nodeId) {
      const node = byId.get(edge.source);
      return node ? [{ node, relation: edge.relation, state: edge.state, direction: "in" }] : [];
    }
    return [];
  });
}

/** What a screen reader hears for one node on the map. */
export function nodeAccessibleName(graph: Pick<AuthorityGraph, "nodes" | "edges">, node: GraphNode): string {
  const parent = nodeConnections(graph, node.id).find((c) => c.direction === "in" && c.relation !== "shared_source");
  const parts = [node.label, nodeKindLabel(node), GRAPH_STATE_LABELS[node.state]];
  if (parent) parts.push(`Linked to ${parent.node.label}`);
  return `${parts.join(". ")}.`;
}

/* ------------------------------------------------------------------ */
/* Record labels                                                       */
/* ------------------------------------------------------------------ */

export const ENTITY_TYPE_LABELS: Record<string, string> = { business: "Business", expert: "Expert" };
export const ENTITY_STATUS_LABELS: Record<string, string> = { active: "Active", former: "Former", retired: "Retired" };
export const SAMEAS_LABELS: Record<string, string> = {
  eligible: "Can be listed as an official profile",
  not_eligible: "Should not be listed as an official profile",
  unknown: "Not decided",
};
export const MEMBERSHIP_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  lapsed: "Lapsed",
  pending: "Pending",
  unknown: "Not known",
};
export const CREDENTIAL_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  expired: "Expired",
  revoked: "Revoked",
  pending: "Pending",
  unknown: "Not known",
};
export const LISTING_STATUS_LABELS: Record<string, string> = {
  live: "Live",
  claimed: "Claimed",
  unclaimed: "Unclaimed",
  duplicate: "Duplicate",
  missing: "Missing",
  unknown: "Not known",
};
export const NAP_STATUS_LABELS: Record<string, string> = {
  consistent: "Matches",
  inconsistent: "Does not match",
  unknown: "Not checked",
};
export const RESPONSE_STATUS_LABELS: Record<string, string> = {
  responded: "Replied",
  not_responded: "No reply yet",
  draft: "Reply drafted",
  not_applicable: "No reply needed",
  unknown: "Not known",
};
export const REVIEW_PLATFORM_LABELS: Record<string, string> = {
  google: "Google",
  facebook: "Facebook",
  yelp: "Yelp",
  bbb: "Better Business Bureau",
  houzz: "Houzz",
  angi: "Angi",
  healthgrades: "Healthgrades",
  trustpilot: "Trustpilot",
  other: "Other",
};
export const LINK_TYPE_LABELS: Record<string, string> = {
  follow: "Follow",
  nofollow: "Nofollow",
  sponsored: "Sponsored",
  ugc: "User generated",
  unknown: "Not known",
};
export const LINK_QUALITY_LABELS: Record<string, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
  toxic: "Harmful",
  unknown: "Not rated",
};
export const REVIEW_FLAG_LABELS: Record<string, string> = {
  review: "Needs a look",
  disavow_candidate: "Consider disavowing",
  keep: "Keep",
};
export const OPPORTUNITY_TYPE_LABELS: Record<string, string> = {
  backlink: "Backlink",
  citation: "Citation",
  media_feature: "Media feature",
  membership: "Membership",
  credential: "Credential",
  review: "Review",
  profile: "Profile",
  other: "Other",
};
export const OPPORTUNITY_STAGES = ["discovered", "qualified", "proposed", "approved", "in_progress", "won", "lost", "dismissed", "closed"] as const;
export const OPPORTUNITY_STAGE_LABELS: Record<string, string> = {
  discovered: "Discovered",
  qualified: "Qualified",
  closed: "Closed",
  proposed: "Proposed",
  approved: "Approved",
  in_progress: "In progress",
  won: "Won",
  lost: "Lost",
  dismissed: "Dismissed",
};

export const PUBLICATION_PERMISSION_LABELS: Record<string, string> = {
  granted: "Cleared to publish",
  denied: "Not cleared: customer said no",
  requested: "Not cleared yet: permission requested",
  unknown: "Not cleared: permission not confirmed",
};
/** Only "granted" clears a project for publishing. Anything else, including a missing value, does not. */
export const publicationPermissionLabel = (v: string | null | undefined) =>
  v && Object.prototype.hasOwnProperty.call(PUBLICATION_PERMISSION_LABELS, v)
    ? PUBLICATION_PERMISSION_LABELS[v]
    : PUBLICATION_PERMISSION_LABELS.unknown;
export const isClearedToPublish = (v: string | null | undefined) => v === "granted";

/** A listing nobody has checked is "Not checked", never assumed claimed or unclaimed. */
export const mapsClaimedLabel = (v: boolean | null | undefined) =>
  v === true ? "Claimed" : v === false ? "Not claimed" : "Not checked";

export const ratingLabel = (v: number | null | undefined) =>
  v === null || v === undefined || Number.isNaN(v) ? "–" : String(Number(v.toFixed(2)));

/** "google_review_count" -> "Google review count". */
export const metricLabel = (v: string | null | undefined) => humanize(v);

/** A reporting month is stored as its first day. */
export function formatMonth(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" });
}
