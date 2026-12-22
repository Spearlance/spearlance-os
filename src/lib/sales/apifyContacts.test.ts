// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { apifyContacts, apifyContactMicros } from "../../../scripts/sales/apifyContacts";
import { checkpoints } from "../../../scripts/sales/checkpoints";
import { BudgetExhausted, StopResearch } from "./runDiscovery";

const day = "2026-12-17";
const person = { domain: "juniper.example", first_name: "Leah", last_name: "Brooks" };
const address = "leah@juniper.example";
const lead = {
  status: "lead", first_name: "LEAH", last_name: "Brooks", job_title: "Founder/Owner",
  input_company: person.domain, company_domain: person.domain, email_status: "verified", email: address,
};
const pom = {
  email: address, status: "valid", isValidSyntax: true, isFreeProvider: false, isDisposable: false,
  mxFound: true, isRole: false, isCatchAll: false, smtpCode: 250, reason: "mailbox_exists",
  checkedAt: day + "T00:12:53Z",
};
const pnda = {
  email: address, status: "valid", syntaxValid: true, mxFound: true, disposable: false,
  roleAccount: false, freeProvider: false, catchAll: false, smtpConnected: true, deliverable: true,
  fullInbox: false, disabled: false, smtpCode: null,
};

function client(responses: unknown[], limit = 100000) {
  const rows = new Map<unknown, unknown>();
  let reserved = 0;
  const rpc = vi.fn(async (action: "claim" | "finish", args: Record<string, unknown>) => {
    const key = args.p_key;
    if (action === "finish") {
      rows.set(key, args.p_result);
      return { status: "done" };
    }
    if (rows.has(key)) return { reserved, status: rows.get(key) ? "done" : "pending", result: rows.get(key) };
    if (reserved + Number(args.p_micros) > limit) return { reserved, status: "budget" };
    reserved += Number(args.p_micros);
    rows.set(key, null);
    return { reserved, status: "claimed" };
  });
  const request = vi.fn<typeof fetch>(async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    if (next instanceof Response) return next;
    return Response.json(next);
  });
  const restart = (utc = day) => apifyContacts("test-secret", checkpoints(rpc, utc, {}, limit, () => utc), request, () => utc);
  return { api: restart(), restart, request, rpc, rows };
}

