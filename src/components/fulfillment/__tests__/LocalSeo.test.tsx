import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ApiState, Row } from "./localAdsTestKit";

const api = vi.hoisted(() => ({
  tables: {},
  handlers: {},
  calls: [],
  toastSuccess: vi.fn(),
  toastWarning: vi.fn(),
})) as ApiState & { toastSuccess: ReturnType<typeof vi.fn>; toastWarning: ReturnType<typeof vi.fn> };

vi.mock("sonner", () => ({ toast: { success: api.toastSuccess, warning: api.toastWarning, error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", async () => (await import("./localAdsTestKit")).supabaseMock(api));

import { LocalSeo } from "../local-seo/LocalSeo";
import { AREAS, CLIENT, PAGES, ok, refused, renderWithQuery } from "./localAdsTestKit";

const PROFILE: Row = {
  id: "g1",
  record_key: "zz-gbp-demo-0001",
  business_name: "Demo Construction Co (synthetic)",
  address_line1: "1 Example St",
  address_line2: null,
  city: "Concord",
  region: "NH",
  postal_code: "03301",
  country: "US",
  phone: "603-555-0100",
  website_url: "https://demo-construction.invalid/",
  gbp_primary_category: "General contractor",
  gbp_additional_categories: ["Roofing contractor", "Kitchen remodeler"],
  hours_observed: { mon: "07:00-17:00", fri: "07:00-16:00", sat: "closed" },
  google_place_id: "zz-place-demo-0001",
  profile_url: "https://maps.invalid/place/zz-place-demo-0001",
  gbp_management_status: "needs_access",
  data_source: "synthetic",
  source_url: null,
  first_discovered_on: "2026-11-01",
  last_verified_at: "2026-12-01T10:00:00Z",
  verification_status: "self_reported",
  service_area_ids: ["ar1", "ar2"],
  page_ids: ["pg1", "pg-unknown"],
};

const post = (id: string, state: string, content: string, over: Row = {}): Row => ({
  id,
  gbp_profile_id: "g1",
  record_key: `zz-gbp-post-${id}`,
  post_type: "update",
  gbp_post_content: content,
  cta_type: "learn_more",
  cta_url: "https://demo-construction.invalid/kitchen-remodeling",
  landing_page_id: "pg2",
  state,
  decision_note: null,
  published_url: null,
  published_date: null,
  evidence_notes: null,
  updated_at: "2026-12-05T10:00:00Z",
  ...over,
});

const POSTS = [
  post("po1", "draft", "Winter roof checks are open."),
  post("po2", "ready_for_review", "Kitchen remodel slots for January."),
  post("po3", "approved", "Free estimate week."),
  post("po4", "published", "We finished a Concord kitchen.", { published_url: "https://posts.invalid/1", published_date: "2026-11-20" }),
  post("po5", "rejected", "Cheapest in town!", { decision_note: "We cannot claim cheapest." }),
];

// The street map needs a real browser; here only what it is given is checked.
vi.mock("../local-seo/RankMap", () => ({
  default: ({ markers, name }: { markers: { lat: number; lng: number; text: string }[]; name: string }) => (
    <div role="region" aria-label={`Map: ${name}`}>{markers.map((m) => `${m.text}@${m.lat},${m.lng}`).join(" ")}</div>
  ),
}));

const RUN: Row = {
  id: "r1",
  keyword: "kitchen remodeling concord nh",
  snapshot_date: "2026-12-01",
  grid_rows: 2,
  grid_cols: 2,
  grid_spacing_m: 1500,
  points_recorded: 3,
  points_found: 2,
  average_position: "8.0",
  best_position: 2,
  verification_status: "provider_reported",
};

const RUN_2: Row = { ...RUN, id: "r2", keyword: "roof repair concord nh", snapshot_date: "2026-11-01", points_found: 0, average_position: null, best_position: null };

const POINTS = [
  { row_index: 0, col_index: 0, lat: 43.2, lng: -71.5, maps_position: 2 },
  { row_index: 0, col_index: 1, lat: 43.2, lng: -71.4, maps_position: 14 },
  { row_index: 1, col_index: 0, lat: 43.1, lng: -71.5, maps_position: null },
];

const METRICS = [
  {
    id: "m1",
    gbp_profile_id: "g1",
    reporting_month: "2026-11-01",
    gbp_calls: 42,
    gbp_direction_requests: 17,
    gbp_website_clicks: 133,
    gbp_profile_views: 2150,
    gbp_searches: null,
    review_count: 58,
    average_rating: "4.7",
  },
];

function seed(over: Partial<Record<"profiles" | "posts" | "rank_runs" | "metrics" | "grid_monitors" | "competitors", Row[]>> = {}) {
  const data = { profiles: [PROFILE], posts: POSTS, rank_runs: [RUN, RUN_2], metrics: METRICS, grid_monitors: [], competitors: [], ...over };
  api.tables = { website_pages: PAGES, service_areas: AREAS };
  api.handlers = {
    get_local_seo: (input) => {
      const section = input.section as keyof typeof data;
      if (section === "rank_runs" && input.include_points) {
        return ok({ section, rank_runs: [{ ...RUN, id: input.run_id, points: input.run_id === "r1" ? POINTS : [] }], next_cursor: null });
      }
      return ok({ section, [section]: data[section], next_cursor: null });
    },
  };
}

const callsTo = (operation: string) => api.calls.filter((c) => c.operation === operation).map((c) => c.input);

async function open() {
  renderWithQuery(<LocalSeo clientId={CLIENT} />);
  await screen.findByRole("tab", { name: "Profiles" });
}

function openTab(name: string) {
  const tab = screen.getByRole("tab", { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

const postCard = (text: string) => screen.getByText(text).closest("li") as HTMLElement;

describe("Local SEO screen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.calls.length = 0;
    seed();
  });

  it("says plainly that nothing here changes the live profile", async () => {
    await open();
    expect(screen.getByText(/Nothing here changes the live Google Business Profile/)).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Profiles", "Rankings", "Posts", "Monthly figures"]);
  });

  it("reads every section through get_local_seo for this client", async () => {
    await open();
    const sections = callsTo("get_local_seo").map((i) => i.section);
    expect(new Set(sections)).toEqual(new Set(["profiles", "posts", "rank_runs", "metrics"]));
    expect(callsTo("get_local_seo").every((i) => i.client_id === CLIENT)).toBe(true);
  });

  it("lists Business Profile records and shows the details with named links", async () => {
    await open();
    const table = screen.getByRole("table", { name: /Business Profiles/ });
    const row = within(table).getByRole("row", { name: /Demo Construction Co \(synthetic\)/ });
    expect(row).toHaveTextContent("Concord, NH");
    expect(row).toHaveTextContent("603-555-0100");
    expect(row).toHaveTextContent("General contractor");
    expect(row).toHaveTextContent("Access needed");
    expect(row).toHaveTextContent("Reported by the client");

    fireEvent.click(within(row).getByRole("button", { name: /Demo Construction Co/ }));
    const detail = screen.getByRole("complementary", { name: "Business Profile details" });
    expect(detail).toHaveTextContent("1 Example St");
    expect(detail).toHaveTextContent("Roofing contractor, Kitchen remodeler");
    expect(detail).toHaveTextContent("Monday");
    expect(detail).toHaveTextContent("07:00-17:00");
    expect(detail).toHaveTextContent("closed");
    await waitFor(() => expect(detail).toHaveTextContent("Concord, Manchester"));
    expect(within(detail).getByRole("link", { name: /Home/ })).toHaveAttribute("href", "https://demo-construction.invalid/");
    // A linked page whose name is not known is still counted, never dropped.
    expect(detail).toHaveTextContent("1 page linked (name not available)");
  });

  it("adds a Business Profile record through upsert_gbp_profile", async () => {
    api.handlers.upsert_gbp_profile = () => ok({ profile: { id: "g2" }, created: true });
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add a Business Profile record" }));
    const form = screen.getByRole("form", { name: "Add a Business Profile record" });

    fireEvent.click(within(form).getByRole("button", { name: "Add record" }));
    expect(await within(form).findByText("Enter the business name.")).toBeInTheDocument();
    expect(callsTo("upsert_gbp_profile")).toHaveLength(0);

    fireEvent.change(within(form).getByLabelText("Business name"), { target: { value: "Second Location" } });
    fireEvent.change(within(form).getByLabelText("Monday"), { target: { value: "08:00-16:00" } });
    fireEvent.click(await within(form).findByLabelText("Concord, NH"));
    fireEvent.click(within(form).getByRole("button", { name: "Add record" }));

    await waitFor(() => expect(callsTo("upsert_gbp_profile")).toHaveLength(1));
    const input = callsTo("upsert_gbp_profile")[0];
    expect(input).toMatchObject({
      client_id: CLIENT,
      business_name: "Second Location",
      hours_observed: { mon: "08:00-16:00" },
      service_area_ids: ["ar1"],
      page_ids: [],
    });
    expect(input.record_key).toMatch(/^gbp-profile:[A-Za-z0-9-]{8,}$/);
    expect(input).not.toHaveProperty("phone");
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Business Profile record added."));
    expect(screen.queryByRole("form", { name: "Add a Business Profile record" })).not.toBeInTheDocument();
  });

  it("shows the server's message when a profile cannot be saved", async () => {
    api.handlers.upsert_gbp_profile = () => refused("CONFLICT", "Another profile of this client already holds this place id.");
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add a Business Profile record" }));
    const form = screen.getByRole("form", { name: "Add a Business Profile record" });
    fireEvent.change(within(form).getByLabelText("Business name"), { target: { value: "Second Location" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add record" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("Another profile of this client already holds this place id.");
    expect(api.toastSuccess).not.toHaveBeenCalled();
  });

  it("shows rank runs and a labelled grid that does not rely on colour", async () => {
    await open();
    openTab("Rankings");
    const runs = screen.getByRole("table", { name: /Local rank grid runs/ });
    const first = within(runs).getByRole("row", { name: /kitchen remodeling concord nh/ });
    expect(first).toHaveTextContent("Dec 1, 2026");
    expect(first).toHaveTextContent("2 × 2");
    expect(first).toHaveTextContent("8.0");
    expect(first).toHaveTextContent("2 of 3 (67%)");
    expect(within(runs).getByRole("row", { name: /roof repair concord nh/ })).toHaveTextContent("Not found");

    const grid = await screen.findByRole("table", { name: /Rank grid for "kitchen remodeling concord nh"/ });
    expect(callsTo("get_local_seo").some((i) => i.run_id === "r1" && i.include_points === true)).toBe(true);
    const cells = within(grid).getAllByRole("cell");
    expect(cells).toHaveLength(4);
    expect(cells[0]).toHaveTextContent("Row 1, column 1: position 2");
    expect(cells[1]).toHaveTextContent("Row 1, column 2: position 14");
    expect(cells[2]).toHaveTextContent("Row 2, column 1: not found");
    expect(cells[3]).toHaveTextContent("Row 2, column 2: not measured");
    // The visible text differs per band: the number, a cross for not found, nothing for not measured.
    expect(within(grid).getByTitle("Row 1, column 1: position 2")).toHaveAttribute("data-band", "top3");
    expect(within(grid).getByTitle("Row 2, column 1: not found")).toHaveTextContent("✕");
    expect(within(grid).getByTitle("Row 2, column 1: not found")).toHaveAttribute("data-band", "not_found");
    expect(within(grid).getByTitle("Row 2, column 2: not measured")).toHaveAttribute("data-band", "not_measured");

    // Only measured points are on the map, each at its own place.
    expect(await screen.findByRole("region", { name: /Map: Rank grid for "kitchen remodeling/ })).toHaveTextContent("2@43.2,-71.5 14@43.2,-71.4 ✕@43.1,-71.5");

    const legend = screen.getByRole("list", { name: "Legend" });
    expect(legend).toHaveTextContent("Positions 1 to 3 (1)");
    expect(legend).toHaveTextContent("Positions 11 to 20 (1)");
    expect(legend).toHaveTextContent("Not found (1)");
    expect(legend).toHaveTextContent("Not measured (1)");

    fireEvent.click(within(runs).getByRole("button", { name: "roof repair concord nh" }));
    await waitFor(() => expect(callsTo("get_local_seo").some((i) => i.run_id === "r2")).toBe(true));
    expect(within(runs).getByRole("button", { name: "roof repair concord nh" })).toHaveAttribute("aria-pressed", "true");
  });

  it("filters runs by exact location and keyword, clearing the selected map when no runs match", async () => {
    seed({
      profiles: [PROFILE, { ...PROFILE, id: "g2", city: "Dover", google_place_id: "other" }],
      rank_runs: [
        { ...RUN, keyword: "roofing", gbp_profile_id: "g1", data_source: "dataforseo_maps_top_10" },
        { ...RUN_2, keyword: "Roofing", gbp_profile_id: "g2", data_source: "dataforseo_maps_top_20" },
        { ...RUN_2, keyword: "painting", id: "r3", gbp_profile_id: "g2", data_source: "dataforseo_maps_top_100" },
        { ...RUN_2, keyword: "painting", id: "r4", gbp_profile_id: null, points_recorded: 1 },
      ],
    });
    await open();
    openTab("Rankings");
    const getRuns = () => screen.getByRole("table", { name: /Local rank grid runs/ });
    const location = screen.getByRole("combobox", { name: "Location" });
    const term = screen.getByRole("combobox", { name: "Grid keyword" });
    expect(within(term).getAllByRole("option")).toHaveLength(3);
    expect(within(location).getByRole("option", { name: /Concord, NH/ })).toHaveValue("profile:g1");
    expect(within(location).getByRole("option", { name: /Dover, NH/ })).toHaveValue("profile:g2");
    expect(await screen.findByText(/up to 10 Maps results/)).toBeInTheDocument();
    expect(screen.getByText(/Google Search shows its local pack separately/)).toHaveTextContent("1 of 3");
    fireEvent.click(within(getRuns()).getByRole("button", { name: "Roofing" }));
    expect(await screen.findByText(/up to 20 Maps results/)).toBeInTheDocument();
    fireEvent.change(location, { target: { value: "profile:g1" } });
    expect(await screen.findByText(/up to 10 Maps results/)).toBeInTheDocument();
    expect(within(getRuns()).getAllByRole("rowheader")).toHaveLength(1);
    fireEvent.change(term, { target: { value: "painting" } });
    expect(screen.getByText("No recorded grids match these filters.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: /Rank grid for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^Map:/ })).not.toBeInTheDocument();
    fireEvent.change(location, { target: { value: "profile:g2" } });
    expect(await screen.findByText(/up to 100 Maps results/)).toBeInTheDocument();
    expect(within(getRuns()).getAllByRole("rowheader")).toHaveLength(1);
    fireEvent.change(location, { target: { value: "unlinked" } });
    expect(await screen.findByText(/Only one point was measured/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(within(getRuns()).getAllByRole("rowheader")).toHaveLength(4);
    expect(within(getRuns()).getByRole("button", {name: "roofing"})).toHaveAttribute("aria-pressed", "true");
    expect(callsTo("collect_local_rank_run")).toHaveLength(0);
  });

  it("keeps identically named profiles separate and groups the office's grid with its matching Place ID", async () => {
    seed({
      profiles: [PROFILE, { ...PROFILE, id: "g2", google_place_id: "zz-place-demo-0002" }],
      rank_runs: [
        { ...RUN, gbp_profile_id: "g1" },
        { ...RUN_2, gbp_profile_id: "g2" },
        { ...RUN_2, id: "r3", gbp_profile_id: null, grid_key: "dfs:5x5@43.12345,-71.12345/1600:1234abcd" },
      ],
    });
    api.tables.client_locations = [
      { id: "1234abcd-1", client_id: CLIENT, label: "North office", city: "Concord", google_place_id: "zz-place-demo-0001" },
    ];
    await open();
    openTab("Rankings");
    const location = screen.getByRole("combobox", { name: "Location" });
    await waitFor(() => expect(within(location).getAllByRole("option")).toHaveLength(3));
    expect(within(location).getByRole("option", { name: /Listing 1/ })).toHaveValue("profile:g1");
    expect(within(location).getByRole("option", { name: /Listing 2/ })).toHaveValue("profile:g2");
    fireEvent.change(location, { target: { value: "profile:g1" } });
    expect(within(screen.getByRole("table", {name: /Local rank grid runs/})).getAllByRole("rowheader")).toHaveLength(2);
  });

  async function openMeasureForm() {
    await open();
    openTab("Rankings");
    const start = screen.getByRole("button", { name: "Measure a rank grid" });
    await waitFor(() => expect(start).toBeEnabled());
    fireEvent.click(start);
    return screen.getByRole("form", { name: "Measure a rank grid" });
  }

  it("measures a grid, states the price first and opens the new run", async () => {
    api.handlers.collect_local_rank_run = () =>
      ok({ run: { ...RUN, id: "r2" }, created: true, points_not_measured: 0, provider_message: null, cost_usd: 0.1 });
    const form = await openMeasureForm();

    fireEvent.click(within(form).getByRole("button", { name: "Measure (about $0.05)" }));
    expect(await within(form).findByText("Enter the keyword to search for.")).toBeInTheDocument();
    expect(callsTo("collect_local_rank_run")).toHaveLength(0);

    fireEvent.change(within(form).getByLabelText("Keyword"), { target: { value: " roof repair " } });
    fireEvent.change(within(form).getByLabelText("Grid size"), { target: { value: "7" } });
    fireEvent.change(within(form).getByLabelText("Grid centre (optional)"), { target: { value: "43.2, -71.5" } });
    fireEvent.click(within(form).getByRole("button", { name: "Measure (about $0.10)" }));

    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Rank grid measured. Cost $0.100."));
    expect(callsTo("collect_local_rank_run")).toEqual([
      { client_id: CLIENT, gbp_profile_id: "g1", keyword: "roof repair", grid_size: 7, grid_spacing_m: 1600, repeat: "monthly", center_lat: 43.2, center_lng: -71.5 },
    ]);
    expect(screen.queryByRole("form", { name: "Measure a rank grid" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "roof repair concord nh" })).toHaveAttribute("aria-pressed", "true");
  });

  it("measures just once when asked, and says so when a grid could not be set to repeat", async () => {
    api.handlers.collect_local_rank_run = () =>
      ok({ run: RUN, created: true, points_not_measured: 0, provider_message: null, cost_usd: 0.05, repeat_failed: true });
    const form = await openMeasureForm();
    fireEvent.change(within(form).getByLabelText("Keyword"), { target: { value: "roof repair" } });
    fireEvent.change(within(form).getByLabelText("Measure again"), { target: { value: "none" } });
    fireEvent.click(within(form).getByRole("button", { name: "Measure (about $0.05)" }));
    await waitFor(() => expect(callsTo("collect_local_rank_run")[0]).toMatchObject({ repeat: "none" }));
    await waitFor(() => expect(api.toastWarning).toHaveBeenCalledWith(expect.stringContaining("not set to repeat")));
  });

  it("shows which grids repeat, what they cost, and stops one", async () => {
    const monitor = { gbp_profile_id: "g1", client_location_id: null, grid_key: "k", grid_size: 5, schedule: "monthly", status: "active", next_run_at: "2027-01-16T10:00:00Z", last_error: null };
    seed({
      grid_monitors: [
        { ...monitor, id: "m1", keyword: "kitchen remodeling" },
        { ...monitor, id: "m2", keyword: "roof repair", last_error: "The DataForSEO balance is too low." },
        { ...monitor, id: "m3", keyword: "siding", status: "paused" },
      ],
    });
    api.handlers.set_grid_monitor = () => ok({ monitor: { id: "m1" } });
    await open();
    openTab("Rankings");
    expect(await screen.findByText(/2 grids repeat automatically, about \$0\.10 a month\./)).toBeInTheDocument();
    expect(screen.getByText(/1 could not be measured last time/)).toBeInTheDocument();
    expect(screen.getByText("The DataForSEO balance is too low.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Repeat again: siding", hidden: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop repeating: kitchen remodeling", hidden: true }));
    await waitFor(() => expect(callsTo("set_grid_monitor")).toEqual([{ client_id: CLIENT, monitor_id: "m1", action: "pause" }]));
  });

  it("lists who else ranks and puts a competitor on the map", async () => {
    const base = { rating: "4.6", review_count: 120 };
    seed({
      rank_runs: [{ ...RUN, collector: "dataforseo-maps-grid" }],
      competitors: [
        { ...base, place_id: "x", title: "Rival Remodeling", is_target: false, points_found: 3, top3: 2, average_position: 2.3, ranks: { "0:0": 1, "0:1": 1, "1:0": 5 } },
        { ...base, place_id: "us", title: "Demo Construction", is_target: true, points_found: 2, top3: 1, average_position: 8, ranks: { "0:0": 2, "0:1": 14 } },
      ],
    });
    await open();
    openTab("Rankings");
    const rival = await screen.findByRole("button", { name: "Rival Remodeling" });
    expect(rival.closest("tr")).toHaveTextContent("2 of 3");
    expect(rival.closest("tr")).toHaveTextContent("120 (4.6)");
    fireEvent.click(rival);
    expect(await screen.findByRole("region", { name: /^Map: .*: Rival Remodeling$/ })).toHaveTextContent("1@43.2,-71.5 1@43.2,-71.4 5@43.1,-71.5");
    fireEvent.click(screen.getByRole("button", { name: "Back to the client" }));
    expect(await screen.findByRole("region", { name: /^Map: / })).toHaveTextContent("2@43.2,-71.5");
  });

  it("looks for a client account location by its Place ID, without a Business Profile record", async () => {
    seed({ profiles: [], rank_runs: [] });
    api.tables.client_locations = [
      { id: "l1", client_id: CLIENT, label: "Main location", business_name: "Demo Co", city: "Concord", google_place_id: "ChIJdemo000001" },
      { id: "l2", client_id: CLIENT, label: "Dover", business_name: null, city: "Dover", google_place_id: null },
    ];
    api.handlers.collect_local_rank_run = () =>
      ok({ run: RUN, created: true, points_not_measured: 0, provider_message: null, cost_usd: 0.055 });
    const form = await openMeasureForm();
    // Only the location with a Place ID is offered, so it is already chosen.
    expect(within(form).getByLabelText("Business")).toHaveDisplayValue("Demo Co, Main location, Concord");
    fireEvent.change(within(form).getByLabelText("Keyword"), { target: { value: "roof repair" } });
    fireEvent.click(within(form).getByRole("button", { name: /^Measure/ }));
    await waitFor(() => expect(callsTo("collect_local_rank_run")).toHaveLength(1));
    expect(callsTo("collect_local_rank_run")[0]).toMatchObject({ client_location_id: "l1", grid_size: 5 });
    expect(callsTo("collect_local_rank_run")[0]).not.toHaveProperty("gbp_profile_id");
  });

  it("warns when some points could not be measured", async () => {
    api.handlers.collect_local_rank_run = () =>
      ok({ run: RUN, created: true, points_not_measured: 4, provider_message: "DataForSEO did not answer.", cost_usd: 0.042 });
    const form = await openMeasureForm();
    fireEvent.change(within(form).getByLabelText("Keyword"), { target: { value: "roof repair" } });
    fireEvent.click(within(form).getByRole("button", { name: /^Measure/ }));
    await waitFor(() => expect(api.toastWarning).toHaveBeenCalledWith(expect.stringMatching(/^4 points could not be measured/)));
    expect(api.toastSuccess).not.toHaveBeenCalled();
  });

  it("keeps the form open with the server's reason when a grid is refused", async () => {
    api.handlers.collect_local_rank_run = () => refused("CONFLICT", "This keyword and grid were already measured today.");
    const form = await openMeasureForm();
    fireEvent.change(within(form).getByLabelText("Keyword"), { target: { value: "roof repair" } });
    fireEvent.click(within(form).getByRole("button", { name: /^Measure/ }));
    expect(await within(form).findByText(/already measured today/)).toBeInTheDocument();
  });

  it("shows posts in every state and filters them", async () => {
    await open();
    openTab("Posts");
    const list = screen.getByRole("list", { name: "Posts" });
    expect(list.children).toHaveLength(5);
    expect(postCard("We finished a Concord kitchen.")).toHaveTextContent("A person published this post on Google and recorded it here.");
    expect(postCard("Cheapest in town!")).toHaveTextContent("We cannot claim cheapest.");
    // A published post offers no further moves and cannot be edited.
    expect(within(postCard("We finished a Concord kitchen.")).queryByRole("button")).not.toBeInTheDocument();
    expect(within(postCard("Free estimate week.")).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "rejected" } });
    expect(screen.getByRole("list", { name: "Posts" }).children).toHaveLength(1);
    expect(screen.getByText("Cheapest in town!")).toBeInTheDocument();
  });

  it("sends a draft for review", async () => {
    api.handlers.set_gbp_post_state = (input) => ok({ post: { id: input.post_id, state: input.state }, changed: true });
    await open();
    openTab("Posts");
    fireEvent.click(within(postCard("Winter roof checks are open.")).getByRole("button", { name: "Send for review" }));
    await waitFor(() => expect(callsTo("set_gbp_post_state")).toEqual([{ client_id: CLIENT, post_id: "po1", state: "ready_for_review" }]));
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Post sent for review."));
    // The records are read again after the change.
    await waitFor(() => expect(callsTo("get_local_seo").filter((i) => i.section === "posts").length).toBeGreaterThan(1));
  });

  it("approves a post with a note and says nothing is published", async () => {
    api.handlers.set_gbp_post_state = (input) => ok({ post: { id: input.post_id, state: input.state }, changed: true });
    await open();
    openTab("Posts");
    const card = postCard("Kitchen remodel slots for January.");
    fireEvent.click(within(card).getByRole("button", { name: "Approve" }));
    expect(card).toHaveTextContent("It does not publish anything");
    expect(callsTo("set_gbp_post_state")).toHaveLength(0);
    fireEvent.change(within(card).getByLabelText("Note (optional)"), { target: { value: "Good to go" } });
    fireEvent.click(within(card).getByRole("button", { name: "Yes, approve" }));
    await waitFor(() =>
      expect(callsTo("set_gbp_post_state")).toEqual([{ client_id: CLIENT, post_id: "po2", state: "approved", note: "Good to go" }]),
    );
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Post approved. Nothing was published."));
  });

  it("records a post as published only with the address of the live post", async () => {
    api.handlers.set_gbp_post_state = (input) => ok({ post: { id: input.post_id, state: input.state }, changed: true });
    await open();
    openTab("Posts");
    const card = postCard("Free estimate week.");
    fireEvent.click(within(card).getByRole("button", { name: "Record as published" }));
    const form = within(card).getByRole("form", { name: "Record that this post was published" });
    expect(form).toHaveTextContent("It only records that fact; it does not publish anything.");

    fireEvent.click(within(form).getByRole("button", { name: "Record as published" }));
    expect(await within(form).findByText("Enter the address.")).toBeInTheDocument();
    expect(callsTo("set_gbp_post_state")).toHaveLength(0);

    fireEvent.change(within(form).getByLabelText("Address of the live post"), { target: { value: "https://posts.invalid/2" } });
    fireEvent.change(within(form).getByLabelText("Date published"), { target: { value: "2026-12-02" } });
    fireEvent.click(within(form).getByRole("button", { name: "Record as published" }));
    await waitFor(() =>
      expect(callsTo("set_gbp_post_state")).toEqual([
        { client_id: CLIENT, post_id: "po3", state: "published", published_url: "https://posts.invalid/2", published_date: "2026-12-02" },
      ]),
    );
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Recorded as published. Nothing was sent to Google."));
  });

  it("shows the server's refusal when a post cannot be moved", async () => {
    api.handlers.set_gbp_post_state = () => refused("CONFLICT", "A post that is approved cannot be moved to ready_for_review.");
    await open();
    openTab("Posts");
    const card = postCard("Winter roof checks are open.");
    fireEvent.click(within(card).getByRole("button", { name: "Send for review" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent("A post that is approved cannot be moved to ready_for_review.");
    expect(api.toastSuccess).not.toHaveBeenCalled();
  });

  it("saves a new post draft through upsert_gbp_post", async () => {
    api.handlers.upsert_gbp_post = () => ok({ post: { id: "po9" }, created: true, changed: true });
    await open();
    openTab("Posts");
    fireEvent.click(screen.getByRole("button", { name: "Write a post draft" }));
    const form = screen.getByRole("form", { name: "Write a post draft" });
    fireEvent.change(within(form).getByLabelText("Post text"), { target: { value: "Spring deck builds are booking now." } });
    fireEvent.click(within(form).getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(callsTo("upsert_gbp_post")).toHaveLength(1));
    const input = callsTo("upsert_gbp_post")[0];
    expect(input).toMatchObject({
      client_id: CLIENT,
      gbp_profile_id: "g1",
      gbp_post_content: "Spring deck builds are booking now.",
      post_type: "update",
    });
    expect(input.record_key).toMatch(/^gbp-post:/);
    expect(input).not.toHaveProperty("cta_type");
    expect(input).not.toHaveProperty("landing_page_id");
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Draft saved."));
  });

  it("shows monthly figures, with a dash for a figure that was not reported", async () => {
    await open();
    openTab("Monthly figures");
    const table = screen.getByRole("table", { name: /Monthly profile figures/ });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Month",
      "Calls",
      "Directions",
      "Site clicks",
      "Views",
      "Searches",
      "Reviews",
      "Rating",
    ]);
    const row = within(table).getByRole("row", { name: /November 2026/ });
    expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["42", "17", "133", "2,150", "—", "58", "4.7"]);
    expect(screen.getByText(/means the figure was not reported for that month\. It does not mean zero\./)).toBeInTheDocument();
  });

  it("explains each empty tab and what is not connected", async () => {
    seed({ profiles: [], posts: [], rank_runs: [], metrics: [] });
    await open();
    expect(screen.getByText(/No Business Profile is recorded for this client yet.*Live collection from Google is not connected yet/)).toBeInTheDocument();
    openTab("Rankings");
    expect(screen.getByText(/No local rank grids are recorded/)).toBeInTheDocument();
    // Without a Place ID or a profile there is no business to look for.
    expect(await screen.findByText(/Add the business's Google Place ID on the client account first/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Measure a rank grid" })).toBeDisabled();
    openTab("Posts");
    expect(screen.getByText(/No posts are recorded.*live collection is not connected yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Write a post draft" })).toBeDisabled();
    openTab("Monthly figures");
    expect(screen.getByText(/No monthly figures are recorded.*Live collection from Google is not connected yet/)).toBeInTheDocument();
  });

  it("shows the server's reason when the records cannot be read", async () => {
    api.handlers.get_local_seo = () => refused("MODULE_DISABLED", "Local SEO is not active for this client.");
    renderWithQuery(<LocalSeo clientId={CLIENT} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The Local SEO records could not be loaded.");
    expect(alert).toHaveTextContent("Local SEO is not active for this client.");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("follows next_cursor until every record is read", async () => {
    const second = { ...PROFILE, id: "g2", business_name: "Demo North Office" };
    api.handlers.get_local_seo = (input) => {
      if (input.section !== "profiles") return ok({ section: input.section, [input.section as string]: [], next_cursor: null });
      return input.cursor === "200"
        ? ok({ section: "profiles", profiles: [second], next_cursor: null })
        : ok({ section: "profiles", profiles: [PROFILE], next_cursor: "200" });
    };
    await open();
    const table = screen.getByRole("table", { name: /Business Profiles/ });
    expect(within(table).getAllByRole("rowheader")).toHaveLength(2);
  });
});
