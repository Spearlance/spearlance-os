// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { exampleConfig, exampleProviders } from "./campaignExample";
import { type ContactResearch, selectOwner } from "./decisionMaker";
import { collectResearch, researchDecisions, type DiscoveryPorts } from "./runDiscovery";
import { planInstantlyImport } from "./outreach";
import { researchLinks } from "./expertEvidence";

const domain = "juniper-therapy.example";
const page = (path: string, html: string) => ({ url: "https://" + domain + path, html });
const bio = page("/leah-b/", '<h1>Our Team</h1><h3>Dr. Leah B. PT, DPT</h3>' +
  '<p>Owner | Marketing Director | Physical Therapist</p>' +
  '<p>Contact Leah by email at <a href="mailto:leah@' + domain + '">leah@' + domain + '</a></p>');
const official = { first: "LEAH", last: "BROOKS", npi: "1234567893", role: "Chiropractor/Owner", credential: "DC, CSCS" };
const card = page("/about", '<a href="/users/leah-brooks-dc-cscs"><h3>Leah Brooks</h3><ul><li>DC, CSCS</li></ul></a>');
const fit = [page("/", "<p>Our team includes 12 licensed physical therapists</p>"),
  page("/careers", "<p>We are hiring a physical therapist.</p>"),
  page("/physical-therapy", "<h1>Physical Therapy</h1>")];
const select = (pages: typeof fit, result: typeof official | null = null) =>
  selectOwner({ domain, industry: "Physical therapy", pages, minClinicians: 5 }, result);

async function fixture() {
  const base = exampleProviders();
  const [one] = await base.apify({}, {}) as Record<string, unknown>[];
  const contacts = {
    npi: vi.fn<ContactResearch["npi"]>().mockResolvedValue(null),
    find: vi.fn<ContactResearch["find"]>().mockResolvedValue("leah@" + domain),
    verify: vi.fn<ContactResearch["verify"]>().mockResolvedValue({ ok: true,
      source: "Apify PomLabs + PNDA | valid | " + base.date() }),
  };
  const scan = vi.fn(base.dataforseo);
  const ports: DiscoveryPorts = { ...base, verify: vi.fn().mockRejectedValue(new Error("legacy")),
    contacts, apify: async () => [{ ...one, street: "11 Main St" }], dataforseo: scan };
  return { contacts, ports, scan, base };
}

