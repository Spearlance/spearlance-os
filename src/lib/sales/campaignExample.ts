import { locationsFromGrid } from "./locations";
import type { Campaign, Research, Snapshot } from "./outreach";
import { blankProspect } from "./types";

// All prospects and searches are fictional. Only the published therapy case study is real.
export const exampleCampaign: Campaign = {
  paused: false, dailyLimit: 10, minimumRating: 4.5, minimumReviews: 100,
  markets: ["Concord, NH"], industries: ["Physical therapy"],
  caseStudy: "We worked on a similar issue with Progressive Pediatric Therapy. In six months, they got 97% more clicks from local searches that didn’t include their name. New patient inquiries grew 43%, excluding ads. That work made us a finalist for local SEO at the 2026 Search Engine Land Awards.",
};

const practices = [
  ["Juniper Therapy Group", "juniper-therapy.example", 4.9, 184],
  ["Oakbend Physical Therapy", "oakbend-pt.example", 4.8, 127],
  ["Birch Hill Rehab", "birchhill.example", 4.9, 202],
  ["Pine Street PT", "pinestreet.example", 4.7, 108],
  ["Harbor Movement Clinic", "harbormovement.example", 4.9, 165],
  ["Elm Grove PT", "elmgrove.example", 4.6, 148],
  ["Brookfield Rehab", "brookfield.example", 4.8, 63],
  ["South Ridge Therapy", "southridge.example", 4.9, 233],
] as const;
export const exampleCoordinates = locationsFromGrid(43.2022, -71.539, 1400);

export function exampleSnapshot(): Snapshot {
  const date = "2026-01-15";
  const industry = "Physical therapy";
  const market = "Concord, NH";
  const research = new Map<string, Research>();
  const places = practices.map(([company, domain, rating, reviews], i) => {
    const name = ["Leah", "Evan", "Rose", "Lee", "Alex", "Dana", "Avery", "Erin"][i];
    const p = {
      ...blankProspect, company, domain, industry, market, rating, reviews,
      first_name: name, email: name.toLowerCase() + "@" + domain,
      expert: name + " Brooks, DPT", credentials: "Practice owner and licensed physical therapist",
      expert_url: "https://" + domain + "/team", scale: "The team page lists 14 clinicians.",
      growth: "The practice is hiring two physical therapists.",
      keyword: "physical therapy near me", checked_on: date, map_coordinates: exampleCoordinates,
      maps: i === 2 ? "1,2,2,1,1,3,2,1,3" : i === 1 ? "3,2,7,8,5,9,4,3,2" : "1,4,8,9,10,3,X,11,13",
      organic: i === 2 ? 1 : 8, mentions: i === 2 ? 5 : i === 1 ? 3 : 0, prompts: 5,
      evidence: "Example measurements only. All practice details are fictional.",
      opportunity: i === 1 ? "This practice appeared in the top three at four points, with less coverage through the middle of the grid."
        : "All three locations south of downtown placed the practice outside the top ten despite strong patient reviews.",
      recommendation: "Have the practice owner explain who the clinic treats, what happens during a first visit and how to book in Concord.",
    };
    research.set(domain, { prospect: p, ownerConfirmed: i !== 3, emailVerified: i !== 5,
      evidenceConfirmed: true, locationMatched: true });
    return { title: company, website: domain, categoryName: industry, city: "Concord", state: "NH",
      totalScore: rating, reviewsCount: reviews, placeId: "example-" + i };
  });
  const maps = { status_code: 20000, tasks: [{ status_code: 20000, result: [{ type: "maps",
    items: places.slice(0, 4).map(site => ({
      type: "maps_search", title: site.title, domain: site.website, place_id: site.placeId, category: industry,
      address_info: { city: site.city, region: site.state }, rating: { value: site.totalScore, votes_count: site.reviewsCount },
    })),
  }] }] };
  return {
    discovery: [maps, places], research, date,
    exclusions: { clients: ["harbormovement.example"], optedOut: ["southridge.example"], alreadyContacted: [] },
    contactedToday: 0, availableSlots: 10, budgetAvailable: true,
  };
}
