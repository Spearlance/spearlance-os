import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SalesWorkspace } from "./SalesWorkspace";

const loadQueue = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@/lib/sales/store", () => ({ loadQueue }));

afterEach(() => { cleanup(); loadQueue.mockClear(); });

describe("Automatic outreach simulation", () => {
  it("shows a batch without loading the real queue or requesting approval", async () => {
    render(<SalesWorkspace />);
    await screen.findByLabelText("First email copy", {}, { timeout: 4500 });
    expect(loadQueue).not.toHaveBeenCalled();
    expect(screen.queryByText("New prospect")).toBeNull();
    expect(screen.queryByText("Approve for export")).toBeNull();
    expect(screen.getAllByRole("button", { name: /Would queue/ })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /Skipped/ })).toHaveLength(6);
    const copy = screen.getByLabelText("First email copy");
    expect(copy.textContent).toContain("184 Google reviews");
    expect(copy.textContent).toContain("new patients");
    expect(copy.textContent).toContain("Less than a mile south");
    expect(copy.textContent).toContain("full report");
    expect(copy.textContent).toContain("Reply “yes” and I’ll send it over.");
    expect(copy.textContent).not.toMatch(/http|www\.|\.example|of the 9|send.*the map/);
    expect(copy.querySelector("a")).toBeNull();
    expect(screen.getByText("How 8 listings became 2 drafts ready to queue")).toBeTruthy();
    fireEvent.click(screen.getByText("Qualification"));
    expect(screen.getByText(/Leah Brooks/)).toBeTruthy();
    expect(screen.getByText(/14 licensed physical therapists/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Existing client/ }));
    expect(screen.getByText("No message prepared.")).toBeTruthy();
    expect(screen.queryByLabelText("First email copy")).toBeNull();
  });

  it("updates all decisions together when a campaign pauses or hits a limit", async () => {
    render(<SalesWorkspace />);
    await screen.findByLabelText("First email copy", {}, { timeout: 4500 });
    fireEvent.click(screen.getByText("Rules"));
    fireEvent.change(screen.getByLabelText("Daily first contacts"), { target: { value: "1" } });
    expect(screen.getAllByRole("button", { name: /Would queue/ })).toHaveLength(1);
    expect(screen.getByText("Daily capacity reached")).toBeTruthy();
    fireEvent.click(screen.getByText("Pause simulation"));
    expect(screen.queryAllByRole("button", { name: /Would queue/ })).toHaveLength(0);
    fireEvent.click(screen.getByText("Resume simulation"));
    expect(screen.getAllByRole("button", { name: /Would queue/ })).toHaveLength(1);
    expect(loadQueue).not.toHaveBeenCalled();
  });

  it("keeps the internal report and reply handling separate from the first message", async () => {
    render(<SalesWorkspace />);
    await screen.findByLabelText("First email copy", {}, { timeout: 4500 });
    fireEvent.click(screen.getByText("Report"));
    expect(screen.getByText(/2 of the 9 locations/)).toBeTruthy();
    expect(screen.getByText("Preview map")).toBeTruthy();
    fireEvent.click(screen.getByText("After reply"));
    const company = within(screen.getByLabelText("Company details"));
    expect(company.getByRole("option", { selected: true }).textContent).toBe("Yes");
    expect(company.getByText(/send the requested report/)).toBeTruthy();
    fireEvent.change(company.getByLabelText("Example reply"), { target: { value: "opt_out" } });
    expect(company.getByText(/Block future outreach/)).toBeTruthy();
    expect(company.queryByText(/send the requested report/)).toBeNull();
    expect(loadQueue).not.toHaveBeenCalled();
  });
});
