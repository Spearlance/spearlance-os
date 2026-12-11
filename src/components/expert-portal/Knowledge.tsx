import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BookOpenCheck, Check, Quote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  KNOWLEDGE_TYPE_LABELS, PortalError, mergeWaiting, type Call, type PortalKnowledge, type PortalProfile, type WaitingCounts,
} from "@/lib/expertPortal";
import { Empty, Field, Panel, Status, describeError, fieldClass, primaryButton, secondaryButton, textareaClass } from "./ui";

/**
 * The expert's "Your knowledge" tab. Our team proposes statements from an interview (things the expert said or holds);
 * a statement is used in a pitch only when the team and the expert have both confirmed it. Here the expert reads each
 * one next to the passage it came from and confirms it with their typed name, corrects the wording, or says it is not right.
 * The wording they confirm is sent back with the answer, so if it changed meanwhile nothing is confirmed.
 */

const fmt = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

type Mode = "view" | "confirm" | "correct" | "reject";

function Source({ item }: { item: PortalKnowledge }) {
  const when = fmt(item.interview_date);
  return (
    <div className="space-y-2">
      <p className="text-sm text-stone-600">
        {item.interview_title ? <>From your interview{when ? ` on ${when}` : ""}: {item.interview_title}</> : "Added by your Spearlance team"}
        {item.topic ? <span>. Topic: {item.topic}.</span> : null}
        <span className="ml-2 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">{KNOWLEDGE_TYPE_LABELS[item.item_type] ?? item.item_type}</span>
      </p>
      {item.source_excerpt && (
        <figure className="flex gap-2 rounded-lg bg-stone-50 p-3">
          <Quote className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
          <div className="min-w-0">
            <figcaption className="text-xs font-medium text-stone-600">What you said</figcaption>
            <blockquote className="whitespace-pre-line break-words text-[0.95rem] leading-relaxed text-stone-800">{item.source_excerpt}</blockquote>
          </div>
        </figure>
      )}
    </div>
  );
}

