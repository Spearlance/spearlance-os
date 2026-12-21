import type { PulseData } from "./types";
import { type Settings, initialSettings } from "./model";

// Illustrative only. The preview never loads an OS account, a contact or real client records.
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
  authority: [
    { group: "Maps", name: "Boca Raton listing", verified: true },
    { group: "Maps", name: "Delray Beach listing", verified: true },
    { group: "Directories", name: "Local chamber", verified: true },
    { group: "Directories", name: "Parent resource directory", verified: false },
    { group: "Profiles", name: "Clinic profile", verified: true },
    { group: "Media", name: "Parenting podcast", verified: true },
  ],
  experts: [{name: "Clinic director", role: "Pediatric therapy", features: 1}, {name: "Education lead", role: "Continuing education", features: 0}],
  opportunities: [{title:"What parents should know about the first visit", outlet: "Local parenting magazine"}],
  metrics: [
    {label:"New inquiries", value:48, previous:40, period:"November 2026"},
    {label:"Evaluations booked", value:27, previous:24, period:"November 2026"},
  ],
  ranks: [
    {keyword:"Pediatric speech therapy", location:"Boca Raton", channel:"Maps", current:15, previous:9, points:25, date:"2026-11-30", previousDate:"2026-10-31"},
    {keyword:"Pediatric occupational therapy", location:"Delray Beach", channel:"Maps", current:8, previous:10, points:25, date:"2026-11-30", previousDate:"2026-10-31"},
  ],
  ai: { checks: 20, mentions: 8, period: "November 2026" },
};
export const sampleSettings: Settings = {
  ...initialSettings,
  drafts: [
    {id:"visit", category:"Expert question", assignee:"Clinic director", body:sampleData.questions[0].question, date:"2026-12-02T15:00:00Z", approved:true},
    {id:"inquiries", category:"Performance", body:"Eight more families reached out in November. That brings us to 48 inquiries, up from 40 in October.", date:"2026-12-01T15:00:00Z", approved:true},
    {id:"maps", category:"Update", body:"We checked 25 spots around Boca Raton for “pediatric speech therapy.” The clinic appeared in the top three at 15 of them, up from 9 in October.", date:"2026-11-30T15:00:00Z", approved:true},
    {id:"media", category:"Opportunity", body:"A local parenting magazine is looking for tips on preparing for a first visit. Would you like to contribute?", assignee:"Education lead", date:"2026-11-29T15:00:00Z", approved:false},
  ],
};
