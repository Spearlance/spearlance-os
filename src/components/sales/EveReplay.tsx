import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, CirclePause } from "lucide-react";
import { Button } from "@/components/ui/button";
import { agentExample } from "@/lib/sales/agentExample";
import { collectResearch, researchDecisions } from "@/lib/sales/runDiscovery";

// Use the worker's test practice and scripted choices. Never import the Eve
// HTTP transport or provide the browser a route to an actual lookup.
async function simulate(hasSource: boolean) {
  const { config, ports, events } = agentExample(async question => {
    if (question.task === "write") {
      const angle = question.angles[0].id;
      return { angle, action: angle, opening: "" };
    }
    if (question.paths.length) return { action: "inspect", indices: [0] };
    return { action: question.canFindEmail ? "find" : "hold", indices: [] };
  });
  if (!hasSource && ports.brain) ports.brain.find = async () => ({ data: null });
  const batch = await collectResearch(config, ports);
  const [row] = researchDecisions(batch, config.campaign);
  return { row, counts: batch.counts, events };
}

function Result({ hasSource }: { hasSource: boolean }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof simulate>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    simulate(hasSource).then(data => { if (active) setResult(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [hasSource]);
  if (!result) return <p role="status">{failed ? "The replay could not finish." : "Checking the sample practice…"}</p>;

  const { row, events, counts } = result;
  const { prospect, draft } = row;
  const steps = [
    events.includes("choose page") && "Six pages left the owner unclear. Eve followed a link from the team page to the founder’s bio.",
    events.includes("choose contact source") && "The bio confirmed the owner’s credentials but listed no direct email. Eve requested a published address.",
    counts.owners > 0 && "Hunter matched the owner’s name and practice domain to a public source.",
    counts.verified > 0 && "A separate check confirmed the mailbox before the worker ran the search report.",
    events.includes("choose finding") && draft && "Eve chose the difference in nearby Maps results for the opening.",
  ].filter(Boolean);

  return <div aria-live="polite" className="grid items-start gap-4 lg:grid-cols-[1fr_1.15fr]">
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">{prospect.company}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{prospect.market} · {prospect.rating} stars · {prospect.reviews} reviews</p>
      <ol className="mt-4 space-y-4">
        {steps.map((step, i) => <li key={i} className="flex gap-3 text-sm leading-relaxed">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">{i + 1}</span>
          <span>{step}</span>
        </li>)}
      </ol>
    </section>
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-4 text-sm leading-relaxed sm:p-5">
      {draft ? <>
        <h2 className="flex items-center gap-2 font-semibold"><CheckCircle2 className="size-4 text-emerald-600"/> Sample draft · Unsent</h2>
        <div aria-label="Replay email" className="space-y-3 break-words border-t pt-4">
          <p className="font-semibold">{draft.subject}</p>
          <p>Hey {prospect.first_name},</p>
          {draft.paragraphs.map((text, index) => <p key={index}>{text}</p>)}
          <p>{draft.closing}</p>
          <p>Garrett</p>
        </div>
      </> : <>
        <h2 className="flex items-center gap-2 font-semibold"><CirclePause className="size-4 text-amber-600"/> On hold</h2>
        <p>{row.reason}</p>
        {!counts.owners && <p>The worker stopped before mailbox verification or paid search checks. It didn’t guess an address or write an email.</p>}
      </>}
    </section>
  </div>;
}

export function EveReplay({ onClose }: { onClose: () => void }) {
  const [hasSource, setHasSource] = useState(true);
  return <section aria-label="Eve replay" className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
    <Button size="sm" variant="outline" onClick={onClose}><ArrowLeft/> Back to simulation</Button>
    <header className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">Eve replay · Fictional practice</p>
      <h1 className="text-2xl font-semibold tracking-tight">What if the owner’s bio has no email?</h1>
      <p className="text-sm text-muted-foreground">Compare two sample lookup results. This replay uses scripted choices and fictional data. No live AI, lookups or email sends.</p>
    </header>
    <div role="group" aria-label="Sample lookup result" className="flex flex-wrap gap-2">
      {[true, false].map(found =>
        <Button key={String(found)} size="sm" variant={hasSource === found ? "default" : "outline"}
          aria-pressed={hasSource === found} onClick={() => setHasSource(found)}>
          {found ? "Public source found" : "No public source"}
        </Button>)}
    </div>
    <Result key={String(hasSource)} hasSource={hasSource}/>
  </section>;
}
