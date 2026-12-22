import { Fragment, useState, type ReactNode } from "react";
import { Award, Building2, ExternalLink, Link2, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  CREDENTIAL_STATUSES, CREDENTIAL_TYPES, MEMBERSHIP_STATUSES, PROFILE_LINK_TYPES, RELATIONSHIPS, labelOf, safeHref,
  type Call, type PortalCredential, type PortalMembership, type PortalProfile, type PortalProfileLink,
} from "@/lib/expertPortal";
import { Empty, Field, ReviewBadge, Status, describeError, fieldClass, primaryButton, secondaryButton, selectClass } from "./ui";

type OnProfile = (p: PortalProfile) => void;

/** A form that lives in a dialog. Closing it without saving changes nothing. */
function RecordDialog({ title, description, children, onClose }: { title: string; description: string; children: ReactNode; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-2xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function RecordForm({ children, onSubmit, onCancel, busy, error, label }: {
  children: ReactNode; onSubmit: () => void; onCancel: () => void; busy: boolean; error: string | null; label: string;
}) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4" noValidate aria-label={label}>
      {children}
      <Status error={error} saved={false} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" className={secondaryButton} onClick={onCancel}>Cancel</Button>
        <Button type="submit" className={primaryButton} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
      </div>
    </form>
  );
}

