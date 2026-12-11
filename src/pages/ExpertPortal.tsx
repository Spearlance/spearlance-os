import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  COVERAGE_LABELS,
  CREDENTIAL_STATUSES,
  CREDENTIAL_TYPES,
  MEMBERSHIP_STATUSES,
  PASSWORD_MAX,
  PASSWORD_MIN,
  PERMISSION_LABELS,
  PERMISSION_STATUS_LABELS,
  PROFILE_LINK_TYPES,
  PortalError,
  RELATIONSHIPS,
  REVIEW_LABEL,
  labelOf,
  portalCall,
  safeHref,
  type PortalCredential,
  type PortalMembership,
  type PortalProfile,
  type PortalProfileLink,
  type PortalSession,
} from "@/lib/expertPortal";

/**
 * The expert's private approvals page, at /expert#<link token>. Public: no login, no sidebar, no
 * Supabase session and none of the app's Supabase client. Two factors: the link (from the address
 * fragment, which a browser never sends to any server) and a password. Everything the page knows
 * about the token and the session lives in memory only; nothing is written to storage or cookies,
 * so a reload asks for the password again.
 */

type Stage = "loading" | "gone" | "setup" | "signin" | "app";
type Call = <T = Record<string, unknown>>(action: string, fields?: Record<string, unknown>) => Promise<T>;

const FIELD_NAMES: Record<string, string> = {
  role_title: "role", short_bio: "short bio", long_bio: "longer bio", headshot_url: "headshot address", preferred_topics: "topics",
  availability_notes: "availability", credential_name: "name", issuer: "issuer", credential_number: "credential number", credential_type: "type",
  credential_status: "status", issued_date: "date issued", expiry_date: "expiry date", evidence_url: "proof link", organization: "organization",
  relationship_type: "relationship", membership_status: "status", platform_name: "name", profile_type: "type", profile_url: "address", password: "password",
};

export function describeError(e: unknown): string {
  if (!(e instanceof PortalError)) return "Something went wrong. Please try again.";
  switch (e.failure) {
    case "invalid": {
      const names = e.fields.map((f) => FIELD_NAMES[f] ?? "").filter(Boolean);
      return names.length ? `Please check: ${[...new Set(names)].join(", ")}.` : "Please check what you entered and try again.";
    }
    case "rate_limited": return "You have made a lot of changes in a short time. Please wait a little and try again.";
    case "locked": return "Too many tries. Sign-in is paused for 15 minutes. Please try again later, or contact your Spearlance contact.";
    case "invalid_credentials": return "That did not work. Check the details and try again.";
    default: return "Something went wrong. Please try again.";
  }
}

const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Status({ error, saved }: { error: string | null; saved: boolean }) {
  return (
    <div aria-live="polite" className="min-h-5 text-sm">
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!error && saved && <p className="text-green-700">Saved.</p>}
    </div>
  );
}

function ReviewBadge({ review }: { review: "confirmed" | "awaiting_review" }) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${review === "confirmed" ? "border-green-300 bg-green-50 text-green-800" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
      {REVIEW_LABEL[review]}
    </span>
  );
}

function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="min-h-screen bg-muted/30 px-4 py-8 sm:py-12">
      <div className={`mx-auto w-full space-y-6 ${wide ? "max-w-3xl" : "max-w-md"}`}>{children}</div>
    </main>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Sign-in and first-time setup                                                                */
/* ------------------------------------------------------------------------------------------ */

function GoneScreen() {
  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle>This link is no longer active</CardTitle>
          <CardDescription>
            The link may have been replaced, or it may not be quite right. Please contact your Spearlance contact and they will send you a new one.
          </CardDescription>
        </CardHeader>
      </Card>
    </Shell>
  );
}

