/**
 * Small pieces shared by the Local SEO and Google Ads forms. The limits
 * restate what the Fulfillment API checks; the server remains the authority.
 */
import { z } from "zod";

export const HTTP_URL = /^https?:\/\/[^\s]+$/i;
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const URL_MAX = 2000;
export const NOTE_MAX = 2000;

/** An optional text box: empty is allowed, anything else is trimmed and length-checked. */
export const optionalText = (max: number) => z.string().trim().max(max, `Use at most ${max.toLocaleString("en-US")} characters.`);

export const optionalUrl = z
  .string()
  .trim()
  .max(URL_MAX, "The address is too long.")
  .refine((v) => v === "" || HTTP_URL.test(v), "Use a full address starting with http:// or https://.");

export const requiredUrl = z
  .string()
  .trim()
  .min(1, "Enter the address.")
  .max(URL_MAX, "The address is too long.")
  .regex(HTTP_URL, "Use a full address starting with http:// or https://.");

export const optionalDate = z.string().refine((v) => v === "" || ISO_DATE.test(v), "Use a date.");

/** The value of a select that means "nothing chosen". Radix selects cannot hold an empty string. */
export const NO_CHOICE = "__none";

/**
 * Drops everything a form left empty, so the API keeps what is already
 * recorded for those fields (it never treats "left out" as "clear this").
 */
export function withoutEmpty(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string") {
      const text = value.trim();
      if (text === "" || text === NO_CHOICE) continue;
      out[name] = text;
    } else {
      out[name] = value;
    }
  }
  return out;
}

/**
 * A stable key for a new record, made once when its form opens. Sending the
 * same form twice then updates one record instead of creating two.
 */
export function newRecordKey(prefix: string): string {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}:${id}`;
}

/** Numbers sometimes arrive as text ("60.00"). Null when there is no usable number. */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export interface PageLike {
  id: string;
  page_title: string | null;
  url: string | null;
  page_path: string;
}

export const pageLabel = (page: PageLike) => page.page_title?.trim() || page.page_path || page.url || "Untitled page";

/** Pages as choices in a form: the title with the path, so two pages with one title can be told apart. */
export const pageOptions = (pages: PageLike[]) =>
  pages.map((p) => ({ value: p.id, label: p.page_title?.trim() ? `${p.page_title.trim()} (${p.page_path})` : p.page_path }));
