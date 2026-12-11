import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { todayISO } from "@/lib/fulfillment/modules";
import { NOT_RECORDED, formatDate, humanize, relativeDays, verificationLabel } from "@/lib/fulfillment/records";
import {
  approvalAuthorityLabel,
  autoRenewalLabel,
  expiryInfo,
  platformLabel,
  toolAccessLabel,
  type ContactRow,
  type DomainRow,
  type ToolRow,
  type WebsiteManagementRaw,
} from "@/lib/fulfillment/website";
import { formatDateTime } from "@/lib/fulfillment/work";
import { TonePill, VerificationBadge, type Tone } from "../shared/badges";
import { ACCOUNT_ROLE_LABELS } from "@/lib/fulfillment/edits";
import { labelFrom } from "@/lib/fulfillment/records";
import { DetailPanel, ExternalAddress, Field, Fields, None, Section } from "../shared/DetailPanel";
import { useEditScope } from "../shared/edit/scope";
import { AddButton, EditActions, EditButton, RecordTools } from "../shared/edit/RecordTools";
import { RecordTable, type Column } from "../shared/RecordTable";
import { ContactForm, DomainAccountsForm, DomainForm, ToolForm } from "./DomainToolForms";

const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;
const orMuted = (value: string | null | undefined, missing = NOT_RECORDED) => (value ? value : muted(missing));

function domainColumns(today: string): Column<DomainRow>[] {
  return [
    { key: "domain", label: "Domain", className: "min-w-[12rem]", cell: (d) => d.domain, sort: (d) => d.domain },
    { key: "primary", label: "Main domain", cell: (d) => (d.is_primary ? "Yes" : "No"), sort: (d) => (d.is_primary ? 0 : 1), csv: (d) => d.is_primary },
    { key: "registrar", label: "Registrar", cell: (d) => orMuted(d.domain_registrar), sort: (d) => d.domain_registrar },
    { key: "dns", label: "DNS", cell: (d) => orMuted(d.dns_provider), sort: (d) => d.dns_provider },
    { key: "hosting", label: "Hosting", cell: (d) => orMuted(d.hosting_provider), sort: (d) => d.hosting_provider },
    {
      key: "nameservers",
      label: "Nameservers",
      className: "min-w-[12rem]",
      cell: (d) =>
        d.domain_nameservers && d.domain_nameservers.length > 0 ? (
          <ul>
            {d.domain_nameservers.map((ns) => (
              <li key={ns} className="break-all">
                {ns}
              </li>
            ))}
          </ul>
        ) : (
          muted(NOT_RECORDED)
        ),
      csv: (d) => (d.domain_nameservers ?? []).join(" "),
    },
    { key: "renewal", label: "Auto-renewal", cell: (d) => autoRenewalLabel(d.domain_auto_renewal), sort: (d) => d.domain_auto_renewal },
    {
      key: "expiry",
      label: "Expires",
      cell: (d) => {
        const info = expiryInfo(d.expiry_date, today);
        if (!info) return muted("Not recorded");
        return (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {formatDate(info.date)}
            {info.soon && (
              <TonePill tone={info.expired ? "red" : "amber"} icon={CalendarClock}>
                {info.expired ? `Expired ${relativeDays(info.days)}` : `Soon: ${relativeDays(info.days)}`}
              </TonePill>
            )}
          </span>
        );
      },
      sort: (d) => d.expiry_date,
    },
    {
      key: "verification",
      label: "Verification",
      cell: (d) => <VerificationBadge status={d.verification_status} />,
      sort: (d) => verificationLabel(d.verification_status),
    },
  ];
}

const ACCESS_TONES: Record<string, Tone> = { active: "green", pending: "amber", revoked: "red", unknown: "dashed" };

