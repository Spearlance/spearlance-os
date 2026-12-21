import { useState } from "react";
import { PulseReportView } from "@/components/pulse/PulseReportView";
import { buildReport, type PulseReport } from "@/lib/pulse/model";
import { sampleData, sampleSettings } from "@/lib/pulse/sample";
import { Reply } from "./PulseLink";

const portraits = {
  "Aimee Brueck": "https://lirp.cdn-website.com/c19d8483/dms3rep/multi/opt/Aimee+Brueck-480w.png",
  "Mary Pengelley": "https://lirp.cdn-website.com/c19d8483/dms3rep/multi/opt/Mary+Pengelley+PT-480w.jpg",
};
const pilot = buildReport("Progressive Pediatric Therapy", sampleData, sampleSettings, new Date("2026-12-02T16:00:00Z"));

// Simulate only the change of state. No client ID, answer storage or delivery.
export default function PulseDemo() {
  const [entry, setEntry] = useState<PulseReport["feed"][number]>();
  const [report, setReport] = useState(pilot);
  if (entry) return <Reply token="" request={{ name: pilot.name, question: entry.body, assignee: entry.assignee }}
    cancel={() => setEntry(undefined)}
    simulate={() => {
      setReport({ ...report, feed: report.feed.filter(item => item !== entry) });
      setEntry(undefined);
    }} />;
  return <main><PulseReportView report={report} demo={{ reply: setEntry, answered: report !== pilot, portraits }} /></main>;
}
