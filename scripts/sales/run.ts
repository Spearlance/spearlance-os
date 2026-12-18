import { setTimeout as sleep } from "node:timers/promises";
import { exampleConfig, exampleProviders } from "../../src/lib/sales/campaignExample";
import { collectResearch, researchDecisions, StopResearch, validateCampaign } from "../../src/lib/sales/runDiscovery";
import { devResearch } from "./devResearch";
import { devCampaign, providers, serverSettings } from "./providers";
import { readSitePage } from "./siteReader";
import { eveClient } from "./eve";
import { checkpoints } from "./checkpoints";
import { agentExample } from "../../src/lib/sales/agentExample";
import { reportWriter } from "./reports";
import { screenPractices } from "./screen";

async function readPage(url: string, domain: string) {
  await sleep(1000);
  return readSitePage(url, domain);
}

async function main(args: string[]) {
  if (args.length === 0) {
    const batch = await collectResearch(exampleConfig, exampleProviders());
    const decisions = researchDecisions(batch, exampleConfig.campaign);
    console.log(JSON.stringify({ mode: "offline", ...batch.counts, results: decisions.map(row => ({
      practice: row.prospect.company, status: row.outcome, reason: row.reason,
      draft: row.draft?.variables,
    })) }, null, 2));
    return;
  }
  if (args.length === 1 && args[0] === "--eve-replay") {
    const { SALES_EVE_MOCK, SALES_EVE_URL, SALES_EVE_BEARER } = process.env;
    if (SALES_EVE_MOCK !== "true" || !SALES_EVE_BEARER || SALES_EVE_URL !== "http://127.0.0.1:4359")
      throw new StopResearch("Run the local sales-agent mock harness first.");
    const { config, ports, events } = agentExample(eveClient(SALES_EVE_URL, SALES_EVE_BEARER, fetch, "mock"));
    const batch = await collectResearch(config, ports);
    const [row] = researchDecisions(batch, config.campaign);
    if (!row?.draft || row.outcome !== "eligible" || !row.prospect.evidence.includes("Hunter Email Finder") ||
        !row.prospect.evidence.includes("Editorial v1") || !events.includes("choose page"))
      throw new StopResearch("Eve replay failed: " + (row?.reason ?? "No decision"));
    console.log(JSON.stringify({ mode: "local-mock", ...batch.counts, events, draft: row.draft.variables }, null, 2));
    return;
  }
  if (args.length === 1 && args[0] === "--dev-screen") {
    console.log(JSON.stringify(await screenPractices(process.env, readPage)));
    return;
  }
  if (args.length !== 1 || args[0] !== "--dev-research" || process.env.SALES_RESEARCH_ENABLED !== "true" ||
      process.env.SALES_EVE_MOCK !== "false" || process.env.VERCEL_ENV === "production" ||
      process.env.VERCEL_TARGET_ENV === "production")
    throw new StopResearch("Only the offline replay is enabled.");
  const parsed = serverSettings.safeParse(process.env);
  if (!parsed.success) throw new StopResearch("Incomplete Dev research configuration.");
  const settings = parsed.data;
  const config = devCampaign(settings);
  validateCampaign(config);
  const db = devResearch(settings.SALES_DEV_SECRET);
  const date = () => new Date().toISOString().slice(0, 10);
  const ledger = checkpoints(db.checkpoint, settings.SALES_RESEARCH_DATE, {
    config, ...(settings.SALES_APIFY_CONTACTS === "on" ? { version: 3, contact: "apify", publicSearch: settings.SALES_PUBLIC_CONTACT_SEARCH === "on" } : { version: 2 }),
    hunter: settings.SALES_HUNTER_MODE, eve: settings.SALES_EVE_MICROS,
    ...(settings.SALES_HUNTER_MODE === "free"
      ? { verify: settings.SALES_VERIFICATION_MICROS, find: settings.SALES_FINDER_MICROS } : {}),
  }, Math.floor(settings.SALES_MAX_USD * 1e6));
  const api = providers(settings, config, ledger);
  const reports = await reportWriter(settings.SALES_STATE_DIR);
  try {
    const batch = await collectResearch(config, {
      ...api, exclusions: db.exclusions, date, readPage,
    });
    const decisions = researchDecisions(batch, config.campaign);
    let saved = 0;
    const reasons = new Map<string, number>();
    for (const row of decisions) {
      const { domain } = row.prospect;
      const event = { domain, outcome: row.outcome, reason: row.reason };
      await ledger.step("decision", event, 0, async () => event);
      if (row.outcome === "eligible" && row.draft) {
        await reports.save(row.prospect);
        await ledger.step("save", domain, 0, async () => {
          await db.save(row.prospect);
          return { saved: true };
        });
        saved++;
      } else reasons.set(row.reason, (reasons.get(row.reason) ?? 0) + 1);
    }
    console.log(JSON.stringify({ mode: "dev-research", market: config.market, depth: config.limit, ...batch.counts, saved,
      reasons: Object.fromEntries(reasons), ...ledger.stats() }));
  } finally {
    await reports.close();
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof StopResearch ? error.message : "Research stopped. Check the daily log and Dev access.");
  process.exitCode = 1;
});
