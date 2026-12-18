// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { checkpoints, fingerprint } from "../../../scripts/sales/checkpoints";
import { devCampaign, providers, screenProviders, screenSettings, serverSettings } from "../../../scripts/sales/providers";
import { screenPractices } from "../../../scripts/sales/screen";
import { agentExample } from "./agentExample";
import { findPlaces } from "./findPlaces";
import { collectResearch, researchDecisions, StopResearch, validateCampaign } from "./runDiscovery";
import type { Deliberate } from "./salesBrain";
import { exampleConfig, exampleProviders } from "./campaignExample";

const date = new Date().toISOString().slice(0, 10);
const settings = {
  SALES_DEV_SECRET: "placeholder", DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "example-secret",
  SALES_HUNTER_MODE: "free" as const,
  SALES_MAP_SOURCE: "apify" as const, APIFY_TOKEN: "placeholder", HUNTER_API_KEY: "example-key",
  SALES_VERIFICATION_MICROS: 10000, SALES_MAX_USD: 1, SALES_STATE_DIR: "unused",
  SALES_EVE_MICROS: 5000, SALES_FINDER_MICROS: 15000, SALES_RESEARCH_DATE: date,
  SALES_EVE_URL: "https://eve.example", SALES_EVE_BEARER: "x".repeat(32),
};
const account = (remaining = 50, plan = "Free", available = 50) => Response.json({
  data: { email: "private@example.test", plan_name: plan, requests: { credits: { available, remaining } } },
});
const accountUrl = "https://api.hunter.io/v2/account";
const owner = {domain:"example.test", first_name:"Ada", last_name:"Brooks"};
const path = "/v3/serp/google/maps/live/advanced";
const response = (cost: number) => Response.json({ status_code: 20000, tasks: [{ status_code: 20000 }], cost });

// Shared by independent instances to simulate the service after a restart.
function database() {
  let reserved = 0;
  const rows = new Map<unknown, {result?: unknown; micros: number}>();
  return vi.fn(async (action: "claim" | "finish", input: Record<string, unknown>) => {
    const row = rows.get(input.p_key);
    if (action === "finish" && row) {
      if (Number(input.p_cost) > row.micros) return { status: "budget" };
      row.result = input.p_result;
      return { status: "done" };
    }
    if (row) return { status: row.result ? "done" : "pending", result: row.result, reserved };
    if (reserved + Number(input.p_micros) > Number(input.p_limit)) return { status: "budget", reserved };
    reserved += Number(input.p_micros);
    rows.set(input.p_key, { micros: Number(input.p_micros) });
    return { status: "claimed", reserved };
  });
}

