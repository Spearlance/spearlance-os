import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { BudgetExhausted, StopResearch } from "../../src/lib/sales/runDiscovery";
import type { devResearch } from "./devResearch";

type Kind = "dataforseo" | "apify" | "find" | "verify" | "eve" | "decision" | "save";
type Rpc = ReturnType<typeof devResearch>["checkpoint"];
const claim = z.object({
  status: z.enum(["claimed", "done", "pending", "budget"]),
  reserved: z.number().int().nonnegative(), result: z.unknown().optional(),
});

// Postgres may reorder object keys in a cached response. Fingerprints must
// remain stable across that boundary. Do not include credentials in inputs.
export function fingerprint(input: unknown) {
  const canonical = JSON.stringify(input, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value);
  return createHash("sha256").update(canonical).digest("hex");
}

export function checkpoints(rpc: Rpc, day: string, campaign: unknown, limit: number,
  today = () => new Date().toISOString().slice(0, 10)) {
  if (!z.string().date().safeParse(day).success || day !== today() ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 5_000_000)
    throw new StopResearch("Invalid run date or budget.");
  const scope = { p_campaign: fingerprint(campaign), p_day: day };
  let reserved = 0, replayed = 0, completed = 0;

  async function step(kind: Kind, input: unknown, micros: number, perform: () => Promise<unknown>) {
    if (today() !== day || !Number.isSafeInteger(micros) || micros < 0 || micros > limit ||
        (micros === 0 && kind !== "decision" && kind !== "save"))
      throw new StopResearch("Invalid research allowance or date changed.");
    const ref = { ...scope, p_key: fingerprint([kind, input]), p_token: randomUUID() };
    try {
      const state = claim.parse(await rpc("claim", {
        ...ref, p_kind: kind, p_micros: micros, p_limit: limit,
      }));
      reserved = state.reserved;
      if (state.status === "budget" || reserved > limit) throw new BudgetExhausted("Research allowance exhausted.");
      if (state.status === "pending")
        throw new StopResearch("Unresolved operation. Reconcile its receipt before resuming.");
      if (state.status === "done") {
        if (state.result == null) throw new StopResearch("Missing saved result.");
        replayed++;
        return state.result;
      }
      if (today() !== day) throw new StopResearch("Research date changed.");
      const result = await perform();
      if (!result || typeof result !== "object") throw new StopResearch("Missing operation result.");
      let cost: number | null = null;
      if (kind === "dataforseo") {
        const usd = z.object({ cost: z.number().nonnegative().finite() }).parse(result).cost;
        cost = Math.ceil(usd * 1_000_000);
      }
      const final = z.object({ status: z.enum(["done","budget"]) }).parse(await rpc("finish", {
        ...ref, p_cost: cost, p_result: result,
      }));
      if (final.status !== "done" || (cost !== null && cost > micros))
        throw new StopResearch("Provider exceeded its cost allowance.");
      completed++;
      return result;
    } catch (error) {
      if (error instanceof StopResearch) throw error;
      throw new StopResearch("Checkpoint failed. Check the private run ledger before resuming.");
    }
  }
  return { step, limit, stats: () => ({ reservedUsd: reserved / 1e6, completed, replayed }) };
}

export type Checkpoints = ReturnType<typeof checkpoints>;
