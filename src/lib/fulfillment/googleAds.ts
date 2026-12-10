/**
 * Google Ads (module key google_ads): the shapes the Fulfillment API returns,
 * labels, and the pure rules the screens use. Everything here describes
 * stored records. Nothing reads from or changes a Google Ads account.
 */
import { z } from "zod";
import {
  ISO_DATE,
  NOTE_MAX,
  NO_CHOICE,
  optionalDate,
  optionalText,
  optionalUrl,
  toNumber,
  withoutEmpty,
} from "./localAdsForms";
import { NOT_RECORDED, daysBefore, labelFrom } from "./records";

// ---------------------------------------------------------------------------
// Records, as get_google_ads returns them
// ---------------------------------------------------------------------------
export interface AdsAccount {
  id: string;
  customer_id: string;
  manager_customer_id: string | null;
  account_name: string;
  currency_code: string | null;
  time_zone: string | null;
  access_state: string | null;
  notes: string | null;
  data_source: string | null;
  source_url: string | null;
  first_discovered_on: string | null;
  last_verified_at: string | null;
  verification_status: string | null;
  updated_at: string | null;
}

export interface AdsCampaign {
  id: string;
  account_id: string;
  google_ads_campaign_id: string;
  campaign_name: string;
  google_ads_campaign_type: string | null;
  google_ads_campaign_status: string | null;
  campaign_daily_budget: number | string | null;
  budget_currency: string | null;
  campaign_bid_strategy: string | null;
  start_date: string | null;
  end_date: string | null;
  data_source: string | null;
  source_url: string | null;
  first_discovered_on: string | null;
  last_verified_at: string | null;
  verification_status: string | null;
  updated_at: string | null;
  landing_page_ids: string[];
}

export interface AdsSnapshot {
  id: string;
  account_id: string;
  campaign_id: string;
  snapshot_date: string;
  ads_impressions: number | string | null;
  ads_clicks: number | string | null;
  ads_spend: number | string | null;
  ads_reporting_currency: string | null;
  ads_conversions: number | string | null;
  ads_conversion_value: number | string | null;
}

export type ChangeValue = string | number | boolean | null | (string | number)[];
export type ChangeSide = Record<string, ChangeValue>;

export interface AdsChangeProposal {
  id: string;
  account_id: string;
  record_key: string;
  ads_change_type: string;
  title: string;
  rationale: string | null;
  ads_change_before: ChangeSide | null;
  ads_change_after: ChangeSide | null;
  requires_spend_approval: boolean;
  state: string;
  proposed_by_kind: string | null;
  decided_at: string | null;
  decision_note: string | null;
  spend_confirmed: boolean | null;
  applied_recorded_at: string | null;
  completion_date: string | null;
  evidence_notes: string | null;
  evidence_url: string | null;
  cancelled_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  campaign_ids: string[];
}

