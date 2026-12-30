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

function open({ signedIn = true, allowed = true, internal = false } = {}) {
  onAuthStateChange.mockImplementation(callback => {
    callback("INITIAL_SESSION", signedIn ? { user: { id: "viewer" } } : null);
    signOut.mockImplementation(() => callback("SIGNED_OUT", null));
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  rpc.mockImplementation((name, args) => {
    const scope = { client, from: args.p_from, to: args.p_to };
    const results: Record<string, unknown> = {
      pulse_client_account: allowed ? { client, name: "Sample Company" } : null,
      pulse_client_search_summary: { ...scope, checked: 0, in_review: internal ? 1 : 0, engines: [],
        days: [], competitors: [], domains: [], repeat: { pairs: 0, earlier: 0, latest: 0 },
        coverage: { total: 0, adequate: 0, partial: 0, unanswered: 0, tested: 0 }, scans: [],
        referrals: { sessions: 0, days: 0 }, inquiries: 1 },
      pulse_customer_fit_map: { ...scope, rows: [] },
      pulse_lead_report: { ...scope, page: 0, filter: "all", enabled: true, submissions: 1, total: 1,
        unreviewed: 1, sales: 0, revenue: 0, rows: [{ id: "example", name: "Sample Lead", phone: null,
          email: null, source: "lovable_lp", channel: "google_ads", status: "mql", reviewed: false,
          created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z", sale_value: null }] },
    };
    return { abortSignal: async () => ({ data: results[name] }) };
  });
  render(<MemoryRouter initialEntries={["/pulse/" + client]}><Routes>
    <Route path="/pulse/:clientId" element={<ClientPulse />} />
    <Route path="/auth" element={<Login />} />
  </Routes></MemoryRouter>);
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Client Pulse link", () => {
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
    await screen.findByText("AI visibility");
    fireEvent.click(await screen.findByRole("button", { name: /view leads/i }));
    await screen.findByLabelText(/status for/i);
    expect(screen.getByText(/google ads/i)).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByText(/view as client|preview onboarding|monthly search budget/i)).toBeNull();
    expect(rpc.mock.calls.every(([name, args]) => name !== "pulse_search_summary" && args.p_client_id === client)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
    await screen.findByText(login);
    expect(screen.queryByLabelText(/status for/i)).toBeNull();
  });
  it("rejects internal search data even if it comes back in a client response", async () => {
    open({ internal: true });
    await waitFor(() => expect(screen.getByText(/Pulse is unavailable/i)).toBeTruthy());
    expect(screen.queryByText(/staff view/i)).toBeNull();
  });
});
