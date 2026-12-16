import { z } from "zod";
import { normalizeDomain } from "../../src/lib/sales/discovery";
import { exclusionsFor, family, type Exclusions } from "../../src/lib/sales/outreach";
import { firstTouch } from "../../src/lib/sales/prospect";
import { blankProspect, fieldsOf, stages, type Prospect } from "../../src/lib/sales/types";

const project = "zlljsdaxsggkasvympku";
const rest = `https://${project}.supabase.co/rest/v1/`;
const email = z.string().trim().email().or(z.literal(""));
const client = z.object({
  id: z.string().uuid(), domain: z.string().nullable(), website_url: z.string().nullable(),
  primary_contact_email: email.nullable(),
});
const existing = z.object({
  id: z.string().uuid(), domain: z.string().trim().min(1), email, stage: z.enum(stages),
});

// Reject accidental public keys before an RLS-filtered empty result can be
// confused with an empty exclusion list. Supabase verifies the key itself.
function devHeaders(key: string): Record<string, string> {
  if (/^sb_secret_[A-Za-z0-9_-]+$/.test(key)) return { apikey: key };
  if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) {
    try {
      const claims = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
      if (claims.role === "service_role" && claims.ref === project)
        return { apikey: key, Authorization: "Bearer " + key };
    } catch { /* Never propagate key material in parse errors. */ }
  }
  throw new Error("Dev research needs a Dev server key");
}

export function devResearch(key: string, fetcher = fetch) {
  const headers = devHeaders(key);

  async function request(path: string, insert?: Prospect): Promise<unknown> {
    try {
      const response = await fetcher(rest + path, {
        method: insert ? "POST" : "GET", redirect: "error", cache: "no-store",
        credentials: "omit", signal: AbortSignal.timeout(15_000),
        headers: insert ? { ...headers, "Content-Type": "application/json", Prefer: "return=minimal" } : headers,
        body: insert ? JSON.stringify(insert) : undefined,
      });
      if (insert && response.status === 201) return;
      if (!insert && (response.status === 200 || response.status === 206)) return await response.json();
    } catch { /* Keep provider diagnostics, keys and record values out of logs. */ }
    throw new Error(insert ? "Dev research insert failed" : "Dev exclusion checks unavailable");
  }

  async function requireEnabled() {
    const rows = await request("feature_flags?select=enabled&key=eq.outbound_sales");
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.enabled !== true)
      throw new Error("Dev outbound research is disabled");
  }

  // Continue to an empty page even when the project row cap is below the requested limit.
  async function* pages<T extends { id: string }>(path: string, schema: z.ZodType<T>) {
    let cursor = "";
    for (;;) {
      const result = z.array(schema).safeParse(await request(path + "&order=id.asc&limit=500" +
        (cursor ? "&id=gt." + cursor : "")));
      if (!result.success) throw new Error("Invalid Dev exclusion response");
      if (!result.data.length) return;
      for (const row of result.data) {
        if (row.id <= cursor) throw new Error("Incomplete Dev exclusion list");
        cursor = row.id;
        yield row;
      }
    }
  }

  async function exclusions(): Promise<Exclusions> {
    await requireEnabled();
    const clients: string[] = [], optedOut: string[] = [], alreadyContacted: string[] = [];
    function addSite(group: string[], value: string | null) {
      if (!value?.trim()) return;
      const domain = normalizeDomain(value);
      if (!family(domain)) throw new Error("Invalid Dev exclusion domain");
      group.push(domain);
    }
    for await (const row of pages("clients?select=id,domain,website_url,primary_contact_email", client)) {
      addSite(clients, row.domain);
      addSite(clients, row.website_url);
      if (row.primary_contact_email) clients.push(row.primary_contact_email.toLowerCase());
    }
    for await (const row of pages("sales_prospects?select=id,domain,email,stage", existing)) {
      const group = row.stage === "suppressed" ? optedOut : alreadyContacted;
      addSite(group, row.domain);
      if (row.email) group.push(row.email.toLowerCase());
    }
    return { clients, optedOut, alreadyContacted };
  }

  async function save(input: Prospect): Promise<void> {
    // Snapshot only known scalar columns before awaiting any DB reads.
    const row = fieldsOf(input);
    for (const field of Object.keys(blankProspect) as (keyof Prospect)[]) {
      const expected = blankProspect[field];
      if (expected === null ? !Number.isFinite(row[field]) : typeof row[field] !== typeof expected)
        throw new Error("Invalid Dev prospect research");
    }
    const root = family(row.domain);
    if (!root || row.domain !== normalizeDomain(row.domain) || row.stage !== "research" ||
        row.verified !== false || row.report_url !== "" || row.email !== row.email.trim().toLowerCase() ||
        !row.opportunity.trim() || !row.recommendation.trim() || !row.proof.trim() ||
        row.expert.split(" ")[0] !== row.first_name || firstTouch(row).blockers.length ||
        family(new URL(row.expert_url).hostname) !== root || family(row.email.split("@")[1]) !== root)
      throw new Error("Invalid Dev prospect research");
    const blocked = exclusionsFor(await exclusions())(root, row.email);
    if (blocked) throw new Error(blocked);
    await requireEnabled();
    if (row.checked_on !== new Date().toISOString().slice(0, 10)) throw new Error("Stale Dev research");
    // A concurrent duplicate is an insert failure. Never upsert or change a prior stage.
    await request("sales_prospects", row);
  }

  async function checkpoint(action: "claim" | "finish", input: Record<string, unknown>): Promise<unknown> {
    await requireEnabled();
    const response = await fetcher(rest + "rpc/sales_research_" + action, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(input), signal: AbortSignal.timeout(30_000),
      redirect: "error", cache: "no-store", credentials: "omit",
    });
    if (response.status !== 200) throw new Error("Dev checkpoint unavailable");
    return response.json();
  }

  return { exclusions, save, checkpoint };
}
