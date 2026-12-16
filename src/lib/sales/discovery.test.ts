import { describe, expect, it } from "vitest";
import { compareDiscovery, normalizeDomain, relatedSites } from "./discovery";
import { blankProspect } from "./types";

function discover(payload: unknown, knownDomains: string[]) {
  return compareDiscovery([payload], knownDomains).map(item => item.prospect);
}

const listing = {
  type: "maps_search", title: "Sample Dental", domain: "www.SampleDental.com",
  category: "Dentist", rank_absolute: 3, rank_group: 2,
  address_info: { city: "Concord", region: "New Hampshire" },
  rating: { rating_type: "Max5", rating_max: null, value: 4.8, votes_count: 132 },
};

function task(...items: unknown[]) {
  return { status_code: 20000, result: [{ type: "maps", keyword: "dentist", items }] };
}

describe("Maps discovery", () => {
  it("keeps related websites separate and flags a suppressed sibling across the whole pipeline", () => {
    const incoming = discover({ status_code: 20000, tasks: [task(
      { ...listing, domain: "south.practice.co.uk" }, { ...listing, domain: "north.practice.co.uk" },
    )] }, ["practice.co.uk"]);
    const suppressed = { domain: "east.practice.co.uk", stage: "suppressed" as const };
    const related = relatedSites([{ domain: "practice.co.uk", stage: "research" }, suppressed], incoming);
    expect(incoming).toHaveLength(2);
    expect(related.get("practice.co.uk")).toEqual(suppressed);
    for (const row of incoming) expect(related.get(row.domain)).toEqual(suppressed);
  });

  it("respects private suffixes, exact duplicates and related sites inside the same import", () => {
    const incoming = ["a.github.io", "b.github.io", "west.b.github.io", "other.com", "www.other.com", "bad site"];
    const related = relatedSites([], incoming.map(domain => ({ domain })));
    expect(related.size).toBe(2);
    expect(related.get("b.github.io")).toEqual({ domain: "west.b.github.io", stage: "import" });
    expect(related.get("west.b.github.io")?.domain).toBe("b.github.io");
  });

  it("prefills only supported fields without assuming audit results or approval", () => {
    const payload = { status_code: 20000, tasks: [task(listing)] };
    expect(discover(payload, [])).toEqual([{
      ...blankProspect,
      company: "Sample Dental", domain: "sampledental.com", industry: "Dentist",
      market: "Concord, New Hampshire", rating: 4.8, reviews: 132,
    }]);
  });

  it("deduplicates across tasks, strips known domains and ignores shared listing sites", () => {
    const sites = ["existing.com", "m.facebook.com", "www.healthgrades.com", "maps.google.com", "bad site"];
    const payload = {
      status_code: 20000,
      tasks: [
        task(null, ...sites.map(domain => ({ ...listing, domain })), listing),
        task({ ...listing, domain: null, url: "https://sampledental.com/south" },
          { ...listing, domain: null, url: "https://www.Second.com/office", rating: null }),
      ],
    };
    const rows = discover(payload, ["https://www.EXISTING.com/office"]);
    expect(rows.map(row => row.domain)).toEqual(["sampledental.com", "second.com"]);
    expect(rows[1]).toMatchObject({ reviews: null, rating: null });
  });

  it("ignores incomplete, failed, non-Maps or malformed responses", () => {
    for (const payload of [null, {}, { status_code: 40100, tasks: [task(listing)] }, {
      status_code: 20000,
      tasks: [null, { ...task(listing), status_code: 20100 }, { status_code: 20000, result: null },
        { status_code: 20000, result: [{ type: "organic", items: [listing] }] },
        task({ ...listing, title: " " }, { ...listing, type: "refinement_chips" })],
    }]) expect(discover(payload, [])).toEqual([]);
  });

  it("keeps zero votes distinct from missing values and discards invalid scales", () => {
    const item = { ...listing, rating: { votes_count: 0, rating_max: 10, value: 4 } };
    expect(discover({ status_code: 20000, tasks: [task(item)] }, [])[0])
      .toMatchObject({ reviews: 0, rating: null });
  });

  it("accepts hostnames or web URLs, rejecting credentials, IPs and invalid names", () => {
    expect(normalizeDomain(" HTTP://WWW.Clinic.co.uk/office?a=1 ")).toBe("clinic.co.uk");
    expect(normalizeDomain("west.clinic.co.uk")).toBe("west.clinic.co.uk");
    for (const invalid of ["", "name@fake.com", "https://a:b@host.com", "127.0.0.1", "http:///host.com",
      "localhost", "foo.local", "name..com", "-name.org", "ftp://test.com", "javascript:alert(1)"]) {
      expect(normalizeDomain(invalid)).toBe("");
    }
  });
});

