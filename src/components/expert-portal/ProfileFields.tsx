import { useState, type FormEvent, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Call, PortalProfile } from "@/lib/expertPortal";
import { Field, Status, describeError, fieldClass, primaryButton, textareaClass } from "./ui";

export type ProfileField = "role_title" | "short_bio" | "long_bio" | "preferred_topics" | "availability_notes" | "headshot_url";
export const ALL_PROFILE_FIELDS: ProfileField[] = ["role_title", "short_bio", "long_bio", "preferred_topics", "availability_notes", "headshot_url"];

const TOPIC_MAX = 20;
const TOPIC_LENGTH = 100;
const SHORT_BIO_MAX = 600;

/** Topics as chips: type one and press Enter or a comma. Each can be removed. */
function TopicsInput({ topics, onChange }: { topics: string[]; onChange: (t: string[]) => void }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const parts = raw.split(/[,\n]/).map((t) => t.trim().slice(0, TOPIC_LENGTH)).filter(Boolean);
    if (parts.length === 0) return;
    const next = [...topics];
    for (const p of parts) if (next.length < TOPIC_MAX && !next.some((t) => t.toLowerCase() === p.toLowerCase())) next.push(p);
    onChange(next);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && text === "" && topics.length > 0) {
      onChange(topics.slice(0, -1));
    }
  };
  return (
    <div className="space-y-3">
      {topics.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Your topics">
          {topics.map((t) => (
            <li key={t} className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 py-1 pl-3 pr-1 text-sm text-emerald-950">
              {t}
              <button
                type="button"
                aria-label={`Remove topic ${t}`}
                onClick={() => onChange(topics.filter((x) => x !== t))}
                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a7d3b]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id="topics"
          className={fieldClass}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => add(text)}
          maxLength={TOPIC_LENGTH}
          disabled={topics.length >= TOPIC_MAX}
          placeholder={topics.length >= TOPIC_MAX ? "You have added the most topics we can keep" : "For example: roof repair"}
          aria-describedby="topics-hint"
        />
        <Button type="button" variant="outline" className="h-11 shrink-0 border-stone-300 bg-white" onClick={() => add(text)} disabled={!text.trim() || topics.length >= TOPIC_MAX}>
          Add
        </Button>
      </div>
    </div>
  );
}

/**
 * The text parts of the profile. `fields` picks which parts show, so the tabs and the first-visit guide use the very
 * same form. Saving sends only the fields shown.
 */
export function ProfileForm({ profile, call, onProfile, fields = ALL_PROFILE_FIELDS, submitLabel = "Save", onSaved }: {
  profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void; fields?: ProfileField[]; submitLabel?: string; onSaved?: () => void;
}) {
  const d = profile.details;
  const [role, setRole] = useState(profile.expert.role_title ?? "");
  const [shortBio, setShortBio] = useState(d.short_bio ?? "");
  const [longBio, setLongBio] = useState(d.long_bio ?? "");
  const [topics, setTopics] = useState<string[]>(d.preferred_topics ?? []);
  const [availability, setAvailability] = useState(d.availability_notes ?? "");
  const [headshot, setHeadshot] = useState(d.headshot_url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const show = (f: ProfileField) => fields.includes(f);
  const touch = () => setSaved(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const patch: Record<string, unknown> = {};
    if (show("role_title")) patch.role_title = role.trim();
    if (show("short_bio")) patch.short_bio = shortBio.trim();
    if (show("long_bio")) patch.long_bio = longBio.trim();
    if (show("preferred_topics")) patch.preferred_topics = topics;
    if (show("availability_notes")) patch.availability_notes = availability.trim();
    if (show("headshot_url")) patch.headshot_url = headshot.trim();
    setBusy(true);
    try {
      const out = await call<{ profile: PortalProfile }>("update_profile", { patch });
      onProfile(out.profile);
      setSaved(true);
      onSaved?.();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {show("role_title") && (
        <Field id="role-title" label="Your role or title" hint="For example: Owner and licensed roofer.">
          <Input id="role-title" className={fieldClass} value={role} onChange={(e) => { setRole(e.target.value); touch(); }} maxLength={200} aria-describedby="role-title-hint" />
        </Field>
      )}
      {show("short_bio") && (
        <Field id="short-bio" label="Short bio" hint={<>A few sentences that introduce you. <span aria-live="off">{shortBio.length} / {SHORT_BIO_MAX}</span></>}>
          <Textarea id="short-bio" className={textareaClass} rows={4} value={shortBio} onChange={(e) => { setShortBio(e.target.value); touch(); }} maxLength={SHORT_BIO_MAX} aria-describedby="short-bio-hint" />
        </Field>
      )}
      {show("long_bio") && (
        <Field id="long-bio" label="Longer bio" hint="Your story, your experience and what makes you the right person to ask.">
          <Textarea id="long-bio" className={textareaClass} rows={8} value={longBio} onChange={(e) => { setLongBio(e.target.value); touch(); }} maxLength={20000} aria-describedby="long-bio-hint" />
        </Field>
      )}
      {show("preferred_topics") && (
        <Field id="topics" label="Topics you can speak to" hint={`Type a topic and press Enter. Up to ${TOPIC_MAX}.`}>
          <TopicsInput topics={topics} onChange={(t) => { setTopics(t); touch(); }} />
        </Field>
      )}
      {show("availability_notes") && (
        <Field id="availability" label="When you are available" hint="For example: weekday mornings, or not available in July.">
          <Textarea id="availability" className={textareaClass} rows={3} value={availability} onChange={(e) => { setAvailability(e.target.value); touch(); }} maxLength={2000} aria-describedby="availability-hint" />
        </Field>
      )}
      {show("headshot_url") && (
        <details className="group rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3" open={headshot !== ""}>
          <summary className="cursor-pointer text-[0.95rem] font-medium text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a7d3b]">
            Or paste a link instead
          </summary>
          <div className="mt-3">
            <Field id="headshot" label="Photo link" hint="Only if your photo is already online. A full address starting with https://">
              <Input id="headshot" className={fieldClass} type="url" inputMode="url" value={headshot} onChange={(e) => { setHeadshot(e.target.value); touch(); }} maxLength={2000} placeholder="https://" aria-describedby="headshot-hint" />
            </Field>
          </div>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" className={primaryButton} disabled={busy}>{busy ? "Saving..." : submitLabel}</Button>
        <Status error={error} saved={saved} />
      </div>
    </form>
  );
}
