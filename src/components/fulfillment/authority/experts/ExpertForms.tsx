import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { fulfillmentClientQueryKey, useLinkOptions } from "@/hooks/useFulfillmentEdits";
import type { CredentialRow, EntityRow, MediaFeatureRow, MembershipRow } from "@/lib/fulfillment/authority";
import { CREDENTIAL_STATUS_LABELS, MEMBERSHIP_STATUS_LABELS } from "@/lib/fulfillment/authority";
import {
  changedValues,
  dateChange,
  expectedVersion,
  filledValues,
  idList,
  optionalDate,
  optionalText,
  optionalUrl,
  options,
  requiredText,
  requiredUrl,
} from "@/lib/fulfillment/edits";
import {
  CREDENTIAL_STATUSES,
  CREDENTIAL_TYPES,
  COVERAGE_TYPES,
  COVERAGE_TYPE_LABELS,
  EVIDENCE_TYPES,
  EVIDENCE_TYPE_LABELS,
  LONG_BIO_MAX,
  MEMBERSHIP_STATUSES,
  ONBOARDING_STAGES,
  ONBOARDING_STAGE_LABELS,
  PERMISSION_TYPES,
  PERMISSION_TYPE_LABELS,
  RELATIONSHIP_TYPES,
  SCOPE_REQUIRED,
  SHORT_BIO_MAX,
  parseTopics,
  topicsProblem,
  type ExpertDetailsRow,
  type ExpertPermissionRow,
  type ExpertRecord,
} from "@/lib/fulfillment/experts";
import { todayISO } from "@/lib/fulfillment/modules";
import { EditDialog } from "../../shared/edit/EditDialog";
import { ErrorCard, LoadingCard } from "../../shared/states";
import { useEditScope } from "../../shared/edit/scope";
import type { FieldSpec } from "../../shared/edit/fields";

type Close = (open: boolean) => void;

