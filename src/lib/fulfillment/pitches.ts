// Expert pitches for the staff screens: types, labels and the rules for which action fits which stage.
// The database enforces every rule; this only decides what to OFFER so a person is never shown a button
// the server would refuse.

export const PITCH_STAGES = ["matched", "drafting", "awaiting_approval", "approved", "submitted", "selected", "published", "declined", "expired", "withdrawn"] as const;
export type PitchStage = (typeof PITCH_STAGES)[number];

export const PITCH_STAGE_LABELS: Record<PitchStage, string> = {
  matched: "Matched",
  drafting: "Drafting",
  awaiting_approval: "Awaiting expert approval",
  approved: "Approved, not yet submitted",
  submitted: "Submitted",
  selected: "Selected",
  published: "Published",
  declined: "Declined",
  expired: "Expired",
  withdrawn: "Withdrawn",
};

export const PROVIDER_LABELS: Record<string, string> = { featured: "Featured", manual: "Manual", review_mining: "Review mining", other: "Other" };
export const PROVIDERS = ["featured", "manual", "review_mining", "other"] as const;
export const KIND_LABELS: Record<string, string> = {
  media_query: "Media query", podcast: "Podcast", byline: "Byline", speaking: "Speaking", award: "Award", other: "Other",
};
export const OPPORTUNITY_KINDS = ["media_query", "podcast", "byline", "speaking", "award", "other"] as const;
export const SUBMISSION_CHANNELS = [["featured", "Featured"], ["email", "Email"], ["form", "Web form"], ["other", "Other"]] as const;

export interface PitchRow {
  id: string;
  client_id: string;
  opportunity_id: string;
  entity_id: string;
  expert_name: string;
  stage: PitchStage;
  match_score: number | null;
  match_rationale: string | null;
  draft_text: string | null;
  draft_last_edited_by: string | null;
  expert_input: string | null;
  approved_at: string | null;
  approved_via: "expert_portal" | "standing_permission" | null;
  approved_name: string | null;
  approved_by: string | null;
  approved_by_name: string | null;
  approval_permission_id: string | null;
  approval_valid: boolean;
  standing_permission_active: boolean;
  standing_permission_id: string | null;
  declined_at: string | null;
  declined_by: string | null;
  decline_reason: string | null;
  withdrawn_at: string | null;
  withdrawn_reason: string | null;
  submitted_at: string | null;
  submitted_by_kind: string | null;
  submission_channel: string | null;
  provider_submission_id: string | null;
  outcome_recorded_at: string | null;
  placement_url: string | null;
  media_feature_id: string | null;
  media_feature_verification: string | null;
  task_ref_id: string | null;
  deadline: string | null;
  days_until_deadline: number | null;
  is_overdue: boolean;
  outlet: string | null;
  opportunity_title: string;
  opportunity_kind: string | null;
  provider: string;
  updated_at: string;
  created_at: string;
  /** The knowledge statements the wording relies on, and how many are not confirmed by both the team and the expert. */
  knowledge_items?: { id: string; statement: string; topic: string | null; team_status: string; expert_status: string; is_usable: boolean }[];
  unverified_knowledge_count?: number;
}

export interface PipelineOpportunity {
  id: string;
  title: string;
  outlet: string | null;
  provider: string;
  provider_result_id: string | null;
  opportunity_kind: string | null;
  opportunity_stage: string;
  opportunity_deadline: string | null;
  request_summary: string | null;
  request_detail: string | null;
  internal_notes: string | null;
  source_link: string | null;
  pitches: PitchRow[];
}

export interface Pipeline {
  opportunities: PipelineOpportunity[];
  countsByStage: Record<string, number>;
}

export interface BuildingSummary {
  from: string;
  to: string;
  opportunitiesRecorded: number;
  pitchesByStage: Record<string, number>;
  approvalsTotal: number;
  approvalsByExpert: number;
  approvalsUnderPermission: number;
  submissions: number;
  selectionRate: number | null;
  placements: number;
  placementsVerified: number;
  overdueNow: number;
  waitingForExpertNow: number;
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

export function parsePipeline(raw: unknown): Pipeline {
  const r = obj(raw);
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(r.counts_by_stage))) counts[k] = num(v);
  return {
    opportunities: arr(r.opportunities).map((o) => ({ ...(o as unknown as PipelineOpportunity), pitches: arr(o.pitches) as unknown as PitchRow[] })),
    countsByStage: counts,
  };
}

