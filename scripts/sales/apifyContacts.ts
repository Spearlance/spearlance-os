import { z } from "zod";
import { normalizeDomain } from "../../src/lib/sales/discovery";
import { directAddress } from "../../src/lib/sales/expertEvidence";
import type { OwnerRequest } from "../../src/lib/sales/ownerRecovery";
import { StopResearch } from "../../src/lib/sales/runDiscovery";
import { fingerprint, type Checkpoints } from "./checkpoints";

const name = z.string().min(2).max(55).regex(/^[\p{L}]+(?:['’-][\p{L}]+)*$/u);
const domain = z.string().min(1).refine(value => normalizeDomain(value) === value);
const owner = z.object({ first_name: name, last_name: name, domain });
const email = z.string().email().max(254).toLowerCase()
  .refine(value => domain.safeParse(value.split("@")[1]).success);
const titles = ["owner", "founder", "managing partner", "marketing director", "director of marketing",
  "director of digital marketing", "chief marketing officer", "CMO", "CEO", "chief executive officer", "president"];
const title = new RegExp("\\b(?:" + titles.join("|") + ")\\b", "i");
const excludedTitle = /\b(?:former|previous|past|retired|departed|deceased|ex|assistant|vice president)\b/i;
const lead = z.object({
  input_company: z.string(), company_domain: z.string(), status: z.literal("lead"),
  first_name: z.string(), last_name: z.string(), job_title: z.string(),
  email_status: z.string(), email: z.string(),
});

function match(raw: unknown, person: OwnerRequest) {
  const empty = z.tuple([z.object({ status: z.literal("no_match"), input_company: z.literal(person.domain), message: z.string().optional() }).strict()]);
  if (empty.safeParse(raw).success) return "no_match";
  const rows = z.array(lead).max(5).safeParse(raw);
  if (!rows.success) return null;
  const same = (a: string, b: string) => a.normalize().toLowerCase() === b.normalize().toLowerCase();
  const hits = rows.data.filter(row => same(row.first_name, person.first_name) && same(row.last_name, person.last_name));
  if (hits.length !== 1) return null;
  const row = hits[0];
  if (!same(row.input_company, person.domain) || !same(row.company_domain, person.domain) ||
      row.email_status !== "verified" || excludedTitle.test(row.job_title) || !title.test(row.job_title) ||
      rows.data.some(other => other !== row && same(other.email, row.email))) return null;
  const address = email.safeParse(row.email).data;
  return address && directAddress(address, person.domain, person.first_name, person.last_name) ? address : null;
}

// Valid rows must agree internally. PNDA reports smtpCode=null even on
// success, so require its explicit SMTP connection and delivery flags.
const checkedAt = z.string().datetime({ offset: true });
const mailbox = z.object({ email, status: z.literal("valid"), mxFound: z.literal(true) });
const pom = mailbox.extend({
  checkedAt, isValidSyntax: z.literal(true), isRole: z.literal(false), isFreeProvider: z.literal(false),
  isDisposable: z.literal(false), isCatchAll: z.literal(false), smtpCode: z.literal(250),
  reason: z.literal("mailbox_exists"),
});
const pnda = mailbox.extend({
  checkedAt: checkedAt.optional(), syntaxValid: z.literal(true), roleAccount: z.literal(false),
  freeProvider: z.literal(false), disposable: z.literal(false), catchAll: z.literal(false),
  smtpConnected: z.literal(true), deliverable: z.literal(true), disabled: z.literal(false),
  fullInbox: z.literal(false), smtpCode: z.literal(250).nullable(),
});
const verdict = z.enum(["valid", "invalid", "catch-all", "unknown"]);
function check(raw: unknown, address: string, day: string, schema: typeof pom | typeof pnda): z.infer<typeof verdict> {
  if (!Array.isArray(raw) || raw.length !== 1 || email.safeParse(raw[0]?.email).data !== address) return "unknown";
  const row = raw[0];
  if (row.status === "catch_all" || row.status === "catch-all" || row.catchAll === true || row.isCatchAll === true)
    return "catch-all";
  if (row.status === "invalid") return "invalid";
  const parsed = schema.safeParse(row);
  if (!parsed.success) return "unknown";
  const timestamp = parsed.data.checkedAt;
  if (timestamp && new Date(timestamp).toJSON()?.slice(0, 10) !== day) return "unknown";
  return "valid";
}

const actors = {
  finder: { id: "getprospect~decision-maker-finder", micros: 30000, schema: lead, limit: 5 },
  pom: { id: "pomlabs~email-verifier", micros: 5000, schema: pom, limit: 1 },
  pnda: { id: "pnda~email-verifier", micros: 10000, schema: pnda, limit: 1 },
};
export const apifyContactMicros = actors.finder.micros + actors.pom.micros + actors.pnda.micros;

export function apifyContacts(token: string, ledger: Checkpoints, fetcher: typeof fetch, date: () => string,
  published?: (person: OwnerRequest) => Promise<{ email: string; origin: string } | null>) {
  // Keep the claim key stable across UTC days so an unresolved expense
  // stays blocked. Scope only the returned receipt to this run day.
  async function run(key: keyof typeof actors, day: string, subject: unknown, input: object,
    project: (raw: unknown) => string | null) {
    if (!token.trim() || !z.string().date().safeParse(day).success || date() !== day)
      throw new StopResearch("Invalid contact research configuration.");
    const { id, micros, schema, limit } = actors[key];
    const binding = fingerprint([id, subject, input]);
    // PomLabs consumes one of the daily company verification slots.
    // Count the second opinion against spend without using another slot.
    const result = await ledger.step(key === "pom" ? "verify" : "apify", [id, binding], micros, async () => {
      // Request one extra item so duplicated results cannot look unique.
      const params = new URLSearchParams({
        maxTotalChargeUsd: String(micros / 1e6), limit: String(limit + 1), timeout: "120",
        format: "json", fields: Object.keys(schema.shape).join(","), restartOnError: "false",
      });
      const url = "https://api.apify.com/v2/actors/" + id + "/run-sync-get-dataset-items?" + params;
      try {
        const response = await fetcher(url, {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify(input), signal: AbortSignal.timeout(145_000),
          redirect: "error", cache: "no-store", credentials: "omit",
        });
        if (response.status === 200 || response.status === 201)
          return { binding, day, value: project(await response.json()) };
      } catch { /* Never expose request details or retry an uncertain charge. */ }
      throw new StopResearch("Contact provider unavailable. Check the reserved call before resuming.");
    });
    const receipt = z.object({ binding: z.literal(binding), day: z.literal(day), value: z.string().nullable() })
      .strict().safeParse(result);
    if (!receipt.success || day !== date()) throw new StopResearch("Contact receipt or research day changed.");
    return receipt.data.value;
  }

  return {
    async find(input: OwnerRequest) {
      const person = owner.safeParse(input).data;
      if (!person) return null;
      const value = await run("finder", date(), person, {
        companies: [person.domain], seniorities: [], jobTitles: titles, titleMatch: "CONTAINS",
        maxPerCompany: actors.finder.limit, maxResults: actors.finder.limit, emailMode: "verified", countOnly: false,
      }, raw => match(raw, person));
      if (value === "no_match" && published) return published(person);
      const address = email.safeParse(value).data;
      return address && directAddress(address, person.domain, person.first_name, person.last_name) ? address : null;
    },
    async verify(candidate: string) {
      const address = email.safeParse(candidate).data;
      const unknown = { ok: false as const, reason: "Mailbox verification inconclusive" };
      if (!address) return unknown;
      const day = date();
      const data = { emails: [address], checkCatchAll: true };
      const first = await run("pom", day, address, { ...data, smtpCheck: true, greylistRetrySeconds: 0 },
        raw => check(raw, address, day, pom));
      const second = await run("pnda", day, address, data, raw => check(raw, address, day, pnda));
      if (first === "valid" && second === "valid")
        return { ok: true as const, source: "Apify PomLabs + PNDA | valid | " + day };
      if (first === "catch-all" || second === "catch-all") return { ok: false as const, reason: "Catch-all domain" };
      if (!verdict.safeParse(first).success || !verdict.safeParse(second).success ||
          first === "unknown" || second === "unknown") return unknown;
      return { ok: false as const, reason: first !== second ? "Mailbox checks disagree" : "Mailbox rejected" };
    },
  };
}
