import { authorityRows } from "./graph";
import { type Settings, initialSettings } from "./model";
import { sampleExperts, sampleGraph } from "./sampleGraph";
import type { PulseData } from "./types";

const period = "November 2026";
const dates = { date: "2026-11-30", previousDate: "2026-10-31" };

// Fictional demo values on a regular 5 × 5 grid. No customer measurements.
function exampleGrid(lat: number, lng: number, values: number[]): NonNullable<PulseData["ranks"][number]["grid"]> {
  return { rows: 5, cols: 5, cells: values.map((position, i) => [
    lat + (2 - Math.floor(i / 5)) * 0.014, lng + (i % 5 - 2) * 0.016, position,
  ]) };
}

// Illustrative only. Opening the demo never loads an OS account or a contact.
export const sampleData: PulseData = {
  questions: [
    { question: "What should we bring to our child’s first evaluation?", stage: "Getting started", coverage: "unanswered" },
    { question: "Can we fill out the paperwork online?", stage: "Getting started", coverage: "partial" },
    { question: "Which locations offer speech therapy?", stage: "Choosing a clinic", coverage: "adequate" },
    { question: "How long does the first appointment take?", stage: "Getting started", coverage: "adequate" },
    { question: "Can parents sit in during a session?", stage: "Getting started", coverage: "partial" },
    { question: "Do you offer appointments after school?", stage: "Choosing a clinic", coverage: "adequate" },
    { question: "Which insurance plans do you accept?", stage: "Choosing a clinic", coverage: "adequate" },
    { question: "How do I request an appointment?", stage: "Getting started", coverage: "adequate" },
  ],
  graph: sampleGraph,
  authority: authorityRows(sampleGraph),
  experts: sampleExperts,
  opportunities: [{ title: "Preparing for a first visit", outlet: "Local parenting magazine" }],
  metrics: [
    { label: "New inquiries", value: 48, previous: 40, period },
    { label: "Evaluations booked", value: 27, previous: 24, period },
  ],
  ranks: [
    { keyword: "Pediatric speech therapy", location: "Boca Raton", channel: "Maps", current: 15, previous: 9, points: 25,
      grid: exampleGrid(26.36, -80.13, [9,6,4,5,8, 5,3,2,3,4, 3,2,1,1,2, 3,2,1,2,3, 7,3,2,4,5]), ...dates },
    { keyword: "Pediatric occupational therapy", location: "Delray Beach", channel: "Maps", current: 8, previous: 10, points: 25,
      grid: exampleGrid(26.46, -80.12, [14,12,9,7,8, 11,7,3,2,5, 9,3,1,1,3, 6,4,2,3,4, 7,6,4,5,5]), ...dates },
    { keyword: "Pediatric physical therapy", location: "Boca Raton", channel: "Search", current: 2, previous: 5, ...dates },
    { keyword: "Pediatric speech therapy", location: "Boca Raton", channel: "Search", current: 4, previous: 6, ...dates },
    { keyword: "Pediatric occupational therapy", location: "Delray Beach", channel: "Search", current: 7, previous: 7, ...dates },
    { keyword: "Feeding therapy for kids", location: "Delray Beach", channel: "Search", current: 9, previous: 8, ...dates },
  ],
  ai: { checks: 20, mentions: 8, period },
};

export const sampleSettings: Settings = {
  ...initialSettings,
  drafts: [
    { id: "visit", category: "Expert question", assignee: sampleExperts[0].name, body: sampleData.questions[0].question, date: "2026-12-02T15:00:00Z", approved: true },
    { id: "inquiries", category: "Performance", body: "48 families reached out in November, up from 40 in October.", date: "2026-12-01T15:00:00Z", approved: true },
    { id: "maps", category: "Update", body: "For “pediatric speech therapy,” you ranked in the top three on Google Maps at 15 of 25 spots in Boca Raton, up from 9.", date: "2026-11-30T15:00:00Z", approved: true },
    { id: "media", category: "Opportunity", body: "A local parenting magazine wants first-visit tips for families. Would you like to contribute?", assignee: sampleExperts[0].name, date: "2026-11-29T15:00:00Z", approved: false },
  ],
};
