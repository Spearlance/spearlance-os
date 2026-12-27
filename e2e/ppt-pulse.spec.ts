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
    await page.getByRole("group", { name: "Choose a result" }).getByRole("button", { name: /Evaluations booked/i }).click();
    await expect(page.getByRole("figure", { name: "Evaluations booked" })).toBeVisible();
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
