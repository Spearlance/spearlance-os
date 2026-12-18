import { describe, expect, it } from "vitest";
import { findExpertEvidence, listsCity, researchLinks, type SitePage } from "./expertEvidence";

const domain = "juniper.example";
const page = (path: string, body: string): SitePage =>
  ({ url: "https://" + domain + path, html: "<main>" + body + "</main>" });
const home = page("/", "<p>Our team includes 14 licensed physical therapists.</p>");
const owner = page("/team/leah-brooks", `
  <h1>Leah Brooks, PT, DPT</h1><p>Owner and physical therapist</p>
  <a href="mailto:Leah&#64;juniper.example">Email Leah</a>`);
const hiring = page("/careers", "<h1>Careers</h1><p>We are hiring a full-time physical therapist.</p>");
const service = page("/services/physical-therapy", "<h1>Physical Therapy</h1>");
const input = { domain, industry: "Physical therapy", minClinicians: 10, pages: [home, owner, hiring, service] };

describe("Public practice research", () => {
  it("ranks and deduplicates research links, leaving room for each kind of evidence", () => {
    const paths = ["/services", ...Array.from({ length: 20 }, (_, i) => "/team/doctor-" + i),
      "/team", "/team", "/careers", "/services/physical-therapy"];
    const links = researchLinks(page("/", paths.map(p => '<a href="' + p + '">Read</a>').join("")));
    expect(links).toHaveLength(8);
    expect(links.slice(0, 5)).toEqual(["/team/doctor-0", "/careers", "/services/physical-therapy", "/team", "/services"]
      .map(path => "https://juniper.example" + path));
  });

  it("does not follow redirects in markup, attachments, private, external or unlisted routes", () => {
    const paths = ["https://other.example/team", "http://juniper.example/team", "//staff.juniper.example/about",
      "/team/%70atient", "/about?next=other", "/team#jane", "/patient-portal/services", "/team/intake",
      "https://juniper.example:8443/about", "https://staff@juniper.example/team", "/team/resume.pdf",
      "/account/team", "/blog/about", "/logout", "/team/private", "tel:123", "javascript:about"];
    expect(researchLinks(page("/", paths.map(p => '<a href="' + p + '">Read</a>').join("") +
      '<a hidden href="/team">Team</a><a download href="/about">About</a>'))).toEqual([]);
    expect(researchLinks(page("/", '<base href="https://other.example/"><a href="/careers">Work</a>'))).toEqual([]);
    expect(researchLinks(page("/team/", '<a href="leah-brooks/">Bio</a>'))).toEqual([owner.url + "/"]);
  });

  it("keeps traceable published facts and no other page text", () => {
    const pages = [...input.pages, page("/team", "<p>Unrelated details about a visitor.</p>")];
    const result = findExpertEvidence({ ...input, pages });
    expect(result).toMatchObject({ ok: true, expert: "Leah Brooks", first_name: "Leah",
      credentials: "PT, DPT, Owner and physical therapist", expert_url: owner.url, email: "leah@juniper.example",
      scale: "Our team includes 14 licensed physical therapists", serviceUrl: service.url });
    if (result.ok === false) throw Error(result.reason);
    for (const p of input.pages) expect(result.evidence).toContain(p.url);
    expect(JSON.stringify(result)).not.toMatch(/visitor|revenue|license verified/i);
  });

  it.each([
    ["Owner and physical therapist", "Staff physical therapist"],
    ["Owner and physical therapist", "Former owner"],
    ["PT, DPT", "MBA"], ["Leah Brooks", "Leah Black"],
    ["mailto:Leah", "mailto:info"], ["mailto:Leah", "mailto:Meg"], ["juniper.example", "other.example"],
    ["<a ", "<a hidden "], ["<a ", '<a style="display:none" '], ["<a ", '<a aria-hidden="true" '],
    ["<a ", "<footer><a "], ["<a ", "<form><a "], ["<a ", "<script><a "],
    ["<a ", '<div class="testimonials"><a '],
    ["<a ", '<a href="mailto:lbrooks@juniper.example">Contact</a><a '],
    ["<h1>", "<h1>Team</h1><h1>"],
  ])("does not assume the owner, credentials or direct email when %s changes to %s", (from, to) => {
    const profile = { ...owner, html: owner.html.replace(from, to) };
    expect(findExpertEvidence({ ...input, pages: [home, profile, hiring, service] }).ok).toBe(false);
  });

  it("matches a visible city in addresses or local service headings without using unrelated mentions", () => {
    const match = (s: string) => listsCity([page("/", s)], "Concord");
    expect(match("<footer>123 Main Street, Concord, NH 03301</footer>")).toBe(true);
    expect(match("<address>123 Main Street<br>Concord NH 03301</address>")).toBe(true);
    expect(match("<h1>Physical Therapy in Concord</h1>")).toBe(true);
    expect(match("<address>123 Concord St, Manchester, NH</address>")).toBe(false);
    expect(match("<footer>East Concord, NH</footer>")).toBe(false);
    expect(match("<footer>Concordia, KS</footer>")).toBe(false);
    expect(match('<section class="patient-stories"><p>Concord, NH</p></section>')).toBe(false);
    expect(match("<div hidden>Concord, NH</div><form>Concord, NH</form>")).toBe(false);
    expect(match("<nav><p>Concord, NH</p></nav>")).toBe(false);
    expect(listsCity([home, { url: "https://other.example/", html: "<h1>Concord Physical Therapy</h1>" }], "Concord")).toBe(false);
    const address = [page("/", "<footer>123 Main Street, Concord, NH 03301</footer>")];
    expect(listsCity(address, "Concord", "NH")).toBe(true);
    expect(listsCity(address, "Concord", "CA")).toBe(false);
    expect(listsCity(address, "Concord", ".*")).toBe(false);
  });

  it("requires one matching office heading even if every page carries the same local footer", () => {
    const footer = "<footer>123 Main Street, Concord, NH 03301</footer>";
    const other = page("/manchester/physical-therapy", "<h1>Physical Therapy in Manchester, NH</h1>" + footer);
    const match = page("/concord/physical-therapy", "<h1>Physical Therapy in Concord, NH</h1>" + footer);
    const wrongState = page("/physical-therapy-ca", "<h1>Physical Therapy in Concord, CA</h1>" + footer);
    const check = (...services: SitePage[]) => findExpertEvidence({ ...input, city: "Concord", state: "NH",
      pages: [home, owner, hiring, ...services] });
    expect(listsCity([other], "Concord", "NH")).toBe(true);
    expect(check(other)).toMatchObject({ ok: false, hold: true });
    expect(check(wrongState)).toMatchObject({ ok: false, hold: true });
    expect(check(other, service)).toMatchObject({ ok: false, hold: true });
    expect(check(other, service, match, wrongState)).toMatchObject({ ok: true, serviceUrl: match.url });
    expect(check(match, { ...match, url: match.url + "/" })).toMatchObject({ ok: true, serviceUrl: match.url + "/" });
    expect(check(match, { ...match, url: service.url })).toMatchObject({ ok: false, hold: true });
    expect(check(service, { ...service, url: "https://juniper.example/physiotherapy" })).toMatchObject({ ok: false, hold: true });
    expect(check({ ...service, url: other.url })).toMatchObject({ ok: false, hold: true });
    expect(check(service)).toMatchObject({ ok: true, serviceUrl: service.url });
  });

  it("uses distinct credentialed directory headings when no headcount is published", () => {
    const directory = page("/our-team", `
      <h2><a href="/team/leah-brooks">Leah Brooks, PT, DPT</a></h2>
      <h2>Leah M. Brooks, DPT</h2>
      <h3>Dr. Sam Wu, DPT, OCS</h3>
      <h3>Alex Bly, PT</h3>
      <h3>Ali Doe, PTA</h3>
      <h3 hidden>Rosie Brooks, PT</h3>
      <p>Carl Moss, PT</p>`);
    const batch = { ...input, pages: [directory, owner, hiring, service] };
    expect(findExpertEvidence({ ...batch, minClinicians: 3 })).toMatchObject({
      ok: true, scale: "The team page lists 3 distinct physical therapists.", evidence: expect.stringContaining(directory.url),
    });
    expect(findExpertEvidence({ ...batch, minClinicians: 4 }).ok).toBe(false);
  });

  it("accepts an explicit co-owner on a single biography and a current posted opening", () => {
    const founder = page("/team/dr-leah-m-brooks", `
      <h1>Dr. Leah M. Brooks, PT, DPT, OCS | Co-Owner &amp; CEO</h1><p>Email: leah.brooks@juniper.example</p>`);
    const opening = page("/join-our-team", "<p>We're looking for a physical therapist to join us.</p>");
    expect(findExpertEvidence({ ...input, pages: [home, founder, opening, service] })).toMatchObject({
      ok: true, expert: "Leah M. Brooks", email: "leah.brooks@juniper.example",
    });
  });

  it("holds ambiguous or incomplete evidence and does not mix firms or industries", () => {
    expect(findExpertEvidence({ ...input, industry: "Civil engineering" }).ok).toBe(false);
    expect(findExpertEvidence({ ...input, minClinicians: 15 }).ok).toBe(false);
    expect(findExpertEvidence({ ...input, minClinicians: NaN }).ok).toBe(false);
    for (const bad of [
      [home, owner, hiring, service, owner],
      [home, owner, { ...hiring, url: "https://careers.example/jobs" }, service],
      [home, owner, hiring, { ...service, url: service.url + "?user=123" }],
      [page("/", "<p>We have 14 years of experience.</p>"), owner, hiring, service],
      [home, owner, hiring, page("/services/physical-therapy", "<h1>Speech Therapy</h1>")],
      [home, owner, page("/careers", "<p>We are hiring a physical therapist assistant.</p>"), service],
      [home, owner, page("/careers", "<p>We are not hiring a physical therapist.</p>"), service],
      [home, owner, page("/careers", hiring.html + "<p>Position filled.</p>"), service],
      ...input.pages.map(missing => input.pages.filter(p => p !== missing)),
    ]) expect(findExpertEvidence({ ...input, pages: bad }).ok).toBe(false);
  });
});