function SignInScreen({ mode, onDone, token }: { mode: "setup" | "signin"; token: string; onDone: (s: PortalSession) => void }) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setup = mode === "setup";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setup) {
      if (password.length < PASSWORD_MIN) return setError(`Choose a password of at least ${PASSWORD_MIN} characters.`);
      if (password.length > PASSWORD_MAX) return setError(`Choose a password of at most ${PASSWORD_MAX} characters.`);
      if (password !== again) return setError("The two passwords do not match.");
    }
    setBusy(true);
    try {
      const out = setup
        ? await portalCall<PortalSession>("set_password", { setup_code: code.trim(), password }, token)
        : await portalCall<PortalSession>("sign_in", { password }, token);
      onDone(out);
    } catch (err) {
      if (err instanceof PortalError && err.failure === "invalid" && err.fields.includes("password")) {
        setError(`Choose a password of ${PASSWORD_MIN} or more characters that does not contain your name or the setup code.`);
      } else {
        setError(describeError(err));
      }
      if (err instanceof PortalError && err.failure === "not_found") onDone({ session: "", expires_at: "" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle>{setup ? "Welcome. Let's set up your page" : "Sign in to your expert page"}</CardTitle>
          <CardDescription>
            {setup
              ? "Enter the setup code your Spearlance contact sent you, then choose a password. You will use this password each time you open this page."
              : "Enter your password to open your page. For your security you will be asked for your password each visit."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4" noValidate>
            {setup && (
              <Field id="setup-code" label="Setup code" hint="Ten letters and numbers. It can be used once.">
                <Input id="setup-code" autoComplete="off" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} maxLength={40} required />
              </Field>
            )}
            <Field id="password" label={setup ? "Choose a password" : "Password"} hint={setup ? `At least ${PASSWORD_MIN} characters. A few words in a row works well.` : undefined}>
              <Input id="password" type="password" autoComplete={setup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} maxLength={PASSWORD_MAX} required />
            </Field>
            {setup && (
              <Field id="password-again" label="Type the password again">
                <Input id="password-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} maxLength={PASSWORD_MAX} required />
              </Field>
            )}
            <Status error={error} saved={false} />
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "One moment..." : setup ? "Set password and continue" : "Sign in"}
            </Button>
          </form>
        </CardContent>
      </Card>
      <p className="text-center text-xs text-muted-foreground">This page is private to you. Never share the link, the setup code or your password.</p>
    </Shell>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Sections                                                                                    */
/* ------------------------------------------------------------------------------------------ */

type ProfileField = "role_title" | "short_bio" | "long_bio" | "preferred_topics" | "availability_notes" | "headshot_url";
const ALL_FIELDS: ProfileField[] = ["role_title", "short_bio", "long_bio", "preferred_topics", "availability_notes", "headshot_url"];

function ProfileForm({ profile, call, onProfile, fields = ALL_FIELDS, submitLabel = "Save", onSaved }: {
  profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void; fields?: ProfileField[]; submitLabel?: string; onSaved?: () => void;
}) {
  const d = profile.details;
  const [role, setRole] = useState(profile.expert.role_title ?? "");
  const [shortBio, setShortBio] = useState(d.short_bio ?? "");
  const [longBio, setLongBio] = useState(d.long_bio ?? "");
  const [topics, setTopics] = useState(d.preferred_topics.join(", "));
  const [availability, setAvailability] = useState(d.availability_notes ?? "");
  const [headshot, setHeadshot] = useState(d.headshot_url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const show = (f: ProfileField) => fields.includes(f);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const patch: Record<string, unknown> = {};
    if (show("role_title")) patch.role_title = role.trim();
    if (show("short_bio")) patch.short_bio = shortBio.trim();
    if (show("long_bio")) patch.long_bio = longBio.trim();
    if (show("preferred_topics")) patch.preferred_topics = topics.split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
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
    <form onSubmit={submit} className="space-y-4" noValidate>
      {show("role_title") && (
        <Field id="role-title" label="Your role or title" hint="For example: Owner and licensed roofer.">
          <Input id="role-title" value={role} onChange={(e) => setRole(e.target.value)} maxLength={200} />
        </Field>
      )}
      {show("short_bio") && (
        <Field id="short-bio" label="Short bio" hint={`A few sentences, up to 600 characters (${shortBio.length} so far).`}>
          <Textarea id="short-bio" rows={4} value={shortBio} onChange={(e) => setShortBio(e.target.value)} maxLength={600} />
        </Field>
      )}
      {show("long_bio") && (
        <Field id="long-bio" label="Longer bio" hint="Your story, your experience and what makes you the right person to ask.">
          <Textarea id="long-bio" rows={8} value={longBio} onChange={(e) => setLongBio(e.target.value)} maxLength={20000} />
        </Field>
      )}
      {show("preferred_topics") && (
        <Field id="topics" label="Topics you can speak to" hint="Separate with commas. Up to 20.">
          <Textarea id="topics" rows={3} value={topics} onChange={(e) => setTopics(e.target.value)} />
        </Field>
      )}
      {show("availability_notes") && (
        <Field id="availability" label="When you are available" hint="For example: weekday mornings, or not available in July.">
          <Textarea id="availability" rows={3} value={availability} onChange={(e) => setAvailability(e.target.value)} maxLength={2000} />
        </Field>
      )}
      {show("headshot_url") && (
        <Field id="headshot" label="Headshot web address" hint="A full address starting with https://, to a photo of you.">
          <Input id="headshot" type="url" inputMode="url" value={headshot} onChange={(e) => setHeadshot(e.target.value)} maxLength={2000} placeholder="https://" />
        </Field>
      )}
      <Status error={error} saved={saved} />
      <Button type="submit" disabled={busy}>{busy ? "Saving..." : submitLabel}</Button>
    </form>
  );
}

function RecordForm({ children, onSubmit, onCancel, busy, error, label }: {
  children: ReactNode; onSubmit: () => void; onCancel: () => void; busy: boolean; error: string | null; label: string;
}) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4 rounded-md border bg-background p-4" noValidate aria-label={label}>
      {children}
      <Status error={error} saved={false} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function useRecordSave(call: Call, action: string, onProfile: (p: PortalProfile) => void, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (id: string | null, data: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const out = await call<{ profile: PortalProfile }>(action, { id, data });
      onProfile(out.profile);
      onClose();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, save };
}

function CredentialForm({ initial, call, onProfile, onClose }: { initial: PortalCredential | null; call: Call; onProfile: (p: PortalProfile) => void; onClose: () => void }) {
  const [name, setName] = useState(initial?.credential_name ?? "");
  const [issuer, setIssuer] = useState(initial?.issuer ?? "");
  const [type, setType] = useState(initial?.credential_type ?? "certification");
  const [status, setStatus] = useState(initial?.credential_status ?? "active");
  const [number, setNumber] = useState(initial?.credential_number ?? "");
  const [issued, setIssued] = useState(initial?.issued_date ?? "");
  const [expiry, setExpiry] = useState(initial?.expiry_date ?? "");
  const [proof, setProof] = useState(initial?.evidence_url ?? "");
  const { busy, error, save } = useRecordSave(call, "save_credential", onProfile, onClose);
  return (
    <RecordForm label={initial ? "Edit credential" : "Add a credential"} busy={busy} error={error} onCancel={onClose}
      onSubmit={() => save(initial?.id ?? null, {
        credential_name: name.trim(), issuer: issuer.trim(), credential_type: type, credential_status: status,
        credential_number: number.trim(), issued_date: issued, expiry_date: expiry, evidence_url: proof.trim(),
      })}>
      <Field id="cred-name" label="Name of the licence, certification or award"><Input id="cred-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} /></Field>
      <Field id="cred-issuer" label="Who issued it"><Input id="cred-issuer" value={issuer} onChange={(e) => setIssuer(e.target.value)} maxLength={200} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="cred-type" label="Kind">
          <select id="cred-type" className={selectClass} value={type} onChange={(e) => setType(e.target.value)}>
            {CREDENTIAL_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field id="cred-status" label="Where it stands" hint="You can mark one Expired. Nothing is ever deleted.">
          <select id="cred-status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            {CREDENTIAL_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field id="cred-issued" label="Date issued"><Input id="cred-issued" type="date" value={issued} onChange={(e) => setIssued(e.target.value)} /></Field>
        <Field id="cred-expiry" label="Expires on"><Input id="cred-expiry" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
      </div>
      <Field id="cred-number" label="Number or ID (optional)"><Input id="cred-number" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={120} /></Field>
      <Field id="cred-proof" label="Link that shows it (optional)" hint="A public page where it can be checked, starting with https://">
        <Input id="cred-proof" type="url" inputMode="url" value={proof} onChange={(e) => setProof(e.target.value)} maxLength={2000} placeholder="https://" />
      </Field>
    </RecordForm>
  );
}

function MembershipForm({ initial, call, onProfile, onClose }: { initial: PortalMembership | null; call: Call; onProfile: (p: PortalProfile) => void; onClose: () => void }) {
  const [org, setOrg] = useState(initial?.organization ?? "");
  const [rel, setRel] = useState(initial?.relationship_type ?? "member");
  const [status, setStatus] = useState(initial?.membership_status ?? "active");
  const { busy, error, save } = useRecordSave(call, "save_membership", onProfile, onClose);
  return (
    <RecordForm label={initial ? "Edit membership" : "Add a membership"} busy={busy} error={error} onCancel={onClose}
      onSubmit={() => save(initial?.id ?? null, { organization: org.trim(), relationship_type: rel, membership_status: status })}>
      <Field id="mem-org" label="Organization"><Input id="mem-org" value={org} onChange={(e) => setOrg(e.target.value)} maxLength={200} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="mem-rel" label="Your relationship">
          <select id="mem-rel" className={selectClass} value={rel} onChange={(e) => setRel(e.target.value)}>
            {RELATIONSHIPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field id="mem-status" label="Where it stands" hint="You can mark one Lapsed. Nothing is ever deleted.">
          <select id="mem-status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            {MEMBERSHIP_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      </div>
    </RecordForm>
  );
}

function LinkForm({ initial, call, onProfile, onClose }: { initial: PortalProfileLink | null; call: Call; onProfile: (p: PortalProfile) => void; onClose: () => void }) {
  const [name, setName] = useState(initial?.platform_name ?? "");
  const [type, setType] = useState(initial?.profile_type ?? "professional");
  const [url, setUrl] = useState(initial?.profile_url ?? "");
  const { busy, error, save } = useRecordSave(call, "save_profile_url", onProfile, onClose);
  return (
    <RecordForm label={initial ? "Edit profile link" : "Add a profile link"} busy={busy} error={error} onCancel={onClose}
      onSubmit={() => save(initial?.id ?? null, { platform_name: name.trim(), profile_type: type, profile_url: url.trim() })}>
      <Field id="link-name" label="Where is it" hint="For example: LinkedIn, or your company bio page."><Input id="link-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} /></Field>
      <Field id="link-type" label="Kind">
        <select id="link-type" className={selectClass} value={type} onChange={(e) => setType(e.target.value)}>
          {PROFILE_LINK_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
      <Field id="link-url" label="Web address" hint="A full address starting with https://">
        <Input id="link-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={2000} placeholder="https://" />
      </Field>
    </RecordForm>
  );
}

function ItemRow({ title, detail, review, href, onEdit, editLabel }: { title: string; detail: string; review: "confirmed" | "awaiting_review"; href?: string; onEdit: () => void; editLabel: string }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 rounded-md border bg-background p-3">
      <div className="min-w-0 space-y-1">
        <p className="break-words text-sm font-medium">{title}</p>
        <p className="break-words text-sm text-muted-foreground">{detail}</p>
        {href && <a className="break-all text-sm text-primary underline" href={href} target="_blank" rel="noopener noreferrer nofollow">{href}</a>}
        <ReviewBadge review={review} />
      </div>
      <Button type="button" size="sm" variant="outline" onClick={onEdit} aria-label={editLabel}>Edit</Button>
    </li>
  );
}

function Records<T extends { id: string }>({ title, intro, items, empty, addLabel, render, form }: {
  title?: string; intro?: string; items: T[]; empty: string; addLabel: string;
  render: (item: T, edit: () => void) => ReactNode;
  form: (initial: T | null, close: () => void) => ReactNode;
}) {
  const [editing, setEditing] = useState<{ item: T | null } | null>(null);
  return (
    <div className="space-y-3">
      {title && <h3 className="text-sm font-semibold">{title}</h3>}
      {intro && <p className="text-sm text-muted-foreground">{intro}</p>}
      {items.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : <ul className="space-y-2">{items.map((it) => <Fragment key={it.id}>{render(it, () => setEditing({ item: it }))}</Fragment>)}</ul>}
      {editing ? form(editing.item, () => setEditing(null)) : <Button type="button" variant="outline" onClick={() => setEditing({ item: null })}>{addLabel}</Button>}
    </div>
  );
}

function CredentialsSection({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void }) {
  return (
    <Records items={profile.credentials} empty="No licences, certifications or awards yet." addLabel="Add a credential"
      render={(c, edit) => (
        <ItemRow title={c.credential_name} review={c.review} href={safeHref(c.evidence_url)} onEdit={edit} editLabel={`Edit ${c.credential_name}`}
          detail={`${labelOf(CREDENTIAL_TYPES, c.credential_type)} from ${c.issuer}. ${labelOf(CREDENTIAL_STATUSES, c.credential_status)}${c.expiry_date ? `, expires ${c.expiry_date}` : ""}.`} />
      )}
      form={(initial, close) => <CredentialForm key={initial?.id ?? "new"} initial={initial} call={call} onProfile={onProfile} onClose={close} />} />
  );
}
function MembershipsSection({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void }) {
  return (
    <Records items={profile.memberships} empty="No memberships yet." addLabel="Add a membership"
      render={(m, edit) => (
        <ItemRow title={m.organization} review={m.review} onEdit={edit} editLabel={`Edit ${m.organization}`}
          detail={`${labelOf(RELATIONSHIPS, m.relationship_type)}. ${labelOf(MEMBERSHIP_STATUSES, m.membership_status)}.`} />
      )}
      form={(initial, close) => <MembershipForm key={initial?.id ?? "new"} initial={initial} call={call} onProfile={onProfile} onClose={close} />} />
  );
}
function LinksSection({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void }) {
  return (
    <Records items={profile.profile_links} empty="No profile links yet." addLabel="Add a profile link"
      render={(l, edit) => (
        <ItemRow title={l.platform_name} review={l.review} href={safeHref(l.profile_url)} onEdit={edit} editLabel={`Edit ${l.platform_name}`} detail={labelOf(PROFILE_LINK_TYPES, l.profile_type)} />
      )}
      form={(initial, close) => <LinkForm key={initial?.id ?? "new"} initial={initial} call={call} onProfile={onProfile} onClose={close} />} />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Onboarding: a short guided flow, every step skippable, progress saved as you go             */
/* ------------------------------------------------------------------------------------------ */

const STEPS = [
  { key: "about", title: "Your role and short bio" },
  { key: "story", title: "Your longer bio" },
  { key: "topics", title: "Topics and availability" },
  { key: "headshot", title: "Your headshot" },
  { key: "credentials", title: "Licences, certifications and awards" },
  { key: "memberships", title: "Memberships" },
  { key: "links", title: "Your profiles elsewhere" },
  { key: "submit", title: "All done?" },
] as const;

function Welcome({ profile, call, onProfile, onSubmitted }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void; onSubmitted: (p: PortalProfile) => void }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = STEPS[step];
  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1));
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await call<{ profile: PortalProfile }>("submit_onboarding", {});
      onSubmitted(out.profile);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Welcome. Tell us about your expertise</CardTitle>
        <CardDescription>
          Step {step + 1} of {STEPS.length}: {current.title}. Answer what you can. Every step can be skipped, and what you save is kept as you go.
        </CardDescription>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-label="Progress">
          <div className="h-full bg-primary" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {current.key === "about" && <ProfileForm key="about" profile={profile} call={call} onProfile={onProfile} fields={["role_title", "short_bio"]} submitLabel="Save and continue" onSaved={next} />}
        {current.key === "story" && <ProfileForm key="story" profile={profile} call={call} onProfile={onProfile} fields={["long_bio"]} submitLabel="Save and continue" onSaved={next} />}
        {current.key === "topics" && <ProfileForm key="topics" profile={profile} call={call} onProfile={onProfile} fields={["preferred_topics", "availability_notes"]} submitLabel="Save and continue" onSaved={next} />}
        {current.key === "headshot" && <ProfileForm key="headshot" profile={profile} call={call} onProfile={onProfile} fields={["headshot_url"]} submitLabel="Save and continue" onSaved={next} />}
        {current.key === "credentials" && <CredentialsSection profile={profile} call={call} onProfile={onProfile} />}
        {current.key === "memberships" && <MembershipsSection profile={profile} call={call} onProfile={onProfile} />}
        {current.key === "links" && <LinksSection profile={profile} call={call} onProfile={onProfile} />}
        {current.key === "submit" && (
          <div className="space-y-3">
            <p className="text-sm">When you submit, your Spearlance team is told you are ready and will review what you have shared. You can keep editing afterwards.</p>
            <Status error={error} saved={false} />
            <Button type="button" onClick={submit} disabled={busy}>{busy ? "Submitting..." : "Submit for review"}</Button>
          </div>
        )}
        <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
          <Button type="button" variant="ghost" onClick={() => setStep((s) => Math.max(s - 1, 0))} disabled={step === 0}>Back</Button>
          {current.key !== "submit" && <Button type="button" variant="outline" onClick={next}>{["credentials", "memberships", "links"].includes(current.key) ? "Continue" : "Skip for now"}</Button>}
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The ongoing page                                                                            */
/* ------------------------------------------------------------------------------------------ */

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Expertise({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void }) {
  const d = profile.details;
  return (
    <>
      <Section title="Your profile" description="What we use to introduce you.">
        <div className="mb-4 flex flex-wrap gap-2">
          <ReviewBadge review={profile.expert.review === "confirmed" && d.review === "confirmed" ? "confirmed" : "awaiting_review"} />
        </div>
        <ProfileForm profile={profile} call={call} onProfile={onProfile} />
      </Section>
      <Section title="Credentials" description="Licences, certifications, awards and accreditations."><CredentialsSection profile={profile} call={call} onProfile={onProfile} /></Section>
      <Section title="Memberships" description="Associations, chambers and partnerships."><MembershipsSection profile={profile} call={call} onProfile={onProfile} /></Section>
      <Section title="Profile links" description="Your public profiles, bios and listings."><LinksSection profile={profile} call={call} onProfile={onProfile} /></Section>
      <Section title="Permissions you've given" description="What you have allowed us to do. To change any of this, contact your Spearlance contact.">
        {profile.permissions.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have not given any permissions yet.</p>
        ) : (
          <ul className="space-y-2">
            {profile.permissions.map((p, i) => (
              <li key={`${p.permission_type}-${i}`} className="rounded-md border bg-background p-3 text-sm">
                <p className="font-medium">{PERMISSION_LABELS[p.permission_type] ?? p.permission_type}</p>
                <p className="text-muted-foreground">
                  {PERMISSION_STATUS_LABELS[p.status] ?? p.status}
                  {p.granted_on ? `, from ${p.granted_on}` : ""}
                  {p.expires_on ? ` until ${p.expires_on}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Featured in" description="Where you have been quoted or mentioned.">
        {profile.media_features.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing yet.</p>
        ) : (
          <ul className="space-y-2">
            {profile.media_features.map((m, i) => (
              <li key={`${m.feature_url}-${i}`} className="rounded-md border bg-background p-3 text-sm">
                <p className="font-medium">{m.publication}</p>
                <p className="text-muted-foreground">{COVERAGE_LABELS[m.coverage_type] ?? m.coverage_type}{m.published_date ? `, ${m.published_date}` : ""}</p>
                {safeHref(m.feature_url) && <a className="break-all text-primary underline" href={safeHref(m.feature_url)} target="_blank" rel="noopener noreferrer nofollow">{m.feature_url}</a>}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Approvals">
        <p className="text-sm text-muted-foreground">Nothing is waiting for your approval.</p>
      </Section>
    </>
  );
}

function AppScreen({ profile, call, onProfile, onSignOut }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void; onSignOut: () => void }) {
  // Show the guided welcome until the expert has submitted once, unless they chose to leave it for the full page.
  const [leftWelcome, setLeftWelcome] = useState(false);
  const welcome = !profile.onboarding_submitted && !leftWelcome;
  return (
    <Shell wide>
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">{profile.business_name}</p>
        <h1 className="text-2xl font-semibold">{profile.expert.name}</h1>
        <p className="text-sm text-muted-foreground">{welcome ? "Welcome to your private expert page." : "Your expertise"}</p>
      </header>
      {welcome ? (
        <>
          <Welcome profile={profile} call={call} onProfile={onProfile} onSubmitted={(p) => { onProfile(p); setLeftWelcome(true); }} />
          <div className="text-center"><Button type="button" variant="link" onClick={() => setLeftWelcome(true)}>Skip the guide and see my full page</Button></div>
        </>
      ) : (
        <Expertise profile={profile} call={call} onProfile={onProfile} />
      )}
      <Card className="border-dashed">
        <CardContent className="space-y-2 pt-6 text-sm text-muted-foreground">
          <p>This page is private to you. Anyone who has both this link and your password can edit your profile, so please do not share them.</p>
          <p>What you change is saved as coming from you and is reviewed by Spearlance before it is used. For your security you will be asked for your password each visit.</p>
          <p>If you think someone else has your link or password, contact your Spearlance contact and they will replace it.</p>
          <Button type="button" variant="outline" size="sm" onClick={onSignOut}>Sign out</Button>
        </CardContent>
      </Card>
    </Shell>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The page                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Tags that keep this page out of search results and referrers while it is open. */
function usePrivatePage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Your expert page";
    const made: HTMLMetaElement[] = [];
    for (const [name, content] of [["referrer", "no-referrer"], ["robots", "noindex, nofollow, noarchive"]] as const) {
      const m = document.createElement("meta");
      m.name = name;
      m.content = content;
      document.head.appendChild(m);
      made.push(m);
    }
    return () => {
      made.forEach((m) => m.remove());
      document.title = previousTitle;
    };
  }, []);
}

export default function ExpertPortal() {
  usePrivatePage();
  // The link token comes from the address fragment, which a browser never sends to a server.
  // It is held in memory only (a ref): not in state that is logged, not in storage, not in a cookie.
  const tokenRef = useRef<string>("");
  const sessionRef = useRef<string>("");
  const [stage, setStage] = useState<Stage>("loading");
  const [profile, setProfile] = useState<PortalProfile | null>(null);

  useEffect(() => {
    const t = window.location.hash.replace(/^#/, "").trim();
    tokenRef.current = /^[A-Za-z0-9_-]{43,128}$/.test(t) ? t : "";
    if (!tokenRef.current) return setStage("gone");
    let live = true;
    portalCall<{ state: string }>("check", {}, tokenRef.current)
      .then((r) => live && setStage(r.state === "setup_required" ? "setup" : "signin"))
      .catch(() => live && setStage("gone"));
    return () => { live = false; };
  }, []);

  const loadProfile = useCallback(async (): Promise<boolean> => {
    try {
      const out = await portalCall<{ profile: PortalProfile }>("get_profile", {}, tokenRef.current, sessionRef.current);
      setProfile(out.profile);
      setStage("app");
      return true;
    } catch (e) {
      if (e instanceof PortalError && e.failure === "not_found") setStage("gone");
      else { sessionRef.current = ""; setStage("signin"); }
      return false;
    }
  }, []);

  const call: Call = useCallback(async (action, fields = {}) => {
    try {
      return await portalCall(action, fields, tokenRef.current, sessionRef.current) as never;
    } catch (e) {
      if (e instanceof PortalError && e.failure === "not_found") setStage("gone");
      if (e instanceof PortalError && e.failure === "signin_required") { sessionRef.current = ""; setProfile(null); setStage("signin"); }
      throw e;
    }
  }, []);

  const signedIn = async (s: PortalSession) => {
    if (!s.session) return setStage("gone");
    sessionRef.current = s.session;
    await loadProfile();
  };

  const signOut = async () => {
    try { await portalCall("sign_out", {}, tokenRef.current, sessionRef.current); } catch { /* the session ends anyway */ }
    sessionRef.current = "";
    setProfile(null);
    setStage("signin");
  };

  if (stage === "loading") return <Shell><p className="text-center text-sm text-muted-foreground" role="status">One moment...</p></Shell>;
  if (stage === "gone") return <GoneScreen />;
  if (stage === "setup" || stage === "signin") return <SignInScreen mode={stage} token={tokenRef.current} onDone={signedIn} />;
  if (!profile) return <Shell><p className="text-center text-sm text-muted-foreground" role="status">One moment...</p></Shell>;
  return <AppScreen profile={profile} call={call} onProfile={setProfile} onSignOut={signOut} />;
}
