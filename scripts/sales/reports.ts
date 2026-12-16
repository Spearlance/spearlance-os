import { chromium, type Page } from "@playwright/test";
import { build } from "esbuild";
import { createHash, randomUUID } from "node:crypto";
import { accessSync, constants, lstatSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { rankedSites, type SiteRank } from "../../src/lib/sales/locations";
import type { MapImage } from "../../src/lib/sales/mapImage";
import { reportHtml } from "../../src/lib/sales/report";
import type { Prospect } from "../../src/lib/sales/types";

// Only coordinates and ranks enter the isolated map page. No client session,
// business address, provider key or raw website content is exposed to the map.
export async function renderPrivateReport(page: Page, prospect: Prospect) {
  const points = rankedSites(prospect.map_coordinates, prospect.maps);
  if (!points) throw new Error("Incomplete research");
  const bundle = await build({
    entryPoints: ["src/lib/sales/renderMap.ts"], globalName: "streetMap", format: "iife",
    platform: "browser", bundle: true, write: false, minify: true,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const image = await page.evaluate((sites: SiteRank[]) => {
    const api = (window as unknown as {
      streetMap: { renderMap: (data: SiteRank[], signal: AbortSignal) => Promise<MapImage> };
    }).streetMap;
    return api.renderMap(sites, new AbortController().signal);
  }, points);
  return reportHtml(prospect, image);
}

export async function reportWriter(directory: string) {
  if (!isAbsolute(directory)) throw new Error("Choose an absolute private directory.");
  const state = lstatSync(directory);
  if (!state.isDirectory() || (state.mode & 0o077) !== 0)
    throw new Error("Choose a private report directory.");
  accessSync(directory, constants.W_OK | constants.X_OK);
  // Preflight Chromium before committing to any provider charges.
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true, env: {} });
  return {
    close: () => browser.close(),
    async save(row: Prospect) {
      const page = await browser.newPage({ serviceWorkers: "block" });
      try {
        await page.route("**/*", route => {
          const request = route.request();
          if (request.method() === "GET" && new URL(request.url()).origin === "https://tiles.openfreemap.org")
            return route.continue();
          return route.abort();
        });
        const html = await renderPrivateReport(page, row);
        const ref = createHash("sha256").update(row.domain).digest("hex").slice(0, 24);
        // Atomic replace makes re-rendering safe after a stopped Dev run.
        const destination = join(directory, row.checked_on + "-" + ref + ".html");
        const staging = destination + "." + randomUUID() + ".tmp";
        try {
          writeFileSync(staging, html, { mode: 0o600, flag: "wx", flush: true });
          renameSync(staging, destination);
        } finally {
          rmSync(staging, { force: true });
        }
      } finally {
        await page.close();
      }
    },
  };
}
