import { z } from "zod";
import { stateCode, type Place } from "../../src/lib/sales/findPlaces";
import type { Checkpoints } from "./checkpoints";

const limit = 20;
const words = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ");
const business = (s: string) => words(s.replace(/[.,]/g, "").replace(/&/g, " AND "))
  .replace(/ (?:LLC|PLLC|PC|LLP|INC|INCORPORATED|CORP|CORPORATION)$/, "");
const abbreviations = new Map([
  ["NORTH", "N"], ["SOUTH", "S"], ["EAST", "E"], ["WEST", "W"],
  ["STREET", "ST"], ["ROAD", "RD"], ["AVENUE", "AVE"], ["BOULEVARD", "BLVD"],
  ["DRIVE", "DR"], ["LANE", "LN"], ["PARKWAY", "PKWY"], ["SUITE", "STE"],
]);

// Preserve all street numbers, directionals, buildings and suites. A mailing
// address or a matching town alone cannot bind an official to this office.
function street(s: string) {
  const parts = words(s.replace(/[.,]/g, " ").replace(/#/g, " STE ")).split(" ");
  return parts.map(p => abbreviations.get(p) ?? p).join(" ");
}

function validNpi(id: string) {
  // Luhn checksum with the US health care identifier prefix (80840).
  const sum = [...("80840" + id)].reverse().reduce((total, digit, i) => {
    const n = Number(digit) * (i % 2 ? 2 : 1);
    return total + (n > 9 ? n - 9 : n);
  }, 0);
  return sum % 10 === 0;
}

function explicitOwner(role: string) {
  const parts = role.split(/\s*(?:[&/,]|\band\b)\s*/i);
  const owns = /^(?:practice |clinic )?(?:co[- ]?)?owner$/i;
  const related = /^(?:chiropractor|physical therapist|founder|president|ceo|clinic(?:al)? director|pt|dpt)$/i;
  return parts.some(s => owns.test(s)) && parts.every(s => owns.test(s) || related.test(s));
}

const name = z.string().trim().max(45).regex(/^\p{L}[\p{L}’'-]*\p{L}$/u)
  .refine(s => !/^(?:unknown|none|null|not[- ]provided)$/i.test(s));
const owner = z.object({
  first: name, last: name, npi: z.string().regex(/^[12]\d{9}$/).refine(validNpi),
  role: z.string().trim().max(80).refine(explicitOwner),
  credential: z.string().trim().max(50).regex(/^(?:[a-z][a-z., -]*)?$/i),
});
const response = z.object({
  Errors: z.undefined(),
  result_count: z.number().int().positive().lt(limit),
  results: z.array(z.object({
    number: z.string(), enumeration_type: z.string(),
    basic: z.object({
      organization_name: z.string(), status: z.string(),
      authorized_official_first_name: z.string().nullish(), authorized_official_last_name: z.string().nullish(),
      authorized_official_title_or_position: z.string().nullish(), authorized_official_credential: z.string().nullish(),
    }),
    other_names: z.array(z.object({ code: z.string(), organization_name: z.string() })).optional(),
    addresses: z.array(z.object({
      address_purpose: z.string(), country_code: z.string(), city: z.string(), state: z.string(),
      address_1: z.string(), address_2: z.string().nullish(),
    })),
  })).max(limit),
});

function match(raw: unknown, title: string, city: string, state: string, address: string) {
  const result = response.safeParse(raw).data;
  // Saturation or an incomplete response could conceal a second match.
  if (!result || result.results.length !== result.result_count) return null;
  const matches = result.results.filter(r =>
    r.enumeration_type === "NPI-2" && r.basic.status === "A" &&
    (business(r.basic.organization_name) === title ||
      r.other_names?.some(n => n.code === "3" && business(n.organization_name) === title)) &&
    r.addresses.some(a => a.address_purpose === "LOCATION" && a.country_code === "US" &&
      words(a.city) === city && a.state === state && street([a.address_1, a.address_2].join(" ")) === address));
  if (matches.length !== 1) return null;
  const { basic, number } = matches[0];
  const credential = basic.authorized_official_credential?.trim() ?? "";
  return owner.safeParse({
    first: basic.authorized_official_first_name, last: basic.authorized_official_last_name, npi: number,
    role: basic.authorized_official_title_or_position, credential: /^(?:--|N\/?A)$/i.test(credential) ? "" : credential,
  }).data ?? null;
}

// One bounded, free organization lookup. The authorized official is evidence
// of a claimed role, never proof of a license or a verified mailbox.
export function npiProvider(ledger: Checkpoints, fetcher: typeof fetch) {
  return async (office: Place) => {
    const state = stateCode(office.state), city = words(office.city);
    const address = street(office.street ?? ""), title = business(office.title);
    const prefix = title.match(/^[\p{L}\d]{2,}(?: [\p{L}\d]+)?/u)?.[0];
    if (!state || !prefix || !/^\d[\dA-Z/-]* \S+ .+/.test(address) ||
        !/^\p{L}[\p{L} .’'-]{0,65}$/u.test(city)) return null;
    const params = new URLSearchParams({
      version: "2.1", enumeration_type: "NPI-2", organization_name: prefix + "*",
      city, state, address_purpose: "LOCATION", limit: String(limit),
    });
    const receipt = await ledger.step("decision", ["cms-npi-v2.1", title, address, city, state], 0, async () => {
      try {
        const res = await fetcher("https://npiregistry.cms.hhs.gov/api/?" + params, {
          method: "GET", redirect: "error", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 200) return { owner: match(await res.json(), title, city, state, address) };
      } catch { /* Cache the unavailable lookup for this research day. */ }
      return { owner: null };
    });
    return z.object({ owner: owner.nullable() }).safeParse(receipt).data?.owner ?? null;
  };
}