const TOOL_COLUMNS: Column<ToolRow>[] = [
  { key: "name", label: "Tool", className: "min-w-[12rem]", cell: (t) => t.name, sort: (t) => t.name },
  { key: "category", label: "Used for", cell: (t) => (t.category ? humanize(t.category) : muted(NOT_RECORDED)), sort: (t) => t.category },
  { key: "owner", label: "Account owner", cell: (t) => orMuted(t.owner), sort: (t) => t.owner },
  { key: "account", label: "Account ID", cell: (t) => orMuted(t.tool_account_id), sort: (t) => t.tool_account_id },
  {
    key: "access",
    label: "Access",
    cell: (t) => <TonePill tone={ACCESS_TONES[t.tool_access_status ?? "unknown"] ?? "neutral"}>{toolAccessLabel(t.tool_access_status)}</TonePill>,
    sort: (t) => toolAccessLabel(t.tool_access_status),
  },
  { key: "platform", label: "Website platform", cell: (t) => (t.website_execution_platform ? platformLabel(t.website_execution_platform) : muted("Not a website platform")), sort: (t) => t.website_execution_platform },
  { key: "verified", label: "Last verified", cell: (t) => (t.last_verified_at ? formatDateTime(t.last_verified_at) : muted("Never")), sort: (t) => t.last_verified_at },
  {
    key: "url",
    label: "Address",
    className: "min-w-[12rem] max-w-[20rem]",
    cell: (t) => (t.url ? <ExternalAddress url={t.url} /> : muted(NOT_RECORDED)),
    sort: (t) => t.url,
  },
];

const CONTACT_COLUMNS: Column<ContactRow>[] = [
  {
    key: "name",
    label: "Name",
    className: "min-w-[10rem]",
    cell: (c) => (
      <>
        {c.full_name}
        {c.is_primary && <span className="ml-1.5 text-xs font-normal text-muted-foreground">Main contact</span>}
        {c.status === "former" && <span className="ml-1.5 text-xs font-normal text-muted-foreground">Former</span>}
      </>
    ),
    sort: (c) => c.full_name,
  },
  { key: "role", label: "Role", cell: (c) => orMuted(c.client_contact_role), sort: (c) => c.client_contact_role },
  { key: "email", label: "Email", cell: (c) => (c.client_contact_email ? <span className="break-all">{c.client_contact_email}</span> : muted(NOT_RECORDED)), sort: (c) => c.client_contact_email },
  { key: "phone", label: "Phone", cell: (c) => orMuted(c.phone), sort: (c) => c.phone },
  { key: "authority", label: "What they can approve", cell: (c) => approvalAuthorityLabel(c.approval_authority), sort: (c) => approvalAuthorityLabel(c.approval_authority) },
];

