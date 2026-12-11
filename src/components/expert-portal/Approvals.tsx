import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarClock, Check, ExternalLink, FileCheck2, Inbox, Lightbulb, Newspaper } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { KIND_LABELS, PortalError, dueText, safeHref, type Call, type PortalPitch, type PortalProfile } from "@/lib/expertPortal";
import { Empty, Field, Panel, Status, describeError, fieldClass, primaryButton, secondaryButton, textareaClass } from "./ui";

/**
 * The expert's Approvals tab. Everything here is the expert's own: they see the request, why we thought of them, the
 * wording prepared for them, and decide. Approving shows the exact words, asks for their typed name and says plainly
 * that it goes out in their name. The wording they approve is sent back with the approval, so if staff changed it in
 * the meantime nothing is approved and the page reloads (the server answers "changed").
 */

const TONE: Record<"overdue" | "soon" | "calm", string> = {
  overdue: "border-red-200 bg-red-50 text-red-900",
  soon: "border-amber-300 bg-amber-50 text-amber-950",
  calm: "border-stone-200 bg-stone-50 text-stone-800",
};

function DuePill({ date }: { date: string | null }) {
  const due = dueText(date);
  if (!due) return null;
  return (
    <span className={cn("inline-flex w-fit items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm font-medium", TONE[due.tone])}>
      {due.tone === "overdue" ? <AlertTriangle className="h-4 w-4" aria-hidden="true" /> : <CalendarClock className="h-4 w-4" aria-hidden="true" />}
      {due.text}
    </span>
  );
}

const fmt = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

function Heading({ pitch }: { pitch: PortalPitch }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h3 className="break-words text-lg font-semibold tracking-tight text-stone-900">{pitch.outlet ?? "An opportunity"}</h3>
        <p className="text-sm text-stone-600">{KIND_LABELS[pitch.kind ?? "other"] ?? "Opportunity"}</p>
      </div>
      {pitch.stage === "needs_approval" && <DuePill date={pitch.deadline} />}
    </div>
  );
}

