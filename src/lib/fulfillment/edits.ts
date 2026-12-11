import { z } from "zod";
import { humanize, labelFrom } from "@/lib/fulfillment/records";
import { GENERIC_ERROR } from "@/lib/fulfillment/work";

/**
 * Limits, option lists and pure helpers for creating and correcting
 * Fulfillment records by hand. The limits restate the ones the server
 * applies (the server stays the authority). Nothing here reads or writes data.
 */

/* ------------------------------------------------------------------ */
/* Field rules                                                         */
/* ------------------------------------------------------------------ */

const HTTP_URL = /^https?:\/\/[^\s]+$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const tooLong = (max: number) => `Keep this to ${max} characters or fewer.`;
export const URL_MESSAGE = "Enter a full web address that starts with http:// or https://.";

/** Text that must be filled in. */
export const requiredText = (max: number, message = "This is required.") =>
  z.string().trim().min(1, message).max(max, tooLong(max));
/** Text that may be left empty. */
export const optionalText = (max: number) => z.string().trim().max(max, tooLong(max));
/** A web address that may be left empty. */
export const optionalUrl = z
  .string()
  .trim()
  .max(2000, tooLong(2000))
  .refine((v) => v === "" || HTTP_URL.test(v), URL_MESSAGE);
export const requiredUrl = z.string().trim().min(1, "Enter the web address.").max(2000, tooLong(2000)).regex(HTTP_URL, URL_MESSAGE);

export function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
/** A date that may be left empty. */
export const optionalDate = z.string().refine((v) => v === "" || isRealDate(v), "Enter a real date, or leave it empty.");
export const optionalEmail = z
  .string()
  .trim()
  .max(254, tooLong(254))
  .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email address, or leave it empty.");
/** A list of chosen record ids. */
export const idList = (max: number, noun: string) => z.array(z.string()).max(max, `Choose ${max} ${noun} or fewer.`);

/* ------------------------------------------------------------------ */
/* Option lists (the values the server accepts)                        */
/* ------------------------------------------------------------------ */

export interface Option {
  value: string;
  label: string;
}
export const options = (values: readonly string[], labels: Record<string, string> = {}): Option[] =>
  values.map((value) => ({ value, label: labelFrom(labels, value) }));

export const PAGE_TYPES = ["home", "service", "location", "blog", "faq", "about", "contact", "legal", "landing", "case_study", "pillar", "other"] as const;
export const CONTENT_STATUSES = ["planned", "draft", "published", "needs_update", "archived"] as const;
export const INDEX_STATUSES = ["indexed", "not_indexed", "blocked", "unknown"] as const;
export const ENGINES = ["google", "bing", "youtube", "other"] as const;
export const DEVICES = ["desktop", "mobile", "not_applicable"] as const;
export const KEYWORD_INTENTS = ["informational", "navigational", "commercial", "transactional", "local", "unknown"] as const;
export const KEYWORD_STATUSES = ["tracked", "candidate", "paused", "retired"] as const;
export const QUESTION_INTENTS = ["informational", "commercial", "transactional", "navigational", "local"] as const;
export const PRIORITIES = ["low", "medium", "high"] as const;
export const QUESTION_STATUSES = ["active", "archived"] as const;
export const ENTITY_TYPES = ["business", "expert"] as const;
export const ENTITY_STATUSES = ["active", "former", "retired"] as const;
export const PROFILE_TYPES = ["social", "directory", "professional", "licensing", "knowledge_base", "review_site", "other", "author_bio", "official_bio", "podcast_profile", "expert_platform"] as const;
export const SAMEAS = ["eligible", "not_eligible", "unknown"] as const;
export const OPPORTUNITY_TYPES = ["backlink", "citation", "media_feature", "membership", "credential", "review", "profile", "other"] as const;
export const AUTO_RENEWAL = ["on", "off", "unknown"] as const;
export const ACCOUNT_ROLES = ["registrar", "dns", "hosting", "other"] as const;
export const ACCESS_STATUSES = ["active", "pending", "revoked", "unknown"] as const;
export const PLATFORMS = ["duda", "wordpress", "webflow", "shopify", "custom", "other"] as const;
export const APPROVAL_AUTHORITIES = ["none", "content", "publish", "spend", "all"] as const;
export const CONTACT_STATUSES = ["active", "former"] as const;

/** Said under every list of links: a person's choice replaces the list and counts as confirmed. */
export const LINK_SET_NOTE =
  "If you change this list, exactly the ticked ones are kept, and they are saved as links confirmed by you.";