function Block({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="space-y-1">
        <h3 id={id} className="text-base font-semibold">
          {title}
        </h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

type OpenForm =
  | { kind: "domain" | "tool" | "contact"; id: string | null }
  | { kind: "domain-accounts"; id: string }
  | null;

/**
 * Domains, the tools the team uses for this client, and who at the client can
 * approve what. No passwords are ever shown or stored. People on the team can
 * add and correct each kind of record; a row then opens its details.
 */
export function DomainsToolsTab({ data, today = todayISO() }: { data: WebsiteManagementRaw; today?: string }) {
  const { canEdit } = useEditScope();
  const [form, setForm] = useState<OpenForm>(null);
  const close = (open: boolean) => !open && setForm(null);
  const accounts = data.domainAccounts ?? [];
  const toolName = new Map(data.tools.map((t) => [t.id, t.name]));

  const domainDetail = (d: DomainRow, onClose: () => void) => {
    const linked = accounts.filter((a) => a.domain_id === d.id);
    return (
      <DetailPanel eyebrow="Selected domain" title={d.domain} onClose={onClose} badges={<VerificationBadge status={d.verification_status} />}>
        <EditActions>
          <EditButton label="Edit domain" onClick={() => setForm({ kind: "domain", id: d.id })} />
          <EditButton label="Set linked accounts" onClick={() => setForm({ kind: "domain-accounts", id: d.id })} />
        </EditActions>
        <Section title={`Linked accounts (${linked.length})`}>
          {linked.length === 0 ? (
            <None>No tool account is linked to this domain.</None>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {linked.map((a) => (
                <li key={`${a.tool_id}:${a.account_role}`} className="break-words">
                  {labelFrom(ACCOUNT_ROLE_LABELS, a.account_role)}: {toolName.get(a.tool_id) ?? NOT_RECORDED}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <RecordTools recordType="client_domain" recordId={d.id} status={d.verification_status} lastVerifiedAt={d.last_verified_at} />
      </DetailPanel>
    );
  };

  const toolDetail = (t: ToolRow, onClose: () => void) => (
    <DetailPanel eyebrow="Selected tool or account" title={t.name} onClose={onClose}>
      <EditActions>
        <EditButton label="Edit tool" onClick={() => setForm({ kind: "tool", id: t.id })} />
      </EditActions>
      <Section title="Details">
        <Fields>
          <Field label="Used for">{t.category ? humanize(t.category) : NOT_RECORDED}</Field>
          <Field label="Access">{toolAccessLabel(t.tool_access_status)}</Field>
          <Field label="Account owner">{t.owner || NOT_RECORDED}</Field>
          <Field label="Account ID">{t.tool_account_id || NOT_RECORDED}</Field>
          <Field label="Address" wide>
            <ExternalAddress url={t.url} />
          </Field>
        </Fields>
      </Section>
      <RecordTools
        recordType="tool"
        recordId={t.id}
        status={(t as { verification_status?: string | null }).verification_status}
        lastVerifiedAt={t.last_verified_at}
      />
    </DetailPanel>
  );

  const contactDetail = (c: ContactRow, onClose: () => void) => (
    <DetailPanel eyebrow="Selected contact" title={c.full_name} onClose={onClose}>
      <EditActions>
        <EditButton label="Edit contact" onClick={() => setForm({ kind: "contact", id: c.id })} />
      </EditActions>
      <Section title="Details">
        <Fields>
          <Field label="Role">{c.client_contact_role || NOT_RECORDED}</Field>
          <Field label="What they can approve">{approvalAuthorityLabel(c.approval_authority)}</Field>
          <Field label="Email">{c.client_contact_email || NOT_RECORDED}</Field>
          <Field label="Phone">{c.phone || NOT_RECORDED}</Field>
          <Field label="Details last confirmed">{c.last_verified_at ? formatDateTime(c.last_verified_at) : "Never"}</Field>
          <Field label="Note" wide>
            {c.notes || NOT_RECORDED}
          </Field>
        </Fields>
      </Section>
      <RecordTools recordType="client_contact" recordId={c.id} />
    </DetailPanel>
  );

  const editing = <T extends { id: string }>(kind: NonNullable<OpenForm>["kind"], rows: T[]) =>
    form?.kind === kind && form.id ? rows.find((row) => row.id === form.id) : undefined;
  const editingDomain = editing("domain", data.domains);
  const accountsDomain = editing("domain-accounts", data.domains);
  const editingTool = editing("tool", data.tools);
  const editingContact = editing("contact", data.contacts);

  return (
    <div className="space-y-8">
      {form?.kind === "domain" && (form.id === null || editingDomain) && <DomainForm domain={editingDomain} onOpenChange={close} />}
      {accountsDomain && <DomainAccountsForm domain={accountsDomain} tools={data.tools} accounts={accounts} onOpenChange={close} />}
      {form?.kind === "tool" && (form.id === null || editingTool) && <ToolForm tool={editingTool} onOpenChange={close} />}
      {form?.kind === "contact" && (form.id === null || editingContact) && (
        <ContactForm contact={editingContact} onOpenChange={close} />
      )}

      <Block
        id="website-domains-title"
        title="Domains"
        description="Who holds each domain and when it runs out. A domain that expires in under 30 days is marked."
      >
        <RecordTable
          name="Domains"
          rows={data.domains}
          getId={(d) => d.id}
          columns={domainColumns(today)}
          exportable
          emptyText="No domains have been recorded for this client yet."
          toolbar={<AddButton label="Add domain" onClick={() => setForm({ kind: "domain", id: null })} />}
          detailLabel="Domain details"
          detail={canEdit ? domainDetail : undefined}
        />
      </Block>

      <Block
        id="website-tools-title"
        title="Tools and accounts"
        description="The accounts the team works in for this client. Passwords and keys are not stored or shown here."
      >
        <RecordTable
          name="Tools and accounts"
          rows={data.tools}
          getId={(t) => t.id}
          columns={TOOL_COLUMNS}
          exportable
          emptyText="No tools have been recorded for this client yet."
          toolbar={<AddButton label="Add tool or account" onClick={() => setForm({ kind: "tool", id: null })} />}
          detailLabel="Tool details"
          detail={canEdit ? toolDetail : undefined}
        />
      </Block>

      {(data.contacts.length > 0 || canEdit) && (
        <Block
          id="website-contacts-title"
          title="Client contacts"
          description="People at the client and what each of them can approve."
        >
          <RecordTable
            name="Client contacts"
            rows={data.contacts}
            getId={(c) => c.id}
            columns={CONTACT_COLUMNS}
            emptyText="No contacts have been recorded for this client yet."
            toolbar={<AddButton label="Add contact" onClick={() => setForm({ kind: "contact", id: null })} />}
            detailLabel="Contact details"
            detail={canEdit ? contactDetail : undefined}
          />
        </Block>
      )}
    </div>
  );
}
