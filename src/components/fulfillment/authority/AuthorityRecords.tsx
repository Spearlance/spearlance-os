import { useMemo, useState, type ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { LinkedTasksState } from "@/hooks/useLinkedTasks";
import {
  CREDENTIAL_STATUS_LABELS,
  ENTITY_STATUS_LABELS,
  ENTITY_TYPE_LABELS,
  GRAPH_STATE_LABELS,
  LINK_QUALITY_LABELS,
  LINK_TYPE_LABELS,
  LISTING_STATUS_LABELS,
  MEMBERSHIP_STATUS_LABELS,
  NAP_STATUS_LABELS,
  OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGE_LABELS,
  OPPORTUNITY_TYPE_LABELS,
  RESPONSE_STATUS_LABELS,
  REVIEW_FLAG_LABELS,
  REVIEW_PLATFORM_LABELS,
  SAMEAS_LABELS,
  formatMonth,
  isClearedToPublish,
  mapsClaimedLabel,
  metricLabel,
  publicationPermissionLabel,
  ratingLabel,
  type AuthorityMapRaw,
  type AuthorityReview,
  type BacklinkRow,
  type BaselineRow,
  type CitationRow,
  type CredentialRow,
  type EntityRow,
  type MapsListingRow,
  type MediaFeatureRow,
  type MembershipRow,
  type OpportunityRow,
  type ProfileRow,
  type ProjectRow,
  type ReviewRow,
} from "@/lib/fulfillment/authority";
import { formatDateTime } from "@/lib/fulfillment/work";
import { KIND_LABELS, PROVIDERS, PROVIDER_LABELS } from "@/lib/fulfillment/pitches";
import {
  NOT_RECORDED,
  formatDate,
  formatNumber,
  humanize,
  labelFrom,
  verificationLabel,
} from "@/lib/fulfillment/records";
import { TonePill, VerificationBadge, type Tone } from "../shared/badges";
import {
  DetailPanel,
  ExternalAddress,
  Field,
  Fields,
  Provenance,
  Section,
  type ProvenanceLike,
} from "../shared/DetailPanel";
import type { HistoryType } from "@/lib/fulfillment/edits";
import { AddButton, EditActions, EditButton, RecordTools } from "../shared/edit/RecordTools";
import { LinkedTasks } from "../shared/LinkedTasks";
import { RecordTable, type Column, type TableFilter } from "../shared/RecordTable";
import { optionsFrom } from "@/lib/fulfillment/records";
import { EntityForm, OpportunityForm, ProfileForm } from "./AuthorityForms";
import { CredentialForm, MediaFeatureEditForm, MembershipForm, MediaFeatureForm } from "./experts/ExpertForms";

const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;
const orMuted = (value: string | null | undefined, missing = NOT_RECORDED) => (value ? value : muted(missing));
const address = (value: string | null | undefined) => (value ? <span className="break-all">{value}</span> : muted(NOT_RECORDED));

type AuthoritySource = ProvenanceLike & { aiReview?: AuthorityReview };

function AuthorityVerification({ record }: { record: AuthoritySource }) {
  return record.aiReview
    ? <TonePill tone="sky">{GRAPH_STATE_LABELS.ai_verified}</TonePill>
    : <VerificationBadge status={record.verification_status} />;
}

function AuthorityProvenance({ record }: { record: AuthoritySource }) {
  const review = record.aiReview;
  if (!review) return <Provenance record={record} />;
  return (
    <Section title="Where this came from">
      <Fields>
        <Field label="AI source check">{formatDateTime(review.reviewedAt)}</Field>
        <Field label="Last human check">{record.last_verified_at ? formatDateTime(record.last_verified_at) : "None"}</Field>
        <Field label="What was checked" wide>{review.reviewNote}</Field>
        <Field label="Source">{verificationLabel(record.verification_status)}</Field>
        <Field label="First recorded">{formatDate(record.first_discovered_on)}</Field>
        <Field label="Evidence" wide><ExternalAddress url={review.evidenceUrl} /></Field>
      </Fields>
    </Section>
  );
}

const VERIFICATION: Column<AuthoritySource> = {
  key: "verification",
  label: "Verification",
  cell: (row) => <AuthorityVerification record={row} />,
  sort: (row) => row.aiReview ? GRAPH_STATE_LABELS.ai_verified : verificationLabel(row.verification_status),
};

const STAGE_TONES: Record<string, Tone> = {
  proposed: "dashed",
  approved: "sky",
  in_progress: "amber",
  won: "green",
  lost: "neutral",
  dismissed: "neutral",
};

export function OpportunityStageBadge({ stage }: { stage: string }) {
  return (
    <TonePill tone={STAGE_TONES[stage] ?? "neutral"} className={stage === "proposed" ? "border-dotted italic" : undefined}>
      {labelFrom(OPPORTUNITY_STAGE_LABELS, stage)}
    </TonePill>
  );
}

/** Only a granted permission is green. Everything else, including "not confirmed", reads as not cleared. */
export function PublicationPermissionBadge({ permission }: { permission: string | null | undefined }) {
  return (
    <TonePill tone={isClearedToPublish(permission) ? "green" : permission === "denied" ? "red" : "amber"}>
      {publicationPermissionLabel(permission)}
    </TonePill>
  );
}

interface RecordTab<T> {
  value: string;
  label: string;
  /** Singular, for the detail panel: "Selected profile". */
  noun: string;
  rows: T[];
  getId: (row: T) => string;
  title: (row: T) => string;
  columns: Column<T>[];
  searchText: (row: T) => string;
  filters?: TableFilter<T>[];
  initialSort?: { key: string; direction: "asc" | "desc" };
  /** Label and value pairs for the detail panel. A pair with `true` third takes the full width. */
  fields: (row: T) => [string, ReactNode, boolean?][];
  badges?: (row: T) => ReactNode;
  note?: (row: T) => ReactNode;
  after?: (row: T) => ReactNode;
  provenance: (row: T) => AuthoritySource;
  emptyText: string;
  /** A sentence above the table. */
  intro?: string;
  /** Gives the detail panel its verification control and history. Left out for records that have neither. */
  recordType?: HistoryType;
  /** The form that adds a record of this kind, and the label of its button. */
  addLabel?: string;
  add?: (close: (open: boolean) => void) => ReactNode;
  /** The form that corrects one record of this kind. */
  edit?: (row: T, close: (open: boolean) => void) => ReactNode;
}

function RecordTabContent<T>({ tab }: { tab: RecordTab<T> }) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = editingId ? tab.rows.find((row) => tab.getId(row) === editingId) : undefined;
  return (
    <div className="space-y-3">
      {tab.intro && <p className="text-sm text-muted-foreground">{tab.intro}</p>}
      {adding && tab.add?.(setAdding)}
      {editing && tab.edit?.(editing, (open) => !open && setEditingId(null))}
      <RecordTable
        name={tab.label}
        toolbar={tab.add && tab.addLabel ? <AddButton label={tab.addLabel} onClick={() => setAdding(true)} /> : undefined}
        rows={tab.rows}
        getId={tab.getId}
        columns={tab.columns}
        searchText={tab.searchText}
        filters={tab.filters}
        initialSort={tab.initialSort}
        exportable
        emptyText={tab.emptyText}
        detailLabel={`${tab.noun.charAt(0).toUpperCase()}${tab.noun.slice(1)} details`}
        detail={(row, onClose) => (
          <DetailPanel
            eyebrow={`Selected ${tab.noun}`}
            title={tab.title(row)}
            onClose={onClose}
            badges={
              <>
                {tab.badges?.(row)}
                <AuthorityVerification record={tab.provenance(row)} />
              </>
            }
          >
            {tab.edit && (
              <EditActions>
                <EditButton label={`Edit ${tab.noun}`} onClick={() => setEditingId(tab.getId(row))} />
              </EditActions>
            )}
            <Section title="Details">
              {tab.note?.(row)}
              <Fields>
                {tab.fields(row).map(([label, value, wide]) => (
                  <Field key={label} label={label} wide={wide}>
                    {value === null || value === undefined || value === "" ? NOT_RECORDED : value}
                  </Field>
                ))}
              </Fields>
            </Section>
            {tab.after?.(row)}
            <AuthorityProvenance record={tab.provenance(row)} />
            {tab.recordType && (
              <RecordTools
                recordType={tab.recordType}
                recordId={tab.getId(row)}
                status={tab.provenance(row).verification_status}
                lastVerifiedAt={tab.provenance(row).last_verified_at}
              />
            )}
          </DetailPanel>
        )}
      />
    </div>
  );
}