describe("Apify contact research", () => {
  it("sends only a company to the finder, caps every run and checkpoints only the selected result", async () => {
    const other = { ...lead, first_name: "Ella", email: "ella@juniper.example" };
    const ctx = client([[other, { ...lead, linkedin_url: "private" }], [{ ...pom, smtpMessage: "private" }], [pnda]]);
    for (const api of [ctx.api, ctx.restart()]) {
      expect(await api.find(person)).toBe(address);
      expect(await api.verify(address)).toEqual({ ok: true, source: "Apify PomLabs + PNDA | valid | " + day });
    }
    expect(ctx.request).toHaveBeenCalledTimes(3);
    const actors = ["getprospect~decision-maker-finder", "pomlabs~email-verifier", "pnda~email-verifier"];
    const costs = [30000, 5000, 10000];
    expect(apifyContactMicros).toBe(45000);
    ctx.request.mock.calls.forEach(([url, options], i) => {
      const parsed = new URL(String(url));
      expect(parsed.origin + parsed.pathname).toBe("https://api.apify.com/v2/actors/" + actors[i] + "/run-sync-get-dataset-items");
      expect(parsed.searchParams.get("maxTotalChargeUsd")).toBe(String(costs[i] / 1e6));
      expect(parsed.searchParams.get("restartOnError")).toBe("false");
      expect(parsed.searchParams.get("limit")).toBe(i === 0 ? "6" : "2");
      expect(parsed.href).not.toMatch(/secret|juniper|private|linkedin|smtpMessage/i);
      expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { Authorization: "Bearer test-secret" } });
      const input = JSON.parse(String(options?.body));
      if (!i) {
        expect(input).toMatchObject({ companies: [person.domain], maxPerCompany: 5, maxResults: 5, emailMode: "verified" });
        expect(input.jobTitles).toContain("owner");
        expect(options?.body).not.toMatch(/leah|brooks/i);
      } else {
        expect(input).toMatchObject({ emails: [address], checkCatchAll: true });
        if (i === 1) expect(input.smtpCheck).toBe(true);
      }
    });
    const claims = ctx.rpc.mock.calls.filter(([action]) => action === "claim").slice(0, 3).map(([, args]) => args);
    expect(claims.map(r => r.p_kind)).toEqual(["apify", "verify", "apify"]);
    expect(claims.map(r => r.p_micros)).toEqual(costs);
    expect(JSON.stringify(claims)).not.toMatch(/juniper|leah|brooks/i);
    expect(JSON.stringify([...ctx.rows.values()])).not.toMatch(/ella|private|secret|brooks|founder|smtpMessage/i);
  });

  it("requires one current exact name and domain match, rejecting ambiguity and generic contacts", async () => {
    for (const bad of [
      { first_name: "Elle" }, { last_name: "Stone" }, { company_domain: "parent.example" },
      { input_company: "elsewhere.example" }, { job_title: "Former owner" }, { job_title: "Director of PT" },
      { email: "office@juniper.example" }, { email: "leah@unrelated.example" }, { email_status: "guessed" },
      { status: "no_match" }, { email: undefined },
    ]) expect(await client([[{ ...lead, ...bad }]]).api.find(person)).toBeNull();
    expect(await client([[lead, { ...lead, email: "lbrooks@juniper.example" }]]).api.find(person)).toBeNull();
    expect(await client([[lead, { ...lead, last_name: "Stone" }]]).api.find(person)).toBeNull();
    const { api, request } = client([]);
    expect(await api.find({ ...person, domain: "juniper.example/path" })).toBeNull();
    expect(await api.find({ ...person, last_name: "B" })).toBeNull();
    expect(await api.verify("not an email")).toMatchObject({ ok: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps disagreement, catch-all, unknown and rejected outcomes distinct", async () => {
    const cases = [
      [pom, { ...pnda, status: "invalid", deliverable: false }, "Mailbox checks disagree"],
      [{ ...pom, isCatchAll: true, status: "catch_all" }, { ...pnda, status: "catch-all" }, "Catch-all domain"],
      [{ ...pom, status: "unknown" }, { ...pnda, status: "unknown" }, "Mailbox verification inconclusive"],
      [{ ...pom, status: "invalid" }, { ...pnda, status: "invalid" }, "Mailbox rejected"],
    ];
    for (const [first, second, reason] of cases) {
      const { api, request } = client([[first], [second]]);
      expect(await api.verify(address)).toEqual({ ok: false, reason });
      expect(request).toHaveBeenCalledTimes(2);
    }
  });

  it("rejects stale, partial, malformed, mismatched and contradictory rows from either provider", async () => {
    const other = "else@juniper.example";
    const mismatches = [{ email: other }, { mxFound: false }, { smtpCode: 550 },
      { checkedAt: "2026-12-16T23:59:59Z" }, { checkedAt: "2026-12-18T00:00:00Z" }];
    for (const patch of [...mismatches, { checkedAt: undefined }, { isCatchAll: null },
      { isRole: true }, { isFreeProvider: true }, { isDisposable: true }, { smtpCode: null }])
      expect(await client([[{ ...pom, ...patch }], [pnda]]).api.verify(address)).toMatchObject({ ok: false });
    for (const patch of [...mismatches, { smtpConnected: false }, { deliverable: null }, { disabled: true },
      { roleAccount: true }, { fullInbox: true }, { disposable: true }, { freeProvider: true }, { catchAll: true }])
      expect(await client([[pom], [{ ...pnda, ...patch }]]).api.verify(address)).toMatchObject({ ok: false });
    for (const raw of [[], [pnda, pnda], { data: { status: "valid", email: address } }, [pom]])
      expect(await client([[pom], raw]).api.verify(address)).toMatchObject({ ok: false });
  });

  it("checks receipts on restart and never retries an uncertain expense or exceeds the budget", async () => {
    const stopped = client([[pom]], 10000);
    await expect(stopped.api.verify(address)).rejects.toBeInstanceOf(BudgetExhausted);
    expect(stopped.request).toHaveBeenCalledTimes(1);
    for (const error of [new Error("test-secret"), new Response("test-secret", { status: 302 })]) {
      const ctx = client([[pom], error]);
      await expect(ctx.api.verify(address)).rejects.toThrow("Contact provider unavailable");
      await expect(ctx.restart().verify(address)).rejects.toThrow("Unresolved");
      expect(ctx.request).toHaveBeenCalledTimes(2);
    }
    const ctx = client([[pom], [pnda]]);
    await ctx.api.verify(address);
    const [a, b] = ctx.rows.keys();
    ctx.rows.set(a, ctx.rows.get(b));
    await expect(ctx.restart().verify(address)).rejects.toBeInstanceOf(StopResearch);
    expect(ctx.request).toHaveBeenCalledTimes(2);
  });

  it("keeps unfinished claims stable across midnight but never reuses another day's result", async () => {
    const ctx = client([[pom], [pnda]]);
    await ctx.api.verify(address);
    await expect(ctx.restart("2026-12-18").verify(address)).rejects.toThrow("Contact receipt");
    const claims = ctx.rpc.mock.calls.filter(([action]) => action === "claim").map(([, args]) => args);
    expect(claims[0].p_key).toEqual(claims[2].p_key);
    expect(ctx.request).toHaveBeenCalledTimes(2);
    const pending = client([new Error("unknown")]);
    await expect(pending.api.find(person)).rejects.toBeInstanceOf(StopResearch);
    await expect(pending.restart("2026-12-18").find(person)).rejects.toThrow("Unresolved");
    expect(pending.request).toHaveBeenCalledTimes(1);
  });
});
