import { NOT_RECORDED, formatDate, humanize } from "@/lib/fulfillment/buyerQuestionMap";

/**
 * Small pure helpers shared by the SEO Workbook, the Business Authority Map
 * and Website Management screens. Nothing here reads or writes data.
 */

export { NOT_RECORDED, formatDate, humanize };

export const ALL = "all";

/** Looks a stored value up in a label map; an unlisted value is shown in plain words, a missing one as "Not recorded". */
export function labelFrom(labels: Record<string, string>, value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return NOT_RECORDED;
  return Object.prototype.hasOwnProperty.call(labels, value) ? labels[value] : humanize(value);
}

export const VERIFICATION_STATUSES = [
  "verified",
  "self_reported",
  "provider_reported",
  "inferred",
  "needs_review",
  "not_found",
  "stale",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  verified: "Verified",
  self_reported: "Reported by the client",
  provider_reported: "Reported by a data provider",
  inferred: "Inferred",
  needs_review: "Needs review",
  not_found: "Not found",
  stale: "Out of date",
};

/** A record with no status has not been checked by anyone, so it reads as "Needs review". */
export const verificationLabel = (value: string | null | undefined) =>
  labelFrom(VERIFICATION_LABELS, value || "needs_review");

export const RELATION_STATE_LABELS: Record<string, string> = { verified: "Verified", proposed: "Proposed" };
export const relationStateLabel = (value: string | null | undefined) => labelFrom(RELATION_STATE_LABELS, value);

export type SortDirection = "asc" | "desc";
export type SortValue = string | number | null | undefined;

const isMissing = (value: SortValue) => value === null || value === undefined || value === "";

/** Missing values always sort last, whichever way the column is sorted. */
export function compareValues(a: SortValue, b: SortValue, direction: SortDirection = "asc"): number {
  const aMissing = isMissing(a);
  const bMissing = isMissing(b);
  if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
  const result =
    typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" });
  return direction === "asc" ? result : -result;
}

/** A stable sort: rows that compare equal keep the order they came in. */
export function sortRows<T>(rows: T[], value: (row: T) => SortValue, direction: SortDirection): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((x, y) => compareValues(value(x.row), value(y.row), direction) || x.index - y.index)
    .map((entry) => entry.row);
}

/** True when every word of the search appears somewhere in the text. */
export function matchesSearch(text: string, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = text.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** Only a well-formed http or https address is ever rendered as a link. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function formatNumber(value: number | null | undefined, maximumFractionDigits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return NOT_RECORDED;
  return value.toLocaleString("en-US", { maximumFractionDigits });
}

export function formatMoney(value: number | null | undefined, currency = "USD"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return NOT_RECORDED;
  try {
    return value.toLocaleString("en-US", { style: "currency", currency });
  } catch {
    return value.toFixed(2);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dateOnly = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`);

/** Whole days from `today` to `date` (both YYYY-MM-DD). Negative when the date has passed. Null when unreadable. */
export function daysUntil(date: string | null | undefined, today: string): number | null {
  if (!date) return null;
  const target = dateOnly(date);
  const from = dateOnly(today);
  if (Number.isNaN(target) || Number.isNaN(from)) return null;
  return Math.round((target - from) / DAY_MS);
}

/** YYYY-MM-DD for the day `days` before `today`. */
export function daysBefore(today: string, days: number): string {
  return new Date(dateOnly(today) - days * DAY_MS).toISOString().slice(0, 10);
}

/** "in 9 days", "today", "3 days ago". */
export function relativeDays(days: number): string {
  if (days === 0) return "today";
  const count = Math.abs(days);
  const unit = count === 1 ? "day" : "days";
  return days > 0 ? `in ${count} ${unit}` : `${count} ${unit} ago`;
}

export function groupBy<T>(rows: T[], key: (row: T) => string | null | undefined): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (k === null || k === undefined) continue;
    const list = groups.get(k);
    if (list) list.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}

/** Builds filter options from a list of stored values and the function that words them. */
export const optionsFrom = <V extends string>(values: readonly V[], label: (value: V) => string) =>
  values.map((value) => ({ value, label: label(value) }));

/** The distinct, non-empty values present in the rows, worded and sorted by their label. */
export function optionsPresent<T>(
  rows: T[],
  value: (row: T) => string | null | undefined,
  label: (value: string) => string,
) {
  const values = [...new Set(rows.map(value).filter((v): v is string => !!v))];
  return optionsFrom(values, label).sort((a, b) => a.label.localeCompare(b.label));
}
