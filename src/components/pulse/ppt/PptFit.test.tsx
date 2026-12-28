import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildReport } from "@/lib/pulse/model";
import { sampleData, sampleSettings } from "@/lib/pulse/sample";
import { PptReport } from "./PptReport";

vi.mock("./Overview", () => ({ Overview: () => null, date: () => "Today" }));
vi.mock("./Results", () => ({ Results: () => null }));
vi.mock("./Strategy", () => ({ Authority: () => null, Experts: () => null, Questions: () => null }));

const props = {
  report: buildReport("Example", sampleData, sampleSettings),
  insights: { comparison: "", weekly: {}, missing: [] },
  customerFit: <span>Signed-in map</span>,
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("only mounts the map when a signed-in live viewer opens it", () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  const { rerender } = render(<PptReport {...props} live />);
  expect(screen.queryByText("Signed-in map")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Customer Fit Map" }));
  expect(screen.getByText("Signed-in map")).toBeTruthy();
  rerender(<PptReport {...props} />);
  expect(screen.queryByText("Signed-in map")).toBeNull();
  expect(screen.queryByRole("button", { name: "Customer Fit Map" })).toBeNull();
  rerender(<PptReport {...props} sample live />);
  expect(screen.queryByText("Signed-in map")).toBeNull();
  expect(screen.queryByRole("button", { name: "Customer Fit Map" })).toBeNull();
});
