export const stages = [
  "research", "approved", "exported", "interested", "booked", "won", "closed", "suppressed",
] as const;

export type Stage = typeof stages[number];

// Empty values are unknown. A zero is a measured result.
export const blankProspect = {
  company: "", domain: "", industry: "", market: "",
  first_name: "", email: "", expert: "", credentials: "", expert_url: "",
  scale: "", growth: "", reviews: null as number | null, rating: null as number | null,
  keyword: "", checked_on: "", maps: "", map_coordinates: "", organic: null as number | null,
  mentions: null as number | null, prompts: null as number | null,
  evidence: "", opportunity: "", recommendation: "", proof: "", report_url: "",
  verified: false, stage: "research" as Stage,
};

export type Prospect = typeof blankProspect;
export type SalesRow = Prospect & { id: string; updated_at: string };

export function fieldsOf(row: Prospect): Prospect {
  return Object.fromEntries(Object.keys(blankProspect).map(key => [key, row[key as keyof Prospect]])) as Prospect;
}