export const ACCOUNT_ROLE_LABELS: Record<string, string> = {
  registrar: "Registrar",
  dns: "DNS",
  hosting: "Hosting",
  other: "Other",
};

/* ------------------------------------------------------------------ */
/* What changed                                                        */
/* ------------------------------------------------------------------ */

type FormValue = string | boolean | string[];
export type FormValues = Record<string, FormValue>;

const normalize = (value: FormValue): FormValue =>
  typeof value === "string" ? value.trim() : Array.isArray(value) ? [...value].sort() : value;
const same = (a: FormValue, b: FormValue) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

/**
 * Only the fields that differ from the record as it was when the form was
 * opened, with text trimmed. Empty when nothing changed. An emptied text
 * field comes back as "", which the server reads as "clear it".
 */
export function changedValues<V extends FormValues>(initial: V, values: V): Partial<V> {
  const changes: Partial<V> = {};
  for (const key of Object.keys(values) as (keyof V)[]) {
    if (initial[key] === undefined || !same(initial[key], values[key])) {
      const value = values[key];
      changes[key] = (typeof value === "string" ? value.trim() : value) as V[keyof V];
    }
  }
  return changes;
}

/** For a new record: every field that has something in it. Empty text and empty lists are left out. */
export function filledValues<V extends FormValues>(values: V): Partial<V> {
  const filled: Partial<V> = {};
  for (const key of Object.keys(values) as (keyof V)[]) {
    const value = values[key];
    if (typeof value === "string") {
      if (value.trim() !== "") filled[key] = value.trim() as V[keyof V];
    } else if (Array.isArray(value)) {
      if (value.length > 0) filled[key] = value;
    } else if (value !== undefined) {
      filled[key] = value;
    }
  }
  return filled;
}

/** Copies the named keys that are present. */
export function pick<T extends Record<string, unknown>>(source: T, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) if (source[key] !== undefined) out[key] = source[key];
  return out;
}

/** The version of the record the form was opened with, when the record carries one. */
export const expectedVersion = (updatedAt: string | null | undefined): { expected_updated_at?: string } =>
  typeof updatedAt === "string" && updatedAt !== "" ? { expected_updated_at: updatedAt } : {};

/** A date field: a new date is sent as itself, an emptied one as the "clear" flag. */
export function dateChange(value: string | undefined, dateKey: string, clearKey: string): Record<string, unknown> {
  if (value === undefined) return {};
  return value === "" ? { [clearKey]: true } : { [dateKey]: value };
}

/** One entry per line or comma; blanks and repeats are dropped. */
export const splitLines = (value: string): string[] => [
  ...new Set(
    value
      .split(/[\n,]+/)
      .map((v) => v.trim())
      .filter(Boolean),
  ),
];

/* ------------------------------------------------------------------ */
/* Refusals                                                            */
/* ------------------------------------------------------------------ */

const FALLBACKS: Record<string, string> = {
  CONFLICT: "This record was changed by someone else since you opened it. Reload it and try again.",
  INVALID_INPUT: "Something in the form is not accepted. Check the fields and try again.",
  FORBIDDEN: "Your account is not allowed to make this change.",
  NOT_FOUND: "This record could not be found. It may have been archived.",
  MODULE_DISABLED: "This module is not active for the client, so nothing was saved.",
  RATE_LIMITED: "Too many changes in a short time. Wait a minute and try again.",
};

export interface EditError {
  code: string | null;
  message: string;
  /** The record may have changed underneath the form, so reloading is offered. */
  conflict: boolean;
}

/** The server's own words when it gave any; otherwise a plain sentence for the code. */
export function editError(error: unknown): EditError {
  const code = typeof (error as { code?: unknown } | null)?.code === "string" ? (error as { code: string }).code : null;
  const raw = error instanceof Error ? error.message.trim() : "";
  const message = raw && raw !== GENERIC_ERROR ? raw : ((code && FALLBACKS[code]) ?? GENERIC_ERROR);
  return { code, message, conflict: code === "CONFLICT" };
}

export const isForbidden = (error: unknown) => editError(error).code === "FORBIDDEN";

/* ------------------------------------------------------------------ */
/* Verification and history                                            */
/* ------------------------------------------------------------------ */

/** Record types whose verification status a person can set. */
export type VerifiableType =
  | "keyword"
  | "keyword_target_page"
  | "technical_seo_issue"
  | "website_page"
  | "buyer_question"
  | "authority_entity"
  | "authority_profile"
  | "authority_membership"
  | "authority_credential"
  | "business_citation"
  | "maps_listing"
  | "media_feature"
  | "authority_project"
  | "authority_review"
  | "backlink"
  | "authority_opportunity"
  | "client_domain"
  | "tool"
  | "expert_details"
  | "expert_image";
