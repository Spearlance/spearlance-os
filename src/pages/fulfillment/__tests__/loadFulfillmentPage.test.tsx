import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { loadFulfillmentPage } from "../loadFulfillmentPage";

const missing = async () => {
  throw new TypeError("Failed to fetch dynamically imported module: /assets/FulfillmentModule-old.js");
};

describe("Fulfillment page loading", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it.each(["ai-visibility", "local-seo"])("recovers once on %s and resets after success", async (slug) => {
    const location = { pathname: "/fulfillment/" + slug, reload: vi.fn() };
    await loadFulfillmentPage(missing, location);
    expect(location.reload).toHaveBeenCalledTimes(1);
    const { default: Retry } = await loadFulfillmentPage(missing, location);
    expect(location.reload).toHaveBeenCalledTimes(1);
    render(<Retry />);
    expect(screen.getByRole("button", { name: "Reload page" })).toBeInTheDocument();

    const page = { default: () => <p>Loaded</p> };
    expect(await loadFulfillmentPage(async () => page, location)).toBe(page);
    await loadFulfillmentPage(missing, location);
    expect(location.reload).toHaveBeenCalledTimes(2);
  });

  it.each(["error loading dynamically imported module: /assets/page.js", "Importing a module script failed."])(
    "recognizes %s",
    async (message) => {
      const location = { pathname: "/fulfillment", reload: vi.fn() };
      await loadFulfillmentPage(() => Promise.reject(new TypeError(message)), location);
      expect(location.reload).toHaveBeenCalledOnce();
    },
  );

  it("keeps application errors visible to the existing error boundary", async () => {
    const location = { pathname: "/fulfillment/local-seo", reload: vi.fn() };
    const error = new TypeError("Cannot read properties of undefined");
    await expect(loadFulfillmentPage(() => Promise.reject(error), location)).rejects.toBe(error);
    expect(location.reload).not.toHaveBeenCalled();
  });

  it("does not reload a different page after navigation", async () => {
    const location = { pathname: "/fulfillment/ai-visibility", reload: vi.fn() };
    const pending = loadFulfillmentPage(missing, location);
    location.pathname = "/tasks";
    await pending;
    expect(location.reload).not.toHaveBeenCalled();
  });

  it("falls back to a manual reload when storage is blocked", async () => {
    const location = { pathname: "/fulfillment/local-seo", reload: vi.fn() };
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => { throw new Error("blocked"); } });
    const { default: Retry } = await loadFulfillmentPage(missing, location);
    render(<Retry />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(location.reload).not.toHaveBeenCalled();
  });

  it("does not reload while offline", async () => {
    const location = { pathname: "/fulfillment", reload: vi.fn() };
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await loadFulfillmentPage(missing, location);
    expect(location.reload).not.toHaveBeenCalled();
  });
});