function Request({ pitch, compact = false }: { pitch: PortalPitch; compact?: boolean }) {
  const link = safeHref(pitch.source_link);
  return (
    <div className="space-y-1">
      {pitch.request_summary && <p className="max-w-prose text-[0.95rem] leading-relaxed text-stone-800">{pitch.request_summary}</p>}
      {!compact && pitch.request_detail && (
        <details className="group max-w-prose">
          <summary className="inline-flex min-h-9 cursor-pointer items-center text-sm font-medium text-[#0a6a32] underline underline-offset-2">
            Read the full request
          </summary>
          <p className="mt-2 whitespace-pre-line rounded-lg bg-stone-50 p-3 text-[0.95rem] leading-relaxed text-stone-800">{pitch.request_detail}</p>
        </details>
      )}
      {!compact && link && (
        <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="flex min-h-9 w-fit items-center gap-1.5 text-sm font-medium text-[#0a6a32] underline underline-offset-2">
          Learn more
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* One pitch that needs a decision                                                              */
/* ------------------------------------------------------------------------------------------ */

type Mode = "edit" | "confirm" | "decline";

function DecisionCard({ pitch, call, onChanged, onStale }: {
  pitch: PortalPitch; call: Call; onChanged: (p: PortalPitch, waiting: number | null) => void; onStale: (message: string) => void;
}) {
  const [text, setText] = useState(pitch.draft_text ?? "");
  const [notes, setNotes] = useState(pitch.expert_input ?? "");
  const [mode, setMode] = useState<Mode>("edit");
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const textDirty = text.trim() !== (pitch.draft_text ?? "").trim();
  const notesDirty = notes.trim() !== (pitch.expert_input ?? "").trim();
  const id = `pitch-${pitch.id}`;

  const run = async (label: string, action: string, fields: Record<string, unknown>) => {
    setBusy(label);
    setError(null);
    setSaved(null);
    try {
      const out = await call<{ pitch: PortalPitch; waiting_count?: number }>(action, { pitch_id: pitch.id, ...fields });
      onChanged(out.pitch, typeof out.waiting_count === "number" ? out.waiting_count : null);
      return out.pitch;
    } catch (e) {
      if (e instanceof PortalError && e.failure === "changed") {
        onStale("The wording changed while you were looking at it, so nothing was approved. The latest wording is below. Please read it and approve again.");
      } else {
        setError(describeError(e));
      }
      return null;
    } finally {
      setBusy(null);
    }
  };

  const saveText = async () => {
    const p = await run("text", "save_pitch_input", { draft_text: text.trim() });
    if (p) setSaved("text");
  };
  const saveNotes = async () => {
    const p = await run("notes", "save_pitch_input", { expert_input: notes.trim() });
    if (p) setSaved("notes");
  };
  const toConfirm = async () => {
    // What they approve is exactly what is saved: save an unsaved edit first, then show it.
    if (textDirty) {
      const p = await run("text", "save_pitch_input", { draft_text: text.trim() });
      if (!p) return;
      setText(p.draft_text ?? text);
    }
    setError(null);
    setMode("confirm");
  };
  const approve = async () => {
    const p = await run("approve", "approve_pitch", { typed_name: name.trim(), shown_text: (pitch.draft_text ?? "").trim() });
    if (p) setMode("edit");
  };
  const decline = async () => {
    const p = await run("decline", "decline_pitch", { reason: reason.trim() || null });
    if (p) setMode("edit");
  };

  return (
    <li className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-[0_1px_2px_rgba(13,31,22,0.05)] sm:p-6" aria-labelledby={`${id}-title`}>
      <div id={`${id}-title`}><Heading pitch={pitch} /></div>
      <Request pitch={pitch} />

      {pitch.match_rationale && (
        <div className="flex gap-3 rounded-xl bg-[#eaf5ee] p-4">
          <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-[#0a6a32]" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-[#0d3d20]">Why we thought of you</p>
            <p className="text-[0.95rem] leading-relaxed text-stone-800">{pitch.match_rationale}</p>
          </div>
        </div>
      )}

      {mode === "edit" && (
        <>
          <Field id={`${id}-text`} label="Your quote" hint="This is what we would send in your name. Edit the wording if you'd like.">
            <Textarea id={`${id}-text`} className={cn(textareaClass, "min-h-40 border-stone-300 leading-relaxed")} value={text} maxLength={10000}
              onChange={(e) => { setText(e.target.value); setSaved(null); }} aria-describedby={`${id}-text-hint`} />
          </Field>
          {textDirty && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" className={secondaryButton} onClick={saveText} disabled={busy !== null || text.trim() === ""}>
                {busy === "text" ? "Saving..." : "Save my edit"}
              </Button>
              <button type="button" className="min-h-10 text-sm font-medium text-stone-700 underline underline-offset-2" onClick={() => setText(pitch.draft_text ?? "")}>Undo my edit</button>
            </div>
          )}
          {saved === "text" && !textDirty && <Status error={null} saved />}

          <Field id={`${id}-notes`} label="Add your own notes or quote" hint="Anything you want us to know or add. Optional.">
            <Textarea id={`${id}-notes`} className={cn(textareaClass, "min-h-24 border-stone-300")} value={notes} maxLength={10000}
              onChange={(e) => { setNotes(e.target.value); setSaved(null); }} aria-describedby={`${id}-notes-hint`} />
          </Field>
          {notesDirty && (
            <Button type="button" variant="outline" className={secondaryButton} onClick={saveNotes} disabled={busy !== null}>
              {busy === "notes" ? "Saving..." : "Save my notes"}
            </Button>
          )}
          {saved === "notes" && !notesDirty && <Status error={null} saved />}
          <Status error={error} saved={false} />

          <div className="flex flex-col gap-3 border-t border-stone-200 pt-5 sm:flex-row">
            <Button type="button" className={cn(primaryButton, "text-base sm:min-w-44")} onClick={toConfirm} disabled={busy !== null || text.trim() === ""}>
              <Check className="mr-2 h-5 w-5" aria-hidden="true" />
              Approve
            </Button>
            <Button type="button" variant="outline" className={cn(secondaryButton, "text-base")} onClick={() => { setError(null); setMode("decline"); }} disabled={busy !== null}>
              Not for me
            </Button>
          </div>
        </>
      )}

      {mode === "confirm" && (
        <div className="space-y-4 rounded-xl border-2 border-[#0a7d3b] bg-[#f6fbf8] p-4 sm:p-5" role="group" aria-label="Confirm your approval">
          <div className="space-y-1">
            <p className="text-base font-semibold text-stone-900">Please read this once more</p>
            <p className="text-[0.95rem] text-stone-700">This is exactly what we will submit. We will submit this in your name.</p>
          </div>
          <blockquote className="max-h-72 overflow-auto whitespace-pre-line border-l-4 border-[#0a7d3b] bg-white py-3 pl-4 pr-3 text-[1.02rem] leading-relaxed text-stone-900">
            {pitch.draft_text}
          </blockquote>
          <Field id={`${id}-name`} label="Type your full name to approve">
            <Input id={`${id}-name`} className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={200} />
          </Field>
          <Status error={error} saved={false} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="button" className={cn(primaryButton, "text-base")} onClick={approve} disabled={busy !== null || name.trim().length < 2}>
              {busy === "approve" ? "One moment..." : "Approve and send it in my name"}
            </Button>
            <Button type="button" variant="outline" className={secondaryButton} onClick={() => { setMode("edit"); setError(null); }} disabled={busy !== null}>
              Go back
            </Button>
          </div>
        </div>
      )}

      {mode === "decline" && (
        <div className="space-y-4 rounded-xl border border-stone-300 bg-stone-50 p-4 sm:p-5" role="group" aria-label="Not for me">
          <p className="text-base font-semibold text-stone-900">Not for you? That's fine.</p>
          <Field id={`${id}-reason`} label="Tell us why (optional)" hint="It helps us choose better matches next time.">
            <Textarea id={`${id}-reason`} className={cn(textareaClass, "min-h-20 border-stone-300")} value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Status error={error} saved={false} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="button" className={cn(primaryButton, "text-base")} onClick={decline} disabled={busy !== null}>
              {busy === "decline" ? "One moment..." : "Decline this one"}
            </Button>
            <Button type="button" variant="outline" className={secondaryButton} onClick={() => { setMode("edit"); setError(null); }} disabled={busy !== null}>Cancel</Button>
          </div>
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Pitches that are not waiting on the expert: a simple timeline                                */
/* ------------------------------------------------------------------------------------------ */

interface Step { label: string; at?: string; done: boolean; current?: boolean }

function stepsFor(p: PortalPitch): Step[] {
  const rank: Record<string, number> = { preparing: 0, needs_approval: 1, approved: 2, submitted: 3, selected: 4, published: 5 };
  const r = rank[p.stage] ?? 0;
  const out: Step[] = [
    { label: "We're preparing it", done: r >= 0 },
    { label: "Waiting for you", done: r >= 2, current: r === 1 },
    { label: p.approved_by_standing_permission ? "Approved under your standing permission" : "You approved it", at: fmt(p.approved_at), done: r >= 2 },
    { label: "Submitted", at: fmt(p.submitted_at), done: r >= 3 },
    { label: "Selected", at: r >= 4 ? fmt(p.outcome_recorded_at) : "", done: r >= 4 },
    { label: "Published", at: r >= 5 ? fmt(p.outcome_recorded_at) : "", done: r >= 5 },
  ];
  return out.filter((s, i) => i !== 1 || r <= 1);
}

function Timeline({ pitch }: { pitch: PortalPitch }) {
  const steps = stepsFor(pitch);
  const firstUndone = steps.findIndex((s) => !s.done);
  return (
    <ol className="space-y-2" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-start gap-3">
          <span aria-hidden="true" className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white",
            s.done ? "bg-[#0a7d3b]" : i === firstUndone ? "border-2 border-[#0a7d3b] bg-white" : "border-2 border-stone-300 bg-white")}>
            {s.done && <Check className="h-3.5 w-3.5" />}
          </span>
          <p className={cn("min-w-0 text-[0.95rem]", s.done ? "font-medium text-stone-900" : i === firstUndone ? "font-medium text-stone-800" : "text-stone-600")}>
            {s.label}
            {s.at ? <span className="font-normal text-stone-600">, {s.at}</span> : null}
            <span className="sr-only">{s.done ? " (done)" : i === firstUndone ? " (next)" : " (not yet)"}</span>
          </p>
        </li>
      ))}
    </ol>
  );
}

function ProgressCard({ pitch }: { pitch: PortalPitch }) {
  const preparing = pitch.stage === "preparing";
  const link = safeHref(pitch.placement_url);
  return (
    <li className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-[0_1px_2px_rgba(13,31,22,0.05)] sm:p-6">
      <Heading pitch={pitch} />
      {preparing ? (
        <p className="rounded-xl bg-stone-50 p-4 text-[0.95rem] text-stone-800">We're preparing something for you. It will show up here for your approval when it is ready.</p>
      ) : (
        <Request pitch={pitch} compact />
      )}
      {!preparing && pitch.draft_text && (
        <details>
          <summary className="inline-flex min-h-10 cursor-pointer items-center text-sm font-medium text-[#0a6a32] underline underline-offset-2">See the wording</summary>
          <blockquote className="mt-2 whitespace-pre-line border-l-4 border-stone-300 pl-4 text-[0.95rem] leading-relaxed text-stone-800">{pitch.draft_text}</blockquote>
        </details>
      )}
      <Timeline pitch={pitch} />
      {pitch.stage === "published" && link && (
        <a href={link} target="_blank" rel="noopener noreferrer nofollow"
          className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg bg-[#0a7d3b] px-4 text-sm font-semibold text-white hover:bg-[#086a32] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a7d3b] focus-visible:ring-offset-2">
          <Newspaper className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">Read it live</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </li>
  );
}

function ClosedCard({ pitch }: { pitch: PortalPitch }) {
  const byOutlet = pitch.declined_by === "outlet";
  const text = pitch.stage === "expired" ? "The outlet did not take it up in time." : byOutlet ? "The outlet chose someone else this time." : "You said this one is not for you.";
  return (
    <li className="rounded-xl border border-stone-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[0.95rem] font-medium text-stone-900">{pitch.outlet ?? "An opportunity"}</p>
        <p className="text-sm text-stone-600">{KIND_LABELS[pitch.kind ?? "other"] ?? "Opportunity"}</p>
      </div>
      <p className="text-sm text-stone-700">{text}{pitch.declined_by === "expert" && pitch.decline_reason ? ` Your reason: "${pitch.decline_reason}"` : ""}</p>
    </li>
  );
}

function Group({ title, count, description, children }: { title: string; count: number; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-xl font-semibold tracking-tight text-stone-900">{title}</h2>
        <span className="rounded-full bg-stone-200 px-2 text-sm font-medium text-stone-800">{count}</span>
      </div>
      {description && <p className="max-w-prose text-[0.95rem] text-stone-600">{description}</p>}
      <ul className="space-y-4">{children}</ul>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The tab                                                                                      */
/* ------------------------------------------------------------------------------------------ */

export function ApprovalsPanel({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void }) {
  const [pitches, setPitches] = useState<PortalPitch[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped when the wording changed under the expert: the cards start again from what the server now holds.
  const [epoch, setEpoch] = useState(0);

  const load = useCallback(async (restart = false) => {
    try {
      const out = await call<{ pitches: PortalPitch[]; waiting_count?: number }>("list_pitches");
      setPitches(out.pitches ?? []);
      if (restart) setEpoch((e) => e + 1);
      setFailed(false);
      if (typeof out.waiting_count === "number" && out.waiting_count !== profile.waiting_count) onProfile({ ...profile, waiting_count: out.waiting_count });
    } catch {
      setFailed(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call]);

  useEffect(() => { void load(); }, [load]);

  const changed = (p: PortalPitch, waiting: number | null) => {
    setNotice(null);
    setPitches((list) => (list ?? []).map((x) => (x.id === p.id ? p : x)));
    if (waiting !== null && waiting !== profile.waiting_count) onProfile({ ...profile, waiting_count: waiting });
  };
  const stale = (message: string) => { setNotice(message); void load(true); };

  if (pitches === null) {
    return (
      <Panel title="Approvals" description="Everything that needs your OK before it goes out in your name.">
        {failed ? (
          <div className="space-y-3">
            <p role="alert" className="text-[0.95rem] font-medium text-red-700">We could not load your approvals.</p>
            <Button type="button" variant="outline" className={secondaryButton} onClick={() => void load()}>Try again</Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-stone-600">One moment...</p>
        )}
      </Panel>
    );
  }

  const waiting = pitches.filter((p) => p.stage === "needs_approval");
  const inProgress = pitches.filter((p) => ["preparing", "approved", "submitted", "selected"].includes(p.stage));
  const published = pitches.filter((p) => p.stage === "published");
  const closed = pitches.filter((p) => ["declined", "expired"].includes(p.stage));

  if (pitches.length === 0) {
    return (
      <Panel title="Approvals" description="Everything that needs your OK before it goes out in your name.">
        <Empty icon={Inbox} title="Nothing is waiting for your approval">
          When we find an opportunity that fits your expertise, it will appear here for your approval.
        </Empty>
      </Panel>
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h2 className="text-2xl font-semibold tracking-tight text-stone-900">Approvals</h2>
        <p className="max-w-prose text-[0.95rem] text-stone-600">Nothing goes out in your name until you approve it here.</p>
      </div>
      {notice && (
        <div role="alert" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="text-[0.95rem]">{notice}</p>
        </div>
      )}
      {waiting.length > 0 ? (
        <Group title="Needs your approval" count={waiting.length}>
          {waiting.map((p) => <DecisionCard key={`${p.id}:${epoch}`} pitch={p} call={call} onChanged={changed} onStale={stale} />)}
        </Group>
      ) : (
        <Empty icon={FileCheck2} title="Nothing needs your approval right now">We will tell you here when something does.</Empty>
      )}
      {inProgress.length > 0 && <Group title="In progress" count={inProgress.length}>{inProgress.map((p) => <ProgressCard key={p.id} pitch={p} />)}</Group>}
      {published.length > 0 && <Group title="Published" count={published.length} description="Where you have been quoted.">{published.map((p) => <ProgressCard key={p.id} pitch={p} />)}</Group>}
      {closed.length > 0 && <Group title="Not going ahead" count={closed.length}>{closed.map((p) => <ClosedCard key={p.id} pitch={p} />)}</Group>}
    </div>
  );
}
