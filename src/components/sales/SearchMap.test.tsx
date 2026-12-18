import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { locationsFromGrid, rankedSites } from "@/lib/sales/locations";
import { mapKey } from "@/lib/sales/mapImage";
import { blankProspect } from "@/lib/sales/types";
import { SearchMap } from "./SearchMap";

const draw = vi.hoisted(() => vi.fn());
vi.mock("@/lib/sales/renderMap", () => ({ renderMap: draw }));

const prospect = {
  ...blankProspect, map_coordinates: locationsFromGrid(43.2022, -71.539, 1400),
  maps: "1,4,8,9,10,3,X,11,13", email: "private@example.test", company: "Example Dental",
};
const image = { key: mapKey(prospect), png: "data:image/png;base64,AAAA" };

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("report street map", () => {
  it("does not request a map until asked and passes no identity or outreach fields", async () => {
    draw.mockResolvedValue(image);
    const ready = vi.fn();
    render(<SearchMap prospect={prospect} onReady={ready} />);
    expect(draw).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Preview map"));
    await waitFor(() => expect(ready).toHaveBeenCalledWith(image));
    expect(draw).toHaveBeenCalledWith(rankedSites(prospect.map_coordinates, prospect.maps), expect.any(AbortSignal));
  });

  it("removes a stale preview and handles map errors without substituting example data", async () => {
    const ready = vi.fn();
    const { rerender } = render(<SearchMap prospect={prospect} image={image} onReady={ready} />);
    expect(screen.getByRole("img").getAttribute("src")).toBe(image.png);
    rerender(<SearchMap prospect={{ ...prospect, maps: "2,4,8,9,10,3,X,11,13" }} image={image} onReady={ready} />);
    expect(screen.queryByRole("img")).toBeNull();
    draw.mockRejectedValue(new Error("offline"));
    fireEvent.click(screen.getByText("Preview map"));
    expect((await screen.findByRole("alert")).textContent).toContain("Report download is paused");
    expect(ready).not.toHaveBeenCalled();
  });

  it("does not offer a preview for a grid without measured locations", () => {
    render(<SearchMap prospect={{ ...prospect, map_coordinates: "" }} onReady={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(draw).not.toHaveBeenCalled();
  });
});