function useRecordSave(call: Call, action: string, onProfile: OnProfile, onClose: () => void) {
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

function CredentialForm({ initial, call, onProfile, onClose }: { initial: PortalCredential | null; call: Call; onProfile: OnProfile; onClose: () => void }) {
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
      <Field id="cred-name" label="Name of the licence, certification or award"><Input id="cred-name" className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={200} /></Field>
      <Field id="cred-issuer" label="Who issued it"><Input id="cred-issuer" className={fieldClass} value={issuer} onChange={(e) => setIssuer(e.target.value)} maxLength={200} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="cred-type" label="Kind">
          <select id="cred-type" className={selectClass} value={type} onChange={(e) => setType(e.target.value)}>
            {CREDENTIAL_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field id="cred-status" label="Where it stands">
          <select id="cred-status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            {CREDENTIAL_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field id="cred-issued" label="Date issued"><Input id="cred-issued" className={fieldClass} type="date" value={issued} onChange={(e) => setIssued(e.target.value)} /></Field>
        <Field id="cred-expiry" label="Expires on"><Input id="cred-expiry" className={fieldClass} type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
      </div>
      <p className="-mt-2 text-sm text-stone-600">Nothing is ever deleted. If one has run out, mark it Expired.</p>
      <Field id="cred-number" label="Number or ID (optional)"><Input id="cred-number" className={fieldClass} value={number} onChange={(e) => setNumber(e.target.value)} maxLength={120} /></Field>
      <Field id="cred-proof" label="Link that shows it (optional)" hint="A public page where it can be checked, starting with https://">
        <Input id="cred-proof" className={fieldClass} type="url" inputMode="url" value={proof} onChange={(e) => setProof(e.target.value)} maxLength={2000} placeholder="https://" aria-describedby="cred-proof-hint" />
      </Field>
    </RecordForm>
  );
}

function MembershipForm({ initial, call, onProfile, onClose }: { initial: PortalMembership | null; call: Call; onProfile: OnProfile; onClose: () => void }) {
  const [org, setOrg] = useState(initial?.organization ?? "");
  const [rel, setRel] = useState(initial?.relationship_type ?? "member");
  const [status, setStatus] = useState(initial?.membership_status ?? "active");
  const { busy, error, save } = useRecordSave(call, "save_membership", onProfile, onClose);
  return (
    <RecordForm label={initial ? "Edit membership" : "Add a membership"} busy={busy} error={error} onCancel={onClose}
      onSubmit={() => save(initial?.id ?? null, { organization: org.trim(), relationship_type: rel, membership_status: status })}>
      <Field id="mem-org" label="Organization"><Input id="mem-org" className={fieldClass} value={org} onChange={(e) => setOrg(e.target.value)} maxLength={200} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="mem-rel" label="Your relationship">
          <select id="mem-rel" className={selectClass} value={rel} onChange={(e) => setRel(e.target.value)}>
            {RELATIONSHIPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field id="mem-status" label="Where it stands">
          <select id="mem-status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            {MEMBERSHIP_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      </div>
      <p className="-mt-2 text-sm text-stone-600">Nothing is ever deleted. If you have left, mark it Lapsed.</p>
    </RecordForm>
  );
}

function LinkForm({ initial, call, onProfile, onClose }: { initial: PortalProfileLink | null; call: Call; onProfile: OnProfile; onClose: () => void }) {
  const [name, setName] = useState(initial?.platform_name ?? "");
  const [type, setType] = useState(initial?.profile_type ?? "professional");
  const [url, setUrl] = useState(initial?.profile_url ?? "");
  const { busy, error, save } = useRecordSave(call, "save_profile_url", onProfile, onClose);
  return (
    <RecordForm label={initial ? "Edit profile link" : "Add a profile link"} busy={busy} error={error} onCancel={onClose}
      onSubmit={() => save(initial?.id ?? null, { platform_name: name.trim(), profile_type: type, profile_url: url.trim() })}>
      <Field id="link-name" label="Where is it" hint="For example: LinkedIn, or your company bio page.">
        <Input id="link-name" className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={200} aria-describedby="link-name-hint" />
      </Field>
      <Field id="link-type" label="Kind">
        <select id="link-type" className={selectClass} value={type} onChange={(e) => setType(e.target.value)}>
          {PROFILE_LINK_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
      <Field id="link-url" label="Web address" hint="A full address starting with https://">
        <Input id="link-url" className={fieldClass} type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={2000} placeholder="https://" aria-describedby="link-url-hint" />
      </Field>
    </RecordForm>
  );
}

function ItemCard({ icon: Icon, title, detail, review, href, linkLabel = "View profile", onEdit, editLabel }: {
  icon: typeof Award; title: string; detail: string; review: "confirmed" | "awaiting_review"; href?: string; linkLabel?: string; onEdit: () => void; editLabel: string;
}) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-xl border border-stone-200 bg-white p-4">
      <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[#0a7d3b]" aria-hidden="true">
        <Icon className="h-5 w-5" />
      </span>
      <div className="col-span-3 row-start-2 min-w-0 space-y-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <p className="break-words text-base font-medium text-stone-900">{title}</p>
        <p className="break-words text-sm text-stone-600">{detail}</p>
        {href && (
          <a className="flex min-h-11 w-fit max-w-full items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-[#0a6a32] hover:bg-emerald-100" href={href} target="_blank" rel="noopener noreferrer nofollow">
            <span>{linkLabel}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        )}
        <ReviewBadge review={review} />
      </div>
      <Button type="button" size="sm" variant="outline" className="col-start-3 row-start-1 h-10 shrink-0 border-stone-300 bg-white" onClick={onEdit} aria-label={editLabel}>
        <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        Edit
      </Button>
    </li>
  );
}

function Records<T extends { id: string }>({ items, emptyIcon, emptyTitle, emptyText, addLabel, dialogTitle, dialogText, render, form }: {
  items: T[]; emptyIcon: typeof Award; emptyTitle: string; emptyText: string; addLabel: string; dialogTitle: (item: T | null) => string; dialogText: string;
  render: (item: T, edit: () => void) => ReactNode;
  form: (initial: T | null, close: () => void) => ReactNode;
}) {
  const [editing, setEditing] = useState<{ item: T | null } | null>(null);
  return (
    <div className="space-y-4">
      {items.length === 0 ? (
        <Empty icon={emptyIcon} title={emptyTitle}>{emptyText}</Empty>
      ) : (
        <ul className="space-y-3">{items.map((it) => <Fragment key={it.id}>{render(it, () => setEditing({ item: it }))}</Fragment>)}</ul>
      )}
      <Button type="button" variant="outline" className={secondaryButton} onClick={() => setEditing({ item: null })}>
        <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
        {addLabel}
      </Button>
      {editing && (
        <RecordDialog title={dialogTitle(editing.item)} description={dialogText} onClose={() => setEditing(null)}>
          {form(editing.item, () => setEditing(null))}
        </RecordDialog>
      )}
    </div>
  );
}

export function CredentialsList({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: OnProfile }) {
  return (
    <Records items={profile.credentials} emptyIcon={Award} emptyTitle="No credentials yet"
      emptyText="Add the licences, certifications and awards that show you know your trade." addLabel="Add a credential"
      dialogTitle={(c) => (c ? "Edit credential" : "Add a credential")}
      dialogText="Your Spearlance team checks what you add before it is used."
      render={(c, edit) => (
        <ItemCard icon={Award} title={c.credential_name} review={c.review} href={safeHref(c.evidence_url)}
          linkLabel={c.credential_type === "licence" ? (c.review === "confirmed" ? "View verified license" : "View license") : "View supporting document"} onEdit={edit} editLabel={`Edit ${c.credential_name}`}
          detail={`${c.credential_type === "licence" ? "License" : labelOf(CREDENTIAL_TYPES, c.credential_type)}${c.credential_number ? ` #${c.credential_number}` : ""} from ${c.issuer}. ${labelOf(CREDENTIAL_STATUSES, c.credential_status)}${c.expiry_date ? `, expires ${new Date(c.expiry_date + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}` : ""}.`} />
      )}
      form={(initial, close) => <CredentialForm key={initial?.id ?? "new"} initial={initial} call={call} onProfile={onProfile} onClose={close} />} />
  );
}

export function MembershipsList({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: OnProfile }) {
  return (
    <Records items={profile.memberships} emptyIcon={Building2} emptyTitle="No memberships yet"
      emptyText="Add the associations, chambers and partnerships you belong to." addLabel="Add a membership"
      dialogTitle={(m) => (m ? "Edit membership" : "Add a membership")}
      dialogText="Your Spearlance team checks what you add before it is used."
      render={(m, edit) => (
        <ItemCard icon={Building2} title={m.organization} review={m.review} onEdit={edit} editLabel={`Edit ${m.organization}`}
          detail={`${labelOf(RELATIONSHIPS, m.relationship_type)}. ${labelOf(MEMBERSHIP_STATUSES, m.membership_status)}.`} />
      )}
      form={(initial, close) => <MembershipForm key={initial?.id ?? "new"} initial={initial} call={call} onProfile={onProfile} onClose={close} />} />
  );
}

export function LinksList({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: OnProfile }) {
  return (
    <Records items={profile.profile_links} emptyIcon={Link2} emptyTitle="No profile links yet"
      emptyText="Add the places people can find you online: LinkedIn, a company bio page, a directory listing." addLabel="Add a profile link"
      dialogTitle={(l) => (l ? "Edit profile link" : "Add a profile link")}
      dialogText="Your Spearlance team checks what you add before it is used."
      render={(l, edit) => (
        <ItemCard icon={Link2} title={l.platform_name} review={l.review} href={safeHref(l.profile_url)} onEdit={edit} editLabel={`Edit ${l.platform_name}`} detail={labelOf(PROFILE_LINK_TYPES, l.profile_type)} />
      )}
      form={(initial, close) => <LinkForm key={initial?.id ?? "new"} initial={initial} call={call} onProfile={onProfile} onClose={close} />} />
  );
}