/** Lets a list hold tabs of different row types. */
const defineTab = <T,>(tab: RecordTab<T>) => ({
  value: tab.value,
  label: tab.label,
  count: tab.rows.length,
  render: () => <RecordTabContent tab={tab} />,
});

const directories = [
  ["Google Business Profile", "google", "google maps", "gbp", "google my business"],
  ["Apple Maps", "apple business connect", "apple business"],
  ["Bing Places", "bing", "bing maps", "bing places for business"],
  ["Foursquare", "four square"], ["Yelp"], ["Better Business Bureau", "bbb"],
  ["Nextdoor"], ["Yellow Pages", "yp", "yellowpages.com"], ["Manta"],
] as const;

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

function isAwardApplication(row: OpportunityRow) {
  return row.opportunity_type === "credential" && /\bawards?\b/i.test(row.title);
}

function RequiredCitations({ data }: { data: AuthorityMapRaw }) {
  return <section className="space-y-3">
    <h3 className="font-semibold">Required citation checks</h3>
    <p className="text-sm text-muted-foreground">Based on citation records across this client. Check each location separately before planning work. An unrecorded listing may already exist.</p>
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {directories.map((names) => {
        const aliases = names.map(normalize);
        const matches = data.citations.filter((row) => aliases.includes(normalize(row.directory_platform ?? "")));
        return <li key={names[0]} className="rounded-lg border p-3 text-sm">
          <strong>{names[0]}</strong>
          {!matches.length && <p className="text-muted-foreground">Not recorded</p>}
          {matches.map((row) => <div key={row.id} className="mt-1 break-words">
            <div>{row.listed_address || row.listed_business_name}</div>
            <div>{labelFrom(LISTING_STATUS_LABELS, row.listing_status)} · {labelFrom(NAP_STATUS_LABELS, row.nap_status)}</div>
          </div>)}
        </li>;
      })}
    </ul>
  </section>;
}