describe("server-only research calls", () => {
  it("preserves the original campaign when market and depth are omitted", () => {
    const original = devCampaign(serverSettings.parse(settings));
    expect(original).toEqual(exampleConfig);
    expect(original).toMatchObject({ market: "Concord, NH", limit: 20 });
    expect(devCampaign(serverSettings.parse({ ...settings, SALES_RESEARCH_MARKET: "Concord, NH",
      SALES_DISCOVERY_DEPTH: "20" }))).toEqual(original);
    expect(devCampaign(serverSettings.parse({ ...settings, SALES_MAP_SOURCE: "dataforseo" })))
      .toEqual({ ...original, provider: "dataforseo" });
  });

  it("rejects ambiguous markets, unsupported depths and larger Apify Maps runs", () => {
    for (const SALES_RESEARCH_MARKET of ["Austin", "Austin, MA", "Charlotte, NC ", "Austin, TX; Denver, CO", "constructor"])
      expect(serverSettings.safeParse({ ...settings, SALES_RESEARCH_MARKET }).success).toBe(false);
    for (const SALES_DISCOVERY_DEPTH of ["", "0", "21", "101", "1e2", "020"])
      expect(serverSettings.safeParse({ ...settings, SALES_MAP_SOURCE: "dataforseo", SALES_DISCOVERY_DEPTH }).success).toBe(false);
    expect(serverSettings.safeParse({ ...settings, SALES_DISCOVERY_DEPTH: "100" }).success).toBe(false);
    expect(serverSettings.safeParse({ ...settings, SALES_DISCOVERY_DEPTH: "100",
      SALES_APIFY_CONTACTS: "on", SALES_HUNTER_MODE: "off" }).success).toBe(false);
  });

  it("binds a deeper Maps request to the selected city without changing limits or repeating paid work", async () => {
    const opts = { ...settings, SALES_MAP_SOURCE: "dataforseo", SALES_RESEARCH_MARKET: "Austin, TX" };
    const parsed = serverSettings.parse({ ...opts, SALES_DISCOVERY_DEPTH: "100" });
    const config = devCampaign(parsed);
    validateCampaign(config);
    expect(config.campaign).toEqual({ ...exampleConfig.campaign, markets: ["Austin, TX"] });
    expect(config.prompts.every(q => q.includes("Austin, TX"))).toBe(true);
    expect(fingerprint(config)).not.toEqual(fingerprint(devCampaign(serverSettings.parse(opts))));
    expect(fingerprint(config)).not.toEqual(fingerprint(devCampaign({ ...parsed, SALES_RESEARCH_MARKET: "Denver, CO" })));
    const place = { type: "maps_search", title: "Example PT", domain: "practice.com", category: "Physical therapist",
      rating: { rating_type: "Max5", value: 5, votes_count: 120 }, latitude: 30.26, longitude: -97.74,
      address_info: { country_code: "US", city: "Austin", region: "TX" }, place_id: "austin" };
    const items = [...Array(99).fill({ ...place, address_info: { ...place.address_info, city: "Dallas" } }), place];
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      cost: 0.002, status_code: 20000, tasks: [{ status_code: 20000, result: [{ type: "maps", items }] }],
    }));
    const ledger = checkpoints(database(), date, { config }, 500000);
    const api = providers(parsed, config, ledger, request);
    const places = await findPlaces(config, api);
    expect(places).toMatchObject([{ placeId: "austin", city: "Austin", state: "TX" }]);
    expect(await findPlaces(config, api)).toEqual(places);
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject([{
      depth: 100, location_coordinate: "30.2672000,-97.7431000,12z",
    }]);
    expect(ledger.stats()).toEqual({ replayed: 1, completed: 1, reservedUsd: 0.005 });
  });

  it("requires explicit capped Apify contacts, independently of Maps, without Hunter fallback", async () => {
    const opts = { ...settings, SALES_APIFY_CONTACTS: "on", SALES_HUNTER_MODE: "off", SALES_MAP_SOURCE: "dataforseo" };
    expect(serverSettings.safeParse({ ...opts, APIFY_TOKEN: undefined }).success).toBe(false);
    expect(serverSettings.safeParse({ ...opts, SALES_APIFY_CONTACTS: "true" }).success).toBe(false);
    expect(serverSettings.safeParse({ ...opts, SALES_HUNTER_MODE: "free" }).success).toBe(false);
    const cfg = serverSettings.parse(opts);
    expect(cfg).not.toHaveProperty("HUNTER_API_KEY");
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([{ status: "no_match" }]));
    const config = { ...exampleConfig, provider: "dataforseo" as const };
    const setup = (limit: number) => providers(cfg, config, checkpoints(database(), date, {}, limit), request);
    expect(() => setup(100000)).toThrow("Insufficient");
    const api = setup(500000);
    expect(api.contacts).toBeDefined();
    expect(await api.contacts!.find(owner)).toBeNull();
    await expect(api.brain.find(owner)).rejects.toThrow("disabled");
    await expect(api.verify("ada@example.test")).rejects.toThrow("disabled");
    expect(request).toHaveBeenCalledTimes(1);
    expect(String(request.mock.calls[0][0])).toContain("api.apify.com/v2/actors/getprospect~decision-maker-finder");
    expect(JSON.stringify(request.mock.calls)).not.toContain(settings.HUNTER_API_KEY);
  });

  it("checks a labelled public source only after a clean miss, with no snippet retention or Hunter fallback", async () => {
    const opts = { ...settings, SALES_APIFY_CONTACTS: "on", SALES_HUNTER_MODE: "off",
      SALES_PUBLIC_CONTACT_SEARCH: "on", SALES_MAP_SOURCE: "dataforseo" };
    expect(serverSettings.safeParse({ ...opts, SALES_APIFY_CONTACTS: "off" }).success).toBe(false);
    const source = { type: "organic", title: "Interview with Ada Brooks, PT", url: "https://radio.example/interviews/123",
      description: "Transcript and private extra text. Email: ada@example.test" };
    const miss = { input_company: owner.domain, status: "no_match", message: "No results" };
    const run = async (items: unknown[], first: unknown = [miss]) => {
      const store = database();
      const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(first))
        .mockResolvedValueOnce(Response.json({ cost: 0.002, status_code: 20000, tasks_error: 0,
          tasks: [{ status_code: 20000, result: [{ keyword: '"Ada Brooks" "@example.test"', location_code: 2840,
            language_code: "en", type: "organic", items }] }] }));
      const ledger = checkpoints(store, date, {}, 500000);
      const api = providers(serverSettings.parse(opts), exampleConfig, ledger, request);
      const found = await api.contacts!.find(owner);
      expect(await api.contacts!.find(owner)).toEqual(found);
      expect(JSON.stringify(store.mock.calls)).not.toMatch(/private extra text|Ada Brooks|interviews|No results/);
      return { found, request, ledger };
    };
    const hit = await run([source]);
    expect(hit.found).toEqual({ email: "ada@example.test", origin: "radio.example" });
    expect(hit.request).toHaveBeenCalledTimes(2);
    expect(hit.request.mock.calls[1][0]).toBe("https://api.dataforseo.com/v3/serp/google/organic/live/advanced");
    expect(hit.ledger.stats().reservedUsd).toBe(0.035);
    for (const patch of [{ title: "Jane Brooks" }, { description: "Email: admin@example.test" },
      { description: "Email: ada@example.test and other@company.test" }, { description: "Former owner. Email: ada@example.test" },
      { description: "Email: ada@example.test.xyz" }, { is_paid: true }, { url: "javascript:example" }])
      expect((await run([{ ...source, ...patch }])).found).toBeNull();
    expect((await run([source, { ...source, description: "Email: abrooks@example.test" }])).found).toBeNull();
    for (const invalid of [[], [{ ...miss, input_company: "other.test" }], [{ ...miss, email: "ada@example.test" }]]) {
      const blocked = await run([source], invalid);
      expect(blocked.found).toBeNull();
      expect(blocked.request).toHaveBeenCalledTimes(1);
    }
  });

  it("requires a valid campaign date, credentials and bounded allowance", async () => {
    expect(serverSettings.safeParse({ ...settings, SALES_MAX_USD: "5.01" }).success).toBe(false);
    expect(serverSettings.safeParse({ ...settings, APIFY_TOKEN: undefined }).success).toBe(false);
    expect(serverSettings.safeParse({ ...settings, SALES_EVE_MICROS: "0" }).success).toBe(false);
    expect(() => checkpoints(database(), date, {}, 5000001)).toThrow();
    expect(() => checkpoints(database(), date, {}, 10, () => "2001-09-01")).toThrow();
    const ledger = checkpoints(database(), date, {}, 50);
    await expect(ledger.step("eve", {}, 0, vi.fn())).rejects.toThrow();
    await expect(ledger.step("eve", {}, 51, vi.fn())).rejects.toThrow();
    expect(ledger.stats().reservedUsd).toEqual(0);
    expect(() => providers(settings, exampleConfig, ledger)).toThrow("Insufficient");
  });

  it("does not follow redirects, expose credentials, or repeat uncertain charges across workers", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("", { status: 302 }));
    const store = database();
    const ledger = checkpoints(store, date, exampleConfig, 400000);
    const api = providers(settings, exampleConfig, ledger, request);
    await expect(api.dataforseo("/v3/other", [{}])).rejects.toThrow();
    await expect(api.dataforseo(path, [{}, {}])).rejects.toThrow();
    await expect(api.apify({}, { maxTotalChargeUsd: "55" })).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    const params = { maxTotalChargeUsd: "0.25" };
    await expect(api.apify({}, params)).rejects.toThrow("Provider unavailable");
    const next = providers(settings, exampleConfig, checkpoints(store, date, exampleConfig, 400000), request);
    await expect(next.apify({}, params)).rejects.toThrow("Unresolved");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]?.redirect).toBe("error");
    expect(ledger.stats().reservedUsd).toBe(0.25);
  });

  it("restores completed steps, charges only new calls, and rejects an unexpected bill", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response(0.002))
      .mockResolvedValueOnce(account(0.5)).mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(response(0.10));
    const store = database();
    const worker = () => checkpoints(store, date, exampleConfig, 500000);
    const initial = providers(settings, exampleConfig, worker(), request);
    await initial.dataforseo(path, [{ keyword: "clinic", depth: 20 }]);
    await initial.verify("example@clinic.test");
    const ledger = worker();
    const resumed = providers(settings, exampleConfig, ledger, request);
    await resumed.dataforseo(path, [{ depth: 20, keyword: "clinic" }]);
    await resumed.verify("example@clinic.test");
    expect(ledger.stats()).toEqual({ replayed: 2, completed: 0, reservedUsd: 0.015 });
    await expect(resumed.dataforseo(path, [{}])).rejects.toThrow("exceeded");
    expect(request).toHaveBeenCalledTimes(4);
    const claims = store.mock.calls.filter(([type]) => type === "claim");
    expect(JSON.stringify(claims)).not.toMatch(/example|clinic|placeholder|secret/);
    expect(ledger.stats().reservedUsd).toBe(0.02);
    expect(String(request.mock.calls[0][0])).toBe("https://api.dataforseo.com" + path);
    expect(request.mock.calls[1][0]).toBe(accountUrl);
    expect(String(request.mock.calls[2][0])).toBe("https://api.hunter.io/v2/email-verifier?email=example%40clinic.test");
    expect(store.mock.calls[1][1].p_cost).toBe(2000);
    expect(fingerprint(["one", "two"])).not.toBe(fingerprint(["two", "one"]));
  });

  it("only requests published contacts, strips extra data and replays the same lookup", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(account(1.5)).mockResolvedValueOnce(Response.json({
      data: { score: 93, verification: { status: "valid" }, sources: [], phone_number: "private" },
    }));
    const store = database();
    const api = providers(settings, exampleConfig, checkpoints(store, date, {}, 500000), request);
    const result = await api.brain.find(owner);
    expect(await api.brain.find(owner)).toEqual(result);
    expect(JSON.stringify(result)).not.toContain("private");
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][0]).toBe(accountUrl);
    expect(String(request.mock.calls[1][0])).toMatch(/^https:\/\/api\.hunter\.io\/v2\/email-finder\/found\?.*verification_status=valid/);
    expect(JSON.stringify(store.mock.calls)).not.toContain(settings.HUNTER_API_KEY);
  });

  it("defaults to no Hunter even if a key is present and can screen without credentials", async () => {
    const config = serverSettings.parse({ ...settings, SALES_HUNTER_MODE: undefined });
    expect(config.SALES_HUNTER_MODE).toBe("off");
    expect(config).not.toHaveProperty("HUNTER_API_KEY");
    expect(serverSettings.parse({ ...config, SALES_VERIFICATION_MICROS: undefined,
      SALES_FINDER_MICROS: undefined, HUNTER_API_KEY: undefined })).toEqual(config);
    expect(serverSettings.safeParse({ ...settings, SALES_HUNTER_MODE: "paid" }).success).toBe(false);
    expect(serverSettings.safeParse({ ...settings, HUNTER_API_KEY: undefined }).success).toBe(false);
    const request = vi.fn<typeof fetch>();
    const store = database();
    const api = providers(config, exampleConfig, checkpoints(store, date, {}, 500000), request);
    await expect(api.brain.find(owner)).rejects.toThrow("disabled");
    const sample = exampleProviders();
    const batch = await collectResearch(exampleConfig, { ...sample, brain: api.brain, verify: api.verify });
    expect(batch.counts.sites).toBe(5);
    expect(batch.counts.owners).toBeGreaterThan(0);
    expect(batch.counts.measured).toBe(0);
    expect(batch.issues.get("juniper-therapy.example")).toMatchObject({ outcome: "deferred", reason: "Mailbox checks disabled" });
    expect(researchDecisions(batch, exampleConfig.campaign).some(row => row.draft)).toBe(false);
    const missing = agentExample(async () => ({ action: "inspect", indices: [0] }));
    const next = await collectResearch(exampleConfig, { ...missing.ports, brain: { ...api.brain, decide: missing.ports.brain!.decide } });
    expect(next.issues.get("juniper-therapy.example")?.reason).toContain("lookup disabled");
    expect(missing.events).not.toContain("choose contact source");
    expect(store).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ["paid plan", () => account(20,"Growth")], ["credit packs", () => account(20,"Free",100)],
    ["empty", () => account(0)], ["wrong balance", () => account(70)], ["split pools", () =>
      Response.json({ data: { plan_name:"Free", requests:{ searches:{ remaining:50 } } } })],
    ["denied", () => new Response("",{status:403})], ["timeout", () => { throw Error("secret"); }],
  ] as const)("holds lookups on %s without sending the prospect to Hunter", async (_reason, get) => {
    const request = vi.fn<typeof fetch>().mockImplementation(async () => get());
    const store = database();
    const api = providers(settings, exampleConfig, checkpoints(store, date, {}, 500000), request);
    await expect(api.brain.find(owner)).rejects.toThrow("insufficient or unconfirmed");
    await expect(api.verify("ada@example.test")).rejects.toThrow("insufficient or unconfirmed");
    expect(request.mock.calls.map(([url]) => url)).toEqual([accountUrl,accountUrl]);
    expect(request.mock.calls[0][1]).toMatchObject({ redirect: "error", method: "GET", cache: "no-store" });
    expect(JSON.stringify(store.mock.calls)).not.toMatch(/private|example|secret|Brooks/);
  });

  it("reserves room for verification and rechecks a changed account before sending an address", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(account(1))
      .mockResolvedValueOnce(account(1.5)).mockResolvedValueOnce(Response.json({data:null}))
      .mockResolvedValueOnce(account(0.49));
    const api = providers(settings, exampleConfig, checkpoints(database(), date, {}, 500000), request);
    await expect(api.brain.find(owner)).rejects.toThrow("insufficient");
    await api.brain.find({ ...owner, first_name:"Mary" });
    await expect(api.verify("mary@example.test")).rejects.toThrow("insufficient");
    expect(request.mock.calls.map(([url]) => url)).toEqual([accountUrl, accountUrl,
      expect.stringContaining("/email-finder/found?"), accountUrl]);
  });

  it("resumes after a process interruption between two grid points without repurchasing any completed step", async () => {
    const store = database();
    const choose: Deliberate = async q => q.task === "write"
      ? { angle: "ai", action: "ai", opening: "" }
      : q.canFindEmail ? { action: "find", indices: [] } : { action: "inspect", indices: [0] };
    const fixture = agentExample(choose);
    const base = fixture.ports;
    const purchases: string[] = [];
    const original = base.brain!;
    async function work(crash: boolean) {
      const ledger = checkpoints(store, date, exampleConfig, 500000);
      const spend: typeof ledger.step = (kind, input, micros, fn) => ledger.step(kind, input, micros, async () => {
        purchases.push(fingerprint([kind, input]));
        return fn();
      });
      let point = 0;
      const batch = await collectResearch(exampleConfig, {
        ...base,
        apify: (payload, params) => spend("apify", payload, 250000, () => base.apify(payload, params)),
        verify: email => spend("verify", email, 10000, () => base.verify(email)),
        brain: {
          decide: q => spend("eve", q, 5000, () => original.decide(q)),
          find: q => spend("find", q, 15000, () => original.find(q)),
        },
        async dataforseo(endpoint, tasks) {
          if (crash && ++point === 5) throw new StopResearch("interrupted");
          return spend("dataforseo", [endpoint,tasks], 5000, async () => ({
            ...await base.dataforseo(endpoint, tasks) as object, cost: 0.002,
          }));
        },
      });
      return { decision: researchDecisions(batch, exampleConfig.campaign)[0], ...ledger.stats() };
    }
    await expect(work(true)).rejects.toThrow("interrupted");
    const first = purchases.length;
    expect(first).toBe(9);
    const resumed = await work(false);
    expect(resumed.replayed).toBe(first);
    expect(resumed.decision.outcome).toBe("eligible");
    expect(resumed.decision.draft?.variables.observations).toContain("ChatGPT");
    expect(new Set(purchases).size).toBe(purchases.length);
    expect(purchases).toHaveLength(19);
    expect((await work(false)).completed).toBe(0);
  });

  it("fails closed on malformed receipts, changed dates and insufficient remaining funds", async () => {
    const perform = vi.fn(async () => ({ complete:true }));
    await expect(checkpoints(async () => ({}), date, {}, 5000).step("eve", 1, 1, perform)).rejects.toThrow();
    expect(perform).not.toHaveBeenCalled();
    let now = date;
    const worker = checkpoints(database(), date, {}, 5000, () => now);
    await worker.step("eve", 1, 5000, perform);
    await expect(worker.step("eve", 2, 1, perform)).rejects.toThrow("exhausted");
    now = "2001-09-01";
    await expect(worker.step("eve", 1, 5000, perform)).rejects.toThrow("date changed");
    expect(perform).toHaveBeenCalledTimes(1);
  });
});

