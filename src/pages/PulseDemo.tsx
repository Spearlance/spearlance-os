import { PulseStudio } from "@/components/pulse/PulseStudio";
import { sampleData, sampleSettings } from "@/lib/pulse/sample";

// No client ID, saved workspace, account reads, link creation or delivery.
export default function PulseDemo() {
  return <main className="min-h-screen bg-slate-50 px-3 py-5 text-slate-950 sm:p-8">
    <PulseStudio name="PPT4Kids · Sample data" data={sampleData} settings={sampleSettings} sample unavailable={[]} />
  </main>;
}
