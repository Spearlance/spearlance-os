// Expert interviews, transcripts and the verified knowledge base for the staff screens: types, labels and the
// rules for which action fits which state. The database enforces every rule; this only decides what to OFFER so a
// person is never shown a button the server would refuse.

export const INTERVIEW_FORMATS = [["call", "Phone call"], ["video", "Video call"], ["in_person", "In person"], ["written", "Written answers"], ["other", "Other"]] as const;
export const INTERVIEW_STATUSES = [["scheduled", "Scheduled"], ["completed", "Completed"], ["cancelled", "Cancelled"]] as const;
export const ITEM_TYPES = [["fact", "Fact"], ["opinion", "Opinion"], ["story", "Story"], ["statistic", "Statistic"], ["process", "Process"], ["quote", "Quote"]] as const;
export const SENSITIVITIES = [["public", "Fine to use"], ["ask_first", "Ask before each use"], ["never", "Never use"]] as const;
export const TRANSCRIPT_SOURCE_LABELS: Record<string, string> = { pasted: "Pasted", uploaded_file: "Uploaded text file", transcribed: "Transcribed" };
export const MEDIA_RETENTION_DAYS = 90;
export const MAX_TRANSCRIPT_CHARS = 500000;
export const MAX_MEDIA_BYTES = 524288000;
export const MEDIA_ACCEPT = "audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav,audio/webm,audio/ogg,audio/aac,video/mp4,video/quicktime,video/webm,.mp3,.m4a,.wav,.webm,.ogg,.aac,.mp4,.mov";
export const MEDIA_MIMES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/wav", "audio/x-wav", "audio/webm", "audio/ogg", "audio/aac", "video/mp4", "video/quicktime", "video/webm"];
export const TRANSCRIPT_ACCEPT = ".txt,.vtt,.srt,.md,text/plain,text/vtt,text/markdown";

export const labelIn = (list: readonly (readonly [string, string])[], value: string | null | undefined): string =>
  list.find(([v]) => v === value)?.[1] ?? (value ? value.replace(/_/g, " ") : "");

export interface InterviewRow {
  id: string;
  client_id: string;
  entity_id: string;
  title: string;
  interview_date: string | null;
  interviewer_name: string | null;
  format: string;
  topics: string[];
  status: string;
  transcript_status: "none" | "awaiting_transcription" | "ready";
  transcript_source: string | null;
  transcript_chars: number;
  transcript_text?: string | null;
  notes?: string | null;
  has_media: boolean;
  media_pending: boolean;
  media_expired: boolean;
  media_mime: string | null;
  media_bytes: number | null;
  media_delete_after: string | null;
  media_purged_at: string | null;
  days_until_media_deleted: number | null;
  knowledge_counts: { total: number; proposed: number; waiting_expert: number; usable: number; rejected: number } | null;
  updated_at: string;
  created_at: string;
}

export interface KnowledgeRow {
  id: string;
  client_id: string;
  entity_id: string;
  interview_id: string | null;
  interview_title: string | null;
  interview_date: string | null;
  statement: string;
  topic: string | null;
  item_type: string;
  source_excerpt: string | null;
  source_offset: number | null;
  sensitivity: "public" | "ask_first" | "never";
  team_status: "proposed" | "confirmed" | "rejected";
  team_confirmed_by_name: string | null;
  team_confirmed_at: string | null;
  expert_status: "not_asked" | "awaiting" | "confirmed" | "rejected";
  expert_confirmed_at: string | null;
  expert_confirmed_name: string | null;
  reject_reason: string | null;
  rejected_by: "team" | "expert" | null;
  proposed_by_kind: string;
  is_usable: boolean;
  updated_at: string;
}

export interface KnowledgeCounts { total: number; proposed: number; waiting_expert: number; usable: number; rejected: number }

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

export const parseInterviews = (raw: unknown): InterviewRow[] => arr(obj(raw).interviews) as unknown as InterviewRow[];
export const parseInterview = (raw: unknown): InterviewRow => obj(obj(raw).interview) as unknown as InterviewRow;
export function parseKnowledge(raw: unknown): { items: KnowledgeRow[]; counts: KnowledgeCounts } {
  const r = obj(raw);
  const c = obj(r.counts);
  return {
    items: arr(r.items) as unknown as KnowledgeRow[],
    counts: { total: num(c.total), proposed: num(c.proposed), waiting_expert: num(c.waiting_expert), usable: num(c.usable), rejected: num(c.rejected) },
  };
}

