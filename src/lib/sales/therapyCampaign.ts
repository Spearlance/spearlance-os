import type { DiscoveryConfig } from "./runDiscovery";

// Pilot controls. Limits and case study apply to this specialty only.
export function therapyCampaign(market: string, lat: number, lng: number): DiscoveryConfig {
  const industry = "Physical therapy";
  return {
    industry, market, lat, lng, limit: 20, maxApifyUsd: 0.25, provider: "dataforseo",
    spacingM: 1400, minClinicians: 5, keyword: "physical therapy near me",
    prompts: [
      `Which physical therapy clinics in ${market} should I consider?`,
      `Where can I get physical therapy for a running injury in ${market}?`,
      `Who provides physical therapy after knee surgery in ${market}?`,
    ],
    campaign: {
      paused: false, dailyLimit: 10, minimumRating: 4.5, minimumReviews: 100,
      markets: [market], industries: [industry],
      caseStudy: "We worked on a similar issue with Progressive Pediatric Therapy. In six months, they got 97% more clicks from local searches that didn’t include their name. New patient inquiries grew 43%, excluding ads. That work made us a finalist for local SEO at the 2026 Search Engine Land Awards.",
    },
  };
}