/** A key the server uses to recognise the same record again. Made once per form, so a retry cannot add it twice. */
const newRecordKey = () =>
  `manual:${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`}`;

const humanOptions = (values: readonly string[], labels: Record<string, string> = {}) => options(values, labels);

/* ------------------------------------------------------------------ */
/* Details: stage, bios, headshot, topics, availability                */
/* ------------------------------------------------------------------ */

const detailsSchema = z.object({
  onboarding_stage: z.string(),
  short_bio: optionalText(SHORT_BIO_MAX),
  long_bio: optionalText(LONG_BIO_MAX),
  headshot_url: optionalUrl,
  preferred_topics: optionalText(4000).superRefine((value, ctx) => {
    const problem = topicsProblem(value);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
  }),
  availability_notes: optionalText(2000),
});
type DetailsValues = z.infer<typeof detailsSchema>;

/** Creates or corrects the one details record of an expert. */
export function ExpertDetailsForm({ onOpenChange, expert }: { onOpenChange: Close; expert: ExpertRecord }) {
  const [details] = useState<ExpertDetailsRow | null>(expert.details);
  const [initial] = useState<DetailsValues>(() => ({
    onboarding_stage: details?.onboarding_stage ?? "invited",
    short_bio: details?.short_bio ?? "",
    long_bio: details?.long_bio ?? "",
    headshot_url: details?.headshot_url ?? "",
    preferred_topics: (details?.preferred_topics ?? []).join("\n"),
    availability_notes: details?.availability_notes ?? "",
  }));

  const fields: FieldSpec<DetailsValues>[] = [
    {
      name: "onboarding_stage",
      label: "Onboarding stage",
      kind: "select",
      options: humanOptions(ONBOARDING_STAGES, ONBOARDING_STAGE_LABELS),
      description: "Where this expert is in our onboarding.",
    },
    { name: "headshot_url", label: "Headshot address", kind: "url", max: 2000, description: "A web address of the photo. Leave empty for none." },
    {
      name: "short_bio",
      label: "Short bio",
      kind: "textarea",
      max: SHORT_BIO_MAX,
      rows: 3,
      description: `Up to ${SHORT_BIO_MAX} characters.`,
    },
    { name: "long_bio", label: "Long bio", kind: "textarea", max: LONG_BIO_MAX, rows: 6 },
    {
      name: "preferred_topics",
      label: "Preferred topics",
      kind: "textarea",
      max: 4000,
      rows: 3,
      description: "One topic per line, up to 20.",
    },
    { name: "availability_notes", label: "Availability notes", kind: "textarea", max: 2000, rows: 2 },
  ];

  const toInput = (values: DetailsValues) => {
    const topics = parseTopics(values.preferred_topics);
    if (!details) {
      const { preferred_topics: _t, ...rest } = values;
      return { entity_id: expert.entity.id, ...filledValues(rest), ...(topics.length > 0 ? { preferred_topics: topics } : {}) };
    }
    const { preferred_topics: _was, ...before } = initial;
    const { preferred_topics: _now, ...editable } = values;
    const changes: Record<string, unknown> = { ...changedValues(before, editable) };
    if (JSON.stringify(topics) !== JSON.stringify(parseTopics(initial.preferred_topics))) changes.preferred_topics = topics;
    if (Object.keys(changes).length === 0) return null;
    return { entity_id: expert.entity.id, ...changes, ...expectedVersion(details.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={details ? `Edit details: ${expert.entity.name}` : `Add details: ${expert.entity.name}`}
      operation="save_expert_details"
      schema={detailsSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={details ? "Expert details saved." : "Expert details added. They need review until someone verifies them."}
      submitLabel={details ? "Save changes" : "Add details"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Credentials                                                         */
/* ------------------------------------------------------------------ */

const credentialSchema = z
  .object({
    entity_id: z.string().min(1, "Choose who the credential belongs to."),
    credential_name: requiredText(200, "Enter the name of the credential."),
    issuer: requiredText(200, "Enter who issued it."),
    credential_type: z.string(),
    credential_status: z.string(),
    credential_number: optionalText(120),
    issued_date: optionalDate,
    expiry_date: optionalDate,
    evidence_url: optionalUrl,
  })
  .refine((v) => !v.issued_date || !v.expiry_date || v.expiry_date >= v.issued_date, {
    path: ["expiry_date"],
    message: "The expiry date cannot be before the issue date.",
  });
type CredentialValues = z.infer<typeof credentialSchema>;

/** Adds an award, licence or certification, or corrects one. `entityId` fixes who it belongs to. */
export function CredentialForm({
  onOpenChange,
  credential,
  entities,
  entityId,
}: {
  onOpenChange: Close;
  credential?: CredentialRow;
  entities: EntityRow[];
  entityId?: string;
}) {
  const [opened] = useState(credential);
  const [recordKey] = useState(newRecordKey);
  const [initial] = useState<CredentialValues>(() => ({
    entity_id: credential?.entity_id ?? entityId ?? (entities.length === 1 ? entities[0].id : ""),
    credential_name: credential?.credential_name ?? "",
    issuer: credential?.issuer ?? "",
    credential_type: credential?.credential_type ?? "certification",
    credential_status: credential?.credential_status ?? "unknown",
    credential_number: credential?.credential_id ?? "",
    issued_date: credential?.issued_date ?? "",
    expiry_date: credential?.expiry_date ?? "",
    evidence_url: credential?.evidence_url ?? "",
  }));

  const fields: FieldSpec<CredentialValues>[] = [
    ...(opened || entityId
      ? []
      : [
          {
            name: "entity_id",
            label: "Belongs to",
            kind: "select",
            options: entities.map((e) => ({ value: e.id, label: e.name })),
            emptyLabel: entities.length === 0 ? "Add the business or expert first" : "Choose one",
            wide: true,
          } satisfies FieldSpec<CredentialValues>,
        ]),
    { name: "credential_name", label: "Credential", kind: "text", max: 200 },
    { name: "issuer", label: "Issued by", kind: "text", max: 200 },
    { name: "credential_type", label: "Type", kind: "select", options: humanOptions(CREDENTIAL_TYPES) },
    {
      name: "credential_status",
      label: "Status",
      kind: "select",
      options: humanOptions(CREDENTIAL_STATUSES, CREDENTIAL_STATUS_LABELS),
    },
    { name: "credential_number", label: "Credential number", kind: "text", max: 120 },
    { name: "issued_date", label: "Issued", kind: "date" },
    { name: "expiry_date", label: "Expires", kind: "date", description: "Leave empty for no expiry." },
    {
      name: "evidence_url",
      label: "Evidence address",
      kind: "url",
      max: 2000,
      wide: true,
      description: "A public page that shows it, such as a licence lookup or a certificate.",
    },
  ];

  const toInput = (values: CredentialValues) => {
    if (!opened) return { record_key: recordKey, ...filledValues(values) };
    const { entity_id: _owner, ...editable } = values;
    const { entity_id: _was, ...before } = initial;
    const { issued_date, expiry_date, ...changes } = changedValues(before, editable);
    const input = {
      ...changes,
      ...dateChange(issued_date, "issued_date", "clear_issued_date"),
      ...dateChange(expiry_date, "expiry_date", "clear_expiry_date"),
    };
    if (Object.keys(input).length === 0) return null;
    return { credential_id: opened.id, ...input, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit credential" : "Add credential"}
      operation={opened ? "update_authority_credential" : "upsert_authority_credential"}
      schema={credentialSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Credential saved." : "Credential added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add credential"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Memberships                                                         */
/* ------------------------------------------------------------------ */

const membershipSchema = z.object({
  entity_id: z.string().min(1, "Choose who the membership belongs to."),
  organization: requiredText(200, "Enter the organization."),
  relationship_type: z.string(),
  membership_status: z.string(),
});
type MembershipValues = z.infer<typeof membershipSchema>;

/** Adds a membership, partnership or accreditation, or corrects one. */
export function MembershipForm({
  onOpenChange,
  membership,
  entities,
  entityId,
}: {
  onOpenChange: Close;
  membership?: MembershipRow;
  entities: EntityRow[];
  entityId?: string;
}) {
  const [opened] = useState(membership);
  const [recordKey] = useState(newRecordKey);
  const [initial] = useState<MembershipValues>(() => ({
    entity_id: membership?.entity_id ?? entityId ?? (entities.length === 1 ? entities[0].id : ""),
    organization: membership?.organization ?? "",
    relationship_type: membership?.relationship_type ?? "member",
    membership_status: membership?.membership_status ?? "unknown",
  }));

  const fields: FieldSpec<MembershipValues>[] = [
    ...(opened || entityId
      ? []
      : [
          {
            name: "entity_id",
            label: "Belongs to",
            kind: "select",
            options: entities.map((e) => ({ value: e.id, label: e.name })),
            emptyLabel: entities.length === 0 ? "Add the business or expert first" : "Choose one",
            wide: true,
          } satisfies FieldSpec<MembershipValues>,
        ]),
    { name: "organization", label: "Organization", kind: "text", max: 200, wide: true },
    { name: "relationship_type", label: "Relationship", kind: "select", options: humanOptions(RELATIONSHIP_TYPES) },
    {
      name: "membership_status",
      label: "Status",
      kind: "select",
      options: humanOptions(MEMBERSHIP_STATUSES, MEMBERSHIP_STATUS_LABELS),
    },
  ];

  const toInput = (values: MembershipValues) => {
    if (!opened) return { record_key: recordKey, ...filledValues(values) };
    const { entity_id: _owner, ...editable } = values;
    const { entity_id: _was, ...before } = initial;
    const changes = changedValues(before, editable);
    if (Object.keys(changes).length === 0) return null;
    return { membership_id: opened.id, ...changes, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit membership" : "Add membership"}
      operation={opened ? "update_authority_membership" : "upsert_authority_membership"}
      schema={membershipSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Membership saved." : "Membership added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add membership"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Media features                                                      */
/* ------------------------------------------------------------------ */

const mediaSchema = z.object({
  entity_id: z.string(),
  publication: requiredText(200, "Enter the publication."),
  feature_url: requiredUrl,
  coverage_type: z.string(),
  mentioned_entity: optionalText(300),
  published_date: optionalDate,
  service_ids: idList(20, "services"),
});
type MediaValues = z.infer<typeof mediaSchema>;

/** Adds a piece of media coverage, or corrects one. `entityId` fixes which expert it is about. */
export function MediaFeatureForm({
  onOpenChange,
  feature,
  entities,
  entityId,
  serviceIds,
}: {
  onOpenChange: Close;
  feature?: MediaFeatureRow;
  entities: EntityRow[];
  entityId?: string;
  /** The services already linked to the feature, when editing. */
  serviceIds?: string[];
}) {
  const { clientId } = useEditScope();
  const linkOptions = useLinkOptions(clientId);
  const [opened] = useState(feature);
  const [recordKey] = useState(newRecordKey);
  const [initial] = useState<MediaValues>(() => ({
    entity_id: feature ? (feature.entity_id ?? "") : (entityId ?? ""),
    publication: feature?.publication ?? "",
    feature_url: feature?.feature_url ?? "",
    coverage_type: feature?.coverage_type ?? "mention",
    mentioned_entity: feature?.mentioned_entity ?? "",
    published_date: feature?.published_date ?? "",
    service_ids: serviceIds ?? [],
  }));

  const fields: FieldSpec<MediaValues>[] = [
    { name: "publication", label: "Publication", kind: "text", max: 200 },
    { name: "coverage_type", label: "Coverage", kind: "select", options: humanOptions(COVERAGE_TYPES, COVERAGE_TYPE_LABELS) },
    { name: "feature_url", label: "Address of the coverage", kind: "url", max: 2000, wide: true },
    { name: "published_date", label: "Published", kind: "date" },
    { name: "mentioned_entity", label: "Who is mentioned", kind: "text", max: 300 },
    {
      name: "entity_id",
      label: "About",
      kind: "select",
      options: entities.map((e) => ({ value: e.id, label: e.name })),
      emptyLabel: "The business as a whole",
      wide: true,
    },
    {
      name: "service_ids",
      label: "Services it supports",
      kind: "multi",
      options: (linkOptions.data?.services ?? []).map((s) => ({ value: s.id, label: s.name })),
      emptyText: linkOptions.isLoading ? "Loading the services." : "This client has no services recorded yet.",
    },
  ];

  const toInput = (values: MediaValues) => {
    if (!opened) return { record_key: recordKey, ...filledValues(values) };
    const { entity_id, published_date, ...changes } = changedValues(initial, values);
    const input = {
      ...changes,
      ...dateChange(published_date, "published_date", "clear_published_date"),
      ...(entity_id === undefined ? {} : entity_id === "" ? { clear_entity: true } : { entity_id }),
    };
    if (Object.keys(input).length === 0) return null;
    return { media_feature_id: opened.id, ...input, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit media feature" : "Add media feature"}
      operation={opened ? "update_media_feature" : "upsert_media_feature"}
      schema={mediaSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Media feature saved." : "Media feature added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add media feature"}
    />
  );
}

/**
 * Edits a media feature from the Media features tab, which does not carry the
 * linked services: they are read first, so saving never drops links the person
 * did not touch.
 */
export function MediaFeatureEditForm({ onOpenChange, feature, entities }: { onOpenChange: Close; feature: MediaFeatureRow; entities: EntityRow[] }) {
  const { clientId } = useEditScope();
  const linked = useQuery({
    queryKey: [...fulfillmentClientQueryKey(clientId), "media-feature-services", feature.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("media_feature_services")
        .select("service_id")
        .eq("client_id", clientId as string)
        .eq("media_feature_id", feature.id);
      if (error) throw error;
      return (data ?? []).map((row) => row.service_id);
    },
    enabled: !!clientId,
    retry: false,
  });
  if (linked.isLoading) return <LoadingCard label="Loading the media feature" />;
  if (linked.isError) return <ErrorCard title="The media feature could not be loaded." onRetry={() => linked.refetch()} retrying={linked.isFetching} />;
  return <MediaFeatureForm feature={feature} entities={entities} serviceIds={linked.data ?? []} onOpenChange={onOpenChange} />;
}

/* ------------------------------------------------------------------ */
/* Services an expert speaks to                                        */
/* ------------------------------------------------------------------ */

const servicesSchema = z.object({ service_ids: idList(50, "services") });
type ServicesValues = z.infer<typeof servicesSchema>;

/** Chooses which of the client's services an expert speaks to. */
export function ExpertServicesForm({ onOpenChange, expert }: { onOpenChange: Close; expert: ExpertRecord }) {
  const { clientId } = useEditScope();
  const linkOptions = useLinkOptions(clientId);
  const [initial] = useState<ServicesValues>(() => ({ service_ids: expert.services.map((s) => s.id) }));
  const fields: FieldSpec<ServicesValues>[] = [
    {
      name: "service_ids",
      label: "Services",
      kind: "multi",
      options: (linkOptions.data?.services ?? []).map((s) => ({ value: s.id, label: s.name })),
      emptyText: linkOptions.isLoading ? "Loading the services." : "This client has no services recorded yet.",
      description: "The list is saved exactly as ticked.",
    },
  ];
  const toInput = (values: ServicesValues) => {
    if (Object.keys(changedValues(initial, values)).length === 0) return null;
    return { entity_id: expert.entity.id, service_ids: values.service_ids };
  };
  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={`Services: ${expert.entity.name}`}
      description="Which of the client's services this expert speaks to."
      operation="set_expert_services"
      schema={servicesSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved="Services saved."
      submitLabel="Save services"
      hideVerificationNote
    />
  );
}

/* ------------------------------------------------------------------ */
/* Permissions (people only)                                           */
/* ------------------------------------------------------------------ */

const permissionSchema = z
  .object({
    permission_type: z.string().min(1, "Choose what the expert has allowed."),
    evidence_type: z.string(),
    scope_note: optionalText(1000),
    granted_on: optionalDate,
    expires_on: optionalDate,
    evidence_url: optionalUrl,
  })
  .superRefine((v, ctx) => {
    if (SCOPE_REQUIRED.includes(v.permission_type) && v.scope_note.trim() === "") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["scope_note"], message: "Say what this permission covers." });
    }
    if (v.granted_on && v.expires_on && v.expires_on < v.granted_on) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["expires_on"], message: "The end date cannot be before the start date." });
    }
    if (v.granted_on && v.granted_on > todayISO()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["granted_on"], message: "A permission cannot start in the future." });
    }
  });
type PermissionValues = z.infer<typeof permissionSchema>;

/**
 * Records what an expert has allowed, or renews and corrects the one in force.
 * Recording the same kind of permission again updates it; it never adds a second.
 */
export function PermissionForm({
  onOpenChange,
  expert,
  permission,
}: {
  onOpenChange: Close;
  expert: ExpertRecord;
  permission?: ExpertPermissionRow;
}) {
  const [opened] = useState(permission);
  const [initial] = useState<PermissionValues>(() => ({
    permission_type: permission?.permission_type ?? "",
    evidence_type: permission?.evidence_type ?? "signed_form",
    scope_note: permission?.scope_note ?? "",
    granted_on: permission?.granted_on ?? todayISO(),
    expires_on: permission?.expires_on ?? "",
    evidence_url: permission?.evidence_url ?? "",
  }));

  const fields: FieldSpec<PermissionValues>[] = [
    ...(opened
      ? []
      : [
          {
            name: "permission_type",
            label: "What the expert has allowed",
            kind: "select",
            options: humanOptions(PERMISSION_TYPES, PERMISSION_TYPE_LABELS),
            emptyLabel: "Choose one",
            wide: true,
          } satisfies FieldSpec<PermissionValues>,
        ]),
    { name: "evidence_type", label: "How it was given", kind: "select", options: humanOptions(EVIDENCE_TYPES, EVIDENCE_TYPE_LABELS) },
    { name: "granted_on", label: "Given on", kind: "date" },
    { name: "expires_on", label: "Ends on", kind: "date", description: "Leave empty for no end date." },
    { name: "evidence_url", label: "Evidence address", kind: "url", max: 2000, description: "A link to the signed form, email or recording." },
    {
      name: "scope_note",
      label: "What it covers",
      kind: "textarea",
      max: 1000,
      rows: 3,
      description: "Required for topics off limits and other permissions.",
    },
  ];

  const toInput = (values: PermissionValues) => {
    if (!opened) {
      const { granted_on, ...rest } = filledValues(values);
      return { entity_id: expert.entity.id, ...rest, ...(granted_on ? { granted_on } : {}) };
    }
    const { permission_type: _type, ...editable } = values;
    const { permission_type: _was, ...before } = initial;
    const { expires_on, granted_on, evidence_url, ...changes } = changedValues(before, editable);
    const input: Record<string, unknown> = {
      ...changes,
      ...dateChange(expires_on, "expires_on", "clear_expires_on"),
      ...(granted_on ? { granted_on } : {}),
      ...(evidence_url ? { evidence_url } : {}),
    };
    if (Object.keys(input).length === 0) return null;
    return { entity_id: expert.entity.id, permission_type: opened.permission_type, ...input };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? `Edit permission: ${expert.entity.name}` : `Record permission: ${expert.entity.name}`}
      description="Only record what the expert has actually given, with the evidence. Every change is recorded in the permission's history."
      operation="record_expert_permission"
      schema={permissionSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Permission saved." : "Permission recorded."}
      submitLabel={opened ? "Save changes" : "Record permission"}
      hideVerificationNote
    />
  );
}

const revokeSchema = z.object({ reason: optionalText(1000) });
type RevokeValues = z.infer<typeof revokeSchema>;

/** Ends a permission today. The record stays, with who revoked it and why. */
export function RevokePermissionForm({ onOpenChange, permission, expertName }: { onOpenChange: Close; permission: ExpertPermissionRow; expertName: string }) {
  const [initial] = useState<RevokeValues>({ reason: "" });
  const fields: FieldSpec<RevokeValues>[] = [
    { name: "reason", label: "Why it is being revoked", kind: "textarea", max: 1000, rows: 3, description: "Optional, but it helps whoever reads the history." },
  ];
  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={`Revoke permission: ${expertName}`}
      description="The permission stops being in force today. It is not deleted: the record keeps who revoked it and when."
      operation="revoke_expert_permission"
      schema={revokeSchema}
      defaultValues={initial}
      fields={fields}
      toInput={(values) => ({ permission_id: permission.id, ...(values.reason.trim() ? { reason: values.reason.trim() } : {}) })}
      saved="Permission revoked."
      submitLabel="Revoke permission"
      hideVerificationNote
    />
  );
}
