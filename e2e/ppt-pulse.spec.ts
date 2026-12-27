import { test, expect } from "@playwright/test";

// This preview has no account and shouldn't need auth or a seeded database.
test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [320, 390, 768, 1440]) {
  test(`PPT demo fits ${width}px and keeps replies local`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const writes: string[] = [];
    page.on("request", r => {
      if (r.method() !== "GET" && r.method() !== "HEAD") writes.push(r.url());
    });
    await page.goto("/pulse/demo");
    await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Pulse" });
    for (const name of ["Results", "Questions", "Authority", "Experts", "Home"]) {
      await nav.getByRole("button", { name, exact: true }).click();
      await expect(nav.getByRole("button", { name, exact: true })).toHaveAttribute("aria-current", "page");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.getByRole("group", { name: "Choose a result" }).getByRole("button", { name: /Form submissions/i }).click();
    await expect(page.getByRole("figure", { name: "Form submissions" })).toBeVisible();
    await page.getByRole("button", { name: "Answer question" }).click();
    await page.getByRole("textbox").fill("Practice answer");
    await page.getByRole("button", { name: "Finish demo reply" }).click();
    await expect(page.getByRole("status")).toContainText("Nothing was saved or sent");
    await page.reload();
    await expect(page.getByRole("button", { name: "Answer question" })).toBeVisible();
    expect(writes).toEqual([]);
  });
}

test("inspect a different city and find an unanswered buyer question", async ({ page }) => {
  await page.goto("/pulse/demo");
  await page.getByRole("button", { name: "View results" }).click();
  await page.getByRole("combobox", { name: "Location", exact: true }).selectOption({ label: "Delray Beach" });
  await expect(page.getByText("8 of 25", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Point 1,/ }).press("ArrowRight");
  await expect(page.getByRole("button", { name: /^Point 2,/ })).toBeFocused();
  await page.getByRole("navigation").getByRole("button", { name: "Questions" }).click();
  await page.getByRole("button", { name: /Unanswered/ }).click();
  await expect(page.locator("details")).toHaveCount(1);
  await page.locator("summary").click();
  await expect(page.getByText(/We couldn’t find an answer/)).toBeVisible();
});

test("the authority graph is navigable and linked to the source list", async ({ page }) => {
  await page.goto("/pulse/demo");
  await page.getByRole("navigation").getByRole("button", { name: "Authority" }).click();
  const graph = page.getByRole("region", { name: "Business authority map" });
  const sources = graph.getByRole("group", { name: /connections/ }).first().getByRole("button");
  await sources.first().press("ArrowRight");
  await expect(sources.nth(1)).toBeFocused();
  await sources.nth(1).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Source details" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await graph.getByRole("button", { name: /Filter sources for/ }).first().click();
  await graph.getByRole("button", { name: "Browse sources" }).click();
  await expect(page.getByRole("combobox", { name: "Sources linked to" })).not.toHaveValue("");
});

test("rank points survive a street tile outage", async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  await page.goto("/pulse/demo");
  await page.getByRole("button", { name: /Google Maps Top 3/ }).click();
  await expect(page.getByRole("button", { name: "Retry map" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Point [0-9]+,/ })).toHaveCount(25);
  await expect(page.getByRole("button", { name: "Grid", exact: true })).toHaveAttribute("aria-pressed", "true");
});
