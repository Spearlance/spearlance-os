import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PulseLeadReporting } from "./PulseLeadReporting";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

const scope = {
  client: "dd8d349a-e726-454a-b86a-d1e15d8bf8de", from: "2026-12-01", to: "2026-12-22",
  page: 0, filter: "all",
};
const lead = {
  id: "87359a9c-435a-4daf-b1e9-8fa88184986f", name: "Casey Example", email: "casey@example.invalid",
  phone: "2025550112", source: "duda_form", channel: "website", created_at: "2026-12-03T03:00:00+00:00",
  updated_at: "2026-12-03T03:00:00.123456+00:00", status: "mql", sale_value: null, reviewed: false,
};
const report = { ...scope, enabled: true, rows: [lead], submissions: 1, total: 1, unreviewed: 1, sales: 0, revenue: 0 };
const off = { ...scope, enabled: false, rows: [] };

function setup(isAdmin = false, initial: unknown = report) {
  let current = initial;
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onChanged = vi.fn();
  rpc.mockImplementation((name, args) => {
    if (name === "pulse_lead_report") return {
      abortSignal: () => Promise.resolve({ data: current, error: null }),
    };
    if (name === "set_pulse_lead_reporting") {
      current = args.p_enabled ? report : off;
      return Promise.resolve({ data: args.p_enabled, error: null });
    }
    if (name === "review_pulse_lead") {
      current = { ...report, unreviewed: 0,
        rows: [{ ...lead, status: args.p_status, sale_value: args.p_sale_value, reviewed: true }] };
      return Promise.resolve({ data: true, error: null });
    }
    throw new Error("Unexpected RPC");
  });
  const view = (id: string) => <QueryClientProvider client={cache}>
    <PulseLeadReporting clientId={id} clientName="Example" from={scope.from} to={scope.to}
      isAdmin={isAdmin} onChanged={onChanged} />
  </QueryClientProvider>;
  const { rerender } = render(view(scope.client));
  return { cache, onChanged, changeClient: (id: string) => rerender(view(id)) };
}

async function openRows() {
  fireEvent.click(await screen.findByRole("button", { name: /view leads/i }));
  return screen.findByLabelText(/status for/i);
}

afterEach(() => { cleanup(); rpc.mockReset(); });

describe("Signed-in Pulse lead reporting", () => {
  it("lets admins turn reporting on and off for just the selected client", async () => {
    setup(true, off);
    fireEvent.click(await screen.findByRole("switch"));
    await openRows();
    expect(rpc).toHaveBeenCalledWith("set_pulse_lead_reporting", { p_client_id: scope.client, p_enabled: true });
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(screen.queryByLabelText(/status for/i)).toBeNull());
    expect(rpc).toHaveBeenCalledWith("set_pulse_lead_reporting", { p_client_id: scope.client, p_enabled: false });
  });

  it.each([off, { ...report, from: "2025-01-01" }])("hides disabled or stale reports from clients", async data => {
    const { cache } = setup(false, data);
    await waitFor(() => expect(cache.isFetching()).toBe(0));
    expect(rpc).toHaveBeenCalledWith("pulse_lead_report", {
      p_client_id: scope.client, p_from: scope.from, p_to: scope.to, p_page: 0, p_filter: "all",
    });
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: /view leads/i })).toBeNull();
    expect(screen.queryByText(lead.name)).toBeNull();
  });

  it("drops the prior account's contacts and rejects the wrong client response", async () => {
    const { cache, changeClient } = setup();
    await openRows();
    expect(screen.queryByRole("switch")).toBeNull();
    changeClient("0736b5d0-3351-42aa-964e-3c3d89b2bb1b");
    expect(screen.queryByLabelText(/status for/i)).toBeNull();
    await waitFor(() => expect(cache.isFetching()).toBe(0));
    expect(screen.queryByRole("button", { name: /view leads/i })).toBeNull();
    expect(screen.queryByText(lead.name)).toBeNull();
  });

  it.each(["mql", "sql", "spam", "sale"])("saves a %s review with a version check and refreshes totals", async status => {
    const { onChanged } = setup();
    const select = await openRows();
    if (status !== "mql") fireEvent.change(select, { target: { value: status } });
    if (status === "sale") {
      const price = screen.getByLabelText(/sale price for/i);
      for (const value of ["-10", "10.123"]) {
        fireEvent.change(price, { target: { value } });
        fireEvent.click(screen.getByRole("button", { name: /save/i }));
        expect(rpc).not.toHaveBeenCalledWith("review_pulse_lead", expect.anything());
      }
      fireEvent.change(price, { target: { value: "1250.55" } });
    }
    fireEvent.click(screen.getByRole("button", { name: status === "mql" ? /confirm/i : /save/i }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(rpc).toHaveBeenCalledWith("review_pulse_lead", {
      p_client_id: scope.client, p_lead_id: lead.id, p_expected_updated_at: lead.updated_at,
      p_status: status, p_sale_value: status === "sale" ? 1250.55 : null,
    });
    await waitFor(() => expect(rpc.mock.calls.filter(([name]) => name === "pulse_lead_report").length).toBeGreaterThan(1));
  });
});

describe("Pulse lead data boundaries", () => {
  it("only retains display fields and rejects disabled reports with leftover rows", async () => {
    const { cache } = setup(false, { ...report, rows: [{ ...lead, message: "Private message", notes: "Internal only" }] });
    await openRows();
    const values = JSON.stringify(cache.getQueriesData({}));
    expect(values).not.toContain("Private message");
    expect(values).not.toContain("Internal only");
    cleanup();
    const hidden = setup(false, { ...report, enabled: false });
    await waitFor(() => expect(hidden.cache.isFetching()).toBe(0));
    expect(JSON.stringify(hidden.cache.getQueriesData({}))).not.toContain(lead.email);
  });

  it("drops the contact details and refetches on a revoked write", async () => {
    const { onChanged } = setup();
    await openRows();
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } })
      .mockReturnValueOnce({ abortSignal: () => Promise.resolve({ data: off }) });
    fireEvent.click(screen.getByRole("button", { name: /confirm/i }));
    await waitFor(() => expect(screen.queryByText(lead.name)).toBeNull());
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("can keep the sale price unknown or enter zero", async () => {
    const { parseSalePrice } = await import("@/lib/pulseLeadReporting");
    expect(parseSalePrice("")).toBeNull();
    expect(parseSalePrice("0.00")).toBe(0);
    expect(parseSalePrice("$12,345.67")).toBe(12345.67);
    for (const input of ["12,3", "1e6", "-1", "1.001", "NaN", "1000000000000"]) {
      expect(parseSalePrice(input)).toBeUndefined();
    }
  });
});
