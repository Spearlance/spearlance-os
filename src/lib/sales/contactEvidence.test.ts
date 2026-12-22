import { describe, expect, it } from "vitest";
import { contactEvidence, registryProfile } from "./contactEvidence";

const domain = "juniper.example";
const page = (path: string, html: string) => ({ url: "https://" + domain + path, html });
const short = page("/leah-b/", '<h1>Our Team</h1><h3>Dr. Leah B. PT, DPT, CMTPT, Cert.ART</h3>' +
  '<p>Owner | Marketing Director | Physical Therapist</p><p>Personal story.</p>' +
  '<p>Contact Leah by email at <a href="mailto:Leah@juniper.example">leah@juniper.example</a></p>');
const owner = page("/team/leah-brooks", '<h1>Leah Brooks, PT, DPT</h1><p>Owner and physical therapist</p>');
const official = { first: "RORY", last: "GRAY", role: "Chiropractor/Owner", credential: "DC, CSCS, ART", npi: "1234567893" };
const roster = page("/pages/about", '<h2>Meet Our Team</h2>' +
  '<a href="/users/rory-gray-dc-cscs"><h3>Rory Gray</h3><ul><li>DC, CSCS</li></ul></a>');

describe("Public role evidence", () => {
  it("keeps an explicitly identified marketing owner and a published initial without expanding it", () => {
    const other = page("/team/alex-brooks", owner.html.replace("Leah", "Alex"));
    const outcomes = contactEvidence([short, other], domain);
    expect(outcomes).toEqual([
      { first: "Leah", last: "B.", credentials: "PT, DPT, CMTPT, Cert.ART", role: "Owner | Marketing Director | Physical Therapist",
        email: "leah@juniper.example", url: short.url, marketing: true, owner: true },
      { first: "Alex", last: "Brooks", credentials: "PT, DPT", role: "Owner and physical therapist",
        url: other.url, marketing: false, owner: true },
    ]);
  });

  it.each([
    ["Leah B.", "Leah C."], ["Dr. Leah", "Dr. Erin"], ["PT, DPT, CMTPT, Cert.ART", "MBA"],
    ["Owner | ", ""], ["Marketing Director", "Clinical Director"], ["Owner |", "Former owner |"],
    ["<h3>", "<h3 hidden>"], ["<h3>", "<h3>Other Person</h3><h3>"], ["<h3>", "<script><h3>"],
    ["<p>Contact", "<p hidden>Contact"], ["<p>Contact", "<form><p>Contact"], ["<p>Contact", "<footer><p>Contact"],
    ["<p>Contact", '<div class="patient-review"><p>Contact'], ["<a ", "<a hidden "],
    ["mailto:Leah", "mailto:Meg"], ["mailto:Leah", "mailto:info"], ["Leah by email", "Meg by email"],
    ["Personal story.", "Leah B. no longer works here."], ["Personal story.", "Our new owner is Pat."],
    ["juniper.example", "wrong.example"], ["Personal story.", "leah.b@juniper.example"],
  ])("rejects a changed, ambiguous or hidden short profile when %s becomes %s", (from, to) => {
    expect(contactEvidence([{ ...short, html: short.html.replace(from, to) }], domain)).toEqual([]);
  });

  it("never pairs a credentialed name with an unrelated or conflicting address", () => {
    const email = '<a href="mailto:Leah@juniper.example">Email Leah</a>';
    expect(contactEvidence([{ ...owner, html: owner.html + email }], domain)[0].email).toBe("leah@juniper.example");
    for (const html of [email.replace("Email Leah", "Email Sam"), email + "<p>lbrooks@juniper.example</p>",
      email.replace("Leah@", "info@"), email.replace("Leah@", "lee@"), email.replace("Leah@", "leah@other.")])
      expect(contactEvidence([{ ...owner, html: owner.html + html }], domain)).toEqual([]);
    for (const foreign of [page("/about", email), page("/staff", "<p>leah@juniper.example</p>")])
      expect(contactEvidence([owner, foreign], domain)[0].email).toBeUndefined();
    expect(contactEvidence([owner, page("/about", "<p>Leah Brooks retired last spring.</p>")], domain)).toEqual([]);
    expect(contactEvidence([owner, owner], domain)).toEqual([]);
    expect(contactEvidence([owner, short], domain)).toEqual([]);
    expect(contactEvidence([{ ...owner, url: owner.url + "2" }], domain)).toEqual([]);
    expect(contactEvidence([{ ...owner, url: owner.url.replace("/team/", "/services/") }], domain)).toEqual([]);
    expect(contactEvidence([{ ...owner, url: "https://other.example/team/leah-brooks" }], domain)).toEqual([]);
  });

  it("separates executive marketing roles from ownership and excludes clinical directors alone", () => {
    const marketing = page("/our-team/sam-li", "<h1>Sam Li</h1><h2>Director of Digital Marketing</h2>");
    const chief = page("/our-team/lee-x-smith", "<h3>Lee X. Smith, MS., MBA, HFD, Chief Marketing Officer/Community Relations Fitness Program Director</h3>");
    const clinical = page("/team/jo-brooks", "<h3>Jo Brooks, DPT</h3><p>Clinical Director</p>");
    const founder = page("/users/rory-gray-dc-cscs", "<h1>Rory Gray</h1><p>DC, CSCS</p><p>Dr. Rory Gray is the founder and clinic director of our practice. Other info.</p>");
    expect(contactEvidence([marketing, chief, clinical, founder], domain)).toMatchObject([
      { first: "Sam", marketing: true, owner: false },
      { first: "Lee", last: "Smith", marketing: true, owner: false },
      { first: "Rory", credentials: "DC, CSCS", role: "founder and clinic director", marketing: false, owner: false },
    ]);
  });

  it("treats founding history as a lead only when confirmed on the current staff page", () => {
    const about = page("/about-us", "<p>In 2003, Anna Wells, DPT started Juniper Therapy in town.</p>");
    const staff = page("/staff/", "<h3>Anna Wells</h3><p>DPT, COMT</p><p>Anna founded Juniper Therapy in 2003.</p>");
    expect(contactEvidence([about, staff], domain)).toMatchObject([{ first: "Anna", last: "Wells", owner: false, role: "Founder" }]);
    expect(contactEvidence([about], domain)).toEqual([]);
    expect(contactEvidence([staff], domain)).toEqual([]);
    expect(contactEvidence([about, { ...staff, html: staff.html.replace("2003", "2009") }], domain)).toEqual([]);
  });
});

