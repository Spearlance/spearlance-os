import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readPilot, type PilotState } from "@/lib/sales/instantly";

const stamp = (value: string) => new Date(value).toLocaleString(undefined, {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});
const muted = "text-sm text-muted-foreground";

export function InstantlyPilot() {
  const [result, setResult] = useState<PilotState | "error">();
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let active = true;
    readPilot().then(value => { if (active) setResult(value); })
      .catch(() => { if (active) setResult("error"); });
    return () => { active = false; };
  }, [rev]);

  const refresh = <Button variant="outline" size="sm" disabled={!result}
    onClick={() => { setResult(undefined); setRev(n => n + 1); }}><RefreshCw />Refresh activity</Button>;
  if (!result || result === "error") return <div className="mx-auto max-w-7xl space-y-3 p-6">
    {result === "error" ? <p role="alert">Pilot data unavailable. Check admin access and the Sales connection.</p>
      : <p role="status">Loading the Instantly pilot…</p>}{refresh}
  </div>;

  const { binding: b, practices, recent, count } = result;
  const stopped = b.status_code === 0 && b.sender_count === 0 && b.lead_count === 0 && count === 0;
  return <section aria-label="Instantly pilot" className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold sm:text-2xl">{b.name}</h1>
        <p className={muted}>SpearlanceOS receives campaign events. This view cannot upload leads or send email.</p>
      </div>
      <Button size="sm" variant="outline" asChild>
        <a href={"https://app.instantly.ai/app/campaign/" + b.campaign_id} target="_blank" rel="noopener noreferrer">
          Open in Instantly <ArrowUpRight />
        </a>
      </Button>
    </header>
    <div className="rounded-lg border bg-card p-4">
      <p className="font-semibold">{stopped ? "Draft at last check" : "Check the campaign in Instantly"}</p>
      <p className={muted}>Settings recorded {stamp(b.snapshot_at)}. Instantly controls sending.</p>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {([["Assigned inboxes", b.sender_count], ["Enrolled leads", b.lead_count], ["Daily limit", b.daily_limit],
          ["Events received", count]] as const).map(([label, value]) => <div key={label}>
            <dt className={muted}>{label}</dt><dd className="text-2xl font-medium tabular-nums">{value}</dd>
          </div>)}
      </dl>
    </div>
    <div className="grid items-start gap-6 lg:grid-cols-[1.5fr_1fr]">
      <div className="min-w-0 space-y-3">
        <h2 className="text-lg font-semibold">Practice review</h2>
        <p className={muted}>Research tools has the evidence for each practice. These records stay in SpearlanceOS.</p>
        <ol className="divide-y rounded-lg border">
          {practices.map(({position, disposition, next_check, sales_prospects: p}) =>
            <li key={position} className="space-y-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><h3 className="font-semibold">{p.company}</h3>
                  <p className={muted}>{[p.market, p.expert].filter(Boolean).join(" · ")}</p></div>
                <span className="rounded bg-muted px-2 py-1 text-xs font-medium">
                  {p.stage === "research" ? disposition : p.stage}
                </span>
              </div>
              {p.opportunity && <p className="text-sm">{p.opportunity}</p>}
              {p.stage === "research" && <p className={muted}>{next_check}</p>}
            </li>)}
        </ol>
        {!practices.length && <p className={muted}>No practices linked.</p>}
      </div>
      <div className="min-w-0 space-y-5">
        <div className="space-y-3 rounded-lg border p-4">
          <h2 className="font-semibold">Webhook activity</h2>
          <p className={muted}>{!b.accepting ? "Receiver paused" : b.tested_at
            ? "Test received " + stamp(b.tested_at) : "Waiting for a successful test"}</p>
          {recent.length ? <ul className="divide-y text-sm">{recent.map((item, index) =>
            <li key={index} className="flex flex-wrap justify-between gap-2 py-2">
              <span className="capitalize">{item.event_type.replace(/_/g, " ")}</span>
              <span className={muted}>{stamp(item.occurred_at)}</span>
            </li>)}</ul> : <p className="text-sm">No campaign events received.</p>}
          {refresh}
        </div>
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer font-semibold">First email template</summary>
          <p className="my-3 text-sm font-medium">{b.template_subject}</p>
          <p className="whitespace-pre-wrap break-words text-sm">{b.template_body}</p>
          <p className={"mt-4 " + muted}>Review the owner, direct inbox, exclusions and current report before any launch.</p>
        </details>
      </div>
    </div>
  </section>;
}
