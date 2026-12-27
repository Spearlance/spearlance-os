import { PptReport } from "@/components/pulse/ppt/PptReport";
import { buildReport } from "@/lib/pulse/model";
import { sampleData, sampleSettings } from "@/lib/pulse/sample";

const pilot = buildReport("Progressive Pediatric Therapy", sampleData, sampleSettings, new Date("2026-12-02T16:00:00Z"));

// Illustrative buckets for this demo only. Never append history to a client report.
const months = ["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];
const series = (values: number[]) => values.map((value, i) => ({ label: months[i], value }));
const history = {
  "New inquiries": series([22, 30, 27, 37, 40, 48]),
  "Evaluations booked": series([12, 15, 18, 16, 24, 27]),
};

export default function PulseDemo() {
  return <main><PptReport report={pilot} demoHistory={history} /></main>;
}
