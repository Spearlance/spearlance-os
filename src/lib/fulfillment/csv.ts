/**
 * Client-side CSV for the "Export CSV" buttons. Pure except for downloadCsv,
 * which hands the finished text to the browser.
 */

export type CsvValue = string | number | boolean | null | undefined;

/** Leading characters a spreadsheet may treat as the start of a formula. */
const FORMULA_START = /^[=+\-@]/;

/**
 * One cell. A text value that starts with =, +, - or @ gets a single quote in
 * front so a spreadsheet shows it as text instead of running it as a formula.
 * Real numbers are written as they are. Quotes, commas and line breaks are escaped.
 */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Header row plus one line per row, joined with CRLF as spreadsheets expect. */
export function toCsv(headers: string[], rows: CsvValue[][]): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/** "Keyword gaps" + 2026-12-10 -> "keyword-gaps-2026-12-10.csv". */
export function csvFileName(name: string, date: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "export"}-${date}.csv`;
}

/** Starts a download of the text as a file. Does nothing where the browser cannot (for example in tests). */
export function downloadCsv(fileName: string, csv: string): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return false;
  }
  // The byte order mark makes spreadsheets read the file as UTF-8.
  const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
  return true;
}
