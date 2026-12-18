import { z } from "zod";
import { ContactHold, StopResearch, type DiscoveryConfig, type DiscoveryPorts } from "../../src/lib/sales/runDiscovery";
import { therapyCampaign } from "../../src/lib/sales/therapyCampaign";

import { apifyContacts, apifyContactMicros } from "./apifyContacts";
import { publicContact, publicSearchMicros } from "./publicContact";
import { npiProvider } from "./npi";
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
  accept_all: field, provenance: field, position: field, verification: z.object({status: field}),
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
const micros = z.coerce.number().int().positive().max(1e6);
// Parse the opt-in separately so an old API key alone never enables lookups.
// The disabled branch strips all Hunter credentials and allowances.
const hunterMode = z.union([
  z.object({ SALES_HUNTER_MODE: z.literal("off").default("off") }),
  z.object({ SALES_HUNTER_MODE: z.literal("free"), HUNTER_API_KEY: apiKey,
    SALES_FINDER_MICROS: micros, SALES_VERIFICATION_MICROS: micros }),
]);
const freeAccount = z.object({ data: z.object({
  plan_name: z.string().trim().toLowerCase().pipe(z.literal("free")),
  requests: z.object({ credits: z.object({
    available: z.number().positive().max(50), remaining: z.number().finite().nonnegative(),
  }).refine(c => c.remaining <= c.available) }),
}) });
const creditHold = { creditHold: true } as const;

// Keep the city filter, search center and local prompts together for a single Dev run.
const centers = {
  "Concord, NH": [43.2022, -71.539],
  "Charlotte, NC": [35.2271, -80.8431],
  "Austin, TX": [30.2672, -97.7431],
  "Denver, CO": [39.7392, -104.9903],
  "Tampa, FL": [27.9506, -82.4572],
  "Phoenix, AZ": [33.4484, -112.074],
  "Atlanta, GA": [33.749, -84.388],
  "Raleigh, NC": [35.7796, -78.6382],
  "Nashville, TN": [36.1627, -86.7816],
  "Columbus, OH": [39.9612, -82.9988],
  "Dallas, TX": [32.7767, -96.797],
} as const;
type Market = keyof typeof centers;

const discoverySettings = z.object({
  SALES_DEV_SECRET: apiKey, DATAFORSEO_LOGIN: apiKey, DATAFORSEO_PASSWORD: apiKey,
  SALES_RESEARCH_MARKET: z.enum(Object.keys(centers) as [Market, ...Market[]]).optional(),
  SALES_DISCOVERY_DEPTH: z.enum(["20", "100"]).optional(),
  SALES_RESEARCH_DATE: z.string().date(),
  SALES_MAX_USD: z.coerce.number().positive().max(5),
});

// Keep credentials for other providers out of this process's parsed settings.
// Reject a conflicting opt-in, even if its corresponding key is absent.
export const screenSettings = discoverySettings.extend({
  SALES_MAP_SOURCE: z.literal("dataforseo"),
  SALES_EVE_MOCK: z.literal("false").optional(),
  SALES_HUNTER_MODE: z.literal("off").optional(),
  SALES_APIFY_CONTACTS: z.literal("off").optional(),
  SALES_PUBLIC_CONTACT_SEARCH: z.literal("off").optional(),
});

export const serverSettings = discoverySettings.extend({
  SALES_PUBLIC_CONTACT_SEARCH: z.enum(["off", "on"]).optional(),
  SALES_APIFY_CONTACTS: z.enum(["off", "on"]).optional(),
  SALES_MAP_SOURCE: z.enum(["apify", "dataforseo"]), APIFY_TOKEN: apiKey.optional(),
  SALES_EVE_URL: apiKey, SALES_EVE_BEARER: z.string().trim().min(32),
  SALES_EVE_MICROS: z.coerce.number().int().positive().max(1e6),
  SALES_STATE_DIR: apiKey,
}).and(hunterMode).refine(s => {
  if (s.SALES_MAP_SOURCE === "apify" && s.SALES_DISCOVERY_DEPTH === "100") return false;
  if (s.SALES_PUBLIC_CONTACT_SEARCH === "on" && s.SALES_APIFY_CONTACTS !== "on") return false;
  if (s.SALES_APIFY_CONTACTS === "on") return !!s.APIFY_TOKEN && s.SALES_HUNTER_MODE === "off";
  return s.SALES_MAP_SOURCE !== "apify" || !!s.APIFY_TOKEN;
});

export function devCampaign(settings: z.infer<typeof serverSettings> | z.infer<typeof screenSettings>): DiscoveryConfig {
  const market = settings.SALES_RESEARCH_MARKET ?? "Concord, NH";
  const [lat, lng] = centers[market];
  const config = therapyCampaign(market, lat, lng);
  config.provider = settings.SALES_MAP_SOURCE;
  if (settings.SALES_DISCOVERY_DEPTH) config.limit = Number(settings.SALES_DISCOVERY_DEPTH);
  return config;
}

function providerJson(fetcher: typeof fetch) {
  return async function json(url: string, headers: Record<string, string>, payload?: unknown) {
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
  };
}

function searchProvider(basic: string, ledger: Checkpoints, json: ReturnType<typeof providerJson>): DiscoveryPorts["dataforseo"] {
  return async (path, tasks) => {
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
  };
}

