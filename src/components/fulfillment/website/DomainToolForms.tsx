import { useState } from "react";
import { z } from "zod";
import {
  ACCESS_STATUSES,
  ACCOUNT_ROLES,
  ACCOUNT_ROLE_LABELS,
  APPROVAL_AUTHORITIES,
  AUTO_RENEWAL,
  CONTACT_STATUSES,
  PLATFORMS,
  changedValues,
  dateChange,
  expectedVersion,
  filledValues,
  idList,
  optionalDate,
  optionalEmail,
  optionalText,
  options,
  requiredText,
  requiredUrl,
  splitLines,
} from "@/lib/fulfillment/edits";
import {
  APPROVAL_AUTHORITY_LABELS,
  AUTO_RENEWAL_LABELS,
  PLATFORM_LABELS,
  TOOL_ACCESS_LABELS,
  type ContactRow,
  type DomainAccountRow,
  type DomainRow,
  type ToolRow,
} from "@/lib/fulfillment/website";
import { EditDialog } from "../shared/edit/EditDialog";
import type { FieldSpec } from "../shared/edit/fields";

type Close = (open: boolean) => void;
const NO_SECRETS = "Never put a password, key or recovery code in any field. This record holds no credentials.";

/* ------------------------------------------------------------------ */
/* Domains                                                             */
/* ------------------------------------------------------------------ */

const MAX_NAMESERVERS = 13;
const domainSchema = z.object({
  domain: z.string().trim().min(3, "Enter the domain, for example example.com.").max(300, "Keep this to 300 characters or fewer."),
  is_primary: z.boolean(),
  domain_registrar: optionalText(120),
  dns_provider: optionalText(120),
  hosting_provider: optionalText(120),
  nameservers: z
    .string()
    .refine((v) => splitLines(v).length <= MAX_NAMESERVERS, `List ${MAX_NAMESERVERS} nameservers or fewer.`)
    .refine((v) => splitLines(v).every((ns) => ns.length >= 3 && ns.length <= 253), "Each nameserver must be 3 to 253 characters."),
  domain_auto_renewal: z.string(),
  expiry_date: optionalDate,
});
type DomainValues = z.infer<typeof domainSchema>;

const DOMAIN_FIELDS: FieldSpec<DomainValues>[] = [
  {
    name: "domain",
    label: "Domain",
    kind: "text",
    max: 300,
    wide: true,
    placeholder: "example.com",
    description: "A leading \"https://\", \"www.\" or a path is removed.",
  },
  { name: "domain_registrar", label: "Registrar", kind: "text", max: 120 },
  { name: "dns_provider", label: "DNS provider", kind: "text", max: 120 },
  { name: "hosting_provider", label: "Hosting provider", kind: "text", max: 120 },
  { name: "domain_auto_renewal", label: "Auto-renewal", kind: "select", options: options(AUTO_RENEWAL, AUTO_RENEWAL_LABELS), emptyLabel: "Not set" },
  { name: "expiry_date", label: "Expires on", kind: "date", description: "Leave empty when the date is not known." },
  { name: "nameservers", label: "Nameservers", kind: "textarea", rows: 3, description: "One on each line." },
  {
    name: "is_primary",
    label: "This is the client's main domain",
    kind: "checkbox",
    description: "Only one domain can be the main one.",
  },
];

