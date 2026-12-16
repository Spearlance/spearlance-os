// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { agentExample } from "./agentExample";
import { BudgetExhausted, collectResearch, researchDecisions, type DiscoveryPorts } from "./runDiscovery";
import { exampleConfig } from "./campaignExample";
import type { Deliberate } from "./salesBrain";
import { eveClient } from "../../../scripts/sales/eve";
import { devResearch } from "../../../scripts/sales/devResearch";
import { planInstantlyImport } from "./outreach";

const simulate: Deliberate = async request => {
  if (request.task === "write") return { angle: "organic", action: "organic", opening: "" };
  return request.canFindEmail ? { action: "find", indices: [] } : { action: "inspect", indices: [0] };
};
const run = async (ports: DiscoveryPorts) =>
  researchDecisions(await collectResearch(exampleConfig, ports), exampleConfig.campaign)[0];

describe("Eve decisions within the qualification rules", () => {
  it("reads another page, matches a source, verifies, measures and restores the selected email", async () => {
    const decide = vi.fn(simulate);
    const { ports, events } = agentExample(decide);
    const row = await run(ports);
    expect(row.outcome).toBe("eligible");
    expect(row.prospect).toMatchObject({ verified: false, stage: "research", report_url: "" });
    expect(row.prospect.evidence).toContain("Hunter Email Finder");
    expect(row.draft?.variables.observations).toContain("#8");
    expect(events.slice(6)).toEqual(["choose page", "page /team/leah-brooks", "choose contact source",
      "find published address", "verify address", "choose finding"]);
    expect(JSON.stringify(decide.mock.calls)).not.toMatch(/mailto|@|hunter|<main>|[.]example/i);
    expect(planInstantlyImport([row]).leads[0].custom_variables).toEqual(row.draft?.variables);
  });

  it.each([
    { action: "inspect", indices: [9] }, { action: "inspect", indices: [0,0] },
    { action: "inspect", indices: [0], url: "https://untrusted.example" },
    { action: "find", indices: [] }, { action: "hold", indices: [] },
  ])("rejects invalid instructions or a premature finder request %#", async result => {
    const { ports, events } = agentExample(async () => result);
    const row = await run(ports);
    expect(row.outcome).toBe("deferred");
    expect(row.draft).toBeUndefined();
    expect(events.at(-1)).toBe("choose page");
  });

  it("stops at a newly excluded address and never hands an unsafe selection to a sender", async () => {
    const { ports, events } = agentExample(simulate);
    ports.exclusions = async () => ({ clients: [], optedOut: ["leah.brooks@juniper-therapy.example"], alreadyContacted: [] });
    expect((await run(ports)).reason).toBe("Opted out");
    expect(events).not.toContain("verify address");
    const bad = agentExample(async task => task.task === "write"
      ? { angle: "organic", action: "organic", opening: "You lost $30,000." } : simulate(task));
    const row = await run(bad.ports);
    expect(row.outcome).toBe("deferred");
    expect(planInstantlyImport([row]).leads).toHaveLength(0);
    expect(row.draft).toBeUndefined();
  });

  it("holds if the budget runs out during editing", async () => {
    const { ports } = agentExample(async task => {
      if (task.task === "write") throw new BudgetExhausted();
      return simulate(task);
    });
    expect(await run(ports)).toMatchObject({ outcome: "deferred", reason: "Research limit reached" });
  });
});

describe("private Eve and Supabase transports", () => {
  const task = { task: "research", company: "Sample", market: "Concord, NH",
    reason: "Missing owner", paths: ["/team"], canFindEmail: false } as const;
  const bearer = "abc".repeat(16);
  const session = () => Response.json({ ok: true, sessionId: "abc", deliveryId: "d1" });
  const reply = (id: string) => new Response(JSON.stringify({facts:[
    {type:"delivery.consumed",data:{deliveryId:"d1",turnId:"one"}},
    {type:"content.completed",scope:{turnId:"other"},data:{phase:"reply",value:"unsafe"}},
    {type:"content.completed",scope:{turnId:"one"},data:{phase:"reply",value:'{"action":"hold","indices":[]}'}},
    {type:"delivery.settled",data:{deliveryId:id}},
  ]}));
  it("only accepts the matching delivery and turn, even on a stream without a final newline", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(session()).mockResolvedValueOnce(reply("d1"))
      .mockResolvedValueOnce(session()).mockResolvedValueOnce(reply("other"));
    const ask = eveClient("https://agent.example", bearer, request);
    await expect(ask({ ...task, paths: ["/team"] })).resolves.toEqual({action:"hold",indices:[]});
    await expect(ask({ ...task, paths: ["/team"] })).rejects.toThrow("Sales Eve");
    expect(request.mock.calls[0][1]?.headers).toMatchObject({ "X-Sales-Eve-Mode":"model" });
    expect(request.mock.calls[0][1]?.redirect).toBe("error");
    expect(() => eveClient("http://agent.example", bearer, request)).toThrow();
    expect(() => eveClient("https://eve.example/redirect", bearer, request)).toThrow();
  });

  it("checks the Dev flag for each RPC, including resumption", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([{ enabled:true }]))
      .mockResolvedValueOnce(Response.json({ status:"pending", reserved:500 }))
      .mockResolvedValueOnce(Response.json([{ enabled:false }]));
    const db = devResearch("sb_secret_example",request);
    await expect(db.checkpoint("claim",{})).resolves.toMatchObject({status:"pending"});
    await expect(db.checkpoint("finish",{})).rejects.toThrow("disabled");
    expect(request.mock.calls[1][0]).toBe("https://zlljsdaxsggkasvympku.supabase.co/rest/v1/rpc/sales_research_claim");
    expect(request.mock.calls[1][1]).toMatchObject({redirect:"error",method:"POST"});
    expect(request).toHaveBeenCalledTimes(3);
  });
});
