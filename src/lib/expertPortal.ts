// Client for the public expert approvals page. Deliberately NOT the app's Supabase client: the
// expert has no account, and the page must never carry a Supabase session. It is plain fetch.
//
// The link token goes in the Authorization header (never in a URL), the session in x-expert-session.
// Both live in memory only, in the caller (the page): nothing here stores anything.

export type PortalFailure = "not_found" | "signin_required" | "invalid_credentials" | "locked" | "rate_limited" | "invalid" | "changed" | "unavailable";

export class PortalError extends Error {
  failure: PortalFailure;
  fields: string[];
  constructor(failure: PortalFailure, fields: string[] = []) {
    // The message never carries the token, a session, a password or the server's text.
    super(failure);
    this.failure = failure;
    this.fields = fields;
  }
}

export interface PortalCredential {
  id: string;
  credential_name: string;
  credential_type: string;
  issuer: string;
  credential_number: string | null;
  credential_status: string;
  issued_date: string | null;
  expiry_date: string | null;
  evidence_url: string | null;
  review: "confirmed" | "awaiting_review";
}
export interface PortalMembership {
  id: string;
  organization: string;
  relationship_type: string;
  membership_status: string;
  review: "confirmed" | "awaiting_review";
}
export interface PortalProfileLink {
  id: string;
  platform_name: string;
  profile_type: string;
  profile_url: string;
  review: "confirmed" | "awaiting_review";
}
export interface PortalPermission {
  permission_type: string;
  status: "in_force" | "expired" | "revoked" | "not_started";
  granted_on: string | null;
  expires_on: string | null;
}
export interface PortalMediaFeature {
  publication: string;
  feature_url: string;
  coverage_type: string;
  published_date: string | null;
}
export interface PortalImage {
  id: string;
  kind: "main" | "additional";
  caption: string | null;
  alt_text: string | null;
  width: number | null;
  height: number | null;
  review: "confirmed" | "awaiting_review";
  /** A signed, one-hour address for showing the photo. It is not the stored file's path. */
  url: string | null;
  url_expires_at: string | null;
}
export interface PortalProfile {
  business_name: string | null;
  expert: { name: string; role_title: string | null; description: string | null; review: "confirmed" | "awaiting_review" };
  details: {
    short_bio: string | null;
    long_bio: string | null;
    headshot_url: string | null;
    preferred_topics: string[];
    availability_notes: string | null;
    review: "confirmed" | "awaiting_review";
  };
  onboarding_submitted: boolean;
  credentials: PortalCredential[];
  memberships: PortalMembership[];
  profile_links: PortalProfileLink[];
  permissions: PortalPermission[];
  media_features: PortalMediaFeature[];
  images: PortalImage[];
  approvals: unknown[];
  /** How many pitches wait for this expert's approval. Older answers may not have it. */
  waiting_count?: number;
  /** The two parts of waiting_count. Older answers may not have them. */
  waiting_pitches?: number;
  waiting_knowledge?: number;
}

/** One statement put to THIS expert. Never our notes, who proposed it, its sensitivity or any status column. */
export interface PortalKnowledge {
  id: string;
  statement: string;
  topic: string | null;
  item_type: string;
  source_excerpt: string | null;
  interview_title: string | null;
  interview_date: string | null;
  state: "needs_you" | "confirmed" | "not_right";
  /** The expert confirmed their own corrected wording and our team has yet to check it. */
  team_review_pending: boolean;
  confirmed_at: string | null;
  reject_reason: string | null;
  updated_at: string;
}
/** Takes the waiting counts out of any portal answer that carries them. */
export interface WaitingCounts { waiting_count?: number; waiting_pitches?: number; waiting_knowledge?: number }
export const mergeWaiting = (profile: PortalProfile, out: WaitingCounts): PortalProfile => {
  if (typeof out.waiting_count !== "number") return profile;
  const next = { ...profile, waiting_count: out.waiting_count, waiting_pitches: out.waiting_pitches ?? profile.waiting_pitches, waiting_knowledge: out.waiting_knowledge ?? profile.waiting_knowledge };
  return next.waiting_count === profile.waiting_count && next.waiting_pitches === profile.waiting_pitches && next.waiting_knowledge === profile.waiting_knowledge ? profile : next;
};
export const KNOWLEDGE_TYPE_LABELS: Record<string, string> = {
  fact: "Fact", opinion: "Opinion", story: "Story", statistic: "Number", process: "How you do it", quote: "Quote",
};

export type PitchStage = "preparing" | "needs_approval" | "approved" | "submitted" | "selected" | "published" | "declined" | "expired";
/** One of THIS expert's pitches, as the page may see it. Never internal notes, scores or staff names. */
export interface PortalPitch {
  id: string;
  stage: PitchStage;
  outlet: string | null;
  kind: string | null;
  request_summary: string | null;
  request_detail: string | null;
  source_link: string | null;
  deadline: string | null;
  is_overdue: boolean;
  match_rationale: string | null;
  draft_text: string | null;
  expert_input: string | null;
  approved_at: string | null;
  approved_name: string | null;
  approved_by_standing_permission: boolean;
  declined_at: string | null;
  declined_by: "expert" | "outlet" | null;
  decline_reason: string | null;
  submitted_at: string | null;
  outcome_recorded_at: string | null;
  placement_url: string | null;
  updated_at: string;
}