/** Records a domain the client uses, or corrects one. It changes nothing at any registrar or DNS provider. */
export function DomainForm({ onOpenChange, domain }: { onOpenChange: Close; domain?: DomainRow }) {
  const [opened] = useState(domain);
  const [initial] = useState<DomainValues>(() => ({
    domain: domain?.domain ?? "",
    is_primary: domain?.is_primary ?? false,
    domain_registrar: domain?.domain_registrar ?? "",
    dns_provider: domain?.dns_provider ?? "",
    hosting_provider: domain?.hosting_provider ?? "",
    nameservers: (domain?.domain_nameservers ?? []).join("\n"),
    domain_auto_renewal: domain?.domain_auto_renewal ?? "",
    expiry_date: domain?.expiry_date ?? "",
  }));

  const toInput = (values: DomainValues) => {
    if (!opened) {
      const { nameservers, is_primary, ...rest } = values;
      const list = splitLines(nameservers);
      return {
        ...filledValues(rest),
        ...(list.length > 0 ? { domain_nameservers: list } : {}),
        ...(is_primary ? { is_primary: true } : {}),
      };
    }
    const { nameservers, expiry_date, ...changes } = changedValues(initial, values);
    if (changes.domain_auto_renewal === "") delete changes.domain_auto_renewal;
    const before = splitLines(initial.nameservers);
    const after = splitLines(values.nameservers);
    const input = {
      ...changes,
      ...(nameservers !== undefined && before.join("\n") !== after.join("\n") ? { domain_nameservers: after } : {}),
      ...dateChange(expiry_date, "expiry_date", "clear_expiry"),
    };
    if (Object.keys(input).length === 0) return null;
    return { domain_id: opened.id, ...input, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit domain" : "Add domain"}
      description="This is a record only. It changes nothing at the registrar or the DNS provider, and it does not mark the domain as verified."
      operation="save_domain"
      schema={domainSchema}
      defaultValues={initial}
      fields={DOMAIN_FIELDS}
      toInput={toInput}
      caution={NO_SECRETS}
      saved={opened ? "Domain saved." : "Domain added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add domain"}
    />
  );
}

const accountsSchema = z
  .object({
    registrar: idList(20, "accounts"),
    dns: idList(20, "accounts"),
    hosting: idList(20, "accounts"),
    other: idList(20, "accounts"),
  })
  .refine((v) => v.registrar.length + v.dns.length + v.hosting.length + v.other.length <= 20, {
    path: ["other"],
    message: "Link 20 accounts or fewer in total.",
  });
type AccountsValues = z.infer<typeof accountsSchema>;

/** Says which of the client's tool accounts holds the domain's registration, DNS and hosting. */
export function DomainAccountsForm({
  onOpenChange,
  domain,
  tools,
  accounts,
}: {
  onOpenChange: Close;
  domain: DomainRow;
  tools: ToolRow[];
  accounts: DomainAccountRow[];
}) {
  const [opened] = useState(domain);
  const [initial] = useState<AccountsValues>(() => {
    const ids = (role: string) => accounts.filter((a) => a.domain_id === domain.id && a.account_role === role).map((a) => a.tool_id);
    return { registrar: ids("registrar"), dns: ids("dns"), hosting: ids("hosting"), other: ids("other") };
  });
  const toolOptions = tools.map((t) => ({ value: t.id, label: t.name }));

  const fields: FieldSpec<AccountsValues>[] = ACCOUNT_ROLES.map((role) => ({
    name: role,
    label: `${ACCOUNT_ROLE_LABELS[role]} account`,
    kind: "multi" as const,
    options: toolOptions,
    emptyText: "No tools are recorded for this client. Add the account under Tools and accounts first.",
  }));

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title="Set linked accounts"
      description={`Which tool accounts hold ${opened.domain}. Saving replaces the whole list.`}
      operation="set_domain_accounts"
      schema={accountsSchema}
      defaultValues={initial}
      fields={fields}
      toInput={(values) =>
        Object.keys(changedValues(initial, values)).length === 0
          ? null
          : {
              domain_id: opened.id,
              accounts: ACCOUNT_ROLES.flatMap((role) => values[role].map((tool_id) => ({ tool_id, account_role: role }))),
            }
      }
      saved="Linked accounts saved."
      submitLabel="Save linked accounts"
    />
  );
}

/* ------------------------------------------------------------------ */
/* Tools and accounts                                                  */
/* ------------------------------------------------------------------ */

const toolSchema = z.object({
  name: requiredText(120, "Enter the tool's name."),
  category: requiredText(60, "Say what the tool is used for, for example analytics."),
  url: requiredUrl,
  owner: optionalText(120),
  tool_account_id: optionalText(200),
  tool_access_status: z.string(),
  website_execution_platform: z.string(),
  description: optionalText(2000),
  tool_permissions: optionalText(500),
});
type ToolValues = z.infer<typeof toolSchema>;

