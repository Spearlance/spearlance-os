import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/contexts/FeatureFlagContext", () => ({ useFeatureFlags: vi.fn() }));
vi.mock("@/contexts/ClientContext", () => ({ useClient: vi.fn() }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: vi.fn() }));
vi.mock("@/hooks/useFulfillmentModules", () => ({ useFulfillmentModules: vi.fn() }));

import { useFeatureFlags } from "@/contexts/FeatureFlagContext";
import { useClient } from "@/contexts/ClientContext";
import { useUserRole } from "@/hooks/useUserRole";
import { useFulfillmentModules } from "@/hooks/useFulfillmentModules";
import { FulfillmentGuard } from "../FulfillmentGuard";
import type { FulfillmentModuleKey } from "@/lib/fulfillment/modules";

interface Setup {
  flag?: boolean;
  role?: string | null;
  client?: { id: string; name: string } | null;
  entitledKeys?: FulfillmentModuleKey[];
  modulesError?: boolean;
  moduleKey?: FulfillmentModuleKey;
}

function setup({
  flag = true,
  role = "admin",
  client = { id: "c1", name: "Demo Construction Co" },
  entitledKeys = [],
  modulesError = false,
  moduleKey,
}: Setup = {}) {
  vi.mocked(useFeatureFlags).mockReturnValue({ isEnabled: () => flag, isLoading: false } as unknown as ReturnType<typeof useFeatureFlags>);
  vi.mocked(useUserRole).mockReturnValue({ role, isLoading: false } as unknown as ReturnType<typeof useUserRole>);
  vi.mocked(useClient).mockReturnValue({ selectedClient: client, loading: false } as unknown as ReturnType<typeof useClient>);
  vi.mocked(useFulfillmentModules).mockReturnValue({
    modules: entitledKeys.map((key) => ({ key, entitled: true })),
    isLoading: false,
    isError: modulesError,
  } as unknown as ReturnType<typeof useFulfillmentModules>);

  render(
    <MemoryRouter>
      <FulfillmentGuard moduleKey={moduleKey}>
        <div>protected content</div>
      </FulfillmentGuard>
    </MemoryRouter>,
  );
}

const shown = () => screen.queryByText("protected content") !== null;

describe("FulfillmentGuard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lets admin and fmm into the overview", () => {
    setup({ role: "admin" });
    expect(shown()).toBe(true);
  });

  it("lets fmm in", () => {
    setup({ role: "fmm" });
    expect(shown()).toBe(true);
  });

  it.each(["web_designer", "client", null])("denies role %s on a direct URL", (role) => {
    setup({ role });
    expect(shown()).toBe(false);
    expect(screen.getByText("Page not available")).toBeInTheDocument();
  });

  it("denies everyone while the rollout flag is off, without saying why", () => {
    setup({ flag: false, role: "admin" });
    expect(shown()).toBe(false);
    expect(screen.getByText("Page not available")).toBeInTheDocument();
  });

  it("does not query entitlements for a denied role", () => {
    setup({ role: "client", moduleKey: "seo" });
    expect(vi.mocked(useFulfillmentModules).mock.calls[0][1]).toBe(false);
  });

  it("asks for a client when none is selected", () => {
    setup({ client: null });
    expect(shown()).toBe(false);
    expect(screen.getByText("No client selected")).toBeInTheDocument();
  });

  it("shows a module page only when that module is entitled", () => {
    setup({ moduleKey: "seo", entitledKeys: ["seo"] });
    expect(shown()).toBe(true);
  });

  it.each(["local_seo", "google_ads"] as const)("blocks the %s page for a client without that module", (moduleKey) => {
    setup({ moduleKey, entitledKeys: ["seo", "website"] });
    expect(shown()).toBe(false);
    expect(screen.getByText("Module not active")).toBeInTheDocument();
  });

  it.each(["local_seo", "google_ads"] as const)("shows the %s page only when that module is entitled", (moduleKey) => {
    setup({ moduleKey, entitledKeys: [moduleKey] });
    expect(shown()).toBe(true);
  });

  it("blocks a module page when entitlements fail to load (fails closed)", () => {
    setup({ moduleKey: "seo", entitledKeys: ["seo"], modulesError: true });
    expect(shown()).toBe(false);
  });
});