describe("Comparing discovery exports", () => {
  const place = {
    title: "Fictional Clinic", categoryName: "Physical therapist", website: "https://www.clinic.test/about",
    city: "Concord", state: "NH", totalScore: 4.8, reviewsCount: 156, placeId: "one",
    rank: 1, location: { lat: 10, lng: 11 }, emails: ["office@clinic.test"], reviews: [{ name: "Patient" }],
    stage: "approved", verified: true,
  };
  const person = {
    company_name: "Example Group", company_domain: "clinic.test", industry: "Healthcare",
    company_city: "Boston", company_state: "MA", city: "Concord", state: "NH",
    company_annual_revenue: 4500000, email: "private@clinic.test", first_name: "Sample",
    job_title: "Owner", email_status: "validated",
  };
  const response = { status_code: 20000, tasks: [task({
    ...listing, title: "Other office", domain: "clinic.test", place_id: "two",
    address_info: { city: "Manchester", region: "NH" }, rating: { votes_count: 600 },
  })] };

  it("imports a whole Maps listing without contact, rank, approval or search coordinates", () => {
    expect(discover([place], [])).toEqual([{
      ...blankProspect, company: "Fictional Clinic", domain: "clinic.test", industry: "Physical therapist",
      market: "Concord, NH", reviews: 156, rating: 4.8,
    }]);
  });

  it("matches sources in either order and flags different places without combining office data", () => {
    const files = [[person, person], [place, place], response];
    const expected = [{
      prospect: discover([place], [])[0],
      sources: ["Apify Maps", "DataForSEO Maps", "Leads Finder"], multiplePlaces: true,
    }];
    expect(compareDiscovery(files, [])).toEqual(expected);
    expect(compareDiscovery([...files].reverse(), [])).toEqual(expected);
    expect(compareDiscovery(files, ["https://WWW.CLINIC.test/locations"])).toEqual([]);
    expect(compareDiscovery([[place, place]], [])[0].multiplePlaces).toBe(false);
  });

  it("reads company fields from Leads Finder and normalized records without treating contacts as experts", () => {
    expect(discover([person, { ...person, first_name: "Jane" }], [])).toEqual([{
      ...blankProspect, company: "Example Group", domain: "clinic.test", industry: "Healthcare", market: "Boston, MA",
    }]);
    expect(discover([{
      companyName: "Example Group", companyDomain: "clinic.test", firstName: "Sample", title: "CEO",
      city: "Portsmouth", state: "NH", email: "sample@clinic.test",
    }], [])).toEqual([{ ...blankProspect, company: "Example Group", domain: "clinic.test" }]);
    expect(discover([{ ...person, company_domain: null, company_website: "https://company.test/about" }], [])[0].domain)
      .toBe("company.test");
  });

  it("accepts company-only rows and ignores queue records, placeholders and email-only contacts", () => {
    const company = { company_name: "Test Engineers", domain: "eng.test", city: "Concord", state: "NH" };
    expect(discover([company, { ...company, domain: "other.test", status: "enriched" },
      { ...person, company_name: "Unknown" }, { ...person, company_domain: null },
      { company_name: "Other", email: "sample@other.test" }], []))
      .toEqual([{ ...blankProspect, company: "Test Engineers", domain: "eng.test", market: "Concord, NH" }]);
  });

  it("honors opt-outs across files even when the same business appears on Maps first", () => {
    for (const flags of [{ do_not_contact: true }, { status: "Unsubscribed" }, { stage: "suppressed" }, { opted_out: true }]) {
      const denied = [{ ...person, ...flags }];
      expect(compareDiscovery([response, [place], denied], [])).toEqual([]);
      expect(compareDiscovery([denied, [place], response], [])).toEqual([]);
    }
  });

  it("rejects closed and shared listings, missing websites and failed tasks", () => {
    const incomplete = [
      { ...place, permanentlyClosed: true }, { ...place, temporarilyClosed: true },
      { ...place, website: null, url: "https://listed.test" }, { ...place, website: "https://instagram.com/clinic" },
      { ...place, error: "No result" }, { ...person, company_domain: "facebook.com" }, null, 2,
    ];
    expect(compareDiscovery([incomplete, { ...response, status_code: 50000 }], [])).toEqual([]);
    expect(discover([{ ...place, totalScore: 7, reviewsCount: 0 }], [])[0]).toMatchObject({ rating: null, reviews: 0 });
    expect(discover([{ ...place, totalScore: "4.9", reviewsCount: -3 }], [])[0]).toMatchObject({ rating: null, reviews: null });
  });
});
