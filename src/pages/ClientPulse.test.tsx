import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterLogin } from "@/lib/pulseLink";
import ClientPulse from "./ClientPulse";

const { rpc, onAuthStateChange, signOut } = vi.hoisted(() => ({
  rpc: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, auth: { onAuthStateChange, signOut } } }));

const client = "dd8d349a-e726-454a-b86a-d1e15d8bf8de";
const login = "?after=pulse&client=" + client;
function Login() { return <p>{useLocation().search}</p>; }

function open({ signedIn = true, allowed = true, internal = false, reporting = true, mismatch = false, path = "", wrongSlug = false, googleAds = undefined as unknown } = {}) {
  Element.prototype.scrollIntoView = vi.fn();
  onAuthStateChange.mockImplementation(callback => {
    callback("INITIAL_SESSION", signedIn ? { user: { id: "viewer" } } : null);
    signOut.mockImplementation(() => callback("SIGNED_OUT", null));
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  rpc.mockImplementation((name, args) => {
    const scope = { client, from: args.p_from, to: args.p_to };
    const results: Record<string, unknown> = {
      pulse_portal_directory: allowed ? [{ client, name: "Sample Company", slug: wrongSlug ? "other" : "demo" }] : [],
      pulse_client_account: allowed ? { client, name: "Sample Company" } : null,
      pulse_client_dashboard: {
        client, from: "2026-10-02", to: "2026-12-30", asOf: "2026-12-30T11:00:00Z",
        hasFit: true, leads: reporting ? { submissions: 1, unreviewed: 1, sales: 0, revenue: 0, googleAds } : null,
        search: { client: mismatch ? "other" : client, from: "2026-10-02", to: "2026-12-30", checked: 4,
          in_review: internal ? 1 : 0, engines: [{ platform: "gemini", answers: 4, mentions: 1, recommendations: 1,
            citations: 0 }], competitors: [], domains: [], referrals: { days: 0, sessions: 0 } },
        strategy: { questions: [], authority: [], experts: [], opportunities: [] }, ranks: [],
        performance: { metrics: [{label: "Google clicks", value: 17, period: "Last 28 days"}],
          insights: {weekly: {}, comparison: "", missing: []} },
      },
      pulse_customer_fit_map: { ...scope, rows: [] },
      pulse_lead_report: { ...scope, page: 0, filter: "all", enabled: true, submissions: 1, total: 1, googleAds,
        unreviewed: 1, sales: 0, revenue: 0, rows: [{ id: "example", name: "Sample Lead", phone: null,
          email: null, source: "lovable_lp", channel: "google_ads", status: "mql", reviewed: false,
          created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z", sale_value: null }] },
    };
    return { abortSignal: async () => ({ data: results[name] }) };
  });
  render(<MemoryRouter initialEntries={[path || "/pulse/" + client]}><Routes>
    <Route path="/" element={<ClientPulse branded />} />
    <Route path="/:clientId" element={<ClientPulse branded />} />
    <Route path="/pulse/:clientId" element={<ClientPulse />} />
    <Route path="/auth" element={<Login />} />
  </Routes></MemoryRouter>);
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Client Pulse link", () => {
  const paid = { from: "2026-12-21", to: "2026-12-29", currency: "USD", spend: 135.40, leads: 2, costPerLead: 67.70 };
  it("shows matching spend and tracked CPL on Home and Reporting without a separate contact lookup", async () => {
    open({ googleAds: paid });
    await screen.findByText("$135.40", {}, { timeout: 5000 });
    expect(screen.getByText("$67.70")).toBeTruthy();
    expect(screen.getByText(/Dec 21.*Dec 29, 2026/)).toBeTruthy();
    expect(screen.queryByText("Sample Lead")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reporting" }));
    await screen.findByLabelText(/status for/i);
    expect(screen.getByText("$67.70")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "30 days" }));
    await screen.findByText("$135.40", {}, { timeout: 5000 });
  });
  it("keeps verified spend but never displays a fake zero CPL without leads", async () => {
    open({ googleAds: { ...paid, leads: 0, costPerLead: null } });
    await screen.findByText("$135.40", {}, { timeout: 5000 });
    expect(screen.getByText("N/A")).toBeTruthy();
  });
  it.each([{ from: "2025-01-01" }, { to: "2026-12-31" }, { costPerLead: 99 }, { currency: "CAD" }, { spend: null }])(
    "omits invalid advertising data without blocking the rest of Pulse %j", async override => {
      open({ googleAds: { ...paid, ...override } });
      await screen.findByText("Google clicks");
      expect(screen.queryByLabelText("Google Ads performance")).toBeNull();
    });
  it("shows the branded sign-in before disclosing whether a short address exists", async () => {
    open({ path: "/demo", signedIn: false });
    await screen.findByText("Sign in to Pulse");
    expect(screen.getByRole("img", { name: "Spearlance" }).getAttribute("src")).toBe("/spearlance-wordmark.svg");
    expect(screen.queryByText("Sample Company")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["/demo", "/DEMO", "/pulse/demo", "/"])("opens the verified client at %s and clears it on sign-out", async path => {
    open({ path });
    await screen.findByText("Sample Company");
    const home = screen.getByRole("button", { name: "Pulse home" });
    expect(home.querySelector("img")?.getAttribute("src")).toBe("/spearlance-wordmark.svg");
    expect(home.textContent).toContain("Pulse");
    expect(rpc).toHaveBeenCalledWith("pulse_portal_directory", { p_slug: "demo" });
    expect(rpc).toHaveBeenCalledWith("pulse_client_account", { p_client_id: client });
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: /sign out/i}));
    await screen.findByText("Sign in to Pulse");
    expect(screen.queryByText("Sample Company")).toBeNull();
  });
  it.each([{allowed: false}, {wrongSlug: true}])("fails closed on unassigned and mismatched names", async settings => {
    open({ path: "/demo", ...settings });
    await screen.findByRole("alert");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Sample Company")).toBeNull();
  });
  it("only returns to known routes after login", () => {
    expect(afterLogin(login)).toBe("/pulse/" + client);
    expect(afterLogin("?after=instantly")).toBe("/sales?view=instantly");
    expect(afterLogin("?after=pulse&client=//example.org")).toBe("/");
    expect(afterLogin(login + "%2Fsettings")).toBe("/");
    expect(afterLogin("?after=https://example.org")).toBe("/");
  });
  it("returns signed-out visitors to sign-in before reading any data", async () => {
    open({ signedIn: false });
    await screen.findByText(login);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("requires access before requesting any reporting data", async () => {
    open({ allowed: false });
    await screen.findByRole("alert");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("pulse_client_account", { p_client_id: client });
    expect(screen.queryByText("Sample Company")).toBeNull();
  });
  it("uses client data without admin actions and drops contact details on logout", async () => {
    open();
    await screen.findByText("Sample Company");
    await screen.findByText("Google clicks");
    expect(screen.getByText("25%")).toBeTruthy();
    expect(screen.queryByLabelText("Current customer fit")).toBeNull();
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["pulse_client_account", "pulse_client_dashboard"]);
    fireEvent.click(await screen.findByRole("button", { name: /view leads/i }));
    await screen.findByLabelText(/status for/i);
    expect(screen.getByText(/google ads/i)).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("pulse_lead_report", expect.objectContaining({ p_from: "2026-10-02", p_to: "2026-12-30" }));
    fireEvent.click(screen.getByRole("button", {name: "30 days"}));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("pulse_lead_report",
      expect.objectContaining({ p_from: "2026-12-01", p_to: "2026-12-30" })));
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByText(/view as client|preview onboarding|monthly search budget/i)).toBeNull();
    expect(rpc.mock.calls.every(([name, args]) => name !== "pulse_search_summary" && args.p_client_id === client)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
    await screen.findByText(login);
    expect(screen.queryByLabelText(/status for/i)).toBeNull();
  });
  it("keeps the map in Fit and does not request contacts for disabled accounts", async () => {
    open({ reporting: false });
    await screen.findByText("Google clicks");
    expect(screen.queryByRole("button", {name: "Reporting"})).toBeNull();
    expect(screen.queryByText("View leads")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "Customer Fit Map"}));
    await screen.findByLabelText("Current customer fit");
    expect(rpc.mock.calls.some(([name]) => name === "pulse_lead_report")).toBe(false);
  });
  it("rejects mixed account data before showing the report", async () => {
    open({ mismatch: true });
    await screen.findByText(/Pulse is unavailable/i);
    expect(screen.queryByText("Google clicks")).toBeNull();
  });
  it("rejects internal search data even if it comes back in a client response", async () => {
    open({ internal: true });
    await waitFor(() => expect(screen.getByText(/Pulse is unavailable/i)).toBeTruthy());
    expect(screen.queryByText(/staff view/i)).toBeNull();
  });
});
