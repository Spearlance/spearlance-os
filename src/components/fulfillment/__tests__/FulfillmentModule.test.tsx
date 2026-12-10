import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";

vi.mock("@/contexts/ClientContext", () => ({ useClient: () => ({ selectedClient: { id: "c1", name: "Demo Co" } }) }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useFulfillmentModules", () => ({ useFulfillmentModules: () => ({ mapping: null, isLoading: true }) }));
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
  beforeEach(() => vi.clearAllMocks());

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
});
