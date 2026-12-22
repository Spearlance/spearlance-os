import { z } from "zod";
import { contactEvidence, registryProfile } from "./contactEvidence";
import { directAddress, practiceCandidate, qualifyPractice, type PracticeInput } from "./expertEvidence";
import type { Place } from "./findPlaces";
import type { OwnerRequest } from "./ownerRecovery";

export type Official = {
  first: string; last: string; role: string; credential: string; npi: string;
};
export type ContactResearch = {
  npi: (office: Place) => Promise<Official | null>;
  find: (input: OwnerRequest) => Promise<string | { email: string; origin: string } | null>;
  verify: (email: string) => Promise<{ ok: true; source: string } | { ok: false; reason: string }>;
};
const hold = (reason: string) => ({ ok: false as const, hold: true, reason });

// A marketing role alone never establishes that the person owns the practice.
// A named, credentialed owner who directs marketing resolves a multi-owner
// practice. A registry owner must also appear on the practice website.
export function selectOwner(input: PracticeInput, official: Official | null) {
  const { pages, domain } = input;
  const people = contactEvidence(pages, domain);
  const preferred = people.filter(p => p.owner && p.marketing &&
    p.credentials.split(", ").some(c => ["DPT", "PT", "MPT"].includes(c)));
  if (preferred.length > 1) return hold("Multiple owners direct marketing");
  const registry = official && registryProfile(pages, domain, official);
  const owners = people.filter(p => p.owner);
  const same = (a: string, b: string) => a.normalize().toLowerCase() === b.normalize().toLowerCase();
  if (official && owners.length && !owners.some(p => same(p.first, official.first) &&
      (same(p.last, official.last) || (p.last.endsWith(".") && same(p.last[0], official.last[0])))))
    return hold("Conflicting owner evidence");
  const selected = preferred[0] ?? registry;
  if (!selected) {
    const original = practiceCandidate(input, true);
    if (original.ok && official && (!same(official.first, original.request.first_name) ||
        !same(official.last, original.request.last_name)))
      return hold("Conflicting owner evidence");
    if (!original.ok && original.reason === "No unique current credentialed owner" && people.some(p => p.marketing))
      return hold("Marketing contact found without confirmed clinical ownership");
    if (!original.ok && original.reason === "No unique current credentialed owner" && people.some(p => /founder/i.test(p.role)))
      return hold("Founder identified without confirmed current ownership");
    return original;
  }
  if (input.industry !== "Physical therapy" || !Number.isSafeInteger(input.minClinicians) || input.minClinicians < 1)
    return hold("Practice criteria unavailable");
  const candidate = qualifyPractice(input, {
    first_name: selected.first, last_name: selected.last, expert: selected.first + " " + selected.last,
    credentials: selected.credentials + ", " + selected.role, expert_url: selected.url, email: selected.email,
  });
  if (!candidate.ok) return hold("Owner identified. " + candidate.reason);
  if (selected === registry && official) {
    candidate.facts.evidence += "\nCMS NPI | " + official.npi + " | exact organization and office | " + official.role;
  }
  return candidate;
}

export async function resolveContact(candidate: Extract<ReturnType<typeof selectOwner>, { ok: true }>,
  contacts: ContactResearch) {
  const { request, facts } = candidate;
  const match = candidate.email ?? await contacts.find({ ...request });
  const email = typeof match === "string" ? match : match?.email;
  if (!email || !z.string().email().max(254).safeParse(email).success ||
      !directAddress(email, request.domain, request.first_name, request.last_name))
    return hold("No matching direct business email");
  const source = candidate.email ? "" : typeof match === "string"
    ? "\nGetProspect | exact name and practice domain" : "\nPublic search result | " + match?.origin;
  return { ok: true as const, ...facts, email: email.toLowerCase(), evidence: facts.evidence + source };
}
