import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_GRAPH } from "@/lib/fulfillment/authority";
import type { PulseData } from "@/lib/pulse/types";
import { Experts } from "./Experts";

vi.mock("@/integrations/supabase/client", () => { throw new Error("Pulse must not create a staff session"); });

const experts = [{ name: "Ann Smith", role: "Owner", features: 1 }, { name: "Bea Lucas", features: 0 }];
const data: PulseData = { questions: [], authority: [], ranks: [], experts, opportunities: [], metrics: [] };
const graph: PulseData["graph"] = {
  ...EMPTY_GRAPH,
  rootId: "org",
  nodes: [
    { id: "org", kind: "entity", subtype: "business", label: "Demo Group", state: "verified", url: null },
    { id: "ann", kind: "entity", subtype: "expert", label: "Ann Smith", state: "verified", url: null },
    { id: "bea", kind: "entity", subtype: "expert", label: "Bea Lucas", state: "verified", url: null },
    { id: "profile", kind: "profile", subtype: null, label: "Directory", state: "verified", url: "https://example.org/ann" },
    { id: "quote", kind: "media_feature", subtype: "expert_quote", label: "Daily Times", state: "ai_verified", url: "https://example.org/news" },
    { id: "license", kind: "credential", subtype: null, label: "New license", state: "unverified", url: null },
    { id: "guild", kind: "membership", subtype: null, label: "Professional Guild", state: "verified", url: "https://example.org/guild?token=secret" },
  ],
  edges: [
    { source: "ann", target: "profile", relation: "has_profile", state: "verified" },
    { source: "ann", target: "quote", relation: "featured_in", state: "ai_verified" },
    { source: "ann", target: "license", relation: "holds", state: "verified" },
    { source: "bea", target: "guild", relation: "member_of", state: "verified" },
    { source: "bea", target: "quote", relation: "shared_source", state: "verified" },
    { source: "bea", target: "profile", relation: "has_profile", state: "unverified" },
  ],
};

describe("Pulse expert profiles", () => {
  it("switches people without mixing their records, unverified items or shared sources", async () => {
    const user = userEvent.setup();
    render(<Experts data={{ ...data, graph }} />);
    expect(screen.getByRole("heading", { name: "Ann Smith" })).toBeVisible();
    expect(screen.getByText("Demo Group")).toBeVisible();
    expect(screen.getByRole("link", { name: /Directory/ })).toHaveAttribute("href", "https://example.org/ann");
    expect(screen.getByRole("link", { name: /Daily Times, Quote/ })).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(screen.queryByText("New license")).toBeNull();
    expect(screen.queryByText("Professional Guild")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Bea Lucas" }));
    expect(screen.getByRole("button", { name: "Bea Lucas", pressed: true })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Bea Lucas" })).toBeVisible();
    expect(screen.getByText("Professional Guild")).toBeVisible();
    expect(screen.queryByText("Directory")).toBeNull();
    expect(screen.queryByText("Daily Times")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("hides the referrer and independently falls back to initials when a portrait fails", async () => {
    const user = userEvent.setup();
    render(<Experts data={data} portraits={{ "Ann Smith": "https://example.org/ann.jpg", "Bea Lucas": "https://example.org/bea.jpg" }} />);
    const photo = screen.getByRole("img", { name: "Photo of Ann Smith" });
    expect(photo).toHaveAttribute("referrerpolicy", "no-referrer");
    fireEvent.error(photo);
    expect(screen.getByText("AS")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Bea Lucas" }));
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://example.org/bea.jpg");
  });

  it("never uses ambiguous records or a signed portrait and keeps single profiles read only", () => {
    const duplicate = { ...graph.nodes[1], id: "other" };
    render(<Experts data={{ ...data, experts: [experts[0]], graph: { ...graph, nodes: [...graph.nodes, duplicate] } }}
      portraits={{ "Ann Smith": "https://example.org/photo?token=secret" }} />);
    expect(screen.getByText("1 media feature")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("keeps client opportunities visible when a report has no profiles", () => {
    render(<Experts data={{ ...data, experts: [], opportunities: [
      { title: "Design trends", outlet: "Example", deadline: "2026-10-01" },
      { title: "First visit", deadline: "unknown" },
    ] }} />);
    expect(screen.getByText("Example · Due Oct 1, 2026")).toBeVisible();
    expect(screen.getByText("First visit")).toBeVisible();
    expect(screen.queryByText(/invalid|unknown|no expert profiles/i)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lets clients search larger opportunity lists by outlet", () => {
    const opportunities = Array.from({ length: 14 }, (_, i) => ({ title: "Item " + i, outlet: "Outlet " + i }));
    render(<Experts data={{ ...data, opportunities }} />);
    expect(screen.queryByText("Item 13")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search opportunities"), { target: { value: "Outlet 13" } });
    expect(screen.getByText("Item 13")).toBeVisible();
    expect(screen.queryByText("Item 1")).toBeNull();
  });

  it("uses a native picker for larger teams, including older reports without a map", async () => {
    const user = userEvent.setup();
    render(<Experts data={{ ...data, experts: [...experts, { name: "Cal Lee", features: 2 }] }} />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Choose an expert" }), "Cal Lee");
    expect(screen.getByRole("heading", { name: "Cal Lee" })).toBeVisible();
    expect(screen.getByText("2 media features")).toBeVisible();
  });
});
