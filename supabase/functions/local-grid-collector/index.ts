// Repeats local rank grids when they are due. Called by pg_cron (migration
// 20261224100000) with the service role key, and only when something is due.
//
// A grid is measured the same way as collect_local_rank_run, so a month can be
// compared with the one before. Most of the grid must be measured for the run
// to be saved; otherwise the reason is kept and it is tried again in a day.
//
// Spend guard: nothing is claimed once this month's scheduled runs have cost
// GRID_MONTHLY_BUDGET_USD (default 25), or without DataForSEO credentials.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import { gridSpots, measureGrid } from "../_shared/fulfillment/localRankGrid.ts";

// A grid takes 10 to 110 seconds and the function may run for 150.
const CLAIM_UNTIL_MS = 30_000;
const MIN_MEASURED_SHARE = 0.8;

interface Claim {
  id: string;
  attempt_id: string;
  keyword: string;
  place_id: string | null;
  center_lat: number;
  center_lng: number;
  grid_size: number;
  grid_spacing_m: number;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// The gateway has already checked the signature (verify_jwt); this checks whose key it is.
function isServiceRole(req: Request): boolean {
  const part = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").split(".")[1];
  try {
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role";
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!isServiceRole(req)) return json(403, { error: "Service role only." });

  const credentials = { login: Deno.env.get("DATAFORSEO_EMAIL") ?? "", password: Deno.env.get("DATAFORSEO_API_KEY") ?? "" };
  if (!credentials.login || !credentials.password) return json(200, { skipped: "DataForSEO is not connected." });
  const limit = Number(Deno.env.get("GRID_MONTHLY_BUDGET_USD") ?? "25");
  const budget = Number.isFinite(limit) ? limit : 25;
  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const started = Date.now();
  const summary = { measured: 0, failed: 0, cost_usd: 0 };
  try {
    while (Date.now() - started < CLAIM_UNTIL_MS) {
      const { data, error } = await db.rpc("local_grid_claim_due", { _budget_usd: budget });
      if (error) throw error;
      const grid = data as Claim | null;
      if (!grid) break;

      const fail = async (reason: string, cost: number) => {
        summary.failed += 1;
        const { error: e } = await db.rpc("local_grid_fail_attempt", { _attempt_id: grid.attempt_id, _error: reason, _cost_usd: cost });
        if (e) throw e;
      };
      if (!grid.place_id) {
        await fail("The location has no Google Place ID.", 0);
        continue;
      }
      const spots = gridSpots(grid.grid_size, grid.grid_spacing_m, Number(grid.center_lat), Number(grid.center_lng));
      const result = await measureGrid(credentials, grid.keyword, grid.place_id, spots);
      summary.cost_usd += result.cost;
      if (result.points.length < spots.length * MIN_MEASURED_SHARE) {
        await fail(`${result.error?.message ?? "Too few points could be measured."} Trying again in a day.`, result.cost);
        // Every other grid would fail the same way: leave them due for the next call.
        if (result.error?.fatal) break;
        continue;
      }
      const { error: saveError } = await db.rpc("local_grid_complete_attempt", {
        _attempt_id: grid.attempt_id,
        _points: result.points,
        _listings: result.listings,
        _cost_usd: result.cost,
      });
      if (saveError) {
        console.error("[local-grid-collector] save:", saveError);
        await fail("The result could not be saved.", result.cost);
        continue;
      }
      summary.measured += 1;
    }
    return json(200, summary);
  } catch (e) {
    console.error("[local-grid-collector] unexpected:", e);
    return json(500, { error: "Unexpected error.", ...summary });
  }
});
