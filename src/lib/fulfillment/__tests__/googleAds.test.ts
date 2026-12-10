import { describe, it, expect } from "vitest";
import {
  NO_VALUE,
  accountFormSchema,
  aggregatePerformance,
  appliedFormSchema,
  campaignFormDefaults,
  campaignFormSchema,
  campaignInput,
  canCancelChange,
  canDecideChange,
  canRecordApplied,
  changeRows,
  changeValueText,
  customerIdLabel,
  decisionInput,
  formatCost,
  formatCount,
  formatPercent,
  parseChangeSide,
  proposalFormSchema,
  proposalInput,
  rangeBounds,
  safeRatio,
  type AdsSnapshot,
} from "../googleAds";

describe("safe ratios", () => {
  it("divides only when it can", () => {
    expect(safeRatio(10, 4)).toBe(2.5);
    expect(safeRatio(0, 4)).toBe(0);
    expect(safeRatio(10, 0)).toBeNull();
    expect(safeRatio(10, null)).toBeNull();
    expect(safeRatio(null, 4)).toBeNull();
    expect(safeRatio(10, -1)).toBeNull();
    expect(safeRatio(Number.NaN, 4)).toBeNull();
  });

  it("shows a dash for a figure that cannot be worked out", () => {
    expect(formatPercent(null)).toBe(NO_VALUE);
    expect(formatPercent(0.0525)).toBe("5.25%");
    expect(formatCount(null)).toBe(NO_VALUE);
    expect(formatCount(12345)).toBe("12,345");
    expect(formatCost(null, "USD")).toBe(NO_VALUE);
    expect(formatCost(61.25, "USD")).toBe("$61.25");
    expect(formatCost(61.5, null)).toBe("61.50");
    expect(formatCost(61.5, "not-a-code")).toBe("61.50");
  });
});

const snap = (campaign: string, day: string, over: Partial<AdsSnapshot> = {}): AdsSnapshot => ({
  id: `${campaign}-${day}`,
  account_id: "a1",
  campaign_id: campaign,
  snapshot_date: day,
  ads_impressions: 1000,
  ads_clicks: 50,
  ads_spend: 100,
  ads_reporting_currency: "USD",
  ads_conversions: 5,
  ads_conversion_value: null,
  ...over,
});

const CAMPAIGNS = [
  { id: "k1", campaign_name: "Roofing Search" },
  { id: "k2", campaign_name: "Kitchen PMax" },
];

describe("aggregatePerformance", () => {
  it("sums days per campaign inside the range and works ratios out from the sums", () => {
    const result = aggregatePerformance(
      [
        snap("k1", "2026-12-10"),
        snap("k1", "2026-12-09", { ads_impressions: "3000", ads_clicks: 150, ads_spend: "200.50", ads_conversions: 0 }),
        snap("k1", "2026-11-01", { ads_spend: 9999 }),
        snap("k2", "2026-12-10", { ads_impressions: 0, ads_clicks: 0, ads_spend: 0, ads_conversions: null }),
      ],
      CAMPAIGNS,
      "2026-12-04",
      "2026-12-10",
    );
    expect(result.rows.map((r) => r.campaignName)).toEqual(["Roofing Search", "Kitchen PMax"]);
    const [k1, k2] = result.rows;
    expect(k1).toMatchObject({ daysReported: 2, impressions: 4000, clicks: 200, cost: 300.5, conversions: 5, currency: "USD" });
    expect(k1.ctr).toBeCloseTo(0.05);
    expect(k1.cpc).toBeCloseTo(1.5025);
    expect(k1.costPerConversion).toBeCloseTo(60.1);
    // No impressions, clicks or conversions: every ratio is unknown, never zero or infinity.
    expect(k2).toMatchObject({ daysReported: 1, impressions: 0, clicks: 0, cost: 0, conversions: null, ctr: null, cpc: null, costPerConversion: null });
    expect(result.totals).toMatchObject({ daysReported: 2, impressions: 4000, clicks: 200, cost: 300.5, conversions: 5 });
    expect(result.latestDate).toBe("2026-12-10");
    expect(result.mixedCurrency).toBe(false);
  });

  it("gives an empty result with unknown ratios when nothing falls in the range", () => {
    const result = aggregatePerformance([snap("k1", "2026-01-01")], CAMPAIGNS, "2026-12-04", "2026-12-10");
    expect(result.rows).toEqual([]);
    expect(result.totals).toMatchObject({ impressions: 0, clicks: 0, ctr: null, cpc: null, costPerConversion: null });
    expect(result.latestDate).toBeNull();
  });

  it("does not add up costs in different currencies", () => {
    const result = aggregatePerformance(
      [snap("k1", "2026-12-10"), snap("k2", "2026-12-10", { ads_reporting_currency: "CAD" })],
      CAMPAIGNS,
      "2026-12-01",
      "2026-12-10",
    );
    expect(result.mixedCurrency).toBe(true);
    expect(result.totals.cost).toBeNull();
    expect(result.totals.cpc).toBeNull();
    expect(result.totals.clicks).toBe(100);
    expect(result.rows.every((r) => r.cost === 100)).toBe(true);
  });

  it("keeps a campaign that is not in the list rather than dropping its figures", () => {
    const result = aggregatePerformance([snap("gone", "2026-12-10")], CAMPAIGNS, "2026-12-01", "2026-12-10");
    expect(result.rows[0].campaignName).toBe("Campaign not in the list");
  });

  it("counts the range inclusively", () => {
    expect(rangeBounds("2026-12-10", 7)).toEqual({ from: "2026-12-04", to: "2026-12-10" });
    expect(rangeBounds("2026-12-10", 1)).toEqual({ from: "2026-12-10", to: "2026-12-10" });
  });
});