/** Records a tool or account the team works in for the client, or corrects one. No credentials, ever. */
export function ToolForm({ onOpenChange, tool }: { onOpenChange: Close; tool?: ToolRow }) {
  const [opened] = useState(tool);
  const [initial] = useState<ToolValues>(() => ({
    name: tool?.name ?? "",
    category: tool?.category ?? "",
    url: tool?.url ?? "",
    owner: tool?.owner ?? "",
    tool_account_id: tool?.tool_account_id ?? "",
    tool_access_status: tool?.tool_access_status ?? "",
    website_execution_platform: tool?.website_execution_platform ?? "",
    description: "",
    tool_permissions: "",
  }));

  const fields: FieldSpec<ToolValues>[] = [
    { name: "name", label: "Tool", kind: "text", max: 120 },
    { name: "category", label: "Used for", kind: "text", max: 60, placeholder: "analytics" },
    { name: "url", label: "Sign-in or home address", kind: "url", max: 2000, wide: true },
    { name: "owner", label: "Account owner", kind: "text", max: 120, description: "The client, the agency or a named person." },
    { name: "tool_account_id", label: "Account ID", kind: "text", max: 200, description: "The account or property number. Not a secret." },
    {
      name: "tool_access_status",
      label: "Access",
      kind: "select",
      options: options(ACCESS_STATUSES, TOOL_ACCESS_LABELS),
      emptyLabel: "Not set",
      description: "\"Revoked\" retires the record. Nothing is deleted.",
    },
    {
      name: "website_execution_platform",
      label: "Website platform",
      kind: "select",
      options: options(PLATFORMS, PLATFORM_LABELS),
      emptyLabel: "Not a website platform",
      description: "Only for the platform the website is built on.",
    },
    // The list of tools does not return these two, so they can be written when adding but not corrected here yet.
    ...(opened
      ? []
      : ([
          { name: "tool_permissions", label: "What access the agency has", kind: "text", max: 500, wide: true },
          { name: "description", label: "Description", kind: "textarea", max: 2000 },
        ] satisfies FieldSpec<ToolValues>[])),
  ];

  const toInput = (values: ToolValues) => {
    if (!opened) return filledValues(values);
    const { description: _d, tool_permissions: _p, ...editable } = values;
    const { description: _bd, tool_permissions: _bp, ...before } = initial;
    const changes = changedValues(before, editable);
    if (changes.tool_access_status === "") delete changes.tool_access_status;
    if (Object.keys(changes).length === 0) return null;
    // The list of tools carries no version, so this save cannot check for a newer change.
    return { tool_id: opened.id, ...changes, ...expectedVersion((opened as { updated_at?: string | null }).updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit tool or account" : "Add tool or account"}
      operation="save_tool"
      schema={toolSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      caution={NO_SECRETS}
      saved={opened ? "Tool saved." : "Tool added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add tool"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Client contacts                                                     */
/* ------------------------------------------------------------------ */

const contactSchema = z.object({
  full_name: requiredText(200, "Enter the person's name."),
  client_contact_role: optionalText(120),
  client_contact_email: optionalEmail,
  phone: optionalText(40),
  approval_authority: z.string(),
  status: z.string(),
  is_primary: z.boolean(),
  notes: optionalText(2000),
  mark_verified: z.boolean(),
});
type ContactValues = z.infer<typeof contactSchema>;

/** Adds a person at the client or corrects their details, including what they can approve. */
export function ContactForm({ onOpenChange, contact }: { onOpenChange: Close; contact?: ContactRow }) {
  const [opened] = useState(contact);
  const [initial] = useState<ContactValues>(() => ({
    full_name: contact?.full_name ?? "",
    client_contact_role: contact?.client_contact_role ?? "",
    client_contact_email: contact?.client_contact_email ?? "",
    phone: contact?.phone ?? "",
    approval_authority: contact?.approval_authority ?? "none",
    status: contact?.status ?? "active",
    is_primary: contact?.is_primary ?? false,
    notes: contact?.notes ?? "",
    mark_verified: false,
  }));

  const fields: FieldSpec<ContactValues>[] = [
    { name: "full_name", label: "Name", kind: "text", max: 200 },
    { name: "client_contact_role", label: "Role", kind: "text", max: 120 },
    { name: "client_contact_email", label: "Email", kind: "email", max: 254 },
    { name: "phone", label: "Phone", kind: "text", max: 40 },
    {
      name: "approval_authority",
      label: "What they can approve",
      kind: "select",
      options: options(APPROVAL_AUTHORITIES, APPROVAL_AUTHORITY_LABELS),
      description: "Set this only to what the client has told you this person may approve.",
    },
    {
      name: "status",
      label: "Status",
      kind: "select",
      options: options(CONTACT_STATUSES, { active: "Active", former: "Former" }),
      description: "\"Former\" archives the contact. Nothing is deleted.",
    },
    { name: "notes", label: "Note", kind: "textarea", max: 2000, rows: 2 },
    { name: "is_primary", label: "This is the main contact", kind: "checkbox" },
    {
      name: "mark_verified",
      label: "I confirmed these details with the client just now",
      kind: "checkbox",
      description: "Leave this unticked unless you checked them yourself. Saving alone never marks a contact as verified.",
    },
  ];

  const toInput = (values: ContactValues) => {
    const { mark_verified, ...rest } = values;
    const verified = mark_verified ? { mark_verified: true } : {};
    if (!opened) {
      const { is_primary, ...text } = rest;
      return { ...filledValues(text), ...(is_primary ? { is_primary: true } : {}), ...verified };
    }
    const { mark_verified: _was, ...before } = initial;
    const changes = changedValues(before, rest);
    if (Object.keys(changes).length === 0 && !mark_verified) return null;
    return { contact_id: opened.id, ...changes, ...verified, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit contact" : "Add contact"}
      description="A person at the client and what they can approve. Every change is recorded in the contact's history."
      operation="save_client_contact"
      schema={contactSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Contact saved." : "Contact added."}
      submitLabel={opened ? "Save changes" : "Add contact"}
    />
  );
}
