import { nodeGroupLabel, type AuthorityGraph, type GraphNode } from "@/lib/fulfillment/authority";
import type { PulseData } from "./types";

const kinds = new Set(["profile", "membership", "credential", "citation", "maps_listing", "media_feature"]);
const relations = new Set(["has_expert", "has_profile", "member_of", "holds", "listed_on", "has_listing", "featured_in", "shared_source"]);
const verified = (n: GraphNode) => n.state === "verified" || n.state === "ai_verified";

export function publicUrl(value: string | null | undefined): string | undefined {
  if (!value || !/^https:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || !url.hostname.includes(".")) return;
    if (/(^|\.)(docs\.google\.com|drive\.google\.com|supabase\.co|clickup\.com|os\.spearlance\.com)$/i.test(url.hostname)) return;
    return url.href;
  } catch { return; }
}

export function displayLabel(value?: string | null) {
  if (!value || /\S+@\S+\.\S+|\b\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/.test(value)) return "";
  return value.trim().replace(/\s+/g, " ");
}

/**
 * Use the same graph as the staff canvas, projected at both collection and
 * snapshot time. A shared source is a connection, never an ownership grant.
 * Dropping one person also removes their profile, credential and media rows.
 */
export function pulseGraph(input: AuthorityGraph, experts: PulseData["experts"]): AuthorityGraph {
  const names = new Set(experts.map(e => displayLabel(e.name)));
  const entities = new Set(input.nodes.filter(n => n.kind === "entity" && n.state !== "proposed" && displayLabel(n.label) &&
    (n.subtype === "business" || (n.subtype === "expert" && names.has(displayLabel(n.label))))).map(n => n.id));
  const hidden = new Set(input.edges.filter(e => e.relation !== "shared_source" && !entities.has(e.source)).map(e => e.target));
  const ids = new Map<string, string>();
  const nodes: GraphNode[] = [];
  for (const n of input.nodes) {
    if (!n.id || ids.has(n.id) || n.state === "proposed" || hidden.has(n.id)) continue;
    if (!kinds.has(n.kind) && !entities.has(n.id)) continue;
    const label = displayLabel(n.label);
    if (!label) continue;
    const id = "n" + nodes.length;
    ids.set(n.id, id);
    nodes.push({
      id, kind: n.kind, subtype: displayLabel(n.subtype) || null, label, state: n.state,
      url: n.kind !== "entity" && verified(n) ? publicUrl(n.url) ?? null : null,
    });
  }
  const edges = input.edges.flatMap(e => {
    const source = ids.get(e.source), target = ids.get(e.target);
    if (!source || !target || !relations.has(e.relation) || e.state === "proposed") return [];
    return [{ source, target, relation: e.relation, state: e.state }];
  });
  const { backlinks, referringDomains, reviews, averageRating, competitorListings } = input.totals;
  return {
    rootId: input.rootId ? ids.get(input.rootId) ?? null : null, nodes, edges,
    totals: { backlinks, referringDomains, reviews, averageRating, competitorListings },
  };
}

/** The count and table use exactly the sources that survived graph redaction. */
export function authorityRows(graph: AuthorityGraph): PulseData["authority"] {
  return graph.nodes.filter(n => kinds.has(n.kind) && n.state !== "proposed" && displayLabel(n.label)).map(n => ({
    group: nodeGroupLabel(n.kind), name: displayLabel(n.label), verified: verified(n), url: verified(n) ? publicUrl(n.url) : undefined,
  }));
}