export const KIND_LABELS: Record<string, string> = {
  media_query: "Press request", podcast: "Podcast", byline: "Guest article", speaking: "Speaking", award: "Award", other: "Opportunity",
};

/** Whole days from today to a date (negative when past). Uses the local calendar day. */
export function daysUntil(date: string | null | undefined, now: Date = new Date()): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((a - b) / 86400000);
}

export function dueText(date: string | null | undefined, now: Date = new Date()): { text: string; tone: "overdue" | "soon" | "calm" } | null {
  const n = daysUntil(date, now);
  if (n === null) return null;
  if (n < 0) return { text: n === -1 ? "Overdue by 1 day" : `Overdue by ${-n} days`, tone: "overdue" };
  if (n === 0) return { text: "Due today", tone: "soon" };
  if (n === 1) return { text: "Due tomorrow", tone: "soon" };
  return { text: `Due in ${n} days`, tone: n <= 3 ? "soon" : "calm" };
}


export interface PortalSession {
  session: string;
  expires_at: string;
}

/** One call to the page's backend, as the page passes it to its parts. */
export type Call = <T = Record<string, unknown>>(action: string, fields?: Record<string, unknown>) => Promise<T>;

const ENDPOINT = () => `${import.meta.env.VITE_SUPABASE_URL ?? ""}/functions/v1/expert-portal`;

const FAILURES: PortalFailure[] = ["not_found", "signin_required", "invalid_credentials", "locked", "rate_limited", "invalid", "changed", "unavailable"];

/** One call. `token` is the link token, `session` the session token; both are sent as headers only. */
export async function portalCall<T = Record<string, unknown>>(
  action: string,
  fields: Record<string, unknown>,
  token: string,
  session?: string | null,
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  if (session) headers["x-expert-session"] = session;
  let res: Response;
  try {
    res = await fetch(ENDPOINT(), {
      method: "POST",
      headers,
      body: JSON.stringify({ action, ...fields }),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new PortalError("unavailable");
  }
  let body: { error?: string; fields?: unknown } & Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  if (res.ok) return body as T;
  const failure = FAILURES.includes(body.error as PortalFailure) ? (body.error as PortalFailure) : res.status === 404 ? "not_found" : "unavailable";
  const names = Array.isArray(body.fields) ? body.fields.filter((f): f is string => typeof f === "string") : [];
  throw new PortalError(failure, names);
}

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;

/** Plain-language labels. */
export const CREDENTIAL_TYPES = [
  ["certification", "Certification"], ["licence", "Licence"], ["award", "Award"], ["accreditation", "Accreditation"], ["other", "Other"],
] as const;
export const CREDENTIAL_STATUSES = [
  ["active", "Current"], ["pending", "Pending"], ["expired", "Expired"], ["revoked", "Revoked"], ["unknown", "Not sure"],
] as const;
export const RELATIONSHIPS = [
  ["member", "Member"], ["board", "Board member"], ["partner", "Partner"], ["sponsor", "Sponsor"], ["accredited", "Accredited by"], ["supplier", "Supplier"], ["other", "Other"],
] as const;
export const MEMBERSHIP_STATUSES = [["active", "Current"], ["pending", "Pending"], ["lapsed", "Lapsed"], ["unknown", "Not sure"]] as const;
export const PROFILE_LINK_TYPES = [
  ["professional", "Professional profile"], ["social", "Social profile"], ["directory", "Directory listing"], ["author_bio", "Author page"],
  ["podcast_profile", "Podcast profile"], ["expert_platform", "Expert platform"], ["licensing", "Licence lookup"], ["review_site", "Review site"], ["other", "Other"],
] as const;
export const PERMISSION_LABELS: Record<string, string> = {
  name_and_likeness: "Use your name and likeness",
  quote_without_per_pitch_approval: "Quote you without asking each time",
  ghostwritten_byline: "Publish writing under your name",
  headshot_use: "Use your headshot",
  topics_off_limits: "Topics that are off limits",
  other: "Other",
  interview_recording: "Record your interviews",
};
export const PERMISSION_STATUS_LABELS: Record<string, string> = {
  in_force: "In effect", expired: "Expired", revoked: "Withdrawn", not_started: "Starts later",
};
export const COVERAGE_LABELS: Record<string, string> = {
  feature: "Feature", mention: "Mention", interview: "Interview", guest_post: "Guest article", press_release: "Press release", podcast: "Podcast",
  other: "Other", earned_editorial: "Editorial coverage", expert_quote: "Quote",
};
export const labelOf = (list: readonly (readonly [string, string])[], value: string) => list.find(([v]) => v === value)?.[1] ?? value;
export const REVIEW_LABEL = { confirmed: "Confirmed by Spearlance", awaiting_review: "Awaiting review" } as const;

/** Only ever put an address in a link when it is http or https. */
export const safeHref = (url: string | null | undefined): string | undefined => (url && /^https?:\/\//i.test(url) ? url : undefined);
