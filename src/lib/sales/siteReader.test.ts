// @vitest-environment node
import { EventEmitter } from "node:events";
import type { LookupAddress } from "node:dns";
import type { RequestOptions } from "node:https";
import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readSitePage } from "../../../scripts/sales/siteReader";

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), get: vi.fn() }));
vi.mock("node:dns", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ get: mocks.get }));

type Reply = { status?: number; headers?: Record<string, string>; text?: string; ips?: string[] };
const replies: Reply[] = [];
const pages: string[] = [];
const robots = (text: string): Reply => ({ headers: { "content-type": "text/plain" }, text });
const redirect = (location: string): Reply => ({ status: 301, headers: { location } });

beforeEach(() => {
  vi.resetAllMocks();
  replies.length = pages.length = 0;
  mocks.get.mockImplementation((url: URL, options: RequestOptions, respond: (response: Readable) => void) => {
    const request = new EventEmitter();
    const { status = 200, headers, text = "", ips = ["93.184.216.34"] } = replies.shift()!;
    mocks.lookup.mockImplementationOnce((host, opts, callback: (error: null, ips: LookupAddress[]) => void) =>
      callback(null, ips.map(address => ({ address, family: 4 }))));
    queueMicrotask(() => options.lookup!(url.hostname, { family: 4 }, (error, ip) => {
      if (error) return request.emit("error", error);
      expect(ip).toEqual(ips[0]);
      pages.push(url.href);
      respond(Object.assign(Readable.from([Buffer.from(text)]), {
        statusCode: status, headers: headers ?? { "content-type": "text/html; charset=utf-8" }, complete: true,
      }));
    }));
    return request;
  });
});

describe("public practice site reader", () => {
  it("uses HTTPS with socket-level address checks, one deadline and cached robots rules", async () => {
    replies.push(robots("User-agent: *\nDisallow: /admin\nDisallow: /*?"), redirect("/team"), { text: "Team" });
    expect(await readSitePage("https://clinic.test/", "clinic.test")).toEqual({ url: "https://clinic.test/team", html: "Team" });
    expect(pages).toEqual(["https://clinic.test/robots.txt", "https://clinic.test/", "https://clinic.test/team"]);
    expect(mocks.lookup).toHaveBeenCalledTimes(3);
    expect(mocks.lookup).toHaveBeenCalledWith("clinic.test.", { family: 4, all: true }, expect.any(Function));
    const first = mocks.get.mock.calls[0][1];
    expect(first).toMatchObject({ agent: false, rejectUnauthorized: true, family: 4, signal: expect.any(AbortSignal) });
    expect(mocks.get.mock.calls[2][1].signal).toBe(first.signal);
    expect(first.headers).not.toHaveProperty("Cookie");
  });

  it("rejects unsuitable targets before network access", async () => {
    for (const url of ["http://clinic.test", "https://user:secret@clinic.test/", "https://other.clinic.test/",
      "https://clinic.test:8443", "https://clinic.test/team?ref=x", "https://clinic.test/patient-portal/",
      "https://127.1/", "https://[::1]/", "https://clinic.test.other.test/"]) {
      await expect(readSitePage(url, "clinic.test")).rejects.toThrow();
    }
    await expect(readSitePage("https://127.1/", "127.1")).rejects.toThrow();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("blocks non-public DNS answers, even in a mixed set or after an earlier public answer", async () => {
    for (const address of ["127.0.0.1", "10.0.0.1", "100.64.1.1", "169.254.169.254", "172.31.255.1",
      "192.168.1.1", "198.18.1.1", "192.0.2.1", "224.0.0.1", "::ffff:127.0.0.1"]) {
      replies.push({ ips: ["93.184.216.34", address] });
      await expect(readSitePage("https://mixed.test/", "mixed.test")).rejects.toThrow("public website");
    }
    replies.push({ status: 404 }, { ips: ["127.0.0.1"] });
    await expect(readSitePage("https://change.test/", "change.test")).rejects.toThrow("public website");
    expect(pages).toEqual(["https://change.test/robots.txt"]);
  });

  it("enforces robots rules again on redirects and fails closed on unavailable policies", async () => {
    replies.push(robots("User-agent: Other\nDisallow: /\nUser-agent: *\nDisallow: /other\nUser-agent: SpearlanceResearch\nDisallow: /te*m$"),
      redirect("/team"));
    await expect(readSitePage("https://rules.test/", "rules.test")).rejects.toThrow("disallowed");
    replies.push({ status: 503 });
    await expect(readSitePage("https://offline.test/", "offline.test")).rejects.toThrow("Unsupported");
    expect(pages).toEqual(["https://rules.test/robots.txt", "https://rules.test/", "https://offline.test/robots.txt"]);
  });

  it("limits same-site redirects and rejects cross-site redirects for policy and page", async () => {
    replies.push(redirect("https://another.test/robots.txt"), { status: 404 }, redirect("https://another.test/"),
      { status: 410 }, ...Array(4).fill(redirect("/team")));
    await expect(readSitePage("https://policy.test/", "policy.test")).rejects.toThrow("robots redirect");
    await expect(readSitePage("https://page.test/", "page.test")).rejects.toThrow("URL");
    await expect(readSitePage("https://loop.test/", "loop.test")).rejects.toThrow("Too many");
    expect(pages.some(url => url.includes("another.test"))).toBe(false);
  });

  it("rejects non-HTML, compressed or oversized responses, including unknown-length bodies", async () => {
    replies.push({ status: 404 });
    const invalid: Reply[] = [
      { headers: { "content-type": "application/json" } },
      { headers: { "content-type": "text/html", "content-encoding": "gzip" } },
      { headers: { "content-type": "text/html", "content-length": "1500001" } },
      { text: "a".repeat(1_500_001) },
    ];
    for (const response of invalid) {
      replies.push(response);
      await expect(readSitePage("https://size.test/", "size.test")).rejects.toThrow();
    }
  });
});