describe("Public screening without contact providers", () => {
  const env = {
    SALES_RESEARCH_DATE: date, SALES_MAX_USD: "0.05", SALES_RESEARCH_ENABLED: "true",
    SALES_DEV_SECRET: "dev-placeholder", SALES_MAP_SOURCE: "dataforseo",
    DATAFORSEO_LOGIN: "example", DATAFORSEO_PASSWORD: "private-example",
  };
  const domain = "juniper-therapy.example";
  const office = {
    type: "maps_search", title: "Juniper Therapy Group", domain, category: "Physical therapist",
    rating: { rating_type: "Max5", value: 4.9, votes_count: 184 }, latitude: 43.2, longitude: -71.54,
    address_info: { country_code: "US", city: "Concord", region: "NH", address: "123 Main Street" },
    place_id: "example-0",
  };
  const listing = { status_code: 20000, cost: 0.002,
    tasks: [{ status_code: 20000, result: [{ type: "maps", items: [office] }] }] };
  function harness() {
    const base = exampleProviders();
    const read = vi.fn(base.readPage);
    const request = vi.fn<typeof fetch>().mockImplementation(async url => {
      if (url === "https://api.dataforseo.com" + path) return Response.json(listing);
      if (String(url).startsWith("https://npiregistry.cms.hhs.gov/api/?"))
        return Response.json({ results: [], result_count: 0 });
      throw new Error("Unexpected provider");
    });
    const checkpoint = database();
    const exclusions = vi.fn(base.exclusions);
    const connect = vi.fn(() => ({ checkpoint, exclusions }));
    const run = (override = {}) => screenPractices({ ...env, ...override }, read, connect, request);
    const receipts = () => checkpoint.mock.calls.flatMap(([action, input]) =>
      action === "finish" ? [input.p_result] : []);
    return { run, read, request, connect, exclusions, receipts, checkpoint };
  }

  it("screens a published owner, replays both sources and keeps only the evidence links in the private decision", async () => {
    const { run, request, receipts, checkpoint } = harness();
    const stats = await run();
    expect(stats).toMatchObject({ listings: 1, owners: 1, published: 1, verified: 0, measured: 0,
      reasons: { "Published owner address needs verification": 1 }, reservedUsd: 0.005 });
    expect(JSON.stringify(stats)).not.toMatch(/juniper|leah|@/i);
    expect(receipts()).toContainEqual(expect.objectContaining({
      domain, outcome: "deferred", evidence: expect.objectContaining({
        ownerProfile: "https://" + domain + "/team/leah-brooks", publishedAddress: true,
        pages: expect.arrayContaining(["https://" + domain + "/careers"]),
      }),
    }));
    expect(JSON.stringify(receipts())).not.toMatch(/@|<main>|private-example|dev-placeholder/);
    expect(checkpoint.mock.calls.filter(([a]) => a === "claim").map(([, p]) => p.p_kind))
      .toEqual(["dataforseo", ...Array(6).fill("decision")]);
    expect(await run()).toMatchObject({ replayed: 7, completed: 0 });
    expect(request.mock.calls.map(([url]) => new URL(String(url)).hostname))
      .toEqual(["api.dataforseo.com", "npiregistry.cms.hhs.gov"]);
  });

  it("retains a practice without guessing an address or starting a finder", async () => {
    const { run, read, request } = harness();
    const base = exampleProviders();
    read.mockImplementation(async (url, host) => {
      const page = await base.readPage(url, host);
      return { url, html: page.html.replace(/<a href="mailto:.*?<\/a>/, "") };
    });
    expect(await run()).toMatchObject({ owners: 1, published: 0, verified: 0, measured: 0,
      reasons: { "Direct owner address needed": 1 } });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("drops contact evidence if a suppression is added during the run", async () => {
    const { run, exclusions, receipts } = harness();
    exclusions.mockResolvedValueOnce({ clients: [], optedOut: [], alreadyContacted: [] })
      .mockResolvedValueOnce({ clients: [], optedOut: ["leah@" + domain], alreadyContacted: [] });
    expect(await run()).toMatchObject({ owners: 0, published: 0, reasons: { "Opted out": 1 } });
    expect(JSON.stringify(receipts())).not.toMatch(/leah|ownerProfile/);
  });

  it("refuses mixed or production configurations and stops before paid calls on inaccessible exclusions or pause", async () => {
    const h = harness();
    for (const override of [{ SALES_RESEARCH_ENABLED: "false" }, { SALES_EVE_MOCK: "true" }, { VERCEL_TARGET_ENV: "production" },
      { VERCEL_ENV: "production" }, { SALES_MAP_SOURCE: "apify" }, { SALES_APIFY_CONTACTS: "on" },
      { SALES_HUNTER_MODE: "free" }, { SALES_PUBLIC_CONTACT_SEARCH: "on" }])
      await expect(h.run(override)).rejects.toThrow("Dev settings");
    expect(h.connect).not.toHaveBeenCalled();
    h.exclusions.mockResolvedValueOnce(null);
    await expect(h.run()).rejects.toThrow("Exclusion");
    h.checkpoint.mockRejectedValueOnce(new Error("paused"));
    await expect(h.run()).rejects.toThrow("Checkpoint");
    expect(h.request).not.toHaveBeenCalled();
    expect(h.read).not.toHaveBeenCalled();
  });

  it("honors a pause between public page reads", async () => {
    const h = harness();
    const base = exampleProviders();
    h.read.mockImplementationOnce(async (url, host) => {
      h.checkpoint.mockRejectedValueOnce(new Error("paused"));
      return base.readPage(url, host);
    });
    await expect(h.run()).rejects.toThrow("Checkpoint");
    expect(h.read).toHaveBeenCalledTimes(1);
    expect(h.request).toHaveBeenCalledTimes(1);
  });

  it("makes agent, verifier, organic and grid tools unavailable even with leftover credentials", async () => {
    const { request, checkpoint } = harness();
    const parsed = screenSettings.parse({ ...env, APIFY_TOKEN: "old", HUNTER_API_KEY: "old", SALES_EVE_BEARER: "old" });
    for (const field of ["APIFY_TOKEN", "HUNTER_API_KEY", "SALES_EVE_BEARER"]) expect(parsed).not.toHaveProperty(field);
    const api = screenProviders(parsed, checkpoints(checkpoint, date, {}, 50000), request);
    expect(api).not.toHaveProperty("brain");
    expect(api).not.toHaveProperty("contacts");
    await expect(api.apify()).rejects.toThrow("Unavailable");
    await expect(api.verify()).rejects.toThrow("Unavailable");
    await expect(api.dataforseo(path, [{ keyword: "physical therapy near me", depth: 100 }])).rejects.toThrow("Unavailable");
    await expect(api.dataforseo("/v3/serp/google/organic/live/advanced", [{}])).rejects.toThrow("Unavailable");
    expect(request).not.toHaveBeenCalled();
  });
});