function CheckCard({ item, call, onChanged, onStale }: {
  item: PortalKnowledge; call: Call; onChanged: (i: PortalKnowledge, w: WaitingCounts) => void; onStale: () => void;
}) {
  const [mode, setMode] = useState<Mode>("view");
  const [name, setName] = useState("");
  const [words, setWords] = useState(item.statement);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `knowledge-${item.id}`;

  const run = async (decision: "confirm" | "correct" | "reject", fields: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const out = await call<{ item: PortalKnowledge } & WaitingCounts>("review_knowledge", { item_id: item.id, decision, ...fields });
      onChanged(out.item, out);
    } catch (e) {
      if (e instanceof PortalError && e.failure === "changed") onStale();
      else setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  const back = () => { setMode("view"); setError(null); };

  return (
    <li className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-[0_1px_2px_rgba(13,31,22,0.05)] sm:p-6" aria-labelledby={`${id}-statement`}>
      <p id={`${id}-statement`} className="max-w-prose whitespace-pre-line break-words text-lg font-medium leading-snug text-stone-900">{item.statement}</p>
      <Source item={item} />

      {mode === "view" && (
        <div className="flex flex-col gap-3 border-t border-stone-200 pt-4 sm:flex-row">
          <Button type="button" className={cn(primaryButton, "text-base")} onClick={() => setMode("confirm")}>
            <Check className="mr-2 h-5 w-5" aria-hidden="true" />
            This is right
          </Button>
          <Button type="button" variant="outline" className={cn(secondaryButton, "text-base")} onClick={() => { setWords(item.statement); setMode("correct"); }}>
            Correct the wording
          </Button>
          <Button type="button" variant="outline" className={cn(secondaryButton, "text-base")} onClick={() => setMode("reject")}>
            That&apos;s not right
          </Button>
        </div>
      )}

      {mode === "confirm" && (
        <div className="space-y-4 rounded-xl border-2 border-[#0a7d3b] bg-[#f6fbf8] p-4" role="group" aria-label="Confirm this statement">
          <p className="text-[0.95rem] text-stone-800">By confirming, you say this is accurate and we may use it when we speak for you.</p>
          <Field id={`${id}-name`} label="Type your full name to confirm">
            <Input id={`${id}-name`} className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={200} />
          </Field>
          <Status error={error} saved={false} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="button" className={cn(primaryButton, "text-base")} disabled={busy || name.trim().length < 2}
              onClick={() => run("confirm", { typed_name: name.trim(), shown_text: item.statement })}>
              {busy ? "One moment..." : "Confirm this statement"}
            </Button>
            <Button type="button" variant="outline" className={secondaryButton} onClick={back} disabled={busy}>Go back</Button>
          </div>
        </div>
      )}

      {mode === "correct" && (
        <div className="space-y-4 rounded-xl border border-stone-300 bg-stone-50 p-4" role="group" aria-label="Correct the wording">
          <Field id={`${id}-words`} label="Your wording" hint="Write it the way you would say it. Our team will check it before we use it.">
            <Textarea id={`${id}-words`} className={cn(textareaClass, "min-h-28 border-stone-300 leading-relaxed")} value={words} maxLength={4000}
              onChange={(e) => setWords(e.target.value)} aria-describedby={`${id}-words-hint`} />
          </Field>
          <Field id={`${id}-cname`} label="Type your full name to confirm your wording">
            <Input id={`${id}-cname`} className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={200} />
          </Field>
          <Status error={error} saved={false} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="button" className={cn(primaryButton, "text-base")} disabled={busy || name.trim().length < 2 || words.trim() === "" || words.trim() === item.statement.trim()}
              onClick={() => run("correct", { typed_name: name.trim(), shown_text: item.statement, statement: words.trim() })}>
              {busy ? "One moment..." : "Save my wording"}
            </Button>
            <Button type="button" variant="outline" className={secondaryButton} onClick={back} disabled={busy}>Go back</Button>
          </div>
        </div>
      )}

      {mode === "reject" && (
        <div className="space-y-4 rounded-xl border border-stone-300 bg-stone-50 p-4" role="group" aria-label="That's not right">
          <p className="text-base font-semibold text-stone-900">We won&apos;t use it. Thank you for telling us.</p>
          <Field id={`${id}-reason`} label="What is wrong with it? (optional)" hint="It helps us get it right next time.">
            <Textarea id={`${id}-reason`} className={cn(textareaClass, "min-h-20 border-stone-300")} value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Status error={error} saved={false} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="button" className={cn(primaryButton, "text-base")} disabled={busy} onClick={() => run("reject", { reason: reason.trim() || null })}>
              {busy ? "One moment..." : "Say it is not right"}
            </Button>
            <Button type="button" variant="outline" className={secondaryButton} onClick={back} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}
    </li>
  );
}

function Settled({ item }: { item: PortalKnowledge }) {
  return (
    <li className="rounded-xl border border-stone-200 bg-white px-4 py-3">
      <p className="max-w-prose whitespace-pre-line break-words text-[0.95rem] text-stone-900">{item.statement}</p>
      <p className="mt-1 text-sm text-stone-600">
        {item.state === "confirmed"
          ? <>You confirmed this{item.confirmed_at ? ` on ${fmt(item.confirmed_at)}` : ""}.{item.team_review_pending ? " Our team is checking your wording before we use it." : ""}</>
          : <>You said this is not right.{item.reject_reason ? ` Your reason: "${item.reject_reason}"` : ""}</>}
        {item.interview_title ? ` From: ${item.interview_title}${item.interview_date ? `, ${fmt(item.interview_date)}` : ""}.` : ""}
      </p>
    </li>
  );
}

function Group({ title, count, description, children }: { title: string; count: number; description?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-xl font-semibold tracking-tight text-stone-900">{title}</h3>
        <span className="rounded-full bg-stone-200 px-2 text-sm font-medium text-stone-800">{count}</span>
      </div>
      {description && <p className="max-w-prose text-[0.95rem] text-stone-600">{description}</p>}
      <ul className="space-y-4">{children}</ul>
    </section>
  );
}

export function KnowledgePanel({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void }) {
  const [items, setItems] = useState<PortalKnowledge[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);

  const load = useCallback(async (restart = false) => {
    try {
      const out = await call<{ items: PortalKnowledge[] } & WaitingCounts>("list_knowledge");
      setItems(out.items ?? []);
      if (restart) setEpoch((e) => e + 1);
      setFailed(false);
      const merged = mergeWaiting(profile, out);
      if (merged !== profile) onProfile(merged);
    } catch {
      setFailed(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call]);

  useEffect(() => { void load(); }, [load]);

  const changed = (i: PortalKnowledge, w: WaitingCounts) => {
    setNotice(null);
    setItems((list) => (list ?? []).map((x) => (x.id === i.id ? i : x)));
    const merged = mergeWaiting(profile, w);
    if (merged !== profile) onProfile(merged);
  };
  const stale = () => {
    setNotice("The wording changed while you were looking at it, so nothing was confirmed. The latest wording is below. Please read it again.");
    void load(true);
  };

  const title = "Your knowledge";
  const intro = "Things you told us that we may use when we speak for you. Nothing is used until you confirm it.";
  if (items === null) {
    return (
      <Panel title={title} description={intro}>
        {failed ? (
          <div className="space-y-3">
            <p role="alert" className="text-[0.95rem] font-medium text-red-700">We could not load your statements.</p>
            <Button type="button" variant="outline" className={secondaryButton} onClick={() => void load()}>Try again</Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-stone-600">One moment...</p>
        )}
      </Panel>
    );
  }

  const check = items.filter((i) => i.state === "needs_you");
  const confirmed = items.filter((i) => i.state === "confirmed");
  const notRight = items.filter((i) => i.state === "not_right");

  if (items.length === 0) {
    return (
      <Panel title={title} description={intro}>
        <Empty icon={BookOpenCheck} title="Nothing to check yet">
          After we talk with you, we will list what you told us here so you can confirm it.
        </Empty>
      </Panel>
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h2 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h2>
        <p className="max-w-prose text-[0.95rem] text-stone-600">{intro}</p>
      </div>
      {notice && (
        <div role="alert" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="text-[0.95rem]">{notice}</p>
        </div>
      )}
      {check.length > 0 ? (
        <Group title="Please check these" count={check.length} description="Read each one next to what you said. Confirm it, fix the wording, or tell us it is not right.">
          {check.map((i) => <CheckCard key={`${i.id}:${epoch}`} item={i} call={call} onChanged={changed} onStale={stale} />)}
        </Group>
      ) : (
        <Empty icon={BookOpenCheck} title="Nothing needs your check right now">We will tell you here when something does.</Empty>
      )}
      {confirmed.length > 0 && <Group title="Confirmed" count={confirmed.length}>{confirmed.map((i) => <Settled key={i.id} item={i} />)}</Group>}
      {notRight.length > 0 && <Group title="Not right" count={notRight.length}>{notRight.map((i) => <Settled key={i.id} item={i} />)}</Group>}
    </div>
  );
}
