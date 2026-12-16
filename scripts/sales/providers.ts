import { appendFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { StopResearch, type DiscoveryConfig, type DiscoveryPorts } from "../../src/lib/sales/runDiscovery";

// One persistent directory per worker. No sharing across disconnected disks.
// Keep the reservation on timeouts. The log contains no keys, sites or contacts.
export function dailyLedger(directory: string, day: string, limit: number) {
  if (!isAbsolute(directory) || !z.string().date().safeParse(day).success ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 5_000_000) throw new StopResearch("Invalid research budget");
  const log = join(directory, "discovery-" + day + ".jsonl");
  writeFileSync(log, JSON.stringify({ day, limit }) + "\n", { flag: "wx", mode: 0o600, flush: true });
  let reserved = 0;
  function available(micros: number) {
    return Number.isSafeInteger(micros) && micros > 0 && reserved + micros <= limit;
  }
  function record(fields: Record<string, number | string>) {
    try { appendFileSync(log, JSON.stringify(fields) + "\n", { flush: true }); }
    catch { throw new StopResearch("Research log unavailable"); }
  }
  return {
    available, total: () => reserved,
    reserve(operation: string, micros: number) {
      if (new Date().toISOString().slice(0, 10) !== day || !available(micros))
        throw new StopResearch("Daily research limit reached or date changed");
      record({ operation, reserveMicros: micros });
      reserved += micros;
      return (cost: unknown) => {
        if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0)
          throw new StopResearch("Provider cost unavailable");
        record({ operation, costUsd: cost });
        if (cost > micros / 1e6) throw new StopResearch("Provider exceeded its cost allowance");
      };
    },
  };
}

const mapPath = "/v3/serp/google/maps/live/advanced";
const organicPath = "/v3/serp/google/organic/live/advanced";
const chatPath = "/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced";
// Reservations in millionths of a US dollar. Include margin above the listed
// single-task price. Never refund estimates or retry on ambiguous responses.
const rates = new Map([[mapPath, 5000], [organicPath, 5000], [chatPath, 10000]]);
const apiKey = z.string().trim().min(1);
export const serverSettings = z.object({
  SALES_DEV_SECRET: apiKey, DATAFORSEO_LOGIN: apiKey, DATAFORSEO_PASSWORD: apiKey,
  SALES_MAP_SOURCE: z.enum(["apify", "dataforseo"]), APIFY_TOKEN: apiKey.optional(),
  HUNTER_API_KEY: apiKey, SALES_VERIFICATION_MICROS: z.coerce.number().int().positive().max(1e6),
  SALES_MAX_USD: z.coerce.number().positive().max(5), SALES_STATE_DIR: apiKey,
}).refine(s => s.SALES_MAP_SOURCE !== "apify" || !!s.APIFY_TOKEN);

export function providers(settings: z.infer<typeof serverSettings>, config: DiscoveryConfig,
  ledger: ReturnType<typeof dailyLedger>, fetcher = fetch): Pick<DiscoveryPorts, "dataforseo" | "apify" | "verify" | "hasCapacity"> {
  const basic = Buffer.from(settings.DATAFORSEO_LOGIN + ":" + settings.DATAFORSEO_PASSWORD).toString("base64");
  const allowance = settings.SALES_VERIFICATION_MICROS + 9 * rates.get(mapPath)! + rates.get(organicPath)!
    + config.prompts.length * rates.get(chatPath)!;
  let verified = 0;
  const discoveryReserve = config.provider === "apify" ? Math.ceil(config.maxApifyUsd * 1e6) : rates.get(mapPath)!;
  if (!ledger.available(discoveryReserve + allowance))
    throw new StopResearch("Insufficient allowance for discovery and one full profile.");
  async function json(url: string, headers: Record<string, string>, payload?: unknown) {
    // Do not propagate HTTP errors that could include credentials or contact details.
    try {
      const response = await fetcher(url, {
        headers: { ...headers, "Content-Type": "application/json" }, redirect: "error",
        method: payload ? "POST" : "GET", body: payload ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(145_000), cache: "no-store", credentials: "omit",
      });
      if (response.status === 200 || response.status === 201) return await response.json();
    } catch { /* The call may already have been billed. */ }
    throw new StopResearch("Provider unavailable. Check the reserved calls before another run.");
  }
  return {
    hasCapacity: () => verified < config.campaign.dailyLimit && ledger.available(allowance),
    async dataforseo(path, tasks) {
      const rate = rates.get(path);
      if (!rate || tasks.length !== 1) throw new StopResearch("Unrecognized search task");
      const finish = ledger.reserve(path, rate);
      const result = await json("https://api.dataforseo.com" + path, { Authorization: "Basic " + basic }, tasks);
      finish(result?.cost);
      if (result?.status_code !== 20000 || result.tasks?.[0]?.status_code !== 20000)
        throw new StopResearch("Search provider rejected a task");
      return result;
    },
    async apify(payload, params) {
      if (!settings.APIFY_TOKEN || params.maxTotalChargeUsd !== String(config.maxApifyUsd))
        throw new StopResearch("Missing Apify cap or credentials");
      ledger.reserve("apify", Math.ceil(config.maxApifyUsd * 1e6));
      return json("https://api.apify.com/v2/actors/compass~crawler-google-places/run-sync-get-dataset-items?" +
        new URLSearchParams(params), { Authorization: "Bearer " + settings.APIFY_TOKEN }, payload);
    },
    async verify(email) {
      ledger.reserve("hunter", settings.SALES_VERIFICATION_MICROS);
      verified++;
      return json("https://api.hunter.io/v2/email-verifier?" + new URLSearchParams({ email }),
        { "X-API-KEY": settings.HUNTER_API_KEY });
    },
  };
}
