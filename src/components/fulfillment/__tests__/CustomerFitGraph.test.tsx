import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CustomerFitGraph } from "../buyer-questions/CustomerFitGraph";

const rows = Array.from({ length: 13 }, (_, n) => ({
  id: String(n), segment: n % 2 ? "Families" : null, service: "Renovation",
  situation: "Need number " + n, confirmed: n === 0,
}));

describe("Customer fit relationship graph", () => {
  it("renders actual connections and returns the selected situation's ID", () => {
    const onSelect = vi.fn();
    render(<CustomerFitGraph businessName="Example business" rows={rows.slice(0, 2)} selectedId="0" onSelect={onSelect} />);
    const graph = within(screen.getByTestId("customer-fit-graph"));
    expect(graph.getByText("Example business")).toBeVisible();
    expect(graph.getByText("Audience unspecified")).toBeVisible();
    expect(screen.getByTestId("customer-fit-graph").querySelectorAll("svg > path[stroke-width]")).toHaveLength(4);
    expect(graph.getByRole("button", { name: /Need number 0 · Owner confirmed/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(graph.getByRole("button", { name: /Need number 1 · To confirm/ }));
    expect(onSelect).toHaveBeenCalledWith("1");
  });

  it("keeps the last row reachable when focusing groups or changing dimensions", () => {
    render(<CustomerFitGraph businessName="Example business" rows={rows} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Focus group · Families" }));
    expect(screen.queryByText("Audience unspecified")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Service" }));
    expect(screen.getByText("Renovation")).toBeVisible();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Need number 12")).toBeVisible();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Audience" }));
    expect(screen.getByText("Need number 0")).toBeVisible();
  });

  it("clears previous client details when an empty map arrives", () => {
    const { rerender } = render(<CustomerFitGraph businessName="Business A" rows={rows} onSelect={vi.fn()} />);
    rerender(<CustomerFitGraph businessName="Business B" rows={[]} onSelect={vi.fn()} />);
    expect(screen.queryByText("Business A")).toBeNull();
    expect(screen.queryByText("Need number 0")).toBeNull();
    expect(screen.getByText("No customer situations to display.")).toBeVisible();
  });
});
