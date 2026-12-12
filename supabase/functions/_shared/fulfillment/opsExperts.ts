// Fulfillment operations for expert records (module key authority).
//
// An expert is an entity of type 'expert' in the Business Authority Map. These
// operations read and write what sits around an expert: details (stage, bios,
// headshot, preferred topics), credentials, memberships, media features, the
// services the expert speaks to, and the permissions the expert has granted.
// Each one calls one typed database function of migration 20261213100000.
//
// Nothing here calls an outside provider, schedules anything or sends anything.
//
// Rules the database enforces (repeated here only where it saves a round trip):
//   * An agent can save details, credentials, memberships, media features and the
//     expert's services. Everything it writes is needs_review; it can never mark
//     anything verified and it can never set the client-contact link.
//   * A person's or an agent's change to a record a person verified returns it to
//     needs_review unless the change is administrative (see VERIFICATION-RULES.md).
//   * Recording and revoking an expert's permission are PEOPLE ONLY: not offered
//     as agent tools, refused here for agent accounts, and refused again in the
//     database.
//   * A client contact's email and phone are never returned. Only the contact id
//     and, for a person, the contact's full name.
//
// Editable text fields: leave a field out to keep it; send an empty string to
// clear it where the field says so.

import { z } from "https://esm.sh/zod@3.23.8";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import { READ_TOOL, WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const httpUrl = z.string().trim().max(2000).regex(/^https?:\/\/[^\s]+$/i, "Use a full http or https URL.");
const text = (max: number) => z.string().trim().min(1).max(max);
const clearable = (max: number) => z.string().trim().max(max);
const clearableUrl = z.union([z.literal(""), httpUrl]);
const expected = z.string().datetime({ offset: true });
const idList = (max: number) => z.array(uuid).max(max);
const recordKey = z.string().trim().min(3).max(200).regex(/^[A-Za-z0-9._:\-]+$/, "Use letters, digits, dot, colon, dash or underscore (3 to 200 characters).");

const VERIFICATION = ["verified", "self_reported", "provider_reported", "inferred", "needs_review", "not_found", "stale"] as const;
const provenance = {
  data_source: z.string().trim().min(1).max(120).optional(),
  source_url: httpUrl.optional(),
  verification_status: z.enum(VERIFICATION).optional(),
};

const ONBOARDING_STAGES = ["invited", "intake_received", "interview_scheduled", "interviewed", "knowledge_review", "ready", "paused"] as const;
const CREDENTIAL_TYPES = ["award", "certification", "licence", "accreditation", "other"] as const;
const CREDENTIAL_STATUSES = ["active", "expired", "revoked", "pending", "unknown"] as const;
const RELATIONSHIP_TYPES = ["member", "partner", "sponsor", "board", "accredited", "supplier", "other"] as const;
const MEMBERSHIP_STATUSES = ["active", "lapsed", "pending", "unknown"] as const;
const COVERAGE_TYPES = ["feature", "mention", "interview", "guest_post", "press_release", "podcast", "other", "earned_editorial", "expert_quote"] as const;
const PERMISSION_TYPES = ["name_and_likeness", "quote_without_per_pitch_approval", "ghostwritten_byline", "headshot_use", "topics_off_limits", "other", "interview_recording"] as const;
const EVIDENCE_TYPES = ["signed_form", "email", "recorded_statement", "share_link", "other"] as const;

const PEOPLE_ONLY = "This is done by a person, not by an agent account.";

const schemas = {
  list_experts: z.object({ client_id: uuid }).strict(),
  get_expert: z.object({ client_id: uuid, entity_id: uuid }).strict(),

  save_expert_details: z.object({
    client_id: uuid,
    entity_id: uuid,
    onboarding_stage: z.enum(ONBOARDING_STAGES).optional(),
    short_bio: clearable(600).optional(),
    long_bio: clearable(20000).optional(),
    headshot_url: clearableUrl.optional(),
    client_contact_id: uuid.optional(),
    clear_client_contact: z.boolean().optional(),
    preferred_topics: z.array(text(100)).max(20).optional(),
    availability_notes: clearable(2000).optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict(),

  upsert_authority_credential: z.object({
    client_id: uuid,
    entity_id: uuid,
    credential_name: text(200),
    issuer: text(200),
    credential_type: z.enum(CREDENTIAL_TYPES).optional(),
    credential_number: text(120).optional(),
    credential_status: z.enum(CREDENTIAL_STATUSES).optional(),
    issued_date: isoDate.optional(),
    expiry_date: isoDate.optional(),
    evidence_url: httpUrl.optional(),
    record_key: recordKey.optional(),
    ...provenance,
  }).strict(),

  update_authority_credential: z.object({
    client_id: uuid,
    credential_id: uuid,
    credential_name: text(200).optional(),
    issuer: text(200).optional(),
    credential_type: z.enum(CREDENTIAL_TYPES).optional(),
    credential_number: clearable(120).optional(),
    credential_status: z.enum(CREDENTIAL_STATUSES).optional(),
    issued_date: isoDate.optional(),
    clear_issued_date: z.boolean().optional(),
    expiry_date: isoDate.optional(),
    clear_expiry_date: z.boolean().optional(),
    evidence_url: clearableUrl.optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict(),

  upsert_authority_membership: z.object({
    client_id: uuid,
    entity_id: uuid,
    organization: text(200),
    relationship_type: z.enum(RELATIONSHIP_TYPES).optional(),
    membership_status: z.enum(MEMBERSHIP_STATUSES).optional(),
    record_key: recordKey.optional(),
    ...provenance,
  }).strict(),

  update_authority_membership: z.object({
    client_id: uuid,
    membership_id: uuid,
    organization: text(200).optional(),
    relationship_type: z.enum(RELATIONSHIP_TYPES).optional(),
    membership_status: z.enum(MEMBERSHIP_STATUSES).optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict(),

  upsert_media_feature: z.object({
    client_id: uuid,
    publication: text(200),
    feature_url: httpUrl,
    entity_id: uuid.optional(),
    coverage_type: z.enum(COVERAGE_TYPES).optional(),
    mentioned_entity: text(300).optional(),
    published_date: isoDate.optional(),
    service_ids: idList(20).optional(),
    record_key: recordKey.optional(),
    ...provenance,
  }).strict(),

  update_media_feature: z.object({
    client_id: uuid,
    media_feature_id: uuid,
    publication: text(200).optional(),
    feature_url: httpUrl.optional(),
    coverage_type: z.enum(COVERAGE_TYPES).optional(),
    mentioned_entity: clearable(300).optional(),
    published_date: isoDate.optional(),
    clear_published_date: z.boolean().optional(),
    entity_id: uuid.optional(),
    clear_entity: z.boolean().optional(),
    service_ids: idList(20).optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict(),

  set_expert_services: z.object({
    client_id: uuid,
    entity_id: uuid,
    service_ids: idList(50),
  }).strict(),

  record_expert_permission: z.object({
    client_id: uuid,
    entity_id: uuid,
    permission_type: z.enum(PERMISSION_TYPES),
    evidence_type: z.enum(EVIDENCE_TYPES).optional(),
    scope_note: clearable(1000).optional(),
    granted_on: isoDate.optional(),
    expires_on: isoDate.optional(),
    clear_expires_on: z.boolean().optional(),
    evidence_url: httpUrl.optional(),
    record_key: recordKey.optional(),
  }).strict(),

  revoke_expert_permission: z.object({
    client_id: uuid,
    permission_id: uuid,
    reason: text(1000).optional(),
  }).strict(),

  // The expert's private approvals link. PEOPLE ONLY (admin, or FMM for the client): the link and
  // the one-time setup code let whoever holds them act as the expert. Never offered as an MCP tool.
  get_expert_portal_link: z.object({ client_id: uuid, entity_id: uuid }).strict(),
  regenerate_expert_portal_link: z.object({ client_id: uuid, entity_id: uuid }).strict(),
  revoke_expert_portal_link: z.object({ client_id: uuid, entity_id: uuid }).strict(),
  reset_expert_portal_password: z.object({ client_id: uuid, entity_id: uuid }).strict(),

  // Remove an expert's photo (soft delete; the stored file is deleted too). PEOPLE ONLY, not an MCP tool.
  remove_expert_image: z.object({ client_id: uuid, image_id: uuid }).strict(),
};

const IMAGE_BUCKET = "expert-media";
const IMAGE_URL_SECONDS = 3600;
function storageClient() {
  return createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
/** Replaces each image's storage path with a one-hour signed URL. The path itself is never returned. */
async function signImages(images: unknown): Promise<unknown[]> {
  if (!Array.isArray(images) || images.length === 0) return [];
  const rows = images.filter((i): i is Record<string, unknown> => !!i && typeof i === "object" && typeof (i as Record<string, unknown>).storage_path === "string");
  const paths = rows.map((i) => i.storage_path as string);
  const { data } = await storageClient().storage.from(IMAGE_BUCKET).createSignedUrls(paths, IMAGE_URL_SECONDS);
  const byPath = new Map<string, string>();
  for (const d of (data ?? []) as { path: string | null; signedUrl: string | null }[]) if (d.path && d.signedUrl) byPath.set(d.path, d.signedUrl);
  const expires = new Date(Date.now() + IMAGE_URL_SECONDS * 1000 - 5000).toISOString();
  return rows.map((i) => {
    const { storage_path, ...rest } = i;
    return { ...rest, url: byPath.get(storage_path as string) ?? null, url_expires_at: expires };
  });
}

type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;
type Row = Record<string, unknown>;

const UNVERIFIED = " What you save is never verified: a person confirms it. If a person had verified the record and you change what it says, it returns to needs_review.";

export const expertOps: OpsFactory = (h: OpsHelpers) => {
  function noAgentVerified(caller: OpsCaller, status: string | undefined): void {
    if (caller.role === "agent" && status === "verified") {
      h.fail("FORBIDDEN", "Only a person on the Spearlance team can mark a record verified.");
    }
  }
  // The client check comes first so an agent learns nothing about a client it does not hold.
  async function peopleOnly(caller: OpsCaller, clientId: string): Promise<void> {
    await h.assertClientAccess(caller, clientId);
    if (caller.role === "agent") h.fail("FORBIDDEN", PEOPLE_ONLY);
    await h.requireModule(caller, clientId, "authority");
  }
  const authority = (caller: OpsCaller, clientId: string) => h.requireModule(caller, clientId, "authority");

  // A short list of experts: enough for a table, without the long arrays.
  function summarize(expert: Row) {
    const entity = (expert.entity ?? {}) as Row;
    const details = (expert.details ?? null) as Row | null;
    return {
      entity_id: entity.id,
      name: entity.name,
      role_title: entity.role_title ?? null,
      status: entity.status,
      entity_verification_status: entity.verification_status,
      onboarding_stage: details?.onboarding_stage ?? null,
      details_verification_status: details?.verification_status ?? null,
      has_details: details !== null,
      counts: expert.counts,
      // Whether the expert has an approvals link and when it was last used. Never the link, the setup code or anything secret.
      has_portal_link: expert.has_portal_link ?? false,
      portal_last_used_at: expert.portal_last_used_at ?? null,
    };
  }

  const handlers = {
    async list_experts(caller: OpsCaller, i: In<"list_experts">) {
      await authority(caller, i.client_id);
      const result = await h.call(caller, "fulfillment_expert_overview", { _client_id: i.client_id, _entity_id: null });
      const experts = Array.isArray(result.experts) ? (result.experts as Row[]) : [];
      return { experts: experts.map(summarize), as_of: result.as_of ?? null };
    },

    async get_expert(caller: OpsCaller, i: In<"get_expert">) {
      await authority(caller, i.client_id);
      const result = await h.call(caller, "fulfillment_expert_overview", { _client_id: i.client_id, _entity_id: i.entity_id });
      const experts = Array.isArray(result.experts) ? (result.experts as Row[]) : [];
      const expert = experts[0] ?? null;
      if (expert) expert.images = await signImages(expert.images);
      return { expert, as_of: result.as_of ?? null };
    },

    // PEOPLE ONLY. The database refuses agents again.
    async remove_expert_image(caller: OpsCaller, i: In<"remove_expert_image">) {
      await peopleOnly(caller, i.client_id);
      const out = await h.call(caller, "fulfillment_remove_expert_image", { _client_id: i.client_id, _image_id: i.image_id });
      if (typeof out.storage_path === "string") {
        try { await storageClient().storage.from(IMAGE_BUCKET).remove([out.storage_path]); } catch { console.error("[fulfillment] photo file cleanup failed"); }
      }
      return { image_id: out.image_id, removed: true };
    },

    async save_expert_details(caller: OpsCaller, i: In<"save_expert_details">) {
      noAgentVerified(caller, i.verification_status);
      if (caller.role === "agent" && (i.client_contact_id !== undefined || i.clear_client_contact)) {
        h.fail("FORBIDDEN", "Only a person on the Spearlance team can link an expert to a client contact.");
      }
      await authority(caller, i.client_id);
      return h.call(caller, "fulfillment_save_expert_details", {
        _client_id: i.client_id,
        _entity_id: i.entity_id,
        _onboarding_stage: i.onboarding_stage ?? null,
        _short_bio: i.short_bio ?? null,
        _long_bio: i.long_bio ?? null,
        _headshot_url: i.headshot_url ?? null,
        _client_contact_id: i.client_contact_id ?? null,
        _clear_client_contact: i.clear_client_contact ?? false,
        _preferred_topics: i.preferred_topics ?? null,
        _availability_notes: i.availability_notes ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async upsert_authority_credential(caller: OpsCaller, i: In<"upsert_authority_credential">) {
      noAgentVerified(caller, i.verification_status);
      await authority(caller, i.client_id);
      return h.call(caller, "fulfillment_upsert_authority_credential", {
        _client_id: i.client_id,
        _entity_id: i.entity_id,
        _credential_name: i.credential_name,
        _issuer: i.issuer,
        _credential_type: i.credential_type ?? null,
        _credential_number: i.credential_number ?? null,
        _credential_status: i.credential_status ?? null,
        _issued_date: i.issued_date ?? null,
        _expiry_date: i.expiry_date ?? null,
        _evidence_url: i.evidence_url ?? null,
        _record_key: i.record_key ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
      });
    },

    async update_authority_credential(caller: OpsCaller, i: In<"update_authority_credential">) {
      noAgentVerified(caller, i.verification_status);
      await authority(caller, i.client_id);
      return h.call(caller, "fulfillment_update_authority_credential", {
        _client_id: i.client_id,
        _credential_id: i.credential_id,
        _credential_name: i.credential_name ?? null,
        _issuer: i.issuer ?? null,
        _credential_type: i.credential_type ?? null,
        _credential_number: i.credential_number ?? null,
        _credential_status: i.credential_status ?? null,
        _issued_date: i.issued_date ?? null,
        _clear_issued_date: i.clear_issued_date ?? false,
        _expiry_date: i.expiry_date ?? null,
        _clear_expiry_date: i.clear_expiry_date ?? false,
        _evidence_url: i.evidence_url ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async upsert_authority_membership(caller: OpsCaller, i: In<"upsert_authority_membership">) {
      noAgentVerified(caller, i.verification_status);
      await authority(caller, i.client_id);
      return h.call(caller, "fulfillment_upsert_authority_membership", {
        _client_id: i.client_id,
        _entity_id: i.entity_id,
        _organization: i.organization,
        _relationship_type: i.relationship_type ?? null,
        _membership_status: i.membership_status ?? null,
        _record_key: i.record_key ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
      });
    },

    async update_authority_membership(caller: OpsCaller, i: In<"update_authority_membership">) {
      noAgentVerified(caller, i.verification_status);
      await authority(caller, i.client_id);
      return h.call(caller, "fulfillment_update_authority_membership", {
        _client_id: i.client_id,
        _membership_id: i.membership_id,
        _organization: i.organization ?? null,
        _relationship_type: i.relationship_type ?? null,
        _membership_status: i.membership_status ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async upsert_media_feature(caller: OpsCaller, i: In<"upsert_media_feature">) {
      noAgentVerified(caller, i.verification_status);
      await authority(caller, i.client_id);
      return h.call(caller, "fulfillment_upsert_media_feature", {
        _client_id: i.client_id,
        _publication: i.publication,
        _feature_url: i.feature_url,
        _entity_id: i.entity_id ?? null,
        _coverage_type: i.coverage_type ?? null,
        _mentioned_entity: i.mentioned_entity ?? null,
        _published_date: i.published_date ?? null,
        _service_ids: i.service_ids ?? null,
        _record_key: i.record_key ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
      });
    },

    async update_media_feature(caller: OpsCaller, i: In<"update_media_feature">) {
      noAgentVerified(caller, i.verification_status);
      await authority(caller, i.client_id);
      return h.call(caller, "fulfillment_update_media_feature", {
        _client_id: i.client_id,
        _media_feature_id: i.media_feature_id,
        _publication: i.publication ?? null,
        _feature_url: i.feature_url ?? null,
        _coverage_type: i.coverage_type ?? null,
        _mentioned_entity: i.mentioned_entity ?? null,
        _published_date: i.published_date ?? null,
        _clear_published_date: i.clear_published_date ?? false,
        _entity_id: i.entity_id ?? null,
        _clear_entity: i.clear_entity ?? false,
        _service_ids: i.service_ids ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async set_expert_services(caller: OpsCaller, i: In<"set_expert_services">) {
      await authority(caller, i.client_id);
      return h.call(caller, "fulfillment_set_expert_services", {
        _client_id: i.client_id,
        _entity_id: i.entity_id,
        _service_ids: i.service_ids,
      });
    },

    async record_expert_permission(caller: OpsCaller, i: In<"record_expert_permission">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_record_expert_permission", {
        _client_id: i.client_id,
        _entity_id: i.entity_id,
        _permission_type: i.permission_type,
        _evidence_type: i.evidence_type ?? null,
        _scope_note: i.scope_note ?? null,
        _granted_on: i.granted_on ?? null,
        _expires_on: i.expires_on ?? null,
        _clear_expires_on: i.clear_expires_on ?? false,
        _evidence_url: i.evidence_url ?? null,
        _record_key: i.record_key ?? null,
      });
    },

    async revoke_expert_permission(caller: OpsCaller, i: In<"revoke_expert_permission">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_revoke_expert_permission", {
        _client_id: i.client_id,
        _permission_id: i.permission_id,
        _reason: i.reason ?? null,
      });
    },

    // The approvals link. The agent check comes before anything is read, and the database refuses agents again.
    async get_expert_portal_link(caller: OpsCaller, i: In<"get_expert_portal_link">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_get_expert_portal_link", { _client_id: i.client_id, _entity_id: i.entity_id });
    },

    async regenerate_expert_portal_link(caller: OpsCaller, i: In<"regenerate_expert_portal_link">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_regenerate_expert_portal_link", { _client_id: i.client_id, _entity_id: i.entity_id });
    },

    async revoke_expert_portal_link(caller: OpsCaller, i: In<"revoke_expert_portal_link">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_revoke_expert_portal_link", { _client_id: i.client_id, _entity_id: i.entity_id });
    },

    async reset_expert_portal_password(caller: OpsCaller, i: In<"reset_expert_portal_password">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_reset_expert_portal_password", { _client_id: i.client_id, _entity_id: i.entity_id });
    },
  };

  // -------------------------------------------------------------------------
  // Tool definitions (what an agent sees). The permission operations and the four
  // approvals-link operations are people only and are not listed.
  // -------------------------------------------------------------------------
  const clientIdProp = { type: "string", format: "uuid", description: "Client id from list_clients." };
  const idProp = (description: string) => ({ type: "string", format: "uuid", description });
  const dateProp = (description: string) => ({ type: "string", format: "date", description });
  const expectedProp = { type: "string", format: "date-time", description: "The updated_at you read. The save is refused with CONFLICT if the record changed since." };
  const provenanceProps = {
    data_source: { type: "string", maxLength: 120, description: "Where this came from, for example the intake form or a licence lookup." },
    source_url: { type: "string", description: "A link that shows it." },
    verification_status: { type: "string", enum: [...VERIFICATION], description: "Defaults to needs_review. Only a person can set verified." },
  };
  const keyProp = (what: string) => ({
    type: "string", minLength: 3, maxLength: 200,
    description: `Optional stable key you choose for this ${what}. The same key again updates the same ${what}, so a retry is safe. Without it the ${what} is matched by its natural key.`,
  });

  const tools: OpsTool[] = [
    {
      name: "list_experts",
      description: "List a client's named experts with their onboarding stage and counts: credentials, memberships, profiles, media features, permissions (total and currently in force) and services. Read-only. Needs an active Authority module.",
      annotations: READ_TOOL,
      inputSchema: { type: "object", properties: { client_id: clientIdProp }, required: ["client_id"], additionalProperties: false },
    },
    {
      name: "get_expert",
      description: "Everything recorded about ONE expert: the entity, details (bios, headshot, preferred topics, onboarding stage, the client-contact id), photos (id, kind, caption, alt text, size, verification and a one-hour signed url; read-only), profiles, credentials, memberships, permissions with is_active and is_expired worked out for today (UTC), services and media features. A client contact's email and phone are never returned. Read-only. Needs an active Authority module.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: { client_id: clientIdProp, entity_id: idProp("The expert's entity id, from list_experts.") },
        required: ["client_id", "entity_id"],
        additionalProperties: false,
      },
    },
    {
      name: "save_expert_details",
      description: "Create or update the ONE details record of an expert: onboarding stage, short bio (600 characters at most), long bio, headshot address, preferred topics (up to 20) and availability notes. Fields you leave out keep their value; an empty string clears a text field or the headshot. You cannot link the expert to a client contact: a person does that." + UNVERIFIED,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          entity_id: idProp("The expert's entity id, from list_experts."),
          onboarding_stage: { type: "string", enum: [...ONBOARDING_STAGES] },
          short_bio: { type: "string", maxLength: 600, description: "Empty string clears it." },
          long_bio: { type: "string", maxLength: 20000, description: "Empty string clears it." },
          headshot_url: { type: "string", maxLength: 2000, description: "A full http or https address. Empty string clears it." },
          preferred_topics: { type: "array", maxItems: 20, items: { type: "string", maxLength: 100 }, description: "Replaces the list." },
          availability_notes: { type: "string", maxLength: 2000, description: "Empty string clears it." },
          ...provenanceProps,
          expected_updated_at: expectedProp,
        },
        required: ["client_id", "entity_id"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_authority_credential",
      description: "Add ONE award, licence, certification or accreditation held by an expert (or the business). The same expert, issuer, name and issue date again updates the same credential. Give an evidence_url where there is a public page that shows it. Use update_authority_credential to correct one by id." + UNVERIFIED,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          entity_id: idProp("The expert's (or business's) entity id."),
          credential_name: { type: "string", maxLength: 200 },
          issuer: { type: "string", maxLength: 200 },
          credential_type: { type: "string", enum: [...CREDENTIAL_TYPES], default: "certification" },
          credential_number: { type: "string", maxLength: 120 },
          credential_status: { type: "string", enum: [...CREDENTIAL_STATUSES], default: "unknown" },
          issued_date: dateProp("When it was issued."),
          expiry_date: dateProp("When it expires, if it does."),
          evidence_url: { type: "string", maxLength: 2000, description: "A link that shows the credential." },
          record_key: keyProp("credential"),
          ...provenanceProps,
        },
        required: ["client_id", "entity_id", "credential_name", "issuer"],
        additionalProperties: false,
      },
    },
    {
      name: "update_authority_credential",
      description: "Correct ONE existing credential by its id. Refused with CONFLICT if the correction would duplicate another credential of the same expert. Use clear_issued_date, clear_expiry_date or an empty evidence_url to clear a value." + UNVERIFIED,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          credential_id: idProp("The credential to edit, from get_expert."),
          credential_name: { type: "string", maxLength: 200 },
          issuer: { type: "string", maxLength: 200 },
          credential_type: { type: "string", enum: [...CREDENTIAL_TYPES] },
          credential_number: { type: "string", maxLength: 120, description: "Empty string clears it." },
          credential_status: { type: "string", enum: [...CREDENTIAL_STATUSES] },
          issued_date: dateProp("New issue date."),
          clear_issued_date: { type: "boolean" },
          expiry_date: dateProp("New expiry date."),
          clear_expiry_date: { type: "boolean" },
          evidence_url: { type: "string", maxLength: 2000, description: "Empty string clears it." },
          ...provenanceProps,
          expected_updated_at: expectedProp,
        },
        required: ["client_id", "credential_id"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_authority_membership",
      description: "Add ONE membership, partnership or accreditation of an expert (or the business) with an organization. The same expert, organization and relationship again updates the same membership. Use update_authority_membership to correct one by id." + UNVERIFIED,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          entity_id: idProp("The expert's (or business's) entity id."),
          organization: { type: "string", maxLength: 200 },
          relationship_type: { type: "string", enum: [...RELATIONSHIP_TYPES], default: "member" },
          membership_status: { type: "string", enum: [...MEMBERSHIP_STATUSES], default: "unknown" },
          record_key: keyProp("membership"),
          ...provenanceProps,
        },
        required: ["client_id", "entity_id", "organization"],
        additionalProperties: false,
      },
    },
    {
      name: "update_authority_membership",
      description: "Correct ONE existing membership by its id. Refused with CONFLICT if it would duplicate another membership of the same expert." + UNVERIFIED,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          membership_id: idProp("The membership to edit, from get_expert."),
          organization: { type: "string", maxLength: 200 },
          relationship_type: { type: "string", enum: [...RELATIONSHIP_TYPES] },
          membership_status: { type: "string", enum: [...MEMBERSHIP_STATUSES] },
          ...provenanceProps,
          expected_updated_at: expectedProp,
        },
        required: ["client_id", "membership_id"],
        additionalProperties: false,
      },
    },
    {
      name: "upsert_media_feature",
      description: "Record ONE piece of media coverage (a feature, interview, expert quote, earned editorial, guest post, podcast, press release or mention) by its address, optionally for one expert and linked to services. The same address for the same expert again updates the same record. Use update_media_feature to correct one by id." + UNVERIFIED,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          publication: { type: "string", maxLength: 200 },
          feature_url: { type: "string", maxLength: 2000, description: "Full http or https address of the coverage." },
          entity_id: idProp("The expert it is about. Leave out for the business as a whole."),
          coverage_type: { type: "string", enum: [...COVERAGE_TYPES], default: "mention" },
          mentioned_entity: { type: "string", maxLength: 300, description: "Who or what was named." },
          published_date: dateProp("When it was published."),
          service_ids: { type: "array", maxItems: 20, items: { type: "string", format: "uuid" }, description: "Replaces the linked services." },
          record_key: keyProp("media feature"),
          ...provenanceProps,
        },
        required: ["client_id", "publication", "feature_url"],
        additionalProperties: false,
      },
    },
    {
      name: "update_media_feature",
      description: "Correct ONE existing media feature by its id: publication, address, type, date, expert and linked services. Refused with CONFLICT if the address is already recorded for that expert. Use clear_published_date or clear_entity to clear them." + UNVERIFIED,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          media_feature_id: idProp("The media feature to edit, from get_expert."),
          publication: { type: "string", maxLength: 200 },
          feature_url: { type: "string", maxLength: 2000 },
          coverage_type: { type: "string", enum: [...COVERAGE_TYPES] },
          mentioned_entity: { type: "string", maxLength: 300, description: "Empty string clears it." },
          published_date: dateProp("New published date."),
          clear_published_date: { type: "boolean" },
          entity_id: idProp("Move it to this expert."),
          clear_entity: { type: "boolean", description: "Make it about the business as a whole." },
          service_ids: { type: "array", maxItems: 20, items: { type: "string", format: "uuid" }, description: "Replaces the linked services. An empty list clears them." },
          ...provenanceProps,
          expected_updated_at: expectedProp,
        },
        required: ["client_id", "media_feature_id"],
        additionalProperties: false,
      },
    },
    {
      name: "set_expert_services",
      description: "Set which of the client's services an expert speaks to. The list becomes exactly service_ids (an empty list clears it). Service ids come from get_expert or the client's services.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          entity_id: idProp("The expert's entity id."),
          service_ids: { type: "array", maxItems: 50, items: { type: "string", format: "uuid" } },
        },
        required: ["client_id", "entity_id", "service_ids"],
        additionalProperties: false,
      },
    },
  ];

  return { schemas, handlers, tools };
};
