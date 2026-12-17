import { z } from "zod";
import { listsCity, practiceCandidate, researchLinks, siteUrl, type SitePage } from "./expertEvidence";
import { resolveContact, selectOwner, type ContactResearch, type Official } from "./decisionMaker";
import { recoverOwner, type OwnerRequest } from "./ownerRecovery";
import { applyEditorial, editorialOptions } from "./editorial";
import type { Decision } from "./outreach";

type ResearchQuestion = {
  task: "research"; company: string; market: string; reason: string; paths: string[]; canFindEmail: boolean;
};
type WritingQuestion = ReturnType<typeof editorialOptions> & { task: "write"; company: string; market: string };
export type Deliberate = (question: ResearchQuestion | WritingQuestion) => Promise<unknown>;
export type Brain = { decide: Deliberate; finderEnabled?: boolean; find: (request: OwnerRequest) => Promise<unknown> };

const route = z.object({ action: z.enum(["inspect","find","hold"]), indices: z.array(z.number().int().nonnegative()).max(3) }).strict();
const incomplete = (reason: string) => ({ ok: false as const, hold: true, reason });

// The only selectable actions are read-only links discovered on the practice
// site and a found-only search for an independently established owner.
export async function investigate(input: Parameters<typeof recoverOwner>[0] & {
  company: string; market: string; city: string; state: string;
}, brain: Brain, readPage: (url: string, domain: string) => Promise<SitePage>, visited: Set<string>,
  contacts?: ContactResearch, official: Official | null = null) {
  const { pages, domain, company, market, city, state } = input;
  let reads = 0;
  for (let turn = 0; turn <= 3; turn++) {
    const location = listsCity(pages, city, state);
    const candidate = !location ? incomplete("Practice location unconfirmed")
      : contacts ? selectOwner(input, official) : practiceCandidate(input, true);
    if (candidate.ok && candidate.email)
      return contacts ? resolveContact(candidate, contacts) : recoverOwner(input, brain.find);
    const reason = candidate.ok ? "Confirmed owner lacks a direct published email" : candidate.reason;
    const links = [...new Set(pages.flatMap(researchLinks))].filter(link =>
      !visited.has(link) && siteUrl(link, domain)).slice(0,24);
    const remaining = 6 - reads;
    const options = remaining > 0 && turn < 3 ? links : [];
    const canFindEmail = candidate.ok && (!!contacts || brain.finderEnabled !== false);
    if (!canFindEmail && !options.length)
      return candidate.ok ? incomplete("No direct address on site and email lookup disabled") : candidate;
    const response = route.safeParse(await brain.decide({
      task: "research", company, market, reason, canFindEmail,
      paths: options.map(link => new URL(link).pathname),
    }));
    const invalid = incomplete("Sales agent returned an unsupported research choice");
    if (!response.success) return invalid;
    const { action, indices } = response.data;
    if (action !== "inspect" && indices.length) return invalid;
    if (action === "hold") return incomplete(reason);
    if (action === "find") {
      if (!canFindEmail || !candidate.ok) return invalid;
      return contacts ? resolveContact(candidate, contacts) : recoverOwner(input, brain.find);
    }
    if (!indices.length || indices.length > remaining || new Set(indices).size !== indices.length ||
        indices.some(i => !options[i])) return invalid;
    for (const index of indices) {
      const link = options[index];
      visited.add(link);
      reads++;
      const page = await readPage(link, domain);
      if (!siteUrl(page.url, domain)) return invalid;
      if (!pages.some(p => p.url === page.url)) pages.push(page);
      visited.add(page.url);
    }
  }
  return incomplete("Research limit reached");
}

// A failed editorial check must never silently release the baseline draft.
export async function personalize(row: Decision, decide: Deliberate): Promise<Decision> {
  if (row.outcome !== "eligible" || !row.draft) return row;
  const { company, market } = row.prospect;
  const menu = editorialOptions(row.prospect);
  const result = menu.angles.length && applyEditorial(row.prospect, await decide({ task: "write", company, market, ...menu }));
  return result ? { ...row, ...result } : { ...row, outcome: "deferred", draft: undefined,
    reason: "Sales agent copy did not match the measured evidence" };
}
