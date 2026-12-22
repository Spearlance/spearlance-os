import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPilot, type PilotState } from "@/lib/sales/instantly";
import { SalesWorkspace } from "./SalesWorkspace";

vi.mock("@/lib/sales/instantly", () => ({ readPilot: vi.fn() }));
vi.mock("./AutomationPreview", () => ({ AutomationPreview: () => <p>Simulation</p> }));
vi.mock("@/lib/sales/store", () => ({ loadQueue: vi.fn().mockResolvedValue([]) }));

const fixture: PilotState = {
  binding: { campaign_id: "c04e1831-6d91-43b0-aac6-fdc0f7108922", name: "PT pilot",
    snapshot_at: "2026-12-01T14:59:00Z", status_code: 0, tested_at: "2026-12-01T15:00:00Z",
    accepting: true, daily_limit: 10, sender_count: 0, lead_count: 0,
    template_body: "Hey {{firstName}}", template_subject: "{{subjectLine}}" },
  practices: [{ position: 1, disposition: "Research", next_check: "Check the address",
    sales_prospects: { company: "Demo Clinic", domain: "demo.example", market: "Example City",
      stage: "research", expert: "Demo Owner", opportunity: "", checked_on: "" } }],
  count: 0, recent: [],
};

afterEach(() => { cleanup(); vi.resetAllMocks(); window.history.replaceState({}, "", "/sales"); });

describe("Instantly review", () => {
  it("only loads when requested and keeps the connected pilot read-only", async () => {
    vi.mocked(readPilot).mockResolvedValue(fixture);
    render(<SalesWorkspace />);
    expect(readPilot).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Instantly" }));
    const pilot = within(await screen.findByLabelText("Instantly pilot"));
    expect(pilot.getByText("Demo Clinic")).toBeTruthy();
    expect(pilot.getByText("Draft at last check")).toBeTruthy();
    expect(pilot.getByRole("link").getAttribute("href")).toBe(
      "https://app.instantly.ai/app/campaign/" + fixture.binding.campaign_id);
    expect(pilot.getAllByRole("button").map(b => b.textContent)).toEqual(["Refresh activity"]);
    expect(pilot.getByText("No campaign events received.")).toBeTruthy();
    vi.mocked(readPilot).mockResolvedValue({ ...fixture, count: 1,
      recent: [{ event_type: "reply_received", received_at: fixture.binding.snapshot_at,
        occurred_at: fixture.binding.snapshot_at }] });
    fireEvent.click(pilot.getByText("Refresh activity"));
    expect(await screen.findByText("reply received")).toBeTruthy();
    expect(screen.queryByText("Draft at last check")).toBeNull();
  });
  it("opens a review link directly and fails closed if access disappears", async () => {
    window.history.replaceState({}, "", "/sales?view=instantly");
    vi.mocked(readPilot).mockRejectedValue(new Error("unavailable"));
    render(<SalesWorkspace />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("Draft at last check")).toBeNull();
  });
});