describe("Owner and marketing responsibility", () => {
  it("follows owner cards on staff indexes, never isolated first-name links or off-site pages", () => {
    const links = Array.from({ length: 20 }, (_, i) => '<a href="/team/member-' + i + '">Staff</a>').join("");
    const directory = page("/team", links +
      '<figure><a href="/leah-b/">Leah B.</a><figcaption>Owner</figcaption></figure>' +
      '<figure hidden><a href="/liz-b/">Liz B.</a>Owner</figure>');
    expect(researchLinks(directory)[0]).toBe(bio.url);
    expect(researchLinks(page("/", directory.html))).not.toContain(bio.url);
    expect(researchLinks(directory)).not.toContain("https://" + domain + "/liz-b/");
    expect(researchLinks(page("/team", '<a href="https://other.example/leah-b/">Leah</a>'))).toEqual([]);
  });

  it("chooses one clinical owner who directs marketing and holds competing claims", () => {
    const other = page("/team/sam-li", "<h1>Sam Li, DPT</h1><p>Owner</p>");
    expect(select([...fit, other, bio])).toMatchObject({ ok: true, email: "leah@" + domain });
    const competing = { ...other, html: other.html.replace("Owner", "Owner | Marketing Director") };
    expect(select([...fit, competing, bio])).toMatchObject({ ok: false, hold: true });
    expect(select([...fit, bio], { ...official, first: "Sam", last: "Li" })).toMatchObject({
      ok: false, reason: "Conflicting owner evidence",
    });
    expect(select([...fit, { ...bio, html: bio.html.replace("Owner | ", "") }])).toMatchObject({ ok: false });
    expect(select([bio])).toMatchObject({ ok: false, hold: true, reason: expect.stringContaining("team size") });
  });

  it("counts distinct credentialed captions without adding duplicate entries or assistants", () => {
    const caption = (name: string) => "<figure><figcaption>Dr. " + name + " PT, DPT</figcaption></figure>";
    const names = ["Leah B.", "Anna W.", "Jane C.", "Fred T."].map(caption).join("");
    const check = (last: string) => select([...fit.slice(1), bio, page("/our-team", names + last)]);
    expect(check(caption("Leah B.")).ok).toBe(false);
    expect(check(caption("Jim K.").replace("PT, DPT", "PTA")).ok).toBe(false);
    expect(check(caption("Jim K."))).toMatchObject({ ok: true, facts: { scale: expect.stringContaining("5 distinct") } });
  });

  it("requires both the matched office registry and the named clinical staff card", () => {
    expect(select([...fit, card]).ok).toBe(false);
    expect(select(fit, official).ok).toBe(false);
    expect(select([...fit, card], official)).toMatchObject({ ok: true, facts: {
      first_name: "Leah", evidence: expect.stringContaining("CMS NPI | 1234567893"),
    } });
  });

  it("checks the published address first and keeps evidence out of the email", async () => {
    const { ports, contacts } = await fixture();
    const batch = await collectResearch(exampleConfig, ports);
    expect(contacts.find).not.toHaveBeenCalled();
    expect(ports.verify).not.toHaveBeenCalled();
    expect(contacts.verify).toHaveBeenCalledWith("leah@" + domain);
    const [row] = researchDecisions(batch, exampleConfig.campaign);
    expect(row.outcome).toBe("eligible");
    expect(row.prospect.evidence).toContain("Apify PomLabs + PNDA");
    expect(row.prospect.evidence).not.toContain("Hunter");
    expect(JSON.stringify(row.draft)).not.toMatch(/PomLabs|PNDA|Hunter|NPI|Apify/);
    expect(row.prospect.verified).toBe(false);
  });

  it("uses a confirmed owner only, replays the verification gate and honors opt-outs", async () => {
    const { ports, contacts, base, scan } = await fixture();
    ports.readPage = async (url, host) => {
      if (url.endsWith("/team/leah-brooks")) return card;
      return base.readPage(url, host);
    };
    contacts.npi.mockResolvedValue(official);
    ports.exclusions = async () => ({ clients: [], optedOut: ["leah@" + domain], alreadyContacted: [] });
    const batch = await collectResearch(exampleConfig, ports);
    expect(contacts.npi).toHaveBeenCalledWith(expect.objectContaining({ street: "11 Main St", website: domain }));
    expect(contacts.find).toHaveBeenCalledWith({ domain, first_name: "Leah", last_name: "Brooks" });
    expect(batch.issues.get(domain)?.reason).toBe("Opted out");
    expect(contacts.verify).not.toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
    ports.exclusions = base.exclusions;
    contacts.find.mockResolvedValue("leah@elsewhere.example");
    const wrong = await collectResearch(exampleConfig, ports);
    expect(wrong.issues.get(domain)?.reason).toBe("No matching direct business email");
    expect(contacts.verify).not.toHaveBeenCalled();
    contacts.find.mockResolvedValue("leah@" + domain);
    const pass = await collectResearch(exampleConfig, ports);
    const evidence = pass.snapshot.research.get(domain)?.prospect.evidence;
    expect(evidence).toContain("CMS NPI");
    expect(evidence).toContain("GetProspect");
    expect(evidence).toContain("Apify PomLabs + PNDA");
  });

  it.each(["Catch-all domain", "Mailbox checks disagree", "Mailbox verification inconclusive", "Mailbox rejected"])(
    "holds before paid search or a draft for %s", async reason => {
      const { ports, contacts, scan } = await fixture();
      contacts.verify.mockResolvedValue({ ok: false, reason });
      const result = await collectResearch(exampleConfig, ports);
      expect(result.issues.get(domain)).toEqual({ outcome: "deferred", reason });
      expect(ports.verify).not.toHaveBeenCalled();
      expect(scan).not.toHaveBeenCalled();
      expect(planInstantlyImport(researchDecisions(result, exampleConfig.campaign)).leads).toEqual([]);
    });
});
