import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({
  isAdmin: false,
  modules: { mapping: null as unknown, isLoading: true },
  list: { list: null as unknown, isLoading: false },
  listCalls: [] as unknown[][],
}));

vi.mock("@/contexts/ClientContext", () => ({
  useClient: () => ({ selectedClient: { id: "c1", name: "Demo Construction Co" } }),
}));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: state.isAdmin }) }));
vi.mock("@/hooks/useFulfillmentModules", () => ({ useFulfillmentModules: () => state.modules }));
vi.mock("@/hooks/useClickUpModuleList", () => ({
  useClickUpModuleList: (...args: unknown[]) => {
    state.listCalls.push(args);
    return state.list;
  },
}));
vi.mock("@/components/fulfillment/FulfillmentGuard", () => ({
  FulfillmentGuard: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/fulfillment/work/WorkPanel", () => ({
  WorkPanel: ({ moduleKey }: { moduleKey: string }) => <div data-testid="work-panel">{moduleKey}</div>,
}));
vi.mock("@/components/fulfillment/buyer-questions/BuyerQuestionMap", () => ({
  BuyerQuestionMap: () => <div data-testid="screen">buyer-questions</div>,
}));
vi.mock("@/components/fulfillment/seo/SeoWorkbook", () => ({ SeoWorkbook: () => <div data-testid="screen">seo</div> }));
vi.mock("@/components/fulfillment/authority/BusinessAuthorityMap", () => ({
  BusinessAuthorityMap: () => <div data-testid="screen">authority</div>,
}));
vi.mock("@/components/fulfillment/website/WebsiteManagement", () => ({
  WebsiteManagement: () => <div data-testid="screen">website</div>,
}));
vi.mock("@/pages/NotFound", () => ({ default: () => <div>not found</div> }));

import FulfillmentModule from "@/pages/fulfillment/FulfillmentModule";

function open(slug: string) {
  return render(
    <MemoryRouter initialEntries={[`/fulfillment/${slug}`]}>
      <Routes>
        <Route path="/fulfillment/:moduleSlug" element={<FulfillmentModule />} />
      </Routes>
    </MemoryRouter>,
  );
}

const GATED = /Access to the outside accounts it needs and the scope of the client's contract have not been confirmed yet/;
const PLACEHOLDER = /Its working screens have not been built yet/;

describe("FulfillmentModule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.isAdmin = false;
    state.modules = { mapping: null, isLoading: true };
    state.list = { list: null, isLoading: false };
    state.listCalls = [];
  });

  it.each([
    ["buyer-questions", "buyer-questions", "aeo"],
    ["seo", "seo", "seo"],
    ["authority", "authority", "authority"],
    ["website", "website", "website"],
  ])("shows the working screen for %s with the Work panel below it", (slug, screenName, moduleKey) => {
    open(slug);
    expect(screen.getByTestId("screen")).toHaveTextContent(screenName);
    expect(screen.getByTestId("work-panel")).toHaveTextContent(moduleKey);
    expect(screen.queryByText(PLACEHOLDER)).not.toBeInTheDocument();
    expect(screen.queryByText(GATED)).not.toBeInTheDocument();
    const order = screen.getByTestId("screen").compareDocumentPosition(screen.getByTestId("work-panel"));
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["local-seo", "local_seo"],
    ["google-ads", "google_ads"],
  ])("says plainly why %s has no screens yet, and keeps the Work panel", (slug, moduleKey) => {
    open(slug);
    expect(screen.getByText(GATED)).toBeInTheDocument();
    expect(screen.queryByText(PLACEHOLDER)).not.toBeInTheDocument();
    expect(screen.queryByTestId("screen")).not.toBeInTheDocument();
    expect(screen.getByTestId("work-panel")).toHaveTextContent(moduleKey);
  });

  it("keeps the earlier placeholder for AI Visibility", () => {
    open("ai-visibility");
    expect(screen.getByText(PLACEHOLDER)).toBeInTheDocument();
    expect(screen.queryByText(GATED)).not.toBeInTheDocument();
    expect(screen.getByTestId("work-panel")).toHaveTextContent("ai_visibility");
  });

  it("shows not found for a module that does not exist", () => {
    open("nope");
    expect(screen.getByText("not found")).toBeInTheDocument();
  });

  describe("ClickUp link", () => {
    const VERIFIED = { workspace_id: "9011000000", folder_id: "90110000001", mapping_state: "verified" };

    it("opens this client's list for this module in a new tab", () => {
      state.modules = { mapping: VERIFIED, isLoading: false };
      state.list = { list: { list_id: "901100000002", list_name: "SEO" }, isLoading: false };
      open("seo");
      const link = screen.getByRole("link", { name: /^Open Demo Construction Co SEO Workbook list in ClickUp/ });
      expect(link).toHaveAttribute("href", "https://app.clickup.com/9011000000/v/l/li/901100000002");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).toHaveTextContent("Open list in ClickUp");
      expect(state.listCalls.at(-1)).toEqual(["c1", "seo"]);
    });

    it("opens the client's folder when the module has no list", () => {
      state.modules = { mapping: VERIFIED, isLoading: false };
      open("website");
      const link = screen.getByRole("link", { name: /^Open Demo Construction Co folder in ClickUp/ });
      expect(link).toHaveAttribute("href", "https://app.clickup.com/9011000000/v/f/90110000001");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    });

    it("shows a disabled button and no link when nothing is mapped", () => {
      state.modules = { mapping: null, isLoading: false };
      open("seo");
      expect(screen.queryByRole("link", { name: /ClickUp/ })).not.toBeInTheDocument();
      const button = screen.getByRole("button", { name: "No ClickUp board is mapped for this client yet" });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription("Ask an admin to set it.");
    });

    it("never links from a mapping that is not verified, and tells an admin where to fix it", () => {
      state.isAdmin = true;
      state.modules = { mapping: { ...VERIFIED, mapping_state: "unverified" }, isLoading: false };
      state.list = { list: { list_id: "901100000002", list_name: "SEO" }, isLoading: false };
      open("seo");
      expect(screen.queryByRole("link", { name: /ClickUp/ })).not.toBeInTheDocument();
      const button = screen.getByRole("button", { name: "No ClickUp board is mapped for this client yet" });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(/not verified.*Verify it in Admin/);
    });

    it("tells an admin that mapping is set in Admin when there is none", () => {
      state.isAdmin = true;
      state.modules = { mapping: null, isLoading: false };
      open("seo");
      expect(screen.getByText(/Set the ClickUp mapping in Admin/)).toBeInTheDocument();
    });

    it("never builds a link from an id that is not digits only", () => {
      state.modules = { mapping: { ...VERIFIED, workspace_id: "evil.example/x" }, isLoading: false };
      state.list = { list: { list_id: "901100000002", list_name: "SEO" }, isLoading: false };
      open("seo");
      expect(screen.queryByRole("link", { name: /ClickUp/ })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /No ClickUp board is mapped/ })).toBeDisabled();
    });

    it("shows nothing while the mapping is still loading", () => {
      open("seo");
      expect(screen.queryByRole("link", { name: /ClickUp/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /ClickUp/ })).not.toBeInTheDocument();
    });
  });
});