/** History also covers two record types that have no verification status. */
export type HistoryType = VerifiableType | "expert_permission" | "expert_pitch" | "client_contact" | "business_info";

export const NOTE_MAX = 2000;
export const verificationSchema = z.object({
  source_url: optionalUrl,
  note: optionalText(NOTE_MAX),
});
export type VerificationValues = z.infer<typeof verificationSchema>;

export interface HistoryEntry {
  id: string;
  at: string;
  action: string;
  table_name: string;
  actor_kind: string | null;
  actor_label: string | null;
  changed_fields: string[] | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}
export interface VerificationDecision {
  id: string;
  at: string;
  verification_status: string;
  source_url: string | null;
  note: string | null;
  actor_kind: string | null;
}
export interface RecordHistoryData {
  entries: HistoryEntry[];
  verifications: VerificationDecision[];
}

const ACTORS: Record<string, string> = {
  admin: "An admin",
  fmm: "An account manager",
  agent: "An AI agent",
  expert: "The expert (through their approvals link)",
  system: "The system",
  other: "Someone",
};
export const historyActor = (kind: string | null | undefined, label?: string | null) =>
  kind === "agent" && label ? `AI agent (${label})` : labelFrom(ACTORS, kind || "other");

const BOOKKEEPING = new Set(["updated_at", "created_at", "last_verified_at", "verified_by", "updated_by", "created_by"]);
const ACTIONS: Record<string, string> = { INSERT: "added", UPDATE: "changed", DELETE: "removed" };

/** One history entry as a sentence, for example "An admin changed: page title, content status." */
export function historySentence(entry: HistoryEntry, mainTable: string | null): string {
  const who = historyActor(entry.actor_kind, entry.actor_label);
  const verb = ACTIONS[entry.action] ?? "changed";
  const linked = mainTable !== null && entry.table_name !== mainTable;
  if (linked) return `${who} ${verb} a linked ${humanize(entry.table_name).toLowerCase()} entry.`;
  if (entry.action === "INSERT") return `${who} added this record.`;
  if (entry.action === "DELETE") return `${who} removed this record.`;
  const fields = (entry.changed_fields ?? []).filter((f) => !BOOKKEEPING.has(f));
  const reason = typeof entry.after?.reason === "string" ? ` Reason: ${entry.after.reason}` : "";
  if (fields.length === 0) return `${who} saved this record.${reason}`;
  return `${who} changed: ${fields.map((f) => humanize(f).toLowerCase()).join(", ")}.${reason}`;
}

const HISTORY_TABLES: Partial<Record<HistoryType, string>> = {
  keyword: "keywords",
  website_page: "website_pages",
  buyer_question: "buyer_questions",
  authority_entity: "authority_entities",
  authority_profile: "authority_entity_profiles",
  authority_opportunity: "authority_opportunities",
  expert_details: "authority_expert_details",
  expert_image: "authority_expert_images",
  expert_permission: "expert_permissions",
  expert_pitch: "expert_pitches",
  client_domain: "client_domains",
  tool: "marketing_tools",
  client_contact: "client_contacts",
  business_info: "business_info",
};

/** The record's own table. Entries from any other table are changes to its links. */
export function mainTableOf(recordType: HistoryType, entries: HistoryEntry[]): string | null {
  const known = HISTORY_TABLES[recordType];
  if (known) return known;
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.table_name, (counts.get(e.table_name) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Reads a history answer. Anything that is not in the expected shape is dropped. */
export function parseHistory(value: unknown): RecordHistoryData {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  const text = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
  const object = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  return {
    entries: list(record.entries).map((e: Record<string, unknown>) => ({
      id: String(e.id),
      at: String(e.at ?? ""),
      action: String(e.action ?? ""),
      table_name: String(e.table_name ?? ""),
      actor_kind: text(e.actor_kind),
      actor_label: text(e.actor_label),
      changed_fields: Array.isArray(e.changed_fields) ? e.changed_fields.filter((f): f is string => typeof f === "string") : null,
      before: object(e.before),
      after: object(e.after),
    })),
    verifications: list(record.verifications).map((v: Record<string, unknown>) => ({
      id: String(v.id),
      at: String(v.at ?? ""),
      verification_status: String(v.verification_status ?? ""),
      source_url: text(v.source_url),
      note: text(v.note),
      actor_kind: text(v.actor_kind),
    })),
  };
}
