import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { PulseRange } from "./pulseSearch";

export const stages = ["mql", "sql", "spam", "sale"] as const;
export type Stage = typeof stages[number];
export type Filter = "all" | "unreviewed" | Stage;
export const pageSize = 10;
const count = z.number().int().nonnegative();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s);
const ads = z.object({
  from: day, to: day, currency: z.literal("USD"), spend: z.number().finite().nonnegative(),
  leads: count, costPerLead: z.number().finite().nonnegative().nullable(),
});
export type GoogleAdsTotals = z.infer<typeof ads>;

// Missing or incomplete spend must never turn into a zero, or hide the lead table.
export function parseGoogleAds(input: unknown, from: string, to: string): GoogleAdsTotals | undefined {
  const parsed = ads.safeParse(input);
  if (!parsed.success) return;
  const r = parsed.data;
  if (r.from < from || r.to > to || r.from > r.to) return;
  if (r.leads === 0 ? r.costPerLead !== null :
    r.costPerLead === null || Math.abs(r.costPerLead - r.spend / r.leads) > .005001) return;
  return r;
}
const contact = z.string().nullable();
const lead = z.object({
  id: z.string().min(1), created_at: z.string(), updated_at: z.string().min(1),
  name: contact, email: contact, phone: contact, channel: contact, source: z.string(),
  status: z.enum([...stages, "new", "disqualified"]), reviewed: z.boolean(),
  sale_value: z.number().nonnegative().nullable(),
});
const report = z.object({
  submissions: count, unreviewed: count, sales: count, revenue: z.number().nonnegative(),
  total: count, rows: z.array(lead).max(pageSize),
});
export type PulseLead = z.infer<typeof lead>;
const db = supabase as SupabaseClient;

// Keep personal details out of all snapshots and aggregate report payloads.
// Only allow the exact display fields through to the short-lived query cache.
export async function readLeads(scope: PulseRange, page: number, filter: Filter, signal: AbortSignal) {
  const { data, error } = await db.rpc("pulse_lead_report", {
    p_client_id: scope.clientId, p_from: scope.from, p_to: scope.to, p_page: page, p_filter: filter,
  }).abortSignal(signal);
  if (error) throw error;
  if (!data || data.client !== scope.clientId || data.from !== scope.from || data.to !== scope.to ||
      data.page !== page || data.filter !== filter || typeof data.enabled !== "boolean") {
    throw new Error("Unexpected lead report scope");
  }
  if (!data.enabled) return null;
  return { ...report.parse(data), googleAds: parseGoogleAds(data.googleAds, scope.from, scope.to) };
}

export async function setLeadReporting(clientId: string, enabled: boolean) {
  const { data, error } = await db.rpc("set_pulse_lead_reporting", {
    p_client_id: clientId, p_enabled: enabled,
  });
  if (error || data !== enabled) throw error ?? new Error("Setting could not be saved");
}

// Return undefined for invalid input and null for an unknown sale amount.
// Accept a pasted dollar sign and correctly grouped thousands, including cents.
export function parseSalePrice(input: string) {
  const raw = input.trim();
  if (!raw) return null;
  if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw)) return undefined;
  const amount = Number(raw.replace(/[$,]/g, ""));
  return amount <= 999_999_999_999.99 ? amount : undefined;
}

export async function saveReview(clientId: string, row: PulseLead, status: Stage, amount: number | null) {
  const { data, error } = await db.rpc("review_pulse_lead", {
    p_client_id: clientId, p_lead_id: row.id, p_expected_updated_at: row.updated_at,
    p_status: status, p_sale_value: status === "sale" ? amount : null,
  });
  if (error || data !== true) throw error ?? new Error("Review could not be saved");
}
