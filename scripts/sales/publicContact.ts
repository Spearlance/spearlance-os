import { z } from "zod";
import { normalizeDomain } from "../../src/lib/sales/discovery";
import { directAddress } from "../../src/lib/sales/expertEvidence";
import type { OwnerRequest } from "../../src/lib/sales/ownerRecovery";
import { fingerprint, type Checkpoints } from "./checkpoints";

// One optional organic search after an explicit domain-level no-match.
// Use a public name, never an inferred mailbox. Never crawl a search result.
const result = z.object({
  status_code: z.literal(20000), tasks_error: z.literal(0),
  tasks: z.tuple([z.object({
    status_code: z.literal(20000),
    result: z.tuple([z.object({
      type: z.literal("organic"), keyword: z.string(), language_code: z.literal("en"),
      location_code: z.literal(2840), spell: z.null().optional(), items: z.array(z.unknown()).max(100),
    })]),
  })]),
});
const item = z.object({
  type: z.literal("organic"), is_paid: z.literal(false).optional(),
  title: z.string().max(400), description: z.string().max(1000),
  url: z.string().max(2048).regex(/^https:\/\//i),
});
const contact = z.object({ email: z.string().email().max(254), origin: z.string().refine(v => normalizeDomain(v) === v) });
const stale = /\b(?:former|retired|deceased|discontinued|sample|example|guess|pattern|format|possible|unverified)\b/i;
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}’'-]+/gu, " ").trim();

function published(raw: unknown, query: string, target: OwnerRequest) {
  const search = result.safeParse(raw).data?.tasks[0].result[0];
  if (!search || search.keyword !== query) return null;
  const name = words(target.first_name + " " + target.last_name);
  const found = new Map<string, string>();
  for (const hit of search.items) {
    const row = item.safeParse(hit).data;
    if (!row || stale.test(row.title + " " + row.description.replace(/\S+@\S+/g, ""))) continue;
    const origin = normalizeDomain(row.url);
    if (!origin || !(" " + words(row.title) + " ").includes(" " + name + " ")) continue;
    // Only accept an entire, labelled mailbox from a public bio or interview.
    // A cropped address, multiple addresses or an unrelated domain is unsafe.
    if ((row.description.match(/@/g) ?? []).length !== 1) continue;
    const email = /(?:^|\s)(?:e-?mail|contact)\s*:\s*([a-z._-]+@[a-z0-9.-]*[a-z])(?=\s|[,.]?(?:\s|$))/i
      .exec(row.description)?.[1].toLowerCase();
    if (email && directAddress(email, target.domain, target.first_name, target.last_name)) found.set(email, origin);
  }
  if (found.size !== 1) return null;
  const [[email, origin]] = found;
  return { email, origin };
}

export const publicSearchMicros = 5000;
export function publicContact(ledger: Checkpoints, search: (task: object) => Promise<unknown>) {
  return async (person: OwnerRequest) => {
    const { first_name, last_name, domain } = person;
    if (!domain || normalizeDomain(domain) !== domain ||
        ![first_name, last_name].every(n => /^[\p{L}][\p{L}’'-]{1,44}$/u.test(n))) return null;
    const keyword = '"' + first_name + " " + last_name + '" "@' + domain + '"';
    const task = { keyword, language_code: "en", location_code: 2840, depth: 10 };
    const binding = fingerprint(["public-contact-v1", task]);
    const receipt = await ledger.step("dataforseo", [binding], publicSearchMicros, async () => {
      const raw = await search(task);
      const { cost } = z.object({ cost: z.number().nonnegative().finite() }).parse(raw);
      return { binding, cost, contact: published(raw, keyword, person) };
    });
    const address = z.object({ binding: z.literal(binding), contact: contact.nullable() }).safeParse(receipt).data?.contact;
    return address && directAddress(address.email, domain, first_name, last_name) ? address : null;
  };
}
