import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

// These tests cover what a viewer without edit rights sees; the edit controls have their own tests (RecordEdits.test.tsx).
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: null }) }));
vi.mock("@/hooks/useAuthorityMap", () => ({ useAuthorityMap: vi.fn() }));
vi.mock("@/hooks/useLinkedTasks", () => ({ useLinkedTasks: vi.fn() }));

import { useAuthorityMap } from "@/hooks/useAuthorityMap";
import { useLinkedTasks, type LinkedTask } from "@/hooks/useLinkedTasks";
import {
  parseAuthorityGraph,
  type AuthorityMapRaw,
  type MapsListingRow,
  type OpportunityRow,
  type ProjectRow,
} from "@/lib/fulfillment/authority";
import { BusinessAuthorityMap } from "../authority/BusinessAuthorityMap";

const provenance = {
  client_id: "c1",
  data_source: "test",
  source_url: null,
  first_discovered_on: "2026-11-01",
  last_verified_at: null,
  record_key: null,
  created_by: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

const GRAPH = parseAuthorityGraph({
  root_id: "b1",
  nodes: [
    { id: "b1", kind: "entity", subtype: "business", label: "Demo Construction Co", url: null, state: "verified" },
    { id: "e1", kind: "entity", subtype: "expert", label: "Alex Example", url: null, state: "verified" },
    { id: "pr1", kind: "profile", subtype: "social", label: "Facebook", url: "https://social.invalid/demo", state: "verified" },
    { id: "pr2", kind: "profile", subtype: "review_site", label: "Houzz", url: null, state: "unverified" },
    { id: "o1", kind: "opportunity", subtype: "membership", label: "Rejoin the builders association", url: null, state: "proposed" },
  ],
  edges: [
    { source: "b1", target: "e1", relation: "has_expert", state: "verified" },
    { source: "b1", target: "pr1", relation: "has_profile", state: "verified" },
    { source: "b1", target: "pr2", relation: "has_profile", state: "unverified" },
    { source: "e1", target: "o1", relation: "could_earn", state: "proposed" },
  ],
  totals: { backlinks: 3, referring_domains: 2, reviews: 4, average_rating: null, competitor_listings: 1 },
});

const project = (id: string, title: string, permission: string): ProjectRow =>
  ({
    ...provenance,
    id,
    project_code: `DC-${id}`,
    title,
    project_summary: null,
    project_location: "Concord, NH",
    completion_date: "2026-10-05",
    publication_permission: permission,
    case_study_page_id: null,
    verification_status: "needs_review",
  }) as ProjectRow;

const listing = (id: string, name: string, claimed: boolean | null, isClient: boolean): MapsListingRow =>
  ({
    ...provenance,
    id,
    is_client: isClient,
    client_location_id: null,
    google_place_id: null,
    listed_business_name: name,
    listed_address: null,
    listed_phone: null,
    maps_category: "Roofing contractor",
    maps_claimed: claimed,
    provider_result_id: null,
    verification_status: "provider_reported",
    record_key: `k-${id}`,
  }) as MapsListingRow;

const opportunity = (id: string, title: string, stage: string): OpportunityRow =>
  ({
    ...provenance,
    id,
    entity_id: null,
    opportunity_type: "membership",
    title,
    organization: "Builders Association",
    opportunity_target: null,
    opportunity_rationale: "Member directory links to members.",
    opportunity_stage: stage,
    opportunity_deadline: null,
    provider_result_id: null,
    verification_status: "needs_review",
    record_key: `k-${id}`,
  }) as OpportunityRow;

const DATA: AuthorityMapRaw = {
  graph: GRAPH,
  entities: [],
  profiles: [],
  memberships: [],
  credentials: [],
  citations: [],
  mapsListings: [listing("ml1", "Demo Construction Co", true, true), listing("ml2", "Granite Peak Roofing", null, false)],
  mediaFeatures: [],
  projects: [project("p1", "Full roof replacement", "granted"), project("p2", "Kitchen remodel with island", "unknown")],
  reviews: [],
  backlinks: [],
  baselines: [],
  opportunities: [opportunity("o1", "Rejoin the builders association", "proposed"), opportunity("o2", "Supplier partner page link", "won")],
};

const TASK: LinkedTask = {
  id: "t1",
  title: "Send the membership form",
  work_state: "awaiting_approval",
  source_type: "authority_opportunity",
  source_id: "o1",
  created_at: "2026-12-09T10:00:00Z",
};

function setup(state: Partial<ReturnType<typeof useAuthorityMap>>) {
  vi.mocked(useAuthorityMap).mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    ...state,
  } as unknown as ReturnType<typeof useAuthorityMap>);
  vi.mocked(useLinkedTasks).mockReturnValue({
    tasksFor: (type, id) => (type === TASK.source_type && id === TASK.source_id ? [TASK] : []),
    isLoading: false,
    isError: false,
  });
  return render(<BusinessAuthorityMap clientId="c1" />);
}

