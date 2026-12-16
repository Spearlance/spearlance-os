import { describe, expect, it } from "vitest";
import { discover, normalizeDomain, relatedSites } from "./discovery";
import { blankProspect } from "./types";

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
