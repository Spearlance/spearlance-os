import { describe, expect, it, vi } from "vitest";
import { exampleConfig, exampleProviders } from "./campaignExample";
import { collectResearch, researchDecisions } from "./runDiscovery";
import { planInstantlyImport } from "./outreach";

const run = async (overrides: Partial<ReturnType<typeof exampleProviders>> = {}) =>
  collectResearch(exampleConfig, { ...exampleProviders(), ...overrides });

describe("end-to-end research replay", () => {
  it("screens before paid checks, keeps evidence private and never approves a prospect", async () => {
    const ports = exampleProviders();
    const readPage = vi.spyOn(ports, "readPage");
    const verify = vi.spyOn(ports, "verify");
    const scan = vi.spyOn(ports, "dataforseo");
    const batch = await run(ports);
    expect(batch.counts).toEqual({ listings: 8, sites: 5, owners: 4, verified: 3, measured: 3 });
    expect(readPage.mock.calls.every(([url]) => !/harbor|southridge|brookfield/.test(url))).toBe(true);
    expect(verify).toHaveBeenCalledTimes(4);
    expect(scan).toHaveBeenCalledTimes(39);
    const decisions = researchDecisions(batch, exampleConfig.campaign);
    const ready = decisions.filter(row => row.outcome === "eligible");
    expect(ready).toHaveLength(2);
    for (const row of ready) {
      expect(row.prospect).toMatchObject({ verified: false, stage: "research", report_url: "" });
      expect(row.prospect.evidence).toMatch(/Hunter .*valid/);
      expect(row.prospect.evidence.match(/Maps \|/g)).toHaveLength(9);
      expect(JSON.stringify(row.draft)).not.toMatch(/Hunter|\.example|https:|credential|maps_search/);
    }
    expect(decisions[2].reason).toContain("No measured search gap");
  });

  it("blocks paid calls when paused, unavailable or out of capacity and surfaces an empty market", async () => {
    const ports = exampleProviders();
    const discovery = vi.spyOn(ports, "apify");
    await expect(collectResearch({ ...exampleConfig, campaign: { ...exampleConfig.campaign, paused: true } }, ports))
      .rejects.toThrow("Inactive");
    await expect(run({ ...ports, exclusions: async () => null })).rejects.toThrow("Exclusion");
    expect(discovery).not.toHaveBeenCalled();
    await expect(run({ apify: async () => [] })).rejects.toThrow("No usable listings");
    const noRoom = await run({ hasCapacity: () => false });
    expect(noRoom.counts.sites).toBe(0);
    expect(noRoom.counts.measured).toBe(0);
  });

  it("prevents spending on ambiguous offices, mismatched mailboxes and suppressed addresses", async () => {
    const ports = exampleProviders();
    const discovery = await ports.apify({}, {}) as Record<string, unknown>[];
    const site = vi.spyOn(ports, "readPage");
    const scans = vi.spyOn(ports, "dataforseo");
    const batch = await run({ ...ports, apify: async () => [...discovery, { ...discovery[0], placeId: "other-office" }],
      exclusions: async () => ({ clients: [], optedOut: ["evan@oakbend-pt.example"], alreadyContacted: [] }),
      verify: async email => ({ data: { ...(await ports.verify(email) as { data: object }).data, email: "another@clinic.example" } }) });
    expect(batch.issues.get("juniper-therapy.example")?.reason).toContain("Multiple offices");
    expect(site.mock.calls.some(([url]) => url.includes("juniper"))).toBe(false);
    expect(batch.issues.get("oakbend-pt.example")?.reason).toBe("Opted out");
    expect(scans).not.toHaveBeenCalled();
  });

  it("keeps failed searches out of drafts and rechecks exclusions before producing any plan", async () => {
    let checks = 0;
    const ports = exampleProviders();
    let count = 0;
    const batch = await run({ ...ports,
      dataforseo: async (...args) => ++count === 1 ? {} : ports.dataforseo(...args),
      exclusions: async () => ({ ...(await ports.exclusions())!, optedOut: ++checks === 1
        ? ["southridge.example"] : ["southridge.example", "oakbend-pt.example"] }),
    });
    const decisions = researchDecisions(batch, exampleConfig.campaign);
    expect(decisions[0]).toMatchObject({ outcome: "deferred", reason: "Search measurements incomplete" });
    expect(decisions[1].reason).toBe("Opted out");
    expect(planInstantlyImport(decisions).leads).toHaveLength(0);
    let calls = 0;
    await expect(run({ date: () => calls++ ? "2026-01-16" : "2026-01-15" })).rejects.toThrow("Refresh");
  });
});
