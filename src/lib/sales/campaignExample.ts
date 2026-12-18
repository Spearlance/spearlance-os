import { locationsFromGrid } from "./locations";
import type { DiscoveryPorts } from "./runDiscovery";
import { therapyCampaign } from "./therapyCampaign";

// Only synthetic listings, page fragments and provider responses. No prequalified prospects.
export const exampleConfig = { ...therapyCampaign("Concord, NH", 43.2022, -71.539), provider: "apify" as const };
export const exampleCampaign = exampleConfig.campaign;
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


const names = ["Leah", "Evan", "Rose", "Lee", "Alex", "Dana", "Avery", "Erin"];

export function exampleProviders(): DiscoveryPorts {
  const date = "2026-01-15";
  let current = -1;
  const apify = async () => practices.map(([title, website, totalScore, reviewsCount], index) => ({
    title, website, totalScore, reviewsCount, placeId: "example-" + index,
    categoryName: "Physical therapist", city: "Concord", state: "New Hampshire", countryCode: "US",
    isAdvertisement: false, permanentlyClosed: false, temporarilyClosed: false,
    location: { lat: exampleConfig.lat, lng: exampleConfig.lng },
  }));
  return {
    date: () => date, apify,
    exclusions: async () => ({ clients: ["harbormovement.example"], optedOut: ["southridge.example"], alreadyContacted: [] }),
    async readPage(url, domain) {
      current = practices.findIndex(p => p[1] === domain);
      const first = names[current];
      const path = "/team/" + first.toLowerCase() + "-brooks";
      const pages: Record<string, string> = {
        "/": `<main><p>Our team includes 14 licensed physical therapists.</p>
          <a href="${path}">Our team</a><a href="/careers">Careers</a>
          <a href="/services/physical-therapy">Physical therapy</a></main>
          <footer>123 Main Street, Concord, NH 03301</footer>`,
        [path]: `<main><h1>${first} Brooks, PT, DPT</h1><p>${first === "Lee" ? "Therapist" : "Owner and physical therapist"}</p>
          <a href="mailto:${first.toLowerCase()}@${domain}">Email ${first}</a></main>`,
        "/careers": "<main><h1>Careers</h1><p>We are hiring a full-time physical therapist.</p></main>",
        "/services/physical-therapy": "<main><h1>Physical Therapy</h1></main>",
      };
      return { url, html: pages[new URL(url).pathname] };
    },
    async verify(email) {
      current = practices.findIndex(p => p[1] === email.split("@")[1]);
      return { data: { status: "valid", email, mx_records: true, smtp_check: true,
        disposable: false, webmail: false, block: false, accept_all: current === 5, verification: { date, status: "valid" } } };
    },
    async dataforseo(path, [task]) {
      const [name, domain] = practices[current];
      const ranks = current === 2 ? [1,2,2,1,1,3,2,1,3] : current === 1 ? [3,2,7,8,5,9,4,3,2] : [1,4,8,9,10,3,17,11,13];
      const point = exampleCoordinates.split("\n").findIndex(p => task.location_coordinate === p + ",15z");
      const result = path.includes("/maps/") ? {
        type: "maps", items: [{ type: "maps_search", rank_group: ranks[point], place_id: "example-" + current }],
      } : path.includes("/organic/") ? {
        type: "organic", items: [{ type: "organic", rank_group: current === 2 ? 1 : 8,
          url: "https://" + domain + "/services/physical-therapy" }],
      } : {
        location_code: 2840, markdown: current === 2 || (current === 1 && task.keyword === exampleConfig.prompts[0])
          ? "One local option is " + name + "." : "Consider a few other clinics in Concord.",
      };
      return { status_code: 20000, tasks: [{ id: "example-" + current + "-" + point, data: task,
        status_code: 20000, result: [{ keyword: task.keyword, ...result }] }] };
    },
  };
}
