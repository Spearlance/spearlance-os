import { collectResearch, StopResearch, type DiscoveryPorts } from "../../src/lib/sales/runDiscovery";
import { checkpoints } from "./checkpoints";
import { devResearch } from "./devResearch";
import { devCampaign, screenProviders, screenSettings } from "./providers";

// Give the screening run no ability to insert prospects, render a report or
// request an agent decision. Reuse the Dev budget, exclusions and replay keys.
type ScreenStore = { exclusions: DiscoveryPorts["exclusions"]; checkpoint: ReturnType<typeof devResearch>["checkpoint"] };

export async function screenPractices(env: NodeJS.ProcessEnv, readPage: DiscoveryPorts["readPage"],
  connect: (secret: string) => ScreenStore = devResearch, fetcher = fetch) {
  const parsed = screenSettings.safeParse(env);
  if (!parsed.success || env.SALES_RESEARCH_ENABLED !== "true" ||
      env.VERCEL_ENV === "production" || env.VERCEL_TARGET_ENV === "production")
    throw new StopResearch("Public screening requires explicit Dev settings.");
  const settings = parsed.data;
  const config = devCampaign(settings);
  const { exclusions, checkpoint } = connect(settings.SALES_DEV_SECRET);
  const ledger = checkpoints(checkpoint, settings.SALES_RESEARCH_DATE,
    { config, mode: "public-screen-v1" }, Math.floor(settings.SALES_MAX_USD * 1e6));
  const batch = await collectResearch(config, {
    ...screenProviders(settings, ledger, fetcher), exclusions,
    async readPage(url, domain) {
      // Even a replay checks the master switch. Keep markup and URLs out
      // of this checkpoint and use only the hash to identify the page.
      await ledger.step("decision", ["screen-page", domain, url], 0, async () => ({ allowed: true }));
      return readPage(url, domain);
    },
    date: () => new Date().toISOString().slice(0, 10),
  });
  if (batch.snapshot.research.size || batch.counts.verified || batch.counts.measured)
    throw new StopResearch("Unexpected contact activity during screening.");
  const reasons = new Map<string, number>();
  let published = 0;
  for (const [domain, issue] of batch.issues) {
    const evidence = batch.screens.get(domain);
    if (evidence?.publishedAddress) published++;
    const event = { mode: "public-screen", domain, ...issue, evidence };
    await ledger.step("decision", event, 0, async () => event);
    reasons.set(issue.reason, (reasons.get(issue.reason) ?? 0) + 1);
  }
  // Only aggregates go to stdout. The private ledger retains the page URLs.
  return { mode: "dev-screen", market: config.market, ...batch.counts, published,
    reasons: Object.fromEntries(reasons), ...ledger.stats() };
}
