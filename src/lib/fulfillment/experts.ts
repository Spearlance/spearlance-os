import type { Tables } from "@/integrations/supabase/types";
import {
  humanize,
  labelFrom,
  type VerificationStatus,
} from "@/lib/fulfillment/records";
import type {
  CredentialRow,
  EntityRow,
  MediaFeatureRow,
  MembershipRow,
  ProfileRow,
} from "@/lib/fulfillment/authority";

/**
 * Labels, option lists and pure rules for Verified Experts (expert details,
 * permissions, services). Nothing here reads or writes data.
 */

export type ExpertDetailsRow = Tables<"authority_expert_details"> & {
  /** Only a person on the team receives the contact's name. Never an email or a phone. */
  client_contact_name?: string | null;
};
export type ExpertPermissionRow = Tables<"expert_permissions"> & {
  is_active: boolean;
  is_expired: boolean;
};
export interface ExpertServiceRef {
  id: string;
  name: string;
}
export type ExpertMediaFeature = MediaFeatureRow & { service_ids: string[] };
/** A photo the expert uploaded. The stored file's path is never part of it; `url` is a signed address that lasts an hour. */
export type ExpertImage = Omit<Tables<"authority_expert_images">, "storage_path"> & {
  url: string | null;
  url_expires_at: string | null;
};

export interface ExpertCounts {
  profiles: number;
  credentials: number;
  memberships: number;
  mediaFeatures: number;
  permissions: number;
  permissionsActive: number;
  services: number;
  images: number;
}

export interface ExpertRecord {
  entity: EntityRow;
  details: ExpertDetailsRow | null;
  profiles: ProfileRow[];
  credentials: CredentialRow[];
  memberships: MembershipRow[];
  permissions: ExpertPermissionRow[];
  services: ExpertServiceRef[];
  mediaFeatures: ExpertMediaFeature[];
  images: ExpertImage[];
  counts: ExpertCounts;
}

export interface ExpertOverview {
  experts: ExpertRecord[];
  /** The day the permissions were judged on (UTC). */
  asOf: string | null;
}

/* ------------------------------------------------------------------ */
/* Value lists (the values the server accepts)                         */
/* ------------------------------------------------------------------ */

export const ONBOARDING_STAGES = [
  "invited",
  "intake_received",
  "interview_scheduled",
  "interviewed",
  "knowledge_review",
  "ready",
  "paused",
] as const;
export const ONBOARDING_STAGE_LABELS: Record<string, string> = {
  invited: "Invited",
  intake_received: "Intake received",
  interview_scheduled: "Interview scheduled",
  interviewed: "Interviewed",
  knowledge_review: "Knowledge review",
  ready: "Ready",
  paused: "Paused",
};

export const PERMISSION_TYPES = [
  "name_and_likeness",
  "quote_without_per_pitch_approval",
  "ghostwritten_byline",
  "headshot_use",
  "topics_off_limits",
  "other",
  "interview_recording",
] as const;
export const PERMISSION_TYPE_LABELS: Record<string, string> = {
  name_and_likeness: "Use of name and likeness",
  quote_without_per_pitch_approval: "Quote without approving each pitch",
  ghostwritten_byline: "Ghostwritten byline",
  headshot_use: "Use of headshot",
  topics_off_limits: "Topics off limits",
  other: "Other permission",
  interview_recording: "Recording of interviews",
};
/** These two cannot be recorded without saying what they cover. */
export const SCOPE_REQUIRED: readonly string[] = ["topics_off_limits", "other"];

export const EVIDENCE_TYPES = ["signed_form", "email", "recorded_statement", "share_link", "other"] as const;
export const EVIDENCE_TYPE_LABELS: Record<string, string> = {
  signed_form: "Signed form",
  email: "Email",
  recorded_statement: "Recorded statement",
  share_link: "Share link",
  other: "Other",
};

export const CREDENTIAL_TYPES = ["award", "certification", "licence", "accreditation", "other"] as const;
export const CREDENTIAL_STATUSES = ["active", "expired", "revoked", "pending", "unknown"] as const;
export const RELATIONSHIP_TYPES = ["member", "partner", "sponsor", "board", "accredited", "supplier", "other"] as const;
export const MEMBERSHIP_STATUSES = ["active", "lapsed", "pending", "unknown"] as const;
export const COVERAGE_TYPES = [
  "feature",
  "mention",
  "interview",
  "guest_post",
  "press_release",
  "podcast",
  "other",
  "earned_editorial",
  "expert_quote",
] as const;
export const COVERAGE_TYPE_LABELS: Record<string, string> = {
  feature: "Feature",
  mention: "Mention",
  interview: "Interview",
  guest_post: "Guest post",
  press_release: "Press release",
  podcast: "Podcast",
  other: "Other",
  earned_editorial: "Earned editorial",
  expert_quote: "Expert quote",
};

export const SHORT_BIO_MAX = 600;
export const LONG_BIO_MAX = 20000;
export const TOPICS_MAX = 20;
export const TOPIC_MAX_LENGTH = 100;

