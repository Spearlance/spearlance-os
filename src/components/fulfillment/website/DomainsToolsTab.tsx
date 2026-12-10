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
import { ExternalAddress } from "../shared/DetailPanel";
import { RecordTable, type Column } from "../shared/RecordTable";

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

/** Domains, the tools the team uses for this client, and who at the client can approve what. No passwords are ever shown. */
export function DomainsToolsTab({ data, today = todayISO() }: { data: WebsiteManagementRaw; today?: string }) {
  return (
    <div className="space-y-8">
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
        />
      </Block>

      {data.contacts.length > 0 && (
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
          />
        </Block>
      )}
    </div>
  );
}