describe("Registry and practice directory cross-check", () => {
  it("links a published clinic director and founder to explicit registry ownership without using an unrelated address", () => {
    const bio = page("/users/rory-gray-dc-cscs", "<h1>Rory Gray</h1><p>DC, CSCS</p>" +
      "<p>Dr. Rory Gray is the founder and clinic director of this practice.</p><p>rory@juniper.example</p>");
    expect(registryProfile([bio, roster], domain, official)).toEqual({
      first: "Rory", last: "Gray", role: official.role, owner: true, marketing: false,
      credentials: "DC, CSCS", url: bio.url, email: "rory@juniper.example",
    });
    expect(registryProfile([bio], domain, { ...official, credential: "DPT" })).toBeUndefined();
    expect(registryProfile([bio], domain, { ...official, first: "Roy" })).toBeUndefined();
  });
  it("requires a unique, visible, matching name, professional designation and linked profile", () => {
    expect(registryProfile([roster], domain, official)).toEqual({
      first: "Rory", last: "Gray", role: official.role, owner: true, marketing: false,
      credentials: "DC, CSCS", url: roster.url,
    });
    for (const change of [{ last: "Green" }, { role: "Officer" }, { role: "Former Owner" }, { credential: "DPT" }, { credential: "" }])
      expect(registryProfile([roster], domain, { ...official, ...change })).toBeUndefined();
    expect(registryProfile([roster, roster], domain, official)).toBeUndefined();
    expect(registryProfile([roster, page("/team", "<p>Rory Gray retired.</p>")], domain, official)).toBeUndefined();
    expect(registryProfile([roster, page("/team/rory-gray", "<h1>Rory Gray</h1><p>Retired</p>")], domain, official)).toBeUndefined();
  });
  it.each([
    ["<a ", "<a hidden "], ["<a ", "<a download "], ["<h3>", "<h3 hidden>"],
    ["<a ", '<base href="https://other.example"><a '], ["<a ", '<div class="testimonial"><a '],
    ["Rory Gray", "Rory Cole"], ["DC, CSCS", "DPT, CSCS"], ["rory-gray", "rory-black"],
    ["DC, CSCS", "Retired"], ["<ul>", "</a><ul>"], ["/users/", "https://other.example/users/"],
  ])("discards untrusted or incomplete proof after %s changes to %s", (from, to) => {
    expect(registryProfile([{ ...roster, html: roster.html.replace(from, to) }], domain, official)).toBeUndefined();
  });
});
