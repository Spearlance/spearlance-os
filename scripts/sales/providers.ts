import { z } from "zod";
import { StopResearch, type DiscoveryConfig, type DiscoveryPorts } from "../../src/lib/sales/runDiscovery";

import { eveClient } from "./eve";
import type { Checkpoints } from "./checkpoints";
import type { Brain } from "../../src/lib/sales/salesBrain";

const mapPath = "/v3/serp/google/maps/live/advanced";
const organicPath = "/v3/serp/google/organic/live/advanced";
const chatPath = "/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced";
// Reservations in millionths of a US dollar. Include margin above the listed
// single-task price. Never refund estimates or retry on ambiguous responses.
const rates = new Map([[mapPath, 5000], [organicPath, 5000], [chatPath, 10000]]);
// Whitelist only fields read by the downstream validators. Never keep whole
// profiles, social accounts, phone numbers or reviewer data in a checkpoint.
const field = z.unknown();
const finderReceipt = z.object({ data: z.object({
  email: field, first_name: field, last_name: field, domain: field, score: field,
  accept_all: field, provenance: field, verification: z.object({status: field}),
  sources: z.array(z.object({ domain: field, uri: field, last_seen_on: field, still_on_page: field })),
}) });
const verificationReceipt = z.object({ data: z.object({
  email: field, status: field, smtp_check: field, accept_all: field, disposable: field,
  webmail: field, block: field, mx_records: field, verification: z.object({status: field, date: field}),
}) });
const searchReceipt = z.object({
  status_code: field, tasks_error: field, cost: field,
  tasks: z.array(z.object({
    id: field, status_code: field, data: z.object({ location_coordinate: field }).optional(),
    result: z.array(z.object({
      keyword: field, type: field, location_code: field, language_code: field, spell: field, check_url: field,
      datetime: field, items_count: field, markdown: field,
      items: z.array(z.object({
        type: field, rank_group: field, is_paid: field, place_id: field, url: field, is_closed: field,
        is_temporarily_closed: field, is_directory_item: field, title: field, domain: field, category: field,
        latitude: field, longitude: field, rating: field, address_info: field,
      })).nullish(),
    })).nullish(),
  })),
});
const apiKey = z.string().trim().min(1);
export const serverSettings = z.object({
  SALES_DEV_SECRET: apiKey, DATAFORSEO_LOGIN: apiKey, DATAFORSEO_PASSWORD: apiKey,
  SALES_MAP_SOURCE: z.enum(["apify", "dataforseo"]), APIFY_TOKEN: apiKey.optional(),
  HUNTER_API_KEY: apiKey, SALES_VERIFICATION_MICROS: z.coerce.number().int().positive().max(1e6),
  SALES_EVE_URL: apiKey, SALES_EVE_BEARER: z.string().trim().min(32),
  SALES_EVE_MICROS: z.coerce.number().int().positive().max(1e6),
  SALES_FINDER_MICROS: z.coerce.number().int().positive().max(1e6),
  SALES_RESEARCH_DATE: z.string().date(),
  SALES_MAX_USD: z.coerce.number().positive().max(5), SALES_STATE_DIR: apiKey,
}).refine(s => s.SALES_MAP_SOURCE !== "apify" || !!s.APIFY_TOKEN);

export function providers(settings: z.infer<typeof serverSettings>, config: DiscoveryConfig,
  ledger: Checkpoints, fetcher = fetch): Pick<DiscoveryPorts, "dataforseo" | "apify" | "verify" | "hasCapacity"> & { brain: Brain } {
  const basic = Buffer.from(settings.DATAFORSEO_LOGIN + ":" + settings.DATAFORSEO_PASSWORD).toString("base64");
  const decide = eveClient(settings.SALES_EVE_URL, settings.SALES_EVE_BEARER, fetcher);
  const allowance = settings.SALES_VERIFICATION_MICROS + settings.SALES_EVE_MICROS + 9 * rates.get(mapPath)! + rates.get(organicPath)!
    + config.prompts.length * rates.get(chatPath)!;
  let verified = 0;
  const discoveryReserve = config.provider === "apify" ? Math.ceil(config.maxApifyUsd * 1e6) : rates.get(mapPath)!;
  if (ledger.limit < discoveryReserve + allowance)
    throw new StopResearch("Insufficient allowance for discovery and one full profile.");
  async function json(url: string, headers: Record<string, string>, payload?: unknown) {
    // Do not propagate HTTP errors that could include credentials or contact details.
    try {
      const response = await fetcher(url, {
        headers: { ...headers, "Content-Type": "application/json" }, redirect: "error",
        method: payload ? "POST" : "GET", body: payload ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(145_000), cache: "no-store", credentials: "omit",
      });
      // An unfinished verification is not proof of deliverability. Cache an
      // unavailable result for the day and let the next practice proceed.
      if (response.status === 202 && url.startsWith("https://api.hunter.io/v2/email-verifier?"))
        return { data: null };
      if (response.status === 200 || response.status === 201) return await response.json();
    } catch { /* The call may already have been billed. */ }
    throw new StopResearch("Provider unavailable. Check the reserved calls before another run.");
  }
  const hunter = { "X-API-KEY": settings.HUNTER_API_KEY };
  return {
    hasCapacity: () => verified < config.campaign.dailyLimit,
    brain: {
      decide: task => ledger.step("eve", task, settings.SALES_EVE_MICROS, () => decide(task)),
      find: input => ledger.step("find", input, settings.SALES_FINDER_MICROS, async () => {
        const params = new URLSearchParams({ ...input, verification_status: "valid" });
        const raw = await json("https://api.hunter.io/v2/email-finder/found?" + params, hunter);
        return finderReceipt.safeParse(raw).data ?? { data: null };
      }),
    },
    async dataforseo(path, tasks) {
      const rate = rates.get(path);
      if (!rate || tasks.length !== 1) throw new StopResearch("Unrecognized search task");
      const result = await ledger.step("dataforseo", [path, tasks], rate, async () => {
        const raw = await json("https://api.dataforseo.com" + path, { Authorization: "Basic " + basic }, tasks);
        return searchReceipt.parse(raw);
      });
      const response = searchReceipt.parse(result);
      if (response.status_code !== 20000 || response.tasks[0]?.status_code !== 20000)
        throw new StopResearch("Search provider rejected a task");
      return result;
    },
    async apify(payload, params) {
      if (!settings.APIFY_TOKEN || params.maxTotalChargeUsd !== String(config.maxApifyUsd))
        throw new StopResearch("Missing Apify cap or credentials");
      return ledger.step("apify", [payload, params], Math.ceil(config.maxApifyUsd * 1e6), () =>
        json("https://api.apify.com/v2/actors/compass~crawler-google-places/run-sync-get-dataset-items?" +
          new URLSearchParams(params), { Authorization: "Bearer " + settings.APIFY_TOKEN }, payload));
    },
    async verify(email) {
      verified++;
      return ledger.step("verify", email, settings.SALES_VERIFICATION_MICROS, async () => {
        const raw = await json("https://api.hunter.io/v2/email-verifier?" + new URLSearchParams({ email }), hunter);
        return verificationReceipt.safeParse(raw).data ?? { data: null };
      });
    },
  };
}
