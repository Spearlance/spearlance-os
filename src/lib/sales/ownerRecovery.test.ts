import { describe, expect, it, vi } from "vitest";
import { findExpertEvidence } from "./expertEvidence";
import { recoverOwner } from "./ownerRecovery";

const domain = "juniper.example";
const page = (path: string, html: string) => ({ url: "https://" + domain + path, html });
const home = page("/", "<p>We have 7 licensed physical therapists.</p>");
const owner = page("/team/leah-brooks", "<h1>Leah Brooks, PT, DPT</h1><p>Owner</p>");
const jobs = page("/careers", "<p>We are hiring a physical therapist.</p>");
const service = page("/services/physical-therapy", "<h1>Physical Therapy</h1>");
const input = { domain, industry: "Physical therapy", minClinicians: 5, pages: [home, owner, jobs, service] };
const source = { domain: "directory.example", uri: "https://directory.example/provider?token=private",
  last_seen_on: "2026-01-01", still_on_page: true };
const data = { first_name: "Leah", last_name: "Brooks", domain, email: "Leah.Brooks@juniper.example",
  score: 94, provenance: "found", accept_all: false, verification: { status: "valid" },
  sources: [source], phone_number: "unused detail" };

describe("Recovery of the current practice owner's professional address", () => {
  it("requests one exact name after all other checks and retains only the necessary evidence", async () => {
    const finder = vi.fn(async () => ({ data }));
    expect(findExpertEvidence(input).ok).toBe(false);
    const result = await recoverOwner(input, finder);
    expect(finder).toHaveBeenCalledExactlyOnceWith({ domain, first_name: "Leah", last_name: "Brooks" });
    expect(result).toMatchObject({ ok: true, email: "leah.brooks@juniper.example", expert: "Leah Brooks",
      expert_url: owner.url, serviceUrl: service.url, credentials: "PT, DPT, Owner" });
    if (result.ok === false) throw new Error(result.reason);
    expect(result.evidence).toContain("Hunter Email Finder | found | 94 | directory.example | 2026-01-01");
    for (const item of input.pages) expect(result.evidence).toContain(item.url);
    expect(JSON.stringify(result)).not.toMatch(/token|private|unused detail|published email|verified/i);
  });

  it.each([
    "<h1>Leah Brooks</h1><p>PT, DPT</p><p>Physical Therapist &amp; Owner</p>",
    "<h1>Dr. Leah Brooks DPT | Practice Owner</h1>",
    "<h1>Leah Brooks, DPT</h1><p>Owner/Physical Therapist</p>",
    "<h2>Leah Brooks, DPT</h2><p>Owner</p>",
    owner.html,
  ])("prefers a direct email from a named office biography %s", async html => {
    const finder = vi.fn();
    const bio = { ...owner, html: html + '<a href="mailto:lbrooks@juniper.example">Email Leah</a>' };
    expect(await recoverOwner({ ...input, pages: [home, bio, jobs, service] }, finder))
      .toMatchObject({ ok: true, email: "lbrooks@juniper.example", evidence: expect.stringContaining("published email") });
    expect(finder).not.toHaveBeenCalled();
  });

  it("rejects incomplete, conflicting or non-current evidence before buying contact data", async () => {
    const finder = vi.fn();
    const badBio = (html: string) => [home, { ...owner, html }, jobs, service];
    for (const pages of [
      ...input.pages.map(p => input.pages.filter(q => p !== q)),
      badBio(owner.html.replace("Leah Brooks", "Leah Taylor")),
      badBio(owner.html.replace("PT, DPT", "PhD")),
      badBio(owner.html.replace("Owner", "Founder")),
      badBio(owner.html.replace("Owner", "Former owner")),
      badBio(owner.html + "<h2>Retired</h2>"),
      badBio(owner.html + "<p>Now the owner is Sam Smith.</p>"),
      badBio(owner.html + "<p>leah@other.example</p>"),
      badBio(owner.html + "<p>lbrooks@juniper.example</p><p>leah@juniper.example</p>"),
      badBio(owner.html + "<p>sam@juniper.example</p>"),
      [...input.pages, page("/team/jane-smith", "<h1>Jane Smith, DPT</h1><p>Owner</p>")],
      [...input.pages, page("/about", "<p>Dr. Sam Cole is our owner.</p>")],
      [...input.pages, page("/about", "<p>Leah Brooks retired in January.</p>")],
      [home, { ...owner, url: "https://other.example/team/leah-brooks" }, jobs, service],
      [home, owner, jobs, page("/services/physical-therapy", "<h1>Physical Therapy in Salem</h1>")],
    ]) expect((await recoverOwner({ ...input, pages }, finder)).ok).toBe(false);
    expect((await recoverOwner({ ...input, industry: "Commercial engineering" }, finder)).ok).toBe(false);
    expect((await recoverOwner({ ...input, minClinicians: 8 }, finder)).ok).toBe(false);
    expect(finder).not.toHaveBeenCalled();
  });

  it("holds mismatches, invalid mailboxes, inferred addresses, and missing or withdrawn sources", async () => {
    for (const mismatch of [
      { email: "office@juniper.example" }, { email: "leah@other.example" }, { email: "sam@juniper.example" },
      { domain: "other.example" }, { last_name: "Taylor" }, { first_name: "Lee" }, { accept_all: true },
      { score: 89 }, { score: null }, { provenance: "inferred" }, { provenance: "previously_found" },
      { position: "Former owner" },
      { provenance: undefined }, { verification: { status: "invalid" } }, { sources: [] },
      { sources: [{ ...source, still_on_page: false }] }, { sources: [{ ...source, domain: "wrong.example" }] },
      { sources: [{ ...source, uri: "javascript:alert(1)" }] }, { sources: [{ ...source, last_seen_on: "bogus" }] },
    ]) {
      const result = await recoverOwner(input, async () => ({ data: { ...data, ...mismatch } }));
      expect(result).toMatchObject({ ok: false, hold: true });
    }
  });

  it("passes provider failures to the worker without a retry", async () => {
    const finder = vi.fn(async () => { throw Error("Stop research"); });
    await expect(recoverOwner(input, finder)).rejects.toThrow("Stop research");
    expect(finder).toHaveBeenCalledOnce();
  });
});
