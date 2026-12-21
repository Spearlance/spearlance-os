import type { AuthorityGraph, GraphEdge, GraphNode, GraphState } from "@/lib/fulfillment/authority";
import type { PulseData } from "./types";

// The team profiles are public. Coverage, listings, checks and totals illustrate the demo only.
const clinic = "https://www.ppt4kids.com";
const people = [
  {
    name: "Aimee Brueck",
    role: "Owner & Physical Therapist · PT, MPT",
    profile: clinic + "/about-us/team/aimee-brueck",
    credentials: ["Physical Therapist (PT)", "Master of Physical Therapy (MPT)"],
    features: [
      { label: "Preparing for your first therapy visit", type: "interview" },
      { label: "Making movement part of play", type: "podcast" },
    ],
  },
  {
    name: "Mary Pengelley",
    role: "Rehab Director & Clinical Mentor · PT, DPT, ATP",
    profile: clinic + "/about-us/team/mary-pengelley",
    credentials: ["Physical Therapist (PT)", "Doctor of Physical Therapy (DPT)", "Assistive Technology Professional (ATP)"],
    features: [
      { label: "Choosing mobility equipment for kids", type: "guest_post" },
      { label: "Adaptive play at school", type: "expert_quote" },
    ],
  },
];

export const sampleExperts: PulseData["experts"] = people.map(({ name, role, features }) =>
  ({ name, role, features: features.length }));

const relations = {
  entity: "has_expert",
  profile: "has_profile",
  membership: "member_of",
  credential: "holds",
  citation: "listed_on",
  maps_listing: "has_listing",
  media_feature: "featured_in",
};

function buildSampleGraph(): AuthorityGraph {
  const rootId = "clinic";
  const nodes: GraphNode[] = [
    { id: rootId, kind: "entity", subtype: "business", label: "PPT4Kids", state: "verified", url: null },
  ];
  const edges: GraphEdge[] = [];
  function add(source: string, kind: keyof typeof relations, label: string, subtype: string, state: GraphState = "verified", url: string | null = null) {
    const id = "n" + nodes.length;
    nodes.push({ id, kind, label, subtype, state, url });
    edges.push({ source, target: id, relation: relations[kind], state });
    return id;
  }

  for (const person of people) {
    const expert = add(rootId, "entity", person.name, "expert");
    const profile = add(expert, "profile", person.name + " at PPT4Kids", "team_page", "verified", person.profile);
    for (const credential of person.credentials) {
      const id = add(expert, "credential", credential, "professional_credential", "ai_verified", person.profile);
      edges.push({ source: profile, target: id, relation: "shared_source", state: "ai_verified" });
    }
    for (const feature of person.features) add(expert, "media_feature", feature.label, feature.type);
  }

  add(rootId, "profile", "PPT4Kids website", "website", "verified", clinic);
  add(rootId, "profile", "Clinic team", "team_page");
  add(rootId, "profile", "Practice news", "social");
  add(rootId, "profile", "Therapy video library", "video", "ai_verified");
  add(rootId, "profile", "Family resource page", "social", "unverified");

  add(rootId, "membership", "Community health network", "member");
  add(rootId, "membership", "Local business association", "member");
  add(rootId, "membership", "Early childhood coalition", "member", "ai_verified");
  add(rootId, "membership", "Family support network", "member", "unverified");

  for (const name of ["Pediatric care directory", "Family resource guide", "Speech therapy directory",
    "Occupational therapy directory", "Physical therapy directory", "Local business directory"]) {
    add(rootId, "citation", name, "live");
  }
  add(rootId, "citation", "Parent referral guide", "live", "ai_verified");
  add(rootId, "citation", "Community services directory", "live", "ai_verified");
  add(rootId, "citation", "Children’s health directory", "unclaimed", "unverified");
  add(rootId, "citation", "School support directory", "unknown", "unverified");

  for (const city of ["Boca Raton", "Delray Beach"]) {
    for (const platform of ["Google Maps", "Apple Maps", "Bing Maps"]) {
      add(rootId, "maps_listing", city + " · " + platform, "pediatric_therapy");
    }
    add(rootId, "maps_listing", city + " · Waze", "pediatric_therapy", "unverified");
  }

  add(rootId, "media_feature", "Local guide to pediatric therapy", "feature");
  add(rootId, "media_feature", "After-school therapy options", "mention", "ai_verified");

  return {
    rootId, nodes, edges,
    totals: { backlinks: 284, referringDomains: 76, reviews: 132, averageRating: 4.9, competitorListings: 12 },
  };
}

export const sampleGraph = buildSampleGraph();
