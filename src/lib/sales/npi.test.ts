// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { checkpoints } from "../../../scripts/sales/checkpoints";
import { npiProvider } from "../../../scripts/sales/npi";
import type { Place } from "./findPlaces";
import { StopResearch } from "./runDiscovery";

const office: Place = {
  title: "Example Spine & Sport Therapy", city: "West Haven", state: "Connecticut",
  street: "12A N Main St #4", placeId: "test", website: "example.test",
  categoryName: "Physical therapy", lat: 41, lng: -73, reviewsCount: 120, totalScore: 4.9,
};
const address = {
  address_1: "12A NORTH MAIN STREET", address_2: "STE 4", address_purpose: "LOCATION",
  city: "WEST HAVEN", state: "CT", country_code: "US", telephone_number: "do-not-store",
};
const basic = {
  status: "A", organization_name: "EXAMPLE SPINE AND SPORT THERAPY, P.L.L.C.",
  authorized_official_first_name: "ADA", authorized_official_last_name: "BROOKS",
  authorized_official_title_or_position: "Chiropractor/Owner", authorized_official_credential: "DC, CSCS",
};
const org = { number: "1234567893", enumeration_type: "NPI-2", basic, addresses: [address] };
const records = (...results: unknown[]) => ({ results, result_count: results.length });

function harness(data: unknown) {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(data));
  const cache = new Map<unknown, unknown>();
  const rpc = vi.fn(async (action: "claim" | "finish", args: Record<string, unknown>) => {
    if (action === "finish") cache.set(args.p_key, args.p_result);
    return { reserved: 0, status: cache.has(args.p_key) ? "done" : "claimed", result: cache.get(args.p_key) };
  });
  const ledger = checkpoints(rpc, "2026-01-01", {}, 1, () => "2026-01-01");
  return { lookup: npiProvider(ledger, fetcher), ledger, fetcher, rpc };
}

describe("CMS organization lookup", () => {
  it("matches a unique active practice and retains only the official's owner evidence", async () => {
    const { lookup, fetcher, ledger, rpc } = harness(records(org, { ...org, basic: { ...basic, status: "D" } }));
    const match = await lookup(office);
    expect(match).toEqual({
      first: "ADA", last: "BROOKS", role: "Chiropractor/Owner", credential: "DC, CSCS", npi: "1234567893",
    });
    expect(await lookup({ ...office, state: "CT", street: "12A North Main Street, Suite 4" })).toEqual(match);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    const endpoint = new URL(String(url));
    expect(endpoint.origin + endpoint.pathname).toBe("https://npiregistry.cms.hhs.gov/api/");
    expect(Object.fromEntries(endpoint.searchParams)).toEqual({
      version: "2.1", enumeration_type: "NPI-2", organization_name: "EXAMPLE SPINE*",
      city: "WEST HAVEN", state: "CT", address_purpose: "LOCATION", limit: "20",
    });
    expect(init).toMatchObject({ method: "GET", redirect: "error", credentials: "omit", cache: "no-store" });
    expect(ledger.stats()).toEqual({ completed: 1, replayed: 1, reservedUsd: 0 });
    expect(JSON.stringify(rpc.mock.calls)).not.toMatch(/do-not-store|MAIN STREET|EXAMPLE SPINE/);
  });

  it("accepts a current DBA without inventing a credential", async () => {
    const row = { ...org, basic: { ...basic, organization_name: "Example Holdings",
      authorized_official_title_or_position: "Co-Owner", authorized_official_credential: undefined },
      other_names: [{ code: "3", organization_name: office.title }] };
    expect(await harness(records(row)).lookup(office)).toMatchObject({ role: "Co-Owner", credential: "" });
  });

  it.each([
    { address_1: "12 N MAIN ST" }, { address_1: "12A MAIN ST" }, { address_2: "STE 40" }, { address_2: "" },
    { city: "HAVEN" }, { state: "MA" }, { country_code: "CA" }, { address_purpose: "MAILING" },
  ])("rejects a different practice location %j", async patch => {
    const { lookup } = harness(records({ ...org, addresses: [{ ...address, ...patch }] }));
    expect(await lookup(office)).toBeNull();
  });

  it.each(["Physical Therapist", "Founder", "CEO", "Former owner", "Non-owner", "Owner's assistant", "Billing manager"])(
    "does not infer ownership from %s", async role => {
      expect(await harness(records({ ...org, basic: { ...basic, authorized_official_title_or_position: role } }))
        .lookup(office)).toBeNull();
    });

  it("holds invalid, ambiguous and incomplete registry results", async () => {
    for (const data of [
      records({ ...org, enumeration_type: "NPI-1" }), records({ ...org, basic: { ...basic, status: "D" } }),
      records({ ...org, number: "1234567890" }), records({ ...org, basic: { ...basic, authorized_official_last_name: "" } }),
      records({ ...org, basic: { ...basic, organization_name: office.title + " East" },
        other_names: [{ code: "4", organization_name: office.title }] }),
      records(org, { ...org, number: "1999999992" }), { ...records(org), result_count: 2 },
      records(org, ...Array(19).fill({ ...org, basic: { ...basic, status: "D" } })),
      { ...records(org), Errors: [{}] }, null,
    ]) expect(await harness(data).lookup(office)).toBeNull();
  });

  it("requires a street, rejects redirects and caches unavailable responses without swallowing checkpoint failures", async () => {
    const { lookup, fetcher, rpc } = harness(null);
    expect(await lookup({ ...office, street: undefined })).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(new Response("", { status: 302 }));
    expect(await lookup(office)).toBeNull();
    expect(await lookup(office)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockRejectedValueOnce(Error("upstream detail"));
    expect(await lookup({ ...office, street: "88 North Main Street" })).toBeNull();
    expect(JSON.stringify(rpc.mock.calls)).not.toContain("upstream detail");
    rpc.mockRejectedValueOnce(new StopResearch("Stopped"));
    await expect(lookup(office)).rejects.toThrow("Stopped");
  });
});
