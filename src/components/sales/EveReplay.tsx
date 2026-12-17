import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, CirclePause } from "lucide-react";
import { Button } from "@/components/ui/button";
import { agentExample } from "@/lib/sales/agentExample";
import { collectResearch, researchDecisions } from "@/lib/sales/runDiscovery";

const examples = [
  { id: "pass", label: "Both checks pass" },
  { id: "conflict", label: "Checks disagree" },
  { id: "catchAll", label: "Catch-all domain" },
  { id: "missing", label: "No email found" },
] as const;
type Example = typeof examples[number]["id"];

// Use the worker's test practice and scripted choices. Never import the Eve
// HTTP transport or provide the browser a route to an actual lookup.
async function simulate(example: Example) {
  const { config, ports, events } = agentExample(async question => {
    if (question.task === "write") {
      const angle = question.angles[0].id;
      return { angle, action: angle, opening: "" };
    }
    if (question.paths.length) return { action: "inspect", indices: [0] };
    return { action: question.canFindEmail ? "find" : "hold", indices: [] };
  });
  const address = "leah.brooks@juniper-therapy.example";
  ports.contacts = {
    npi: async () => null,
    async find({ domain, first_name, last_name }) {
      if (domain !== "juniper-therapy.example" || first_name !== "Leah" || last_name !== "Brooks")
        throw new Error("Unexpected sample owner");
      events.push("lookup");
      return example === "missing" ? null : address;
    },
    async verify(email) {
      if (example === "missing" || email !== address) throw new Error("Unexpected sample mailbox");
      events.push("check mailbox");
      if (example === "conflict") return { ok: false, reason: "Mailbox checks disagree" };
      if (example === "catchAll") return { ok: false, reason: "Catch-all domain" };
      return { ok: true, source: "Apify PomLabs + PNDA | valid | " + ports.date() };
    },
  };
  const batch = await collectResearch(config, ports);
  const [row] = researchDecisions(batch, config.campaign);
  return { row, counts: batch.counts, events };
}

function Result({ example }: { example: Example }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof simulate>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    simulate(example).then(data => { if (active) setResult(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [example]);
  if (!result) return <p role="status">{failed ? "The replay could not finish." : "Checking the sample practice…"}</p>;

  const { row, events, counts } = result;
  const { prospect, draft } = row;
  const steps = [
    events.includes("choose page") && "Six pages left the owner unclear. Eve followed a link from the team page to the founder’s bio.",
    events.includes("choose contact source") && "The bio confirmed Leah’s credentials but listed no direct email. Eve requested a lookup.",
    events.includes("lookup") && (example === "missing"
      ? "GetProspect found no address matching Leah’s name and the practice domain."
      : "GetProspect matched Leah’s name and the practice domain to a business email."),
    events.includes("check mailbox") && example === "conflict" && "PomLabs accepted the address. PNDA rejected it.",
    events.includes("check mailbox") && example === "catchAll" && "PomLabs and PNDA found that the domain accepts any address, so they couldn’t confirm Leah’s mailbox.",
    counts.verified > 0 && "PomLabs and PNDA both accepted the address. The worker then checked search visibility.",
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
        {!counts.measured && <p>{events.includes("check mailbox")
          ? "The worker stopped before running a search report or drafting an email."
          : "The worker stopped before mailbox verification. It didn’t guess an address or write an email."}</p>}
      </>}
    </section>
  </div>;
}

export function EveReplay({ onClose }: { onClose: () => void }) {
  const [example, setExample] = useState<Example>("pass");
  return <section aria-label="Eve replay" className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
    <Button size="sm" variant="outline" onClick={onClose}><ArrowLeft/> Back to simulation</Button>
    <header className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">Eve replay · Fictional practice</p>
      <h1 className="text-2xl font-semibold tracking-tight">What if the owner’s bio has no email?</h1>
      <p className="text-sm text-muted-foreground">Compare four outcomes from a simulated Apify lookup. This replay uses scripted choices and fictional data. No live AI, lookups or email sends.</p>
    </header>
    <div role="group" aria-label="Sample lookup result" className="flex flex-wrap gap-2">
      {examples.map(({ id, label }) =>
        <Button key={id} size="sm" variant="outline"
          className={example === id
            ? "border-emerald-800 bg-emerald-800 text-white hover:bg-emerald-800 hover:text-white transition-none"
            : "hover:bg-muted hover:text-foreground transition-none"}
          aria-pressed={example === id} onClick={() => setExample(id)}>
          {label}
        </Button>)}
    </div>
    <Result key={example} example={example}/>
  </section>;
}