/** The four groups a person works through, in the order they are shown. */
export type KnowledgeGroup = "proposed" | "waiting_expert" | "usable" | "rejected";
export const KNOWLEDGE_GROUP_LABELS: Record<KnowledgeGroup, string> = {
  proposed: "Proposed",
  waiting_expert: "Confirmed by team, waiting for expert",
  usable: "Confirmed by both (usable)",
  rejected: "Rejected",
};
export const KNOWLEDGE_GROUP_ORDER: KnowledgeGroup[] = ["proposed", "waiting_expert", "usable", "rejected"];

export function groupOf(k: Pick<KnowledgeRow, "team_status" | "expert_status">): KnowledgeGroup {
  if (k.team_status === "rejected" || k.expert_status === "rejected") return "rejected";
  if (k.team_status === "proposed") return "proposed";
  return k.expert_status === "confirmed" ? "usable" : "waiting_expert";
}

export type KnowledgeAction = "confirm" | "reject" | "ask_expert" | "edit";

/** What a person may do with a statement. Agents never use this screen; the expert's own answer has no button here. */
export function knowledgeActionsFor(k: Pick<KnowledgeRow, "team_status" | "expert_status" | "sensitivity">): KnowledgeAction[] {
  const out: KnowledgeAction[] = [];
  if (k.team_status === "proposed") out.push("confirm");
  if (k.team_status === "confirmed" && k.sensitivity !== "never" && (k.expert_status === "not_asked" || k.expert_status === "rejected")) out.push("ask_expert");
  if (k.team_status !== "rejected") out.push("reject");
  out.push("edit");
  return out;
}

/** One plain line saying where the statement stands. */
export function knowledgeStatusLine(k: KnowledgeRow): string {
  if (k.team_status === "rejected") return `Rejected by the team${k.reject_reason ? `: ${k.reject_reason}` : ""}`;
  if (k.expert_status === "rejected") return `The expert said this is not right${k.reject_reason ? `: ${k.reject_reason}` : ""}`;
  if (k.team_status === "proposed" && k.expert_status === "confirmed") return "The expert confirmed their own wording. The team still has to confirm it.";
  if (k.team_status === "proposed") return `Proposed by ${k.proposed_by_kind === "agent" ? "an agent" : "the team"}. Nobody has confirmed it.`;
  if (k.expert_status === "awaiting") return "Confirmed by the team. Waiting for the expert.";
  if (k.expert_status === "not_asked") return "Confirmed by the team. The expert has not been asked yet.";
  return k.sensitivity === "never" ? "Confirmed by both, but marked never to use." : "Confirmed by the team and by the expert.";
}

/** "Audio is deleted after 90 days (due Mar 3, 2027)", or what became of it. */
export function retentionLine(i: Pick<InterviewRow, "has_media" | "media_pending" | "media_expired" | "media_delete_after" | "media_purged_at" | "days_until_media_deleted">, fmt: (d: string) => string): string | null {
  if (i.media_purged_at) return "The recording was deleted. The transcript is kept.";
  if (i.media_pending) return "A recording upload was started but not finished.";
  if (!i.has_media || !i.media_delete_after) return null;
  const due = fmt(i.media_delete_after);
  if (i.media_expired) return `Audio is deleted after ${MEDIA_RETENTION_DAYS} days. It was due ${due}: remove it now.`;
  return `Audio is deleted after ${MEDIA_RETENTION_DAYS} days (due ${due}).`;
}

export const transcriptStatusLabel = (s: InterviewRow["transcript_status"]): string =>
  s === "ready" ? "Transcript ready" : s === "awaiting_transcription" ? "Audio stored, waiting for a transcript" : "No transcript yet";

/**
 * Reads a transcript file in the browser. Plain text, VTT, SRT or Markdown only; the text is cleaned of caption
 * numbers and time codes for .vtt and .srt so only the words remain. Nothing is sent anywhere.
 */
export function cleanCaptions(name: string, text: string): string {
  const lower = name.toLowerCase();
  if (!lower.endsWith(".vtt") && !lower.endsWith(".srt")) return text.trim();
  const out: string[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const l = line.trim();
    if (l === "" || l === "WEBVTT" || /^\d+$/.test(l) || /^\d{1,2}:\d{2}(:\d{2})?[.,]\d{3}\s+-->/.test(l) || /^(NOTE|STYLE)\b/.test(l)) continue;
    out.push(l.replace(/<[^>]+>/g, ""));
  }
  return out.join("\n").trim();
}

export function formatBytes(n: number | null | undefined): string {
  if (!n) return "";
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