describe("proposed changes", () => {
  it("reads before and after as rows a person can scan", () => {
    expect(changeRows({ campaign_daily_budget: "60.00", currency: "USD" }, { campaign_daily_budget: "75.00", currency: "USD" })).toEqual([
      { field: "campaign_daily_budget", label: "Campaign daily budget", before: "60.00", after: "75.00", changed: true },
      { field: "currency", label: "Currency", before: "USD", after: "USD", changed: false },
    ]);
    expect(changeRows(null, { status: "paused" })).toEqual([
      { field: "status", label: "Status", before: "Not stated", after: "paused", changed: true },
    ]);
    expect(changeRows("nonsense", ["a"])).toEqual([]);
  });

  it("puts every kind of value into words", () => {
    expect(changeValueText(null)).toBe("None");
    expect(changeValueText(true)).toBe("Yes");
    expect(changeValueText(["jobs", "salary"])).toBe("jobs, salary");
    expect(changeValueText(55)).toBe("55");
    expect(changeValueText(undefined)).toBe("Not stated");
  });

  it("parses setting lines into a flat object", () => {
    expect(parseChangeSide("daily_budget: 55\nCurrency = USD\n\nenabled: true\nnote: a: b")).toEqual({
      ok: true,
      message: "",
      value: { daily_budget: 55, currency: "USD", enabled: true, note: "a: b" },
    });
    expect(parseChangeSide("")).toMatchObject({ ok: true, value: {} });
  });

  it("explains a line it cannot read", () => {
    expect(parseChangeSide("just words").ok).toBe(false);
    expect(parseChangeSide("9lives: 1").message).toMatch(/not a usable setting name/);
    expect(parseChangeSide("a: 1\na: 2").message).toMatch(/appears twice/);
    expect(parseChangeSide(Array.from({ length: 31 }, (_, i) => `f${i}: 1`).join("\n")).message).toMatch(/at most 30/);
  });

  it("says which moves a state still allows", () => {
    expect(canDecideChange("proposed")).toBe(true);
    expect(canDecideChange("approved")).toBe(false);
    expect(canRecordApplied("approved")).toBe(true);
    expect(canRecordApplied("proposed")).toBe(false);
    expect(["proposed", "approved"].every(canCancelChange)).toBe(true);
    expect(["rejected", "applied", "cancelled"].some(canCancelChange)).toBe(false);
  });

  it("only confirms spend on an approval", () => {
    expect(decisionInput("c1", "p1", true, " ok ", true)).toEqual({ client_id: "c1", proposal_id: "p1", approve: true, confirm_spend: true, note: "ok" });
    expect(decisionInput("c1", "p1", true, "", false)).toEqual({ client_id: "c1", proposal_id: "p1", approve: true, confirm_spend: false });
    expect(decisionInput("c1", "p1", false, "", true)).toMatchObject({ approve: false, confirm_spend: false });
  });

  it("builds the proposal input and never sends affects_spend false", () => {
    const values = {
      account_id: "a1",
      ads_change_type: "budget",
      title: " Raise the roofing budget ",
      rationale: "Impression share lost to budget is 34%.",
      before: "daily_budget: 60",
      after: "daily_budget: 75",
      campaign_ids: ["k1"],
      affects_spend: false,
    };
    expect(proposalFormSchema.safeParse(values).success).toBe(true);
    expect(proposalInput("c1", "ads-change:abc12345", values)).toEqual({
      client_id: "c1",
      account_id: "a1",
      record_key: "ads-change:abc12345",
      ads_change_type: "budget",
      title: "Raise the roofing budget",
      rationale: "Impression share lost to budget is 34%.",
      before: { daily_budget: 60 },
      after: { daily_budget: 75 },
      campaign_ids: ["k1"],
    });
    expect(proposalInput("c1", "ads-change:abc12345", { ...values, affects_spend: true })).toMatchObject({ affects_spend: true });
    expect(proposalFormSchema.safeParse({ ...values, after: "" }).success).toBe(false);
    expect(proposalFormSchema.safeParse({ ...values, rationale: "short" }).success).toBe(false);
    expect(proposalFormSchema.safeParse({ ...values, ads_change_type: "" }).success).toBe(false);
  });
});

