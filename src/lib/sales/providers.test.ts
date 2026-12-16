// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyLedger, providers, serverSettings } from "../../../scripts/sales/providers";
import { exampleConfig } from "./campaignExample";

const settings = {
  SALES_DEV_SECRET: "placeholder", DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "example-secret",
  SALES_MAP_SOURCE: "apify" as const, APIFY_TOKEN: "placeholder", HUNTER_API_KEY: "example-key",
  SALES_VERIFICATION_MICROS: 10000, SALES_MAX_USD: 1, SALES_STATE_DIR: "unused",
};
const date = new Date().toISOString().slice(0, 10);
const path = "/v3/serp/google/maps/live/advanced";
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "discovery-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe("server-only research calls", () => {
  it("does not permit duplicate daily claims or a budget above five dollars", () => {
    expect(serverSettings.safeParse({ ...settings, SALES_MAX_USD: "5.01" }).success).toBe(false);
    expect(serverSettings.safeParse({ ...settings, APIFY_TOKEN: undefined }).success).toBe(false);
    expect(() => dailyLedger(dir, date, 5000001)).toThrow();
    const ledger = dailyLedger(dir, date, 1000000);
    expect(() => dailyLedger(dir, date, 1000000)).toThrow();
    expect(() => ledger.reserve("bad", 0)).toThrow();
    expect(() => ledger.reserve("large", 1000001)).toThrow();
    expect(ledger.total()).toBe(0);
  });

  it("preflights discovery plus a whole scan and never follows redirects or retries", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("", { status: 302 }));
    const ledger = dailyLedger(dir, date, 340000);
    const api = providers(settings, exampleConfig, ledger, request);
    await expect(api.dataforseo("/v3/other", [{}])).rejects.toThrow();
    await expect(api.dataforseo(path, [{}, {}])).rejects.toThrow();
    await expect(api.apify({}, { maxTotalChargeUsd: "55" })).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await expect(api.apify({}, { maxTotalChargeUsd: "0.25" })).rejects.toThrow("Provider unavailable");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]?.redirect).toBe("error");
    expect(ledger.total()).toBe(250000);
    expect(() => providers(settings, exampleConfig, ledger, request)).toThrow("Insufficient");
  });

  it("records actual search costs and rejects an unexpected charge without logging contact data", async () => {
    const response = (cost: number) => Response.json({ status_code: 20000, tasks: [{ status_code: 20000 }], cost });
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response(0.002))
      .mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(response(0.10));
    const ledger = dailyLedger(dir, date, 500000);
    const api = providers(settings, exampleConfig, ledger, request);
    await api.dataforseo(path, [{ keyword: "clinic" }]);
    await api.verify("example@clinic.test");
    await expect(api.dataforseo(path, [{}])).rejects.toThrow("exceeded");
    const content = readFileSync(join(dir, "discovery-" + date + ".jsonl"), "utf8");
    expect(content).toContain('"costUsd":0.002');
    expect(content).not.toMatch(/example|clinic|placeholder|secret/);
    expect(ledger.total()).toBe(20000);
    expect(String(request.mock.calls[0][0])).toBe("https://api.dataforseo.com" + path);
    expect(String(request.mock.calls[1][0])).toBe("https://api.hunter.io/v2/email-verifier?email=example%40clinic.test");
  });
});