export function parseSummary(raw: unknown): BuildingSummary {
  const r = obj(raw);
  const a = obj(r.approvals);
  const by: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(r.pitches_by_stage))) by[k] = num(v);
  return {
    from: String(r.from ?? ""), to: String(r.to ?? ""),
    opportunitiesRecorded: num(r.opportunities_recorded), pitchesByStage: by,
    approvalsTotal: num(a.total), approvalsByExpert: num(a.by_expert), approvalsUnderPermission: num(a.under_standing_permission),
    submissions: num(r.submissions), selectionRate: r.selection_rate === null || r.selection_rate === undefined ? null : num(r.selection_rate),
    placements: num(r.placements), placementsVerified: num(r.placements_verified), overdueNow: num(r.overdue_now), waitingForExpertNow: num(r.waiting_for_expert_now),
  };
}

/** Every pitch of the pipeline in one list, each with its opportunity's request fields beside it. */
export function flattenPitches(p: Pipeline): PitchRow[] {
  return p.opportunities.flatMap((o) => o.pitches);
}

export type PitchAction = "save_draft" | "request_approval" | "approve_under_permission" | "record_submission" | "record_outcome" | "withdraw";

/**
 * What a person can do with a pitch at its stage. Agents never use this screen. Approving under a standing
 * permission is offered ONLY while an active permission exists; the expert's own approval has no button here.
 */
export function actionsFor(p: Pick<PitchRow, "stage" | "draft_text" | "standing_permission_active">): PitchAction[] {
  const out: PitchAction[] = [];
  const hasText = !!p.draft_text && p.draft_text.trim().length > 0;
  switch (p.stage) {
    case "matched": out.push("save_draft", "withdraw"); break;
    case "drafting": out.push("save_draft"); if (hasText) out.push("request_approval"); out.push("withdraw"); break;
    case "awaiting_approval": out.push("save_draft"); if (p.standing_permission_active && hasText) out.push("approve_under_permission"); out.push("withdraw"); break;
    case "approved": out.push("save_draft", "record_submission", "withdraw"); break;
    case "submitted": case "selected": out.push("record_outcome"); break;
    default: break;
  }
  return out;
}

/** The outcomes that make sense next. Published only follows selected. */
export function outcomesFor(stage: PitchStage): { value: "selected" | "declined" | "expired" | "published"; label: string }[] {
  if (stage === "submitted") return [{ value: "selected", label: "Selected" }, { value: "declined", label: "Declined by the outlet" }, { value: "expired", label: "Expired" }];
  if (stage === "selected") return [{ value: "published", label: "Published" }];
  return [];
}

/** Plain-language evidence line for who approved a pitch, how and when. */
export function approvalEvidence(p: Pick<PitchRow, "approved_at" | "approved_via" | "approved_name" | "approved_by_name" | "approval_valid">, formatDateTime: (iso: string) => string): string | null {
  if (!p.approved_at || !p.approved_via) return null;
  const when = formatDateTime(p.approved_at);
  const who = p.approved_via === "expert_portal"
    ? `The expert approved it on their page, signing as "${p.approved_name ?? "(no name)"}"`
    : `${p.approved_by_name ?? "A team member"} approved it under the expert's standing permission to be quoted without asking each time`;
  return `${who}, ${when}.${p.approval_valid ? "" : " The wording has changed since."}`;
}

export const dueLabel = (p: Pick<PitchRow, "deadline" | "days_until_deadline" | "is_overdue">): string | null => {
  if (!p.deadline || p.days_until_deadline === null || p.days_until_deadline === undefined) return null;
  const n = p.days_until_deadline;
  if (p.is_overdue) return n === -1 ? "Overdue by 1 day" : `Overdue by ${-n} days`;
  if (n === 0) return "Due today";
  if (n < 0) return `Deadline passed ${-n} day${n === -1 ? "" : "s"} ago`;
  return n === 1 ? "Due tomorrow" : `Due in ${n} days`;
};
