import { setTimeout as sleep } from "node:timers/promises";
import { exampleConfig, exampleProviders } from "../../src/lib/sales/campaignExample";
import { collectResearch, researchDecisions, StopResearch, validateCampaign } from "../../src/lib/sales/runDiscovery";
import { therapyCampaign } from "../../src/lib/sales/therapyCampaign";
import { devResearch } from "./devResearch";
import { dailyLedger, providers, serverSettings } from "./providers";
import { readSitePage } from "./siteReader";
import { reportWriter } from "./reports";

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
  if (args.length !== 1 || args[0] !== "--dev-research" || process.env.SALES_RESEARCH_ENABLED !== "true")
    throw new StopResearch("Only the offline replay is enabled.");
  const parsed = serverSettings.safeParse(process.env);
  if (!parsed.success) throw new StopResearch("Incomplete Dev research configuration.");
  const settings = parsed.data;
  const config = therapyCampaign("Concord, NH", 43.2022, -71.539);
  config.provider = settings.SALES_MAP_SOURCE;
  validateCampaign(config);
  const db = devResearch(settings.SALES_DEV_SECRET);
  const date = () => new Date().toISOString().slice(0, 10);
  const ledger = dailyLedger(settings.SALES_STATE_DIR, date(), Math.floor(settings.SALES_MAX_USD * 1e6));
  const api = providers(settings, config, ledger);
  const reports = await reportWriter(settings.SALES_STATE_DIR);
  try {
    const batch = await collectResearch(config, {
      ...api, exclusions: db.exclusions, date,
      async readPage(url, domain) {
        await sleep(1000);
        return readSitePage(url, domain);
      },
    });
    const decisions = researchDecisions(batch, config.campaign);
    let saved = 0;
    const reasons = new Map<string, number>();
    for (const row of decisions) {
      if (row.outcome === "eligible" && row.draft) {
        await reports.save(row.prospect);
        await db.save(row.prospect);
        saved++;
      } else reasons.set(row.reason, (reasons.get(row.reason) ?? 0) + 1);
    }
    console.log(JSON.stringify({ mode: "dev-research", ...batch.counts, saved,
      reasons: Object.fromEntries(reasons), reservedUsd: ledger.total() / 1e6 }));
  } finally {
    await reports.close();
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof StopResearch ? error.message : "Research stopped. Check the daily log and Dev access.");
  process.exitCode = 1;
});