/* ------------------------------------------------------------------ */
/* Reading what the database returns                                   */
/* ------------------------------------------------------------------ */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const records = <T>(value: unknown): T[] => (Array.isArray(value) ? (value.filter(isRecord) as unknown as T[]) : []);
const count = (value: unknown): number => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0;
};
const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function parseExpert(raw: unknown): ExpertRecord | null {
  if (!isRecord(raw) || !isRecord(raw.entity) || typeof raw.entity.id !== "string") return null;
  const counts = isRecord(raw.counts) ? raw.counts : {};
  const permissions = records<ExpertPermissionRow>(raw.permissions).map((p) => ({
    ...p,
    is_active: p.is_active === true,
    is_expired: p.is_expired === true,
  }));
  return {
    entity: raw.entity as unknown as EntityRow,
    details: isRecord(raw.details)
      ? ({ ...raw.details, preferred_topics: stringList(raw.details.preferred_topics) } as unknown as ExpertDetailsRow)
      : null,
    profiles: records<ProfileRow>(raw.profiles),
    credentials: records<CredentialRow>(raw.credentials),
    memberships: records<MembershipRow>(raw.memberships),
    permissions,
    services: records<ExpertServiceRef>(raw.services).filter((s) => typeof s.id === "string"),
    mediaFeatures: records<ExpertMediaFeature>(raw.media_features).map((m) => ({ ...m, service_ids: stringList(m.service_ids) })),
    images: records<ExpertImage>(raw.images),
    counts: {
      profiles: count(counts.profiles),
      credentials: count(counts.credentials),
      memberships: count(counts.memberships),
      mediaFeatures: count(counts.media_features),
      permissions: count(counts.permissions),
      permissionsActive: count(counts.permissions_active),
      services: count(counts.services),
      images: count(counts.images),
    },
  };
}

/** Reads the answer of fulfillment_expert_overview. Anything malformed is dropped rather than guessed at. */
export function parseExpertOverview(value: unknown): ExpertOverview {
  if (!isRecord(value)) return { experts: [], asOf: null };
  const experts = (Array.isArray(value.experts) ? value.experts : []).flatMap((e) => {
    const parsed = parseExpert(e);
    return parsed ? [parsed] : [];
  });
  return { experts, asOf: typeof value.as_of === "string" ? value.as_of : null };
}

/* ------------------------------------------------------------------ */
/* Rules                                                               */
/* ------------------------------------------------------------------ */

export type PermissionState = "active" | "expired" | "revoked";

/** Revoked beats everything; a grant past its end date is expired; anything else that is in force is active. */
export function permissionState(permission: Pick<ExpertPermissionRow, "status" | "is_active" | "is_expired">): PermissionState {
  if (permission.status === "revoked") return "revoked";
  if (permission.is_expired || permission.status === "expired") return "expired";
  return permission.is_active ? "active" : "expired";
}

export const PERMISSION_STATE_LABELS: Record<PermissionState, string> = {
  active: "In force",
  expired: "Expired",
  revoked: "Revoked",
};

export const permissionTypeLabel = (type: string | null | undefined) => labelFrom(PERMISSION_TYPE_LABELS, type);
export const stageLabel = (stage: string | null | undefined) => labelFrom(ONBOARDING_STAGE_LABELS, stage);

/** One sentence about the dates of a permission. */
export function permissionDates(p: Pick<ExpertPermissionRow, "granted_on" | "expires_on" | "revoked_at">): string {
  const parts = [`Granted ${p.granted_on}`];
  if (p.expires_on) parts.push(`ends ${p.expires_on}`);
  else parts.push("no end date");
  if (p.revoked_at) parts.push(`revoked ${p.revoked_at.slice(0, 10)}`);
  return parts.join(", ");
}

/** Splits a list typed one per line (or comma separated) into topics: trimmed, de-duplicated, in order. */
export function parseTopics(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[\n,]+/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
}

/** Why a list of topics cannot be saved, or null when it can. */
export function topicsProblem(value: string): string | null {
  const topics = parseTopics(value);
  if (topics.length > TOPICS_MAX) return `Use at most ${TOPICS_MAX} topics.`;
  if (topics.some((t) => t.length > TOPIC_MAX_LENGTH)) return `Keep each topic to ${TOPIC_MAX_LENGTH} characters or fewer.`;
  return null;
}

/** The verification an expert row shows: the details record when there is one, otherwise the entity itself. */
export function expertVerification(expert: Pick<ExpertRecord, "entity" | "details">): VerificationStatus | string {
  return expert.details?.verification_status ?? expert.entity.verification_status ?? "needs_review";
}

/** The permissions currently in force, for a quick answer to "may we use this?". */
export const activePermissionTypes = (expert: Pick<ExpertRecord, "permissions">): string[] =>
  expert.permissions.filter((p) => permissionState(p) === "active").map((p) => p.permission_type);

/** The value shown when no stage has been recorded. */
export const NO_DETAILS = "No details yet";

export const mediaCoverageLabel = (type: string | null | undefined) => labelFrom(COVERAGE_TYPE_LABELS, type);
export const typeLabel = (type: string | null | undefined) => humanize(type ?? "");
