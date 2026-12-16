import { z } from "zod";
import { normalizeDomain } from "./discovery";
import { directAddress, practiceCandidate, type findExpertEvidence } from "./expertEvidence";

export type OwnerRequest = { domain: string; first_name: string; last_name: string };
type Finder = (request: OwnerRequest) => Promise<unknown>;

// GET /v2/email-finder/found. Reject inferred, catch-all and uncorroborated
// matches even when the provider returned a high confidence score.
const response = z.object({ data: z.object({
  first_name: z.string(), last_name: z.string(), domain: z.string(),
  email: z.string().email().max(254), score: z.number().int().min(90).max(100),
  provenance: z.literal("found"), accept_all: z.literal(false),
  position: z.string().nullable().optional(),
  verification: z.object({ status: z.literal("valid") }),
  sources: z.array(z.object({
    domain: z.string(), uri: z.string().max(2048), last_seen_on: z.string().date(), still_on_page: z.boolean(),
  })).min(1),
}) });

function publishedSource(source: z.infer<typeof response>["data"]["sources"][number]) {
  if (!source.still_on_page || !/^https?:\/\//i.test(source.uri)) return false;
  const domain = normalizeDomain(source.uri);
  return !!domain && source.domain.toLowerCase().replace(/^www\./, "") === domain;
}

/** Recover a professional mailbox candidate only. The calling worker still
 * applies exclusions and its independent, time-limited mailbox verification. */
export async function recoverOwner(input: Parameters<typeof findExpertEvidence>[0], finder: Finder)
  : Promise<ReturnType<typeof findExpertEvidence>> {
  const candidate = practiceCandidate(input, true);
  if (candidate.ok === false) return candidate;
  const { facts, email, request } = candidate;
  if (email) return { ok: true, ...facts, email };

  // Do not retry provider errors here. The worker owns the cost reservation.
  const parsed = response.safeParse(await finder({ ...request }));
  const hold = { ok: false as const, hold: true, reason: "No corroborated direct owner email" };
  if (!parsed.success) return hold;
  const { data } = parsed.data;
  const { domain, first_name, last_name } = request;
  const same = (a: string, b: string) => a.normalize().toLowerCase() === b.normalize().toLowerCase();
  if (/\b(?:former|retired|departed|deceased)\b/i.test(data.position ?? "") ||
      !same(data.first_name, first_name) || !same(data.last_name, last_name) ||
      data.domain.toLowerCase() !== domain || !directAddress(data.email, domain, first_name, last_name)) return hold;
  const source = data.sources.find(publishedSource);
  if (!source) return hold;
  // Retain attribution without copying the source path, tracking parameters,
  // or additional personal data in Hunter's response.
  const evidence = [facts.evidence, ["Hunter Email Finder", data.provenance, data.score,
    normalizeDomain(source.uri), source.last_seen_on].join(" | ")].join("\n");
  return { ok: true, ...facts, email: data.email.toLowerCase(), evidence };
}