function openTab(name: string | RegExp) {
  const tab = screen.getByRole("tab", { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

const mapButtons = () => within(screen.getByTestId("authority-map")).getAllByRole("button");

describe("BusinessAuthorityMap", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a loading state", () => {
    setup({ isLoading: true });
    expect(screen.getByText("Loading the authority map")).toBeInTheDocument();
  });

  it("shows an error state without inventing data", () => {
    setup({ isError: true });
    expect(screen.getByRole("alert")).toHaveTextContent("The authority map could not be loaded.");
  });

  it("shows an empty state, not an error, when nothing is recorded", () => {
    setup({
      data: { ...DATA, graph: parseAuthorityGraph(null), mapsListings: [], projects: [], opportunities: [] },
    });
    expect(screen.getByText("No authority records for this client yet.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the totals, with a dash for a rating that does not exist", () => {
    setup({ data: DATA });
    expect(screen.getByTestId("authority-total-backlinks")).toHaveTextContent("3");
    expect(screen.getByTestId("authority-total-referring-domains")).toHaveTextContent("2");
    expect(screen.getByTestId("authority-total-reviews")).toHaveTextContent("4");
    expect(screen.getByTestId("authority-total-average-rating")).toHaveTextContent("–");
    expect(screen.getByTestId("authority-total-competitor-listings")).toHaveTextContent("1");
  });

  it("names the map and tells verified, not verified and proposed apart in words", () => {
    setup({ data: DATA });
    const map = screen.getByRole("group", { name: /Relationship map: 5 records and 4 links/ });
    expect(map.tagName.toLowerCase()).toBe("svg");

    const names = mapButtons().map((b) => b.getAttribute("aria-label"));
    expect(names).toContain("Facebook. Profile. Verified. Linked to Demo Construction Co.");
    expect(names).toContain("Houzz. Profile. Needs review. Linked to Demo Construction Co.");
    expect(names).toContain("Rejoin the builders association. Opportunity. Proposed. Linked to Alex Example.");
    expect(names).toHaveLength(5);

    const key = screen.getByRole("list", { name: "Map key" });
    expect(within(key).getAllByRole("listitem")).toHaveLength(3);
    for (const label of ["Team verified", "Needs review", "Proposed"]) expect(within(key).getByText(label)).toBeInTheDocument();
  });

  it("fills an AI-checked node, shows its evidence and keeps it separate from team approval", () => {
    const nodes = GRAPH.nodes.map((n) => n.id === "pr2" ? {
      ...n, state: "ai_verified" as const, evidenceUrl: "https://example.org/source",
      reviewNote: "The directory matches the business.", reviewedAt: "2026-12-18T10:00:00Z",
    } : n);
    setup({ data: { ...DATA, graph: { ...GRAPH, nodes } } });
    const key = screen.getByRole("list", { name: "Map key" });
    expect(within(key).getByText("AI verified")).toBeInTheDocument();
    const checked = screen.getByRole("button", { name: /Houzz. Profile. AI verified/ });
    const mark = checked.querySelector("[data-mark]");
    expect(mark).not.toHaveAttribute("stroke-dasharray");
    expect(mark?.getAttribute("fill")).toEqual(screen.getByRole("button", { name: /^Facebook/ }).querySelector("[data-mark]")?.getAttribute("fill"));
    fireEvent.click(checked);
    const detail = screen.getByRole("complementary", { name: "Record details" });
    expect(detail).toHaveTextContent("The directory matches the business.");
    expect(within(detail).getByRole("link")).toHaveAttribute("href", "https://example.org/source");
  });

  it("searches and zooms without losing records", () => {
    setup({ data: DATA });
    const map = screen.getByTestId("authority-map");
    const initial = map.getAttribute("viewBox");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(map.getAttribute("viewBox")).not.toBe(initial);
    fireEvent.click(screen.getByRole("button", { name: "Fit network" }));
    expect(map.getAttribute("viewBox")).toBe(initial);
    const input = screen.getByLabelText("Search the map");
    fireEvent.change(input, { target: { value: "Houzz" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByRole("complementary", { name: "Record details" })).toHaveTextContent("Houzz");
    expect(mapButtons()).toHaveLength(5);
  });

  it("draws the three states with different line styles, not only different colours", () => {
    setup({ data: DATA });
    const dash = (label: RegExp) => {
      const node = mapButtons().find((b) => label.test(b.getAttribute("aria-label") ?? ""))!;
      const circles = node.querySelectorAll("circle");
      return circles[circles.length - 1].getAttribute("stroke-dasharray");
    };
    const verified = dash(/^Facebook/);
    const unverified = dash(/^Houzz/);
    const proposed = dash(/^Rejoin/);
    expect(verified).toBeNull();
    expect(unverified).toBeTruthy();
    expect(proposed).toBeTruthy();
    expect(unverified).not.toBe(proposed);

    const lines = Array.from(screen.getByTestId("authority-map").querySelectorAll("path[data-edge]")).map((l) =>
      l.getAttribute("stroke-dasharray"),
    );
    expect(new Set(lines).size).toBe(3);
  });

  it("lets every record be reached and opened from the keyboard", () => {
    setup({ data: DATA });
    for (const button of mapButtons()) expect(button).toHaveAttribute("tabindex", "0");

    const opportunity = mapButtons().find((b) => /^Rejoin/.test(b.getAttribute("aria-label") ?? ""))!;
    act(() => opportunity.focus());
    fireEvent.keyDown(opportunity, { key: "Enter" });

    const detail = screen.getByRole("complementary", { name: "Record details" });
    expect(within(detail).getByRole("heading", { name: "Rejoin the builders association" })).toHaveFocus();
    expect(detail).toHaveTextContent("This is a proposed opportunity. It is an idea to pursue and does not exist yet.");
    expect(detail).toHaveTextContent("Could earn, from: Alex Example");
    expect(opportunity).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(within(detail).getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("complementary", { name: "Record details" })).not.toBeInTheDocument();
    expect(opportunity).toHaveFocus();

    const profile = mapButtons().find((b) => /^Facebook/.test(b.getAttribute("aria-label") ?? ""))!;
    fireEvent.keyDown(profile, { key: " " });
    expect(screen.getByRole("complementary", { name: "Record details" })).toHaveTextContent("Facebook");
  });

  it("gives the same records as a table", () => {
    setup({ data: DATA });
    openTab("View as table");
    const table = screen.getByRole("table", { name: /Records on the map/ });
    expect(within(table).getAllByRole("rowheader").map((th) => th.textContent)).toEqual([
      "Demo Construction Co",
      "Alex Example",
      "Rejoin the builders association",
      "Facebook",
      "Houzz",
    ]);
    const proposed = within(table).getByRole("row", { name: /Rejoin the builders association/ });
    expect(proposed).toHaveTextContent("Proposed");
    expect(proposed).toHaveTextContent("Could earn");
    expect(proposed).toHaveTextContent("Alex Example");
    expect(within(table).getByRole("row", { name: /Facebook/ })).toHaveTextContent("Verified");
    expect(within(table).getByRole("row", { name: /Houzz/ })).toHaveTextContent("Needs review");
    expect(screen.getByRole("list", { name: "Map key" })).toBeInTheDocument();
  });

  it("has a tab for every kind of record", () => {
    setup({ data: DATA });
    const tabs = within(screen.getByRole("tablist", { name: "Kinds of record" })).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent?.replace(/\d+$/, ""))).toEqual([
      "Entities",
      "Profiles",
      "Memberships",
      "Credentials",
      "Citations",
      "Maps listings",
      "Media features",
      "Projects",
      "Reviews",
      "Backlinks",
      "Baselines",
      "Opportunities",
    ]);
    expect(screen.getByText("No business or expert has been recorded yet.")).toBeInTheDocument();
  });

  it("shows a listing nobody has checked as Not checked", () => {
    setup({ data: DATA });
    openTab(/^Maps listings/);
    const table = screen.getByRole("table", { name: /Maps listings/ });
    expect(within(table).getByRole("row", { name: /Granite Peak Roofing/ })).toHaveTextContent("Not checked");
    expect(within(table).getByRole("row", { name: /Granite Peak Roofing/ })).toHaveTextContent("A competitor");
    expect(within(table).getByRole("row", { name: /Demo Construction Co/ })).toHaveTextContent("Claimed");
  });

  it("reads a project with unknown permission as not cleared for publishing", () => {
    setup({ data: DATA });
    openTab(/^Projects/);
    const table = screen.getByRole("table", { name: /Projects/ });
    const unknown = within(table).getByRole("row", { name: /Kitchen remodel with island/ });
    expect(unknown).toHaveTextContent("Not cleared: permission not confirmed");
    expect(within(table).getByRole("row", { name: /Full roof replacement/ })).toHaveTextContent("Cleared to publish");

    fireEvent.click(within(unknown).getByRole("button", { name: "Kitchen remodel with island" }));
    expect(screen.getByRole("complementary", { name: "Project details" })).toHaveTextContent(
      "Do not publish this project. The customer has not given permission.",
    );
  });

  it("shows each opportunity's stage and its linked tasks, read-only", () => {
    setup({ data: DATA });
    openTab(/^Opportunities/);
    const table = screen.getByRole("table", { name: /Opportunities/ });
    const proposed = within(table).getByRole("row", { name: /Rejoin the builders association/ });
    expect(proposed).toHaveTextContent("Proposed");
    expect(proposed).toHaveTextContent("Needs review");
    expect(within(table).getByRole("row", { name: /Supplier partner page link/ })).toHaveTextContent("Won");

    fireEvent.click(within(proposed).getByRole("button", { name: "Rejoin the builders association" }));
    const detail = screen.getByRole("complementary", { name: "Opportunity details" });
    expect(detail).toHaveTextContent("This is an opportunity, not a fact. Nothing here exists until it is won.");
    const tasks = within(detail).getByRole("region", { name: "Linked tasks (1)" });
    expect(tasks).toHaveTextContent("Send the membership form");
    expect(tasks).toHaveTextContent("Needs your approval");
    expect(within(detail).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Close details"]);
  });
});
