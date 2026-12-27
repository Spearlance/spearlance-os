import { PptReport } from "@/components/pulse/ppt/PptReport";
import type { Insights } from "@/components/pulse/ppt/insights";
import { buildReport } from "@/lib/pulse/model";
import { sampleData, sampleSettings } from "@/lib/pulse/sample";

// Public branch fixture only. Never import client analytics into this entry.
const series = (values: number[]) => values.map((value, i) => ({
  label: ["11/4", "11/11", "11/18", "11/25", "12/2", "12/9", "12/16", "12/23"][i], value,
}));
const insights: Insights = {
  comparison: "Oct 29 – Nov 25, 2026",
  weekly: {
    "Google clicks": series([355, 390, 348, 407, 398, 480, 452, 470]),
    "Impressions": series([41000, 38200, 42800, 38000, 40500, 49000, 45200, 45300]),
    "Form submissions": series([8, 12, 9, 11, 10, 13, 11, 14]),
  },
  search: { clicks: 1800, previousClicks: 1500, impressions: 180000, previousImpressions: 160000 },
  platforms: [
    { name: "ChatGPT", answers: 10, mentions: 5, citations: 4, flagged: 2 },
    { name: "Gemini", answers: 10, mentions: 3, citations: 2, flagged: 1 },
  ],
  missing: ["Organic sessions", "AI referrals", "AI crawler requests", "Business Profile activity"],
};
const metrics = Object.entries(insights.weekly).map(([label, weeks]) => ({
  label, period: "Nov 26 – Dec 23, 2026",
  value: weeks.slice(4).reduce((n, w) => n + w.value, 0),
  previous: weeks.slice(0,4).reduce((n, w) => n + w.value, 0),
}));
const report = buildReport("Progressive Pediatric Therapy", {
  ...sampleData, metrics, ai: { checks: 20, mentions: 8, period: "Dec 23, 2026" },
}, {
  ...sampleSettings, drafts: sampleSettings.drafts.map(d => d.id === "inquiries"
    ? { ...d, body: "The website recorded 48 contact forms over four weeks, up from 40.", date: "2026-12-23T16:00:00Z" } : d),
}, new Date("2026-12-24T16:00:00Z"));

export default function PulseDemo() {
  return <main><PptReport report={report} insights={insights} sample /></main>;
}