const entries = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

/**
 * One tab per kind of record behind the map. Every table can be searched,
 * sorted and exported, and every row opens a detail panel. People on the
 * team can add and correct entities, profiles and opportunities, and set the
 * verification status of any record here.
 */
export function AuthorityRecords({
  data,
  linked,
  expertForms = false,
}: {
  data: AuthorityMapRaw;
  linked: LinkedTasksState;
  /** Behind the fulfillment_experts flag: adds the add and edit forms for memberships, credentials and media features. */
  expertForms?: boolean;
}) {
  const [tab, setTab] = useState("entities");

  const tabs = useMemo(() => {
    const entityName = new Map(data.entities.map((e) => [e.id, e.name]));
    const owner = (id: string | null | undefined) => (id ? (entityName.get(id) ?? NOT_RECORDED) : "The business as a whole");
    const OWNER: Column<{ entity_id: string | null }> = {
      key: "owner",
      label: "Belongs to",
      cell: (row) => owner(row.entity_id),
      sort: (row) => owner(row.entity_id),
    };

    const credential: RecordTab<CredentialRow> = {
      value: "credentials",
      label: "Credentials",
      noun: "credential",
      rows: data.credentials,
      getId: (r) => r.id,
      title: (r) => r.credential_name,
      searchText: (r) => `${r.credential_name} ${r.issuer} ${owner(r.entity_id)}`,
      columns: [
        { key: "name", label: "Credential", className: "min-w-[14rem]", cell: (r) => r.credential_name, sort: (r) => r.credential_name },
        OWNER,
        { key: "type", label: "Type", cell: (r) => humanize(r.credential_type), sort: (r) => r.credential_type },
        { key: "issuer", label: "Issued by", cell: (r) => r.issuer, sort: (r) => r.issuer },
        { key: "status", label: "Status", cell: (r) => labelFrom(CREDENTIAL_STATUS_LABELS, r.credential_status), sort: (r) => r.credential_status },
        { key: "expiry", label: "Expires", cell: (r) => (r.expiry_date ? formatDate(r.expiry_date) : muted("No expiry recorded")), sort: (r) => r.expiry_date },
        VERIFICATION,
      ],
      fields: (r) => [
        ["Belongs to", owner(r.entity_id)],
        ["Type", humanize(r.credential_type)],
        ["Issued by", r.issuer],
        ["Status", labelFrom(CREDENTIAL_STATUS_LABELS, r.credential_status)],
        ["Issued", formatDate(r.issued_date)],
        ["Expires", r.expiry_date ? formatDate(r.expiry_date) : "No expiry recorded"],
        ["Credential number", r.credential_id],
        ...(expertForms
          ? [["Evidence", r.evidence_url ? <ExternalAddress key="ev" url={r.evidence_url} /> : null, true] as [string, ReactNode, boolean]]
          : []),
      ],
      provenance: (r) => r,
      emptyText: "No awards, licences or certifications have been recorded yet.",
      recordType: "authority_credential",
      ...(expertForms
        ? {
            addLabel: "Add credential",
            add: (close: (open: boolean) => void) => <CredentialForm entities={data.entities} onOpenChange={close} />,
            edit: (r: CredentialRow, close: (open: boolean) => void) => (
              <CredentialForm credential={r} entities={data.entities} onOpenChange={close} />
            ),
          }
        : {}),
    };

    const citation: RecordTab<CitationRow> = {
      value: "citations",
      label: "Citations",
      noun: "citation",
      rows: data.citations,
      getId: (r) => r.id,
      title: (r) => r.directory_platform,
      searchText: (r) => `${r.directory_platform} ${r.listed_business_name ?? ""} ${r.listing_url ?? ""}`,
      filters: [
        { key: "status", label: "Filter by listing status", allLabel: "All listing statuses", value: (r) => r.listing_status, options: entries(LISTING_STATUS_LABELS) },
      ],
      columns: [
        { key: "directory", label: "Directory", className: "min-w-[12rem]", cell: (r) => r.directory_platform, sort: (r) => r.directory_platform },
        { key: "status", label: "Listing", cell: (r) => labelFrom(LISTING_STATUS_LABELS, r.listing_status), sort: (r) => r.listing_status },
        { key: "nap", label: "Name, address and phone", cell: (r) => labelFrom(NAP_STATUS_LABELS, r.nap_status), sort: (r) => r.nap_status },
        { key: "name", label: "Listed name", cell: (r) => orMuted(r.listed_business_name), sort: (r) => r.listed_business_name },
        { key: "phone", label: "Listed phone", cell: (r) => orMuted(r.listed_phone), sort: (r) => r.listed_phone },
        VERIFICATION,
      ],
      fields: (r) => [
        ["Belongs to", owner(r.entity_id)],
        ["Listing", labelFrom(LISTING_STATUS_LABELS, r.listing_status)],
        ["Name, address and phone", labelFrom(NAP_STATUS_LABELS, r.nap_status)],
        ["Listed name", r.listed_business_name],
        ["Listed phone", r.listed_phone],
        ["Listed address", r.listed_address],
        ["Listed website", r.listed_website],
        ["Listing address", r.listing_url ? <ExternalAddress key="u" url={r.listing_url} /> : null, true],
      ],
      provenance: (r) => r,
      emptyText: "No directory listings have been recorded yet.",
      recordType: "business_citation",
      intro: "Directory listings of the business, and whether the name, address and phone shown there match.",
    };

    const opportunity: RecordTab<OpportunityRow> = {
      value: "opportunities",
      label: "Opportunities",
      noun: "opportunity",
      rows: data.opportunities,
      getId: (r) => r.id,
      title: (r) => r.title,
      searchText: (r) => `${r.title} ${r.organization ?? ""} ${r.opportunity_rationale ?? ""}`,
      filters: [
        {
          key: "stage",
          label: "Filter by stage",
          allLabel: "All stages",
          value: (r) => r.opportunity_stage,
          options: optionsFrom(OPPORTUNITY_STAGES, (v) => OPPORTUNITY_STAGE_LABELS[v]),
        },
        ...(expertForms
          ? [{
              key: "provider",
              label: "Filter by provider",
              allLabel: "All providers",
              value: (r: OpportunityRow) => r.provider,
              options: optionsFrom(PROVIDERS, (v) => PROVIDER_LABELS[v]),
            }]
          : []),
      ],
      columns: [
        { key: "title", label: "Opportunity", className: "min-w-[16rem]", cell: (r) => r.title, sort: (r) => r.title },
        ...(expertForms
          ? [
              { key: "provider", label: "Provider", cell: (r: OpportunityRow) => labelFrom(PROVIDER_LABELS, r.provider), sort: (r: OpportunityRow) => r.provider },
              { key: "outlet", label: "Outlet", cell: (r: OpportunityRow) => orMuted(r.outlet), sort: (r: OpportunityRow) => r.outlet },
            ]
          : []),
        { key: "type", label: "Type", cell: (r) => labelFrom(OPPORTUNITY_TYPE_LABELS, r.opportunity_type), sort: (r) => r.opportunity_type },
        {
          key: "stage",
          label: "Stage",
          cell: (r) => <OpportunityStageBadge stage={r.opportunity_stage} />,
          sort: (r) => (OPPORTUNITY_STAGES as readonly string[]).indexOf(r.opportunity_stage),
          csv: (r) => labelFrom(OPPORTUNITY_STAGE_LABELS, r.opportunity_stage),
        },
        { key: "organization", label: "Organization", cell: (r) => orMuted(r.organization), sort: (r) => r.organization },
        OWNER,
        { key: "deadline", label: "Deadline", cell: (r) => (r.opportunity_deadline ? formatDate(r.opportunity_deadline) : muted("No deadline")), sort: (r) => r.opportunity_deadline },
        { key: "tasks", label: "Linked tasks", numeric: true, cell: (r) => linked.tasksFor("authority_opportunity", r.id).length, sort: (r) => linked.tasksFor("authority_opportunity", r.id).length },
        VERIFICATION,
      ],
      badges: (r) => <OpportunityStageBadge stage={r.opportunity_stage} />,
      note: (r) =>
        r.opportunity_stage === "won" ? null : (
          <p className="rounded-md border border-dotted border-muted-foreground/60 p-2 text-sm text-muted-foreground">
            This is an opportunity, not a fact. Nothing here exists until it is won.
          </p>
        ),
      fields: (r) => [
        ["Type", labelFrom(OPPORTUNITY_TYPE_LABELS, r.opportunity_type)],
        ["Stage", labelFrom(OPPORTUNITY_STAGE_LABELS, r.opportunity_stage)],
        ["Organization", r.organization],
        ...(expertForms
          ? ([
              ["Provider", labelFrom(PROVIDER_LABELS, r.provider)],
              ["Outlet", r.outlet],
              ["Kind", r.opportunity_kind ? labelFrom(KIND_LABELS, r.opportunity_kind) : null],
            ] as [string, ReactNode][])
          : []),
        ["For", owner(r.entity_id)],
        ["Deadline", r.opportunity_deadline ? formatDate(r.opportunity_deadline) : "No deadline"],
        ["Why it is worth pursuing", r.opportunity_rationale, true],
        ["Where to act", r.opportunity_target ? <ExternalAddress key="u" url={r.opportunity_target} /> : null, true],
        ...(expertForms
          ? ([
              ["What is being asked (shown to the expert)", r.request_summary, true],
              ["Learn more (shown to the expert)", r.source_link ? <ExternalAddress key="sl" url={r.source_link} /> : null, true],
              ["Internal notes (staff and agents only)", r.internal_notes, true],
            ] as [string, ReactNode, boolean][])
          : []),
      ],
      after: (r) => <LinkedTasks linked={linked} sourceType="authority_opportunity" sourceId={r.id} />,
      provenance: (r) => r,
      emptyText: "No opportunities have been recorded yet.",
      recordType: "authority_opportunity",
      addLabel: "Add opportunity",
      add: (close) => <OpportunityForm entities={data.entities} onOpenChange={close} pitchFields={expertForms} />,
      edit: (r, close) => <OpportunityForm opportunity={r} entities={data.entities} onOpenChange={close} pitchFields={expertForms} />,
      intro: "Things that could be earned: a link, a listing, a feature, a membership. Each one is a proposal until it is won.",
    };

    const applications = opportunity.rows.filter(isAwardApplication);
    const awards = credential.rows.filter((row) => row.credential_type === "award");
    const listingWork = opportunity.rows.filter((row) => row.opportunity_type === "citation");
    const workTable = (kind: "citation" | "credential", rows: OpportunityRow[]) => (
      <RecordTabContent<OpportunityRow> tab={{
        ...opportunity,
        rows,
        initialSort: { key: "deadline", direction: "asc" },
        label: kind === "citation" ? "Citation work" : "Award applications",
        intro: kind === "citation"
          ? "Track listing work here. Saving an opportunity does not publish or verify a listing."
          : "Keep “award” in the title when editing. Track deadlines here and record the submission date and receipt in the rationale. Add confirmed awards in Credentials.",
        addLabel: kind === "citation" ? "Plan citation" : "Plan award application",
        add: (close) => <OpportunityForm entities={data.entities} onOpenChange={close} pitchFields={expertForms}
          preset={kind} />,
        emptyText: kind === "citation" ? "No listing work planned." : "No award applications planned.",
      }} />
    );

    return [
      defineTab<EntityRow>({
        value: "entities",
        label: "Entities",
        noun: "entity",
        rows: data.entities,
        getId: (r) => r.id,
        title: (r) => r.name,
        searchText: (r) => `${r.name} ${r.role_title ?? ""} ${r.description ?? ""}`,
        columns: [
          { key: "name", label: "Name", className: "min-w-[12rem]", cell: (r) => r.name, sort: (r) => r.name },
          { key: "type", label: "Type", cell: (r) => labelFrom(ENTITY_TYPE_LABELS, r.entity_type), sort: (r) => r.entity_type },
          { key: "role", label: "Role", cell: (r) => orMuted(r.role_title), sort: (r) => r.role_title },
          { key: "primary", label: "Centre of the map", cell: (r) => (r.is_primary ? "Yes" : "No"), sort: (r) => (r.is_primary ? 0 : 1), csv: (r) => r.is_primary },
          { key: "status", label: "Status", cell: (r) => labelFrom(ENTITY_STATUS_LABELS, r.status), sort: (r) => r.status },
          VERIFICATION,
        ],
        fields: (r) => [
          ["Type", labelFrom(ENTITY_TYPE_LABELS, r.entity_type)],
          ["Status", labelFrom(ENTITY_STATUS_LABELS, r.status)],
          ["Role", r.role_title],
          ["Centre of the map", r.is_primary ? "Yes" : "No"],
          ["Description", r.description, true],
        ],
        provenance: (r) => r,
        emptyText: "No business or expert has been recorded yet.",
        recordType: "authority_entity",
        addLabel: "Add entity",
        add: (close) => <EntityForm onOpenChange={close} />,
        edit: (r, close) => <EntityForm entity={r} onOpenChange={close} />,
        intro: "The business itself and the named experts who work for it.",
      }),
      defineTab<ProfileRow>({
        value: "profiles",
        label: "Profiles",
        noun: "profile",
        rows: data.profiles,
        getId: (r) => r.id,
        title: (r) => `${r.platform_name}: ${owner(r.entity_id)}`,
        searchText: (r) => `${r.platform_name} ${r.profile_url} ${owner(r.entity_id)}`,
        columns: [
          { key: "platform", label: "Platform", className: "min-w-[10rem]", cell: (r) => r.platform_name, sort: (r) => r.platform_name },
          OWNER,
          { key: "type", label: "Type", cell: (r) => humanize(r.profile_type), sort: (r) => r.profile_type },
          { key: "url", label: "Address", className: "min-w-[14rem] max-w-[22rem]", cell: (r) => address(r.profile_url), sort: (r) => r.profile_url },
          { key: "sameas", label: "Official profile", cell: (r) => labelFrom(SAMEAS_LABELS, r.sameas_eligibility), sort: (r) => r.sameas_eligibility },
          VERIFICATION,
        ],
        fields: (r) => [
          ["Platform", r.platform_name],
          ["Belongs to", owner(r.entity_id)],
          ["Type", humanize(r.profile_type)],
          ["Official profile", labelFrom(SAMEAS_LABELS, r.sameas_eligibility)],
          ["Address", <ExternalAddress key="u" url={r.profile_url} />, true],
        ],
        provenance: (r) => r,
        emptyText: "No public profiles have been recorded yet.",
        recordType: "authority_profile",
        addLabel: "Add profile",
        add: (close) => <ProfileForm entities={data.entities} onOpenChange={close} />,
        edit: (r, close) => <ProfileForm profile={r} entities={data.entities} onOpenChange={close} />,
      }),
      defineTab<MembershipRow>({
        value: "memberships",
        label: "Memberships",
        noun: "membership",
        rows: data.memberships,
        getId: (r) => r.id,
        title: (r) => r.organization,
        searchText: (r) => `${r.organization} ${owner(r.entity_id)}`,
        columns: [
          { key: "organization", label: "Organization", className: "min-w-[14rem]", cell: (r) => r.organization, sort: (r) => r.organization },
          OWNER,
          { key: "relationship", label: "Relationship", cell: (r) => humanize(r.relationship_type), sort: (r) => r.relationship_type },
          { key: "status", label: "Status", cell: (r) => labelFrom(MEMBERSHIP_STATUS_LABELS, r.membership_status), sort: (r) => r.membership_status },
          VERIFICATION,
        ],
        fields: (r) => [
          ["Organization", r.organization, true],
          ["Belongs to", owner(r.entity_id)],
          ["Relationship", humanize(r.relationship_type)],
          ["Status", labelFrom(MEMBERSHIP_STATUS_LABELS, r.membership_status)],
        ],
        provenance: (r) => r,
        emptyText: "No memberships or partnerships have been recorded yet.",
        recordType: "authority_membership",
        ...(expertForms
          ? {
              addLabel: "Add membership",
              add: (close: (open: boolean) => void) => <MembershipForm entities={data.entities} onOpenChange={close} />,
              edit: (r: MembershipRow, close: (open: boolean) => void) => (
                <MembershipForm membership={r} entities={data.entities} onOpenChange={close} />
              ),
            }
          : {}),
      }),
      defineTab(credential),
      {
        value: "citations", label: "Citations", count: citation.rows.length,
        render: () => <div className="space-y-6">
          <RequiredCitations data={data} />
          {workTable("citation", listingWork)}
          <h3 className="font-semibold">Recorded listings</h3>
          <RecordTabContent tab={citation} />
        </div>,
      },
      {
        value: "awards", label: "Awards", count: applications.length + awards.length,
        render: () => <div className="space-y-6">
          <h3 className="font-semibold">Award applications</h3>
          {workTable("credential", applications)}
          <h3 className="font-semibold">Recorded awards</h3>
          <RecordTabContent<CredentialRow> tab={{
            ...credential, rows: awards, label: "Award records",
            emptyText: "No awards recorded. Add an award in Credentials when the issuer confirms it.",
            add: undefined, addLabel: undefined,
          }} />
        </div>,
      },
      defineTab<MapsListingRow>({
        value: "maps",
        label: "Maps listings",
        noun: "maps listing",
        rows: data.mapsListings,
        getId: (r) => r.id,
        title: (r) => r.listed_business_name,
        searchText: (r) => `${r.listed_business_name} ${r.listed_address ?? ""} ${r.maps_category ?? ""}`,
        columns: [
          { key: "name", label: "Listed name", className: "min-w-[14rem]", cell: (r) => r.listed_business_name, sort: (r) => r.listed_business_name },
          { key: "whose", label: "Whose listing", cell: (r) => (r.is_client ? "This client" : "A competitor"), sort: (r) => (r.is_client ? 0 : 1), csv: (r) => (r.is_client ? "This client" : "A competitor") },
          { key: "category", label: "Category", cell: (r) => orMuted(r.maps_category), sort: (r) => r.maps_category },
          { key: "address", label: "Listed address", cell: (r) => orMuted(r.listed_address), sort: (r) => r.listed_address },
          {
            key: "claimed",
            label: "Claimed",
            cell: (r) => (r.maps_claimed === null ? muted(mapsClaimedLabel(null)) : mapsClaimedLabel(r.maps_claimed)),
            sort: (r) => (r.maps_claimed === null ? null : r.maps_claimed ? 0 : 1),
            csv: (r) => mapsClaimedLabel(r.maps_claimed),
          },
          VERIFICATION,
        ],
        fields: (r) => [
          ["Whose listing", r.is_client ? "This client" : "A competitor"],
          ["Claimed", mapsClaimedLabel(r.maps_claimed)],
          ["Category", r.maps_category],
          ["Listed phone", r.listed_phone],
          ["Listed address", r.listed_address, true],
        ],
        provenance: (r) => r,
        emptyText: "No maps listings have been recorded yet.",
        recordType: "maps_listing",
        intro: "The client's own maps listings and the competitor listings seen beside them.",
      }),
      defineTab<MediaFeatureRow>({
        value: "media",
        label: "Media features",
        noun: "media feature",
        rows: data.mediaFeatures,
        getId: (r) => r.id,
        title: (r) => r.publication,
        searchText: (r) => `${r.publication} ${r.mentioned_entity ?? ""} ${r.feature_url}`,
        columns: [
          { key: "publication", label: "Publication", className: "min-w-[12rem]", cell: (r) => r.publication, sort: (r) => r.publication },
          { key: "type", label: "Coverage", cell: (r) => humanize(r.coverage_type), sort: (r) => r.coverage_type },
          { key: "mentioned", label: "Who is mentioned", cell: (r) => orMuted(r.mentioned_entity), sort: (r) => r.mentioned_entity },
          { key: "date", label: "Published", cell: (r) => formatDate(r.published_date), sort: (r) => r.published_date },
          { key: "url", label: "Address", className: "min-w-[14rem] max-w-[22rem]", cell: (r) => address(r.feature_url), sort: (r) => r.feature_url },
          VERIFICATION,
        ],
        fields: (r) => [
          ["Coverage", humanize(r.coverage_type)],
          ["Published", formatDate(r.published_date)],
          ["Who is mentioned", r.mentioned_entity],
          ["Belongs to", owner(r.entity_id)],
          ["Address", <ExternalAddress key="u" url={r.feature_url} />, true],
        ],
        provenance: (r) => r,
        emptyText: "No media coverage has been recorded yet.",
        recordType: "media_feature",
        ...(expertForms
          ? {
              addLabel: "Add media feature",
              add: (close: (open: boolean) => void) => <MediaFeatureForm entities={data.entities} onOpenChange={close} />,
              edit: (r: MediaFeatureRow, close: (open: boolean) => void) => (
                <MediaFeatureEditForm feature={r} entities={data.entities} onOpenChange={close} />
              ),
            }
          : {}),
      }),
      defineTab<ProjectRow>({
        value: "projects",
        label: "Projects",
        noun: "project",
        rows: data.projects,
        getId: (r) => r.id,
        title: (r) => r.title,
        searchText: (r) => `${r.title} ${r.project_code} ${r.project_location ?? ""}`,
        columns: [
          { key: "title", label: "Project", className: "min-w-[14rem]", cell: (r) => r.title, sort: (r) => r.title },
          { key: "code", label: "Code", cell: (r) => r.project_code, sort: (r) => r.project_code },
          { key: "location", label: "Location", cell: (r) => orMuted(r.project_location), sort: (r) => r.project_location },
          { key: "completed", label: "Completed", cell: (r) => formatDate(r.completion_date), sort: (r) => r.completion_date },
          {
            key: "permission",
            label: "Publishing permission",
            cell: (r) => <PublicationPermissionBadge permission={r.publication_permission} />,
            sort: (r) => publicationPermissionLabel(r.publication_permission),
          },
          VERIFICATION,
        ],
        badges: (r) => <PublicationPermissionBadge permission={r.publication_permission} />,
        note: (r) =>
          isClearedToPublish(r.publication_permission) ? null : (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
              Do not publish this project. The customer has not given permission.
            </p>
          ),
        fields: (r) => [
          ["Code", r.project_code],
          ["Location", r.project_location],
          ["Completed", formatDate(r.completion_date)],
          ["Publishing permission", publicationPermissionLabel(r.publication_permission)],
          ["Summary", r.project_summary, true],
        ],
        provenance: (r) => r,
        emptyText: "No projects have been recorded yet.",
        recordType: "authority_project",
        intro: "Finished work that could be shown as proof. A project is cleared for publishing only when the customer has said yes.",
      }),
      defineTab<ReviewRow>({
        value: "reviews",
        label: "Reviews",
        noun: "review",
        rows: data.reviews,
        getId: (r) => r.id,
        title: (r) => `${labelFrom(REVIEW_PLATFORM_LABELS, r.platform)} review${r.reviewer ? ` by ${r.reviewer}` : ""}`,
        searchText: (r) => `${r.platform} ${r.reviewer ?? ""} ${r.review_text ?? ""}`,
        initialSort: { key: "date", direction: "desc" },
        filters: [
          { key: "response", label: "Filter by reply", allLabel: "All replies", value: (r) => r.response_status, options: entries(RESPONSE_STATUS_LABELS) },
        ],
        columns: [
          { key: "reviewer", label: "Reviewer", className: "min-w-[9rem]", cell: (r) => r.reviewer || "Name not recorded", sort: (r) => r.reviewer },
          { key: "platform", label: "Platform", cell: (r) => labelFrom(REVIEW_PLATFORM_LABELS, r.platform), sort: (r) => r.platform },
          { key: "rating", label: "Rating", numeric: true, cell: (r) => (r.rating === null ? muted("No rating") : `${ratingLabel(r.rating)} of 5`), sort: (r) => r.rating },
          { key: "date", label: "Published", cell: (r) => formatDate(r.published_date), sort: (r) => r.published_date },
          { key: "response", label: "Reply", cell: (r) => labelFrom(RESPONSE_STATUS_LABELS, r.response_status), sort: (r) => r.response_status },
          { key: "text", label: "Review", className: "min-w-[16rem] max-w-[28rem]", cell: (r) => orMuted(r.review_text, "No text"), csv: (r) => r.review_text ?? "" },
          VERIFICATION,
        ],
        fields: (r) => [
          ["Platform", labelFrom(REVIEW_PLATFORM_LABELS, r.platform)],
          ["Rating", r.rating === null ? "No rating" : `${ratingLabel(r.rating)} of 5`],
          ["Published", formatDate(r.published_date)],
          ["Reply", labelFrom(RESPONSE_STATUS_LABELS, r.response_status)],
          ["Review", r.review_text ? <span key="t" className="whitespace-pre-wrap">{r.review_text}</span> : null, true],
          ["Reply text", r.review_response_text ? <span key="r" className="whitespace-pre-wrap">{r.review_response_text}</span> : null, true],
          ["Review address", r.review_url ? <ExternalAddress key="u" url={r.review_url} /> : null, true],
        ],
        provenance: (r) => r,
        emptyText: "No reviews have been recorded yet.",
        recordType: "authority_review",
        intro: "Reviews as seen on each platform. Replies are recorded here, never sent from here.",
      }),
      defineTab<BacklinkRow>({
        value: "backlinks",
        label: "Backlinks",
        noun: "backlink",
        rows: data.backlinks,
        getId: (r) => r.id,
        title: (r) => r.referring_domain,
        searchText: (r) => `${r.referring_domain} ${r.linking_url} ${r.destination_url} ${r.anchor_text ?? ""}`,
        filters: [
          { key: "quality", label: "Filter by quality", allLabel: "All quality", value: (r) => r.link_quality, options: entries(LINK_QUALITY_LABELS) },
        ],
        columns: [
          { key: "domain", label: "Linking site", className: "min-w-[12rem]", cell: (r) => r.referring_domain, sort: (r) => r.referring_domain },
          { key: "anchor", label: "Link text", cell: (r) => orMuted(r.anchor_text), sort: (r) => r.anchor_text },
          { key: "destination", label: "Points to", className: "min-w-[14rem] max-w-[22rem]", cell: (r) => address(r.destination_url), sort: (r) => r.destination_url },
          { key: "type", label: "Type", cell: (r) => labelFrom(LINK_TYPE_LABELS, r.link_type), sort: (r) => r.link_type },
          {
            key: "quality",
            label: "Quality",
            cell: (r) =>
              r.link_quality === "toxic" ? <TonePill tone="red">{LINK_QUALITY_LABELS.toxic}</TonePill> : labelFrom(LINK_QUALITY_LABELS, r.link_quality),
            sort: (r) => ["high", "medium", "low", "toxic", "unknown"].indexOf(r.link_quality),
            csv: (r) => labelFrom(LINK_QUALITY_LABELS, r.link_quality),
          },
          { key: "flag", label: "Flag", cell: (r) => (r.review_flag ? labelFrom(REVIEW_FLAG_LABELS, r.review_flag) : muted("None")), sort: (r) => r.review_flag },
          { key: "seen", label: "Last seen", cell: (r) => formatDate(r.last_seen_on), sort: (r) => r.last_seen_on },
          VERIFICATION,
        ],
        fields: (r) => [
          ["Type", labelFrom(LINK_TYPE_LABELS, r.link_type)],
          ["Quality", labelFrom(LINK_QUALITY_LABELS, r.link_quality)],
          ["Flag", r.review_flag ? labelFrom(REVIEW_FLAG_LABELS, r.review_flag) : "None"],
          ["Link text", r.anchor_text],
          ["First seen", formatDate(r.first_seen_on)],
          ["Last seen", formatDate(r.last_seen_on)],
          ["Linking page", <ExternalAddress key="l" url={r.linking_url} />, true],
          ["Points to", <ExternalAddress key="d" url={r.destination_url} />, true],
        ],
        provenance: (r) => r,
        emptyText: "No backlinks have been recorded yet.",
        recordType: "backlink",
      }),
      defineTab<BaselineRow>({
        value: "baselines",
        label: "Baselines",
        noun: "baseline",
        rows: data.baselines,
        getId: (r) => r.id,
        title: (r) => `${metricLabel(r.metric_name)}, ${formatMonth(r.reporting_month)}`,
        searchText: (r) => `${metricLabel(r.metric_name)} ${r.platform} ${r.measurement_scope}`,
        initialSort: { key: "month", direction: "desc" },
        columns: [
          { key: "metric", label: "Measure", className: "min-w-[12rem]", cell: (r) => metricLabel(r.metric_name), sort: (r) => metricLabel(r.metric_name) },
          { key: "month", label: "Month", cell: (r) => formatMonth(r.reporting_month), sort: (r) => r.reporting_month },
          { key: "value", label: "Value", numeric: true, cell: (r) => formatNumber(r.metric_value, 2), sort: (r) => r.metric_value },
          { key: "platform", label: "Platform", cell: (r) => orMuted(r.platform ? humanize(r.platform) : null, "Not platform specific"), sort: (r) => r.platform || null },
          { key: "scope", label: "What was measured", cell: (r) => orMuted(r.measurement_scope), sort: (r) => r.measurement_scope || null },
          VERIFICATION,
        ],
        fields: (r) => [
          ["Month", formatMonth(r.reporting_month)],
          ["Value", formatNumber(r.metric_value, 2)],
          ["Platform", r.platform ? humanize(r.platform) : "Not platform specific"],
          ["What was measured", r.measurement_scope],
          ["Report", r.report_url ? <ExternalAddress key="u" url={r.report_url} /> : null, true],
        ],
        provenance: (r) => r,
        emptyText: "No monthly baselines have been recorded yet.",
        intro: "Monthly starting figures, kept so progress can be measured against them.",
      }),
      defineTab(opportunity),
    ];
  }, [data, linked, expertForms]);

  return (
    <section aria-labelledby="authority-records-title" className="space-y-3">
      <h2 id="authority-records-title" className="text-lg font-semibold">
        Records
      </h2>
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList aria-label="Kinds of record" className="h-auto max-w-full flex-wrap justify-start">
          {tabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
              <span className="ml-1.5 text-xs tabular-nums text-muted-foreground">{t.count}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((t) => (
          <TabsContent key={t.value} value={t.value} className="mt-0">
            {t.render()}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
