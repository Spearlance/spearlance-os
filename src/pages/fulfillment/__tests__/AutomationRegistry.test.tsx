import type { ReactNode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const CLIENT = "0f600000-0000-4000-8000-00000000000a";

const api = vi.hoisted(() => ({
  role: "fmm" as string | null,
  routines: [] as Record<string, unknown>[],
  /** What list_routines answers with; null means the API gives no answer. */
  listed: null as Record<string, unknown>[] | null,
  calls: [] as { operation: string; input: Record<string, unknown> }[],
}));

vi.mock("@/contexts/ClientContext", () => ({
  useClient: () => ({ selectedClient: { id: "0f600000-0000-4000-8000-00000000000a", name: "Demo Construction Co" } }),
}));
vi.mock("@/hooks/useUserRole", () => ({
  useUserRole: () => ({ role: api.role, isAdmin: api.role === "admin", isLoading: false }),
}));
vi.mock("@/components/fulfillment/FulfillmentGuard", () => ({
  FulfillmentGuard: ({ children }: { children: ReactNode }) => <div data-testid="guard">{children}</div>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    order: () => chain,
    range: () => chain,
    or: () => chain,
    then: (resolve: (result: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: api.routines, error: null }).then(resolve, reject),
  };
  const invoke = async (_name: string, options: { body: { operation: string; input: Record<string, unknown> } }) => {
    api.calls.push(options.body);
    if (options.body.operation === "list_routines" && api.listed) {
      return { data: { ok: true, data: { routines: api.listed } }, error: null };
    }
    return { data: null, error: { context: { json: async () => ({ ok: false, error: { code: "UPSTREAM_UNAVAILABLE", message: "Not reachable." } }) } } };
  };
  return { supabase: { from: () => chain, rpc: vi.fn(), functions: { invoke } } };
});

import AutomationRegistry from "../AutomationRegistry";

const routine = (key: string, name: string, overrides: Record<string, unknown> = {}) => ({
  id: `id-${key}`,
  client_id: null,
  routine_key: key,
  name,
  purpose: `What ${name} is for.`,
  module_key: "website",
  registry_status: "documented",
  state: "active",
  execution_platform: "viktor",
  applies_to: "all_clients",
  cost_unit: "unknown",
  updated_at: "2026-12-01T10:00:00Z",
  ...overrides,
});

const ROUTINES = [
  routine("duda-daily-monitor", "Daily Client Site Check", { registry_status: "verified_active" }),
  routine("seo-watch-weekly", "SEO Watch", { module_key: "seo" }),
  routine("client-ads-check", "Client ads check", { module_key: "google_ads", registry_status: "paused", state: "paused" }),
  routine("heartbeat", "Heartbeat", { module_key: null }),
  routine("client-form-watch", "Client form watch", { client_id: CLIENT, applies_to: "single_client", registry_status: "proposed", state: "proposed" }),
];

function show() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/fulfillment/automations"]}>
        <Routes>
          <Route path="/fulfillment/automations" element={<AutomationRegistry />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.role = "fmm";
  api.calls.length = 0;
  api.listed = ROUTINES;
  api.routines = [];
});

describe("AutomationRegistry", () => {
  it("sits behind the Fulfillment guard and links back to Fulfillment", async () => {
    show();
    expect(within(screen.getByTestId("guard")).getByRole("heading", { name: "Automation registry" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fulfillment" })).toHaveAttribute("href", "/fulfillment");
    await screen.findByRole("table", { name: /Routines/ });
  });

  it("lists the shared routines of every module and the selected client's own", async () => {
    show();
    const table = await screen.findByRole("table", { name: /Routines/ });
    expect(api.calls).toEqual([{ operation: "list_routines", input: { client_id: CLIENT } }]);
    expect(within(table).getAllByRole("rowheader").map((th) => th.textContent)).toEqual([
      "Client ads check",
      "Client form watch",
      "Daily Client Site Check",
      "Heartbeat",
      "SEO Watch",
    ]);
    expect(within(table).getByRole("row", { name: /SEO Watch/ })).toHaveTextContent("SEO Workbook");
    expect(within(table).getByRole("row", { name: /Client ads check/ })).toHaveTextContent("Google Ads Management");
    const heartbeat = within(table).getByRole("row", { name: /Heartbeat/ });
    expect(heartbeat).toHaveTextContent("Cross-module");
    expect(heartbeat).toHaveTextContent("Shared");
    expect(within(table).getByRole("row", { name: /Client form watch/ })).toHaveTextContent("Demo Construction Co");
    expect(within(table).getByRole("row", { name: /Daily Client Site Check/ })).toHaveTextContent("Verified active");
    expect(within(table).getByRole("row", { name: /Client ads check/ })).toHaveTextContent("Paused");
  });

  it("says it is an inventory and has no control that starts or stops anything", async () => {
    show();
    await screen.findByRole("table", { name: /Routines/ });
    expect(
      screen.getByText("This is an inventory. Recording or editing a routine here does not start, stop or schedule anything."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Heartbeat" }));
    const labels = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "");
    expect(labels).toContain("Add registry entry");
    for (const label of labels) expect(label).not.toMatch(/activate|start|stop|run now|enable|disable|resume|pause|approve|trigger/i);
  });

  it("falls back to the older register when the API gives no answer", async () => {
    api.listed = null;
    api.routines = [
      { id: "r1", client_id: null, routine_key: "website-health-daily", name: "Website health daily", module_key: "website", state: "proposed" },
      { id: "r2", client_id: null, routine_key: "seo-watch-weekly", name: "SEO Watch", module_key: "seo", state: "active" },
    ];
    show();
    const table = await screen.findByRole("table", { name: /Routines/ });
    expect(screen.getByRole("status")).toHaveTextContent("this is the older register");
    expect(within(table).getByRole("row", { name: /SEO Watch/ })).toHaveTextContent("Not classified (listed as active)");
    expect(screen.queryByRole("button", { name: "Add registry entry" })).not.toBeInTheDocument();
  });
});
