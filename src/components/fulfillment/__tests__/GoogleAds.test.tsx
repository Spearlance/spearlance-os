import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ApiState, Row } from "./localAdsTestKit";

const api = vi.hoisted(() => ({
  tables: {},
  handlers: {},
  calls: [],
  toastSuccess: vi.fn(),
  role: { isAdminOrFMM: true },
})) as ApiState & { toastSuccess: ReturnType<typeof vi.fn>; role: { isAdminOrFMM: boolean } };

vi.mock("sonner", () => ({ toast: { success: api.toastSuccess, error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", async () => (await import("./localAdsTestKit")).supabaseMock(api));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => api.role }));

import { todayISO } from "@/lib/fulfillment/modules";
import { daysBefore } from "@/lib/fulfillment/records";
import { GoogleAds } from "../google-ads/GoogleAds";
import { AREAS, CLIENT, PAGES, ok, refused, renderWithQuery } from "./localAdsTestKit";

const ACCOUNT: Row = {
  id: "a1",
  customer_id: "1234567890",
  manager_customer_id: null,
  account_name: "Demo Construction Ads (synthetic)",
  currency_code: "USD",
  time_zone: "America/New_York",
  access_state: "requested",
  notes: "Waiting on the client to accept the link request.",
  data_source: "synthetic",
  first_discovered_on: "2026-11-01",
  last_verified_at: null,
  verification_status: "self_reported",
};

const CAMPAIGNS: Row[] = [
  {
    id: "k1",
    account_id: "a1",
    google_ads_campaign_id: "111111",
    campaign_name: "Roofing Search",
    google_ads_campaign_type: "search",
    google_ads_campaign_status: "enabled",
    campaign_daily_budget: "60.00",
    budget_currency: "USD",
    campaign_bid_strategy: "target_cpa",
    verification_status: "provider_reported",
    landing_page_ids: ["pg2"],
  },
  {
    id: "k2",
    account_id: "a1",
    google_ads_campaign_id: "222222",
    campaign_name: "Kitchen PMax",
    google_ads_campaign_type: "performance_max",
    google_ads_campaign_status: "paused",
    campaign_daily_budget: null,
    budget_currency: null,
    campaign_bid_strategy: null,
    verification_status: "needs_review",
    landing_page_ids: [],
  },
];

const proposal = (id: string, state: string, over: Row = {}): Row => ({
  id,
  account_id: "a1",
  record_key: `zz-ads-change-${id}`,
  ads_change_type: "budget",
  title: "Raise the Roofing Search budget",
  rationale: "Search impression share lost to budget was 34% in November.",
  ads_change_before: { campaign_daily_budget: "60.00", currency: "USD" },
  ads_change_after: { campaign_daily_budget: "75.00", currency: "USD" },
  requires_spend_approval: true,
  state,
  proposed_by_kind: "agent",
  decided_at: null,
  decision_note: null,
  spend_confirmed: false,
  completion_date: null,
  evidence_notes: null,
  evidence_url: null,
  cancelled_at: null,
  created_at: "2026-12-05T10:00:00Z",
  campaign_ids: ["k1"],
  ...over,
});

const PROPOSALS = [
  proposal("x1", "proposed"),
  proposal("x2", "proposed", {
    ads_change_type: "negative_keyword",
    title: "Add job-seeker negatives",
    ads_change_before: { negative_keywords: "none" },
    ads_change_after: { negative_keywords: "jobs, salary, hiring, careers", match_type: "phrase" },
    requires_spend_approval: false,
  }),
  proposal("x3", "approved", { title: "Switch bidding to maximise conversions", ads_change_type: "bidding", decided_at: "2026-12-06T10:00:00Z", spend_confirmed: true }),
  proposal("x4", "applied", {
    title: "Pause Kitchen PMax",
    ads_change_type: "status",
    completion_date: "2026-12-02",
    evidence_notes: "Paused in the Google Ads UI; change history shows it.",
    evidence_url: "https://ads.invalid/history/1",
  }),
];

const today = todayISO();

const snapshot = (campaign: string, daysAgo: number, over: Row = {}): Row => ({
  id: `${campaign}-${daysAgo}`,
  account_id: "a1",
  campaign_id: campaign,
  snapshot_date: daysBefore(today, daysAgo),
  ads_impressions: 1000,
  ads_clicks: 50,
  ads_spend: "100.00",
  ads_reporting_currency: "USD",
  ads_conversions: 4,
  ads_conversion_value: null,
  ...over,
});

const SNAPSHOTS = [
  snapshot("k1", 1),
  snapshot("k1", 2, { ads_impressions: 3000, ads_clicks: 100, ads_spend: "200.00", ads_conversions: 6 }),
  snapshot("k1", 20, { ads_impressions: 6000, ads_clicks: 250, ads_spend: "700.00", ads_conversions: 10 }),
  snapshot("k2", 3, { ads_impressions: 500, ads_clicks: 0, ads_spend: "0.00", ads_conversions: 0 }),
];

function seed(over: Partial<Record<"accounts" | "campaigns" | "metrics" | "change_proposals", Row[]>> = {}) {
  const data = { accounts: [ACCOUNT], campaigns: CAMPAIGNS, metrics: SNAPSHOTS, change_proposals: PROPOSALS, ...over };
  api.tables = { website_pages: PAGES, service_areas: AREAS };
  api.handlers = {
    get_google_ads: (input) => {
      const section = input.section as keyof typeof data;
      return ok({ section, [section]: data[section], next_cursor: null });
    },
  };
}

const callsTo = (operation: string) => api.calls.filter((c) => c.operation === operation).map((c) => c.input);

async function open(tab?: string) {
  renderWithQuery(<GoogleAds clientId={CLIENT} />);
  await screen.findByRole("tab", { name: "Account" });
  if (tab) {
    const trigger = screen.getByRole("tab", { name: tab });
    fireEvent.mouseDown(trigger);
    fireEvent.click(trigger);
  }
}

const card = (title: string) => screen.getByRole("heading", { name: title }).closest("li") as HTMLElement;
const changed = (input: Row) => ok({ proposal: { id: input.proposal_id }, changed: true });

describe("Google Ads screen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.calls.length = 0;
    api.role = { isAdminOrFMM: true };
    seed();
  });

  it("says plainly that nothing here changes the live account", async () => {
    await open();
    expect(screen.getByText(/Records only\. Nothing here changes the live Google Ads account/)).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Account", "Campaigns", "Performance", "Proposed changes"]);
    expect(callsTo("get_google_ads").every((i) => i.client_id === CLIENT)).toBe(true);
  });

  it("shows the account record and its access state", async () => {
    await open();
    const list = screen.getByRole("list", { name: "Google Ads accounts" });
    expect(list).toHaveTextContent("Demo Construction Ads (synthetic)");
    expect(list).toHaveTextContent("123-456-7890");
    expect(list).toHaveTextContent("Access requested");
    expect(list).toHaveTextContent("America/New_York");
    expect(list).toHaveTextContent("It is not a live check of the account.");
  });

  it("saves an account record, keeping the customer id fixed when editing", async () => {
    api.handlers.upsert_ads_account = () => ok({ account: { id: "a1" }, created: false });
    await open();
    fireEvent.click(screen.getByRole("button", { name: /Edit the record for Demo Construction Ads/ }));
    const form = screen.getByRole("form", { name: "Edit Google Ads account record" });
    expect(within(form).getByLabelText("Customer id")).toHaveAttribute("readonly");
    expect(form.querySelector('input[type="password"]')).toBeNull();
    fireEvent.change(within(form).getByLabelText("Access Spearlance has"), { target: { value: "read_only" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save record" }));
    await waitFor(() => expect(callsTo("upsert_ads_account")).toHaveLength(1));
    expect(callsTo("upsert_ads_account")[0]).toMatchObject({
      client_id: CLIENT,
      customer_id: "123-456-7890",
      account_name: "Demo Construction Ads (synthetic)",
      access_state: "read_only",
    });
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Account record saved."));
  });

  it("shows the server's message when an account cannot be saved", async () => {
    api.handlers.upsert_ads_account = () =>
      refused("FORBIDDEN", "Only a person on the Spearlance team can record that access to an account was given.");
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add an account record" }));
    const form = screen.getByRole("form", { name: "Add a Google Ads account record" });
    fireEvent.click(within(form).getByRole("button", { name: "Add record" }));
    expect(await within(form).findByText(/A Google Ads customer id is ten digits/)).toBeInTheDocument();
    expect(callsTo("upsert_ads_account")).toHaveLength(0);
    fireEvent.change(within(form).getByLabelText("Customer id"), { target: { value: "987-654-3210" } });
    fireEvent.change(within(form).getByLabelText("Account name"), { target: { value: "Second account" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add record" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("Only a person on the Spearlance team can record that access");
  });

  it("lists campaigns with type, status, budget, bid strategy and landing pages", async () => {
    await open("Campaigns");
    const table = screen.getByRole("table", { name: /Campaigns/ });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Campaign",
      "Type",
      "Status",
      "Daily budget",
      "Bid strategy",
      "Landing pages",
    ]);
    const roofing = within(table).getByRole("row", { name: /Roofing Search/ });
    expect(roofing).toHaveTextContent("Search");
    expect(roofing).toHaveTextContent("Enabled");
    expect(roofing).toHaveTextContent("$60.00");
    expect(roofing).toHaveTextContent("target_cpa");
    await waitFor(() => expect(within(roofing).getByRole("link", { name: /Kitchen Remodeling/ })).toBeInTheDocument());
    const kitchen = within(table).getByRole("row", { name: /Kitchen PMax/ });
    expect(kitchen).toHaveTextContent("Performance Max");
    expect(kitchen).toHaveTextContent("Paused");
    expect(kitchen).toHaveTextContent("—");
    expect(kitchen).toHaveTextContent("None linked");
  });

  it("saves a campaign record through upsert_ads_campaign", async () => {
    api.handlers.upsert_ads_campaign = () => ok({ campaign: { id: "k3" }, created: true });
    await open("Campaigns");
    fireEvent.click(screen.getByRole("button", { name: "Add a campaign record" }));
    const form = screen.getByRole("form", { name: "Add a campaign record" });
    expect(form.parentElement?.parentElement).toHaveTextContent("Saving changes nothing in Google Ads.");
    fireEvent.change(within(form).getByLabelText("Campaign id from Google Ads"), { target: { value: "333333" } });
    fireEvent.change(within(form).getByLabelText("Campaign name"), { target: { value: "Decks Search" } });
    fireEvent.change(within(form).getByLabelText("Daily budget as observed (optional)"), { target: { value: "25" } });
    fireEvent.click(await within(form).findByLabelText("Home (/)"));
    fireEvent.click(within(form).getByRole("button", { name: "Add record" }));
    await waitFor(() => expect(callsTo("upsert_ads_campaign")).toHaveLength(1));
    expect(callsTo("upsert_ads_campaign")[0]).toEqual({
      client_id: CLIENT,
      account_id: "a1",
      google_ads_campaign_id: "333333",
      campaign_name: "Decks Search",
      campaign_daily_budget: 25,
      landing_page_ids: ["pg1"],
    });
  });

  it("adds up daily figures per campaign with totals and safe ratios", async () => {
    await open("Performance");
    const table = await screen.findByRole("table", { name: /Performance by campaign/ });
    const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);

    // 30 days is the default: all four rows are in range.
    const roofing = within(table).getByRole("row", { name: /Roofing Search/ });
    expect(cells(roofing)).toEqual(["3", "10,000", "400", "4.00%", "$1,000.00", "$2.50", "20", "$50.00"]);
    // No clicks and no conversions: CPC and cost per conversion are a dash, never a division by zero.
    const kitchen = within(table).getByRole("row", { name: /Kitchen PMax/ });
    expect(cells(kitchen)).toEqual(["1", "500", "0", "0.00%", "$0.00", "—", "0", "—"]);
    const total = within(table).getByRole("row", { name: /^Total/ });
    expect(cells(total)).toEqual(["4", "10,500", "400", "3.81%", "$1,000.00", "$2.50", "20", "$50.00"]);

    fireEvent.click(screen.getByRole("button", { name: "Last 7 days" }));
    expect(screen.getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "true");
    const narrowed = screen.getByRole("table", { name: /Performance by campaign/ });
    expect(cells(within(narrowed).getByRole("row", { name: /Roofing Search/ }))).toEqual([
      "2",
      "4,000",
      "150",
      "3.75%",
      "$300.00",
      "$2.00",
      "10",
      "$30.00",
    ]);

    const request = callsTo("get_google_ads").find((i) => i.section === "metrics");
    expect(request).toMatchObject({ client_id: CLIENT, from: daysBefore(today, 89), to: today });
    expect(screen.getByText(/A day with no figures was not reported; it is not a day of zero spend\./)).toBeInTheDocument();
  });

  it("explains an empty performance tab", async () => {
    seed({ metrics: [] });
    await open("Performance");
    expect(await screen.findByText(/No daily figures are recorded for the last 90 days.*Live collection from Google Ads is not connected yet/)).toBeInTheDocument();
  });

  it("shows proposals with before and after, state and the spend flag", async () => {
    await open("Proposed changes");
    expect(screen.getAllByText(/Approving does not change anything in Google Ads/).length).toBeGreaterThan(0);
    const budget = card("Raise the Roofing Search budget");
    expect(budget).toHaveTextContent("Proposed");
    expect(budget).toHaveTextContent("Affects spend");
    expect(budget).toHaveTextContent("by ai agent");
    expect(budget).toHaveTextContent("Roofing Search");
    const change = within(budget).getByRole("table", { name: /What would change/ });
    const row = within(change).getByRole("row", { name: /Campaign daily budget/ });
    expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["60.00", "75.00"]);
    expect(within(change).getByRole("row", { name: /Currency/ })).toHaveTextContent("USD (unchanged)");

    expect(card("Add job-seeker negatives")).not.toHaveTextContent("Affects spend");
    const approved = card("Switch bidding to maximise conversions");
    expect(approved).toHaveTextContent("Approved, not yet applied");
    expect(approved).toHaveTextContent("nothing has been changed in Google Ads from here");
    expect(within(approved).getByRole("button", { name: "Mark as applied" })).toBeInTheDocument();
    expect(within(approved).queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    const applied = card("Pause Kitchen PMax");
    expect(applied).toHaveTextContent("Paused in the Google Ads UI; change history shows it.");
    expect(within(applied).queryByRole("button")).not.toBeInTheDocument();
  });

  it("surfaces the server's refusal when a spend change is approved without the confirmation", async () => {
    api.handlers.decide_ads_change = (input) =>
      input.confirm_spend
        ? changed(input)
        : refused("APPROVAL_REQUIRED", "This change can raise or start spend. Approve it with the spend confirmed.");
    await open("Proposed changes");
    const budget = card("Raise the Roofing Search budget");
    fireEvent.click(within(budget).getByRole("button", { name: "Approve" }));
    expect(budget).toHaveTextContent("Approving does not change anything in Google Ads.");
    const confirm = within(budget).getByRole("checkbox", { name: /I confirm that this change can raise or start spend/ });
    expect(confirm).not.toBeChecked();
    expect(callsTo("decide_ads_change")).toHaveLength(0);

    fireEvent.click(within(budget).getByRole("button", { name: "Yes, approve" }));
    expect(await within(budget).findByRole("alert")).toHaveTextContent(
      "This change can raise or start spend. Approve it with the spend confirmed.",
    );
    expect(callsTo("decide_ads_change")).toEqual([{ client_id: CLIENT, proposal_id: "x1", approve: true, confirm_spend: false }]);
    expect(api.toastSuccess).not.toHaveBeenCalled();
    // The panel stays open so the person can confirm and try again.
    fireEvent.click(confirm);
    fireEvent.change(within(budget).getByLabelText("Note (optional)"), { target: { value: "Agreed with the client" } });
    fireEvent.click(within(budget).getByRole("button", { name: "Yes, approve" }));
    await waitFor(() => expect(callsTo("decide_ads_change")).toHaveLength(2));
    expect(callsTo("decide_ads_change")[1]).toEqual({
      client_id: CLIENT,
      proposal_id: "x1",
      approve: true,
      confirm_spend: true,
      note: "Agreed with the client",
    });
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Change approved. Nothing was changed in Google Ads."));
  });

  it("approves a change that does not affect spend without asking for the confirmation", async () => {
    api.handlers.decide_ads_change = changed;
    await open("Proposed changes");
    const negatives = card("Add job-seeker negatives");
    fireEvent.click(within(negatives).getByRole("button", { name: "Approve" }));
    expect(within(negatives).queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.click(within(negatives).getByRole("button", { name: "Yes, approve" }));
    await waitFor(() =>
      expect(callsTo("decide_ads_change")).toEqual([{ client_id: CLIENT, proposal_id: "x2", approve: true, confirm_spend: false }]),
    );
  });

  it("rejects a change and never sends a spend confirmation with a rejection", async () => {
    api.handlers.decide_ads_change = changed;
    await open("Proposed changes");
    const budget = card("Raise the Roofing Search budget");
    fireEvent.click(within(budget).getByRole("button", { name: "Reject" }));
    expect(within(budget).queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.click(within(budget).getByRole("button", { name: "Yes, reject" }));
    await waitFor(() =>
      expect(callsTo("decide_ads_change")).toEqual([{ client_id: CLIENT, proposal_id: "x1", approve: false, confirm_spend: false }]),
    );
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Change rejected."));
  });

  it("shows the server's message when a person tries to approve their own proposal", async () => {
    api.handlers.decide_ads_change = () => refused("CONFLICT", "You cannot approve your own proposal.");
    await open("Proposed changes");
    const negatives = card("Add job-seeker negatives");
    fireEvent.click(within(negatives).getByRole("button", { name: "Approve" }));
    fireEvent.click(within(negatives).getByRole("button", { name: "Yes, approve" }));
    expect(await within(negatives).findByRole("alert")).toHaveTextContent("You cannot approve your own proposal.");
  });

  it("records an approved change as applied only with evidence", async () => {
    api.handlers.record_ads_change_applied = changed;
    await open("Proposed changes");
    const approved = card("Switch bidding to maximise conversions");
    fireEvent.click(within(approved).getByRole("button", { name: "Mark as applied" }));
    const form = within(approved).getByRole("form", { name: "Record that this change was applied" });
    expect(form).toHaveTextContent("it does not change anything in Google Ads");
    fireEvent.click(within(form).getByRole("button", { name: "Record as applied" }));
    expect(await within(form).findByText(/Say what was changed and what shows it/)).toBeInTheDocument();
    expect(callsTo("record_ads_change_applied")).toHaveLength(0);

    fireEvent.change(within(form).getByLabelText("Date the change was made"), { target: { value: "2026-12-08" } });
    fireEvent.change(within(form).getByLabelText("What was changed, and what shows it"), {
      target: { value: "Bid strategy set to Maximise conversions; change history entry saved." },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Record as applied" }));
    await waitFor(() =>
      expect(callsTo("record_ads_change_applied")).toEqual([
        {
          client_id: CLIENT,
          proposal_id: "x3",
          completion_date: "2026-12-08",
          evidence_notes: "Bid strategy set to Maximise conversions; change history entry saved.",
        },
      ]),
    );
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Recorded as applied. Nothing was changed in Google Ads from here."));
  });

  it("withdraws a proposal through cancel_ads_change", async () => {
    api.handlers.cancel_ads_change = changed;
    await open("Proposed changes");
    const negatives = card("Add job-seeker negatives");
    fireEvent.click(within(negatives).getByRole("button", { name: "Withdraw" }));
    fireEvent.click(within(negatives).getByRole("button", { name: "Yes, withdraw" }));
    await waitFor(() => expect(callsTo("cancel_ads_change")).toEqual([{ client_id: CLIENT, proposal_id: "x2" }]));
  });

  it("does not offer approve, reject or mark as applied to someone who is not an admin or account manager", async () => {
    api.role = { isAdminOrFMM: false };
    await open("Proposed changes");
    const budget = card("Raise the Roofing Search budget");
    expect(within(budget).queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(within(budget).queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    expect(budget).toHaveTextContent("Only an admin or account manager can approve or reject this change.");
    expect(within(card("Switch bidding to maximise conversions")).queryByRole("button", { name: "Mark as applied" })).not.toBeInTheDocument();
  });

  it("proposes a change with before and after written as settings", async () => {
    api.handlers.propose_ads_change = () => ok({ proposal: { id: "x9" }, created: true });
    await open("Proposed changes");
    fireEvent.click(screen.getByRole("button", { name: "Propose a change" }));
    const form = screen.getByRole("form", { name: "Propose a change" });
    fireEvent.change(within(form).getByLabelText("Kind of change"), { target: { value: "budget" } });
    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "Lower the PMax budget" } });
    fireEvent.change(within(form).getByLabelText("Why"), { target: { value: "Cost per lead doubled in November." } });
    fireEvent.change(within(form).getByLabelText("As it is now (optional)"), { target: { value: "daily_budget: 40" } });
    fireEvent.change(within(form).getByLabelText("As proposed"), { target: { value: "not a setting line" } });
    fireEvent.click(within(form).getByRole("button", { name: "Propose change" }));
    expect(await within(form).findByText(/Write each line as "setting: value"/)).toBeInTheDocument();
    expect(callsTo("propose_ads_change")).toHaveLength(0);

    fireEvent.change(within(form).getByLabelText("As proposed"), { target: { value: "daily_budget: 30" } });
    fireEvent.click(within(form).getByLabelText("Kitchen PMax"));
    fireEvent.click(within(form).getByRole("button", { name: "Propose change" }));
    await waitFor(() => expect(callsTo("propose_ads_change")).toHaveLength(1));
    const input = callsTo("propose_ads_change")[0];
    expect(input).toMatchObject({
      client_id: CLIENT,
      account_id: "a1",
      ads_change_type: "budget",
      title: "Lower the PMax budget",
      rationale: "Cost per lead doubled in November.",
      before: { daily_budget: 40 },
      after: { daily_budget: 30 },
      campaign_ids: ["k2"],
    });
    expect(input.record_key).toMatch(/^ads-change:/);
    expect(input).not.toHaveProperty("affects_spend");
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Change proposed. Nothing was changed in Google Ads."));
  });

  it("explains each empty tab and that live collection is not connected", async () => {
    seed({ accounts: [], campaigns: [], metrics: [], change_proposals: [] });
    await open();
    expect(screen.getByText(/No Google Ads account is recorded.*Live collection from Google Ads is not connected yet/)).toBeInTheDocument();
    const go = (name: string) => {
      const tab = screen.getByRole("tab", { name });
      fireEvent.mouseDown(tab);
      fireEvent.click(tab);
    };
    go("Campaigns");
    expect(screen.getByText(/No campaigns are recorded.*Live collection from Google Ads is not connected\s+yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a campaign record" })).toBeDisabled();
    go("Proposed changes");
    expect(screen.getByText(/No changes have been proposed.*live collection is not connected yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Propose a change" })).toBeDisabled();
  });

  it("shows the server's reason when the records cannot be read", async () => {
    api.handlers.get_google_ads = () => refused("MODULE_DISABLED", "Google Ads is not active for this client.");
    renderWithQuery(<GoogleAds clientId={CLIENT} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The Google Ads records could not be loaded.");
    expect(alert).toHaveTextContent("Google Ads is not active for this client.");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });
});