describe("account, campaign and applied forms", () => {
  it("accepts a ten-digit customer id with or without dashes", () => {
    const base = { account_name: "Demo", access_state: "requested", currency_code: "USD", time_zone: "America/New_York", manager_customer_id: "", notes: "" };
    expect(accountFormSchema.safeParse({ ...base, customer_id: "123-456-7890" }).success).toBe(true);
    expect(accountFormSchema.safeParse({ ...base, customer_id: "1234567890" }).success).toBe(true);
    expect(accountFormSchema.safeParse({ ...base, customer_id: "12345" }).success).toBe(false);
    expect(accountFormSchema.safeParse({ ...base, customer_id: "1234567890", currency_code: "usd" }).success).toBe(false);
    expect(customerIdLabel("1234567890")).toBe("123-456-7890");
    expect(customerIdLabel(null)).toBe("Not recorded");
  });

  it("refuses an end date before the start date and sends the budget as a number", () => {
    const values = { ...campaignFormDefaults(null, []), account_id: "a1", google_ads_campaign_id: "123456", campaign_name: "Roofing Search" };
    expect(campaignFormSchema.safeParse(values).success).toBe(true);
    expect(campaignFormSchema.safeParse({ ...values, start_date: "2026-12-10", end_date: "2026-12-01" }).success).toBe(false);
    expect(campaignFormSchema.safeParse({ ...values, campaign_daily_budget: "-5" }).success).toBe(false);
    expect(campaignInput("c1", { ...values, campaign_daily_budget: "40.50" }, true)).toEqual({
      client_id: "c1",
      account_id: "a1",
      google_ads_campaign_id: "123456",
      campaign_name: "Roofing Search",
      campaign_daily_budget: 40.5,
      landing_page_ids: [],
    });
    expect(campaignInput("c1", values, false)).not.toHaveProperty("landing_page_ids");
  });

  it("needs a date and real evidence to record a change as applied", () => {
    expect(appliedFormSchema.safeParse({ completion_date: "2026-12-10", evidence_notes: "Budget set to 75 in the UI.", evidence_url: "" }).success).toBe(true);
    expect(appliedFormSchema.safeParse({ completion_date: "", evidence_notes: "Budget set to 75 in the UI.", evidence_url: "" }).success).toBe(false);
    expect(appliedFormSchema.safeParse({ completion_date: "2026-12-10", evidence_notes: "done", evidence_url: "" }).success).toBe(false);
  });
});
