import { useState } from "react";
import { z } from "zod";
import {
  ENTITY_STATUS_LABELS,
  ENTITY_TYPE_LABELS,
  OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGE_LABELS,
  OPPORTUNITY_TYPE_LABELS,
  SAMEAS_LABELS,
  type EntityRow,
  type OpportunityRow,
  type ProfileRow,
} from "@/lib/fulfillment/authority";
import { KIND_LABELS, PROVIDER_LABELS } from "@/lib/fulfillment/pitches";
import {
  ENTITY_STATUSES,
  ENTITY_TYPES,
  OPPORTUNITY_TYPES,
  PROFILE_TYPES,
  SAMEAS,
  changedValues,
  dateChange,
  expectedVersion,
  filledValues,
  optionalDate,
  optionalText,
  optionalUrl,
  options,
  requiredText,
  requiredUrl,
} from "@/lib/fulfillment/edits";
import { EditDialog } from "../shared/edit/EditDialog";
import type { FieldSpec } from "../shared/edit/fields";

type Close = (open: boolean) => void;
const dropEmpty = <T extends Record<string, unknown>>(changes: T, keys: readonly (keyof T)[]) => {
  for (const key of keys) if (changes[key] === "") delete changes[key];
  return changes;
};

/* ------------------------------------------------------------------ */
/* Business and expert entities                                        */
/* ------------------------------------------------------------------ */

const entitySchema = z
  .object({
    entity_type: z.enum(ENTITY_TYPES),
    name: requiredText(200, "Enter the name."),
    role_title: optionalText(200),
    description: optionalText(4000),
    status: z.string(),
    is_primary: z.boolean(),
  })
  .refine((v) => !v.is_primary || v.entity_type === "business", {
    path: ["is_primary"],
    message: "Only a business can be the centre of the map.",
  });
type EntityValues = z.infer<typeof entitySchema>;