export function screenProviders(settings: z.infer<typeof screenSettings>, ledger: Checkpoints, fetcher = fetch) {
  const basic = Buffer.from(settings.DATAFORSEO_LOGIN + ":" + settings.DATAFORSEO_PASSWORD).toString("base64");
  const search = searchProvider(basic, ledger, providerJson(fetcher));
  let requested = false;
  const disabled = async (): Promise<never> => { throw new StopResearch("Unavailable during public screening."); };
  return {
    apify: disabled, verify: disabled,
    screenOnly: { npi: npiProvider(ledger, fetcher) },
    dataforseo(path, tasks) {
      if (requested || path !== mapPath || tasks[0]?.keyword !== "Physical therapy" ||
          tasks[0]?.depth !== Number(settings.SALES_DISCOVERY_DEPTH ?? "20")) return disabled();
      requested = true;
      return search(path, tasks);
    },
  } satisfies Pick<DiscoveryPorts, "dataforseo" | "apify" | "verify" | "screenOnly">;
}

export function providers(settings: z.infer<typeof serverSettings>, config: DiscoveryConfig,
  ledger: Checkpoints, fetcher = fetch): Pick<DiscoveryPorts, "dataforseo" | "apify" | "verify" | "hasCapacity" | "contacts"> & { brain: Brain } {
  const basic = Buffer.from(settings.DATAFORSEO_LOGIN + ":" + settings.DATAFORSEO_PASSWORD).toString("base64");
  const json = providerJson(fetcher);
  const decide = eveClient(settings.SALES_EVE_URL, settings.SALES_EVE_BEARER, fetcher);
  const hunter = settings.SALES_HUNTER_MODE === "free" ? settings : null;
  const enabled = settings.SALES_APIFY_CONTACTS === "on";
  if (enabled && (!settings.APIFY_TOKEN || hunter)) throw new StopResearch("Invalid contact provider settings.");
  const published = settings.SALES_PUBLIC_CONTACT_SEARCH === "on"
    ? publicContact(ledger, task => json("https://api.dataforseo.com" + organicPath, { Authorization: "Basic " + basic }, [task]))
    : undefined;
  const apify = enabled ? apifyContacts(settings.APIFY_TOKEN!, ledger, fetcher, () => settings.SALES_RESEARCH_DATE, published) : null;
  const contactReserve = apify ? apifyContactMicros : hunter?.SALES_VERIFICATION_MICROS ?? 0;
  const allowance = contactReserve ? contactReserve + (published ? publicSearchMicros : 0) + settings.SALES_EVE_MICROS +
    9 * rates.get(mapPath)! + rates.get(organicPath)! + config.prompts.length * rates.get(chatPath)! : 0;
  let verified = 0;
  const discoveryReserve = config.provider === "apify" ? Math.ceil(config.maxApifyUsd * 1e6) : rates.get(mapPath)!;
  if (ledger.limit < discoveryReserve + allowance)
    throw new StopResearch("Insufficient allowance for discovery and one full profile.");
  async function contact(kind: "find" | "verify", input: unknown, path: string) {
    if (!hunter) throw new ContactHold("Mailbox checks disabled");
    const headers = { "X-API-KEY": hunter.HUNTER_API_KEY };
    const finder = kind === "find";
    const reserve = finder ? hunter.SALES_FINDER_MICROS : hunter.SALES_VERIFICATION_MICROS;
    const result = await ledger.step(kind, input, reserve, async () => {
      // The account endpoint is free. No owner data goes to it. Check inside
      // the step so completed receipts can replay without any outbound call.
      try {
        const status = freeAccount.safeParse(await json("https://api.hunter.io/v2/account", headers));
        // Leave room for the separate SMTP and catch-all checks after a find.
        if (!status.success || status.data.data.requests.credits.remaining < (finder ? 1.5 : 0.5))
          return creditHold;
      } catch { return creditHold; }
      // Keep actual lookup errors outside the preflight catch. A timeout may
      // have consumed credits and must remain unresolved until reconciled.
      const raw = await json("https://api.hunter.io/v2/" + path, headers);
      return (finder ? finderReceipt : verificationReceipt).safeParse(raw).data ?? { data: null };
    });
    if (z.object({ creditHold: z.literal(true) }).safeParse(result).success)
      throw new ContactHold("Free Hunter credits insufficient or unconfirmed");
    return result;
  }
  return {
    hasCapacity: () => verified < config.campaign.dailyLimit,
    contacts: apify ? {
      npi: npiProvider(ledger, fetcher),
      find: apify.find,
      async verify(email) {
        if (verified >= config.campaign.dailyLimit) throw new ContactHold("Research limit reached");
        verified++;
        return apify.verify(email);
      },
    } : undefined,
    brain: {
      decide: task => ledger.step("eve", task, settings.SALES_EVE_MICROS, () => decide(task)),
      finderEnabled: !!hunter,
      find: input => contact("find", input, "email-finder/found?" +
        new URLSearchParams({ ...input, verification_status: "valid" })),
    },
    dataforseo: searchProvider(basic, ledger, json),
    async apify(payload, params) {
      if (!settings.APIFY_TOKEN || params.maxTotalChargeUsd !== String(config.maxApifyUsd))
        throw new StopResearch("Missing Apify cap or credentials");
      return ledger.step("apify", [payload, params], Math.ceil(config.maxApifyUsd * 1e6), () =>
        json("https://api.apify.com/v2/actors/compass~crawler-google-places/run-sync-get-dataset-items?" +
          new URLSearchParams(params), { Authorization: "Bearer " + settings.APIFY_TOKEN }, payload));
    },
    async verify(email) {
      verified++;
      return contact("verify", email, "email-verifier?" + new URLSearchParams({ email }));
    },
  };
}
