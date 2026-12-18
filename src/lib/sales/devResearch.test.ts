// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { devResearch } from "../../../scripts/sales/devResearch";
import { locationsFromGrid } from "./locations";
import { blankProspect, type Prospect } from "./types";

const project = "zlljsdaxsggkasvympku";
const secret = "sb_secret_fixture_only";
const id = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const on = [{ enabled: true }];
const row: Prospect = {
  ...blankProspect, company: "Juniper Therapy", domain: "juniper.test", industry: "Physical therapy",
  first_name: "Leah", email: "leah@juniper.test", expert: "Leah Brooks", credentials: "DPT, Owner",
  expert_url: "https://www.juniper.test/team/leah-brooks", market: "Concord, NH", rating: 4.9, reviews: 184,
  scale: "14 clinicians", growth: "Hiring a PT", keyword: "physical therapy near me",
  checked_on: new Date().toISOString().slice(0, 10), maps: "1,4,8,9,10,3,X,11,13",
  map_coordinates: locationsFromGrid(43.2, -71.54, 1400), organic: 8, mentions: 0, prompts: 5,
  evidence: "Sources", opportunity: "Low rankings", recommendation: "Update PT page", proof: "A case study.",
};
const jwt = (role: string, ref = project) => "header." + Buffer.from(JSON.stringify({ role, ref })).toString("base64url") + ".sig";

function mock(...responses: unknown[]) {
  return vi.fn<typeof fetch>(async () => {
    const next = responses.shift();
    if (next === undefined) throw new Error("Unexpected request");
    return next instanceof Response ? next : Response.json(next);
  });
}

describe("Dev-only research storage", () => {
  it("refuses public, malformed and wrong-project JWTs before connecting", () => {
    const fetcher = mock();
    for (const key of ["", "sb_publishable_x", "bad.jwt.token", jwt("anon"), jwt("service_role", "elsewhere")])
      expect(() => devResearch(key, fetcher)).toThrow("server key");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("pins legacy server requests to Dev and continues short keyset pages to exhaustion", async () => {
    const key = jwt("service_role");
    const fetcher = mock(on,
      [{ id, domain: "old.test", website_url: "https://www.firm.test/services", primary_contact_email: "PT@Firm.test" }],
      [{ id: second, domain: null, website_url: null, primary_contact_email: "staff@other.test" }], [],
      [{ id, stage: "research", domain: "prior.test", email: "" }],
      [{ id: second, stage: "suppressed", domain: "stop.test", email: "no@stop.test" }], []);
    expect(await devResearch(key, fetcher).exclusions()).toEqual({
      clients: ["old.test", "firm.test", "pt@firm.test", "staff@other.test"],
      alreadyContacted: ["prior.test"], optedOut: ["stop.test", "no@stop.test"],
    });
    for (const [url, options] of fetcher.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/zlljsdaxsggkasvympku\.supabase\.co\/rest\/v1\//);
      expect(options).toMatchObject({ method: "GET", redirect: "error", headers: { apikey: key, Authorization: "Bearer " + key } });
    }
    expect(fetcher.mock.calls[2][0]).toContain("clients?select=id,domain,website_url,primary_contact_email&order=id.asc&limit=500&id=gt." + id);
    expect(fetcher.mock.calls[5][0]).toContain("sales_prospects?select=id,domain,email,stage&order=id.asc&limit=500&id=gt." + id);
  });

  it("fails closed on a missing flag, malformed rows, pagination failure and transport errors", async () => {
    const record = { id, stage: "closed", domain: "prior.test", email: "" };
    for (const fetcher of [
      mock([]), mock([{ enabled: false }]), mock([{ enabled: "true" }]),
      mock(on, [], [{ id, stage: "suppressed", domain: "stop.test" }]),
      mock(on, [], [record], [record]), mock(on, [], [record], new Response(secret, { status: 403 })),
      mock(on, null), mock(on, [], [], [{ enabled: false }]),
    ]) {
      await expect(devResearch(secret, fetcher).save(row)).rejects.toThrow(/Dev/);
      expect(fetcher.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
    }
  });

  it("does a fresh check for aliases and email conflicts before each insert", async () => {
    for (const fresh of [
      [[{ id, domain: null, website_url: "https://south.juniper.test/", primary_contact_email: null }], [], []],
      [[], [{ id, stage: "suppressed", domain: "other.test", email: row.email }], []],
      [[], [{ id, stage: "research", domain: "juniper.test", email: "" }], []],
    ]) {
      const fetcher = mock(on, [], [], on, ...fresh);
      const db = devResearch(secret, fetcher);
      await db.exclusions();
      await expect(db.save(row)).rejects.toThrow(/client|Opted out|already contacted/);
      expect(fetcher.mock.calls.every(([, options]) => options?.method === "GET")).toBe(true);
    }
  });

  it("inserts only unverified research, never an approval, ID or extra field", async () => {
    const fetcher = mock(on, [], [], on, new Response(null, { status: 201 }));
    const input = { ...row, id, privateNote: "Do not store" };
    const saving = devResearch(secret, fetcher).save(input);
    input.stage = "approved";
    await saving;
    const [url, options] = fetcher.mock.calls[4];
    expect(url).toBe("https://" + project + ".supabase.co/rest/v1/sales_prospects");
    expect(options).toMatchObject({ method: "POST", redirect: "error" });
    expect(options?.headers).toEqual({ apikey: secret, Prefer: "return=minimal", "Content-Type": "application/json" });
    expect(JSON.parse(String(options?.body))).toEqual(row);
  });

  it("rejects unsafe or incomplete research and never updates a duplicate", async () => {
    const fetcher = mock(on, [], [], on, new Response("private", { status: 409 }));
    const db = devResearch(secret, fetcher);
    for (const patch of [
      { verified: true }, { stage: "approved" as const }, { report_url: "https://reports.test/" },
      { email: "owner@other.test" }, { expert_url: "https://other.test/" }, { proof: "" },
      { recommendation: "" }, { evidence: "" }, { map_coordinates: "" }, { credentials: "" },
      { first_name: "Other" }, { rating: null },
    ]) await expect(db.save({ ...row, ...patch })).rejects.toThrow("Invalid");
    expect(fetcher).not.toHaveBeenCalled();
    await expect(db.save(row)).rejects.toThrow("Dev research insert failed");
    expect(fetcher.mock.calls.map(([, options]) => options?.method)).toEqual(["GET", "GET", "GET", "GET", "POST"]);
  });
});