export interface GoogleAdsData {
  accounts: AdsAccount[];
  campaigns: AdsCampaign[];
  proposals: AdsChangeProposal[];
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------
export const ACCESS_STATES = ["not_requested", "requested", "read_only", "managed", "unknown"] as const;
export const ACCESS_STATE_LABELS: Record<string, string> = {
  not_requested: "Access not requested",
  requested: "Access requested",
  read_only: "Read-only access",
  managed: "Managed access",
  unknown: "Access unknown",
};
export const accessStateLabel = (value: string | null | undefined) => labelFrom(ACCESS_STATE_LABELS, value);

export const CAMPAIGN_TYPES = ["search", "performance_max", "display", "shopping", "video", "demand_gen", "other"] as const;
export const CAMPAIGN_TYPE_LABELS: Record<string, string> = {
  search: "Search",
  performance_max: "Performance Max",
  display: "Display",
  shopping: "Shopping",
  video: "Video",
  demand_gen: "Demand Gen",
  other: "Other",
};
export const campaignTypeLabel = (value: string | null | undefined) => labelFrom(CAMPAIGN_TYPE_LABELS, value);

export const CAMPAIGN_STATUSES = ["enabled", "paused", "removed", "unknown"] as const;
export const CAMPAIGN_STATUS_LABELS: Record<string, string> = {
  enabled: "Enabled",
  paused: "Paused",
  removed: "Removed",
  unknown: "Unknown",
};
export const campaignStatusLabel = (value: string | null | undefined) => labelFrom(CAMPAIGN_STATUS_LABELS, value);

export const CHANGE_TYPES = [
  "budget",
  "bidding",
  "status",
  "keyword",
  "negative_keyword",
  "creative",
  "targeting",
  "landing_page",
  "experiment",
  "other",
] as const;
export const CHANGE_TYPE_LABELS: Record<string, string> = {
  budget: "Budget",
  bidding: "Bidding",
  status: "Pause or enable",
  keyword: "Add keyword",
  negative_keyword: "Negative keyword",
  creative: "Ad copy and assets",
  targeting: "Targeting",
  landing_page: "Landing page",
  experiment: "Experiment",
  other: "Other",
};
export const changeTypeLabel = (value: string | null | undefined) => labelFrom(CHANGE_TYPE_LABELS, value);

export const CHANGE_STATES = ["proposed", "approved", "rejected", "applied", "cancelled"] as const;
export type ChangeState = (typeof CHANGE_STATES)[number];
export const CHANGE_STATE_LABELS: Record<ChangeState, string> = {
  proposed: "Proposed",
  approved: "Approved, not yet applied",
  rejected: "Rejected",
  applied: "Applied",
  cancelled: "Cancelled",
};
export const changeStateLabel = (value: string | null | undefined) => labelFrom(CHANGE_STATE_LABELS, value);

export const PROPOSER_LABELS: Record<string, string> = { admin: "Admin", fmm: "Account manager", agent: "AI agent" };
export const proposerLabel = (value: string | null | undefined) => labelFrom(PROPOSER_LABELS, value);

/** What a person may still do with a proposal (mirrors the database functions). */
export const canDecideChange = (state: string | null | undefined) => state === "proposed";
export const canRecordApplied = (state: string | null | undefined) => state === "approved";
export const canCancelChange = (state: string | null | undefined) => state === "proposed" || state === "approved";

/** 1234567890 reads as 123-456-7890. Anything else is shown as stored. */
export function customerIdLabel(value: string | null | undefined): string {
  if (!value) return NOT_RECORDED;
  const digits = value.replace(/[-\s]/g, "");
  return /^\d{10}$/.test(digits) ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` : value;
}

// ---------------------------------------------------------------------------
// Performance: safe ratios and sums over days
// ---------------------------------------------------------------------------
/** The text shown for a figure that cannot be worked out. */
export const NO_VALUE = "—";

/** numerator / denominator, or null when either is missing or the denominator is not above zero. */
export function safeRatio(numerator: number | null | undefined, denominator: number | null | undefined): number | null {
  if (numerator === null || numerator === undefined || denominator === null || denominator === undefined) return null;
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return numerator / denominator;
}

export function formatPercent(ratio: number | null | undefined, digits = 2): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return NO_VALUE;
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatCount(value: number | null | undefined, maximumFractionDigits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NO_VALUE;
  return value.toLocaleString("en-US", { maximumFractionDigits });
}

/** Money in the given currency, or "—". Without a currency the bare amount is shown. */
export function formatCost(value: number | null | undefined, currency: string | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NO_VALUE;
  if (currency) {
    try {
      return value.toLocaleString("en-US", { style: "currency", currency });
    } catch {
      // An unknown code falls through to the bare amount.
    }
  }
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export const RANGE_DAYS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_DAYS)[number];
export const MAX_RANGE_DAYS = 90;

/** The first and last day of a range of `days` days ending on `today` (inclusive). */
export function rangeBounds(today: string, days: number): { from: string; to: string } {
  return { from: daysBefore(today, Math.max(1, days) - 1), to: today };
}

export interface PerformanceRow {
  campaignId: string;
  campaignName: string;
  /** Days in the range that have a recorded row. A day without a row was not reported; it is not zero spend. */
  daysReported: number;
  impressions: number;
  clicks: number;
  /** null when the rows are in more than one currency, because those amounts cannot be added. */
  cost: number | null;
  /** null when no row in the range reported conversions. */
  conversions: number | null;
  /** The single currency of the rows, or null when they are mixed or unknown. */
  currency: string | null;
  ctr: number | null;
  cpc: number | null;
  costPerConversion: number | null;
}

export interface Performance {
  rows: PerformanceRow[];
  totals: PerformanceRow;
  /** True when rows report in more than one currency, so costs cannot be added together. */
  mixedCurrency: boolean;
  /** The latest day in the range that has figures, or null. */
  latestDate: string | null;
}

interface Sums {
  days: Set<string>;
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number | null;
  currencies: Set<string>;
}

const emptySums = (): Sums => ({ days: new Set(), impressions: 0, clicks: 0, cost: 0, conversions: null, currencies: new Set() });

function addTo(sums: Sums, snapshot: AdsSnapshot): void {
  sums.days.add(snapshot.snapshot_date);
  sums.impressions += toNumber(snapshot.ads_impressions) ?? 0;
  sums.clicks += toNumber(snapshot.ads_clicks) ?? 0;
  sums.cost += toNumber(snapshot.ads_spend) ?? 0;
  const conversions = toNumber(snapshot.ads_conversions);
  if (conversions !== null) sums.conversions = (sums.conversions ?? 0) + conversions;
  if (snapshot.ads_reporting_currency) sums.currencies.add(snapshot.ads_reporting_currency);
}

function toRow(campaignId: string, campaignName: string, sums: Sums): PerformanceRow {
  const mixed = sums.currencies.size > 1;
  // Costs in different currencies cannot be added, so every cost figure is withheld.
  const cost = mixed ? null : sums.cost;
  return {
    campaignId,
    campaignName,
    daysReported: sums.days.size,
    impressions: sums.impressions,
    clicks: sums.clicks,
    cost,
    conversions: sums.conversions,
    currency: sums.currencies.size === 1 ? [...sums.currencies][0] : null,
    ctr: safeRatio(sums.clicks, sums.impressions),
    cpc: safeRatio(cost, sums.clicks),
    costPerConversion: safeRatio(cost, sums.conversions),
  };
}

/**
 * Adds up the daily rows between `from` and `to` (inclusive) per campaign,
 * with a total. Ratios are worked out from the sums, never averaged.
 */
export function aggregatePerformance(
  snapshots: AdsSnapshot[],
  campaigns: Pick<AdsCampaign, "id" | "campaign_name">[],
  from: string,
  to: string,
): Performance {
  const names = new Map(campaigns.map((c) => [c.id, c.campaign_name]));
  const perCampaign = new Map<string, Sums>();
  const total = emptySums();
  let latestDate: string | null = null;

  for (const snapshot of snapshots) {
    const day = snapshot.snapshot_date;
    if (!day || day < from || day > to) continue;
    const sums = perCampaign.get(snapshot.campaign_id) ?? emptySums();
    addTo(sums, snapshot);
    perCampaign.set(snapshot.campaign_id, sums);
    addTo(total, snapshot);
    if (!latestDate || day > latestDate) latestDate = day;
  }

  const rows = [...perCampaign.entries()]
    .map(([id, sums]) => toRow(id, names.get(id) ?? "Campaign not in the list", sums))
    .sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || a.campaignName.localeCompare(b.campaignName));

  return { rows, totals: toRow("total", "Total", total), mixedCurrency: total.currencies.size > 1, latestDate };
}

// ---------------------------------------------------------------------------
// Proposed changes: before and after, readably
// ---------------------------------------------------------------------------
const FIELD_NAME = /^[a-z][a-z0-9_]{0,59}$/;
export const MAX_CHANGE_FIELDS = 30;
export const MAX_CHANGE_JSON = 3500;

export function changeValueText(value: ChangeValue | undefined): string {
  if (value === undefined) return "Not stated";
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "None";
  return String(value);
}

export function fieldLabel(name: string): string {
  const text = name.replace(/_/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : name;
}

export interface ChangeRow {
  field: string;
  label: string;
  before: string;
  after: string;
  changed: boolean;
}

const isSide = (value: unknown): value is ChangeSide => !!value && typeof value === "object" && !Array.isArray(value);

/** One row per setting named on either side, in the order the proposal gives them. */
export function changeRows(before: unknown, after: unknown): ChangeRow[] {
  const b = isSide(before) ? before : {};
  const a = isSide(after) ? after : {};
  const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return fields.map((field) => {
    const beforeText = changeValueText(b[field]);
    const afterText = changeValueText(a[field]);
    return { field, label: fieldLabel(field), before: beforeText, after: afterText, changed: beforeText !== afterText };
  });
}

function parseValue(text: string): ChangeValue {
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null") return null;
  return text;
}

/** `message` is empty when the text could be read; `value` is empty when it could not. */
export interface ParsedSide {
  ok: boolean;
  value: ChangeSide;
  message: string;
}

const unreadable = (message: string): ParsedSide => ({ ok: false, value: {}, message });

/**
 * Reads a box of "setting: value" lines into one side of a proposal, for
 * example "daily_budget: 55". Returns a message a person can act on when a
 * line cannot be read.
 */
export function parseChangeSide(text: string): ParsedSide {
  const side: ChangeSide = {};
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  for (const line of lines) {
    const at = line.search(/[:=]/);
    if (at < 1) return unreadable(`Write each line as "setting: value". This line has no setting name: "${line}".`);
    const name = line.slice(0, at).trim().toLowerCase().replace(/[\s-]+/g, "_");
    const value = line.slice(at + 1).trim();
    if (!FIELD_NAME.test(name)) {
      return unreadable(`"${line.slice(0, at).trim()}" is not a usable setting name. Use letters, digits and underscores, starting with a letter.`);
    }
    if (name in side) return unreadable(`"${name}" appears twice.`);
    if (value.length > 1000) return unreadable(`The value of "${name}" is longer than 1,000 characters.`);
    side[name] = parseValue(value);
  }
  if (Object.keys(side).length > MAX_CHANGE_FIELDS) return unreadable(`List at most ${MAX_CHANGE_FIELDS} settings.`);
  if (JSON.stringify(side).length > MAX_CHANGE_JSON) return unreadable("This is too long. Keep it to the settings that change.");
  return { ok: true, value: side, message: "" };
}

const sideMessage = (text: string): string | null => {
  const parsed = parseChangeSide(text);
  return parsed.ok ? null : parsed.message;
};

// ---------------------------------------------------------------------------
// Forms (limits restate the API's)
// ---------------------------------------------------------------------------
const CUSTOMER_ID = /^\d{3}-?\d{3}-?\d{4}$/;
const CURRENCY = /^[A-Z]{3}$/;
const TIME_ZONE = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/;
const CUSTOMER_ID_MESSAGE = "A Google Ads customer id is ten digits, for example 123-456-7890.";

const optionalCurrency = z
  .string()
  .trim()
  .refine((v) => v === "" || CURRENCY.test(v), "Use a three-letter currency code in capitals, such as USD.");

export const accountFormSchema = z.object({
  customer_id: z.string().trim().regex(CUSTOMER_ID, CUSTOMER_ID_MESSAGE),
  account_name: z.string().trim().min(1, "Enter a name people will recognise the account by.").max(200, "Use at most 200 characters."),
  access_state: z.string(),
  currency_code: optionalCurrency,
  time_zone: z
    .string()
    .trim()
    .max(64, "Use at most 64 characters.")
    .refine((v) => v === "" || TIME_ZONE.test(v), "Use a time zone name such as America/New_York."),
  manager_customer_id: z.string().trim().refine((v) => v === "" || CUSTOMER_ID.test(v), CUSTOMER_ID_MESSAGE),
  notes: optionalText(NOTE_MAX),
});
export type AccountFormValues = z.infer<typeof accountFormSchema>;

export function accountFormDefaults(account?: AdsAccount | null): AccountFormValues {
  return {
    customer_id: account ? customerIdLabel(account.customer_id) : "",
    account_name: account?.account_name ?? "",
    access_state: account?.access_state ?? NO_CHOICE,
    currency_code: account?.currency_code ?? "",
    time_zone: account?.time_zone ?? "",
    manager_customer_id: account?.manager_customer_id ? customerIdLabel(account.manager_customer_id) : "",
    notes: account?.notes ?? "",
  };
}

export function accountInput(clientId: string, values: AccountFormValues): Record<string, unknown> {
  return { client_id: clientId, ...withoutEmpty(values) };
}

export const MAX_CAMPAIGN_PAGES = 50;

export const campaignFormSchema = z
  .object({
    account_id: z.string().min(1, "Choose the account."),
    google_ads_campaign_id: z.string().trim().regex(/^\d{1,20}$/, "Enter the campaign id from Google Ads, digits only."),
    campaign_name: z.string().trim().min(1, "Enter the campaign name.").max(300, "Use at most 300 characters."),
    google_ads_campaign_type: z.string(),
    google_ads_campaign_status: z.string(),
    campaign_daily_budget: z
      .string()
      .trim()
      .refine((v) => v === "" || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 1e9), "Enter an amount such as 40 or 40.50."),
    budget_currency: optionalCurrency,
    campaign_bid_strategy: optionalText(120),
    start_date: optionalDate,
    end_date: optionalDate,
    landing_page_ids: z.array(z.string()).max(MAX_CAMPAIGN_PAGES, `Choose at most ${MAX_CAMPAIGN_PAGES} pages.`),
  })
  .refine((v) => !v.start_date || !v.end_date || v.end_date >= v.start_date, {
    message: "The end date is before the start date.",
    path: ["end_date"],
  });
export type CampaignFormValues = z.infer<typeof campaignFormSchema>;

export function campaignFormDefaults(campaign: AdsCampaign | null | undefined, accounts: AdsAccount[]): CampaignFormValues {
  const budget = toNumber(campaign?.campaign_daily_budget);
  return {
    account_id: campaign?.account_id ?? (accounts.length === 1 ? accounts[0].id : ""),
    google_ads_campaign_id: campaign?.google_ads_campaign_id ?? "",
    campaign_name: campaign?.campaign_name ?? "",
    google_ads_campaign_type: campaign?.google_ads_campaign_type ?? NO_CHOICE,
    google_ads_campaign_status: campaign?.google_ads_campaign_status ?? NO_CHOICE,
    campaign_daily_budget: budget === null ? "" : String(budget),
    budget_currency: campaign?.budget_currency ?? "",
    campaign_bid_strategy: campaign?.campaign_bid_strategy ?? "",
    start_date: campaign?.start_date ?? "",
    end_date: campaign?.end_date ?? "",
    landing_page_ids: campaign?.landing_page_ids ?? [],
  };
}

/** Landing pages are sent only when the form could show them, so a failed lookup never wipes them. */
export function campaignInput(clientId: string, values: CampaignFormValues, includePages: boolean): Record<string, unknown> {
  const { campaign_daily_budget, landing_page_ids, ...rest } = values;
  return {
    client_id: clientId,
    ...withoutEmpty(rest),
    ...(campaign_daily_budget.trim() === "" ? {} : { campaign_daily_budget: Number(campaign_daily_budget) }),
    ...(includePages ? { landing_page_ids } : {}),
  };
}

export const MAX_PROPOSAL_CAMPAIGNS = 20;

export const proposalFormSchema = z
  .object({
    account_id: z.string().min(1, "Choose the account."),
    ads_change_type: z.string().refine((v) => (CHANGE_TYPES as readonly string[]).includes(v), "Choose what kind of change this is."),
    title: z.string().trim().min(3, "Give the change a title of at least 3 characters.").max(200, "Use at most 200 characters."),
    rationale: z.string().trim().min(10, "Say why, in at least 10 characters.").max(4000, "Use at most 4,000 characters."),
    before: z.string(),
    after: z.string(),
    campaign_ids: z.array(z.string()).max(MAX_PROPOSAL_CAMPAIGNS, `Choose at most ${MAX_PROPOSAL_CAMPAIGNS} campaigns.`),
    affects_spend: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const before = sideMessage(v.before);
    if (before) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["before"], message: before });
    const after = parseChangeSide(v.after);
    if (!after.ok) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["after"], message: after.message });
    else if (Object.keys(after.value).length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["after"], message: "Say what the setting should become." });
    }
  });
export type ProposalFormValues = z.infer<typeof proposalFormSchema>;

export function proposalFormDefaults(accounts: AdsAccount[]): ProposalFormValues {
  return {
    account_id: accounts.length === 1 ? accounts[0].id : "",
    ads_change_type: "",
    title: "",
    rationale: "",
    before: "",
    after: "",
    campaign_ids: [],
    affects_spend: false,
  };
}

export function proposalInput(clientId: string, recordKey: string, values: ProposalFormValues): Record<string, unknown> {
  const before = parseChangeSide(values.before);
  const after = parseChangeSide(values.after);
  return {
    client_id: clientId,
    account_id: values.account_id,
    record_key: recordKey,
    ads_change_type: values.ads_change_type,
    title: values.title.trim(),
    rationale: values.rationale.trim(),
    after: after.ok ? after.value : {},
    ...(before.ok && Object.keys(before.value).length ? { before: before.value } : {}),
    ...(values.campaign_ids.length ? { campaign_ids: values.campaign_ids } : {}),
    // The flag can be added here, never removed: the server flags budget and bidding changes itself.
    ...(values.affects_spend ? { affects_spend: true } : {}),
  };
}

export function decisionInput(
  clientId: string,
  proposalId: string,
  approve: boolean,
  note: string,
  confirmSpend: boolean,
): Record<string, unknown> {
  return {
    client_id: clientId,
    proposal_id: proposalId,
    approve,
    confirm_spend: approve && confirmSpend,
    ...withoutEmpty({ note: note.slice(0, NOTE_MAX) }),
  };
}

export const appliedFormSchema = z.object({
  completion_date: z.string().regex(ISO_DATE, "Enter the day the change was made."),
  evidence_notes: z
    .string()
    .trim()
    .min(10, "Say what was changed and what shows it, in at least 10 characters.")
    .max(4000, "Use at most 4,000 characters."),
  evidence_url: optionalUrl,
});
export type AppliedFormValues = z.infer<typeof appliedFormSchema>;

export function appliedInput(clientId: string, proposalId: string, values: AppliedFormValues): Record<string, unknown> {
  return { client_id: clientId, proposal_id: proposalId, ...withoutEmpty(values) };
}