/** Adds the business or a named expert, or corrects one. The kind of entity cannot be changed afterwards. */
export function EntityForm({ onOpenChange, entity }: { onOpenChange: Close; entity?: EntityRow }) {
  const [opened] = useState(entity);
  const [initial] = useState<EntityValues>(() => ({
    entity_type: entity?.entity_type === "business" ? "business" : "expert",
    name: entity?.name ?? "",
    role_title: entity?.role_title ?? "",
    description: entity?.description ?? "",
    status: entity?.status ?? "active",
    is_primary: entity?.is_primary ?? false,
  }));

  const fields: FieldSpec<EntityValues>[] = [
    ...(opened
      ? []
      : [
          {
            name: "entity_type",
            label: "Kind",
            kind: "select",
            options: options(ENTITY_TYPES, ENTITY_TYPE_LABELS),
            description: "This cannot be changed after the record is added.",
          } satisfies FieldSpec<EntityValues>,
        ]),
    { name: "name", label: "Name", kind: "text", max: 200, wide: !!opened },
    { name: "role_title", label: "Role", kind: "text", max: 200 },
    {
      name: "status",
      label: "Status",
      kind: "select",
      options: options(ENTITY_STATUSES, ENTITY_STATUS_LABELS),
      description: "\"Former\" or \"Retired\" archives the record. Nothing is deleted.",
    },
    { name: "description", label: "Description", kind: "textarea", max: 4000 },
    ...(opened && opened.entity_type !== "business"
      ? []
      : [
          {
            name: "is_primary",
            label: "This is the business at the centre of the map",
            kind: "checkbox",
            description: "Only one business can be the centre. Ticking this moves the mark from the current one.",
          } satisfies FieldSpec<EntityValues>,
        ]),
  ];

  const toInput = (values: EntityValues) => {
    if (!opened) {
      const { is_primary, ...rest } = values;
      return { ...filledValues(rest), ...(is_primary ? { is_primary: true } : {}) };
    }
    const { entity_type: _kind, ...editable } = values;
    const { entity_type: _was, ...before } = initial;
    const changes = dropEmpty(changedValues(before, editable), ["status"]);
    if (Object.keys(changes).length === 0) return null;
    return { entity_id: opened.id, ...changes, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit entity" : "Add entity"}
      operation={opened ? "update_authority_entity" : "upsert_authority_entity"}
      schema={entitySchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Entity saved." : "Entity added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add entity"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Profiles of an entity                                               */
/* ------------------------------------------------------------------ */

const profileSchema = z.object({
  entity_id: z.string().min(1, "Choose who the profile belongs to."),
  platform_name: requiredText(120, "Enter the platform, for example LinkedIn."),
  profile_url: requiredUrl,
  profile_type: z.string(),
  sameas_eligibility: z.string(),
});
type ProfileValues = z.infer<typeof profileSchema>;

/** Adds a public profile of the business or an expert, or corrects one. */
export function ProfileForm({ onOpenChange, profile, entities }: { onOpenChange: Close; profile?: ProfileRow; entities: EntityRow[] }) {
  const [opened] = useState(profile);
  const [initial] = useState<ProfileValues>(() => ({
    entity_id: profile?.entity_id ?? (entities.length === 1 ? entities[0].id : ""),
    platform_name: profile?.platform_name ?? "",
    profile_url: profile?.profile_url ?? "",
    profile_type: profile?.profile_type ?? "",
    sameas_eligibility: profile?.sameas_eligibility ?? "",
  }));

  const fields: FieldSpec<ProfileValues>[] = [
    ...(opened
      ? []
      : [
          {
            name: "entity_id",
            label: "Belongs to",
            kind: "select",
            options: entities.map((e) => ({ value: e.id, label: e.name })),
            emptyLabel: entities.length === 0 ? "Add the business or expert first" : "Choose one",
            wide: true,
          } satisfies FieldSpec<ProfileValues>,
        ]),
    { name: "platform_name", label: "Platform", kind: "text", max: 120 },
    { name: "profile_type", label: "Type", kind: "select", options: options(PROFILE_TYPES), emptyLabel: "Not set" },
    { name: "profile_url", label: "Profile address", kind: "url", max: 2000, wide: true },
    {
      name: "sameas_eligibility",
      label: "Official profile",
      kind: "select",
      options: options(SAMEAS, SAMEAS_LABELS),
      emptyLabel: "Not set",
      description: "Whether this profile can be named as an official profile of the business or expert.",
    },
  ];

  const toInput = (values: ProfileValues) => {
    if (!opened) return filledValues(values);
    const { entity_id: _owner, ...editable } = values;
    const { entity_id: _was, ...before } = initial;
    const changes = dropEmpty(changedValues(before, editable), ["profile_type", "sameas_eligibility"]);
    if (Object.keys(changes).length === 0) return null;
    return { profile_id: opened.id, ...changes, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit profile" : "Add profile"}
      operation={opened ? "update_authority_profile" : "upsert_authority_profile"}
      schema={profileSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Profile saved." : "Profile added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add profile"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Authority opportunities                                             */
/* ------------------------------------------------------------------ */

// Keep the work on the same opportunity. These are editable prompts, never evidence or approval.
const opportunityChecklists = [
  {
    label: "Listicle outreach",
    text: [
      "Third-party roundup URL and date checked:",
      "Service, market and buyer question:",
      "Client and competitors actually listed:",
      "Eligibility, selection rules and any fees:",
      "Evidence of fit and editorial submission route:",
      "Draft request and approval needed before contact:",
    ],
  },
  {
    label: "Publisher quality review",
    text: [
      "Publisher, sample page URLs and date checked:",
      "Audience fit, editorial standards and disclosures:",
      "Organic traffic estimate, source and date (or unknown):",
      "Outbound link mix, relevance, paid links and signs of link selling:",
      "Recommendation (Pursue / Hold / Decline) and supporting evidence:",
    ],
  },
  {
    label: "Citation follow-up",
    text: [
      "Cited URL, service and market:",
      "Prompt IDs, platform, model and observation dates:",
      "Distinct answers citing this source / valid answers (count once per answer):",
      "Client and competitor mentions on the page and in AI answers:",
      "Priority, next action and linked task for owner and due date:",
      "Verified placement URL and date, if earned:",
      "Recheck date and results for the same prompts (mentions, citations and recommendations separately):",
    ],
  },
];

const opportunityFields = {
  title: requiredText(300, "Give the opportunity a title."),
  opportunity_type: z.string().min(1, "Choose the type."),
  opportunity_stage: z.string(),
  organization: optionalText(200),
  opportunity_target: optionalText(2000),
  opportunity_rationale: optionalText(4000),
  opportunity_deadline: optionalDate,
  entity_id: z.string(),
  provider: z.string(),
  opportunity_kind: z.string(),
  outlet: optionalText(200),
  request_summary: optionalText(1000),
  request_detail: optionalText(10000),
  internal_notes: optionalText(10000),
  source_link: optionalText(2000),
};
const PITCH_KEYS = ["provider", "opportunity_kind", "outlet", "request_summary", "request_detail", "internal_notes", "source_link"] as const;
const editOpportunitySchema = z.object(opportunityFields);
/** A new opportunity's "where to act" must be a web address; an existing one may hold plain words. */
const addOpportunitySchema = z.object({ ...opportunityFields, opportunity_target: optionalUrl });
type OpportunityValues = z.infer<typeof editOpportunitySchema>;

/** A key the server uses to recognise the same opportunity again. Made once per form, so a retry cannot add it twice. */
const newRecordKey = () =>
  `manual:${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`}`;

/** Adds something that could be earned (a link, a listing, a feature), or corrects one and moves its stage. */
export function OpportunityForm({ onOpenChange, opportunity, entities, pitchFields = false }: { onOpenChange: Close; opportunity?: OpportunityRow; entities: EntityRow[]; pitchFields?: boolean }) {
  const [opened] = useState(opportunity);
  const [recordKey] = useState(newRecordKey);
  const [initial] = useState<OpportunityValues>(() => ({
    title: opportunity?.title ?? "",
    opportunity_type: opportunity?.opportunity_type ?? "",
    opportunity_stage: opportunity?.opportunity_stage ?? "proposed",
    organization: opportunity?.organization ?? "",
    opportunity_target: opportunity?.opportunity_target ?? "",
    opportunity_rationale: opportunity?.opportunity_rationale ?? "",
    opportunity_deadline: opportunity?.opportunity_deadline ?? "",
    entity_id: opportunity?.entity_id ?? "",
    provider: opportunity?.provider ?? "manual",
    opportunity_kind: opportunity?.opportunity_kind ?? "",
    outlet: opportunity?.outlet ?? "",
    request_summary: opportunity?.request_summary ?? "",
    request_detail: opportunity?.request_detail ?? "",
    internal_notes: opportunity?.internal_notes ?? "",
    source_link: opportunity?.source_link ?? "",
  }));

  const pitchSpecs: FieldSpec<OpportunityValues>[] = pitchFields
    ? [
        { name: "provider", label: "Provider", kind: "select", options: Object.entries(PROVIDER_LABELS).map(([value, label]) => ({ value, label })) },
        { name: "opportunity_kind", label: "Kind", kind: "select", options: Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label })), emptyLabel: "Not a media request" },
        { name: "outlet", label: "Outlet (publication, show or organisation)", kind: "text", max: 200 },
        { name: "source_link", label: "Learn-more link (shown to the expert)", kind: "text", max: 2000 },
        { name: "request_summary", label: "What is being asked (shown to the expert)", kind: "textarea", max: 1000, wide: true },
        { name: "request_detail", label: "The full request (shown to the expert)", kind: "textarea", max: 10000, wide: true },
        { name: "internal_notes", label: "Internal notes (staff and agents only, never shown to the expert)", kind: "textarea", max: 10000, wide: true },
      ]
    : [];

  const fields: FieldSpec<OpportunityValues>[] = [
    { name: "title", label: "Opportunity", kind: "text", max: 300, wide: true },
    {
      name: "opportunity_type",
      label: "Type",
      kind: "select",
      options: options(OPPORTUNITY_TYPES, OPPORTUNITY_TYPE_LABELS),
      emptyLabel: "Choose one",
    },
    {
      name: "opportunity_stage",
      label: "Stage",
      kind: "select",
      options: options(OPPORTUNITY_STAGES, OPPORTUNITY_STAGE_LABELS),
      description: "\"Dismissed\" archives the opportunity. Nothing is deleted.",
    },
    { name: "organization", label: "Organization", kind: "text", max: 200 },
    {
      name: "entity_id",
      label: "For",
      kind: "select",
      options: entities.map((e) => ({ value: e.id, label: e.name })),
      emptyLabel: "The business as a whole",
    },
    { name: "opportunity_target", label: opened ? "Where to act (usually a web address)" : "Where to act (web address)", kind: "text", max: 2000, wide: true },
    { name: "opportunity_deadline", label: "Deadline", kind: "date", description: "Leave empty for no deadline." },
    {
      name: "opportunity_rationale",
      label: "Why it is worth pursuing",
      kind: "textarea",
      rows: 8,
      max: 4000,
      checklists: opportunityChecklists,
      description: "Add any checklist to your notes and fill in what you verified. Saving never contacts a publisher. Get approval before outreach.",
    },
    ...pitchSpecs,
  ];

  // The screen without the pitch fields never sends them.
  const strip = (v: OpportunityValues): OpportunityValues => {
    if (pitchFields) return v;
    const c: Record<string, unknown> = { ...v };
    for (const k of PITCH_KEYS) delete c[k];
    return c as OpportunityValues;
  };

  const toInput = (raw: OpportunityValues) => {
    const values = strip(raw);
    if (!opened) return { record_key: recordKey, ...filledValues(values) };
    const { opportunity_deadline, entity_id, ...changes } = changedValues(strip(initial), values);
    dropEmpty(changes, ["opportunity_type", "opportunity_stage", "provider", "opportunity_kind"]);
    const input = {
      ...changes,
      ...dateChange(opportunity_deadline, "opportunity_deadline", "clear_deadline"),
      ...(entity_id === undefined ? {} : entity_id === "" ? { clear_entity: true } : { entity_id }),
    };
    if (Object.keys(input).length === 0) return null;
    return { opportunity_id: opened.id, ...input, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit opportunity" : "Add opportunity"}
      description="An opportunity is an idea to pursue, not a fact. Saving does not mark it as verified."
      operation={opened ? "update_authority_opportunity" : "upsert_authority_opportunity"}
      schema={opened ? editOpportunitySchema : addOpportunitySchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Opportunity saved." : "Opportunity added."}
      submitLabel={opened ? "Save changes" : "Add opportunity"}
    />
  );
}
